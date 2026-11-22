import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  analyzeGoogleOAuthRedirectAndWebView,
  buildGoogleProviderParameters,
  buildPlatformGoogleSignInOptions,
  classifyPopupAuthError,
  clearDrivePermissionDenied,
  consumeConvenienceDriveRedirectFlag,
  consumeRedirectFeedback,
  EXPECTED_FIREBASE_AUTH_DOMAIN,
  EXPECTED_OAUTH_REDIRECT_URI,
  GOOGLE_DRIVE_CLIENT_ID,
  formatGoogleAuthError,
  getGoogleAuthDiagnostics,
  getGoogleAuthMode,
  getGoogleAuthPlatform,
  getGoogleAuthRuntime,
  getGoogleAuthSnapshot,
  GOOGLE_DRIVE_SCOPES,
  isCapacitorNativeAndroid,
  isDrivePermissionRetryPending,
  isEmbeddedInIframe,
  isNativeAndroidAuthCancellation,
  isSameOriginAuthPopupWindow,
  isUnrecoverableAuthError,
  logGoogleAuthAndroidWebViewConsoleDiagnostics,
  markDrivePermissionDenied,
  probeFirebaseAuthHandlerReachability,
  readPersistedSessionMeta,
  shouldUseRedirectAuth,
  tryCloseAuthWindow,
  verifyGoogleDriveAccessToken,
} from '../src/utils/googleIdentity.ts';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('googleIdentity separates web popup auth, PC desktop-bridge auth, and Capacitor Android native auth cleanly', async () => {
  const identitySource = await fs.readFile(path.join(rootDir, 'src/utils/googleIdentity.ts'), 'utf8');
  const panelSource = await fs.readFile(path.join(rootDir, 'src/components/GoogleDriveBackupPanelV4.tsx'), 'utf8');
  const desktopAuthSource = await fs.readFile(path.join(rootDir, 'src/desktopGoogleAuth.ts'), 'utf8');

  assert.match(identitySource, /from '@capacitor\/core'/);
  assert.match(identitySource, /from '@capgo\/capacitor-social-login'/);
  assert.match(identitySource, /SocialLogin\.initialize/);
  assert.match(identitySource, /SocialLogin\.login/);
  assert.match(identitySource, /SocialLogin\.refresh/);
  assert.match(identitySource, /SocialLogin\.getAuthorizationCode/);
  assert.match(identitySource, /SocialLogin\.logout/);
  assert.match(identitySource, /signInWithCredential/);
  assert.ok(
    identitySource.indexOf('SocialLogin.refresh(') <
      identitySource.indexOf('SocialLogin.getAuthorizationCode('),
    'Android session restore must call SocialLogin.refresh() before getAuthorizationCode() to avoid rawLogout on expired ID tokens'
  );
  assert.match(identitySource, /indexedDBLocalPersistence/);
  assert.match(identitySource, /browserLocalPersistence/);
  assert.match(identitySource, /authStateReady/);
  assert.match(identitySource, /onIdTokenChanged/);
  assert.match(identitySource, /reauthenticateWithPopup/);
  assert.match(identitySource, /signInWithPopup/);
  assert.match(identitySource, /tryCloseAuthWindow/);
  assert.match(identitySource, /classifyPopupAuthError/);
  assert.doesNotMatch(identitySource, /Google sign-in failed:/);
  assert.doesNotMatch(identitySource, /getTopLevelGoogleAuthHref/);
  assert.doesNotMatch(identitySource, /localStorage\.setItem\([^)]*accessToken/i);
  assert.doesNotMatch(identitySource, /sessionStorage\.setItem\([^)]*accessToken/i);

  assert.doesNotMatch(panelSource, /target="_blank"/);
  assert.doesNotMatch(panelSource, /getTopLevelGoogleAuthHref/);
  assert.match(panelSource, /authStatus === 'checking'/);

  assert.match(desktopAuthSource, /signInWithPopup/);
  assert.match(desktopAuthSource, /inMemoryPersistence/);
  assert.match(desktopAuthSource, /tryCloseAuthWindow/);
  assert.doesNotMatch(desktopAuthSource, /signInWithRedirect/);
  assert.doesNotMatch(desktopAuthSource, /서드파티 쿠키/);

  assert.deepEqual([...GOOGLE_DRIVE_SCOPES], [
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/drive.appdata',
    'https://www.googleapis.com/auth/drive.readonly',
  ]);
});

