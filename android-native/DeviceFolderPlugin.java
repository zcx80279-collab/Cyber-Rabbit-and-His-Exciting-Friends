package com.cyberrabbit.os;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.DocumentsContract;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Storage Access Framework (SAF) device internal folder plugin for CyberRabbit OS on Android.
 * Allows picking persistent internal/SD folders via ACTION_OPEN_DOCUMENT_TREE,
 * listing folders/files, creating subfolders, uploading files (chunked to avoid Binder limits),
 * opening files natively or via chunked read, renaming, moving, and deleting entries.
 */
@CapacitorPlugin(name = "DeviceFolder")
public class DeviceFolderPlugin extends Plugin {

    private static final String UPLOAD_STAGING_DIR = "device-folder-upload";
    private static final String READ_STAGING_DIR = "device-folder-read";
    private static final int MAX_CHUNK_BYTES = 512 * 1024;
    private static final long MAX_STAGED_FILE_BYTES = 250L * 1024L * 1024L;

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private final Map<String, File> pendingUploads = new ConcurrentHashMap<>();
    private final Map<String, File> activeReads = new ConcurrentHashMap<>();

    @Override
    protected void handleOnDestroy() {
        cleanupTempMap(pendingUploads, UPLOAD_STAGING_DIR);
        cleanupTempMap(activeReads, READ_STAGING_DIR);
        ioExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    private void cleanupTempMap(Map<String, File> map, String dirName) {
        try {
            for (File f : map.values()) {
                if (f != null && f.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }
            map.clear();
            File dir = new File(getContext().getCacheDir(), dirName);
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

    private File getStagingDir(String dirName) throws IOException {
        File dir = new File(getContext().getCacheDir(), dirName);
        if (!dir.exists() && !dir.mkdirs()) {
            throw new IOException("임시 작업 폴더를 생성하지 못했어요.");
        }
        return dir;
    }

    private String toIsoTimestamp(long millis) {
        if (millis <= 0L) return "";
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date(millis));
    }

    private boolean hasPersistedReadPermission(Uri treeUri) {
        if (treeUri == null) return false;
        ContentResolver resolver = getContext().getContentResolver();
        List<UriPermission> perms = resolver.getPersistedUriPermissions();
        for (UriPermission perm : perms) {
            if (treeUri.equals(perm.getUri()) && perm.isReadPermission()) {
                return true;
            }
        }
        return false;
    }

    private boolean hasPersistedWritePermission(Uri treeUri) {
        if (treeUri == null) return false;
        ContentResolver resolver = getContext().getContentResolver();
        List<UriPermission> perms = resolver.getPersistedUriPermissions();
        for (UriPermission perm : perms) {
            if (treeUri.equals(perm.getUri()) && perm.isWritePermission()) {
                return true;
            }
        }
        return false;
    }

    private String resolveTreeRootName(Uri treeUri) {
        if (treeUri == null) return "기기 폴더";
        ContentResolver resolver = getContext().getContentResolver();
        try {
            String docId = DocumentsContract.getTreeDocumentId(treeUri);
            Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
            try (Cursor cursor = resolver.query(
                docUri,
                new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME },
                null,
                null,
                null
            )) {
                if (cursor != null && cursor.moveToFirst()) {
                    int idx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME);
                    if (idx >= 0) {
                        String name = cursor.getString(idx);
                        if (name != null && !name.trim().isEmpty()) {
                            return name.trim();
                        }
                    }
                }
            }
            if (docId != null && !docId.trim().isEmpty()) {
                int colon = docId.lastIndexOf(':');
                String tail = colon >= 0 ? docId.substring(colon + 1) : docId;
                int slash = tail.lastIndexOf('/');
                String folderName = slash >= 0 ? tail.substring(slash + 1) : tail;
                if (!folderName.trim().isEmpty()) {
                    return folderName.trim();
                }
                if ("primary".equalsIgnoreCase(docId.replace(":", ""))) {
                    return "내부 저장소";
                }
            }
        } catch (Exception ignored) {
            // Fall back to default label
        }
        return "내부 폴더";
    }

    private List<String> extractPathSegments(PluginCall call) {
        List<String> segments = new ArrayList<>();
        JSArray arr = call.getArray("pathSegments");
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                try {
                    String seg = arr.getString(i);
                    if (seg != null && !seg.trim().isEmpty() && !".".equals(seg.trim()) && !"..".equals(seg.trim())) {
                        segments.add(seg.trim());
                    }
                } catch (Exception ignored) {}
            }
        }
        return segments;
    }

    private String findChildDocumentId(
        ContentResolver resolver,
        Uri treeUri,
        String parentDocId,
        String targetName,
        boolean requireDirectory
    ) {
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] projection = new String[] {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE
        };
        try (Cursor cursor = resolver.query(childrenUri, projection, null, null, null)) {
            if (cursor == null) return null;
            int idIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID);
            int nameIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME);
            int mimeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE);
            while (cursor.moveToNext()) {
                String docId = idIdx >= 0 ? cursor.getString(idIdx) : null;
                String name = nameIdx >= 0 ? cursor.getString(nameIdx) : null;
                String mime = mimeIdx >= 0 ? cursor.getString(mimeIdx) : null;
                if (docId == null || name == null) continue;
                boolean isDir = DocumentsContract.Document.MIME_TYPE_DIR.equals(mime);
                if (requireDirectory && !isDir) continue;
                if (name.equals(targetName)) {
                    return docId;
                }
            }
        }
        return null;
    }

    private String resolveDirectoryDocumentId(Uri treeUri, List<String> pathSegments) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        String currentDocId = DocumentsContract.getTreeDocumentId(treeUri);
        for (String seg : pathSegments) {
            String childId = findChildDocumentId(resolver, treeUri, currentDocId, seg, true);
            if (childId == null) {
                throw new FileNotFoundException("하위 폴더를 찾을 수 없어요: " + seg);
            }
            currentDocId = childId;
        }
        return currentDocId;
    }

    private String sanitizeEntryName(String rawName) throws IOException {
        if (rawName == null) {
            throw new IOException("이름을 입력해 주세요.");
        }
        String trimmed = rawName.trim();
        if (trimmed.isEmpty() || ".".equals(trimmed) || "..".equals(trimmed) || trimmed.matches(".*[\\\\/:*?\"<>|].*")) {
            throw new IOException("이름에 사용할 수 없는 문자가 포함되어 있어요.");
        }
        return trimmed;
    }

    @PluginMethod
    public void pickDeviceFolder(PluginCall call) {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
            intent.addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION |
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION |
                Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
            );
            startActivityForResult(call, intent, "handlePickDeviceFolder");
        } catch (Throwable t) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("canceled", false);
            ret.put("error", "기기 폴더 선택 화면을 열지 못했어요: " + (t.getMessage() != null ? t.getMessage() : "알 수 없는 오류"));
            call.resolve(ret);
        }
    }

    @ActivityCallback
    private void handlePickDeviceFolder(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("canceled", true);
            call.resolve(ret);
            return;
        }

        Intent data = result.getData();
        Uri treeUri = data.getData();
        int takeFlags = data.getFlags()
            & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        if ((takeFlags & Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0) {
            takeFlags |= Intent.FLAG_GRANT_READ_URI_PERMISSION;
        }
        if ((takeFlags & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == 0) {
            takeFlags |= Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
        }

        ContentResolver resolver = getContext().getContentResolver();
        try {
            resolver.takePersistableUriPermission(treeUri, takeFlags);
        } catch (SecurityException firstEx) {
            try {
                resolver.takePersistableUriPermission(treeUri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (SecurityException secondEx) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("canceled", false);
                ret.put("error", "선택한 기기 폴더의 접근 권한을 유지하지 못했어요. 내부 저장소나 Documents 하위 폴더를 선택해 주세요.");
                call.resolve(ret);
                return;
            }
        }

        String folderName = resolveTreeRootName(treeUri);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("canceled", false);
        ret.put("treeUri", treeUri.toString());
        ret.put("name", folderName);
        call.resolve(ret);
    }

    private static final class DocEntry {
        final String documentId;
        final String name;
        final boolean isDirectory;
        final String mimeType;
        final long size;
        final long lastModified;

        DocEntry(String documentId, String name, boolean isDirectory, String mimeType, long size, long lastModified) {
            this.documentId = documentId;
            this.name = name;
            this.isDirectory = isDirectory;
            this.mimeType = mimeType;
            this.size = size;
            this.lastModified = lastModified;
        }
    }

    @PluginMethod
    public void listFolderEntries(PluginCall call) {
        final String rawUri = call.getString("treeUri");
        final List<String> pathSegments = extractPathSegments(call);

        ioExecutor.execute(() -> {
            if (rawUri == null || rawUri.trim().isEmpty()) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("needsPermission", true);
                ret.put("error", "연결된 기기 폴더 정보가 없어요.");
                call.resolve(ret);
                return;
            }

            Uri treeUri = Uri.parse(rawUri);
            if (!hasPersistedReadPermission(treeUri)) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("needsPermission", true);
                ret.put("error", "기기 폴더 접근 권한이 해제되었어요. 「기기 폴더 연결」을 눌러 다시 선택해 주세요.");
                call.resolve(ret);
                return;
            }

            ContentResolver resolver = getContext().getContentResolver();
            try {
                String parentDocId = resolveDirectoryDocumentId(treeUri, pathSegments);
                Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
                String[] projection = new String[] {
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                    DocumentsContract.Document.COLUMN_MIME_TYPE,
                    DocumentsContract.Document.COLUMN_SIZE,
                    DocumentsContract.Document.COLUMN_LAST_MODIFIED
                };

                List<DocEntry> list = new ArrayList<>();
                try (Cursor cursor = resolver.query(childrenUri, projection, null, null, null)) {
                    if (cursor == null) {
                        JSObject ret = new JSObject();
                        ret.put("ok", false);
                        ret.put("needsPermission", true);
                        ret.put("error", "기기 폴더 목록을 조회하지 못했어요. 폴더를 다시 연결해 주세요.");
                        call.resolve(ret);
                        return;
                    }
                    int idIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID);
                    int nameIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME);
                    int mimeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE);
                    int sizeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE);
                    int modIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED);

                    while (cursor.moveToNext()) {
                        String docId = idIdx >= 0 ? cursor.getString(idIdx) : null;
                        String name = nameIdx >= 0 ? cursor.getString(nameIdx) : null;
                        if (docId == null || name == null || name.trim().isEmpty()) continue;
                        String mime = mimeIdx >= 0 ? cursor.getString(mimeIdx) : null;
                        boolean isDir = DocumentsContract.Document.MIME_TYPE_DIR.equals(mime);
                        long size = (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) ? cursor.getLong(sizeIdx) : 0L;
                        long lastMod = (modIdx >= 0 && !cursor.isNull(modIdx)) ? cursor.getLong(modIdx) : 0L;
                        list.add(new DocEntry(
                            docId,
                            name,
                            isDir,
                            mime != null && !mime.isEmpty() ? mime : (isDir ? DocumentsContract.Document.MIME_TYPE_DIR : "application/octet-stream"),
                            size,
                            lastMod
                        ));
                    }
                }

                Collections.sort(list, (a, b) -> {
                    if (a.isDirectory != b.isDirectory) return a.isDirectory ? -1 : 1;
                    return a.name.compareToIgnoreCase(b.name);
                });

                JSArray entries = new JSArray();
                for (DocEntry entry : list) {
                    JSObject item = new JSObject();
                    item.put("documentId", entry.documentId);
                    item.put("name", entry.name);
                    item.put("kind", entry.isDirectory ? "folder" : "file");
                    item.put("mimeType", entry.mimeType);
                    item.put("size", entry.size);
                    item.put("modifiedAt", toIsoTimestamp(entry.lastModified));
                    entries.put(item);
                }

                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("entries", entries);
                call.resolve(ret);
            } catch (SecurityException secEx) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("needsPermission", true);
                ret.put("error", "기기 폴더 접근 권한이 만료되었어요. 「기기 폴더 연결」을 눌러 다시 선택해 주세요.");
                call.resolve(ret);
            } catch (Exception ex) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("error", ex.getMessage() != null ? ex.getMessage() : "기기 폴더 목록을 불러오지 못했어요.");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void createSubfolder(PluginCall call) {
        final String rawUri = call.getString("treeUri");
        final String rawFolderName = call.getString("folderName");
        final List<String> pathSegments = extractPathSegments(call);

        ioExecutor.execute(() -> {
            try {
                if (rawUri == null || rawUri.trim().isEmpty()) {
                    throw new IOException("연결된 기기 폴더 정보가 없어요.");
                }
                Uri treeUri = Uri.parse(rawUri);
                if (!hasPersistedWritePermission(treeUri)) {
                    throw new SecurityException("기기 폴더 쓰기 권한이 필요해요. 「기기 폴더 연결」을 눌러 다시 선택해 주세요.");
                }
                String folderName = sanitizeEntryName(rawFolderName);
                ContentResolver resolver = getContext().getContentResolver();
                String parentDocId = resolveDirectoryDocumentId(treeUri, pathSegments);
                String existing = findChildDocumentId(resolver, treeUri, parentDocId, folderName, true);
                if (existing != null) {
                    throw new IOException("같은 이름의 폴더가 이미 있어요.");
                }
                Uri parentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, parentDocId);
                Uri created = DocumentsContract.createDocument(
                    resolver,
                    parentUri,
                    DocumentsContract.Document.MIME_TYPE_DIR,
                    folderName
                );
                if (created == null) {
                    throw new IOException("기기 폴더에 새 폴더를 만들지 못했어요.");
                }
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("documentId", DocumentsContract.getDocumentId(created));
                ret.put("name", folderName);
                call.resolve(ret);
            } catch (Exception ex) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("error", ex.getMessage() != null ? ex.getMessage() : "새 폴더를 만들지 못했어요.");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void beginWriteFile(PluginCall call) {
        ioExecutor.execute(() -> {
            try {
                File dir = getStagingDir(UPLOAD_STAGING_DIR);
                String uploadId = UUID.randomUUID().toString();
                File tempFile = new File(dir, "upload-" + uploadId + ".bin");
                if (!tempFile.createNewFile()) {
                    throw new IOException("임시 업로드 파일을 생성하지 못했어요.");
                }
                pendingUploads.put(uploadId, tempFile);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("uploadId", uploadId);
                call.resolve(ret);
            } catch (Exception ex) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("error", ex.getMessage() != null ? ex.getMessage() : "업로드 준비에 실패했어요.");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void appendWriteChunk(PluginCall call) {
        final String uploadId = call.getString("uploadId");
        final String dataBase64 = call.getString("dataBase64", "");

        ioExecutor.execute(() -> {
            try {
                File tempFile = uploadId != null ? pendingUploads.get(uploadId) : null;
                if (tempFile == null || !tempFile.exists()) {
                    throw new FileNotFoundException("임시 업로드 파일을 찾을 수 없어요.");
                }
                byte[] decoded = Base64.decode(dataBase64, Base64.DEFAULT);
                if (tempFile.length() + decoded.length > MAX_STAGED_FILE_BYTES) {
                    throw new IOException("파일 크기가 허용 한도(250MB)를 초과했어요.");
                }
                try (FileOutputStream out = new FileOutputStream(tempFile, true)) {
                    out.write(decoded);
                    out.flush();
                }
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Exception ex) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("error", ex.getMessage() != null ? ex.getMessage() : "파일 데이터 기록에 실패했어요.");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void commitWriteFile(PluginCall call) {
        final String uploadId = call.getString("uploadId");
        final String rawUri = call.getString("treeUri");
        final String rawFileName = call.getString("fileName");
        final String rawMime = call.getString("mimeType", "application/octet-stream");
        final List<String> pathSegments = extractPathSegments(call);

        ioExecutor.execute(() -> {
            File tempFile = uploadId != null ? pendingUploads.remove(uploadId) : null;
            try {
                if (tempFile == null || !tempFile.exists()) {
                    throw new FileNotFoundException("임시 업로드 파일을 찾을 수 없어요.");
                }
                if (rawUri == null || rawUri.trim().isEmpty()) {
                    throw new IOException("연결된 기기 폴더 정보가 없어요.");
                }
                Uri treeUri = Uri.parse(rawUri);
                if (!hasPersistedWritePermission(treeUri)) {
                    throw new SecurityException("기기 폴더 쓰기 권한이 필요해요. 「기기 폴더 연결」을 눌러 다시 선택해 주세요.");
                }

                String fileName = sanitizeEntryName(rawFileName);
                String mimeType = (rawMime != null && !rawMime.trim().isEmpty()) ? rawMime.trim() : "application/octet-stream";
                ContentResolver resolver = getContext().getContentResolver();
                String parentDocId = resolveDirectoryDocumentId(treeUri, pathSegments);

                String existingDocId = findChildDocumentId(resolver, treeUri, parentDocId, fileName, false);
                Uri targetUri;
                if (existingDocId != null) {
                    targetUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, existingDocId);
                } else {
                    Uri parentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, parentDocId);
                    targetUri = DocumentsContract.createDocument(resolver, parentUri, mimeType, fileName);
                }

                if (targetUri == null) {
                    throw new IOException("기기 폴더에 파일을 생성하지 못했어요.");
                }

                OutputStream out = null;
                try {
                    try {
                        out = resolver.openOutputStream(targetUri, "rwt");
                    } catch (Exception ignored) {
                        out = null;
                    }
                    if (out == null) {
                        out = resolver.openOutputStream(targetUri, "wt");
                    }
                    if (out == null) {
                        out = resolver.openOutputStream(targetUri);
                    }
                    if (out == null) {
                        throw new IOException("기기 파일에 쓸 수 없어요.");
                    }
                    try (InputStream in = new FileInputStream(tempFile)) {
                        byte[] buf = new byte[65536];
                        int read;
                        while ((read = in.read(buf)) != -1) {
                            out.write(buf, 0, read);
                        }
                        out.flush();
                    }
                } finally {
                    if (out != null) {
                        try {
                            out.close();
                        } catch (IOException ignored) {}
                    }
                }

                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("documentId", DocumentsContract.getDocumentId(targetUri));
                call.resolve(ret);
            } catch (Exception ex) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("error", ex.getMessage() != null ? ex.getMessage() : "기기 폴더에 파일을 저장하지 못했어요.");
                call.resolve(ret);
            } finally {
                if (tempFile != null && tempFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tempFile.delete();
                }
            }
        });
    }

    @PluginMethod
    public void abortWriteFile(PluginCall call) {
        final String uploadId = call.getString("uploadId");
        ioExecutor.execute(() -> {
            if (uploadId != null) {
                File tempFile = pendingUploads.remove(uploadId);
                if (tempFile != null && tempFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tempFile.delete();
                }
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void openDocument(PluginCall call) {
        final String rawUri = call.getString("treeUri");
        final String documentId = call.getString("documentId");
        final String mimeType = call.getString("mimeType", "*/*");
        final String fileName = call.getString("fileName", "파일");

        if (rawUri == null || rawUri.trim().isEmpty() || documentId == null || documentId.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("noViewer", false);
            ret.put("error", "열 수 있는 파일 정보가 없어요.");
            call.resolve(ret);
            return;
        }

        try {
            Uri treeUri = Uri.parse(rawUri);
            Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, documentId);
            String resolvedMime = (mimeType != null && !mimeType.trim().isEmpty() && !"application/octet-stream".equals(mimeType))
                ? mimeType.trim()
                : "*/*";

            Intent viewIntent = new Intent(Intent.ACTION_VIEW);
            viewIntent.setDataAndType(docUri, resolvedMime);
            viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

            Intent chooser = Intent.createChooser(viewIntent, fileName + " 열기");
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);

            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("mode", "intent");
            call.resolve(ret);
        } catch (ActivityNotFoundException noAppEx) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("noViewer", true);
            ret.put("error", "이 파일 형식을 열 수 있는 앱을 찾지 못했어요.");
            call.resolve(ret);
        } catch (Throwable ex) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("noViewer", true);
            ret.put("error", ex.getMessage() != null ? ex.getMessage() : "파일을 열지 못했어요.");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void beginReadFile(PluginCall call) {
        final String rawUri = call.getString("treeUri");
        final String documentId = call.getString("documentId");

        ioExecutor.execute(() -> {
            File tempFile = null;
            try {
                if (rawUri == null || rawUri.trim().isEmpty() || documentId == null || documentId.trim().isEmpty()) {
                    throw new IOException("읽을 파일 정보가 없어요.");
                }
                Uri treeUri = Uri.parse(rawUri);
                Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, documentId);
                File dir = getStagingDir(READ_STAGING_DIR);
                String readId = UUID.randomUUID().toString();
                tempFile = new File(dir, "read-" + readId + ".bin");

                long totalBytes = 0L;
                ContentResolver resolver = getContext().getContentResolver();
                try (InputStream in = resolver.openInputStream(docUri);
                     FileOutputStream out = new FileOutputStream(tempFile)) {
                    if (in == null) {
                        throw new FileNotFoundException("기기 파일을 읽을 수 없어요.");
                    }
                    byte[] buf = new byte[65536];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        if (totalBytes + read > MAX_STAGED_FILE_BYTES) {
                            throw new IOException("파일 크기가 너무 커서 직접 다운로드할 수 없어요.");
                        }
                        out.write(buf, 0, read);
                        totalBytes += read;
                    }
                    out.flush();
                }

                activeReads.put(readId, tempFile);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("readId", readId);
                ret.put("byteLength", totalBytes);
                call.resolve(ret);
            } catch (Exception ex) {
                if (tempFile != null && tempFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tempFile.delete();
                }
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("error", ex.getMessage() != null ? ex.getMessage() : "파일을 읽지 못했어요.");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void readFileChunk(PluginCall call) {
        final String readId = call.getString("readId");
        final long offset = call.getData().optLong("offset", 0L);
        final int requestedLength = call.getData().optInt("length", MAX_CHUNK_BYTES);
        final int chunkSize = Math.max(1, Math.min(requestedLength, MAX_CHUNK_BYTES));

        ioExecutor.execute(() -> {
            try {
                File file = readId != null ? activeReads.get(readId) : null;
                if (file == null || !file.exists()) {
                    throw new FileNotFoundException("읽기 세션 파일을 찾을 수 없어요.");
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
            } catch (Exception ex) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("error", ex.getMessage() != null ? ex.getMessage() : "파일 조각을 읽지 못했어요.");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void closeReadFile(PluginCall call) {
        final String readId = call.getString("readId");
        ioExecutor.execute(() -> {
            if (readId != null) {
                File tempFile = activeReads.remove(readId);
                if (tempFile != null && tempFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tempFile.delete();
                }
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void renameEntry(PluginCall call) {
        final String rawUri = call.getString("treeUri");
        final String documentId = call.getString("documentId");
        final String rawNewName = call.getString("newName");

        ioExecutor.execute(() -> {
            try {
                if (rawUri == null || rawUri.trim().isEmpty() || documentId == null || documentId.trim().isEmpty()) {
                    throw new IOException("이름을 변경할 대상 정보가 없어요.");
                }
                Uri treeUri = Uri.parse(rawUri);
                if (!hasPersistedWritePermission(treeUri)) {
                    throw new SecurityException("기기 폴더 쓰기 권한이 필요해요.");
                }
                String newName = sanitizeEntryName(rawNewName);
                ContentResolver resolver = getContext().getContentResolver();
                Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, documentId);
                Uri renamedUri = DocumentsContract.renameDocument(resolver, docUri, newName);
                if (renamedUri == null) {
                    throw new IOException("이름을 변경하지 못했어요.");
                }
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("documentId", DocumentsContract.getDocumentId(renamedUri));
                call.resolve(ret);
            } catch (Exception ex) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("error", ex.getMessage() != null ? ex.getMessage() : "이름을 변경하지 못했어요.");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void deleteEntry(PluginCall call) {
        final String rawUri = call.getString("treeUri");
        final String documentId = call.getString("documentId");

        ioExecutor.execute(() -> {
            try {
                if (rawUri == null || rawUri.trim().isEmpty() || documentId == null || documentId.trim().isEmpty()) {
                    throw new IOException("삭제할 대상 정보가 없어요.");
                }
                Uri treeUri = Uri.parse(rawUri);
                if (!hasPersistedWritePermission(treeUri)) {
                    throw new SecurityException("기기 폴더 쓰기 권한이 필요해요.");
                }
                ContentResolver resolver = getContext().getContentResolver();
                Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, documentId);
                boolean deleted = DocumentsContract.deleteDocument(resolver, docUri);
                if (!deleted) {
                    throw new IOException("항목을 삭제하지 못했어요.");
                }
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Exception ex) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("error", ex.getMessage() != null ? ex.getMessage() : "항목을 삭제하지 못했어요.");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void moveEntry(PluginCall call) {
        final String rawUri = call.getString("treeUri");
        final String documentId = call.getString("documentId");
        final String fileName = call.getString("fileName");
        final String mimeType = call.getString("mimeType", "application/octet-stream");
        final String targetFolderName = call.getString("targetFolderName");
        final List<String> pathSegments = extractPathSegments(call);

        ioExecutor.execute(() -> {
            try {
                if (rawUri == null || rawUri.trim().isEmpty() || documentId == null || documentId.trim().isEmpty()) {
                    throw new IOException("이동할 대상 정보가 없어요.");
                }
                if (targetFolderName == null || targetFolderName.trim().isEmpty()) {
                    throw new IOException("이동할 대상 폴더를 선택해 주세요.");
                }
                Uri treeUri = Uri.parse(rawUri);
                if (!hasPersistedWritePermission(treeUri)) {
                    throw new SecurityException("기기 폴더 쓰기 권한이 필요해요.");
                }

                ContentResolver resolver = getContext().getContentResolver();
                String sourceParentDocId = resolveDirectoryDocumentId(treeUri, pathSegments);
                String targetParentDocId;
                if ("..".equals(targetFolderName.trim())) {
                    if (pathSegments.isEmpty()) {
                        throw new IOException("이미 최상위 폴더예요.");
                    }
                    List<String> parentPath = new ArrayList<>(pathSegments.subList(0, pathSegments.size() - 1));
                    targetParentDocId = resolveDirectoryDocumentId(treeUri, parentPath);
                } else {
                    String childDirId = findChildDocumentId(
                        resolver,
                        treeUri,
                        sourceParentDocId,
                        targetFolderName.trim(),
                        true
                    );
                    if (childDirId == null) {
                        throw new FileNotFoundException("대상 폴더를 찾지 못했어요: " + targetFolderName);
                    }
                    targetParentDocId = childDirId;
                }

                Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, documentId);
                Uri sourceParentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, sourceParentDocId);
                Uri targetParentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, targetParentDocId);

                Uri movedUri = null;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    try {
                        movedUri = DocumentsContract.moveDocument(resolver, docUri, sourceParentUri, targetParentUri);
                    } catch (UnsupportedOperationException | SecurityException ignored) {
                        movedUri = null;
                    }
                }

                if (movedUri == null) {
                    String safeName = sanitizeEntryName(fileName != null ? fileName : "file");
                    String resolvedMime = (mimeType != null && !mimeType.trim().isEmpty()) ? mimeType.trim() : "application/octet-stream";
                    Uri copiedUri = DocumentsContract.createDocument(resolver, targetParentUri, resolvedMime, safeName);
                    if (copiedUri == null) {
                        throw new IOException("대상 폴더에 파일을 생성하지 못했어요.");
                    }
                    try (InputStream in = resolver.openInputStream(docUri);
                         OutputStream out = resolver.openOutputStream(copiedUri, "wt")) {
                        if (in == null || out == null) {
                            throw new IOException("파일 복사 스트림을 열지 못했어요.");
                        }
                        byte[] buf = new byte[65536];
                        int read;
                        while ((read = in.read(buf)) != -1) {
                            out.write(buf, 0, read);
                        }
                        out.flush();
                    } catch (Exception copyEx) {
                        try {
                            DocumentsContract.deleteDocument(resolver, copiedUri);
                        } catch (Exception ignored) {}
                        throw copyEx;
                    }
                    DocumentsContract.deleteDocument(resolver, docUri);
                }

                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Exception ex) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("error", ex.getMessage() != null ? ex.getMessage() : "파일을 이동하지 못했어요.");
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void releaseFolderPermission(PluginCall call) {
        final String rawUri = call.getString("treeUri");
        ioExecutor.execute(() -> {
            if (rawUri != null && !rawUri.trim().isEmpty()) {
                try {
                    getContext().getContentResolver().releasePersistableUriPermission(
                        Uri.parse(rawUri),
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    );
                } catch (Exception ignored) {
                    // Safe to ignore if already revoked
                }
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        });
    }
}
