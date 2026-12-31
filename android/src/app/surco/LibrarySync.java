package app.surco;

import android.content.SharedPreferences;
import android.os.Handler;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.text.DateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** One opt-in sync coordinator for the process, independent of activity recreation.
 *  Only the scheduled Round does network I/O. All scheduling runs on the main looper. */
final class LibrarySync {
    private static final String ENABLED = "sync_enabled";
    private static final Pattern AUDIO_ID = Pattern.compile(
            "(?:yt[0-9a-fA-F]{22}|sp[0-9a-fA-F]{44}|pc[0-9a-fA-F]{16}|"
          + "[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})");
    private final Engine engine;
    private final SharedPreferences prefs;
    private final Handler main;
    private final ExecutorService transfers;
    private final Runnable start = this::request;
    private boolean foreground, again;
    private Round active;
    private String status = "";

    LibrarySync(Engine engine, SharedPreferences prefs, Handler main, ExecutorService transfers) {
        this.engine = engine;
        this.prefs = prefs;
        this.main = main;
        this.transfers = transfers;
    }

    boolean enabled() { return prefs.getBoolean(ENABLED, false); }
    boolean busy() { return active != null && !active.cancelled; }
    String status() { return status; }

    void enable(boolean on) {
        prefs.edit().putBoolean(ENABLED, on).apply();
        status = "";
        if (on) request();
        else stop();
    }

    void foreground(boolean visible) {
        foreground = visible;
        if (visible) request();
        else stop();
    }

    private void stop() {
        main.removeCallbacks(start);
        again = false;
        if (active != null) {
            active.cancelled = true;
            HttpURLConnection connection = active.connection;
            if (connection != null) transfers.execute(connection::disconnect);
        }
    }

    void changed() {
        if (!foreground || !enabled()) return;
        main.removeCallbacks(start);
        main.postDelayed(start, 800);
    }

    void request() {
        main.removeCallbacks(start);
        if (!foreground || !enabled()) return;
        if (active != null) { again = true; return; }
        active = new Round(prefs.getString("base", ""), prefs.getString("code", ""));
        status = "Comprobando la conexión…";
        engine.emit(Engine.json("type", "sync"));
        transfers.execute(active);
    }

    private void finish(Round round, String message) {
        if (round != active) return;
        active = null;
        if (!enabled() || !foreground) return;
        if (!round.cancelled) {
            status = message;
            engine.emit(Engine.json("type", "sync", "connected", round.connected));
        }
        main.removeCallbacks(start);
        main.postDelayed(start, again ? 100 : 15000);
        again = false;
    }

    private static final class Problem extends IOException {
        Problem(String message) { super(message); }
    }

    private final class Round implements Runnable {
        String base;
        final String key;
        volatile boolean cancelled;
        volatile HttpURLConnection connection;
        boolean connected;
        int sent, received, lyricsSent, lyricsReceived;
        String partialError;

        Round(String base, String key) {
            this.base = base;
            this.key = key;
        }

        @Override public void run() {
            String message;
            try {
                exchange();
                String time = DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date());
                message = partialError == null ? "Sincronizada a las " + time : "Sincronización parcial. " + partialError;
                if (sent + received > 0) message += "\nEnviadas " + sent + " · Recibidas " + received;
                if (lyricsSent + lyricsReceived > 0)
                    message += "\nLetras enviadas " + lyricsSent + " · Recibidas " + lyricsReceived;
            } catch (Problem problem) {
                message = problem.getMessage();
            } catch (LanLink.Unavailable lost) {
                message = lost.getMessage();
            } catch (SocketTimeoutException timeout) {
                connected = false;
                message = "La PC tardó en responder. Se reintentará automáticamente.";
            } catch (IllegalArgumentException badAddress) {
                message = "Revisa la dirección local y la clave de conexión.";
            } catch (JSONException invalid) {
                message = "Respuesta incompatible. Actualiza el servidor de Surco.";
            } catch (IOException unavailable) {
                connected = false;
                message = "Sin conexión con la PC. Se reintentará al volver a la red.";
            } catch (Exception local) {
                message = "No se pudo actualizar la biblioteca. Comprueba el espacio libre.";
            }
            String result = message;
            main.post(() -> finish(this, result));
        }

