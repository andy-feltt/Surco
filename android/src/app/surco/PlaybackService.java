package app.surco;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.VolumeShaper;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayDeque;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/** Rust owns queue, persistence and navigation. This service owns the audio device. */
public final class PlaybackService extends Service {
    private static final String CHANNEL = "playback";
    private static final int NOTIFICATION = 31;
    private static final int IMMUTABLE = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    private static final AudioAttributes MUSIC = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();

    // The app and the service share a process. Queue early commands until the foreground
    // service is created, without sending the whole music library over Android's Binder.
    static PlaybackService active;
    private static final ArrayDeque<JSONObject> initial = new ArrayDeque<>();

    static void apply(Context app, JSONObject state) {
        String action = state.optString("action");
        if (action.isEmpty()) return;
        if (active != null) {
            active.perform(state);
            return;
        }
        if (!initial.isEmpty()) { initial.add(state); return; }
        if (!"play".equals(action)) return;
        initial.add(state);
        try { app.startForegroundService(new Intent(app, PlaybackService.class)); }
        catch (RuntimeException denied) {
            initial.clear();
            Engine.get(app).command(Engine.json("op", "failed"));
            Engine.get(app).error("Abre Surco para iniciar la reproducción.");
        }
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService artwork = Executors.newSingleThreadExecutor();
    private final Runnable expire = () -> stopSelf();
    private Engine engine;
    private AudioManager audio;
    private AudioFocusRequest focus;
    private MediaSession session;
    private PendingIntent open;
    private MediaPlayer player;
    private boolean ready, playing, resumeOnGain;
    private long position, duration;
    private int ticks;
    private String id = "", title = "Surco", artist = "";
    private Bitmap cover;
    // The second decoder is either preloading the next song or finishing the
    // previous one. Only the main looper touches either player.
    private MediaPlayer incoming, tail;
    private VolumeShaper fadeIn, fadeOut;
    private String plannedId = "";
    private long plannedMs, planGuard, overlapMs;
    private boolean incomingReady, preloadFailed, advancing, completed, seeking;
    private final Runnable checkTransition = this::prepareTransition;
    private final Runnable blend = this::updateBlend;

    private final BroadcastReceiver unplug = new BroadcastReceiver() {
        @Override public void onReceive(Context ctx, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                resumeOnGain = false;
                if (playing) command("pause");
            }
        }
    };

    private final MediaSession.Callback remote = new MediaSession.Callback() {
        @Override public void onPlay() { command("play"); }
        @Override public void onPause() { command("pause"); }
        @Override public void onSkipToNext() { command("next"); }
        @Override public void onSkipToPrevious() { command("prev"); }
        @Override public void onStop() { command("pause"); }
        @Override public void onSeekTo(long pos) {
            engine.command(Engine.json("op", "seek", "position", Math.max(0L, pos)));
        }
    };

    private void command(String op) { engine.command(Engine.json("op", op)); }

