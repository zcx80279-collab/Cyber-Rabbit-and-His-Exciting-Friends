package com.cyberrabbit.os;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONException;

/**
 * Native Android tablet app launcher & update-safe shortcut persistence plugin for CyberRabbit OS.
 *
 * Key capabilities:
 * - Launches external installed apps (including DroidDeck / launcher-category apps) reliably via
 *   getLaunchIntentForPackage, getLeanbackLaunchIntentForPackage, ACTION_MAIN activity resolution,
 *   intent:// URI parsing, deep links, and optional installed-app label keyword discovery.
 * - Uses FLAG_ACTIVITY_NEW_TASK | FLAG_ACTIVITY_RESET_TASK_IF_NEEDED so apps open cleanly in
 *   Android Tablet PC Mode / Samsung DeX / Lenovo Productivity Mode / Freeform multi-window.
 * - Persists user-configured tablet shortcuts in native SharedPreferences using synchronous commit()
 *   so registered apps survive APK / OS / WebView updates and PC Mode transitions.
 */
@CapacitorPlugin(name = "TabletAppLauncher")
public class TabletAppLauncherPlugin extends Plugin {

    private static final String PREFS_NAME = "cyberrabbit_convenience_shortcuts_v2";
    private static final String KEY_TABLET_SHORTCUTS_JSON = "tablet_shortcuts_json";
    private static final String PROGRAM_LINK_PREFS_NAME = "cyberrabbit_program_link_v2_native_prefs";
    private static final String KEY_PROGRAM_LINK_IDENTITY_JSON = "program_link_v2_device_identity_json";
    private static final String KEY_PROGRAM_LINK_REGISTRY_JSON = "program_link_v2_registry_json";
    private static final String PACKAGE_REGEX = "^[a-zA-Z][a-zA-Z0-9_]*(\\.[a-zA-Z][a-zA-Z0-9_]*)+$";

    private static boolean isDisallowedScheme(String uriString) {
        if (uriString == null) return true;
        String lower = uriString.trim().toLowerCase(Locale.ROOT);
        return lower.startsWith("javascript:")
            || lower.startsWith("data:")
            || lower.startsWith("vbscript:")
            || lower.startsWith("file:")
            || lower.startsWith("blob:");
    }

    private static boolean isLikelyPackageName(String value) {
        if (value == null) return false;
        String trimmed = value.trim();
        if (trimmed.isEmpty() || trimmed.contains("://") || trimmed.contains(" ")) return false;
        return trimmed.matches(PACKAGE_REGEX);
    }

    private static Intent applyPcModeSafeFlags(Intent intent) {
        if (intent == null) return null;
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        intent.addFlags(Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        return intent;
    }

    private static Intent buildPackageLaunchIntent(PackageManager pm, String packageName) {
        if (pm == null || packageName == null || packageName.trim().isEmpty()) {
            return null;
        }
        String pkg = packageName.trim();

        // 1. Standard launcher intent
        Intent launchIntent = pm.getLaunchIntentForPackage(pkg);
        if (launchIntent != null) {
            return applyPcModeSafeFlags(launchIntent);
        }

        // 2. Leanback / handheld / game-launcher intent (e.g. DroidDeck / TV / handheld launchers)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            Intent leanback = pm.getLeanbackLaunchIntentForPackage(pkg);
            if (leanback != null) {
                return applyPcModeSafeFlags(leanback);
            }
        }

        // 3. Explicit ACTION_MAIN query scoped to the target package (covers CATEGORY_LAUNCHER,
        // CATEGORY_HOME, CATEGORY_INFO, and OEM-specific entry activities in Tablet PC Mode)
        String[] preferredCategories = new String[] {
            Intent.CATEGORY_LAUNCHER,
            Intent.CATEGORY_HOME,
            Intent.CATEGORY_DEFAULT,
            null
        };
        for (String category : preferredCategories) {
            Intent query = new Intent(Intent.ACTION_MAIN);
            query.setPackage(pkg);
            if (category != null) {
                query.addCategory(category);
            }
            List<ResolveInfo> resolved = pm.queryIntentActivities(query, 0);
            if (resolved != null) {
                for (ResolveInfo info : resolved) {
                    if (info == null || info.activityInfo == null) continue;
                    ActivityInfo actInfo = info.activityInfo;
                    if (!actInfo.exported) continue;
                    Intent explicit = new Intent(Intent.ACTION_MAIN);
                    if (category != null) {
                        explicit.addCategory(category);
                    }
                    explicit.setComponent(new ComponentName(actInfo.packageName, actInfo.name));
                    return applyPcModeSafeFlags(explicit);
                }
            }
        }

        return null;
    }