        private void check() throws InterruptedIOException {
            if (cancelled) throw new InterruptedIOException();
        }

        private void progress(String message) {
            main.post(() -> {
                if (active == this && !cancelled) {
                    status = message;
                    engine.emit(Engine.json("type", "sync"));
                }
            });
        }

        private HttpURLConnection open(String path, boolean audio) throws IOException {
            check();
            connection = PcClient.open(base, key, path, audio);
            check();
            return connection;
        }

        private void requireSuccess(HttpURLConnection http) throws IOException {
            String error = PcClient.responseError(http);
            if (error != null) throw new Problem(error);
        }

        private JSONObject json(String path, JSONObject payload) throws Exception {
            HttpURLConnection http = open(path, false);
            try {
                if (payload != null) PcClient.postJson(http, payload);
                requireSuccess(http);
                try (InputStream input = http.getInputStream()) {
                    return PcClient.readJson(input);
                }
            } finally { http.disconnect(); }
        }

        private void upload(String id) throws IOException {
            File file = new File(engine.files, id + ".opus");
            if (!file.isFile()) return; // User removed it after the snapshot.
            HttpURLConnection http = open("/sync/audio/" + id, true);
            try (FileInputStream input = new FileInputStream(file)) {
                http.setRequestMethod("PUT");
                http.setDoOutput(true);
                http.setRequestProperty("Content-Type", "audio/ogg");
                http.setFixedLengthStreamingMode(file.length());
                try (OutputStream output = http.getOutputStream()) {
                    byte[] buffer = new byte[65536];
                    int n;
                    while ((n = input.read(buffer)) != -1) {
                        check();
                        output.write(buffer, 0, n);
                    }
                }
                requireSuccess(http);
                sent++;
            } finally { http.disconnect(); }
        }

        private void download(String id, String title) throws Exception {
            HttpURLConnection http = open("/sync/audio/" + id, true);
            File temp = null;
            try {
                requireSuccess(http);
                try (InputStream input = http.getInputStream()) {
                    temp = engine.copy(input, http.getContentLengthLong());
                }
                check();
                String problem = engine.install(temp, id, title + ".opus", true);
                if (problem != null) throw new Problem(problem);
                received++;
            } finally {
                if (temp != null) temp.delete();
                http.disconnect();
            }
        }

        private void exchangeLyrics(JSONObject catalog, Set<String> onlyNew) throws Exception {
            if (catalog == null) {
                partialError = "Actualiza el servidor de la PC para sincronizar las letras.";
                return;
            }
            JSONObject plan = engine.syncDocument(Engine.json("op","sync_lyrics_plan","tracks",catalog));
            for (String direction : new String[]{"upload","download"}) {
                if (onlyNew != null && "upload".equals(direction)) continue;
                JSONArray ids = plan.getJSONArray(direction);
                for (int n = 0; n < ids.length(); n++) {
                    check();
                    String id = ids.getString(n);
                    if (onlyNew != null && !onlyNew.contains(id)) continue;
                    if (!AUDIO_ID.matcher(id).matches() && !id.matches("demo[123]")) continue;
                    String path = "/sync/lyrics/" + id;
                    try {
                        if ("download".equals(direction)) {
                            JSONObject document = json(path, null);
                            check();
                            JSONObject applied = engine.syncDocument(Engine.json("op","sync_lyrics_apply","id",id,
                                    "document",document));
                            if ("error".equals(applied.optString("type"))) throw new Problem(applied.optString("message"));
                            if ("lyrics_changed".equals(applied.optString("type"))) lyricsReceived++;
                        } else {
                            JSONObject current = engine.syncDocument(Engine.json("op","sync_lyrics_get","id",id));
                            if ("unchanged".equals(current.optString("type"))) continue;
                            if ("error".equals(current.optString("type"))) throw new Problem(current.optString("message"));
                            HttpURLConnection http = open(path, false);
                            try {
                                PcClient.sendJson(http, current.getJSONObject("document"), "PUT");
                                requireSuccess(http);
                                try (InputStream input = http.getInputStream()) {
                                    if (!PcClient.readJson(input).optBoolean("ok"))
                                        throw new Problem("La PC no confirmó la recepción de la letra.");
                                    lyricsSent++;
                                }
                            } finally { http.disconnect(); }
                        }
                    } catch (Problem problem) { partialError = problem.getMessage(); }
                    catch (JSONException malformed) { partialError = "Se recibió una letra no válida."; }
                }
            }
        }