test('googleIdentity distinguishes Capacitor native Android from web preview, mobile web browser, and Electron bridge', () => {
  assert.equal(isEmbeddedInIframe(), false);
  assert.equal(isCapacitorNativeAndroid(), false);
  assert.equal(shouldUseRedirectAuth(), false);
  assert.equal(getGoogleAuthRuntime(), 'web');
  assert.equal(getGoogleAuthMode(), 'popup');
  assert.equal(consumeConvenienceDriveRedirectFlag(), false);
  assert.deepEqual(consumeRedirectFeedback(), {error: null, successNotice: null});

  const prevWindow = (globalThis as any).window;
  const prevDocument = (globalThis as any).document;
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    // 1. Web preview iframe -> web-preview + Firebase Web SDK popup
    (globalThis as any).window = { self: {}, top: {}, location: { origin: 'https://preview.example.com' } };
    (globalThis as any).document = { documentElement: { dataset: {} } };
    assert.equal(isEmbeddedInIframe(), true);
    assert.equal(isCapacitorNativeAndroid(), false);
    assert.equal(getGoogleAuthRuntime(), 'web-preview');
    assert.equal(getGoogleAuthMode(), 'popup');

    // 2. Non-native Android mobile web browser -> still web + Firebase Web SDK popup (NOT Capacitor native)
    const mobileWebWin: any = { location: { origin: 'https://web.example.com' } };
    mobileWebWin.self = mobileWebWin;
    mobileWebWin.top = mobileWebWin;
    (globalThis as any).window = mobileWebWin;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0.0.0 Mobile Safari/537.36' },
    });
    assert.equal(isCapacitorNativeAndroid(), false);
    assert.equal(getGoogleAuthRuntime(), 'web');
    assert.equal(getGoogleAuthMode(), 'popup');

    // 3. Capacitor native Android app -> capacitor-android + android-native (no Chrome redirect)
    const capWin: any = {
      location: { origin: 'https://localhost' },
      Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
    };
    capWin.self = capWin;
    capWin.top = capWin;
    (globalThis as any).window = capWin;
    assert.equal(isCapacitorNativeAndroid(), true);
    assert.equal(shouldUseRedirectAuth(), false);
    assert.equal(getGoogleAuthRuntime(), 'capacitor-android');
    assert.equal(getGoogleAuthMode(), 'android-native');

    // 4. Desktop Electron bridge -> desktop-bridge
    const electronWin: any = {
      location: { origin: 'http://127.0.0.1:3000' },
      cyberRabbitGoogle: { signIn: async () => ({ idToken: null, accessToken: '' }), cancel: async () => true },
    };
    electronWin.self = electronWin;
    electronWin.top = electronWin;
    (globalThis as any).window = electronWin;
    assert.equal(getGoogleAuthRuntime(), 'desktop-bridge');
    assert.equal(getGoogleAuthMode(), 'desktop-bridge');
  } finally {
    if (prevWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = prevWindow;
    if (prevDocument === undefined) delete (globalThis as any).document;
    else (globalThis as any).document = prevDocument;
    if (prevNavigator) Object.defineProperty(globalThis, 'navigator', prevNavigator);
  }
});

test('classifyPopupAuthError records actual errors instead of blindly treating popup closures as user cancellation', () => {
  // Fast auto-closed popup (e.g. COOP/auth error) -> NOT user cancellation
  const fastClose = classifyPopupAuthError(
    { code: 'auth/popup-closed-by-user', message: 'Popup closed' },
    350
  );
  assert.equal(fastClose.isUserCancellation, false);
  assert.equal(fastClose.reason, 'closed-too-fast');
  assert.equal(fastClose.code, 'auth/popup-closed-by-user');

  // Popup closed with customData error metadata -> NOT user cancellation
  const metadataClose = classifyPopupAuthError(
    { code: 'auth/popup-closed-by-user', message: 'Popup closed', customData: { _tokenResponse: { error: 'invalid_request' } } },
    5000
  );
  assert.equal(metadataClose.isUserCancellation, false);
  assert.equal(metadataClose.reason, 'error-metadata');

  // Cancelled popup request conflict -> NOT user cancellation
  const conflictClose = classifyPopupAuthError(
    { code: 'auth/cancelled-popup-request', message: 'Conflicting popup' },
    4000
  );
  assert.equal(conflictClose.isUserCancellation, false);
  assert.equal(conflictClose.reason, 'cancelled-request');

  // Other Firebase error -> NOT user cancellation
  const internalErr = classifyPopupAuthError(
    { code: 'auth/internal-error', message: 'Internal error' },
    3000
  );
  assert.equal(internalErr.isUserCancellation, false);
  assert.equal(internalErr.reason, 'auth-error');

  // Clean manual user close after sufficient time without error metadata -> user cancellation
  const manualClose = classifyPopupAuthError(
    { code: 'auth/popup-closed-by-user', message: 'Popup closed by user' },
    3500
  );
  assert.equal(manualClose.isUserCancellation, true);
  assert.equal(manualClose.reason, 'user-closed');
});

