package com.chacha.magicrabbit.mobile;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.documentfile.provider.DocumentFile;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "RabbitNative")
public class RabbitNativePlugin extends Plugin {
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private GoogleBrowserLogin login;
    private volatile boolean pickingFolder, exporting;
    private SharedPreferences preferences() { return getContext().getSharedPreferences("rabbit-backup", 0); }
    private void trusted(PluginCall call, Runnable task) {
        getActivity().runOnUiThread(() -> {
            String url = getBridge().getWebView().getUrl();
            if (url == null || !url.startsWith("https://localhost/")) { call.reject("허용되지 않은 요청입니다."); return; }
            task.run();
        });
    }
    private void value(PluginCall call, Object value) {
        JSObject result = new JSObject(); result.put("value", value == null ? JSONObject.NULL : value); call.resolve(result);
    }
    private DocumentFile directory(String id) throws IOException {
        if (!preferences().getString("id", "").equals(id)) throw new IOException("저장 폴더 연결을 다시 선택해 주세요.");
        String uri = preferences().getString("uri", "");
        DocumentFile folder = uri.isEmpty() ? null : DocumentFile.fromTreeUri(getContext(), Uri.parse(uri));
        if (folder == null || !folder.exists() || !folder.isDirectory() || !folder.canWrite()) throw new IOException("저장 폴더에 접근할 수 없습니다. 폴더를 다시 선택해 주세요.");
        return folder;
    }
    private JSObject current() {
        try {
            String id = preferences().getString("id", "");
            DocumentFile folder = directory(id);
            JSObject result = new JSObject(); result.put("id", id); result.put("name", folder.getName()); return result;
        } catch (Exception error) { return null; }
    }
    private boolean managed(String name) { return name != null && name.matches("siriana_(main|backup_[0-9_]+)\\.json"); }
    private DocumentFile file(DocumentFile folder, String name) throws IOException {
        if (!managed(name)) throw new IOException("앱 백업 파일만 사용할 수 있습니다.");
        DocumentFile file = folder.findFile(name);
        if (file == null || !file.isFile()) throw new IOException("백업 파일을 찾지 못했습니다.");
        return file;
    }
    private JSObject info(DocumentFile file) {
        JSObject result = new JSObject(); result.put("name", file.getName()); result.put("size", file.length()); result.put("lastModified", file.lastModified()); return result;
    }
    @PluginMethod public void folder(PluginCall call) { trusted(call, () -> {
        String action = call.getString("action", "");
        if (action.equals("select")) {
            if (pickingFolder) { call.reject("폴더 선택 창이 이미 열려 있습니다."); return; }
            pickingFolder = true;
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            try { startActivityForResult(call, intent, "folderSelected"); }
            catch (Exception error) { pickingFolder = false; call.reject("폴더 선택 창을 열지 못했습니다."); }
            return;
        }
        io.execute(() -> {
            try {
                if (action.equals("current")) { value(call, current()); return; }
                DocumentFile folder = directory(call.getString("id", ""));
                String name = call.getString("name");
                switch (action) {
                    case "list":
                        JSArray list = new JSArray();
                        for (DocumentFile entry : folder.listFiles()) if (entry.isFile() && managed(entry.getName())) list.put(info(entry));
                        value(call, list); break;
                    case "stat": value(call, info(file(folder, name))); break;
                    case "read":
                        DocumentFile entry = file(folder, name);
                        if (entry.length() > 256L * 1024 * 1024) throw new IOException("백업 파일이 너무 큽니다.");
                        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                        try (InputStream input = getContext().getContentResolver().openInputStream(entry.getUri())) {
                            byte[] buffer = new byte[65536]; int count;
                            while ((count = input.read(buffer)) != -1) {
                                if (bytes.size() + (long)count > 256L * 1024 * 1024) throw new IOException("백업 파일이 너무 큽니다.");
                                bytes.write(buffer, 0, count);
                            }
                        }
                        JSObject data = new JSObject(); data.put("name", name); data.put("content", bytes.toString("UTF-8")); data.put("lastModified", entry.lastModified()); value(call, data); break;
                    case "write": writeBackup(folder, name, call.getString("content", "")); value(call, null); break;
                    default: throw new IOException("지원하지 않는 저장 요청입니다.");
                }
            } catch (Exception error) { call.reject(error instanceof IOException ? error.getMessage() : "파일 작업에 실패했습니다. 저장 폴더를 확인해 주세요."); }
        });
    }); }
    @ActivityCallback private void folderSelected(PluginCall call, ActivityResult result) {
        pickingFolder = false;
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) { value(call, null); return; }
        try {
            Uri uri = result.getData().getData();
            int flags = result.getData().getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            getContext().getContentResolver().takePersistableUriPermission(uri, flags);
            DocumentFile folder = DocumentFile.fromTreeUri(getContext(), uri);
            if (folder == null || !folder.canWrite()) throw new IOException();
            String oldUri = preferences().getString("uri", "");
            if (!preferences().edit().putString("uri", uri.toString()).putString("id", UUID.randomUUID().toString()).commit()) throw new IOException();
            if (!oldUri.isEmpty() && !oldUri.equals(uri.toString())) {
                try { getContext().getContentResolver().releasePersistableUriPermission(Uri.parse(oldUri), Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception ignored) {}
            }
            value(call, current());
        } catch (Exception error) { call.reject("폴더 접근 권한을 저장하지 못했습니다."); }
    }
    // Stage a complete new file before moving the previous backup. Roll it back if replacement fails.
    void writeBackup(DocumentFile folder, String name, String content) throws Exception {
        if (!managed(name) || content.length() > 256 * 1024 * 1024) throw new IOException("올바른 앱 백업 파일을 선택해 주세요.");
        try (android.util.JsonReader reader = new android.util.JsonReader(new StringReader(content))) {
            reader.beginObject();
            while (reader.hasNext()) { reader.nextName(); reader.skipValue(); }
            reader.endObject();
            if (reader.peek() != android.util.JsonToken.END_DOCUMENT) throw new IOException("올바른 JSON 백업이 아닙니다.");
        }
        DocumentFile previous = folder.findFile(name);
        if (previous != null && !previous.isFile()) throw new IOException("같은 이름의 폴더가 있습니다.");
        DocumentFile temporary = folder.createFile("application/json", "siriana_pending_" + UUID.randomUUID() + ".tmp");
        if (temporary == null) throw new IOException("임시 백업 파일을 만들지 못했습니다.");
        boolean movedPrevious = false, committed = false;
        try {
            ParcelFileDescriptor descriptor = getContext().getContentResolver().openFileDescriptor(temporary.getUri(), "w");
            if (descriptor == null) throw new IOException();
            try (FileOutputStream output = new ParcelFileDescriptor.AutoCloseOutputStream(descriptor)) {
                    output.write(content.getBytes(StandardCharsets.UTF_8)); output.flush();
                    try { android.system.Os.fsync(output.getFD()); }
                    catch (android.system.ErrnoException error) {
                        if (error.errno != android.system.OsConstants.EINVAL && error.errno != android.system.OsConstants.ESPIPE)
                            throw new IOException("백업 파일 기록을 마치지 못했습니다.", error);
                    }
            }
            if (previous != null) {
                if (!previous.renameTo("siriana_previous_" + UUID.randomUUID() + ".tmp")) throw new IOException("기존 백업을 보호하기 위해 저장을 중단했습니다. 다른 폴더를 선택해 주세요.");
                movedPrevious = true;
            }
            if (!temporary.renameTo(name)) throw new IOException("새 백업 파일 이름을 적용하지 못했습니다.");
            committed = true;
            if (movedPrevious) previous.delete();
        } finally {
            if (!committed) {
                temporary.delete();
                if (movedPrevious && !previous.renameTo(name)) throw new IOException("기존 백업은 siriana_previous 파일로 보관됐습니다. 폴더에서 해당 파일을 확인해 주세요.");
            }
        }
    }
    @PluginMethod public void exportFile(PluginCall call) { trusted(call, () -> {
        if (exporting) { call.reject("파일 저장 창이 이미 열려 있습니다."); return; }
        String name = call.getString("name", "backup.json").replaceAll("[\\\\/\\p{Cntrl}]", "_");
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("mime", "application/json")).putExtra(Intent.EXTRA_TITLE, name);
        exporting = true;
        io.execute(() -> {
            File temporary = null;
            try {
                temporary = File.createTempFile("rabbit-export-", ".tmp", getContext().getCacheDir());
                try (OutputStream output = new FileOutputStream(temporary)) { output.write(Base64.decode(call.getString("content", ""), Base64.DEFAULT)); }
                // Activity result state must not contain a large base64 backup Bundle.
                call.getData().remove("content"); call.getData().put("exportId", temporary.getName());
                getActivity().runOnUiThread(() -> {
                    try { startActivityForResult(call, intent, "exportSelected"); }
                    catch (Exception error) { exporting = false; exportCache(call).delete(); call.reject("파일 저장 창을 열지 못했습니다."); }
                });
            } catch (Exception error) {
                exporting = false; if (temporary != null) temporary.delete(); call.reject("내보낼 파일을 준비하지 못했습니다.");
            }
        });
    }); }
    private File exportCache(PluginCall call) {
        String id = call.getString("exportId", "");
        if (!id.matches("rabbit-export-[0-9-]+\\.tmp")) throw new IllegalArgumentException("Invalid export capability");
        return new File(getContext().getCacheDir(), id);
    }
    @ActivityCallback private void exportSelected(PluginCall call, ActivityResult result) {
        exporting = false;
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) { exportCache(call).delete(); call.resolve(); return; }
        Uri target = result.getData().getData();
        io.execute(() -> {
            File temporary = exportCache(call);
            try (InputStream input = new FileInputStream(temporary); OutputStream output = getContext().getContentResolver().openOutputStream(target, "wt")) {
                if (output == null) throw new IOException();
                byte[] buffer = new byte[65536]; int count; while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                output.flush(); call.resolve();
            } catch (Exception error) { call.reject("파일 내보내기에 실패했습니다."); }
            finally { temporary.delete(); }
        });
    }
    @PluginMethod public void googleSignIn(PluginCall call) { trusted(call, () -> {
        if (login != null) { call.reject("이미 Google 로그인을 기다리고 있습니다."); return; }
        login = new GoogleBrowserLogin(getActivity(), (value, error) -> {
            getActivity().runOnUiThread(() -> {
                login = null;
                if (error != null) call.reject(error); else {
                    call.resolve(value);
                    Intent app = new Intent(getActivity(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    getActivity().startActivity(app);
                }
            });
        });
        login.start();
    }); }
    @PluginMethod public void cancelGoogle(PluginCall call) { trusted(call, () -> { if (login != null) login.cancel(); call.resolve(); }); }
    @Override protected void handleOnDestroy() { if (login != null) login.cancel(); io.shutdown(); }
}
