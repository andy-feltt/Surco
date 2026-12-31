package app.surco;

import android.content.SharedPreferences;
import android.os.Handler;
import android.os.SystemClock;
import java.io.IOException;
import java.io.InputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.Proxy;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONObject;

/** Discovery is confined to local IPv4. Broadcasts never carry credentials.
 * A changed IP must prove possession of the saved key before any authenticated request. */
final class LanLink {
    private static final int PORT = 38787;
    private static final Pattern QR = Pattern.compile("surco://pair[?]v=1&host=([0-9.]{7,15})&port=([1-9][0-9]{0,4})&key=([0-9a-f]{12})");
    private static final SecureRandom RANDOM = new SecureRandom();
    private final Engine engine;
    private final SharedPreferences prefs;
    private final Handler main;
    private final ExecutorService transfers;

    LanLink(Engine engine, SharedPreferences prefs, Handler main, ExecutorService transfers) {
        this.engine = engine;
        this.prefs = prefs;
        this.main = main;
        this.transfers = transfers;
    }

    static final class Pair {
        final String address, key;
        Pair(String address, String key) { this.address = address; this.key = key; }
    }

    static Pair parseQr(String text) {
        if (text == null || text.length() > 128) return null;
        Matcher qr = QR.matcher(text);
        if (!qr.matches() || qr.group(1).startsWith("127.")) return null;
        try {
            return new Pair(PcClient.localServer("http://" + qr.group(1) + ":" + qr.group(2)), qr.group(3));
        } catch (IllegalArgumentException bad) { return null; }
    }

    private static String hex(byte[] data) {
        char[] out = new char[data.length * 2];
        String digits = "0123456789abcdef";
        for (int i = 0; i < data.length; i++) {
            out[2*i] = digits.charAt((data[i] & 255) >>> 4);
            out[2*i+1] = digits.charAt(data[i] & 15);
        }
        return new String(out);
    }

    private static String nonce() {
        byte[] random = new byte[16];
        RANDOM.nextBytes(random);
        return hex(random);
    }