    private Intent buildUriOrIntentLaunch(PackageManager pm, String rawCandidate) {
        if (rawCandidate == null) return null;
        String candidate = rawCandidate.trim();
        if (candidate.isEmpty() || isDisallowedScheme(candidate)) return null;

        if (isLikelyPackageName(candidate)) {
            return buildPackageLaunchIntent(pm, candidate);
        }

        if (candidate.toLowerCase(Locale.ROOT).startsWith("intent:")) {
            try {
                Intent parsed = Intent.parseUri(candidate, Intent.URI_INTENT_SCHEME);
                if (parsed != null) {
                    parsed.setSelector(null);
                    Uri data = parsed.getData();
                    if (data != null && isDisallowedScheme(data.toString())) {
                        return null;
                    }
                    applyPcModeSafeFlags(parsed);
                    if (pm.resolveActivity(parsed, PackageManager.MATCH_DEFAULT_ONLY) != null) {
                        return parsed;
                    }
                    String targetPkg = parsed.getPackage();
                    if (targetPkg != null && !targetPkg.trim().isEmpty()) {
                        Intent pkgIntent = buildPackageLaunchIntent(pm, targetPkg);
                        if (pkgIntent != null) return pkgIntent;
                    }
                }
            } catch (Exception ignored) {
                // Fall through to ACTION_VIEW
            }
        }

        Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(candidate));
        viewIntent.addCategory(Intent.CATEGORY_BROWSABLE);
        applyPcModeSafeFlags(viewIntent);
        if (pm.resolveActivity(viewIntent, PackageManager.MATCH_DEFAULT_ONLY) != null) {
            return viewIntent;
        }

        Intent plainView = new Intent(Intent.ACTION_VIEW, Uri.parse(candidate));
        applyPcModeSafeFlags(plainView);
        if (pm.resolveActivity(plainView, PackageManager.MATCH_DEFAULT_ONLY) != null) {
            return plainView;
        }

        Intent actionIntent = new Intent(candidate);
        applyPcModeSafeFlags(actionIntent);
        if (pm.resolveActivity(actionIntent, PackageManager.MATCH_DEFAULT_ONLY) != null) {
            return actionIntent;
        }

