package com.cyberrabbit.os;

import android.accounts.Account;
import android.accounts.AccountManager;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.GoogleAuthException;
import com.google.android.gms.auth.GoogleAuthUtil;
import com.google.android.gms.auth.UserRecoverableAuthException;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Native Android Google Sign-In & Drive access verification plugin.
 *
 * Uses official Android Jetpack Credential Manager (GetSignInWithGoogleOption)
 * for mobile-game-style native bottom-sheet account selection, followed by
 * Google Play Services Identity AuthorizationClient (with clean OAuth2 scopes,
 * Drive-only retry, and AccountManager + GoogleAuthUtil fallback) for Drive API
 * scope (drive.file) access. Never embeds Google login in a WebView,
 * automatically returns directly to MainActivity, and persists encrypted account
 * state with AndroidKeyStore (AES/GCM/NoPadding).
 */
@CapacitorPlugin(name = "GoogleAuth")
public class GoogleAuthPlugin extends Plugin {

    private static final String TAG = "GoogleAuthPlugin";
    private static final String PREFS_NAME = "cyberrabbit_google_auth_v1";
    private static final String KEY_ENCRYPTED_STATE = "encrypted_state";
    private static final String KEYSTORE_ALIAS = "cyberrabbit_google_auth_aes_key";
    private static final String KEYSTORE_PROVIDER = "AndroidKeyStore";
    private static final String AES_MODE = "AES/GCM/NoPadding";
    private static final String GOOGLE_ACCOUNT_TYPE = "com.google";

    private static final String SCOPE_OPENID = "openid";
    private static final String SCOPE_EMAIL_SHORT = "email";
    private static final String SCOPE_PROFILE_SHORT = "profile";
    private static final String SCOPE_DRIVE_FILE = "https://www.googleapis.com/auth/drive.file";
    private static final String SCOPE_EMAIL = "https://www.googleapis.com/auth/userinfo.email";
    private static final String SCOPE_PROFILE = "https://www.googleapis.com/auth/userinfo.profile";
    private static final String SCOPE_SUMMARY = "drive.file (앱 전용 백업 파일 접근)";

    private static final int SCOPE_MODE_OAUTH_STANDARD = 0;
    private static final int SCOPE_MODE_DRIVE_ONLY = 1;

    private static final String DRIVE_ABOUT_URL =
        "https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink),storageQuota(limit,usage)";
    private static final String DRIVE_FILES_CHECK_URL =
        "https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id)";
    private static final String USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";
    private static final String REVOKE_URL = "https://oauth2.googleapis.com/revoke";

    private static final long RETURN_WATCHDOG_DELAY_MS = 4000L;
    private static final long MIN_RESOLUTION_ELAPSED_MS = 250L;
    private static final long MIN_CREDENTIAL_USER_CANCEL_MS = 700L;
    private static final int STATUS_SIGN_IN_FAILED = 12500;
    private static final int STATUS_SIGN_IN_CANCELLED = 12501;

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final SecureRandom secureRandom = new SecureRandom();
    private final Object pendingLock = new Object();

    private ActivityResultLauncher<IntentSenderRequest> authLauncher;
    private ActivityResultLauncher<Intent> accountPickerLauncher;
    private ActivityResultLauncher<Intent> recoverableAuthLauncher;
    private PluginCall pendingAuthCall = null;
    private JSONObject pendingAccountHint = null;
    private String pendingAccountEmail = null;
    private CancellationSignal activeCancellationSignal = null;
    private long activeAuthAttemptId = 0L;
    private int activeScopeMode = SCOPE_MODE_OAUTH_STANDARD;
    private boolean driveAuthStarted = false;
    private boolean resolutionLaunched = false;
    private boolean googleAuthUtilAttempted = false;
    private boolean waitingForActivityResult = false;
    private long resolutionLaunchedAtMs = 0L;
    private long credentialManagerLaunchedAtMs = 0L;
    private String lastCredentialError = null;
    private String pendingFallbackEmail = null;
    private String pendingPriorErrorCode = null;
    private String pendingPriorErrorMessage = null;
    private boolean pendingRecoverableRetryAllowed = true;
    private Runnable resumeWatchdogRunnable = null;

    private static final long ACCESS_TOKEN_DEFAULT_TTL_MS = 55L * 60L * 1000L;

    private volatile String cachedAccessToken = null;
    private volatile long cachedTokenExpiresAtMs = 0L;