test('tryCloseAuthWindow closes popup windows safely and handles exceptions or browser blocks', () => {
  let closeCalls = 0;
  const closableWin = {
    closed: false,
    opener: {},
    close() {
      closeCalls += 1;
      this.closed = true;
    },
  };
  assert.equal(tryCloseAuthWindow(closableWin, { requireOpener: true }), true);
  assert.equal(closeCalls, 1);
  assert.equal(closableWin.closed, true);

  let mainCloseCalls = 0;
  const mainWin = {
    closed: false,
    opener: null,
    close() {
      mainCloseCalls += 1;
    },
  };
  assert.equal(tryCloseAuthWindow(mainWin, { requireOpener: true }), false);
  assert.equal(mainCloseCalls, 0);

  let blockedFromThrow = false;
  const throwingWin = {
    closed: false,
    opener: {},
    close() {
      throw new Error('Blocked by sandbox');
    },
  };
  assert.equal(
    tryCloseAuthWindow(throwingWin, {
      onBlocked: () => {
        blockedFromThrow = true;
      },
    }),
    false
  );
  assert.equal(blockedFromThrow, true);

  let blockedSilently = false;
  const silentBlockWin = {
    closed: false,
    opener: null,
    close() {},
  };
  assert.equal(
    tryCloseAuthWindow(silentBlockWin, {
      verifyDelayMs: 0,
      onBlocked: () => {
        blockedSilently = true;
      },
    }),
    false
  );
  assert.equal(blockedSilently, true);
});

test('isSameOriginAuthPopupWindow only matches same-origin top-level popup windows', () => {
  const selfWin: any = {
    location: { origin: 'https://app.example.com' },
    opener: { closed: false, location: { origin: 'https://app.example.com' } },
  };
  selfWin.self = selfWin;
  selfWin.top = selfWin;
  assert.equal(isSameOriginAuthPopupWindow(selfWin), true);

  assert.equal(
    isSameOriginAuthPopupWindow({
      self: {},
      top: {},
      location: { origin: 'https://app.example.com' } as Location,
      opener: { closed: false, location: { origin: 'https://app.example.com' } },
    }),
    false
  );

  const crossOriginWin: any = {
    location: { origin: 'https://app.example.com' },
    opener: {
      closed: false,
      get location() {
        throw new Error('Cross-origin blocked');
      },
    },
  };
  crossOriginWin.self = crossOriginWin;
  crossOriginWin.top = crossOriginWin;
  assert.equal(isSameOriginAuthPopupWindow(crossOriginWin), false);
});

test('capacitor.config.json allowNavigation matches firebase-applet-config.json authDomain and redirect_uri', async () => {
  const capRaw = await fs.readFile(path.join(rootDir, 'capacitor.config.json'), 'utf8');
  const fbRaw = await fs.readFile(path.join(rootDir, 'firebase-applet-config.json'), 'utf8');
  const config = JSON.parse(capRaw);
  const fbConfig = JSON.parse(fbRaw);

  assert.equal(config.appId, 'com.cyberrabbit.os');
  assert.equal(config.webDir, 'dist');
  assert.equal(EXPECTED_FIREBASE_AUTH_DOMAIN, fbConfig.authDomain);
  assert.equal(EXPECTED_OAUTH_REDIRECT_URI, `https://${fbConfig.authDomain}/__/auth/handler`);

  const diagnostics = getGoogleAuthDiagnostics();
  assert.equal(diagnostics.configuredAuthDomain, fbConfig.authDomain);
  assert.equal(diagnostics.expectedRedirectUri, `https://${fbConfig.authDomain}/__/auth/handler`);
  assert.equal(diagnostics.authDomainMatches, true);

  assert.ok(
    config.server?.allowNavigation?.includes(fbConfig.authDomain),
    `capacitor.config.json allowNavigation must include Firebase authDomain (${fbConfig.authDomain})`
  );
  assert.ok(config.server?.allowNavigation?.includes('accounts.google.com'));
  assert.ok(config.server?.allowNavigation?.includes('apis.google.com'));
  assert.ok(config.server?.allowNavigation?.includes('oauth2.googleapis.com'));
  assert.ok(typeof config.android?.overrideUserAgent === 'string' && !config.android.overrideUserAgent.includes('; wv)'));
  assert.deepEqual(config.plugins?.SocialLogin?.providers, {
    google: true,
    facebook: false,
    apple: false,
    twitter: false,
  });
});

