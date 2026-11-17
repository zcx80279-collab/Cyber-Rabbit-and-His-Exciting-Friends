package com.chacha.magicrabbit.mobile;

import static org.junit.Assert.*;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.core.app.ActivityScenario;
import androidx.documentfile.provider.DocumentFile;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.json.JSONObject;
import org.json.JSONTokener;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;

@RunWith(AndroidJUnit4.class)
public class MobileSmokeTest {
    private String evaluate(ActivityScenario<MainActivity> activity, String script) throws Exception {
        CountDownLatch done = new CountDownLatch(1); AtomicReference<String> result = new AtomicReference<>();
        activity.onActivity(screen -> screen.getBridge().getWebView().evaluateJavascript(script, value -> { result.set(value); done.countDown(); }));
        assertTrue("WebView evaluation timed out", done.await(10, TimeUnit.SECONDS)); return result.get();
    }
    private void ready(ActivityScenario<MainActivity> activity) throws Exception {
        for (int i = 0; i < 150; i++) {
            if ("true".equals(evaluate(activity, "!!(document.getElementById('root')?.childElementCount && window.cyberRabbitGoogle && window.cyberRabbitBackup)"))) return;
            Thread.sleep(200);
        }
        fail("The Android app or native bridges did not load");
    }
    @Test public void appLoadsAndKeepsDataAfterActivityRestart() throws Exception {
        try (ActivityScenario<MainActivity> activity = ActivityScenario.launch(MainActivity.class)) {
            ready(activity);
            evaluate(activity, "localStorage.setItem('android-smoke','persisted'); window.__androidProbe=null; (async()=>{await new Promise((resolve,reject)=>{const r=indexedDB.open('android-smoke',1);r.onupgradeneeded=()=>r.result.createObjectStore('data');r.onerror=reject;r.onsuccess=()=>{const db=r.result,tx=db.transaction('data','readwrite');tx.objectStore('data').put('persisted','value');tx.oncomplete=()=>{db.close();resolve(null)};tx.onerror=reject;};});const folder=await window.cyberRabbitBackup.current(); const settings=await fetch('/api/gemini/settings').then(r=>r.json()); window.__androidProbe=JSON.stringify({folder,configured:settings.configured});})().catch(e=>window.__androidProbe=JSON.stringify({error:String(e)}));");
            String probe = null;
            for (int i = 0; i < 100; i++) { String raw = evaluate(activity, "window.__androidProbe"); if (!"null".equals(raw)) { probe = (String)new JSONTokener(raw).nextValue(); break; } Thread.sleep(100); }
            assertNotNull("Native folder bridge or device API transport did not resolve", probe);
            assertFalse(probe, new JSONObject(probe).has("error"));
        }
        try (ActivityScenario<MainActivity> activity = ActivityScenario.launch(MainActivity.class)) {
            ready(activity);
            assertEquals("\"persisted\"", evaluate(activity, "localStorage.getItem('android-smoke')"));
            assertEquals("\"https://localhost\"", evaluate(activity, "location.origin"));
            evaluate(activity, "window.__idbProbe=null;const r=indexedDB.open('android-smoke',1);r.onsuccess=()=>{const db=r.result,tx=db.transaction('data'),q=tx.objectStore('data').get('value');q.onsuccess=()=>{window.__idbProbe=q.result;db.close();};};");
            String persisted = null;
            for (int i = 0; i < 100; i++) { persisted = evaluate(activity, "window.__idbProbe"); if ("\"persisted\"".equals(persisted)) break; Thread.sleep(100); }
            assertEquals("IndexedDB did not survive activity restart", "\"persisted\"", persisted);
        }
    }
    @Test public void backupReplacementProtectsExistingContentAndRejectsOtherNames() throws Exception {
        try (ActivityScenario<MainActivity> activity = ActivityScenario.launch(MainActivity.class)) {
            ready(activity); AtomicReference<RabbitNativePlugin> plugin = new AtomicReference<>(); AtomicReference<File> directory = new AtomicReference<>();
            activity.onActivity(screen -> {
                plugin.set((RabbitNativePlugin)screen.getBridge().getPlugin("RabbitNative").getInstance());
                directory.set(new File(screen.getCacheDir(), "backup-test-" + java.util.UUID.randomUUID())); directory.get().mkdir();
            });
            DocumentFile folder = DocumentFile.fromFile(directory.get());
            try {
                plugin.get().writeBackup(folder, "siriana_main.json", "{\"version\":1}");
                plugin.get().writeBackup(folder, "siriana_main.json", "{\"version\":2}");
                assertEquals("{\"version\":2}", new String(java.nio.file.Files.readAllBytes(new File(directory.get(), "siriana_main.json").toPath()), StandardCharsets.UTF_8));
                try { plugin.get().writeBackup(folder, "siriana_main.json", "not JSON"); fail("Invalid backup accepted"); } catch (Exception expected) {}
                try { plugin.get().writeBackup(folder, "../other.json", "{}"); fail("Unsafe name accepted"); } catch (IOException expected) {}
                assertEquals(1, directory.get().list().length);
            } finally { for (File file : directory.get().listFiles()) file.delete(); directory.get().delete(); }
        }
    }
    private String request(String url, String method, String body, String origin) throws Exception {
        URI target = URI.create(url);
        try (Socket socket = new Socket("127.0.0.1", target.getPort())) {
            socket.setSoTimeout(10000); byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            String headers = method + " " + target.getPath() + " HTTP/1.1\r\nHost: localhost:" + target.getPort() + "\r\nOrigin: " + origin + "\r\nContent-Type: application/json\r\nContent-Length: " + bytes.length + "\r\n\r\n";
            socket.getOutputStream().write(headers.getBytes(StandardCharsets.US_ASCII)); socket.getOutputStream().write(bytes); socket.getOutputStream().flush();
            // A HTTP response finishes at Content-Length, independently of TCP teardown.
            ByteArrayOutputStream response = new ByteArrayOutputStream(); InputStream input = socket.getInputStream();
            StringBuilder header = new StringBuilder(); int b;
            while ((b = input.read()) != -1) { response.write(b); header.append((char)b); if (header.toString().endsWith("\r\n\r\n")) break; }
            int length = 0;
            for (String line : header.toString().split("\r\n")) if (line.toLowerCase(java.util.Locale.ROOT).startsWith("content-length:")) length = Integer.parseInt(line.substring(line.indexOf(':') + 1).trim());
            byte[] buffer = new byte[8192]; int n;
            while (length > 0 && (n = input.read(buffer, 0, Math.min(buffer.length, length))) != -1) { response.write(buffer, 0, n); length -= n; }
            assertEquals("Truncated login helper response", 0, length);
            return response.toString("UTF-8");
        }
    }
    @Test public void browserHelperServesOnlyTicketedAssetsAndAcceptsOneLocalCallback() throws Exception {
        try (ActivityScenario<MainActivity> activity = ActivityScenario.launch(MainActivity.class)) {
            ready(activity); AtomicReference<String> address = new AtomicReference<>(), error = new AtomicReference<>(); AtomicReference<JSONObject> credentials = new AtomicReference<>();
            CountDownLatch complete = new CountDownLatch(1); AtomicReference<GoogleBrowserLogin> login = new AtomicReference<>();
            activity.onActivity(screen -> {
                login.set(new GoogleBrowserLogin(screen, (data, failure) -> { credentials.set(data); error.set(failure); complete.countDown(); }, address::set)); login.get().start();
            });
            try {
                assertNotNull(address.get()); String url = address.get(), origin = url.substring(0, url.indexOf("/connect/"));
                assertTrue(request(url, "GET", "", origin).contains("Google로 로그인"));
                assertTrue(request(url + "client.js", "GET", "", origin).startsWith("HTTP/1.1 200"));
                assertTrue(request(origin + "/api/gemini/settings", "GET", "", origin).startsWith("HTTP/1.1 404"));
                String payload = "{\"accessToken\":\"test-mobile-access-token-not-real\",\"idToken\":null}";
                assertTrue(request(url + "complete", "POST", payload, "https://example.com").startsWith("HTTP/1.1 403"));
                assertTrue(request(url + "complete", "POST", payload, origin).startsWith("HTTP/1.1 200"));
                assertTrue(complete.await(5, TimeUnit.SECONDS)); assertNull(error.get()); assertNotNull(credentials.get());
            } finally { login.get().cancel(); }
        }
    }
}