        return null;
    }

    private String findPackageByLabelKeywords(PackageManager pm, List<String> keywords) {
        if (pm == null || keywords == null || keywords.isEmpty()) return null;
        List<String> normalizedKeywords = new ArrayList<>();
        for (String kw : keywords) {
            if (kw != null && !kw.trim().isEmpty()) {
                normalizedKeywords.add(kw.trim().toLowerCase(Locale.ROOT));
            }
        }
        if (normalizedKeywords.isEmpty()) return null;

        Intent[] queries = new Intent[] {
            new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),
            new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        };
        Set<String> checkedPackages = new HashSet<>();

        for (Intent query : queries) {
            List<ResolveInfo> apps = pm.queryIntentActivities(query, 0);
            if (apps == null) continue;
            for (ResolveInfo info : apps) {
                if (info == null || info.activityInfo == null) continue;
                String pkg = info.activityInfo.packageName;
                if (pkg == null || !checkedPackages.add(pkg)) continue;

                String pkgLower = pkg.toLowerCase(Locale.ROOT);
                CharSequence labelSeq = info.loadLabel(pm);
                String labelLower = labelSeq != null ? labelSeq.toString().toLowerCase(Locale.ROOT) : "";

                for (String kw : normalizedKeywords) {
                    if (pkgLower.contains(kw) || labelLower.contains(kw)) {
                        return pkg;
                    }
                }
            }
        }
        return null;
    }

    private boolean startIntentSafely(Intent intent) {
        if (intent == null) return false;
        applyPcModeSafeFlags(intent);

        Activity activity = getActivity();
        if (activity != null && !activity.isFinishing()) {
            try {
                // Starting from the current Activity with FLAG_ACTIVITY_NEW_TASK preserves the
                // active display (e.g. Samsung DeX / Lenovo Tablet PC Mode display) while opening
                // the external app in its own independent window/task.
                activity.startActivity(intent);
                return true;
            } catch (Exception ignored) {
                // Fallback to application context below
            }
        }

        try {
            Context appCtx = getContext().getApplicationContext();
            appCtx.startActivity(intent);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isInMultiWindowModeSafe() {
        Activity activity = getActivity();
        if (activity == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            return activity.isInMultiWindowMode();
        }
        return false;
    }

    private List<String> readStringList(JSArray array) {
        List<String> out = new ArrayList<>();
        if (array == null) return out;
        for (int i = 0; i < array.length(); i++) {
            try {
                String value = array.getString(i);
                if (value != null && !value.trim().isEmpty()) {
                    out.add(value.trim());
                }
            } catch (JSONException ignored) {
                // Skip non-string entry
            }
        }
        return out;
    }

    @PluginMethod
    public void launchApp(PluginCall call) {
        String primaryTarget = call.getString("target", "").trim();
        if (primaryTarget.isEmpty()) {
            call.reject("실행할 앱 대상이 비어 있어요.");
            return;
        }

        List<String> candidates = new ArrayList<>();
        candidates.add(primaryTarget);
        for (String extra : readStringList(call.getArray("fallbackTargets"))) {
            if (!candidates.contains(extra)) {
                candidates.add(extra);
            }
        }
        List<String> labelKeywords = readStringList(call.getArray("labelKeywords"));

        Activity activity = getActivity();
        Runnable launchTask = () -> {
            PackageManager pm = getContext().getPackageManager();
            JSObject result = new JSObject();
            result.put("inMultiWindowMode", isInMultiWindowModeSafe());

            // Pass 1: Direct package / intent / URI resolution across primary & fallback targets
            for (String candidate : candidates) {
                Intent intent = buildUriOrIntentLaunch(pm, candidate);
                if (intent != null && startIntentSafely(intent)) {
                    result.put("completed", true);
                    result.put("launchedTarget", candidate);
                    result.put("method", isLikelyPackageName(candidate) ? "package" : "uri");
                    call.resolve(result);
                    return;
                }
            }

            // Pass 2: Installed-app discovery by label/package keyword (e.g. DroidDeck alternate package builds)
            if (!labelKeywords.isEmpty()) {
                String discoveredPkg = findPackageByLabelKeywords(pm, labelKeywords);
                if (discoveredPkg != null) {
                    Intent intent = buildPackageLaunchIntent(pm, discoveredPkg);
                    if (intent != null && startIntentSafely(intent)) {
                        result.put("completed", true);
                        result.put("launchedTarget", discoveredPkg);
                        result.put("method", "keyword-discovery");
                        call.resolve(result);
                        return;
                    }
                }
            }

            // Pass 3: Best-effort ACTION_VIEW fallback for custom schemes without DEFAULT category
            for (String candidate : candidates) {
                if (isLikelyPackageName(candidate) || isDisallowedScheme(candidate)) continue;
                try {
                    Intent fallbackView = applyPcModeSafeFlags(new Intent(Intent.ACTION_VIEW, Uri.parse(candidate)));
                    if (startIntentSafely(fallbackView)) {
                        result.put("completed", true);
                        result.put("launchedTarget", candidate);
                        result.put("method", "direct-view");
                        call.resolve(result);
                        return;
                    }
                } catch (Exception ignored) {
                    // Continue
                }
            }

            result.put("completed", false);
            call.resolve(result);
        };

        if (activity != null && !activity.isFinishing()) {
            activity.runOnUiThread(launchTask);
        } else {
            launchTask.run();
        }
    }

    @PluginMethod
    public void canLaunchApp(PluginCall call) {
        String target = call.getString("target", "").trim();
        JSObject result = new JSObject();
        if (target.isEmpty()) {
            result.put("value", false);
            call.resolve(result);
            return;
        }
        PackageManager pm = getContext().getPackageManager();
        Intent intent = buildUriOrIntentLaunch(pm, target);
        result.put("value", intent != null);
        call.resolve(result);
    }

    @PluginMethod
    public void saveShortcuts(PluginCall call) {
        String payload = call.getString("payload");
        if (payload == null) {
            call.reject("저장할 바로가기 데이터가 없어요.");
            return;
        }
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean saved = prefs.edit().putString(KEY_TABLET_SHORTCUTS_JSON, payload).commit();
        JSObject result = new JSObject();
        result.put("saved", saved);
        call.resolve(result);
    }

    @PluginMethod
    public void loadShortcuts(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String payload = prefs.getString(KEY_TABLET_SHORTCUTS_JSON, "");
        JSObject result = new JSObject();
        result.put("payload", payload != null ? payload : "");
        call.resolve(result);
    }

    @PluginMethod
    public void saveProgramLinkSnapshot(PluginCall call) {
        String identityPayload = call.getString("identityPayload");
        String registryPayload = call.getString("registryPayload");
        SharedPreferences prefs = getContext().getSharedPreferences(PROGRAM_LINK_PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();
        boolean hasChanges = false;
        if (identityPayload != null) {
            editor.putString(KEY_PROGRAM_LINK_IDENTITY_JSON, identityPayload);
            hasChanges = true;
        }
        if (registryPayload != null) {
            editor.putString(KEY_PROGRAM_LINK_REGISTRY_JSON, registryPayload);
            hasChanges = true;
        }
        boolean saved = !hasChanges || editor.commit();
        JSObject result = new JSObject();
        result.put("saved", saved);
        call.resolve(result);
    }

    @PluginMethod
    public void loadProgramLinkSnapshot(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PROGRAM_LINK_PREFS_NAME, Context.MODE_PRIVATE);
        String identityPayload = prefs.getString(KEY_PROGRAM_LINK_IDENTITY_JSON, "");
        String registryPayload = prefs.getString(KEY_PROGRAM_LINK_REGISTRY_JSON, "");
        JSObject result = new JSObject();
        result.put("identityPayload", identityPayload != null ? identityPayload : "");
        result.put("registryPayload", registryPayload != null ? registryPayload : "");
        call.resolve(result);
    }

    /**
     * Downloads a verified Android APK release via Android DownloadManager with explicit
     * `.apk` filename and `application/vnd.android.package-archive` MIME type so mobile browsers
     * cannot misname GitHub redirect responses as `.pem`, `.bin`, or `.zip`.
     */
    @PluginMethod
    public void downloadApkUpdate(PluginCall call) {
        String rawUrl = call.getString("url", "").trim();
        String rawFileName = call.getString("fileName", "").trim();

        if (rawUrl.isEmpty()) {
            call.reject("다운로드할 APK 주소가 비어 있어요.");
            return;
        }

        Uri uri;
        try {
            uri = Uri.parse(rawUrl);
        } catch (Exception e) {
            call.reject("유효한 APK 다운로드 주소가 아니에요.");
            return;
        }

        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
        String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
        boolean trustedHost =
            host.equals("github.com")
                || host.endsWith(".github.com")
                || host.equals("githubusercontent.com")
                || host.endsWith(".githubusercontent.com");
        if (!"https".equals(scheme) || !trustedHost) {
            call.reject("신뢰할 수 있는 GitHub APK 다운로드 주소가 아니에요.");
            return;
        }

        String safeFileName = rawFileName.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1f]", "_").trim();
        if (safeFileName.isEmpty()) {
            String lastSegment = uri.getLastPathSegment();
            safeFileName = lastSegment != null ? lastSegment.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1f]", "_").trim() : "";
        }
        if (!safeFileName.toLowerCase(Locale.ROOT).endsWith(".apk")) {
            call.reject("APK 파일(.apk)만 다운로드할 수 있어요.");
            return;
        }

        try {
            DownloadManager dm = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) {
                call.reject("Android DownloadManager를 사용할 수 없어요.");
                return;
            }
            DownloadManager.Request request = new DownloadManager.Request(uri);
            request.setTitle(safeFileName);
            request.setDescription("사이버토끼 OS 업데이트 APK 다운로드");
            request.setMimeType("application/vnd.android.package-archive");
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            try {
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeFileName);
            } catch (Exception storageEx) {
                // Fallback for Android 9 and below without WRITE_EXTERNAL_STORAGE
                request.setDestinationInExternalFilesDir(getContext(), Environment.DIRECTORY_DOWNLOADS, safeFileName);
            }

            final long downloadId = dm.enqueue(request);

            // Auto-launch Android package installer once the APK download completes
            final Context appContext = getContext().getApplicationContext();
            BroadcastReceiver receiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    long completedId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
                    if (completedId != downloadId) return;
                    try {
                        appContext.unregisterReceiver(this);
                    } catch (Exception ignored) {}
                    try {
                        Uri apkUri = dm.getUriForDownloadedFile(downloadId);
                        if (apkUri != null) {
                            Intent installIntent = new Intent(Intent.ACTION_VIEW);
                            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                            installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            appContext.startActivity(installIntent);
                        }
                    } catch (Exception ignored) {}
                }
            };
            IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                appContext.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED);
            } else {
                appContext.registerReceiver(receiver, filter);
            }

            JSObject result = new JSObject();
            result.put("started", true);
            result.put("downloadId", downloadId);
            result.put("fileName", safeFileName);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("APK 다운로드를 시작하지 못했어요: " + e.getMessage());
        }
    }
}