test('native Android Google auth helpers classify cancellations and format clear diagnostics', () => {
  assert.equal(isNativeAndroidAuthCancellation({ code: 'USER_CANCELLED', message: 'Cancelled' }), true);
  assert.equal(
    isNativeAndroidAuthCancellation(new Error('GetCredentialCancellationException: activity is cancelled by the user')),
    true
  );
  assert.equal(
    isNativeAndroidAuthCancellation(new Error('Developer console is not set up correctly')),
    false
  );

  assert.match(
    formatGoogleAuthError(new Error('28444: Developer console is not set up correctly')),
    /com\.cyberrabbit\.os.*SHA-1/
  );
  assert.match(
    formatGoogleAuthError(new Error('You CANNOT use scopes without modifying the main activity')),
    /MainActivity/
  );
  assert.match(
    formatGoogleAuthError(new Error('NoCredentialException: No credentials available')),
    /Google Play/
  );
});

test('buildPlatformGoogleSignInOptions isolates Web, Mobile Android, and Desktop options without conflicts', () => {
  assert.equal(getGoogleAuthPlatform('web'), 'web');
  assert.equal(getGoogleAuthPlatform('web-preview'), 'web');
  assert.equal(getGoogleAuthPlatform('capacitor-android'), 'mobile-android');
  assert.equal(getGoogleAuthPlatform('desktop-bridge'), 'desktop-electron');

  // Web build options: popup resolver enabled, IndexedDB-first persistence, customParameters only
  const webOpts = buildPlatformGoogleSignInOptions({
    platform: 'web',
    loginHint: 'rabbit@example.com',
    forceSelectAccount: false,
  });
  assert.equal(webOpts.platform, 'web');
  assert.equal(webOpts.usePopupRedirectResolver, true);
  assert.deepEqual([...webOpts.persistenceOrder], ['indexeddb', 'local']);
  assert.deepEqual(webOpts.customParameters, { login_hint: 'rabbit@example.com' });
  assert.equal('style' in webOpts, false);
  assert.equal('filterByAuthorizedAccounts' in webOpts, false);

  // Mobile Android build options: synchronous localStorage-first persistence, no web popup resolver, native options only
  const mobileInteractive = buildPlatformGoogleSignInOptions({
    platform: 'mobile-android',
    forceSelectAccount: true,
    preferSilentAuthorizedAccount: false,
    webClientId: 'test-web-client-id',
  });
  assert.equal(mobileInteractive.platform, 'mobile-android');
  assert.equal(mobileInteractive.usePopupRedirectResolver, false);
  assert.deepEqual([...mobileInteractive.persistenceOrder], ['local', 'indexeddb']);
  assert.equal(mobileInteractive.webClientId, 'test-web-client-id');
  assert.equal(mobileInteractive.mode, 'online');
  assert.equal(mobileInteractive.style, 'standard');
  assert.equal(mobileInteractive.filterByAuthorizedAccounts, false);
  assert.equal(mobileInteractive.autoSelectEnabled, false);
  assert.equal(mobileInteractive.forcePrompt, true);
  assert.equal('customParameters' in mobileInteractive, false);

  const mobileSilent = buildPlatformGoogleSignInOptions({
    platform: 'mobile-android',
    forceSelectAccount: false,
    preferSilentAuthorizedAccount: true,
    webClientId: 'test-web-client-id',
  });
  assert.equal(mobileSilent.platform, 'mobile-android');
  assert.equal(mobileSilent.style, 'bottom');
  assert.equal(mobileSilent.filterByAuthorizedAccounts, true);
  assert.equal(mobileSilent.autoSelectEnabled, true);
  assert.equal(mobileSilent.forcePrompt, false);

  // Desktop Electron build options: localStorage-first persistence, no web popup resolver
  const desktopOpts = buildPlatformGoogleSignInOptions({ platform: 'desktop-electron' });
  assert.equal(desktopOpts.platform, 'desktop-electron');
  assert.equal(desktopOpts.usePopupRedirectResolver, false);
  assert.deepEqual([...desktopOpts.persistenceOrder], ['local', 'indexeddb']);

  // Platform-scoped session metadata isolates mobile-android from web storage
  const prevWindow = (globalThis as any).window;
  try {
    const store = new Map<string, string>();
    store.set(
      'cyber_rabbit_google_session_meta_v1',
      JSON.stringify({
        platform: 'mobile-android',
        uid: 'uid-123',
        email: 'user@example.com',
        displayName: 'Rabbit',
        updatedAt: 1700000000000,
      })
    );
    (globalThis as any).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    };
    assert.equal(readPersistedSessionMeta('mobile-android')?.uid, 'uid-123');
    assert.equal(readPersistedSessionMeta('web'), null);
  } finally {
    if (prevWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = prevWindow;
  }
});

