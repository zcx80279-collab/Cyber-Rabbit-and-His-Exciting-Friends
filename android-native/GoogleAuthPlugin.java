package com.cyberrabbit.os;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.IntentSender;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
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
import java.text.SimpleDateFormat;
import java.util.Arrays;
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
 * Native Android Google OAuth & Drive access verification plugin using
 * Google Play Services Identity AuthorizationClient + AndroidKeyStore encryption.
 */
@CapacitorPlugin(name = "GoogleAuth")
public class GoogleAuthPlugin extends Plugin {

    private static final String PREFS_NAME = "cyberrabbit_google_auth_v1";
    private static final String KEY_ENCRYPTED_STATE = "encrypted_state";
    private static final String KEYSTORE_ALIAS = "cyberrabbit_google_auth_aes_key";
    private static final String KEYSTORE_PROVIDER = "AndroidKeyStore";
    private static final String AES_MODE = "AES/GCM/NoPadding";
    private static final String SCOPE_DRIVE_FILE = "https://www.googleapis.com/auth/drive.file";
    private static final String SCOPE_EMAIL = "https://www.googleapis.com/auth/userinfo.email";
    private static final String SCOPE_PROFILE = "https://www.googleapis.com/auth/userinfo.profile";
    private static final String SCOPE_SUMMARY = "drive.file (앱 전용 백업 파일 접근)";

    private static final String DRIVE_ABOUT_URL =
        "https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink),storageQuota(limit,usage)";
    private static final String DRIVE_FILES_CHECK_URL =
        "https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id)";
    private static final String USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";
    private static final String REVOKE_URL = "https://oauth2.googleapis.com/revoke";

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private final Object pendingLock = new Object();

    private ActivityResultLauncher<IntentSenderRequest> authLauncher;
    private PluginCall pendingAuthCall = null;
    private volatile String cachedAccessToken = null;

    @Override
    public void load() {
        super.load();
        if (getActivity() != null) {
            authLauncher = getActivity().registerForActivityResult(
                new ActivityResultContracts.StartIntentSenderForResult(),
                this::handleAuthResolutionResult
            );
        }
    }

    @Override
    protected void handleOnDestroy() {
        cachedAccessToken = null;
        synchronized (pendingLock) {
            pendingAuthCall = null;
        }
        ioExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    private SharedPreferences getPrefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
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
        return Arrays.asList(
            new Scope(SCOPE_DRIVE_FILE),
            new Scope(SCOPE_EMAIL),
            new Scope(SCOPE_PROFILE)
        );
    }

    private AuthorizationRequest buildAuthorizationRequest() {
        return AuthorizationRequest.builder()
            .setRequestedScopes(requestedScopes())
            .build();
    }

    private boolean isPlayServicesAvailable() {
        if (getContext() == null) return false;
        int status = GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(getContext());
        return status == ConnectionResult.SUCCESS;
    }

    private JSObject buildSnapshot(
        boolean ok,
        boolean canceled,
        String status,
        JSONObject accountJson,
        JSONObject driveAccessJson,
        String lastError,
        boolean needsReauth
    ) {
        JSObject out = new JSObject();
        out.put("ok", ok);
        if (canceled) out.put("canceled", true);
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

        return out;
    }

