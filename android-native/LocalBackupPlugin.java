package com.cyberrabbit.os;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Storage Access Framework (SAF) local JSON backup plugin for CyberRabbit OS on Android.
 * Provides persistent auto-save URI designation, serialized overwrite, isolated manual backup,
 * and restore file picking without requiring legacy external storage permissions.
 */
@CapacitorPlugin(name = "LocalBackup")
public class LocalBackupPlugin extends Plugin {

    private static final String PREFS_NAME = "cyberrabbit_local_backup_v2";
    private static final String KEY_AUTO_URI = "auto_save_uri";
    private static final String KEY_AUTO_NAME = "auto_save_name";
    private static final String KEY_AUTO_UPDATED_AT = "auto_save_updated_at";
    private static final long MAX_RESTORE_BYTES = 200L * 1024L * 1024L;

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private volatile String pendingManualBackupContent = null;

    @Override
    protected void handleOnDestroy() {
        pendingManualBackupContent = null;
        ioExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    private SharedPreferences getPrefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private String isoNow() {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date());
    }

    private String resolveDisplayName(Uri uri, String fallback) {
        if (uri == null) return fallback;
        ContentResolver resolver = getContext().getContentResolver();
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null && !name.trim().isEmpty()) {
                        return name.trim();
                    }
                }
            }
        } catch (Exception ignored) {
            // Fall back to URI last segment or provided default
        }
        String lastSegment = uri.getLastPathSegment();
        if (lastSegment != null && !lastSegment.trim().isEmpty()) {
            int slash = lastSegment.lastIndexOf('/');
            String tail = slash >= 0 ? lastSegment.substring(slash + 1) : lastSegment;
            int colon = tail.lastIndexOf(':');
            String clean = colon >= 0 ? tail.substring(colon + 1) : tail;
            if (!clean.trim().isEmpty()) {
                return clean.trim();
            }
        }
        return fallback;
    }

    private boolean hasPersistedWritePermission(Uri uri) {
        if (uri == null) return false;
        ContentResolver resolver = getContext().getContentResolver();
        List<UriPermission> permissions = resolver.getPersistedUriPermissions();
        for (UriPermission perm : permissions) {
            if (uri.equals(perm.getUri()) && perm.isWritePermission()) {
                return true;
            }
        }
        return false;
    }

    private JSObject verifyUriAccessible(Uri uri, String savedName) {
        JSObject result = new JSObject();
        result.put("configured", true);
        result.put("uri", uri.toString());
        result.put("fileName", savedName);

        if (!hasPersistedWritePermission(uri)) {
            result.put("accessible", false);
            result.put("errorCode", "PERMISSION_REVOKED");
            result.put("error", "지정한 백업 파일의 지속 접근 권한이 해제되었어요. 백업 파일을 다시 지정해 주세요.");
            return result;
        }

        ContentResolver resolver = getContext().getContentResolver();
        try (Cursor cursor = resolver.query(
            uri,
            new String[] { OpenableColumns.DISPLAY_NAME, DocumentsContract.Document.COLUMN_FLAGS },
            null,
            null,
            null
        )) {
            if (cursor == null || !cursor.moveToFirst()) {
                result.put("accessible", false);
                result.put("errorCode", "FILE_NOT_FOUND");
                result.put("error", "지정한 백업 파일을 찾을 수 없어요. 파일이 삭제되었거나 이동되었을 수 있어요. 다시 지정해 주세요.");
                return result;
            }
            int nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
            if (nameIdx >= 0) {
                String liveName = cursor.getString(nameIdx);
                if (liveName != null && !liveName.trim().isEmpty()) {
                    result.put("fileName", liveName.trim());
                }
            }
            int flagsIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_FLAGS);
            if (flagsIdx >= 0 && !cursor.isNull(flagsIdx)) {
                int docFlags = cursor.getInt(flagsIdx);
                if ((docFlags & DocumentsContract.Document.FLAG_SUPPORTS_WRITE) == 0) {
                    result.put("accessible", false);
                    result.put("errorCode", "PERMISSION_DENIED");
                    result.put("error", "지정한 파일이 읽기 전용 상태예요. 쓰기 가능한 위치로 백업 파일을 다시 지정해 주세요.");
                    return result;
                }
            }
            // Non-destructive open check to verify backing file still exists on storage
            try (ParcelFileDescriptor pfd = resolver.openFileDescriptor(uri, "r")) {
                if (pfd == null) {
                    result.put("accessible", false);
                    result.put("errorCode", "FILE_NOT_FOUND");
                    result.put("error", "지정한 백업 파일을 열 수 없어요. 백업 파일을 다시 지정해 주세요.");
                    return result;
                }
            }
            result.put("accessible", true);
            return result;
        } catch (SecurityException secEx) {
            result.put("accessible", false);
            result.put("errorCode", "PERMISSION_REVOKED");
            result.put("error", "백업 파일 접근 권한이 만료되었거나 거부되었어요. 백업 파일을 다시 지정해 주세요.");
            return result;
        } catch (FileNotFoundException notFoundEx) {
            result.put("accessible", false);
            result.put("errorCode", "FILE_NOT_FOUND");
            result.put("error", "지정한 백업 파일이 삭제되었거나 이동되었어요. 백업 파일을 다시 지정해 주세요.");
            return result;
        } catch (Exception ex) {
            result.put("accessible", false);
            result.put("errorCode", "IO_ERROR");
            result.put("error", "백업 파일 접근을 확인하지 못했어요. 파일을 다시 지정해 주세요.");
            return result;
        }
    }

    private void writeUtf8ToUri(Uri uri, byte[] data) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        OutputStream out = null;
        try {
            // "rwt" ensures truncation on Android 10+ (API 29+) so shorter JSON never leaves trailing bytes
            try {
                out = resolver.openOutputStream(uri, "rwt");
            } catch (Exception ignored) {
                out = null;
            }
            if (out == null) {
                out = resolver.openOutputStream(uri, "wt");
            }
            if (out == null) {
                throw new FileNotFoundException("출력 스트림을 열 수 없습니다.");
            }
            out.write(data);
            out.flush();
        } finally {
            if (out != null) {
                try {
                    out.close();
                } catch (IOException ignored) {}
            }
        }
    }

    private String readUtf8FromUri(Uri uri) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        try (InputStream in = resolver.openInputStream(uri)) {
            if (in == null) {
                throw new FileNotFoundException("입력 스트림을 열 수 없습니다.");
            }
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[32768];
            long total = 0L;
            int read;
            while ((read = in.read(chunk)) != -1) {
                total += read;
                if (total > MAX_RESTORE_BYTES) {
                    throw new IOException("백업 파일 크기가 허용 한도(200MB)를 초과했어요.");
                }
                buffer.write(chunk, 0, read);
            }
            return buffer.toString(StandardCharsets.UTF_8.name());
        }
    }

    @PluginMethod
    public void getAutoSaveTarget(PluginCall call) {
        ioExecutor.execute(() -> {
            SharedPreferences prefs = getPrefs();
            String rawUri = prefs.getString(KEY_AUTO_URI, null);
            String savedName = prefs.getString(KEY_AUTO_NAME, "cyberrabbit-os-backup.json");
            String updatedAt = prefs.getString(KEY_AUTO_UPDATED_AT, "");

            if (rawUri == null || rawUri.trim().isEmpty()) {
                JSObject ret = new JSObject();
                ret.put("configured", false);
                ret.put("accessible", false);
                call.resolve(ret);
                return;
            }

            try {
                Uri uri = Uri.parse(rawUri);
                JSObject status = verifyUriAccessible(uri, savedName);
                status.put("updatedAt", updatedAt);
                call.resolve(status);
            } catch (Exception ex) {
                JSObject ret = new JSObject();
                ret.put("configured", true);
                ret.put("accessible", false);
                ret.put("fileName", savedName);
                ret.put("errorCode", "INVALID_URI");
                ret.put("error", "저장된 백업 파일 경로가 올바르지 않아요. 백업 파일을 다시 지정해 주세요.");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void selectAutoSaveTarget(PluginCall call) {
        String defaultFileName = call.getString("defaultFileName", "cyberrabbit-os-backup.json");
        String mode = call.getString("mode", "create");

        Intent intent;
        if ("open".equals(mode)) {
            intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(
                Intent.EXTRA_MIME_TYPES,
                new String[] { "application/json", "text/json", "text/plain", "application/octet-stream" }
            );
        } else {
            intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("application/json");
            intent.putExtra(Intent.EXTRA_TITLE, defaultFileName);
        }
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION |
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        );
        startActivityForResult(call, intent, "handleSelectAutoSaveTarget");
    }

    @ActivityCallback
    private void handleSelectAutoSaveTarget(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject ret = new JSObject();
            ret.put("canceled", true);
            call.resolve(ret);
            return;
        }

        Intent data = result.getData();
        Uri uri = data.getData();
        int takeFlags = data.getFlags()
            & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        if ((takeFlags & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == 0) {
            takeFlags |= Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
        }
        if ((takeFlags & Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0) {
            takeFlags |= Intent.FLAG_GRANT_READ_URI_PERMISSION;
        }

        ContentResolver resolver = getContext().getContentResolver();
        try {
            resolver.takePersistableUriPermission(uri, takeFlags);
        } catch (SecurityException firstEx) {
            try {
                resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            } catch (SecurityException secondEx) {
                call.reject("선택한 위치에서 지속 접근 권한을 확보하지 못했어요. 내부 저장소나 문서 폴더에서 다시 지정해 주세요.", secondEx);
                return;
            }
        }

        String displayName = resolveDisplayName(uri, call.getString("defaultFileName", "cyberrabbit-os-backup.json"));
        String now = isoNow();
        getPrefs()
            .edit()
            .putString(KEY_AUTO_URI, uri.toString())
            .putString(KEY_AUTO_NAME, displayName)
            .putString(KEY_AUTO_UPDATED_AT, now)
            .apply();

        JSObject ret = new JSObject();
        ret.put("canceled", false);
        ret.put("configured", true);
        ret.put("accessible", true);
        ret.put("fileName", displayName);
        ret.put("uri", uri.toString());
        ret.put("updatedAt", now);
        call.resolve(ret);
    }

    @PluginMethod
    public void writeAutoSave(PluginCall call) {
        final String content = call.getString("content");
        if (content == null) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("accessLost", false);
            ret.put("errorCode", "INVALID_CONTENT");
            ret.put("error", "저장할 백업 데이터가 올바르지 않아요.");
            call.resolve(ret);
            return;
        }

        ioExecutor.execute(() -> {
            SharedPreferences prefs = getPrefs();
            String rawUri = prefs.getString(KEY_AUTO_URI, null);
            String savedName = prefs.getString(KEY_AUTO_NAME, "cyberrabbit-os-backup.json");

            if (rawUri == null || rawUri.trim().isEmpty()) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("accessLost", true);
                ret.put("errorCode", "NOT_CONFIGURED");
                ret.put("error", "지정된 자동 저장 파일이 없어요. 백업 파일을 먼저 지정해 주세요.");
                call.resolve(ret);
                return;
            }

            Uri uri = Uri.parse(rawUri);
            if (!hasPersistedWritePermission(uri)) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("accessLost", true);
                ret.put("fileName", savedName);
                ret.put("errorCode", "PERMISSION_REVOKED");
                ret.put("error", "지정한 백업 파일의 지속 접근 권한이 해제되었어요. 백업 파일을 다시 지정해 주세요.");
                call.resolve(ret);
                return;
            }

            byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
            try {
                writeUtf8ToUri(uri, bytes);
                String now = isoNow();
                prefs.edit().putString(KEY_AUTO_UPDATED_AT, now).apply();
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("bytesWritten", bytes.length);
                ret.put("fileName", resolveDisplayName(uri, savedName));
                ret.put("uri", uri.toString());
                ret.put("savedAt", now);
                call.resolve(ret);
            } catch (SecurityException secEx) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("accessLost", true);
                ret.put("fileName", savedName);
                ret.put("errorCode", "PERMISSION_REVOKED");
                ret.put("error", "백업 파일 쓰기 권한이 만료되었어요. 백업 파일을 다시 지정해 주세요.");
                call.resolve(ret);
            } catch (FileNotFoundException notFoundEx) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("accessLost", true);
                ret.put("fileName", savedName);
                ret.put("errorCode", "FILE_NOT_FOUND");
                ret.put("error", "지정한 백업 파일을 찾을 수 없어요. 삭제되었거나 이동되었을 수 있으니 다시 지정해 주세요.");
                call.resolve(ret);
            } catch (IOException ioEx) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("accessLost", true);
                ret.put("fileName", savedName);
                ret.put("errorCode", "IO_ERROR");
                ret.put("error", "백업 파일 저장 중 오류가 발생했어요: " + ioEx.getMessage());
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void clearAutoSaveTarget(PluginCall call) {
        ioExecutor.execute(() -> {
            SharedPreferences prefs = getPrefs();
            String rawUri = prefs.getString(KEY_AUTO_URI, null);
            prefs.edit().remove(KEY_AUTO_URI).remove(KEY_AUTO_NAME).remove(KEY_AUTO_UPDATED_AT).apply();
            if (rawUri != null && !rawUri.trim().isEmpty()) {
                try {
                    getContext().getContentResolver().releasePersistableUriPermission(
                        Uri.parse(rawUri),
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    );
                } catch (Exception ignored) {
                    // Safe to ignore if provider already revoked permission
                }
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void manualBackupSave(PluginCall call) {
        String content = call.getString("content");
        if (content == null) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("canceled", false);
            ret.put("error", "저장할 백업 데이터가 올바르지 않아요.");
            call.resolve(ret);
            return;
        }
        String defaultFileName = call.getString("defaultFileName", "cyberrabbit-os-backup.json");
        pendingManualBackupContent = content;

        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, defaultFileName);
        intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        startActivityForResult(call, intent, "handleManualBackupSave");
    }

    @ActivityCallback
    private void handleManualBackupSave(PluginCall call, ActivityResult result) {
        final String content = pendingManualBackupContent;
        pendingManualBackupContent = null;
        if (call == null) return;

        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("canceled", true);
            call.resolve(ret);
            return;
        }

        if (content == null) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("canceled", false);
            ret.put("error", "수동 백업 데이터가 비어 있어요. 다시 시도해 주세요.");
            call.resolve(ret);
            return;
        }

        final Uri uri = result.getData().getData();
        final String fallbackName = call.getString("defaultFileName", "cyberrabbit-os-backup.json");
        ioExecutor.execute(() -> {
            byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
            try {
                writeUtf8ToUri(uri, bytes);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("canceled", false);
                ret.put("fileName", resolveDisplayName(uri, fallbackName));
                ret.put("uri", uri.toString());
                ret.put("bytesWritten", bytes.length);
                ret.put("savedAt", isoNow());
                call.resolve(ret);
            } catch (Exception ex) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("canceled", false);
                ret.put("error", "수동 백업 파일 저장에 실패했어요: " + ex.getMessage());
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void openRestoreFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(
            Intent.EXTRA_MIME_TYPES,
            new String[] { "application/json", "text/json", "text/plain", "application/octet-stream" }
        );
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, intent, "handleOpenRestoreFile");
    }

    @ActivityCallback
    private void handleOpenRestoreFile(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("canceled", true);
            call.resolve(ret);
            return;
        }

        final Uri uri = result.getData().getData();
        ioExecutor.execute(() -> {
            try {
                String content = readUtf8FromUri(uri);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("canceled", false);
                ret.put("fileName", resolveDisplayName(uri, "backup.json"));
                ret.put("uri", uri.toString());
                ret.put("content", content);
                call.resolve(ret);
            } catch (Exception ex) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("canceled", false);
                ret.put("error", "백업 파일을 읽지 못했어요: " + ex.getMessage());
                call.resolve(ret);
            }
        });
    }
}
