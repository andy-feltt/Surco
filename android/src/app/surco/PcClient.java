package app.surco;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

/** No general-purpose HTTP proxy is exposed to JavaScript. */
final class PcClient {
    private static final Pattern BASE = Pattern.compile(
            "http://([0-9]{1,3}(?:[.][0-9]{1,3}){3}|localhost)(?::([0-9]{1,5}))?/?");
    private final Engine engine;

    PcClient(Engine owner) { engine = owner; }

    static String localServer(String base) {
        Matcher parts = BASE.matcher(base.trim());
        if (!parts.matches()) throw new IllegalArgumentException();
        String host = parts.group(1);
        if ("localhost".equals(host)) host = "127.0.0.1";
        String[] bytes = host.split("[.]");
        for (String component : bytes) {
            if ((component.length() > 1 && component.startsWith("0"))
                    || Integer.parseInt(component) > 255) throw new IllegalArgumentException();
        }
        int a = Integer.parseInt(bytes[0]), b = Integer.parseInt(bytes[1]);
        int port = parts.group(2) == null ? 80 : Integer.parseInt(parts.group(2));
        if (port < 1 || port > 65535 || !(a == 10 || a == 127
                || (a == 192 && b == 168) || (a == 172 && b >= 16 && b <= 31)))
            throw new IllegalArgumentException();
        return "http://" + host + ":" + port;
    }

    // Both downloads and sync must stay on the paired LAN endpoint, including
    // for binary PUTs. Never forward the key (or the music) on a redirect.
    static HttpURLConnection open(String base, String key, String path, boolean audio) throws IOException {
        if (!key.matches("[a-zA-Z0-9_-]{1,128}")) throw new IllegalArgumentException();
        HttpURLConnection http = (HttpURLConnection)new URL(localServer(base) + path).openConnection(Proxy.NO_PROXY);
        http.setConnectTimeout(6000);
        http.setReadTimeout(audio ? 45000 : 12000);
        http.setInstanceFollowRedirects(false);
        http.setUseCaches(false);
        http.setRequestProperty("X-Surco-Key", key);
        http.setRequestProperty("Accept-Encoding", "identity");
        return http;
    }

    static void postJson(HttpURLConnection http, JSONObject content) throws IOException {
        sendJson(http, content, "POST");
    }

    static void sendJson(HttpURLConnection http, JSONObject content, String method) throws IOException {
        byte[] body = content.toString().getBytes(StandardCharsets.UTF_8);
        http.setRequestMethod(method);
        http.setRequestProperty("Content-Type", "application/json; charset=utf-8");
        http.setDoOutput(true);
        http.setFixedLengthStreamingMode(body.length);
        try (OutputStream output = http.getOutputStream()) { output.write(body); }
    }

    static String responseError(HttpURLConnection http) throws IOException {
        int status = http.getResponseCode();
        if (status >= 200 && status < 300) return null;
        String issue = status == 401 || status == 403
                ? "Clave incorrecta. Comprueba la clave de la PC."
                : "El servidor respondió con código " + status + ".";
        try (InputStream error = http.getErrorStream()) {
            if (error != null) issue = readJson(error).optString("error", issue);
        } catch (IOException | JSONException ignored) { }
        return issue;
    }

    void send(JSONObject request) {
        long req = request.optLong("req", -1);
        HttpURLConnection http = null;
        String issue;
        try {
            String base = request.optString("base");
            String path = request.optString("path"), key = request.optString("key").trim();
            boolean audio = path.matches("/audio/(?:yt|sp)[a-z0-9]{1,44}");
            if (!audio && !path.matches("/(?:health|jobs(?:/[A-Za-z0-9_-]{1,128})?)"))
                throw new IllegalArgumentException();
            if (!key.matches("[a-zA-Z0-9_-]{1,128}")) {
                fail(req, "Revisa la clave que aparece en la PC.");
                return;
            }
            if ("/health".equals(path)) base = engine.lan.resolve(base, key);
            http = open(base, key, path, audio);
            if ("/jobs".equals(path)) postJson(http, Engine.json("url", request.optString("url")));
            issue = responseError(http);
            if (issue != null) {
                fail(req, issue);
                return;
            }
            JSONObject result;
            try (InputStream input = http.getInputStream()) {
                if (audio) {
                    String id = path.substring("/audio/".length());
                    String problem = engine.install(engine.copy(input, http.getContentLengthLong()),
                            id, id + ".opus");
                    if (problem != null) { fail(req, problem); return; }
                    result = Engine.json("ok", true);
                } else result = readJson(input);
            }
            engine.emit(Engine.json("type", "net", "req", req, "data", result));
            return;
        } catch (LanLink.Unavailable lost) {
            issue = lost.getMessage();
        } catch (IllegalArgumentException badAddress) {
            issue = "Usa la dirección local que muestra la PC, por ejemplo http://192.168.1.2:8787.";
        } catch (SocketTimeoutException timedOut) {
            issue = "La PC tardó en responder. Reintenta la conexión.";
        } catch (JSONException malformed) {
            issue = "La respuesta no es de un servidor Surco compatible.";
        } catch (Exception ex) {
            issue = request.optString("path").startsWith("/audio/")
                    ? "No se pudo guardar la canción. Revisa la conexión y el espacio disponible."
                    : "No hay conexión. Abre el servidor en la PC y usa la misma red Wi-Fi.";
        } finally {
            if (http != null) http.disconnect();
        }
        fail(req, issue);
    }

    private void fail(long req, String message) {
        engine.emit(Engine.json("type", "net", "req", req, "error", message));
    }

    static JSONObject readJson(InputStream input) throws IOException, JSONException {
        return readJson(input, 8 * 1024 * 1024);
    }

    static JSONObject readJson(InputStream input, int limit) throws IOException, JSONException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = input.read(buf)) != -1) {
            if (bytes.size() + n > limit) throw new IOException();
            bytes.write(buf, 0, n);
        }
        return new JSONObject(bytes.toString("UTF-8"));
    }
}