    private String mapApiExceptionMessage(ApiException ex) {
        int code = ex.getStatusCode();
        if (code == CommonStatusCodes.CANCELED || code == 12501) {
            return "Google 로그인이 취소되었어요.";
        }
        if (code == CommonStatusCodes.DEVELOPER_ERROR) {
            return "Google Cloud Console에 Android 패키지(com.cyberrabbit.os)와 앱 서명 인증서 SHA-1이 등록되지 않았어요. (DEVELOPER_ERROR 10)";
        }
        if (code == CommonStatusCodes.NETWORK_ERROR) {
            return "네트워크 연결 오류로 Google 인증을 완료하지 못했어요.";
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

    private void verifyAndCompleteWithToken(PluginCall call, String accessToken) {
        cachedAccessToken = accessToken;
        ioExecutor.execute(() -> {
            try {
                HttpResult aboutRes = httpGetJson(DRIVE_ABOUT_URL, accessToken);
                if (aboutRes.status < 200 || aboutRes.status >= 300 || aboutRes.json == null) {
                    boolean tokenExpired = aboutRes.status == 401 || aboutRes.status == 403;
                    if (aboutRes.status == 401) cachedAccessToken = null;
                    String msg = parseDriveHttpError(aboutRes);
                    JSONObject prev = readEncryptedState();
                    JSONObject prevAccount = prev != null ? prev.optJSONObject("account") : null;
                    JSONObject driveErr = new JSONObject();
                    driveErr.put("verified", false);
                    driveErr.put("scopeSummary", SCOPE_SUMMARY);
                    driveErr.put("error", msg);
                    call.resolve(
                        buildSnapshot(
                            false,
                            false,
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
                    JSONObject prev = readEncryptedState();
                    JSONObject prevAccount = prev != null ? prev.optJSONObject("account") : null;
                    JSONObject driveErr = new JSONObject();
                    driveErr.put("verified", false);
                    driveErr.put("scopeSummary", SCOPE_SUMMARY);
                    driveErr.put("error", msg);
                    call.resolve(
                        buildSnapshot(
                            false,
                            false,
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

                String displayName = "";
                if (userInfo != null) displayName = userInfo.optString("name", "");
                if (displayName.isEmpty() && driveUser != null) displayName = driveUser.optString("displayName", "");
                if (displayName.isEmpty()) displayName = email.contains("@") ? email.split("@")[0] : "Google 사용자";

                String photoUrl = "";
                if (userInfo != null) photoUrl = userInfo.optString("picture", "");
                if (photoUrl.isEmpty() && driveUser != null) photoUrl = driveUser.optString("photoLink", "");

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

                call.resolve(
                    buildSnapshot(true, false, "connected", accountJson, driveJson, null, false)
                );
            } catch (Exception e) {
                call.resolve(
                    buildSnapshot(
                        false,
                        false,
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

    private void handleAuthResolutionResult(ActivityResult result) {
        PluginCall call;
        synchronized (pendingLock) {
            call = pendingAuthCall;
            pendingAuthCall = null;
        }
        if (call == null) return;

        if (result.getResultCode() == Activity.RESULT_CANCELED) {
            JSONObject prev = readEncryptedState();
            JSONObject prevAccount = prev != null ? prev.optJSONObject("account") : null;
            JSONObject prevDrive = prev != null ? prev.optJSONObject("driveAccess") : null;
            String prevStatus = prevAccount != null ? "reauth-required" : "disconnected";
            call.resolve(
                buildSnapshot(
                    false,
                    true,
                    prevStatus,
                    prevAccount,
                    prevDrive,
                    "Google 로그인이 취소되었어요.",
                    prevAccount != null
                )
            );
            return;
        }

        Intent data = result.getData();
        if (data == null || getActivity() == null) {
            call.resolve(
                buildSnapshot(false, false, "error", null, null, "Google 인증 응답 데이터를 받지 못했어요.", false)
            );
            return;
        }

        try {
            AuthorizationResult authResult = Identity.getAuthorizationClient(getActivity())
                .getAuthorizationResultFromIntent(data);
            String accessToken = authResult.getAccessToken();
            if (accessToken == null || accessToken.isEmpty()) {
                call.resolve(
                    buildSnapshot(false, false, "error", null, null, "Google 액세스 토큰을 발급받지 못했어요.", false)
                );
                return;
            }
            verifyAndCompleteWithToken(call, accessToken);
        } catch (ApiException ex) {
            boolean canceled = ex.getStatusCode() == CommonStatusCodes.CANCELED || ex.getStatusCode() == 12501;
            String msg = mapApiExceptionMessage(ex);
            call.resolve(
                buildSnapshot(
                    false,
                    canceled,
                    canceled ? "disconnected" : "error",
                    null,
                    null,
                    msg,
                    false
                )
            );
        } catch (Exception ex) {
            call.resolve(
                buildSnapshot(
                    false,
                    false,
                    "error",
                    null,
                    null,
                    ex.getMessage() != null ? ex.getMessage() : "Google 인증 결과를 처리하지 못했어요.",
                    false
                )
            );
        }
    }

    private void startInteractiveAuthorization(PluginCall call) {
        if (!isPlayServicesAvailable()) {
            call.resolve(
                buildSnapshot(
                    false,
                    false,
                    "error",
                    null,
                    null,
                    "이 기기에서 Google Play 서비스를 사용할 수 없거나 최신 버전으로 업데이트가 필요해요.",
                    false
                )
            );
            return;
        }
        if (getActivity() == null || authLauncher == null) {
            call.resolve(
                buildSnapshot(false, false, "error", null, null, "Android 인증 런처를 초기화하지 못했어요.", false)
            );
            return;
        }
        synchronized (pendingLock) {
            if (pendingAuthCall != null) {
                call.resolve(
                    buildSnapshot(false, true, "disconnected", null, null, "이미 Google 로그인을 진행 중이에요.", false)
                );
                return;
            }
            pendingAuthCall = call;
        }

        Identity.getAuthorizationClient(getActivity())
            .authorize(buildAuthorizationRequest())
            .addOnSuccessListener(authResult -> {
                if (authResult.hasResolution()) {
                    PendingIntent pendingIntent = authResult.getPendingIntent();
                    if (pendingIntent == null) {
                        synchronized (pendingLock) {
                            pendingAuthCall = null;
                        }
                        call.resolve(
                            buildSnapshot(false, false, "error", null, null, "Google 인증 화면을 열지 못했어요.", false)
                        );
                        return;
                    }
                    try {
                        IntentSenderRequest req = new IntentSenderRequest.Builder(pendingIntent.getIntentSender()).build();
                        authLauncher.launch(req);
                    } catch (Exception e) {
                        synchronized (pendingLock) {
                            pendingAuthCall = null;
                        }
                        call.resolve(
                            buildSnapshot(
                                false,
                                false,
                                "error",
                                null,
                                null,
                                "Google 인증 화면을 시작하지 못했어요: " + e.getMessage(),
                                false
                            )
                        );
                    }
                    return;
                }

                synchronized (pendingLock) {
                    pendingAuthCall = null;
                }
                String accessToken = authResult.getAccessToken();
                if (accessToken == null || accessToken.isEmpty()) {
                    call.resolve(
                        buildSnapshot(false, false, "error", null, null, "Google 액세스 토큰을 받지 못했어요.", false)
                    );
                    return;
                }
                verifyAndCompleteWithToken(call, accessToken);
            })
            .addOnFailureListener(err -> {
                synchronized (pendingLock) {
                    pendingAuthCall = null;
                }
                String msg = err instanceof ApiException
                    ? mapApiExceptionMessage((ApiException) err)
                    : (err.getMessage() != null ? err.getMessage() : "Google 로그인에 실패했어요.");
                boolean canceled = err instanceof ApiException
                    && (((ApiException) err).getStatusCode() == CommonStatusCodes.CANCELED
                    || ((ApiException) err).getStatusCode() == 12501);
                call.resolve(
                    buildSnapshot(
                        false,
                        canceled,
                        canceled ? "disconnected" : "error",
                        null,
                        null,
                        msg,
                        false
                    )
                );
            });
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSONObject stored = readEncryptedState();
        if (stored == null || !stored.optBoolean("connected", false)) {
            call.resolve(buildSnapshot(true, false, "disconnected", null, null, null, false));
            return;
        }

        JSONObject storedAccount = stored.optJSONObject("account");
        JSONObject storedDrive = stored.optJSONObject("driveAccess");
        boolean verifyDrive = call.getData() != null && call.getData().optBoolean("verifyDrive", false);

        if (!isPlayServicesAvailable() || getActivity() == null) {
            call.resolve(
                buildSnapshot(
                    true,
                    false,
                    "reauth-required",
                    storedAccount,
                    storedDrive,
                    "Google Play 서비스를 확인할 수 없어 재인증이 필요해요.",
                    true
                )
            );
            return;
        }

        Identity.getAuthorizationClient(getActivity())
            .authorize(buildAuthorizationRequest())
            .addOnSuccessListener(authResult -> {
                if (authResult.hasResolution()) {
                    cachedAccessToken = null;
                    JSONObject driveNeedReauth = new JSONObject();
                    try {
                        driveNeedReauth.put("verified", false);
                        driveNeedReauth.put("scopeSummary", SCOPE_SUMMARY);
                        driveNeedReauth.put("error", "Google 권한 토큰이 만료되었거나 재확인이 필요해요.");
                    } catch (Exception ignored) {}
                    call.resolve(
                        buildSnapshot(
                            true,
                            false,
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
                    if (verifyDrive) {
                        verifyAndCompleteWithToken(call, token);
                        return;
                    }
                    call.resolve(
                        buildSnapshot(true, false, "connected", storedAccount, storedDrive, null, false)
                    );
                } else {
                    call.resolve(
                        buildSnapshot(
                            true,
                            false,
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
                String msg = err instanceof ApiException
                    ? mapApiExceptionMessage((ApiException) err)
                    : (err.getMessage() != null ? err.getMessage() : "Google 연결 상태를 확인하지 못했어요.");
                call.resolve(
                    buildSnapshot(true, false, "reauth-required", storedAccount, storedDrive, msg, true)
                );
            });
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        startInteractiveAuthorization(call);
    }

    @PluginMethod
    public void verifyDriveAccess(PluginCall call) {
        String token = cachedAccessToken;
        if (token != null && !token.isEmpty()) {
            verifyAndCompleteWithToken(call, token);
            return;
        }
        startInteractiveAuthorization(call);
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        String token = cachedAccessToken;
        cachedAccessToken = null;
        clearEncryptedState();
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
            call.resolve(buildSnapshot(true, false, "disconnected", null, null, null, false));
        });
    }
}
