package app.surco;

import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Only an explicit search contacts LRCLIB. No audio or PC credentials leave the device here. */
final class LyricsClient {
    private final Context app;
    private final Engine engine;
    private final Handler main;
    private final ExecutorService transfers;
    private final ConcurrentHashMap<String, Long> pending = new ConcurrentHashMap<>();
    private final java.util.Set<String> reload = new java.util.HashSet<>();
    private long sequence;

    LyricsClient(Context app, Engine engine, Handler main, ExecutorService transfers) {
        this.app = app;
        this.engine = engine;
        this.main = main;
        this.transfers = transfers;
    }

    void load(String id) {
        // A pending import or search survives rotation and will notify the new screen.
        if (!pending.containsKey(id)) start("lyrics", id, 0, null);
    }
    void refresh(String id) {
        if (pending.containsKey(id)) reload.add(id);
        else load(id);
    }

    void search(String id) { start("lyrics_query", id, 0, null); }
    void pick(String id, Uri file) { start("lyrics_import", id, 0, file); }
    void adjust(String id, int offset) { start("lyrics_offset", id, offset, null); }

    boolean current(JSONObject request) {
        return Long.valueOf(request.optLong("req")).equals(pending.get(request.optString("id")));
    }

    private void start(String op, String id, int offset, Uri file) {
        if (id.isEmpty()) return;
        long req = ++sequence;
        pending.put(id, req);
        transfers.execute(() -> {
            JSONObject command = Engine.json("op", op, "id", id, "req", req);
            if (!current(command)) return;
            JSONObject result;
            try {
                if (file != null) command.put("text", readFile(file));
                if ("lyrics_offset".equals(op)) command.put("offset", offset);
                result = engine.lyricsCall(command);
                if (result == null) return;
                if ("lyrics_query".equals(op) && "lyrics_query".equals(result.optString("type"))) {
                    if (!current(command)) return;
                    JSONArray candidates = searchRemote(result.optString("url"));
                    if (!current(command)) return;
                    result = engine.lyricsCall(Engine.json("op", "lyrics_result", "id", id,
                            "req", req, "revision", result.getLong("revision"), "results", candidates));
                    if (result == null) return;
                }
                if (!"lyrics".equals(result.optString("type")) || !id.equals(result.optString("id"))
                        || req != result.optLong("req", -1))
                    throw new Issue("No se pudo abrir la letra de esta canción.");
            } catch (Issue problem) {
                result = error(id, problem.getMessage());
            } catch (SocketTimeoutException timeout) {
                result = error(id, "LRCLIB tardó en responder. Vuelve a intentarlo.");
            } catch (Exception problem) {
                result = error(id, file != null ? "Elige un archivo .lrc o .txt con texto UTF-8."
                        : "lyrics_query".equals(op) ? "No se pudo consultar LRCLIB. Revisa tu conexión."
                        : "No se pudo abrir o guardar la letra en este teléfono.");
            }
            JSONObject answer = result;
            // If the screen was recreated during a failed search or import,
            // the previous file is still on disk, but is no longer in the view.
            if (!"lyrics".equals(op) && "error".equals(answer.optString("kind"))) {
                try { answer.put("restore", true); } catch (JSONException ignored) {}
            }
            main.post(() -> {
                if (pending.remove(id, req)) {
                    if (file != null && !"error".equals(answer.optString("kind"))) {
                        try { answer.put("imported", true); } catch (JSONException ignored) {}
                    }
                    engine.deliverLyrics(answer);
                    if (reload.remove(id)) load(id);
                }
            });
        });
    }

    private static final class Issue extends IOException {
        private static final long serialVersionUID = 1L;
        Issue(String message) { super(message); }
    }

    private static JSONObject error(String id, String message) {
        return Engine.json("type", "lyrics", "id", id, "kind", "error", "message", message);
    }

    private String readFile(Uri uri) throws IOException {
        if (!"content".equals(uri.getScheme())) throw new IOException();
        try (InputStream input = app.getContentResolver().openInputStream(uri)) {
            String text = read(input, 256 * 1024, "El archivo debe ocupar como máximo 256 KiB.");
            if (text.indexOf('\0') >= 0 || text.trim().isEmpty()) throw new IOException();
            return text;
        }
    }

    private static JSONArray searchRemote(String address) throws IOException, JSONException {
        if (!address.startsWith("https://lrclib.net/api/search?")) throw new IOException();
        HttpsURLConnection connection = (HttpsURLConnection) new URL(address).openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setConnectTimeout(7000);
        connection.setReadTimeout(12000);
        connection.setRequestProperty("User-Agent", "Surco/1.2 (Android)");
        connection.setRequestProperty("Accept", "application/json");
        try {
            int status = connection.getResponseCode();
            if (status == 429) throw new Issue("LRCLIB recibió muchas consultas. Inténtalo en unos minutos.");
            if (status == 404 || status == 204) return new JSONArray();
            if (status != 200) throw new Issue("LRCLIB no está disponible. Inténtalo más tarde.");
            try (InputStream input = connection.getInputStream()) {
                return new JSONArray(read(input, 4 * 1024 * 1024, "La respuesta de LRCLIB es demasiado grande."));
            }
        } finally { connection.disconnect(); }
    }

    private static String read(InputStream input, int limit, String message) throws IOException {
        if (input == null) throw new IOException();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int count;
        while ((count = input.read(buf)) != -1) {
            if (bytes.size() + count > limit) throw new Issue(message);
            bytes.write(buf, 0, count);
        }
        return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes.toByteArray())).toString();
    }
}