    private static String address(JSONObject response, String nonce, String key) throws Exception {
        if (!"Surco".equals(response.getString("name")) || !nonce.equals(response.getString("nonce"))) return null;
        String ip = response.getString("ip");
        int port = response.getInt("port");
        if (!ip.matches("[0-9.]{7,15}")) return null;
        String base = PcClient.localServer("http://" + ip + ":" + port);
        if (key != null) {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.US_ASCII), "HmacSHA256"));
            String message = "SURCO/1 " + nonce + " " + ip + " " + port;
            byte[] expected = hex(mac.doFinal(message.getBytes(StandardCharsets.US_ASCII))).getBytes(StandardCharsets.US_ASCII);
            if (!MessageDigest.isEqual(expected, response.getString("proof").getBytes(StandardCharsets.US_ASCII)))
                return null;
        }
        return base;
    }

    // No key means an untrusted suggestion for the address field, never an automatic pairing.
    private static List<String> discover(String key) {
        LinkedHashSet<String> found = new LinkedHashSet<>();
        try (DatagramSocket socket = new DatagramSocket()) {
            socket.setBroadcast(true);
            String challenge = nonce();
            byte[] query = ("SURCO/1 " + challenge).getBytes(StandardCharsets.US_ASCII);
            LinkedHashSet<InetAddress> targets = new LinkedHashSet<>();
            targets.add(InetAddress.getByName("255.255.255.255"));
            try {
                for (NetworkInterface net : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                    if (!net.isUp() || net.isLoopback() || net.isPointToPoint()) continue;
                    for (InterfaceAddress address : net.getInterfaceAddresses()) {
                        if (address.getAddress() instanceof Inet4Address && address.getAddress().isSiteLocalAddress()
                                && address.getBroadcast() != null) targets.add(address.getBroadcast());
                    }
                }
            } catch (Exception ignored) { /* Some devices hide interface information. */ }
            for (InetAddress target : targets) {
                try { socket.send(new DatagramPacket(query, query.length, target, PORT)); }
                catch (IOException ignored) {}
            }
            byte[] bytes = new byte[1024];
            long end = SystemClock.elapsedRealtime() + 1300;
            while (SystemClock.elapsedRealtime() < end && found.size() < 8) {
                socket.setSoTimeout((int)Math.max(1, end - SystemClock.elapsedRealtime()));
                DatagramPacket packet = new DatagramPacket(bytes, bytes.length);
                try { socket.receive(packet); }
                catch (SocketTimeoutException done) { break; }
                if (!packet.getAddress().isSiteLocalAddress()) continue;
                try {
                    JSONObject response = new JSONObject(new String(bytes, 0, packet.getLength(), StandardCharsets.UTF_8));
                    if (!packet.getAddress().getHostAddress().equals(response.getString("ip"))) continue;
                    String base = address(response, challenge, key);
                    if (base != null) {
                        found.add(base);
                        if (key != null) break;
                    }
                } catch (Exception ignoreMalformed) {}
            }
        } catch (Exception unavailable) { /* Manual addresses and QR remain available. */ }
        return new ArrayList<>(found);
    }

    private enum Proof { VERIFIED, LEGACY, MISMATCH, OFFLINE }

    private static Proof verify(String base, String key) {
        HttpURLConnection http = null;
        try {
            String challenge = nonce();
            http = (HttpURLConnection)new URL(PcClient.localServer(base) + "/discover?nonce=" + challenge)
                    .openConnection(Proxy.NO_PROXY);
            http.setConnectTimeout(1650);
            http.setReadTimeout(2000);
            http.setUseCaches(false);
            http.setInstanceFollowRedirects(false);
            int status = http.getResponseCode();
            if (status == 404 || status == 401 || status == 403) return Proof.LEGACY;
            if (status != 200) return Proof.OFFLINE;
            try (InputStream input = http.getInputStream()) {
                JSONObject result = PcClient.readJson(input, 2048);
                String signed = address(result, challenge, key);
                if (base.equals(signed)) return Proof.VERIFIED;
                // AVD's host alias forwards to the PC loopback interface.
                if (signed != null && base.startsWith("http://10.0.2.2:")
                        && (android.os.Build.FINGERPRINT.contains("generic")
                            || android.os.Build.MODEL.contains("sdk_gphone") || android.os.Build.HARDWARE.startsWith("ranchu"))
                        && base.equals(signed.replace("://127.0.0.1:", "://10.0.2.2:"))) return Proof.VERIFIED;
                return Proof.MISMATCH;
            }
        } catch (Exception unavailable) { return Proof.OFFLINE; }
        finally { if (http != null) http.disconnect(); }
    }

    void search(Consumer<List<String>> result) {
        transfers.execute(() -> {
            List<String> found = discover(null);
            main.post(() -> result.accept(found));
        });
    }

    void verifyPair(Pair pair, Consumer<String> result) {
        transfers.execute(() -> {
            String base = verifiedAddress(pair.address, pair.key, false);
            main.post(() -> result.accept(base));
        });
    }

    private String verifiedAddress(String base, String key, boolean legacy) {
        Proof proof = verify(base, key);
        if (proof == Proof.VERIFIED) return base;
        if (legacy && proof == Proof.LEGACY) return base;
        for (String candidate : discover(key)) {
            if (verify(candidate, key) == Proof.VERIFIED) return candidate;
        }
        return null;
    }

    static final class Unavailable extends IOException {
        Unavailable(String text) { super(text); }
    }

    // Both scheduled sync and the downloads screen can run a health check. A stale
    // answer must not overwrite a different PC chosen while discovery was running.
    synchronized String resolve(String base, String key) throws IOException {
        String original = prefs.getString("base", "");
        if (!key.equals(prefs.getString("code", "")) || key.isEmpty() || original.isEmpty())
            throw new Unavailable("La conexión cambió. Vuelve a intentarlo.");
        String current = PcClient.localServer(original);
        boolean pinned = prefs.getBoolean("proof", false);
        Proof proof = verify(current, key);
        String next = proof == Proof.VERIFIED ? current : null;
        if (proof == Proof.LEGACY && !pinned) return current;
        if (next == null) {
            for (String candidate : discover(key)) {
                if (verify(candidate, key) == Proof.VERIFIED) { next = candidate; break; }
            }
        }
        if (next == null) throw new Unavailable(proof == Proof.MISMATCH
                ? "Esta PC no coincide con la clave. Revisa la clave o vuelve a escanear el QR."
                : "No se encontró tu PC. Abre Surco y comprueba que estén en la misma red.");
        if (!original.equals(prefs.getString("base", "")) || !key.equals(prefs.getString("code", "")))
            throw new Unavailable("La conexión cambió. Vuelve a intentarlo.");
        if (!pinned || !original.equals(next)) {
            SharedPreferences.Editor edit = prefs.edit().putString("base", next).putBoolean("proof", true);
            if (original.equals(prefs.getString("jobBase", ""))) edit.putString("jobBase", next);
            edit.apply();
            engine.emit(Engine.json("type", "address", "base", next));
        }
        return next;
    }
}