    @Override public void onCreate() {
        super.onCreate();
        engine = Engine.get(this);
        open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), IMMUTABLE);
        audio = getSystemService(AudioManager.class);
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(MUSIC).setOnAudioFocusChangeListener(this::focusChanged, main).build();
        session = new MediaSession(this, "Surco");
        session.setCallback(remote, main);
        session.setSessionActivity(open);
        session.setActive(true);
        getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CHANNEL, "Reproducción", NotificationManager.IMPORTANCE_LOW));
        IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(unplug, filter, RECEIVER_NOT_EXPORTED);
        else registerReceiver(unplug, filter);
        active = this;
        while (!initial.isEmpty()) perform(initial.removeFirst());
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if ("play".equals(action) || "pause".equals(action)
                || "next".equals(action) || "prev".equals(action)) command(action);
        if (player == null && !playing) expireSoon();
        return START_NOT_STICKY;
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    private void focusChanged(int change) {
        if (change == AudioManager.AUDIOFOCUS_GAIN) {
            boolean resume = resumeOnGain;
            resumeOnGain = false;
            if (resume) command("play");
        } else if (change == AudioManager.AUDIOFOCUS_LOSS
                || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            resumeOnGain = playing && change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT;
            if (playing) command("pause");
        }
    }

    private void perform(JSONObject state) {
        String action = state.optString("action");
        long pos = Math.max(0, state.optLong("position"));
        try {
            switch (action) {
                case "play": play(state, pos); break;
                case "crossfade": promote(state); break;
                case "pause": pause(); break;
                case "seek":
                    if (id.equals(state.optString("current"))) {
                        position = pos;
                        if (ready) seek(pos);
                        updateSession();
                    }
                    break;
                case "stop": finishPlayback(); break;
            }
            // Updates to repeat, shuffle, the queue or the slider use action "none".
            if (id.equals(state.optString("current"))) plan(state);
        } catch (RuntimeException | IOException bad) {
            fail("No se pudo reproducir el archivo Opus.");
        }
    }

    private void metadata(JSONObject state, String wanted) {
        id = wanted;
        cover = null;
        title = "Surco";
        artist = "";
        duration = 0;
        JSONArray all = state.optJSONArray("tracks");
        for (int i = 0; all != null && i < all.length(); i++) {
            JSONObject track = all.optJSONObject(i);
            if (track != null && id.equals(track.optString("id"))) {
                title = track.optString("title", title);
                artist = track.optString("artist", artist);
                duration = track.optLong("duration");
                break;
            }
        }
        artwork.execute(() -> loadCover(wanted));
    }

    private void play(JSONObject state, long pos) throws IOException {
        String wanted = state.optString("current");
        if (!wanted.matches("[a-zA-Z0-9_-]{1,100}")) throw new IOException();
        if (!id.equals(wanted)) {
            releasePlayer();
            metadata(state, wanted);
        }
        main.removeCallbacks(expire);
        position = pos;
        completed = false;
        playing = true;
        resumeOnGain = false;
        // On Android 15, the service must be in the foreground before requesting focus.
        publish();
        if (audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            fail("Otra aplicación tiene el control del audio.");
            return;
        }
        if (player != null) {
            if (ready) {
                if ((pos == 0 && tail == null) || Math.abs(player.getCurrentPosition() - pos) > 250)
                    seek(pos);
                start();
            }
            return;
        }
        player = new MediaPlayer();
        prepare(player, id);
    }

    private void prepare(MediaPlayer decoder, String track) throws IOException {
        decoder.setAudioAttributes(MUSIC);
        decoder.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
        decoder.setOnErrorListener((which, what, extra) -> {
            if (which == incoming) abandonPreload();
            else if (which == tail) {
                finishBlend();
                armTransition();
            }
            else if (which == player) fail("Android no pudo decodificar esta canción.");
            return true;
        });
        decoder.setOnCompletionListener(which -> {
            if (which == tail) {
                finishBlend();
                armTransition();
                return;
            }
            if (which != player) return;
            if (advancing) {
                // Never advance twice when Rust is still confirming the new track.
                completed = true;
                main.removeCallbacks(clock);
            } else endTrack();
        });
        decoder.setOnSeekCompleteListener(which -> {
            if (which == player) {
                seeking = false;
                armTransition();
            }
        });
        decoder.setOnPreparedListener(which -> {
            if (which == incoming) {
                incomingReady = true;
                armTransition();
                return;
            }
            if (which != player) return;
            try {
                ready = true;
                if (which.getDuration() > 0) duration = which.getDuration();
                if (position > 0) seek(position);
                if (playing) start();
                else publish();
            } catch (RuntimeException ex) { fail("No se pudo iniciar la canción."); }
        });
        try (FileInputStream file = new FileInputStream(new File(engine.files, track + ".opus"))) {
            decoder.setDataSource(file.getFD());
        }
        decoder.prepareAsync();
    }

    private void endTrack() {
        savePosition();
        releasePlayer();
        playing = false;
        command("ended");
        expireSoon();
    }

    private void seek(long pos) {
        finishBlend();
        discardIncoming();
        seeking = true;
        completed = false;
        player.seekTo(pos, MediaPlayer.SEEK_CLOSEST);
    }

    private void start() {
        player.start();
        if (tail != null) {
            try { tail.start(); updateBlend(); }
            catch (RuntimeException unavailable) { finishBlend(); }
        }
        publish();
        main.removeCallbacks(clock);
        main.postDelayed(clock, 500);
        armTransition();
    }

    private void pause() {
        main.removeCallbacks(clock);
        main.removeCallbacks(blend);
        discardIncoming();
        if (ready && playing) {
            player.pause();
            if (tail != null) {
                try { tail.pause(); }
                catch (RuntimeException unavailable) { finishBlend(); }
            }
            savePosition();
        }
        playing = false;
        if (!resumeOnGain) audio.abandonAudioFocusRequest(focus);
        if (player == null) { finishPlayback(); return; }
        publish();
        main.removeCallbacks(expire);
        main.postDelayed(expire, 5 * 60 * 1000);
    }

    private void plan(JSONObject state) {
        if (state.optInt("crossfade") == 0 && tail != null) finishBlend();
        JSONObject transition = state.optJSONObject("transition");
        String next = transition == null ? "" : transition.optString("id");
        long length = transition == null ? 0 : transition.optLong("ms");
        planGuard = transition == null ? 0 : transition.optLong("guard");
        if (!playing || id.equals(next) || !next.matches("[a-zA-Z0-9_-]{1,100}")
                || length <= 0 || length > 12000) {
            next = "";
            length = 0;
        }
        if (plannedId.equals(next) && plannedMs == length) return;
        if (!plannedId.equals(next)) discardIncoming();
        plannedId = next;
        plannedMs = length;
        preloadFailed = false;
        armTransition();
    }

    private void armTransition() {
        main.removeCallbacks(checkTransition);
        if (canAdvance()) main.post(checkTransition);
    }

    private boolean canAdvance() {
        return playing && ready && !seeking && !completed && !advancing && !preloadFailed
                && plannedMs > 0 && tail == null;
    }

    private void prepareTransition() {
        if (!canAdvance()) return;
        try {
            long remaining = duration - player.getCurrentPosition();
            long until = remaining - plannedMs;
            if (until > 4000) {
                // Most of the track uses one decoder. Recheck its position when
                // the preload window opens, rather than polling continuously.
                main.postDelayed(checkTransition, until - 4000);
            } else if (incoming == null) {
                incoming = new MediaPlayer();
                prepare(incoming, plannedId);
            } else if (incomingReady && until > 0) {
                main.postDelayed(checkTransition, until);
            } else if (incomingReady && remaining > 0) {
                advancing = true;
                engine.command(Engine.json("op", "crossfade_advance",
                        "from", id, "id", plannedId, "position", 0L, "guard", planGuard));
            }
        } catch (IOException | RuntimeException unavailable) {
            // Leave the current track intact. Its natural completion will use
            // the usual single-player path if another decoder is unavailable.
            abandonPreload();
        }
    }

    private void discardIncoming() {
        main.removeCallbacks(checkTransition);
        if (incoming != null) incoming.release();
        incoming = null;
        incomingReady = false;
    }

    private void abandonPreload() {
        discardIncoming();
        preloadFailed = true;
    }

    // A queued pause, skip or queue edit can invalidate the proposal in Rust.
    static void cancelAdvance() {
        PlaybackService service = active;
        if (service == null || !service.advancing) return;
        service.advancing = false;
        if (service.completed && service.playing) service.endTrack();
        else service.armTransition();
    }

    private void promote(JSONObject state) throws IOException {
        advancing = false;
        String next = state.optString("current");
        if (!playing || !ready || !incomingReady || !next.equals(plannedId)) {
            play(state, state.optLong("position"));
            return;
        }
        overlapMs = completed ? 0 : Math.min(plannedMs, duration - player.getCurrentPosition());
        completed = false;
        tail = player;
        player = incoming;
        incoming = null;
        incomingReady = false;
        plannedId = "";
        plannedMs = 0;
        position = 0;
        metadata(state, next);
        if (player.getDuration() > 0) duration = player.getDuration();
        if (overlapMs <= 0) finishBlend();
        else {
            // Mirrored sine curves run on the audio clock, including when the
            // activity is in the background or both streams have been paused.
            try {
                VolumeShaper.Configuration up = new VolumeShaper.Configuration.Builder(
                        VolumeShaper.Configuration.SINE_RAMP).setDuration(overlapMs).build();
                VolumeShaper.Configuration down = new VolumeShaper.Configuration.Builder(up)
                        .reflectTimes().build();
                fadeIn = player.createVolumeShaper(up);
                fadeOut = tail.createVolumeShaper(down);
                fadeIn.apply(VolumeShaper.Operation.PLAY);
                fadeOut.apply(VolumeShaper.Operation.PLAY);
            } catch (RuntimeException unsupported) {
                closeShapes();
                player.setVolume(0, 0);
            }
        }
        player.start();
        updateBlend();
        publish();
        main.removeCallbacks(clock);
        main.postDelayed(clock, 500);
    }

    private void updateBlend() {
        main.removeCallbacks(blend);
        if (tail == null || !playing) return;
        try {
            long elapsed = player.getCurrentPosition();
            if (elapsed < overlapMs) {
                if (fadeIn == null) {
                    // Some device decoders do not support VolumeShaper.
                    double angle = Math.PI * 0.5 * elapsed / overlapMs;
                    float up = (float) Math.sin(angle), down = (float) Math.cos(angle);
                    player.setVolume(up, up);
                    tail.setVolume(down, down);
                }
                main.postDelayed(blend, fadeIn == null ? 20 : overlapMs - elapsed);
                return;
            }
        } catch (RuntimeException unavailable) { /* Retire the old decoder. */ }
        finishBlend();
        armTransition();
    }

    private void closeShapes() {
        try { if (fadeIn != null) fadeIn.close(); } catch (RuntimeException ignored) { }
        try { if (fadeOut != null) fadeOut.close(); } catch (RuntimeException ignored) { }
        fadeIn = fadeOut = null;
    }

    private void finishBlend() {
        main.removeCallbacks(blend);
        if (tail == null) return;
        try { tail.setVolume(0, 0); } catch (RuntimeException ignored) { }
        closeShapes();
        tail.release();
        tail = null;
        try { player.setVolume(1, 1); } catch (RuntimeException ignored) { }
    }

    private final Runnable clock = new Runnable() {
        @Override public void run() {
            if (!ready || !playing) return;
            try {
                position = player.getCurrentPosition();
                engine.emit(Engine.json("type", "time", "id", id, "position", position, "duration", duration));
                if (!seeking && ++ticks % 5 == 0) engine.tick(id, position);
                main.postDelayed(this, 500);
            } catch (IllegalStateException bad) { fail("Se interrumpió la reproducción."); }
        }
    };

    // A visible lyric sheet can follow the decoder more closely than the 500 ms progress ticks.
    // The UI and MediaPlayer callbacks both run on the main looper.
    long lyricTime(String track) {
        if (!ready || !playing || !id.equals(track)) return -1;
        try { return player.getCurrentPosition(); }
        catch (IllegalStateException unavailable) { return -1; }
    }

    void savePosition() {
        if (!ready || !playing || seeking) return;
        try {
            position = player.getCurrentPosition();
            engine.tick(id, position);
        } catch (IllegalStateException ignored) { }
    }

    private void expireSoon() {
        main.removeCallbacks(expire);
        main.postDelayed(expire, 2000);
    }

    private void fail(String reason) {
        finishPlayback();
        command("failed");
        engine.error(reason);
    }

    private void releasePlayer() {
        main.removeCallbacks(clock);
        discardIncoming();
        finishBlend();
        plannedId = "";
        plannedMs = 0;
        seeking = preloadFailed = advancing = completed = false;
        if (player != null) player.release();
        player = null;
        ready = false;
    }

    private void finishPlayback() {
        releasePlayer();
        playing = resumeOnGain = false;
        audio.abandonAudioFocusRequest(focus);
        session.setPlaybackState(new PlaybackState.Builder()
                .setState(PlaybackState.STATE_STOPPED, 0, 0f).build());
        stopForeground(STOP_FOREGROUND_REMOVE);
        expireSoon();
    }

    private void updateSession() {
        int state = !playing ? PlaybackState.STATE_PAUSED :
                (ready ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_BUFFERING);
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_PLAY
                        | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_SEEK_TO
                        | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
                .setState(state, position, playing && ready ? 1f : 0f).build());
    }

    private Notification.Action action(int icon, String label, String op) {
        PendingIntent pending = PendingIntent.getService(this, 0,
                new Intent(this, PlaybackService.class).setAction(op), IMMUTABLE);
        return new Notification.Action.Builder(icon, label, pending).build();
    }

    private void publish() {
        MediaMetadata.Builder metadata = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, duration);
        if (cover != null) metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, cover);
        session.setMetadata(metadata.build());
        updateSession();
        Notification.Builder builder = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(getResources().getIdentifier("icon_mark", "drawable", getPackageName()))
                .setContentTitle(title).setContentText(artist)
                .setContentIntent(open).setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_TRANSPORT).setOngoing(playing)
                .addAction(action(android.R.drawable.ic_media_previous, "Anterior", "prev"))
                .addAction(playing ? action(android.R.drawable.ic_media_pause, "Pausar", "pause")
                        : action(android.R.drawable.ic_media_play, "Reproducir", "play"))
                .addAction(action(android.R.drawable.ic_media_next, "Siguiente", "next"))
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));
        if (cover != null) builder.setLargeIcon(cover);
        startForeground(NOTIFICATION, builder.build());
    }

    private InputStream coverFile(String track) throws IOException {
        if (track.matches("demo[123]")) return getAssets().open("covers/" + track + ".jpg");
        return new FileInputStream(new File(engine.files, track + ".jpg"));
    }

    // Avoid decoding e.g. a 4000 px embedded album cover at full size for a notification.
    private void loadCover(String track) {
        try {
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inJustDecodeBounds = true;
            try (InputStream in = coverFile(track)) { BitmapFactory.decodeStream(in, null, options); }
            if (options.outWidth <= 0 || options.outHeight <= 0) return;
            options.inJustDecodeBounds = false;
            options.inSampleSize = 1;
            while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > 384)
                options.inSampleSize *= 2;
            try (InputStream in = coverFile(track)) {
                Bitmap bitmap = BitmapFactory.decodeStream(in, null, options);
                if (bitmap != null) main.post(() -> {
                    if (active == this && id.equals(track) && player != null) {
                        cover = bitmap;
                        publish();
                    }
                });
            }
        } catch (IOException | RuntimeException ignored) { }
    }

    @Override public void onDestroy() {
        active = null;
        savePosition();
        if (playing) command("pause");
        releasePlayer();
        audio.abandonAudioFocusRequest(focus);
        main.removeCallbacksAndMessages(null);
        session.release();
        unregisterReceiver(unplug);
        artwork.shutdownNow();
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