test('persistent login helpers prevent login flicker, skip account chooser for active session, and only sign out on unrecoverable errors', () => {
  // Initial snapshot before authStateReady settles starts in checking state (no sign-in flash)
  const initialSnapshot = getGoogleAuthSnapshot();
  assert.equal(initialSnapshot.status, 'checking');
  assert.equal(initialSnapshot.user, null);

  // Fresh login (no session hint) prompts account chooser
  assert.deepEqual(buildGoogleProviderParameters({}), { prompt: 'select_account' });

  // Restored active session uses login_hint WITHOUT forcing select_account
  assert.deepEqual(
    buildGoogleProviderParameters({ loginHint: 'user@example.com', forceSelectAccount: false }),
    { login_hint: 'user@example.com' }
  );

  // Explicit account switch forces select_account even with loginHint
  assert.deepEqual(
    buildGoogleProviderParameters({ loginHint: 'user@example.com', forceSelectAccount: true }),
    { login_hint: 'user@example.com', prompt: 'select_account' }
  );

  // Unrecoverable Firebase auth errors trigger safe re-login, while transient network errors preserve session
  assert.equal(isUnrecoverableAuthError({ code: 'auth/user-token-expired' }), true);
  assert.equal(isUnrecoverableAuthError({ code: 'auth/user-disabled' }), true);
  assert.equal(isUnrecoverableAuthError({ code: 'auth/invalid-user-token' }), true);
  assert.equal(isUnrecoverableAuthError({ code: 'auth/user-not-found' }), true);
  assert.equal(isUnrecoverableAuthError({ code: 'auth/network-request-failed' }), false);
  assert.equal(isUnrecoverableAuthError({ code: 'auth/too-many-requests' }), false);

  // forceConsent re-opens Google's Drive permission checkboxes after a 403 insufficient scope error
  assert.deepEqual(
    buildGoogleProviderParameters({ loginHint: 'user@example.com', forceSelectAccount: false, forceConsent: true }),
    { login_hint: 'user@example.com', prompt: 'consent' }
  );
  assert.deepEqual(
    buildGoogleProviderParameters({ forceSelectAccount: true, forceConsent: true }),
    { prompt: 'consent select_account' }
  );

  const mobileConsent = buildPlatformGoogleSignInOptions({
    platform: 'mobile-android',
    preferSilentAuthorizedAccount: true,
    forceConsent: true,
    webClientId: 'test-web-client-id',
  });
  assert.equal(mobileConsent.platform, 'mobile-android');
  assert.equal(mobileConsent.style, 'standard');
  assert.equal(mobileConsent.filterByAuthorizedAccounts, false);
  assert.equal(mobileConsent.forcePrompt, true);

  markDrivePermissionDenied();
  assert.equal(isDrivePermissionRetryPending(), true);
  clearDrivePermissionDenied();
  assert.equal(isDrivePermissionRetryPending(), false);

  assert.match(formatGoogleAuthError(new Error('Error 403: org_internal')), /외부\(External\)/);
  assert.match(formatGoogleAuthError(new Error('Error 403: access_denied')), /테스트 사용자/);
  assert.match(formatGoogleAuthError(new Error('Account reauth failed')), /Credential Manager/);
  assert.match(formatGoogleAuthError(new Error('Authorization failed')), /인가 처리 중 오류/);
  assert.match(
    formatGoogleAuthError(Object.assign(new Error('Invalid credential'), { code: 'auth/invalid-credential' })),
    /auth\/invalid-credential/
  );
});

