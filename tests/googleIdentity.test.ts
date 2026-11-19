import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  buildGoogleProviderParameters,
  classifyPopupAuthError,
  consumeConvenienceDriveRedirectFlag,
  consumeRedirectFeedback,
  EXPECTED_FIREBASE_AUTH_DOMAIN,
  EXPECTED_OAUTH_REDIRECT_URI,
  getGoogleAuthDiagnostics,
  getGoogleAuthMode,
  getGoogleAuthRuntime,
  getGoogleAuthSnapshot,
  GOOGLE_DRIVE_SCOPES,
  isCapacitorNativeAndroid,
  isEmbeddedInIframe,
  isSameOriginAuthPopupWindow,
  isUnrecoverableAuthError,
  shouldUseRedirectAuth,
  tryCloseAuthWindow,
} from '../src/utils/googleIdentity.ts';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('googleIdentity separates web popup auth from Capacitor Android redirect auth without spawning duplicate OS windows', async () => {
  const identitySource = await fs.readFile(path.join(rootDir, 'src/utils/googleIdentity.ts'), 'utf8');
  const panelSource = await fs.readFile(path.join(rootDir, 'src/components/GoogleDriveBackupPanelV4.tsx'), 'utf8');
  const desktopAuthSource = await fs.readFile(path.join(rootDir, 'src/desktopGoogleAuth.ts'), 'utf8');

  assert.match(identitySource, /from '@capacitor\/core'/);
  assert.match(identitySource, /indexedDBLocalPersistence/);
  assert.match(identitySource, /browserLocalPersistence/);
  assert.match(identitySource, /authStateReady/);
  assert.match(identitySource, /onIdTokenChanged/);
  assert.match(identitySource, /reauthenticateWithPopup/);
  assert.match(identitySource, /reauthenticateWithRedirect/);
  assert.match(identitySource, /signInWithPopup/);
  assert.match(identitySource, /signInWithRedirect/);
  assert.match(identitySource, /getRedirectResult/);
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

    // 3. Capacitor native Android app -> capacitor-android + redirect
    const capWin: any = {
      location: { origin: 'https://localhost' },
      Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
    };
    capWin.self = capWin;
    capWin.top = capWin;
    (globalThis as any).window = capWin;
    assert.equal(isCapacitorNativeAndroid(), true);
    assert.equal(shouldUseRedirectAuth(), true);
    assert.equal(getGoogleAuthRuntime(), 'capacitor-android');
    assert.equal(getGoogleAuthMode(), 'redirect');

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
});