    @Override
    public void load() {
        super.load();
        if (getActivity() != null) {
            authLauncher = getActivity().registerForActivityResult(
                new ActivityResultContracts.StartIntentSenderForResult(),
                this::handleAuthResolutionResult
            );
            accountPickerLauncher = getActivity().registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                this::handleAccountPickerResult
            );
            recoverableAuthLauncher = getActivity().registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                this::handleRecoverableAuthResult
            );
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        synchronized (pendingLock) {
            if (
                pendingAuthCall != null
                    && waitingForActivityResult
                    && (System.currentTimeMillis() - resolutionLaunchedAtMs) >= MIN_RESOLUTION_ELAPSED_MS
            ) {
                cancelResumeWatchdogLocked();
                resumeWatchdogRunnable = () -> {
                    PluginCall stalledCall;
                    synchronized (pendingLock) {
                        if (!waitingForActivityResult || pendingAuthCall == null) {
                            return;
                        }
                        stalledCall = pendingAuthCall;
                        clearPendingStateLocked();
                    }
                    resolveReturnFailure(
                        stalledCall,
                        "Google 인증 화면에서 앱으로 정상 복귀하지 못했어요. 다시 로그인 버튼을 눌러 시도해 주세요."
                    );
                };
                mainHandler.postDelayed(resumeWatchdogRunnable, RETURN_WATCHDOG_DELAY_MS);
            }
        }
    }

    @Override
    protected void handleOnDestroy() {
        cachedAccessToken = null;
        synchronized (pendingLock) {
            clearPendingStateLocked();
        }
        ioExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    private void cancelResumeWatchdogLocked() {
        if (resumeWatchdogRunnable != null) {
            mainHandler.removeCallbacks(resumeWatchdogRunnable);
            resumeWatchdogRunnable = null;
        }
    }

    private void clearPendingStateLocked() {
        cancelResumeWatchdogLocked();
        if (activeCancellationSignal != null) {
            try {
                activeCancellationSignal.cancel();
            } catch (Exception ignored) {}
            activeCancellationSignal = null;
        }
        pendingAuthCall = null;
        pendingAccountHint = null;
        pendingAccountEmail = null;
        activeScopeMode = SCOPE_MODE_OAUTH_STANDARD;
        driveAuthStarted = false;
        resolutionLaunched = false;
        googleAuthUtilAttempted = false;
        waitingForActivityResult = false;
        resolutionLaunchedAtMs = 0L;
        credentialManagerLaunchedAtMs = 0L;
        lastCredentialError = null;
        pendingFallbackEmail = null;
        pendingPriorErrorCode = null;
        pendingPriorErrorMessage = null;
        pendingRecoverableRetryAllowed = true;
    }

    private void runOnMainThread(Runnable action) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            action.run();
        } else {
            mainHandler.post(action);
        }
    }

    private SharedPreferences getPrefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private String readConfiguredWebClientId() {
        Context ctx = getContext();
        if (ctx == null) return "";
        int resId = ctx.getResources().getIdentifier(
            "cyberrabbit_google_web_client_id",
            "string",
            ctx.getPackageName()
        );
        if (resId == 0) return "";
        String value = ctx.getString(resId);
        if (value == null) return "";
        value = value.trim().replaceAll("^['\"]+|['\"]+$", "").trim();
        if (
            value.isEmpty()
                || value.startsWith("MY_")
                || !value.toLowerCase(Locale.US).endsWith(".apps.googleusercontent.com")
        ) {
            return "";
        }
        return value;
    }

    private String generateNonce() {
        byte[] bytes = new byte[24];
        secureRandom.nextBytes(bytes);
        return Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }

    private SecretKey getOrCreateSecretKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER);
        keyStore.load(null);
        if (keyStore.containsAlias(KEYSTORE_ALIAS)) {
            KeyStore.Entry entry = keyStore.getEntry(KEYSTORE_ALIAS, null);
            if (entry instanceof KeyStore.SecretKeyEntry) {
                return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
            }
        }
        KeyGenerator keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER);
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
            KEYSTORE_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build();
        keyGenerator.init(spec);
        return keyGenerator.generateKey();
    }

    private void saveEncryptedState(JSONObject stateJson) {
        try {
            SecretKey secretKey = getOrCreateSecretKey();
            Cipher cipher = Cipher.getInstance(AES_MODE);
            cipher.init(Cipher.ENCRYPT_MODE, secretKey);
            byte[] iv = cipher.getIV();
            byte[] cipherText = cipher.doFinal(stateJson.toString().getBytes(StandardCharsets.UTF_8));
            ByteBuffer buffer = ByteBuffer.allocate(4 + iv.length + cipherText.length);
            buffer.putInt(iv.length);
            buffer.put(iv);
            buffer.put(cipherText);
            String encoded = Base64.encodeToString(buffer.array(), Base64.NO_WRAP);
            getPrefs().edit().putString(KEY_ENCRYPTED_STATE, encoded).apply();
        } catch (Exception ignored) {
            // Never fall back to unencrypted persistence
        }
    }

    private JSONObject readEncryptedState() {
        String encoded = getPrefs().getString(KEY_ENCRYPTED_STATE, null);
        if (encoded == null || encoded.isEmpty()) return null;
        try {
            byte[] combined = Base64.decode(encoded, Base64.DEFAULT);
            ByteBuffer buffer = ByteBuffer.wrap(combined);
            int ivLen = buffer.getInt();
            if (ivLen < 12 || ivLen > 16 || combined.length <= 4 + ivLen) {
                return null;
            }
            byte[] iv = new byte[ivLen];
            buffer.get(iv);
            byte[] cipherText = new byte[combined.length - 4 - ivLen];
            buffer.get(cipherText);

            SecretKey secretKey = getOrCreateSecretKey();
            Cipher cipher = Cipher.getInstance(AES_MODE);
            cipher.init(Cipher.DECRYPT_MODE, secretKey, new GCMParameterSpec(128, iv));
            byte[] plain = cipher.doFinal(cipherText);
            return new JSONObject(new String(plain, StandardCharsets.UTF_8));
        } catch (Exception e) {
            return null;
        }
    }

    private void clearEncryptedState() {
        getPrefs().edit().remove(KEY_ENCRYPTED_STATE).apply();
    }

    private String isoNow() {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date());
    }

    private List<Scope> requestedScopes() {
        return requestedScopesForMode(SCOPE_MODE_OAUTH_STANDARD);
    }

    private List<Scope> requestedScopesForMode(int scopeMode) {
        if (scopeMode == SCOPE_MODE_DRIVE_ONLY) {
            return Collections.singletonList(new Scope(SCOPE_DRIVE_FILE));
        }
        // Canonical OAuth 2.0 scope URIs for AuthorizationClient (avoid mixing "openid" or duplicate short aliases
        // that cause Play Services AuthorizationClient INTERNAL_ERROR (code 8) on some devices).
        return Arrays.asList(
            new Scope(SCOPE_DRIVE_FILE),
            new Scope(SCOPE_EMAIL),
            new Scope(SCOPE_PROFILE)
        );
    }

    private AuthorizationRequest buildAuthorizationRequest(String accountEmail) {
        return buildAuthorizationRequest(accountEmail, SCOPE_MODE_OAUTH_STANDARD);
    }

    private AuthorizationRequest buildAuthorizationRequest(String accountEmail, int scopeMode) {
        AuthorizationRequest.Builder builder = AuthorizationRequest.builder()
            .setRequestedScopes(requestedScopesForMode(scopeMode));
        if (accountEmail != null) {
            String trimmed = accountEmail.trim();
            if (!trimmed.isEmpty() && trimmed.contains("@")) {
                builder.setAccount(new Account(trimmed, GOOGLE_ACCOUNT_TYPE));
            }
        }
        return builder.build();
    }

    private String getAppSigningSha1Fingerprint() {
        Context ctx = getContext();
        if (ctx == null) return "";
        try {
            PackageManager pm = ctx.getPackageManager();
            String pkgName = ctx.getPackageName();
            Signature[] signatures = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageInfo pkgInfo = pm.getPackageInfo(pkgName, PackageManager.GET_SIGNING_CERTIFICATES);
                if (pkgInfo != null && pkgInfo.signingInfo != null) {
                    signatures = pkgInfo.signingInfo.hasMultipleSigners()
                        ? pkgInfo.signingInfo.getApkContentsSigners()
                        : pkgInfo.signingInfo.getSigningCertificateHistory();
                }
            } else {
                @SuppressWarnings("deprecation")
                PackageInfo pkgInfo = pm.getPackageInfo(pkgName, PackageManager.GET_SIGNATURES);
                if (pkgInfo != null) {
                    @SuppressWarnings("deprecation")
                    Signature[] legacy = pkgInfo.signatures;
                    signatures = legacy;
                }
            }
            if (signatures == null || signatures.length == 0 || signatures[0] == null) {
                return "";
            }
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] digest = md.digest(signatures[0].toByteArray());
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < digest.length; i++) {
                if (i > 0) sb.append(':');
                sb.append(String.format(Locale.US, "%02X", digest[i] & 0xFF));
            }
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private String buildSetupGuideHint(String rawCode, String rawMsg) {
        Context ctx = getContext();
        String pkgName = ctx != null ? ctx.getPackageName() : "com.cyberrabbit.os";
        String sha1 = getAppSigningSha1Fingerprint();
        String webClientId = readConfiguredWebClientId();

        StringBuilder sb = new StringBuilder();
        sb.append("Google Cloud Console > API 및 서비스 > 사용자 인증 정보에서 Android OAuth 2.0 클라이언트 ID 설정을 확인해 주세요.\n");
        sb.append("• 패키지 이름: ").append(pkgName);
        if (!sha1.isEmpty()) {
            sb.append("\n• 앱 서명 SHA-1: ").append(sha1);
        }
        if (!webClientId.isEmpty()) {
            sb.append("\n• Web Client ID: ").append(webClientId);
        }
        sb.append("\n• OAuth 동의 화면이 '테스트' 상태라면 테스트 사용자에 로그인 계정을 추가하고, Google Drive API가 활성화되어 있는지 확인해 주세요.");
        if (rawCode != null && !rawCode.isEmpty()) {
            sb.append("\n• 상세 오류: ").append(rawCode);
            if (rawMsg != null && !rawMsg.isEmpty()) {
                sb.append(" (").append(rawMsg).append(")");
            }
        }
        return sb.toString();
    }

    private void attachDiagnostics(JSObject snap, String rawCode, String rawMsg, boolean includeSetupGuide) {
        if (snap == null) return;
        if (rawCode != null && !rawCode.isEmpty()) {
            snap.put("rawErrorCode", rawCode);
        }
        if (rawMsg != null && !rawMsg.isEmpty()) {
            snap.put("rawErrorMessage", rawMsg);
        }
        Context ctx = getContext();
        String pkgName = ctx != null ? ctx.getPackageName() : "com.cyberrabbit.os";
        String sha1 = getAppSigningSha1Fingerprint();
        String webClientId = readConfiguredWebClientId();

        JSObject diag = new JSObject();
        diag.put("packageName", pkgName);
        if (!sha1.isEmpty()) diag.put("signingSha1", sha1);
        if (!webClientId.isEmpty()) diag.put("webClientId", webClientId);
        if (rawCode != null && !rawCode.isEmpty()) diag.put("rawErrorCode", rawCode);
        if (rawMsg != null && !rawMsg.isEmpty()) diag.put("rawErrorMessage", rawMsg);
        snap.put("diagnosticInfo", diag);

        if (includeSetupGuide) {
            snap.put("setupGuideHint", buildSetupGuideHint(rawCode, rawMsg));
        }
    }

    private boolean isPlayServicesAvailable() {
        if (getContext() == null) return false;
        int status = GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(getContext());
        return status == ConnectionResult.SUCCESS;
    }

    private JSObject buildSnapshot(
        boolean ok,
        boolean canceled,
        boolean returnFailed,
        String errorCode,
        String status,
        JSONObject accountJson,
        JSONObject driveAccessJson,
        String lastError,
        boolean needsReauth
    ) {
        JSObject out = new JSObject();
        out.put("ok", ok);
        if (canceled) out.put("canceled", true);
        if (returnFailed) out.put("returnFailed", true);
        if (errorCode != null && !errorCode.isEmpty()) out.put("errorCode", errorCode);
        out.put("platform", "android-native");
        out.put("clientConfigured", true);
        out.put("status", status);
        out.put("needsReauth", needsReauth);
        if (lastError != null && !lastError.isEmpty()) {
            out.put("lastError", lastError);
        } else {
            out.put("lastError", JSONObject.NULL);
        }

        if (accountJson != null && accountJson.has("email")) {
            JSObject acc = new JSObject();
            acc.put("email", accountJson.optString("email", ""));
            acc.put("displayName", accountJson.optString("displayName", "Google 사용자"));
            String photo = accountJson.optString("photoUrl", "");
            if (!photo.isEmpty()) acc.put("photoUrl", photo);
            out.put("account", acc);
        } else {
            out.put("account", JSONObject.NULL);
        }

        if (driveAccessJson != null) {
            JSObject drv = new JSObject();
            drv.put("verified", driveAccessJson.optBoolean("verified", false));
            if (driveAccessJson.has("verifiedAt")) drv.put("verifiedAt", driveAccessJson.optString("verifiedAt"));
            if (driveAccessJson.has("driveUserEmail")) drv.put("driveUserEmail", driveAccessJson.optString("driveUserEmail"));
            if (driveAccessJson.has("driveDisplayName")) drv.put("driveDisplayName", driveAccessJson.optString("driveDisplayName"));
            if (driveAccessJson.has("storageLimitBytes")) drv.put("storageLimitBytes", driveAccessJson.optLong("storageLimitBytes"));
            if (driveAccessJson.has("storageUsageBytes")) drv.put("storageUsageBytes", driveAccessJson.optLong("storageUsageBytes"));
            drv.put("scopeSummary", driveAccessJson.optString("scopeSummary", SCOPE_SUMMARY));
            if (driveAccessJson.has("error")) drv.put("error", driveAccessJson.optString("error"));
            out.put("driveAccess", drv);
        } else {
            out.put("driveAccess", JSONObject.NULL);
        }

        if ("connected".equals(status) && !needsReauth) {
            String token = cachedAccessToken;
            long expiresAt = cachedTokenExpiresAtMs;
            if (token != null && !token.isEmpty() && expiresAt > System.currentTimeMillis() + 60_000L) {
                JSObject vaultToken = new JSObject();
                vaultToken.put("accessToken", token);
                vaultToken.put("expiresAt", expiresAt);
                out.put("vaultToken", vaultToken);
            }
        }

        return out;
    }

    private void resolveOnMain(PluginCall call, JSObject payload) {
        if (call == null) return;
        mainHandler.post(() -> call.resolve(payload));
    }

    private void resolveCanceled(PluginCall call, String message) {
        resolveCanceled(call, message, "CANCELED", message != null ? message : "Google 로그인이 취소되었어요.");
    }

    private void resolveCanceled(PluginCall call, String message, String rawErrorCode, String rawErrorMessage) {
        String safeCode = rawErrorCode != null && !rawErrorCode.isEmpty() ? rawErrorCode : "CANCELED";
        String safeMsg = rawErrorMessage != null && !rawErrorMessage.isEmpty()
            ? rawErrorMessage
            : (message != null ? message : "Google 로그인이 취소되었어요.");
        Log.e(
            TAG,
            "Google sign-in canceled | errorCode=" + safeCode + " | errorMessage=" + safeMsg
        );
        JSONObject prev = readEncryptedState();
        JSONObject prevAccount = prev != null ? prev.optJSONObject("account") : null;
        JSONObject prevDrive = prev != null ? prev.optJSONObject("driveAccess") : null;
        String prevStatus = prevAccount != null ? "reauth-required" : "disconnected";
        JSObject payload = buildSnapshot(
            false,
            true,
            false,
            "CANCELED",
            prevStatus,
            prevAccount,
            prevDrive,
            message != null ? message : "Google 로그인이 취소되었어요.",
            prevAccount != null
        );
        payload.put("rawErrorCode", safeCode);
        payload.put("rawErrorMessage", safeMsg);
        resolveOnMain(call, payload);
    }

    private void resolveReturnFailure(PluginCall call, String message) {
        JSONObject prev = readEncryptedState();
        JSONObject prevAccount = prev != null ? prev.optJSONObject("account") : null;
        JSONObject prevDrive = prev != null ? prev.optJSONObject("driveAccess") : null;
        String prevStatus = prevAccount != null ? "reauth-required" : "error";
        resolveOnMain(
            call,
            buildSnapshot(
                false,
                false,
                true,
                "APP_RETURN_FAILED",
                prevStatus,
                prevAccount,
                prevDrive,
                message,
                prevAccount != null
            )
        );
    }

    private boolean isErrorKeywordPresent(String rawMsg) {
        if (rawMsg == null || rawMsg.trim().isEmpty()) return false;
        String lower = rawMsg.toLowerCase(Locale.US);
        return lower.contains("reauth")
            || lower.contains("blocked")
            || lower.contains("28444")
            || lower.contains("developer")
            || lower.contains("failed")
            || lower.contains("error")
            || lower.contains("network")
            || lower.contains("internal")
            || lower.contains("invalid")
            || lower.contains("cannot find")
            || lower.contains("no credential")
            || lower.contains("timeout")
            || lower.contains("token");
    }

    private boolean isExplicitUserCredentialCancellation(GetCredentialException e) {
        if (!(e instanceof GetCredentialCancellationException)) {
            return false;
        }
        String rawMsg = e.getMessage();
        if (rawMsg == null || rawMsg.trim().isEmpty()) {
            return true;
        }
        if (isErrorKeywordPresent(rawMsg)) {
            return false;
        }
        String lower = rawMsg.toLowerCase(Locale.US);
        return lower.contains("cancelled by the user")
            || lower.contains("canceled by the user")
            || lower.contains("user cancelled")
            || lower.contains("user canceled")
            || lower.contains("cancelled the selector")
            || lower.contains("canceled the selector");
    }

    private boolean isApiExceptionUserCanceled(ApiException ex) {
        int code = ex.getStatusCode();
        if (code != CommonStatusCodes.CANCELED && code != STATUS_SIGN_IN_CANCELLED) {
            return false;
        }
        String statusMsg = ex.getStatusMessage();
        return !isErrorKeywordPresent(statusMsg);
    }

    private String mapApiExceptionCode(ApiException ex) {
        int code = ex.getStatusCode();
        if (code == CommonStatusCodes.CANCELED || code == STATUS_SIGN_IN_CANCELLED) {
            return isApiExceptionUserCanceled(ex) ? "CANCELED" : "AUTH_FAILED";
        }
        if (code == CommonStatusCodes.DEVELOPER_ERROR || code == STATUS_SIGN_IN_FAILED) {
            return "DEVELOPER_ERROR";
        }
        if (code == CommonStatusCodes.NETWORK_ERROR) return "NETWORK_ERROR";
        if (code == CommonStatusCodes.SIGN_IN_REQUIRED || code == CommonStatusCodes.RESOLUTION_REQUIRED) {
            return "TOKEN_EXPIRED";
        }
        return "AUTH_FAILED";
    }

    private String mapApiExceptionMessage(ApiException ex) {
        int code = ex.getStatusCode();
        if ((code == CommonStatusCodes.CANCELED || code == STATUS_SIGN_IN_CANCELLED) && isApiExceptionUserCanceled(ex)) {
            return "Google 로그인이 취소되었어요.";
        }
        if (code == CommonStatusCodes.DEVELOPER_ERROR || code == STATUS_SIGN_IN_FAILED) {
            return "Google Cloud Console에 Android 패키지(com.cyberrabbit.os), 앱 서명 인증서 SHA-1, OAuth 테스트 사용자 설정이 일치하는지 확인해 주세요. (코드 " + code + ")";
        }
        if (code == CommonStatusCodes.NETWORK_ERROR) {
            return "네트워크 연결 오류로 Google 인증을 완료하지 못했어요.";
        }
        if (code == CommonStatusCodes.INVALID_ACCOUNT) {
            return "선택한 Google 계정을 기기에서 확인할 수 없어요. 기기의 Google 계정 동기화 상태를 확인한 뒤 다시 시도해 주세요.";
        }
        if (code == CommonStatusCodes.INTERNAL_ERROR) {
            return "Google Play 서비스 내부 오류로 인증을 완료하지 못했어요. Android 앱 서명 SHA-1·패키지(com.cyberrabbit.os) 등록 및 테스트 사용자 설정을 확인해 주세요. (코드 8)";
        }
        if (code == CommonStatusCodes.SIGN_IN_REQUIRED || code == CommonStatusCodes.RESOLUTION_REQUIRED) {
            return "Google 계정 인증이 만료되었거나 권한 재확인이 필요해요.";
        }
        return "Google 인증 중 오류가 발생했어요. (코드 " + code + ")";
    }

    private HttpResult httpGetJson(String endpointUrl, String accessToken) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(endpointUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(12000);
            conn.setRequestProperty("Authorization", "Bearer " + accessToken);
            conn.setRequestProperty("Accept", "application/json");
            int status = conn.getResponseCode();
            InputStream stream = status >= 200 && status < 400 ? conn.getInputStream() : conn.getErrorStream();
            StringBuilder sb = new StringBuilder();
            if (stream != null) {
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        sb.append(line);
                    }
                }
            }
            JSONObject json = null;
            try {
                if (sb.length() > 0) json = new JSONObject(sb.toString());
            } catch (Exception ignored) {}
            return new HttpResult(status, json, sb.toString());
        } catch (Exception e) {
            return new HttpResult(0, null, e.getMessage());
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static final class HttpResult {
        final int status;
        final JSONObject json;
        final String raw;

        HttpResult(int status, JSONObject json, String raw) {
            this.status = status;
            this.json = json;
            this.raw = raw;
        }
    }

    private String parseDriveHttpError(HttpResult res) {
        if (res.status == 0) {
            return "네트워크 오류로 Google Drive API를 확인하지 못했어요: " + (res.raw != null ? res.raw : "");
        }
        if (res.status == 401) {
            return "Google 인증 토큰이 만료되었거나 취소되었어요. 다시 연결해 주세요.";
        }
        String reason = "";
        String msg = "";
        if (res.json != null) {
            JSONObject err = res.json.optJSONObject("error");
            if (err != null) {
                msg = err.optString("message", "");
                JSONArray errs = err.optJSONArray("errors");
                if (errs != null && errs.length() > 0) {
                    reason = errs.optJSONObject(0) != null ? errs.optJSONObject(0).optString("reason", "") : "";
                }
            }
        }
        if (res.status == 403 && (reason.contains("accessNotConfigured") || msg.contains("has not been used"))) {
            return "Google Cloud Console에서 Google Drive API가 활성화되어 있지 않아요.";
        }
        if (res.status == 403) {
            return "Google Drive 접근 권한(drive.file)이 부여되지 않았어요. 다시 로그인해 권한을 허용해 주세요.";
        }
        return !msg.isEmpty() ? msg : "Google Drive API 확인 오류 (HTTP " + res.status + ")";
    }

    private void verifyAndCompleteWithToken(PluginCall call, String accessToken, JSONObject accountHint) {
        verifyAndCompleteWithToken(call, accessToken, accountHint, false);
    }

    private void verifyAndCompleteWithToken(
        PluginCall call,
        String accessToken,
        JSONObject accountHint,
        boolean forceFreshTtl
    ) {
        cachedAccessToken = accessToken;
        if (forceFreshTtl || cachedTokenExpiresAtMs <= System.currentTimeMillis() + 60_000L) {
            cachedTokenExpiresAtMs = System.currentTimeMillis() + ACCESS_TOKEN_DEFAULT_TTL_MS;
        }
        ioExecutor.execute(() -> {
            try {
                HttpResult aboutRes = httpGetJson(DRIVE_ABOUT_URL, accessToken);
                if (aboutRes.status < 200 || aboutRes.status >= 300 || aboutRes.json == null) {
                    boolean tokenExpired = aboutRes.status == 401 || aboutRes.status == 403;
                    if (aboutRes.status == 401) {
                        cachedAccessToken = null;
                        cachedTokenExpiresAtMs = 0L;
                        Context ctx = getContext();
                        if (ctx != null) {
                            try {
                                GoogleAuthUtil.clearToken(ctx, accessToken);
                            } catch (Exception ignored) {}
                        }
                    }
                    String msg = parseDriveHttpError(aboutRes);
                    String errCode = aboutRes.status == 0 ? "NETWORK_ERROR" : (tokenExpired ? "TOKEN_EXPIRED" : "AUTH_FAILED");
                    JSONObject prev = readEncryptedState();
                    JSONObject prevAccount = accountHint != null
                        ? accountHint
                        : (prev != null ? prev.optJSONObject("account") : null);
                    JSONObject driveErr = new JSONObject();
                    driveErr.put("verified", false);
                    driveErr.put("scopeSummary", SCOPE_SUMMARY);
                    driveErr.put("error", msg);
                    resolveOnMain(
                        call,
                        buildSnapshot(
                            false,
                            false,
                            false,
                            errCode,
                            tokenExpired && prevAccount != null ? "reauth-required" : "error",
                            prevAccount,
                            driveErr,
                            msg,
                            tokenExpired
                        )
                    );
                    return;
                }

                HttpResult filesRes = httpGetJson(DRIVE_FILES_CHECK_URL, accessToken);
                if (filesRes.status < 200 || filesRes.status >= 300) {
                    boolean tokenExpired = filesRes.status == 401 || filesRes.status == 403;
                    String msg = parseDriveHttpError(filesRes);
                    String errCode = filesRes.status == 0 ? "NETWORK_ERROR" : (tokenExpired ? "TOKEN_EXPIRED" : "AUTH_FAILED");
                    JSONObject prev = readEncryptedState();
                    JSONObject prevAccount = accountHint != null
                        ? accountHint
                        : (prev != null ? prev.optJSONObject("account") : null);
                    JSONObject driveErr = new JSONObject();
                    driveErr.put("verified", false);
                    driveErr.put("scopeSummary", SCOPE_SUMMARY);
                    driveErr.put("error", msg);
                    resolveOnMain(
                        call,
                        buildSnapshot(
                            false,
                            false,
                            false,
                            errCode,
                            tokenExpired && prevAccount != null ? "reauth-required" : "error",
                            prevAccount,
                            driveErr,
                            msg,
                            tokenExpired
                        )
                    );
                    return;
                }

                HttpResult userInfoRes = httpGetJson(USERINFO_URL, accessToken);
                JSONObject userInfo = userInfoRes.status >= 200 && userInfoRes.status < 300 ? userInfoRes.json : null;
                JSONObject driveUser = aboutRes.json.optJSONObject("user");
                JSONObject quota = aboutRes.json.optJSONObject("storageQuota");

                String email = "";
                if (userInfo != null) email = userInfo.optString("email", "");
                if (email.isEmpty() && driveUser != null) email = driveUser.optString("emailAddress", "");
                if (email.isEmpty() && accountHint != null) email = accountHint.optString("email", "");

                String displayName = "";
                if (userInfo != null) displayName = userInfo.optString("name", "");
                if (displayName.isEmpty() && driveUser != null) displayName = driveUser.optString("displayName", "");
                if (displayName.isEmpty() && accountHint != null) displayName = accountHint.optString("displayName", "");
                if (displayName.isEmpty()) displayName = email.contains("@") ? email.split("@")[0] : "Google 사용자";

                String photoUrl = "";
                if (userInfo != null) photoUrl = userInfo.optString("picture", "");
                if (photoUrl.isEmpty() && driveUser != null) photoUrl = driveUser.optString("photoLink", "");
                if (photoUrl.isEmpty() && accountHint != null) photoUrl = accountHint.optString("photoUrl", "");

                JSONObject accountJson = new JSONObject();
                accountJson.put("email", email);
                accountJson.put("displayName", displayName);
                if (!photoUrl.isEmpty()) accountJson.put("photoUrl", photoUrl);

                JSONObject driveJson = new JSONObject();
                driveJson.put("verified", true);
                driveJson.put("verifiedAt", isoNow());
                if (driveUser != null) {
                    if (driveUser.has("emailAddress")) driveJson.put("driveUserEmail", driveUser.optString("emailAddress"));
                    if (driveUser.has("displayName")) driveJson.put("driveDisplayName", driveUser.optString("displayName"));
                }
                if (quota != null) {
                    long limit = quota.optLong("limit", -1);
                    long usage = quota.optLong("usage", -1);
                    if (limit > 0) driveJson.put("storageLimitBytes", limit);
                    if (usage >= 0) driveJson.put("storageUsageBytes", usage);
                }
                driveJson.put("scopeSummary", SCOPE_SUMMARY);

                JSONObject persisted = new JSONObject();
                persisted.put("connected", true);
                persisted.put("account", accountJson);
                persisted.put("driveAccess", driveJson);
                saveEncryptedState(persisted);

                resolveOnMain(
                    call,
                    buildSnapshot(true, false, false, null, "connected", accountJson, driveJson, null, false)
                );
            } catch (Exception e) {
                resolveOnMain(
                    call,
                    buildSnapshot(
                        false,
                        false,
                        false,
                        "AUTH_FAILED",
                        "error",
                        null,
                        null,
                        e.getMessage() != null ? e.getMessage() : "Google 계정 정보를 확인하지 못했어요.",
                        false
                    )
                );
            }
        });
    }

    private void retryDriveAuthorizationWithoutAccount(PluginCall call, JSONObject accountHint) {
        retryDriveAuthorizationWithMode(call, accountHint, activeScopeMode);
    }

    private void retryDriveAuthorizationWithMode(PluginCall call, JSONObject accountHint, int nextScopeMode) {
        long retryAttemptId;
        synchronized (pendingLock) {
            if (pendingAuthCall != null && pendingAuthCall != call) {
                return;
            }
            activeAuthAttemptId++;
            retryAttemptId = activeAuthAttemptId;
            pendingAuthCall = call;
            pendingAccountHint = accountHint;
            pendingAccountEmail = null;
            activeScopeMode = nextScopeMode;
            driveAuthStarted = false;
            resolutionLaunched = false;
            waitingForActivityResult = false;
            resolutionLaunchedAtMs = 0L;
        }
        launchDriveAuthorizationStep(call, retryAttemptId, null, accountHint, false, nextScopeMode);
    }

    private boolean isFallbackEligibleStatusCode(int statusCode) {
        return statusCode == CommonStatusCodes.INTERNAL_ERROR
            || statusCode == CommonStatusCodes.DEVELOPER_ERROR
            || statusCode == STATUS_SIGN_IN_FAILED
            || statusCode == CommonStatusCodes.SIGN_IN_REQUIRED;
    }

    private void handleAccountPickerResult(ActivityResult result) {
        PluginCall call;
        long attemptId;
        JSONObject accountHint;
        String priorCode;
        String priorMsg;
        synchronized (pendingLock) {
            call = pendingAuthCall;
            attemptId = activeAuthAttemptId;
            accountHint = pendingAccountHint;
            priorCode = pendingPriorErrorCode;
            priorMsg = pendingPriorErrorMessage;
            waitingForActivityResult = false;
            cancelResumeWatchdogLocked();
        }
        if (call == null) return;

        Intent data = result.getData();
        if (result.getResultCode() == Activity.RESULT_OK && data != null) {
            String pickedEmail = data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME);
            if (pickedEmail != null && !pickedEmail.trim().isEmpty()) {
                String cleanEmail = pickedEmail.trim();
                JSONObject mergedHint = accountHint != null ? accountHint : new JSONObject();
                try {
                    if (!mergedHint.has("email") || mergedHint.optString("email", "").isEmpty()) {
                        mergedHint.put("email", cleanEmail);
                    }
                } catch (Exception ignored) {}
                synchronized (pendingLock) {
                    if (pendingAuthCall != call || activeAuthAttemptId != attemptId) return;
                    pendingAccountHint = mergedHint;
                    pendingFallbackEmail = cleanEmail;
                    pendingRecoverableRetryAllowed = true;
                }
                fetchTokenViaGoogleAuthUtil(call, attemptId, cleanEmail, mergedHint, priorCode, priorMsg);
                return;
            }
        }

        synchronized (pendingLock) {
            if (pendingAuthCall == call && activeAuthAttemptId == attemptId) {
                clearPendingStateLocked();
            }
        }
        resolveCanceled(
            call,
            "Google 로그인이 취소되었어요.",
            "ACCOUNT_PICKER_CANCELED",
            "User canceled Google account selection."
        );
    }

    private void handleRecoverableAuthResult(ActivityResult result) {
        PluginCall call;
        long attemptId;
        String email;
        JSONObject accountHint;
        String priorCode;
        String priorMsg;
        synchronized (pendingLock) {
            call = pendingAuthCall;
            attemptId = activeAuthAttemptId;
            email = pendingFallbackEmail;
            accountHint = pendingAccountHint;
            priorCode = pendingPriorErrorCode;
            priorMsg = pendingPriorErrorMessage;
            waitingForActivityResult = false;
            cancelResumeWatchdogLocked();
        }
        if (call == null) return;

        if (result.getResultCode() == Activity.RESULT_OK && email != null && !email.isEmpty()) {
            synchronized (pendingLock) {
                if (pendingAuthCall != call || activeAuthAttemptId != attemptId) return;
                pendingRecoverableRetryAllowed = false;
            }
            fetchTokenViaGoogleAuthUtil(call, attemptId, email, accountHint, priorCode, priorMsg);
            return;
        }

        synchronized (pendingLock) {
            if (pendingAuthCall == call && activeAuthAttemptId == attemptId) {
                clearPendingStateLocked();
            }
        }
        resolveCanceled(
            call,
            "Google 권한 승인이 취소되었어요.",
            "RECOVERABLE_AUTH_CANCELED",
            "User canceled GoogleAuthUtil consent screen."
        );
    }

    private void launchGoogleAuthUtilFallback(
        PluginCall call,
        long attemptId,
        JSONObject accountHint,
        String priorCode,
        String priorMsg
    ) {
        Activity activity = getActivity();
        String hintEmail = accountHint != null ? accountHint.optString("email", "").trim() : "";

        synchronized (pendingLock) {
            if (pendingAuthCall != call || activeAuthAttemptId != attemptId || googleAuthUtilAttempted) {
                return;
            }
            googleAuthUtilAttempted = true;
            pendingAccountHint = accountHint;
            pendingPriorErrorCode = priorCode;
            pendingPriorErrorMessage = priorMsg;
            pendingRecoverableRetryAllowed = true;
        }

        if (activity == null || accountPickerLauncher == null || recoverableAuthLauncher == null) {
            finishWithDiagnosticFailure(call, attemptId, accountHint, priorCode, priorMsg);
            return;
        }

        if (!hintEmail.isEmpty() && hintEmail.contains("@")) {
            synchronized (pendingLock) {
                if (pendingAuthCall != call || activeAuthAttemptId != attemptId) return;
                pendingFallbackEmail = hintEmail;
            }
            fetchTokenViaGoogleAuthUtil(call, attemptId, hintEmail, accountHint, priorCode, priorMsg);
            return;
        }

        runOnMainThread(() -> {
            synchronized (pendingLock) {
                if (pendingAuthCall != call || activeAuthAttemptId != attemptId) return;
                waitingForActivityResult = true;
                resolutionLaunchedAtMs = System.currentTimeMillis();
            }
            try {
                Intent pickerIntent;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    pickerIntent = AccountManager.newChooseAccountIntent(
                        null,
                        null,
                        new String[] { GOOGLE_ACCOUNT_TYPE },
                        null,
                        null,
                        null,
                        null
                    );
                } else {
                    @SuppressWarnings("deprecation")
                    Intent legacyPicker = AccountManager.newChooseAccountIntent(
                        null,
                        null,
                        new String[] { GOOGLE_ACCOUNT_TYPE },
                        false,
                        null,
                        null,
                        null,
                        null
                    );
                    pickerIntent = legacyPicker;
                }
                accountPickerLauncher.launch(pickerIntent);
            } catch (Exception ex) {
                finishWithDiagnosticFailure(
                    call,
                    attemptId,
                    accountHint,
                    priorCode != null ? priorCode : ex.getClass().getSimpleName(),
                    priorMsg != null ? priorMsg : ex.getMessage()
                );
            }
        });
    }

    private void fetchTokenViaGoogleAuthUtil(
        PluginCall call,
        long attemptId,
        String email,
        JSONObject accountHint,
        String priorCode,
        String priorMsg
    ) {
        Context ctx = getContext();
        Activity activity = getActivity();
        if (ctx == null || activity == null) {
            finishWithDiagnosticFailure(call, attemptId, accountHint, priorCode, priorMsg);
            return;
        }
        ioExecutor.execute(() -> {
            Account account = new Account(email, GOOGLE_ACCOUNT_TYPE);
            String fullOAuthScope = "oauth2:" + SCOPE_DRIVE_FILE + " " + SCOPE_EMAIL + " " + SCOPE_PROFILE;
            String driveOnlyScope = "oauth2:" + SCOPE_DRIVE_FILE;
            try {
                String token;
                try {
                    token = GoogleAuthUtil.getToken(ctx, account, fullOAuthScope);
                } catch (UserRecoverableAuthException userEx) {
                    throw userEx;
                } catch (GoogleAuthException scopeEx) {
                    Log.w(TAG, "GoogleAuthUtil full scope failed, retrying drive.file only: " + scopeEx.getMessage());
                    token = GoogleAuthUtil.getToken(ctx, account, driveOnlyScope);
                }

                if (token != null && !token.trim().isEmpty()) {
                    synchronized (pendingLock) {
                        if (pendingAuthCall != call || activeAuthAttemptId != attemptId) return;
                        clearPendingStateLocked();
                    }
                    verifyAndCompleteWithToken(call, token.trim(), accountHint, true);
                    return;
                }
                finishWithDiagnosticFailure(call, attemptId, accountHint, priorCode, priorMsg);
            } catch (UserRecoverableAuthException userEx) {
                Intent recoveryIntent = userEx.getIntent();
                boolean canRecover;
                synchronized (pendingLock) {
                    canRecover = pendingAuthCall == call
                        && activeAuthAttemptId == attemptId
                        && pendingRecoverableRetryAllowed
                        && recoveryIntent != null;
                    if (canRecover) {
                        pendingRecoverableRetryAllowed = false;
                        waitingForActivityResult = true;
                        resolutionLaunchedAtMs = System.currentTimeMillis();
                    }
                }
                if (!canRecover) {
                    finishWithDiagnosticFailure(call, attemptId, accountHint, priorCode, priorMsg);
                    return;
                }
                runOnMainThread(() -> {
                    try {
                        recoverableAuthLauncher.launch(recoveryIntent);
                    } catch (Exception launchEx) {
                        finishWithDiagnosticFailure(
                            call,
                            attemptId,
                            accountHint,
                            priorCode != null ? priorCode : launchEx.getClass().getSimpleName(),
                            launchEx.getMessage()
                        );
                    }
                });
            } catch (Exception ex) {
                Log.e(TAG, "GoogleAuthUtil fallback failed | error=" + ex.getClass().getSimpleName() + " | msg=" + ex.getMessage());
                String combinedMsg = priorMsg != null && !priorMsg.isEmpty()
                    ? priorMsg + " | fallback: " + ex.getMessage()
                    : ex.getMessage();
                finishWithDiagnosticFailure(
                    call,
                    attemptId,
                    accountHint,
                    priorCode != null && !priorCode.isEmpty() ? priorCode : ex.getClass().getSimpleName(),
                    combinedMsg
                );
            }
        });
    }

    private void finishWithDiagnosticFailure(
        PluginCall call,
        long attemptId,
        JSONObject accountHint,
        String rawCode,
        String rawMsg
    ) {
        String credErr;
        synchronized (pendingLock) {
            if (pendingAuthCall != call || activeAuthAttemptId != attemptId) return;
            credErr = lastCredentialError;
            clearPendingStateLocked();
        }
        String effectiveCode = rawCode != null && !rawCode.isEmpty() ? rawCode : "GMS_API_8";
        String effectiveMsg = rawMsg != null ? rawMsg : "Google Play Services internal error";
        if (credErr != null && !credErr.isEmpty()) {
            effectiveMsg = effectiveMsg + " | CredentialManager: " + credErr;
        }
        String mappedCode = "GMS_API_10".equals(effectiveCode) || "GMS_API_12500".equals(effectiveCode)
            ? "DEVELOPER_ERROR"
            : ("GMS_API_7".equals(effectiveCode) ? "NETWORK_ERROR" : "AUTH_FAILED");
        String userMsg;
        if ("GMS_API_10".equals(effectiveCode) || "GMS_API_12500".equals(effectiveCode)) {
            userMsg = "Google Cloud Console에 Android 패키지(com.cyberrabbit.os), 앱 서명 인증서 SHA-1, OAuth 테스트 사용자 설정이 일치하는지 확인해 주세요. (" + effectiveCode + ")";
        } else if ("GMS_API_7".equals(effectiveCode)) {
            userMsg = "네트워크 연결 오류로 Google 인증을 완료하지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.";
        } else if ("GMS_API_8".equals(effectiveCode)) {
            userMsg = "Google Play 서비스 내부 오류(코드 8)로 인증을 완료하지 못했어요. 아래 패키지명과 앱 서명 SHA-1이 Google Cloud Console Android OAuth 클라이언트에 등록되어 있는지 확인해 주세요.";
        } else {
            userMsg = "Google 인증을 완료하지 못했어요 (" + effectiveCode + "). 아래 패키지명과 앱 서명 SHA-1 설정을 확인한 뒤 다시 시도해 주세요.";
        }
        JSObject errSnap = buildSnapshot(false, false, false, mappedCode, "error", accountHint, null, userMsg, false);
        attachDiagnostics(errSnap, effectiveCode, effectiveMsg, true);
        resolveOnMain(call, errSnap);
    }

    private void handleAuthResolutionResult(ActivityResult result) {
        PluginCall call;
        long attemptId;
        JSONObject accountHint;
        String usedAccountEmail;
        int usedScopeMode;
        boolean utilAttempted;
        String credErr;
        synchronized (pendingLock) {
            call = pendingAuthCall;
            attemptId = activeAuthAttemptId;
            accountHint = pendingAccountHint;
            usedAccountEmail = pendingAccountEmail;
            usedScopeMode = activeScopeMode;
            utilAttempted = googleAuthUtilAttempted;
            credErr = lastCredentialError;
            waitingForActivityResult = false;
            cancelResumeWatchdogLocked();
        }
        if (call == null) return;

        Intent data = result.getData();
        Activity activity = getActivity();

        // Always inspect the resolution Intent first via AuthorizationClient even when
        // resultCode == RESULT_CANCELED, because Play Services frequently packs ApiException
        // errors (e.g. DEVELOPER_ERROR 10, SIGN_IN_FAILED 12500, INTERNAL_ERROR 8) in data.
        if (data != null && activity != null) {
            try {
                AuthorizationResult authResult = Identity.getAuthorizationClient(activity)
                    .getAuthorizationResultFromIntent(data);
                String accessToken = authResult.getAccessToken();
                if (accessToken != null && !accessToken.isEmpty()) {
                    synchronized (pendingLock) {
                        if (pendingAuthCall == call && activeAuthAttemptId == attemptId) {
                            clearPendingStateLocked();
                        }
                    }
                    verifyAndCompleteWithToken(call, accessToken, accountHint, true);
                    return;
                }
                if (result.getResultCode() == Activity.RESULT_CANCELED) {
                    synchronized (pendingLock) {
                        if (pendingAuthCall == call && activeAuthAttemptId == attemptId) {
                            clearPendingStateLocked();
                        }
                    }
                    resolveCanceled(
                        call,
                        "Google 로그인이 취소되었어요.",
                        "ACTIVITY_RESULT_CANCELED_NO_TOKEN",
                        "Resolution Activity returned RESULT_CANCELED without an access token."
                    );
                    return;
                }
                synchronized (pendingLock) {
                    if (pendingAuthCall == call && activeAuthAttemptId == attemptId) {
                        clearPendingStateLocked();
                    }
                }
                resolveOnMain(
                    call,
                    buildSnapshot(
                        false,
                        false,
                        false,
                        "AUTH_FAILED",
                        "error",
                        accountHint,
                        null,
                        "Google 액세스 토큰을 발급받지 못했어요.",
                        false
                    )
                );
                return;
            } catch (ApiException ex) {
                int statusCode = ex.getStatusCode();
                Log.w(
                    TAG,
                    "Authorization resolution ApiException | errorCode=" + statusCode
                        + " | errorMessage=" + ex.getMessage()
                );
                if (
                    usedAccountEmail != null
                        && !usedAccountEmail.isEmpty()
                        && (statusCode == CommonStatusCodes.INVALID_ACCOUNT
                            || statusCode == CommonStatusCodes.INTERNAL_ERROR)
                ) {
                    retryDriveAuthorizationWithoutAccount(call, accountHint);
                    return;
                }
                if (
                    usedScopeMode == SCOPE_MODE_OAUTH_STANDARD
                        && isFallbackEligibleStatusCode(statusCode)
                ) {
                    retryDriveAuthorizationWithMode(call, accountHint, SCOPE_MODE_DRIVE_ONLY);
                    return;
                }
                String rawCode = "GMS_API_" + statusCode;
                String rawMsg = ex.getStatusMessage() != null ? ex.getStatusMessage() : ex.getMessage();
                if (!utilAttempted && isFallbackEligibleStatusCode(statusCode)) {
                    launchGoogleAuthUtilFallback(call, attemptId, accountHint, rawCode, rawMsg);
                    return;
                }

                synchronized (pendingLock) {
                    if (pendingAuthCall == call && activeAuthAttemptId == attemptId) {
                        clearPendingStateLocked();
                    }
                }
                String errCode = mapApiExceptionCode(ex);
                String msg = mapApiExceptionMessage(ex);
                if ("CANCELED".equals(errCode)) {
                    resolveCanceled(call, msg, rawCode, rawMsg);
                    return;
                }
                String combinedRaw = rawMsg != null ? rawMsg : msg;
                if (credErr != null && !credErr.isEmpty()) {
                    combinedRaw = combinedRaw + " | CredentialManager: " + credErr;
                }
                JSObject errSnap = buildSnapshot(false, false, false, errCode, "error", accountHint, null, msg, false);
                attachDiagnostics(
                    errSnap,
                    rawCode,
                    combinedRaw,
                    statusCode == CommonStatusCodes.INTERNAL_ERROR
                        || statusCode == CommonStatusCodes.DEVELOPER_ERROR
                        || statusCode == STATUS_SIGN_IN_FAILED
                );
                resolveOnMain(call, errSnap);
                return;
            } catch (Exception ex) {
                Log.e(
                    TAG,
                    "Authorization resolution Exception | errorCode=" + ex.getClass().getSimpleName()
                        + " | errorMessage=" + ex.getMessage()
                );
                synchronized (pendingLock) {
                    if (pendingAuthCall == call && activeAuthAttemptId == attemptId) {
                        clearPendingStateLocked();
                    }
                }
                if (result.getResultCode() == Activity.RESULT_CANCELED) {
                    resolveCanceled(
                        call,
                        "Google 로그인이 취소되었어요.",
                        ex.getClass().getSimpleName(),
                        ex.getMessage()
                    );
                    return;
                }
                JSObject errSnap = buildSnapshot(
                    false,
                    false,
                    false,
                    "AUTH_FAILED",
                    "error",
                    accountHint,
                    null,
                    ex.getMessage() != null ? ex.getMessage() : "Google 인증 결과를 처리하지 못했어요.",
                    false
                );
                attachDiagnostics(
                    errSnap,
                    ex.getClass().getSimpleName(),
                    ex.getMessage() != null ? ex.getMessage() : "Authorization resolution failed",
                    true
                );
                resolveOnMain(call, errSnap);
                return;
            }
        }

        synchronized (pendingLock) {
            if (pendingAuthCall == call && activeAuthAttemptId == attemptId) {
                clearPendingStateLocked();
            }
        }
        if (result.getResultCode() == Activity.RESULT_CANCELED) {
            resolveCanceled(
                call,
                "Google 로그인이 취소되었어요.",
                "ACTIVITY_RESULT_CANCELED_NULL_DATA",
                "Resolution Activity returned RESULT_CANCELED with null intent data."
            );
            return;
        }

        resolveReturnFailure(
            call,
            "Google 인증 완료 후 앱으로 응답 데이터가 전달되지 않았어요. 다시 시도해 주세요."
        );
    }

    private void launchDriveAuthorizationStep(
        PluginCall call,
        long attemptId,
        String accountEmail,
        JSONObject accountHint,
        boolean allowAccountlessRetry
    ) {
        launchDriveAuthorizationStep(
            call,
            attemptId,
            accountEmail,
            accountHint,
            allowAccountlessRetry,
            SCOPE_MODE_OAUTH_STANDARD
        );
    }

    private void launchDriveAuthorizationStep(
        PluginCall call,
        long attemptId,
        String accountEmail,
        JSONObject accountHint,
        boolean allowAccountlessRetry,
        int scopeMode
    ) {
        Activity activity = getActivity();
        if (activity == null || authLauncher == null) {
            synchronized (pendingLock) {
                if (pendingAuthCall == call && activeAuthAttemptId == attemptId) {
                    clearPendingStateLocked();
                }
            }
            resolveOnMain(
                call,
                buildSnapshot(
                    false,
                    false,
                    false,
                    "AUTH_FAILED",
                    "error",
                    accountHint,
                    null,
                    "Android 인증 런처를 초기화하지 못했어요.",
                    false
                )
            );
            return;
        }

        final String normalizedEmail = accountEmail != null ? accountEmail.trim() : "";

        synchronized (pendingLock) {
            if (pendingAuthCall != call || activeAuthAttemptId != attemptId || driveAuthStarted) {
                // Canceled, stale attempt, or Drive authorization already launched for this call
                return;
            }
            driveAuthStarted = true;
            activeScopeMode = scopeMode;
            pendingAccountHint = accountHint;
            pendingAccountEmail = normalizedEmail.contains("@") ? normalizedEmail : null;
        }

        Identity.getAuthorizationClient(activity)
            .authorize(buildAuthorizationRequest(normalizedEmail, scopeMode))
            .addOnSuccessListener(authResult -> {
                if (authResult.hasResolution()) {
                    PendingIntent pendingIntent = authResult.getPendingIntent();
                    if (pendingIntent == null) {
                        synchronized (pendingLock) {
                            if (pendingAuthCall != call || activeAuthAttemptId != attemptId) return;
                            clearPendingStateLocked();
                        }
                        resolveOnMain(
                            call,
                            buildSnapshot(
                                false,
                                false,
                                false,
                                "AUTH_FAILED",
                                "error",
                                accountHint,
                                null,
                                "Google 권한 승인 화면을 열지 못했어요.",
                                false
                            )
                        );
                        return;
                    }
                    synchronized (pendingLock) {
                        if (pendingAuthCall != call || activeAuthAttemptId != attemptId || resolutionLaunched) {
                            return;
                        }
                        resolutionLaunched = true;
                        waitingForActivityResult = true;
                        resolutionLaunchedAtMs = System.currentTimeMillis();
                    }
                    runOnMainThread(() -> {
                        try {
                            IntentSenderRequest req = new IntentSenderRequest.Builder(
                                pendingIntent.getIntentSender()
                            ).build();
                            authLauncher.launch(req);
                        } catch (Exception e) {
                            synchronized (pendingLock) {
                                if (pendingAuthCall == call && activeAuthAttemptId == attemptId) {
                                    clearPendingStateLocked();
                                }
                            }
                            resolveOnMain(
                                call,
                                buildSnapshot(
                                    false,
                                    false,
                                    false,
                                    "AUTH_FAILED",
                                    "error",
                                    accountHint,
                                    null,
                                    "Google 인증 화면을 시작하지 못했어요: " + e.getMessage(),
                                    false
                                )
                            );
                        }
                    });
                    return;
                }

                synchronized (pendingLock) {
                    if (pendingAuthCall != call || activeAuthAttemptId != attemptId) return;
                    clearPendingStateLocked();
                }
                String accessToken = authResult.getAccessToken();
                if (accessToken == null || accessToken.isEmpty()) {
                    resolveOnMain(
                        call,
                        buildSnapshot(
                            false,
                            false,
                            false,
                            "AUTH_FAILED",
                            "error",
                            accountHint,
                            null,
                            "Google 액세스 토큰을 받지 못했어요.",
                            false
                        )
                    );
                    return;
                }
                verifyAndCompleteWithToken(call, accessToken, accountHint, true);
            })
            .addOnFailureListener(err -> {
                if (err instanceof ApiException) {
                    int code = ((ApiException) err).getStatusCode();
                    if (
                        allowAccountlessRetry
                            && !normalizedEmail.isEmpty()
                            && (code == CommonStatusCodes.INVALID_ACCOUNT
                                || code == CommonStatusCodes.INTERNAL_ERROR
                                || code == CommonStatusCodes.SIGN_IN_REQUIRED
                                || code == CommonStatusCodes.CANCELED)
                    ) {
                        boolean shouldRetry = false;
                        synchronized (pendingLock) {
                            if (pendingAuthCall == call && activeAuthAttemptId == attemptId && !resolutionLaunched) {
                                driveAuthStarted = false;
                                pendingAccountEmail = null;
                                shouldRetry = true;
                            }
                        }
                        if (shouldRetry) {
                            launchDriveAuthorizationStep(call, attemptId, null, accountHint, false, scopeMode);
                            return;
                        }
                    }

                    if (
                        scopeMode == SCOPE_MODE_OAUTH_STANDARD
                            && isFallbackEligibleStatusCode(code)
                    ) {
                        boolean shouldRetryDriveOnly = false;
                        synchronized (pendingLock) {
                            if (pendingAuthCall == call && activeAuthAttemptId == attemptId && !resolutionLaunched) {
                                driveAuthStarted = false;
                                pendingAccountEmail = null;
                                shouldRetryDriveOnly = true;
                            }
                        }
                        if (shouldRetryDriveOnly) {
                            launchDriveAuthorizationStep(call, attemptId, null, accountHint, false, SCOPE_MODE_DRIVE_ONLY);
                            return;
                        }
                    }

                    String rawCode = "GMS_API_" + code;
                    String rawMsg = ((ApiException) err).getStatusMessage() != null
                        ? ((ApiException) err).getStatusMessage()
                        : err.getMessage();
                    boolean shouldLaunchUtilFallback = false;
                    synchronized (pendingLock) {
                        if (
                            pendingAuthCall == call
                                && activeAuthAttemptId == attemptId
                                && !resolutionLaunched
                                && !googleAuthUtilAttempted
                                && isFallbackEligibleStatusCode(code)
                        ) {
                            shouldLaunchUtilFallback = true;
                        }
                    }
                    if (shouldLaunchUtilFallback) {
                        Log.w(TAG, "AuthorizationClient failed (" + rawCode + "), launching GoogleAuthUtil fallback");
                        launchGoogleAuthUtilFallback(call, attemptId, accountHint, rawCode, rawMsg);
                        return;
                    }
                }

                String credErr;
                synchronized (pendingLock) {
                    if (pendingAuthCall != call || activeAuthAttemptId != attemptId) return;
                    credErr = lastCredentialError;
                    clearPendingStateLocked();
                }
                if (err instanceof ApiException) {
                    ApiException apiEx = (ApiException) err;
                    int statusCode = apiEx.getStatusCode();
                    String errCode = mapApiExceptionCode(apiEx);
                    String msg = mapApiExceptionMessage(apiEx);
                    String rawCode = "GMS_API_" + statusCode;
                    String rawMsg = apiEx.getStatusMessage() != null ? apiEx.getStatusMessage() : apiEx.getMessage();
                    Log.e(
                        TAG,
                        "AuthorizationClient.authorize ApiException | errorCode=" + rawCode
                            + " | errorMessage=" + rawMsg
                    );
                    if ("CANCELED".equals(errCode)) {
                        resolveCanceled(call, msg, rawCode, rawMsg);
                        return;
                    }
                    String combinedRaw = rawMsg != null ? rawMsg : msg;
                    if (credErr != null && !credErr.isEmpty()) {
                        combinedRaw = combinedRaw + " | CredentialManager: " + credErr;
                    }
                    JSObject errSnap = buildSnapshot(false, false, false, errCode, "error", accountHint, null, msg, false);
                    attachDiagnostics(
                        errSnap,
                        rawCode,
                        combinedRaw,
                        statusCode == CommonStatusCodes.INTERNAL_ERROR
                            || statusCode == CommonStatusCodes.DEVELOPER_ERROR
                            || statusCode == STATUS_SIGN_IN_FAILED
                    );
                    resolveOnMain(call, errSnap);
                    return;
                }
                Log.e(
                    TAG,
                    "AuthorizationClient.authorize failure | errorCode=" + err.getClass().getSimpleName()
                        + " | errorMessage=" + err.getMessage()
                );
                JSObject errSnap = buildSnapshot(
                    false,
                    false,
                    false,
                    "AUTH_FAILED",
                    "error",
                    accountHint,
                    null,
                    err.getMessage() != null ? err.getMessage() : "Google 로그인에 실패했어요.",
                    false
                );
                attachDiagnostics(
                    errSnap,
                    err.getClass().getSimpleName(),
                    err.getMessage() != null ? err.getMessage() : "Google authorization failed",
                    true
                );
                resolveOnMain(call, errSnap);
            });
    }

    private void startInteractiveSignIn(PluginCall call, boolean preferCredentialManager, String preferredEmail) {
        if (!isPlayServicesAvailable()) {
            resolveOnMain(
                call,
                buildSnapshot(
                    false,
                    false,
                    false,
                    "PLAY_SERVICES_UNAVAILABLE",
                    "error",
                    null,
                    null,
                    "이 기기에서 Google Play 서비스를 사용할 수 없거나 최신 버전으로 업데이트가 필요해요.",
                    false
                )
            );
            return;
        }
        Activity activity = getActivity();
        if (activity == null || authLauncher == null) {
            resolveOnMain(
                call,
                buildSnapshot(
                    false,
                    false,
                    false,
                    "AUTH_FAILED",
                    "error",
                    null,
                    null,
                    "Android 인증 런처를 초기화하지 못했어요.",
                    false
                )
            );
            return;
        }

        final long attemptId;
        synchronized (pendingLock) {
            if (pendingAuthCall != null) {
                resolveOnMain(
                    call,
                    buildSnapshot(
                        false,
                        true,
                        false,
                        "CANCELED",
                        "connecting",
                        null,
                        null,
                        "이미 Google 로그인을 진행 중이에요.",
                        false
                    )
                );
                return;
            }
            activeAuthAttemptId++;
            attemptId = activeAuthAttemptId;
            pendingAuthCall = call;
            pendingAccountHint = null;
            pendingAccountEmail = null;
            activeScopeMode = SCOPE_MODE_OAUTH_STANDARD;
            driveAuthStarted = false;
            resolutionLaunched = false;
            googleAuthUtilAttempted = false;
            waitingForActivityResult = false;
            resolutionLaunchedAtMs = 0L;
            lastCredentialError = null;
            pendingFallbackEmail = null;
            pendingPriorErrorCode = null;
            pendingPriorErrorMessage = null;
            pendingRecoverableRetryAllowed = true;
        }

        String webClientId = readConfiguredWebClientId();
        if (!preferCredentialManager || webClientId.isEmpty()) {
            launchDriveAuthorizationStep(call, attemptId, preferredEmail, null, true);
            return;
        }

        runOnMainThread(() -> {
            synchronized (pendingLock) {
                if (pendingAuthCall != call || activeAuthAttemptId != attemptId) return;
            }
            try {
                GetSignInWithGoogleOption signInOption = new GetSignInWithGoogleOption.Builder(webClientId)
                    .setNonce(generateNonce())
                    .build();

                GetCredentialRequest credentialRequest = new GetCredentialRequest.Builder()
                    .addCredentialOption(signInOption)
                    .build();

                CancellationSignal signal = new CancellationSignal();
                synchronized (pendingLock) {
                    if (pendingAuthCall != call || activeAuthAttemptId != attemptId) return;
                    activeCancellationSignal = signal;
                    credentialManagerLaunchedAtMs = System.currentTimeMillis();
                }

                CredentialManager credentialManager = CredentialManager.create(activity);
                credentialManager.getCredentialAsync(
                    activity,
                    credentialRequest,
                    signal,
                    ContextCompat.getMainExecutor(activity),
                    new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                        @Override
                        public void onResult(@NonNull GetCredentialResponse response) {
                            synchronized (pendingLock) {
                                if (pendingAuthCall != call || activeAuthAttemptId != attemptId) return;
                                activeCancellationSignal = null;
                            }
                            Credential credential = response.getCredential();
                            if (
                                credential instanceof CustomCredential
                                    && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())
                            ) {
                                try {
                                    GoogleIdTokenCredential idCred = GoogleIdTokenCredential.createFrom(credential.getData());
                                    String email = idCred.getId() != null ? idCred.getId().trim() : "";
                                    String displayName = idCred.getDisplayName() != null ? idCred.getDisplayName().trim() : "";
                                    Uri picUri = idCred.getProfilePictureUri();
                                    String photoUrl = picUri != null ? picUri.toString() : "";

                                    JSONObject hint = new JSONObject();
                                    if (!email.isEmpty()) hint.put("email", email);
                                    if (!displayName.isEmpty()) hint.put("displayName", displayName);
                                    if (!photoUrl.isEmpty()) hint.put("photoUrl", photoUrl);

                                    launchDriveAuthorizationStep(call, attemptId, email, hint, true);
                                    return;
                                } catch (Exception parseErr) {
                                    launchDriveAuthorizationStep(call, attemptId, preferredEmail, null, true);
                                    return;
                                }
                            }
                            launchDriveAuthorizationStep(call, attemptId, preferredEmail, null, true);
                        }

                        @Override
                        public void onError(@NonNull GetCredentialException e) {
                            long elapsedMs;
                            String rawCredCode = e.getType() != null && !e.getType().isEmpty()
                                ? e.getType()
                                : e.getClass().getSimpleName();
                            String rawCredMsg = e.getMessage() != null ? e.getMessage() : e.toString();
                            synchronized (pendingLock) {
                                if (pendingAuthCall != call || activeAuthAttemptId != attemptId) return;
                                activeCancellationSignal = null;
                                lastCredentialError = rawCredCode + " (" + rawCredMsg + ")";
                                elapsedMs = credentialManagerLaunchedAtMs > 0L
                                    ? System.currentTimeMillis() - credentialManagerLaunchedAtMs
                                    : MIN_CREDENTIAL_USER_CANCEL_MS;
                            }
                            Log.w(
                                TAG,
                                "CredentialManager onError | elapsedMs=" + elapsedMs
                                    + " | errorCode=" + rawCredCode
                                    + " | errorMessage=" + rawCredMsg
                            );
                            // Only treat as user cancellation when Credential Manager explicitly reports
                            // user dismissal after the sheet actually had time to appear (never when Play
                            // Services immediately aborts due to serverClientId/SHA-1 mismatch, [16] Account
                            // reauth failed, or cooldown blocks).
                            if (elapsedMs >= MIN_CREDENTIAL_USER_CANCEL_MS && isExplicitUserCredentialCancellation(e)) {
                                synchronized (pendingLock) {
                                    if (pendingAuthCall == call && activeAuthAttemptId == attemptId) {
                                        clearPendingStateLocked();
                                    }
                                }
                                resolveCanceled(call, "Google 로그인이 취소되었어요.", rawCredCode, rawCredMsg);
                                return;
                            }
                            // Seamlessly fall back to Play Services AuthorizationClient (100% native,
                            // binds directly to the Android OAuth client without depending on webClientId).
                            launchDriveAuthorizationStep(call, attemptId, preferredEmail, null, true);
                        }
                    }
                );
            } catch (Throwable t) {
                launchDriveAuthorizationStep(call, attemptId, preferredEmail, null, true);
            }
        });
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSONObject stored = readEncryptedState();
        if (stored == null || !stored.optBoolean("connected", false)) {
            resolveOnMain(call, buildSnapshot(true, false, false, null, "disconnected", null, null, null, false));
            return;
        }

        JSONObject storedAccount = stored.optJSONObject("account");
        JSONObject storedDrive = stored.optJSONObject("driveAccess");
        String storedEmail = storedAccount != null ? storedAccount.optString("email", "") : "";
        boolean verifyDrive = call.getData() != null && call.getData().optBoolean("verifyDrive", false);

        if (!isPlayServicesAvailable() || getActivity() == null) {
            resolveOnMain(
                call,
                buildSnapshot(
                    true,
                    false,
                    false,
                    "PLAY_SERVICES_UNAVAILABLE",
                    "reauth-required",
                    storedAccount,
                    storedDrive,
                    "Google Play 서비스를 확인할 수 없어 재인증이 필요해요.",
                    true
                )
            );
            return;
        }

        checkStatusWithAuthorizationClient(call, storedAccount, storedDrive, storedEmail, verifyDrive, SCOPE_MODE_OAUTH_STANDARD);
    }

    private void checkStatusWithAuthorizationClient(
        PluginCall call,
        JSONObject storedAccount,
        JSONObject storedDrive,
        String storedEmail,
        boolean verifyDrive,
        int scopeMode
    ) {
        Activity activity = getActivity();
        if (activity == null) {
            resolveOnMain(
                call,
                buildSnapshot(
                    true,
                    false,
                    false,
                    "AUTH_FAILED",
                    "reauth-required",
                    storedAccount,
                    storedDrive,
                    "Google 연결 상태를 확인하지 못했어요.",
                    true
                )
            );
            return;
        }
        Identity.getAuthorizationClient(activity)
            .authorize(buildAuthorizationRequest(storedEmail, scopeMode))
            .addOnSuccessListener(authResult -> {
                if (authResult.hasResolution()) {
                    cachedAccessToken = null;
                    cachedTokenExpiresAtMs = 0L;
                    JSONObject driveNeedReauth = new JSONObject();
                    try {
                        driveNeedReauth.put("verified", false);
                        driveNeedReauth.put("scopeSummary", SCOPE_SUMMARY);
                        driveNeedReauth.put("error", "Google 권한 토큰이 만료되었거나 재확인이 필요해요.");
                    } catch (Exception ignored) {}
                    resolveOnMain(
                        call,
                        buildSnapshot(
                            true,
                            false,
                            false,
                            "TOKEN_EXPIRED",
                            "reauth-required",
                            storedAccount,
                            driveNeedReauth,
                            "Google 권한 재확인이 필요해요.",
                            true
                        )
                    );
                    return;
                }

                String token = authResult.getAccessToken();
                if (token != null && !token.isEmpty()) {
                    cachedAccessToken = token;
                    cachedTokenExpiresAtMs = System.currentTimeMillis() + ACCESS_TOKEN_DEFAULT_TTL_MS;
                    if (verifyDrive) {
                        verifyAndCompleteWithToken(call, token, storedAccount);
                        return;
                    }
                    resolveOnMain(
                        call,
                        buildSnapshot(true, false, false, null, "connected", storedAccount, storedDrive, null, false)
                    );
                } else {
                    resolveOnMain(
                        call,
                        buildSnapshot(
                            true,
                            false,
                            false,
                            "TOKEN_EXPIRED",
                            "reauth-required",
                            storedAccount,
                            storedDrive,
                            "액세스 토큰을 가져오지 못해 다시 연결이 필요해요.",
                            true
                        )
                    );
                }
            })
            .addOnFailureListener(err -> {
                if (err instanceof ApiException && scopeMode == SCOPE_MODE_OAUTH_STANDARD) {
                    int code = ((ApiException) err).getStatusCode();
                    if (isFallbackEligibleStatusCode(code)) {
                        checkStatusWithAuthorizationClient(
                            call,
                            storedAccount,
                            storedDrive,
                            storedEmail,
                            verifyDrive,
                            SCOPE_MODE_DRIVE_ONLY
                        );
                        return;
                    }
                }
                String errCode = err instanceof ApiException ? mapApiExceptionCode((ApiException) err) : "AUTH_FAILED";
                String msg = err instanceof ApiException
                    ? mapApiExceptionMessage((ApiException) err)
                    : (err.getMessage() != null ? err.getMessage() : "Google 연결 상태를 확인하지 못했어요.");
                JSObject snap = buildSnapshot(true, false, false, errCode, "reauth-required", storedAccount, storedDrive, msg, true);
                if (err instanceof ApiException) {
                    int code = ((ApiException) err).getStatusCode();
                    attachDiagnostics(
                        snap,
                        "GMS_API_" + code,
                        ((ApiException) err).getStatusMessage() != null ? ((ApiException) err).getStatusMessage() : err.getMessage(),
                        code == CommonStatusCodes.INTERNAL_ERROR || code == CommonStatusCodes.DEVELOPER_ERROR
                    );
                }
                resolveOnMain(call, snap);
            });
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        startInteractiveSignIn(call, true, null);
    }

    @PluginMethod
    public void verifyDriveAccess(PluginCall call) {
        String token = cachedAccessToken;
        JSONObject stored = readEncryptedState();
        JSONObject storedAccount = stored != null ? stored.optJSONObject("account") : null;
        String storedEmail = storedAccount != null ? storedAccount.optString("email", "") : "";

        if (token != null && !token.isEmpty()) {
            verifyAndCompleteWithToken(call, token, storedAccount);
            return;
        }
        startInteractiveSignIn(call, storedEmail.isEmpty(), storedEmail);
    }

    @PluginMethod
    public void hydrateToken(PluginCall call) {
        String accessToken = call.getString("accessToken", "");
        Long expiresAt = call.getLong("expiresAt", 0L);
        long exp = expiresAt != null ? expiresAt : 0L;
        boolean hydrated = false;
        if (accessToken != null && !accessToken.trim().isEmpty() && exp > System.currentTimeMillis() + 60_000L) {
            cachedAccessToken = accessToken.trim();
            cachedTokenExpiresAtMs = exp;
            hydrated = true;
        }
        JSObject out = new JSObject();
        out.put("hydrated", hydrated);
        resolveOnMain(call, out);
    }

    @PluginMethod
    public void cancelSignIn(PluginCall call) {
        PluginCall activeCall;
        synchronized (pendingLock) {
            activeCall = pendingAuthCall;
            clearPendingStateLocked();
        }
        if (activeCall != null) {
            resolveCanceled(activeCall, "Google 로그인이 취소되었어요.");
        }
        JSObject out = new JSObject();
        out.put("canceled", true);
        resolveOnMain(call, out);
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        PluginCall activeCall;
        synchronized (pendingLock) {
            activeCall = pendingAuthCall;
            clearPendingStateLocked();
        }
        if (activeCall != null) {
            resolveCanceled(activeCall, "연결 해제로 로그인 요청이 취소되었어요.");
        }

        String token = cachedAccessToken;
        cachedAccessToken = null;
        cachedTokenExpiresAtMs = 0L;
        clearEncryptedState();

        Context ctx = getContext();
        if (ctx != null) {
            try {
                CredentialManager.create(ctx).clearCredentialStateAsync(
                    new ClearCredentialStateRequest(),
                    null,
                    ContextCompat.getMainExecutor(ctx),
                    new CredentialManagerCallback<Void, ClearCredentialException>() {
                        @Override
                        public void onResult(Void result) {}

                        @Override
                        public void onError(@NonNull ClearCredentialException e) {}
                    }
                );
            } catch (Throwable ignored) {}
        }

        ioExecutor.execute(() -> {
            if (token != null && !token.isEmpty()) {
                HttpURLConnection conn = null;
                try {
                    URL url = new URL(REVOKE_URL + "?token=" + URLEncoder.encode(token, "UTF-8"));
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("POST");
                    conn.setConnectTimeout(6000);
                    conn.setReadTimeout(6000);
                    conn.setDoOutput(true);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(new byte[0]);
                    }
                    conn.getResponseCode();
                } catch (Exception ignored) {
                    // Best-effort remote revoke; local encrypted session is already cleared
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }
            resolveOnMain(call, buildSnapshot(true, false, false, null, "disconnected", null, null, null, false));
        });
    }
}
