package com.chacha.magicrabbit.mobile;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;

/** A temporary loopback page for Firebase web OAuth in the user's real browser. */
final class GoogleBrowserLogin {
    interface Callback { void complete(JSObject value, String error); }
    private final Activity activity;
    private final Callback callback;
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private ServerSocket server;
    private boolean ended;
    private String origin, prefix;
    private final java.util.function.Consumer<String> openBrowser;
    GoogleBrowserLogin(Activity activity, Callback callback) { this(activity, callback, url -> activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)))); }
    GoogleBrowserLogin(Activity activity, Callback callback, java.util.function.Consumer<String> openBrowser) { this.activity = activity; this.callback = callback; this.openBrowser = openBrowser; }
    void start() {
        try {
            server = new ServerSocket(); server.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), 0), 8);
            origin = "http://localhost:" + server.getLocalPort();
            byte[] random = new byte[32]; new SecureRandom().nextBytes(random);
            StringBuilder token = new StringBuilder(); for (byte b : random) token.append(String.format(Locale.ROOT, "%02x", b & 255));
            prefix = "/connect/" + token + "/";
            timer.schedule(() -> finish(null, "Google 로그인 대기 시간이 지났습니다. 다시 연결해 주세요."), 180, TimeUnit.SECONDS);
            Thread listener = new Thread(() -> {
                while (!server.isClosed()) {
                    try (Socket socket = server.accept()) { socket.setSoTimeout(10000); serve(socket); }
                    catch (Exception ignored) { /* malformed requests never settle a sign-in */ }
                }
            }, "rabbit-google-login"); listener.setDaemon(true); listener.start();
            openBrowser.accept(origin + prefix);
        } catch (Exception error) { finish(null, "기본 브라우저를 열지 못했습니다. Chrome 등 브라우저를 설치한 뒤 다시 연결해 주세요."); }
    }
    void cancel() { finish(null, "Google 로그인을 취소했습니다."); }
    private synchronized void finish(JSObject data, String error) {
        if (ended) return; ended = true;
        try { if (server != null) server.close(); } catch (IOException ignored) {}
        timer.shutdownNow(); callback.complete(data, error);
    }
    private String line(InputStream input) throws IOException {
        ByteArrayOutputStream result = new ByteArrayOutputStream(); int b;
        while ((b = input.read()) != -1) { if (b == '\n') break; if (b != '\r') result.write(b); if (result.size() > 8192) throw new IOException(); }
        return result.toString("UTF-8");
    }
    private void reply(Socket socket, int status, String type, byte[] body) throws IOException {
        String headers = "HTTP/1.1 " + status + " Response\r\nContent-Type: " + type + "\r\nContent-Length: " + body.length
            + "\r\nConnection: close\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY"
            + "\r\nCross-Origin-Opener-Policy: same-origin-allow-popups\r\nContent-Security-Policy: default-src 'none'; script-src 'self' https://apis.google.com; style-src 'self'; connect-src 'self' https://*.googleapis.com https://*.google.com; frame-src https://*.firebaseapp.com; base-uri 'none'; frame-ancestors 'none'\r\n\r\n";
        OutputStream output = socket.getOutputStream(); output.write(headers.getBytes(StandardCharsets.US_ASCII)); output.write(body); output.flush();
    }
    private void text(Socket socket, int status, String message) throws IOException { reply(socket, status, "text/plain; charset=utf-8", message.getBytes(StandardCharsets.UTF_8)); }
    private boolean token(Object value) { return value instanceof String && ((String)value).length() >= 20 && ((String)value).length() <= 16384 && !((String)value).matches("(?s).*[\\s\\p{Cntrl}].*"); }
    private void serve(Socket socket) throws Exception {
        InputStream input = socket.getInputStream(); String[] request = line(input).split(" ");
        if (request.length != 3) { text(socket, 400, "Invalid request"); return; }
        Map<String, String> headers = new HashMap<>();
        for (int count = 0; ; count++) {
            String line = line(input); if (line.isEmpty()) break;
            if (count >= 40 || !line.contains(":")) { text(socket, 400, "Invalid headers"); return; }
            String name = line.substring(0, line.indexOf(':')).toLowerCase(Locale.ROOT);
            if (headers.containsKey(name)) { text(socket, 400, "Duplicate header"); return; }
            headers.put(name, line.substring(line.indexOf(':') + 1).trim());
        }
        if (ended || !Objects.equals(headers.get("host"), "localhost:" + server.getLocalPort()) || !request[1].startsWith(prefix)) { text(socket, 404, "Not found"); return; }
        String name = request[1].substring(prefix.length());
        if (request[0].equals("GET") && Arrays.asList("", "index.html", "client.js", "style.css").contains(name)) {
            String file = name.isEmpty() ? "index.html" : name;
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (InputStream asset = activity.getAssets().open("google-auth/" + file)) { byte[] buffer = new byte[16384]; int n; while ((n = asset.read(buffer)) != -1) bytes.write(buffer, 0, n); }
            reply(socket, 200, file.endsWith(".js") ? "text/javascript; charset=utf-8" : file.endsWith(".css") ? "text/css; charset=utf-8" : "text/html; charset=utf-8", bytes.toByteArray()); return;
        }
        if (!request[0].equals("POST") || !Arrays.asList("complete", "cancel", "fail").contains(name)) { text(socket, 404, "Not found"); return; }
        int size;
        try { size = Integer.parseInt(headers.getOrDefault("content-length", "-1")); } catch (NumberFormatException error) { text(socket, 400, "Invalid size"); return; }
        if (size < 0 || size > 65536) { text(socket, 413, "Too large"); return; }
        byte[] body = new byte[size]; int read = 0, count;
        while (read < size && (count = input.read(body, read, size - read)) != -1) read += count;
        if (read != size) return;
        // Drain the bounded HTTP body before rejecting it so close() does not reset
        // the connection and discard an otherwise valid 403 response.
        if (!Objects.equals(origin, headers.get("origin")) || !"application/json".equals(headers.get("content-type"))) { text(socket, 403, "Forbidden"); return; }
        JSONObject data = new JSONObject(new String(body, StandardCharsets.UTF_8));
        if (name.equals("cancel")) { text(socket, 200, "Canceled"); cancel(); return; }
        if (name.equals("fail")) {
            text(socket, 200, "Received");
            String error = data.optString("code").equals("auth/unauthorized-domain") ? "Firebase에서 localhost 로그인 주소를 허용해야 합니다." : "Google 로그인에 실패했습니다. 브라우저에 표시된 오류를 확인해 주세요.";
            finish(null, error); return;
        }
        if (!token(data.opt("accessToken")) || (!data.isNull("idToken") && !token(data.opt("idToken")))) { text(socket, 400, "Invalid credential"); return; }
        if (!data.has("idToken")) { text(socket, 400, "Invalid credential"); return; }
        text(socket, 200, "Connected");
        JSObject value = new JSObject(); value.put("accessToken", data.getString("accessToken")); value.put("idToken", data.isNull("idToken") ? JSONObject.NULL : data.getString("idToken"));
        finish(value, null);
    }
}
