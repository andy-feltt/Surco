package app.surco;

import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

/** One serial owner for all JNI calls, even with no activity and a running media session. */
final class Engine {
    private static Engine instance;
    static synchronized Engine get(Context context) {
        if (instance == null) instance = new Engine(context.getApplicationContext());
        return instance;
    }

    static JSONObject json(Object... fields) {
        JSONObject answer = new JSONObject();
        try {
            for (int i = 0; i < fields.length; i += 2)
                answer.put((String) fields[i], fields[i+1]);
        } catch (JSONException bad) { throw new IllegalArgumentException(bad); }
        return answer;
    }

    private final Context app;
    final File files;
    final LibrarySync sync;
    final LyricsClient lyrics;
    final LanLink lan;
    private static final DateTimeFormatter HOUR = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH", Locale.ROOT);
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService serial = Executors.newSingleThreadExecutor();
    private final ExecutorService transfers = Executors.newFixedThreadPool(3);
    private WeakReference<MainActivity> observer = new WeakReference<>(null);
    private String currentId = "";

    private Engine(Context context) {
        app = context;
        files = app.getFilesDir();
        lan = new LanLink(this, app.getSharedPreferences("surco_pc", 0), main, transfers);
        sync = new LibrarySync(this, app.getSharedPreferences("surco_pc", 0), main, transfers);
        lyrics = new LyricsClient(app, this, main, transfers);
        serial.execute(this::seed);
        serial.execute(() -> call(json("op", "stats_init", "device", "Android")));
    }

    void attach(MainActivity screen) { observer = new WeakReference<>(screen); }
    void detach(MainActivity screen) { if (observer.get() == screen) observer.clear(); }
    private void deliver(String event) {
        MainActivity screen = observer.get();
        if (screen != null) screen.deliver(event);
    }
    void emit(JSONObject event) {
        String text = event.toString();
        main.post(() -> deliver(text));
    }
    void error(String message) { emit(json("type", "error", "message", message)); }

    private void seed() {
        File[] leftovers = files.listFiles((dir, name) ->
                name.startsWith("transfer-") && name.endsWith(".part"));
        if (leftovers != null) for (File file : leftovers) file.delete();
        if (app.getSharedPreferences("surco", 0).getBoolean("seeded", false)) return;
        for (int i = 1; i <= 3; i++) {
            String name = "demo" + i + ".opus";
            File out = new File(files, name);
            if (out.exists()) continue;
            try (InputStream input = app.getAssets().open("demo/" + name)) {
                File temp = copy(input, -1);
                if (!temp.renameTo(out)) { temp.delete(); return; }
            } catch (IOException ex) {
                error("No se pudieron copiar las canciones de muestra.");
                return;
            }
        }
        app.getSharedPreferences("surco", 0).edit().putBoolean("seeded", true).apply();
    }

    private String call(JSONObject command) {
        return MainActivity.core(files.getAbsolutePath(), command.toString());
    }

    // Invoked on the serial executor. Playback operations always run on Android's main looper.
    private JSONObject apply(JSONObject command) throws JSONException {
        String text = call(command);
        JSONObject state = new JSONObject(text);
        boolean normal = "state".equals(state.optString("type"));
        if (normal) currentId = state.optString("current", "");
        main.post(() -> {
            deliver(text);
            if (normal) PlaybackService.apply(app, state);
        });
        return state;
    }

