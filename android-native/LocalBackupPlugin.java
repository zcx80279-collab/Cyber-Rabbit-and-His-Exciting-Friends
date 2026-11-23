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
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.UUID;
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
    private static final String RESTORE_STAGING_DIR = "local-backup-restore";
    private static final long MAX_RESTORE_BYTES = 200L * 1024L * 1024L;
    private static final int MAX_CHUNK_BYTES = 512 * 1024;

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private volatile String pendingManualBackupContent = null;

    @Override
    protected void handleOnDestroy() {
        pendingManualBackupContent = null;
        cleanupAllRestoreTempFiles();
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

    private File getRestoreStagingDir() throws IOException {
        File dir = new File(getContext().getCacheDir(), RESTORE_STAGING_DIR);
        if (!dir.exists() && !dir.mkdirs()) {
            throw new IOException("복원 임시 폴더를 생성하지 못했어요.");
        }
        return dir;
    }

    private void cleanupAllRestoreTempFiles() {
        try {
            File dir = new File(getContext().getCacheDir(), RESTORE_STAGING_DIR);
            File[] files = dir.listFiles();
            if (files != null) {
                for (File f : files) {
                    if (f != null && f.isFile()) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }
        } catch (Throwable ignored) {
            // Best-effort cleanup
        }
    }

    private File resolveSafeStagingFile(String rawPath) throws IOException {
        if (rawPath == null || rawPath.trim().isEmpty()) {
            throw new IOException("임시 파일 경로가 비어 있어요.");
        }
        File dir = getRestoreStagingDir().getCanonicalFile();
        File target = new File(rawPath).getCanonicalFile();
        String dirPath = dir.getPath();
        String targetPath = target.getPath();
        if (!targetPath.startsWith(dirPath + File.separator)) {
            throw new SecurityException("허용되지 않은 임시 파일 경로예요.");
        }
        return target;
    }

    private static final class StagedRestoreFile {
        final File file;
        final long byteLength;

        StagedRestoreFile(File file, long byteLength) {
            this.file = file;
            this.byteLength = byteLength;
        }
    }

    private StagedRestoreFile stageRestoreUriToCacheFile(Uri uri) throws IOException {
        cleanupAllRestoreTempFiles();
        File stagingDir = getRestoreStagingDir();
        File tempFile = new File(stagingDir, "restore-" + UUID.randomUUID().toString() + ".json");
        ContentResolver resolver = getContext().getContentResolver();

        boolean success = false;
        long writtenBytes = 0L;
        try (InputStream in = resolver.openInputStream(uri)) {
            if (in == null) {
                throw new FileNotFoundException("입력 스트림을 열 수 없습니다.");
            }
            try (FileOutputStream out = new FileOutputStream(tempFile)) {
                byte[] chunk = new byte[65536];
                int bomChecked = 0;
                byte[] bomHead = new byte[3];
                boolean seenNonWhitespace = false;
                int read;

                while ((read = in.read(chunk)) != -1) {
                    int startIdx = 0;

                    // Strip optional UTF-8 BOM (EF BB BF) from the very beginning of the file
                    while (bomChecked < 3 && startIdx < read) {
                        bomHead[bomChecked++] = chunk[startIdx++];
                        if (bomChecked == 3) {
                            if (bomHead[0] == (byte) 0xEF && bomHead[1] == (byte) 0xBB && bomHead[2] == (byte) 0xBF) {
                                // BOM stripped; nothing from bomHead to write
                            } else {
                                // Not a BOM: verify first non-whitespace byte and write bomHead
                                for (int b = 0; b < 3; b++) {
                                    if (!seenNonWhitespace) {
                                        int ub = bomHead[b] & 0xFF;
                                        if (ub == ' ' || ub == '\t' || ub == '\r' || ub == '\n') {
                                            continue;
                                        }
                                        if (ub != '{') {
                                            throw new IOException("선택한 파일이 올바른 JSON 백업 형식이 아니에요.");
                                        }
                                        seenNonWhitespace = true;
                                    }
                                }
                                out.write(bomHead, 0, 3);
                                writtenBytes += 3;
                            }
                        }
                    }

                    if (bomChecked < 3) {
                        // File ended within first 2 bytes; handle after loop
                        continue;
                    }

                    int remaining = read - startIdx;
                    if (remaining > 0) {
                        if (!seenNonWhitespace) {
                            for (int i = startIdx; i < read; i++) {
                                int ub = chunk[i] & 0xFF;
                                if (ub == ' ' || ub == '\t' || ub == '\r' || ub == '\n') {
                                    continue;
                                }
                                if (ub != '{') {
                                    throw new IOException("선택한 파일이 올바른 JSON 백업 형식이 아니에요.");
                                }
                                seenNonWhitespace = true;
                                break;
                            }
                        }
                        if (writtenBytes + remaining > MAX_RESTORE_BYTES) {
                            throw new IOException("백업 파일 크기가 허용 한도(200MB)를 초과했어요.");
                        }
                        out.write(chunk, startIdx, remaining);
                        writtenBytes += remaining;
                    }
                }

                // Handle tiny files (< 3 bytes)
                if (bomChecked > 0 && bomChecked < 3) {
                    for (int b = 0; b < bomChecked; b++) {
                        if (!seenNonWhitespace) {
                            int ub = bomHead[b] & 0xFF;
                            if (ub == ' ' || ub == '\t' || ub == '\r' || ub == '\n') {
                                continue;
                            }
                            if (ub != '{') {
                                throw new IOException("선택한 파일이 올바른 JSON 백업 형식이 아니에요.");
                            }
                            seenNonWhitespace = true;
                        }
                    }
                    out.write(bomHead, 0, bomChecked);
                    writtenBytes += bomChecked;
                }

                if (writtenBytes == 0L || !seenNonWhitespace) {
                    throw new IOException("백업 파일이 비어 있어요.");
                }
                out.flush();
            }
            success = true;
            return new StagedRestoreFile(tempFile, writtenBytes);
        } finally {
            if (!success && tempFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tempFile.delete();
            }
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
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(
                Intent.EXTRA_MIME_TYPES,
                new String[] { "application/json", "text/json", "text/plain", "application/octet-stream" }
            );
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(call, intent, "handleOpenRestoreFile");
        } catch (Throwable t) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("canceled", false);
            ret.put("error", "파일 선택 창을 열지 못했어요: " + (t.getMessage() != null ? t.getMessage() : "알 수 없는 오류"));
            call.resolve(ret);
        }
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
        final String displayName = resolveDisplayName(uri, "backup.json");
        ioExecutor.execute(() -> {
            try {
                StagedRestoreFile staged = stageRestoreUriToCacheFile(uri);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("canceled", false);
                ret.put("fileName", displayName);
                ret.put("uri", uri.toString());
                ret.put("tempPath", staged.file.getAbsolutePath());
                ret.put("byteLength", staged.byteLength);
                call.resolve(ret);
            } catch (OutOfMemoryError oom) {
                cleanupAllRestoreTempFiles();
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("canceled", false);
                ret.put("error", "기기의 메모리가 부족하여 백업 파일을 불러오지 못했어요.");
                call.resolve(ret);
            } catch (Throwable ex) {
                cleanupAllRestoreTempFiles();
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("canceled", false);
                String msg = ex.getMessage();
                ret.put("error", "백업 파일을 읽지 못했어요: " + (msg != null && !msg.isEmpty() ? msg : ex.getClass().getSimpleName()));
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void readRestoreFileChunk(PluginCall call) {
        final String rawPath = call.getString("tempPath");
        final long offset = call.getData().optLong("offset", 0L);
        final int requestedLength = call.getData().optInt("length", MAX_CHUNK_BYTES);
        final int chunkSize = Math.max(1, Math.min(requestedLength, MAX_CHUNK_BYTES));

        ioExecutor.execute(() -> {
            try {
                File file = resolveSafeStagingFile(rawPath);
                if (!file.exists() || !file.isFile()) {
                    JSObject ret = new JSObject();
                    ret.put("ok", false);
                    ret.put("error", "임시 백업 파일을 찾을 수 없어요.");
                    call.resolve(ret);
                    return;
                }
                long fileLen = file.length();
                if (offset < 0 || offset >= fileLen) {
                    JSObject ret = new JSObject();
                    ret.put("ok", true);
                    ret.put("dataBase64", "");
                    ret.put("bytesRead", 0);
                    ret.put("eof", true);
                    call.resolve(ret);
                    return;
                }

                int toRead = (int) Math.min((long) chunkSize, fileLen - offset);
                byte[] buffer = new byte[toRead];
                int actualRead = 0;
                try (RandomAccessFile raf = new RandomAccessFile(file, "r")) {
                    raf.seek(offset);
                    while (actualRead < toRead) {
                        int n = raf.read(buffer, actualRead, toRead - actualRead);
                        if (n <= 0) break;
                        actualRead += n;
                    }
                }
                boolean eof = (offset + actualRead) >= fileLen;
                String b64 = actualRead > 0 ? Base64.encodeToString(buffer, 0, actualRead, Base64.NO_WRAP) : "";

                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("dataBase64", b64);
                ret.put("bytesRead", actualRead);
                ret.put("eof", eof);
                call.resolve(ret);
            } catch (Throwable ex) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("error", "백업 파일 조각을 읽지 못했어요: " + (ex.getMessage() != null ? ex.getMessage() : "알 수 없는 오류"));
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void cleanupRestoreTempFile(PluginCall call) {
        final String rawPath = call.getString("tempPath");
        ioExecutor.execute(() -> {
            try {
                if (rawPath != null && !rawPath.trim().isEmpty()) {
                    File file = resolveSafeStagingFile(rawPath);
                    if (file.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        file.delete();
                    }
                } else {
                    cleanupAllRestoreTempFiles();
                }
            } catch (Throwable ignored) {
                // Best-effort cleanup
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        });
    }
}