        private void exchangeStats() throws Exception {
            try {
                check();
                JSONObject payload = engine.syncDocument(Engine.json("op", "stats_export"));
                if ("error".equals(payload.optString("type"))) throw new IOException();
                JSONObject reply = json("/sync/stats", payload);
                check();
                JSONObject applied = engine.syncDocument(Engine.json("op", "stats_apply", "data", reply));
                if ("error".equals(applied.optString("type"))) throw new IOException();
            } catch (Exception problem) {
                check();
                if (partialError == null) partialError = "Las estadísticas se reintentarán en la próxima conexión.";
            }
        }

        private void exchange() throws Exception {
            base = engine.lan.resolve(base, key);
            JSONObject health = json("/health", null);
            if (!health.optBoolean("ok") || !"Surco".equals(health.optString("name")))
                throw new Problem("La dirección no corresponde a un servidor Surco.");
            connected = true;
            if (health.optInt("sync") != 1)
                throw new Problem("Actualiza el servidor de Surco en la PC para sincronizar.");

            check();
            JSONObject snapshot = engine.syncCall("sync_export", null);
            JSONObject local = snapshot.getJSONObject("tracks");
            JSONObject reply = json("/sync", snapshot);
            // A slow playlist, missing Opus file or interrupted transfer must not
            // starve an already imported lyric waiting to leave this device.
            exchangeLyrics(reply.optJSONObject("lyrics"), null);
            if (health.optInt("stats") == 1) exchangeStats();
            JSONArray upload = reply.getJSONArray("upload");
            Set<String> seen = new HashSet<>();
            for (int i = 0; i < upload.length(); i++) {
                check();
                String id = upload.getString(i);
                // Never let an HTTP response choose arbitrary files in the app's data directory.
                if (!AUDIO_ID.matcher(id).matches() || !local.has(id) || !seen.add(id)) continue;
                progress("Enviando a la PC · " + (i + 1) + " de " + upload.length());
                try { upload(id); }
                catch (Problem problem) { partialError = problem.getMessage(); }
            }
            check();
            if (sent > 0) reply = json("/sync", engine.syncCall("sync_export", null));
            JSONObject remote = reply.getJSONObject("tracks");
            JSONArray download = engine.syncCall("sync_plan", remote).getJSONArray("download");
            Set<String> installed = new HashSet<>();
            for (int i = 0; i < download.length(); i++) {
                check();
                String id = download.getString(i);
                if (!AUDIO_ID.matcher(id).matches() || !remote.has(id)) continue;
                progress("Recibiendo de la PC · " + (i + 1) + " de " + download.length());
                try {
                    download(id, remote.getJSONObject(id).optString("name", id));
                    installed.add(id);
                }
                catch (Problem problem) { partialError = problem.getMessage(); }
            }
            check();
            engine.syncCall("sync_apply", remote);
            check();
            if (!installed.isEmpty()) exchangeLyrics(reply.optJSONObject("lyrics"), installed);
        }
    }
}