    void command(JSONObject command) {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            main.post(() -> command(command));
            return;
        }
        switch (command.optString("op")) {
            case "pause": case "next": case "prev": case "toggle": case "init":
            case "seek": case "ended": case "session": case "select": case "remove":
            case "crossfade_advance": case "stats":
                savePosition();
        }
        serial.execute(() -> {
            boolean advance = "crossfade_advance".equals(command.optString("op"));
            try {
                JSONObject state = apply(command);
                if (advance && !"state".equals(state.optString("type")))
                    main.post(PlaybackService::cancelAdvance);
                if ("favorite".equals(command.optString("op")) && "state".equals(state.optString("type")))
                    main.post(sync::changed);
            }
            catch (Exception ex) {
                if (advance) main.post(PlaybackService::cancelAdvance);
                error("No se pudo actualizar la biblioteca.");
            }
        });
    }

    void savePosition() {
        PlaybackService player = PlaybackService.active;
        if (player != null) player.savePosition();
    }

    void tick(String id, long millis) {
        String hour = HOUR.format(LocalDateTime.now());
        serial.execute(() -> {
            if (id.equals(currentId)) call(json("op", "tick", "id", id, "position", millis,
                    "device", "Android", "local", hour));
        });
    }

    void network(JSONObject request) {
        transfers.execute(() -> new PcClient(this).send(request));
    }

    // The transfer worker handles JSON and HTTP. Only the JNI call takes the serial lane.
    JSONObject lyricsCall(JSONObject request) throws Exception {
        String json = request.toString();
        String answer = serial.submit(() -> lyrics.current(request)
                ? MainActivity.core(files.getAbsolutePath(), json) : null).get();
        if (answer == null) return null;
        JSONObject result = new JSONObject(answer);
        if ("lyrics".equals(result.optString("type")) && !"error".equals(result.optString("kind"))
                && !"lyrics".equals(request.optString("op"))) main.post(sync::changed);
        return result;
    }

    void deliverLyrics(JSONObject event) {
        MainActivity screen = observer.get();
        if (screen != null) screen.onLyrics(event);
    }

    // A sync worker can wait here, but never hold the serial executor during HTTP or file copies.
    JSONObject syncDocument(JSONObject command) throws Exception {
        String raw = command.toString();
        String answer = serial.submit(() -> MainActivity.core(files.getAbsolutePath(), raw)).get();
        JSONObject result = new JSONObject(answer);
        if ("lyrics_changed".equals(result.optString("type"))) emit(result);
        return result;
    }

    JSONObject syncCall(String op, JSONObject tracks) throws Exception {
        return serial.submit(() -> {
            JSONObject command = json("op", op, "tracks", tracks);
            if (!"sync_apply".equals(op)) return new JSONObject(call(command));
            JSONObject result = apply(command);
            if (result.has("warning") || "error".equals(result.optString("type")))
                throw new IOException();
            return result;
        }).get();
    }

    void importPicked(List<Uri> selected) {
        transfers.execute(() -> {
            int count = 0;
            for (Uri uri : selected) {
                try {
                    if (!"content".equals(uri.getScheme())) throw new IOException();
                    String filename = displayName(uri);
                    try (InputStream input = app.getContentResolver().openInputStream(uri)) {
                        String issue = install(copy(input, -1), UUID.randomUUID().toString(), filename);
                        if (issue == null) count++;
                    }
                } catch (Exception bad) { error("No se pudo leer el archivo seleccionado."); }
            }
            emit(json("type", "picked", "count", count, "errors", selected.size() - count));
        });
    }

    private String displayName(Uri uri) {
        try (Cursor cursor = app.getContentResolver().query(uri,
                new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && cursor.getString(0) != null)
                return cursor.getString(0);
        } catch (RuntimeException ignored) { }
        return "Sin título.opus";
    }

    // Temp and final files share a filesystem. A failed or interrupted transfer never
    // presents a partial .opus file to the library, even after process death.
    File copy(InputStream in, long length) throws IOException {
        final long limit = 512L * 1024 * 1024;
        if (in == null || length > limit) throw new IOException();
        File temp = File.createTempFile("transfer-", ".part", files);
        try (OutputStream out = new FileOutputStream(temp)) {
            byte[] buffer = new byte[65536];
            long size = 0;
            int read;
            while ((read = in.read(buffer)) != -1) {
                size += read;
                if (size > limit) throw new IOException();
                out.write(buffer, 0, read);
            }
            if (size == 0 || (length >= 0 && size != length)) throw new IOException();
            return temp;
        } catch (IOException | RuntimeException ex) {
            temp.delete();
            throw ex;
        }
    }

    // Called only from transfer workers. Serialize final rename and Rust validation.
    String install(File temp, String id, String filename) throws Exception {
        return install(temp, id, filename, false);
    }
    String install(File temp, String id, String filename, boolean fromSync) throws Exception {
        return serial.submit(() -> {
            File out = new File(files, id + ".opus");
            try {
                if (out.isFile()) return null;
                if (!temp.renameTo(out)) throw new IOException();
                boolean valid = false;
                try {
                    JSONObject state = apply(json("op", "import", "id", id, "filename", filename));
                    valid = "state".equals(state.optString("type"));
                    if (valid && !fromSync) main.post(sync::changed);
                    return valid ? null : state.optString("message", "El archivo no es Opus.");
                } finally {
                    if (!valid) {
                        out.delete();
                        new File(files, id + ".jpg").delete();
                    }
                }
            } finally { temp.delete(); }
        }).get();
    }
}