test('verifyGoogleDriveAccessToken verifies granted Drive scopes and rejects insufficient or invalid tokens', async () => {
  const emptyRes = await verifyGoogleDriveAccessToken('');
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.reason, 'invalid_token');

  const validTokenRes = await verifyGoogleDriveAccessToken(
    'valid-drive-token',
    GOOGLE_DRIVE_SCOPES,
    (async () =>
      new Response(
        JSON.stringify({
          scope: [
            'openid',
            'https://www.googleapis.com/auth/userinfo.email',
            'https://www.googleapis.com/auth/drive.file',
            'https://www.googleapis.com/auth/drive.appdata',
            'https://www.googleapis.com/auth/drive.readonly',
          ].join(' '),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch
  );
  assert.equal(validTokenRes.ok, true);
  assert.deepEqual(validTokenRes.missingScopes, []);

  const missingScopeRes = await verifyGoogleDriveAccessToken(
    'profile-only-token',
    GOOGLE_DRIVE_SCOPES,
    (async () =>
      new Response(
        JSON.stringify({
          scope: 'openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch
  );
  assert.equal(missingScopeRes.ok, false);
  assert.equal(missingScopeRes.reason, 'insufficient_scope');
  assert.deepEqual(missingScopeRes.missingScopes, [...GOOGLE_DRIVE_SCOPES]);

  const invalidTokenRes = await verifyGoogleDriveAccessToken(
    'expired-token',
    GOOGLE_DRIVE_SCOPES,
    (async () => new Response(JSON.stringify({ error_description: 'Invalid Value' }), { status: 400 })) as typeof fetch
  );
  assert.equal(invalidTokenRes.ok, false);
  assert.equal(invalidTokenRes.reason, 'invalid_token');
});

test('analyzeGoogleOAuthRedirectAndWebView validates exact GCP redirect URI matching and Android WebView domain recognition', async () => {
  const capRaw = await fs.readFile(path.join(rootDir, 'capacitor.config.json'), 'utf8');
  const capacitorConfig = JSON.parse(capRaw);

  // 1. Exact match + current workspace capacitor.config.json passes WebView recognition
  const matchedAnalysis = analyzeGoogleOAuthRedirectAndWebView({
    registeredRedirectUris: [
      'https://gen-lang-client-0476966009.firebaseapp.com/__/auth/handler',
    ],
    capacitorConfig,
    mode: 'android-native',
  });
  assert.equal(matchedAnalysis.redirectUriFormatValid, true);
  assert.equal(matchedAnalysis.gcpRegisteredUrisProvided, true);
  assert.equal(matchedAnalysis.exactRedirectUriMatch, true);
  assert.equal(
    matchedAnalysis.matchedRegisteredUri,
    'https://gen-lang-client-0476966009.firebaseapp.com/__/auth/handler'
  );
  assert.equal(matchedAnalysis.webViewRecognition.webviewOrigin, 'https://localhost');
  assert.equal(matchedAnalysis.webViewRecognition.isHttpOrHttpsOrigin, true);
  assert.equal(matchedAnalysis.webViewRecognition.redirectDomainInAllowNavigation, true);
  assert.deepEqual(matchedAnalysis.webViewRecognition.requiredGoogleDomainsMissing, []);
  assert.equal(matchedAnalysis.webViewRecognition.userAgentStripsWvToken, true);
  assert.equal(matchedAnalysis.webViewRecognition.isRecognizableInAndroidWebView, true);
  assert.deepEqual(matchedAnalysis.errors, []);

  // 2. Detects common GCP redirect URI mismatches (trailing slash, .web.app host, HTTP scheme, missing path)
  const mismatchedAnalysis = analyzeGoogleOAuthRedirectAndWebView({
    registeredRedirectUris: [
      'https://gen-lang-client-0476966009.firebaseapp.com/__/auth/handler/',
      'https://gen-lang-client-0476966009.web.app/__/auth/handler',
      'http://gen-lang-client-0476966009.firebaseapp.com/__/auth/handler',
      'https://gen-lang-client-0476966009.firebaseapp.com',
    ],
    capacitorConfig,
    mode: 'popup',
  });
  assert.equal(mismatchedAnalysis.exactRedirectUriMatch, false);
  assert.equal(mismatchedAnalysis.uriComparisons[0]?.diffReasons.includes('trailing_slash_mismatch'), true);
  assert.equal(
    mismatchedAnalysis.uriComparisons[1]?.diffReasons.some((r) => r.startsWith('host_mismatch')),
    true
  );
  assert.equal(
    mismatchedAnalysis.uriComparisons[2]?.diffReasons.some((r) => r.startsWith('scheme_mismatch')),
    true
  );
  assert.equal(
    mismatchedAnalysis.uriComparisons[3]?.diffReasons.some((r) => r.startsWith('path_mismatch')),
    true
  );

  // 3. Detects incompatible Android WebView settings (custom capacitor:// scheme, missing allowNavigation, "; wv)" UA)
  const brokenWebViewAnalysis = analyzeGoogleOAuthRedirectAndWebView({
    capacitorConfig: {
      appId: 'com.cyberrabbit.os',
      server: {
        androidScheme: 'capacitor',
        allowNavigation: ['accounts.google.com'],
      },
      android: {
        overrideUserAgent: 'Mozilla/5.0 (Linux; Android 14; K; wv) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
      },
    },
    mode: 'popup',
  });
  assert.equal(brokenWebViewAnalysis.webViewRecognition.isHttpOrHttpsOrigin, false);
  assert.equal(brokenWebViewAnalysis.webViewRecognition.redirectDomainInAllowNavigation, false);
  assert.deepEqual(brokenWebViewAnalysis.webViewRecognition.requiredGoogleDomainsMissing, [
    'apis.google.com',
    'oauth2.googleapis.com',
  ]);
  assert.equal(brokenWebViewAnalysis.webViewRecognition.userAgentStripsWvToken, false);
  assert.equal(brokenWebViewAnalysis.webViewRecognition.isRecognizableInAndroidWebView, false);
  assert.ok(brokenWebViewAnalysis.errors.length >= 1);
});

test('probeFirebaseAuthHandlerReachability reports HTTP availability cleanly', async () => {
  const okProbe = await probeFirebaseAuthHandlerReachability(
    EXPECTED_OAUTH_REDIRECT_URI,
    (async (input) =>
      new Response('<html>Firebase Auth Handler</html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })) as typeof fetch
  );
  assert.equal(okProbe.reachable, true);
  assert.equal(okProbe.status, 200);
  assert.equal(okProbe.url, EXPECTED_OAUTH_REDIRECT_URI);
  assert.equal(okProbe.error, null);

  const failedProbe = await probeFirebaseAuthHandlerReachability(
    EXPECTED_OAUTH_REDIRECT_URI,
    (async () => new Response('Not Found', { status: 404 })) as typeof fetch
  );
  assert.equal(failedProbe.reachable, false);
  assert.equal(failedProbe.status, 404);
  assert.equal(failedProbe.error, 'HTTP 404');
});

test('GOOGLE_DRIVE_CLIENT_ID and logGoogleAuthAndroidWebViewConsoleDiagnostics run successfully in Android WebView environment', () => {
  assert.equal(
    GOOGLE_DRIVE_CLIENT_ID,
    '374362719845-le9gf9ru26vf1akii03559fm359atmlm.apps.googleusercontent.com'
  );
  assert.equal(
    EXPECTED_OAUTH_REDIRECT_URI,
    'https://gen-lang-client-0476966009.firebaseapp.com/__/auth/handler'
  );

  let logged = false;
  const prevConsoleGroup = console.groupCollapsed;
  const prevConsoleLog = console.log;
  const prevConsoleGroupEnd = console.groupEnd;

  console.groupCollapsed = () => { logged = true; };
  console.log = () => { logged = true; };
  console.groupEnd = () => {};

  try {
    logGoogleAuthAndroidWebViewConsoleDiagnostics();
    assert.equal(logged, true);
  } finally {
    console.groupCollapsed = prevConsoleGroup;
    console.log = prevConsoleLog;
    console.groupEnd = prevConsoleGroupEnd;
  }
});

