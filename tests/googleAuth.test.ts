import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  buildDefaultGoogleProvider,
  createAndroidGoogleAuthDriver,
  createElectronGoogleAuthDriver,
  createWebFirebaseDriver,
  detectGoogleAuthDriver,
  GOOGLE_DRIVE_SCOPES,
} from '../src/utils/googleAuthPlatform.ts';
import { GoogleAuthManager } from '../src/utils/googleAuthManager.ts';
import {
  createGoogleAuthTokenVault,
  type EncryptedVaultKeyRecord,
  type EncryptedVaultTokenRecord,
  type VaultBackingStore,
} from '../src/utils/googleAuthTokenVault.ts';
import { shouldExcludeLocalStorageKey } from '../src/utils/localBackupSchema.ts';
import {
  generateAndroidGoogleAuthResourcesXml,
  patchAndroidBuildGradle,
  patchMainActivityJava,
} from '../scripts/configure-android-manifest.mjs';

const require = createRequire(import.meta.url);
const {
  createDesktopGoogleAuth,
  bringWindowToForeground,
  parseTokenExchangeError,
  resolveDesktopOAuthConfig,
} = require('../desktop/googleAuth.cjs');

test('Web Firebase driver connects, keeps accessToken in memory only, handles restart re-auth and disconnect', async () => {
  let memToken: string | null = null;
  let currentUser: any = null;
  const addedScopes: string[] = [];

  const mockAuth: any = {
    get currentUser() {
      return currentUser;
    },
    authStateReady: async () => {},
  };

  const fakeUser = {
    email: 'tester@gmail.com',
    displayName: 'Cyber Tester',
    photoURL: 'https://example.com/avatar.png',
  };

  const fetchMock: typeof fetch = async (input: any) => {
    const url = String(input);
    if (url.includes('/drive/v3/about')) {
      return new Response(
        JSON.stringify({
          user: {
            emailAddress: 'tester@gmail.com',
            displayName: 'Cyber Tester',
            photoLink: 'https://example.com/avatar.png',
          },
          storageQuota: { limit: '16106127360', usage: '1048576' },
        }),
        { status: 200 }
      );
    }
    if (url.includes('/drive/v3/files')) {
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const driver = createWebFirebaseDriver({
    getAuthInstance: () => mockAuth,
    createProvider: (mode) => {
      const provider = buildDefaultGoogleProvider(mode);
      addedScopes.push(...provider.getScopes());
      return provider;
    },
    signInWithPopupFn: async () => {
      currentUser = fakeUser;
      return { user: fakeUser } as any;
    },
    reauthenticateWithPopupFn: async () => ({ user: fakeUser }) as any,
    extractAccessToken: () => 'ya29.fresh-memory-token',
    signOutFn: async () => {
      currentUser = null;
    },
    fetchFn: fetchMock,
    tokenStore: {
      get: () => memToken,
      set: (t) => {
        memToken = t;
      },
    },
  });

  // 1. Initial disconnected status
  const initStatus = await driver.getStatus();
  assert.equal(initStatus.status, 'disconnected');
  assert.equal(initStatus.account, null);

  // 2. Sign in -> verifies Drive & keeps token in memory
  const signInRes = await driver.signIn();
  assert.equal(signInRes.ok, true);
  assert.equal(signInRes.status, 'connected');
  assert.equal(signInRes.account?.email, 'tester@gmail.com');
  assert.equal(signInRes.driveAccess?.verified, true);
  assert.equal(memToken, 'ya29.fresh-memory-token');
  for (const requiredScope of GOOGLE_DRIVE_SCOPES) {
    assert.ok(addedScopes.includes(requiredScope));
  }

  // 3. Simulate app restart (Firebase currentUser persisted, in-memory OAuth token wiped)
  memToken = null;
  const restartStatus = await driver.getStatus({ verifyDrive: true });
  assert.equal(restartStatus.status, 'reauth-required');
  assert.equal(restartStatus.needsReauth, true);
  assert.equal(restartStatus.account?.email, 'tester@gmail.com');

  // 4. Re-verify Drive access refreshes token via popup reauth
  const reauthRes = await driver.verifyDriveAccess();
  assert.equal(reauthRes.ok, true);
  assert.equal(reauthRes.status, 'connected');
  assert.equal(reauthRes.driveAccess?.verified, true);
  assert.equal(memToken, 'ya29.fresh-memory-token');

  // 5. Disconnect clears session & memory token
  const discRes = await driver.disconnect();
  assert.equal(discRes.ok, true);
  assert.equal(discRes.status, 'disconnected');
  assert.equal(memToken, null);
  assert.equal(currentUser, null);
});

test('Web Firebase driver maps cancellation, popup-blocked, and 401 token expiry cleanly', async () => {
  let memToken: string | null = 'ya29.expired';
  const fakeUser = { email: 'user@gmail.com', displayName: 'User' };
  const mockAuth: any = {
    currentUser: null,
    authStateReady: async () => {},
  };

  let popupErrCode = 'auth/popup-closed-by-user';

  const driver = createWebFirebaseDriver({
    getAuthInstance: () => mockAuth,
    createProvider: () => ({ addScope: () => {}, setCustomParameters: () => {} }) as any,
    signInWithPopupFn: async () => {
      const err: any = new Error('Popup failed');
      err.code = popupErrCode;
      throw err;
    },
    reauthenticateWithPopupFn: async () => {
      const err: any = new Error('Reauth failed');
      err.code = 'auth/popup-blocked';
      throw err;
    },
    extractAccessToken: () => 'ya29.unused',
    fetchFn: async () => new Response(JSON.stringify({ error: { message: 'Invalid Credentials' } }), { status: 401 }),
    tokenStore: {
      get: () => memToken,
      set: (t) => {
        memToken = t;
      },
    },
  });

  const cancelRes = await driver.signIn();
  assert.equal(cancelRes.ok, false);
  assert.equal(cancelRes.canceled, true);
  assert.match(cancelRes.lastError || '', /취소/);

  popupErrCode = 'auth/popup-blocked';
  const blockedRes = await driver.signIn();
  assert.equal(blockedRes.ok, false);
  assert.equal(blockedRes.canceled, false);
  assert.match(blockedRes.lastError || '', /팝업/);

  // 401 expiry clears memory token and falls back to reauth popup which surfaces popup-blocked cleanly
  mockAuth.currentUser = fakeUser;
  const expiredRes = await driver.verifyDriveAccess();
  assert.equal(expiredRes.ok, false);
  assert.equal(memToken, null);
  assert.match(expiredRes.lastError || '', /팝업/);
});

test('Electron desktop GoogleAuth executes loopback PKCE OAuth, encrypts session via safeStorage, survives restart, and disconnects cleanly', async () => {
  const tempUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberrabbit-desktop-gauth-'));
  const prevClientId = process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID;
  const handlers = new Map<string, (...args: any[]) => Promise<any>>();
  let encryptionAvailable = true;

  const mockApp = { getPath: () => tempUserData };
  const mockIpcMain = {
    handle: (channel: string, fn: any) => handlers.set(channel, fn),
  };
  const mockSafeStorage = {
    isEncryptionAvailable: () => encryptionAvailable,
    encryptString: (plain: string) => Buffer.from(`enc:${Buffer.from(plain, 'utf8').toString('base64')}`, 'utf8'),
    decryptString: (buf: Buffer) => {
      const text = buf.toString('utf8');
      if (!text.startsWith('enc:')) throw new Error('Invalid cipher');
      return Buffer.from(text.slice(4), 'base64').toString('utf8');
    },
  };

  let openedUrl = '';
  let revokedToken = '';
  const mockShell = {
    openExternal: async (url: string) => {
      openedUrl = url;
      const parsed = new URL(url);
      const redirectUri = parsed.searchParams.get('redirect_uri')!;
      const state = parsed.searchParams.get('state')!;
      // First hit with wrong state should be rejected with 400 and keep waiting or fail safely;
      // simulate valid browser callback:
      setTimeout(async () => {
        await fetch(`${redirectUri}?code=auth-code-123&state=${encodeURIComponent(state)}`);
      }, 20);
    },
  };

  const mockNet = {
    fetch: async (url: string, init?: any) => {
      const sUrl = String(url);
      if (sUrl === 'https://oauth2.googleapis.com/token') {
        const bodyText = String(init?.body || '');
        if (bodyText.includes('grant_type=refresh_token')) {
          return new Response(
            JSON.stringify({
              access_token: 'ya29.desktop-refreshed',
              expires_in: 3600,
            }),
            { status: 200 }
          );
        }
        assert.ok(bodyText.includes('code_verifier='));
        assert.ok(bodyText.includes('code=auth-code-123'));
        return new Response(
          JSON.stringify({
            access_token: 'ya29.desktop-access',
            refresh_token: '1//desktop-refresh-token',
            expires_in: 3600,
          }),
          { status: 200 }
        );
      }
      if (sUrl.includes('/drive/v3/about')) {
        return new Response(
          JSON.stringify({
            user: { emailAddress: 'winuser@gmail.com', displayName: 'Windows Rabbit' },
            storageQuota: { limit: '15000000000', usage: '2048' },
          }),
          { status: 200 }
        );
      }
      if (sUrl.includes('/drive/v3/files')) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (sUrl.includes('/oauth2/v3/userinfo')) {
        return new Response(
          JSON.stringify({ email: 'winuser@gmail.com', name: 'Windows Rabbit', picture: 'https://example.com/win.png' }),
          { status: 200 }
        );
      }
      if (sUrl === 'https://oauth2.googleapis.com/revoke') {
        revokedToken = String(init?.body || '');
        return new Response('', { status: 200 });
      }
      throw new Error(`Unexpected net.fetch URL: ${sUrl}`);
    },
  };

  try {
    // 1. Unconfigured client ID reports not-configured cleanly
    delete process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID;
    const unconfiguredAuth = createDesktopGoogleAuth({
      app: mockApp,
      shell: mockShell,
      ipcMain: { handle: () => {} },
      safeStorage: mockSafeStorage,
      net: mockNet,
      getWindow: () => null,
      isAuthorized: () => true,
    });
    const unconfStatus = await unconfiguredAuth.getStatus();
    assert.equal(unconfStatus.clientConfigured, false);
    assert.equal(unconfStatus.status, 'not-configured');

    // 2. Configured client ID with unavailable DPAPI encryption fails closed
    process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID = 'desktop-client-id.apps.googleusercontent.com';
    encryptionAvailable = false;
    const noCryptRes = await unconfiguredAuth.signIn();
    assert.equal(noCryptRes.ok, false);
    assert.match(noCryptRes.lastError || '', /암호화 저장소/);

    // 3. Full loopback PKCE sign-in -> encrypted storage -> restart verification -> disconnect
    encryptionAvailable = true;
    const desktopAuth = createDesktopGoogleAuth({
      app: mockApp,
      shell: mockShell,
      ipcMain: mockIpcMain,
      safeStorage: mockSafeStorage,
      net: mockNet,
      getWindow: () => null,
      isAuthorized: () => true,
    });

    const signInRes = await desktopAuth.signIn();
    assert.equal(signInRes.ok, true);
    assert.equal(signInRes.status, 'connected');
    assert.equal(signInRes.account?.email, 'winuser@gmail.com');
    assert.equal(signInRes.driveAccess?.verified, true);
    assert.ok(openedUrl.includes('code_challenge_method=S256'));
    assert.ok(openedUrl.includes('drive.file'));

    // Encrypted session exists on disk and is NOT plaintext JSON
    const sessionBin = path.join(tempUserData, 'private', 'google-auth-session.bin');
    assert.equal(fs.existsSync(sessionBin), true);
    const diskBytes = fs.readFileSync(sessionBin, 'utf8');
    assert.equal(diskBytes.includes('1//desktop-refresh-token'), false);

    // Simulate app restart with fresh instance
    const restartedAuth = createDesktopGoogleAuth({
      app: mockApp,
      shell: mockShell,
      ipcMain: { handle: () => {} },
      safeStorage: mockSafeStorage,
      net: mockNet,
      getWindow: () => null,
      isAuthorized: () => true,
    });
    const afterRestart = await restartedAuth.getStatus({ verifyDrive: true });
    assert.equal(afterRestart.status, 'connected');
    assert.equal(afterRestart.account?.email, 'winuser@gmail.com');
    assert.equal(afterRestart.driveAccess?.verified, true);

    // Bridge driver delegates cleanly
    const bridgeDriver = createElectronGoogleAuthDriver({
      getStatus: (p) => handlers.get('magicrabbit-google-auth-status')!({}, p).then((r) => r.value),
      signIn: () => handlers.get('magicrabbit-google-auth-signin')!({}).then((r) => r.value),
      verifyDriveAccess: () => handlers.get('magicrabbit-google-auth-verify-drive')!({}).then((r) => r.value),
      disconnect: () => handlers.get('magicrabbit-google-auth-disconnect')!({}).then((r) => r.value),
      cancelSignIn: () => handlers.get('magicrabbit-google-auth-cancel')!({}).then((r) => r.value),
    });
    const bridgeStatus = await bridgeDriver.verifyDriveAccess();
    assert.equal(bridgeStatus.ok, true);
    assert.equal(bridgeStatus.account?.email, 'winuser@gmail.com');

    // Disconnect wipes encrypted file and revokes token
    const discRes = await bridgeDriver.disconnect();
    assert.equal(discRes.ok, true);
    assert.equal(discRes.status, 'disconnected');
    assert.equal(fs.existsSync(sessionBin), false);
    assert.ok(revokedToken.includes('desktop-refresh-token'));
  } finally {
    if (prevClientId === undefined) delete process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID;
    else process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID = prevClientId;
    fs.rmSync(tempUserData, { recursive: true, force: true });
  }
});

test('Android native GoogleAuth driver and GoogleAuthManager manage full lifecycle and backup exclusion', async () => {
  let nativeConnected = false;

  const androidDriver = createAndroidGoogleAuthDriver({
    getStatus: async () =>
      nativeConnected
        ? {
            ok: true,
            platform: 'android-native',
            clientConfigured: true,
            status: 'connected',
            account: { email: 'android@gmail.com', displayName: 'Android User' },
            driveAccess: { verified: true, scopeSummary: 'drive.file (앱 전용 백업 파일 접근)' },
            lastError: null,
            needsReauth: false,
          }
        : {
            ok: true,
            platform: 'android-native',
            clientConfigured: true,
            status: 'disconnected',
            account: null,
            driveAccess: null,
            lastError: null,
            needsReauth: false,
          },
    signIn: async () => {
      nativeConnected = true;
      return {
        ok: true,
        platform: 'android-native',
        clientConfigured: true,
        status: 'connected',
        account: { email: 'android@gmail.com', displayName: 'Android User' },
        driveAccess: { verified: true, scopeSummary: 'drive.file (앱 전용 백업 파일 접근)' },
        lastError: null,
        needsReauth: false,
      };
    },
    verifyDriveAccess: async () => ({
      ok: true,
      platform: 'android-native',
      clientConfigured: true,
      status: 'connected',
      account: { email: 'android@gmail.com', displayName: 'Android User' },
      driveAccess: { verified: true, scopeSummary: 'drive.file (앱 전용 백업 파일 접근)' },
      lastError: null,
      needsReauth: false,
    }),
    disconnect: async () => {
      nativeConnected = false;
      return {
        ok: true,
        platform: 'android-native',
        clientConfigured: true,
        status: 'disconnected',
        account: null,
        driveAccess: null,
        lastError: null,
        needsReauth: false,
      };
    },
  });

  const manager = new GoogleAuthManager({ driver: androidDriver });
  const s1 = await manager.initialize();
  assert.equal(s1.status, 'disconnected');

  const signedIn = await manager.signIn();
  assert.equal(signedIn, true);
  assert.equal(manager.getState().status, 'connected');
  assert.equal(manager.getState().account?.email, 'android@gmail.com');

  const verified = await manager.verifyDriveAccess();
  assert.equal(verified, true);
  assert.equal(manager.getState().driveAccess?.verified, true);

  // Restart with persisted native state
  const restartedManager = new GoogleAuthManager({ driver: androidDriver });
  const s2 = await restartedManager.initialize();
  assert.equal(s2.status, 'connected');
  assert.equal(s2.account?.email, 'android@gmail.com');

  const disconnected = await restartedManager.disconnect();
  assert.equal(disconnected, true);
  assert.equal(restartedManager.getState().status, 'disconnected');
  assert.equal(restartedManager.getState().account, null);

  // Ensure Google auth/token/Firebase keys are always excluded from Local Backup JSON
  assert.equal(shouldExcludeLocalStorageKey('firebase:authUser:AIza123:[DEFAULT]'), true);
  assert.equal(shouldExcludeLocalStorageKey('google_oauth_token'), true);
  assert.equal(shouldExcludeLocalStorageKey('omnis_google_token'), true);
  assert.equal(shouldExcludeLocalStorageKey('omnis_theme'), false);
});

test('Android patchers register GoogleAuthPlugin, Credential Manager deps, and web client ID resource idempotently', () => {
  const sampleMainActivity = [
    'package com.cyberrabbit.os;',
    '',
    'import android.os.Bundle;',
    'import com.getcapacitor.BridgeActivity;',
    '',
    'public class MainActivity extends BridgeActivity {',
    '    @Override',
    '    public void onCreate(Bundle savedInstanceState) {',
    '        registerPlugin(LocalBackupPlugin.class);',
    '        super.onCreate(savedInstanceState);',
    '    }',
    '}',
  ].join('\n');

  const patchedJava = patchMainActivityJava(sampleMainActivity);
  assert.ok(patchedJava.includes('registerPlugin(LocalBackupPlugin.class);'));
  assert.ok(patchedJava.includes('registerPlugin(GoogleAuthPlugin.class);'));
  assert.equal(patchMainActivityJava(patchedJava), patchedJava);

  const sampleGradle = [
    'dependencies {',
    "    implementation fileTree(dir: 'libs', include: ['*.jar'])",
    '    implementation "androidx.appcompat:appcompat:$androidxAppCompatVersion"',
    '}',
  ].join('\n');

  const patchedGradle = patchAndroidBuildGradle(sampleGradle);
  assert.ok(patchedGradle.includes('com.google.android.gms:play-services-auth:21.3.0'));
  assert.ok(patchedGradle.includes('androidx.credentials:credentials:1.3.0'));
  assert.ok(patchedGradle.includes('androidx.credentials:credentials-play-services-auth:1.3.0'));
  assert.ok(patchedGradle.includes('com.google.android.libraries.identity.googleid:googleid:1.1.1'));
  assert.equal(patchAndroidBuildGradle(patchedGradle), patchedGradle);

  const xml = generateAndroidGoogleAuthResourcesXml('374362719845-test.apps.googleusercontent.com');
  assert.ok(xml.includes('name="cyberrabbit_google_web_client_id"'));
  assert.ok(xml.includes('374362719845-test.apps.googleusercontent.com'));
});

test('Windows Electron auto-return brings window to foreground, serves auto-close callback HTML, handles cancellation and refresh', async () => {
  const tempUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberrabbit-desktop-gauth-ux-'));
  const prevClientId = process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID;
  process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID = 'desktop-client-ux.apps.googleusercontent.com';

  const winEvents: string[] = [];
  let alwaysOnTop = false;
  const mockWindow = {
    isDestroyed: () => false,
    isMinimized: () => true,
    isVisible: () => false,
    isAlwaysOnTop: () => alwaysOnTop,
    restore: () => winEvents.push('restore'),
    show: () => winEvents.push('show'),
    moveTop: () => winEvents.push('moveTop'),
    focus: () => winEvents.push('focus'),
    setAlwaysOnTop: (flag: boolean, level?: string) => {
      alwaysOnTop = flag;
      winEvents.push(`alwaysOnTop:${flag}:${level || ''}`);
    },
  };

  // Verify Windows foreground focus pulse restores alwaysOnTop cleanly
  bringWindowToForeground(mockWindow, 'win32');
  assert.ok(winEvents.includes('restore'));
  assert.ok(winEvents.includes('show'));
  assert.ok(winEvents.includes('alwaysOnTop:true:screen-saver'));
  assert.ok(winEvents.includes('focus'));
  await new Promise((r) => setTimeout(r, 240));
  assert.equal(alwaysOnTop, false);

  // Verify token exchange diagnostic for Google Desktop client_secret error
  const secretErr = parseTokenExchangeError(400, {
    error: 'invalid_request',
    error_description: 'client_secret is missing.',
  });
  assert.equal(secretErr.errorCode, 'CLIENT_SECRET_REQUIRED');
  assert.match(secretErr.message, /GOOGLE_DESKTOP_OAUTH_CLIENT_SECRET/);

  let callbackHtml = '';
  let callbackStatus = 0;
  let callbackCacheControl = '';
  let simulateCancel = true;
  let callbackPromise: Promise<void> = Promise.resolve();

  const mockSafeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => Buffer.from(`enc:${Buffer.from(plain, 'utf8').toString('base64')}`, 'utf8'),
    decryptString: (buf: Buffer) => Buffer.from(buf.toString('utf8').slice(4), 'base64').toString('utf8'),
  };

  const mockShell = {
    openExternal: async (url: string) => {
      const parsed = new URL(url);
      const redirectUri = parsed.searchParams.get('redirect_uri')!;
      const state = parsed.searchParams.get('state')!;
      callbackPromise = new Promise<void>((resolve, reject) => {
        setTimeout(async () => {
          try {
            const target = simulateCancel
              ? `${redirectUri}?error=access_denied&state=${encodeURIComponent(state)}`
              : `${redirectUri}?code=ok-code&state=${encodeURIComponent(state)}`;
            const resp = await fetch(target);
            callbackStatus = resp.status;
            callbackCacheControl = resp.headers.get('cache-control') || '';
            callbackHtml = await resp.text();
            resolve();
          } catch (err) {
            reject(err);
          }
        }, 20);
      });
    },
  };

  let refreshCalled = false;
  const mockNet = {
    fetch: async (url: string, init?: any) => {
      const sUrl = String(url);
      if (sUrl === 'https://oauth2.googleapis.com/token') {
        const body = String(init?.body || '');
        if (body.includes('grant_type=refresh_token')) {
          refreshCalled = true;
          return new Response(
            JSON.stringify({ access_token: 'ya29.renewed', expires_in: 3600 }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            access_token: 'ya29.short-lived',
            refresh_token: '1//persisted-refresh',
            expires_in: 1, // expires immediately so restart triggers refresh_token
          }),
          { status: 200 }
        );
      }
      if (sUrl.includes('/drive/v3/about')) {
        return new Response(
          JSON.stringify({ user: { emailAddress: 'auto@gmail.com', displayName: 'Auto Return' } }),
          { status: 200 }
        );
      }
      if (sUrl.includes('/drive/v3/files')) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (sUrl.includes('/oauth2/v3/userinfo')) {
        return new Response(JSON.stringify({ email: 'auto@gmail.com', name: 'Auto Return' }), { status: 200 });
      }
      throw new Error(`Unexpected URL: ${sUrl}`);
    },
  };

  try {
    const auth = createDesktopGoogleAuth({
      app: { getPath: () => tempUserData },
      shell: mockShell,
      ipcMain: { handle: () => {} },
      safeStorage: mockSafeStorage,
      net: mockNet,
      getWindow: () => mockWindow,
      isAuthorized: () => true,
      platform: 'win32',
    });

    // 1. User cancels in browser -> callback HTML delivered cleanly, canceled=true
    const cancelRes = await auth.signIn();
    await callbackPromise;
    assert.equal(cancelRes.ok, false);
    assert.equal(cancelRes.canceled, true);
    assert.equal(cancelRes.errorCode, 'CANCELED');
    assert.equal(callbackStatus, 200);
    assert.ok(callbackHtml.includes('window.close()'));
    assert.match(callbackCacheControl, /no-store/);

    // 2. User completes login -> full HTML delivered + window focused + short-lived token stored
    simulateCancel = false;
    winEvents.length = 0;
    const okRes = await auth.signIn();
    await callbackPromise;
    assert.equal(okRes.ok, true);
    assert.equal(okRes.status, 'connected');
    assert.ok(callbackHtml.includes('Google 계정 연결 완료'));
    assert.ok(callbackHtml.includes('window.close()'));
    assert.ok(winEvents.includes('focus'));

    // 3. Restart after token expiry -> automatically refreshes using refresh_token
    const restarted = createDesktopGoogleAuth({
      app: { getPath: () => tempUserData },
      shell: mockShell,
      ipcMain: { handle: () => {} },
      safeStorage: mockSafeStorage,
      net: mockNet,
      getWindow: () => mockWindow,
      isAuthorized: () => true,
      platform: 'win32',
    });
    const statusAfterRestart = await restarted.getStatus({ verifyDrive: true });
    assert.equal(refreshCalled, true);
    assert.equal(statusAfterRestart.status, 'connected');
    assert.equal(statusAfterRestart.account?.email, 'auto@gmail.com');
  } finally {
    if (prevClientId === undefined) delete process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID;
    else process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID = prevClientId;
    fs.rmSync(tempUserData, { recursive: true, force: true });
  }
});

test('GoogleAuthManager distinguishes Android cancellation, auth failure, and app-return failure cleanly', async () => {
  let mode: 'cancel' | 'dev-error' | 'return-fail' = 'cancel';
  let cancelCalled = false;

  const driver = createAndroidGoogleAuthDriver({
    getStatus: async () => ({
      ok: true,
      platform: 'android-native',
      clientConfigured: true,
      status: 'disconnected',
      account: null,
      driveAccess: null,
      lastError: null,
      needsReauth: false,
    }),
    signIn: async () => {
      if (mode === 'cancel') {
        return {
          ok: false,
          canceled: true,
          errorCode: 'CANCELED',
          platform: 'android-native',
          clientConfigured: true,
          status: 'disconnected',
          account: null,
          driveAccess: null,
          lastError: 'Google 로그인이 취소되었어요.',
          needsReauth: false,
        };
      }
      if (mode === 'dev-error') {
        return {
          ok: false,
          canceled: false,
          errorCode: 'DEVELOPER_ERROR',
          platform: 'android-native',
          clientConfigured: true,
          status: 'error',
          account: null,
          driveAccess: null,
          lastError: 'SHA-1 불일치 (DEVELOPER_ERROR 10)',
          needsReauth: false,
        };
      }
      return {
        ok: false,
        canceled: false,
        returnFailed: true,
        errorCode: 'APP_RETURN_FAILED',
        platform: 'android-native',
        clientConfigured: true,
        status: 'error',
        account: null,
        driveAccess: null,
        lastError: 'Google 인증 화면에서 앱으로 정상 복귀하지 못했어요.',
        needsReauth: false,
      };
    },
    verifyDriveAccess: async () => ({
      ok: false,
      returnFailed: true,
      errorCode: 'APP_RETURN_FAILED',
      platform: 'android-native',
      clientConfigured: true,
      status: 'error',
      account: null,
      driveAccess: null,
      lastError: 'Drive 권한 승인 후 앱 복귀 실패',
      needsReauth: true,
    }),
    disconnect: async () => ({
      ok: true,
      platform: 'android-native',
      clientConfigured: true,
      status: 'disconnected',
      account: null,
      driveAccess: null,
      lastError: null,
      needsReauth: false,
    }),
    cancelSignIn: async () => {
      cancelCalled = true;
      return { canceled: true };
    },
  });

  const manager = new GoogleAuthManager({ driver });
  await manager.initialize();

  // 1. Cancellation -> notice, no error, returnFailed=false
  mode = 'cancel';
  assert.equal(await manager.signIn(), false);
  assert.equal(manager.getState().lastError, null);
  assert.equal(manager.getState().lastErrorCode, 'CANCELED');
  assert.equal(manager.getState().returnFailed, false);
  assert.match(manager.getState().lastNotice || '', /취소/);

  // 2. Auth failure -> error, DEVELOPER_ERROR, returnFailed=false
  mode = 'dev-error';
  assert.equal(await manager.signIn(), false);
  assert.equal(manager.getState().status, 'error');
  assert.equal(manager.getState().lastErrorCode, 'DEVELOPER_ERROR');
  assert.equal(manager.getState().returnFailed, false);

  // 3. App-return failure -> error, APP_RETURN_FAILED, returnFailed=true
  mode = 'return-fail';
  assert.equal(await manager.signIn(), false);
  assert.equal(manager.getState().status, 'error');
  assert.equal(manager.getState().lastErrorCode, 'APP_RETURN_FAILED');
  assert.equal(manager.getState().returnFailed, true);

  // 4. cancelSignIn delegates to Android native plugin
  await manager.cancelSignIn();
  assert.equal(cancelCalled, true);
});

function createMemoryVaultBackingStore() {
  const keys = new Map<string, EncryptedVaultKeyRecord>();
  const tokens = new Map<string, EncryptedVaultTokenRecord>();
  const store: VaultBackingStore = {
    getKey: async (id) => keys.get(id) ?? null,
    putKey: async (rec) => {
      keys.set(rec.id, rec);
    },
    deleteKey: async (id) => {
      keys.delete(id);
    },
    getToken: async (id) => tokens.get(id) ?? null,
    putToken: async (rec) => {
      tokens.set(rec.id, rec);
    },
    deleteToken: async (id) => {
      tokens.delete(id);
    },
    clearAll: async () => {
      keys.clear();
      tokens.clear();
    },
  };
  return { store, keys, tokens };
}

test('Encrypted IndexedDB token vault seals tokens with non-extractable AES-GCM-256 key, detects tampering, and expires cleanly', async () => {
  const { store, keys, tokens } = createMemoryVaultBackingStore();
  const vault = createGoogleAuthTokenVault({ backingStore: store });
  assert.equal(vault.isSupported(), true);

  const expiresAt = Date.now() + 45 * 60 * 1000;
  const saved = await vault.saveToken({
    platform: 'android-native',
    accessToken: 'ya29.super-secret-android-token',
    expiresAt,
    account: { email: 'rabbit@gmail.com', displayName: 'Cyber Rabbit' },
    driveAccess: { verified: true, scopeSummary: 'drive.file (앱 전용 백업 파일 접근)' },
    savedAt: new Date().toISOString(),
  });
  assert.equal(saved, true);

  // Verify CryptoKey is strictly non-extractable
  const masterKeyRec = [...keys.values()][0];
  assert.ok(masterKeyRec);
  assert.equal(masterKeyRec.key.extractable, false);
  await assert.rejects(() => globalThis.crypto.subtle.exportKey('raw', masterKeyRec.key));

  // Verify persisted record contains ciphertext only (no plaintext token or email)
  const storedCipherRec = tokens.get('google_auth_token:android-native')!;
  assert.ok(storedCipherRec);
  assert.equal(storedCipherRec.algorithm, 'AES-GCM');
  assert.equal(storedCipherRec.iv.byteLength, 12);
  const cipherAsText = Buffer.from(storedCipherRec.ciphertext).toString('utf8');
  assert.equal(cipherAsText.includes('ya29.super-secret-android-token'), false);
  assert.equal(cipherAsText.includes('rabbit@gmail.com'), false);

  // Simulate app restart with a fresh vault instance backed by the same persisted store
  const restartedVault = createGoogleAuthTokenVault({ backingStore: store });
  const restored = await restartedVault.readToken('android-native');
  assert.equal(restored.status, 'valid');
  assert.equal(restored.payload?.accessToken, 'ya29.super-secret-android-token');
  assert.equal(restored.payload?.account.email, 'rabbit@gmail.com');

  // Reading past expiry strips token and deletes stale ciphertext automatically
  const expiredRead = await restartedVault.readToken('android-native', expiresAt + 1000);
  assert.equal(expiredRead.status, 'expired');
  assert.equal(expiredRead.payload?.accessToken, '');
  assert.equal(tokens.has('google_auth_token:android-native'), false);

  // Save again and tamper 1 byte -> AES-GCM authentication tag must reject & auto-wipe
  await restartedVault.saveToken({
    platform: 'windows-electron',
    accessToken: 'ya29.win-token',
    expiresAt,
    account: { email: 'win@gmail.com', displayName: 'Win Rabbit' },
    driveAccess: { verified: true, scopeSummary: 'drive.file (앱 전용 백업 파일 접근)' },
    savedAt: new Date().toISOString(),
  });
  const winCipherRec = tokens.get('google_auth_token:windows-electron')!;
  winCipherRec.ciphertext[0] ^= 0xff;
  const tampered = await restartedVault.readToken('windows-electron');
  assert.equal(tampered.status, 'corrupted');
  assert.equal(tampered.payload, null);
  assert.equal(tokens.has('google_auth_token:windows-electron'), false);

  // wipeAll clears both keys and tokens
  await restartedVault.wipeAll();
  assert.equal(keys.size, 0);
  assert.equal(tokens.size, 0);
});

test('Windows Electron and Android drivers persist encrypted IndexedDB tokens, strip raw tokens from UI state, hydrate on restart, and wipe on disconnect', async () => {
  const { store, keys, tokens } = createMemoryVaultBackingStore();
  const vault = createGoogleAuthTokenVault({ backingStore: store });
  const futureExp = Date.now() + 50 * 60 * 1000;

  // --- Android native flow ---
  let androidPlayServicesOffline = false;
  let hydratedAndroidToken: { accessToken: string; expiresAt: number } | null = null;
  let driveStatus = 200;

  const mockFetch: typeof fetch = async (input: any) => {
    const url = String(input);
    if (driveStatus !== 200) {
      return new Response(JSON.stringify({ error: { message: 'Invalid Credentials' } }), { status: driveStatus });
    }
    if (url.includes('/drive/v3/about')) {
      return new Response(
        JSON.stringify({ user: { emailAddress: 'droid@gmail.com', displayName: 'Droid Rabbit' } }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ files: [] }), { status: 200 });
  };

  const androidDriver = createAndroidGoogleAuthDriver(
    {
      signIn: async () => ({
        ok: true,
        platform: 'android-native',
        clientConfigured: true,
        status: 'connected',
        account: { email: 'droid@gmail.com', displayName: 'Droid Rabbit' },
        driveAccess: { verified: true, scopeSummary: 'drive.file (앱 전용 백업 파일 접근)' },
        lastError: null,
        needsReauth: false,
        vaultToken: { accessToken: 'ya29.android-vault-token', expiresAt: futureExp },
      }),
      getStatus: async () =>
        androidPlayServicesOffline
          ? {
              ok: true,
              platform: 'android-native',
              clientConfigured: true,
              status: 'reauth-required',
              account: { email: 'droid@gmail.com', displayName: 'Droid Rabbit' },
              driveAccess: null,
              lastError: 'Google Play 서비스를 확인할 수 없어 재인증이 필요해요.',
              needsReauth: true,
              errorCode: 'PLAY_SERVICES_UNAVAILABLE',
            }
          : {
              ok: true,
              platform: 'android-native',
              clientConfigured: true,
              status: 'connected',
              account: { email: 'droid@gmail.com', displayName: 'Droid Rabbit' },
              driveAccess: { verified: true, scopeSummary: 'drive.file (앱 전용 백업 파일 접근)' },
              lastError: null,
              needsReauth: false,
              vaultToken: { accessToken: 'ya29.android-vault-token', expiresAt: futureExp },
            },
      verifyDriveAccess: async () => ({
        ok: true,
        platform: 'android-native',
        clientConfigured: true,
        status: 'connected',
        account: { email: 'droid@gmail.com', displayName: 'Droid Rabbit' },
        driveAccess: { verified: true, scopeSummary: 'drive.file (앱 전용 백업 파일 접근)' },
        lastError: null,
        needsReauth: false,
        vaultToken: { accessToken: 'ya29.android-vault-token', expiresAt: futureExp },
      }),
      disconnect: async () => ({
        ok: true,
        platform: 'android-native',
        clientConfigured: true,
        status: 'disconnected',
        account: null,
        driveAccess: null,
        lastError: null,
        needsReauth: false,
      }),
      hydrateToken: async (tok) => {
        hydratedAndroidToken = tok;
        return { hydrated: true };
      },
    },
    { vault, fetchFn: mockFetch }
  );

  // 1. Sign in seals token in encrypted vault and strips vaultToken from public UI snapshot
  const signInRes = await androidDriver.signIn();
  assert.equal(signInRes.ok, true);
  assert.equal('vaultToken' in signInRes, false);
  assert.equal(tokens.has('google_auth_token:android-native'), true);

  // 2. Restart while Play Services is transiently unavailable -> restores from encrypted IndexedDB & hydrates native memory
  androidPlayServicesOffline = true;
  const restoredStatus = await androidDriver.getStatus({ verifyDrive: true });
  assert.equal(restoredStatus.status, 'connected');
  assert.equal(restoredStatus.account?.email, 'droid@gmail.com');
  assert.equal(restoredStatus.driveAccess?.verified, true);
  assert.equal(hydratedAndroidToken?.accessToken, 'ya29.android-vault-token');

  // 3. If Drive API returns 401 on restored token -> wipes vault token and marks reauth-required
  driveStatus = 401;
  const expiredDriveCheck = await androidDriver.getStatus({ verifyDrive: true });
  assert.equal(expiredDriveCheck.status, 'reauth-required');
  assert.equal(expiredDriveCheck.needsReauth, true);
  assert.equal(tokens.has('google_auth_token:android-native'), false);

  // --- Windows Electron flow ---
  driveStatus = 200;
  let electronOffline = false;
  const electronDriver = createElectronGoogleAuthDriver(
    {
      signIn: async () => ({
        ok: true,
        platform: 'windows-electron',
        clientConfigured: true,
        status: 'connected',
        account: { email: 'win@gmail.com', displayName: 'Win Rabbit' },
        driveAccess: { verified: true, scopeSummary: 'drive.file (앱 전용 백업 파일 접근)' },
        lastError: null,
        needsReauth: false,
        vaultToken: { accessToken: 'ya29.win-vault-token', expiresAt: futureExp },
      }),
      getStatus: async () =>
        electronOffline
          ? {
              platform: 'windows-electron',
              clientConfigured: true,
              status: 'reauth-required',
              account: { email: 'win@gmail.com', displayName: 'Win Rabbit' },
              driveAccess: null,
              lastError: '네트워크 오류',
              needsReauth: true,
              errorCode: 'NETWORK_ERROR',
            }
          : {
              platform: 'windows-electron',
              clientConfigured: true,
              status: 'connected',
              account: { email: 'win@gmail.com', displayName: 'Win Rabbit' },
              driveAccess: { verified: true, scopeSummary: 'drive.file (앱 전용 백업 파일 접근)' },
              lastError: null,
              needsReauth: false,
              vaultToken: { accessToken: 'ya29.win-vault-token', expiresAt: futureExp },
            },
      verifyDriveAccess: async () => ({
        ok: true,
        platform: 'windows-electron',
        clientConfigured: true,
        status: 'connected',
        account: { email: 'win@gmail.com', displayName: 'Win Rabbit' },
        driveAccess: { verified: true, scopeSummary: 'drive.file (앱 전용 백업 파일 접근)' },
        lastError: null,
        needsReauth: false,
        vaultToken: { accessToken: 'ya29.win-vault-token', expiresAt: futureExp },
      }),
      disconnect: async () => ({
        ok: true,
        platform: 'windows-electron',
        clientConfigured: true,
        status: 'disconnected',
        account: null,
        driveAccess: null,
        lastError: null,
        needsReauth: false,
      }),
      cancelSignIn: async () => ({ canceled: true }),
    },
    { vault, fetchFn: mockFetch }
  );

  const winSignIn = await electronDriver.signIn();
  assert.equal(winSignIn.ok, true);
  assert.equal('vaultToken' in winSignIn, false);
  assert.equal(tokens.has('google_auth_token:windows-electron'), true);

  electronOffline = true;
  const winRestored = await electronDriver.getStatus({ verifyDrive: false });
  assert.equal(winRestored.status, 'connected');
  assert.equal(winRestored.account?.email, 'win@gmail.com');

  // 4. Disconnect wipes encrypted IndexedDB vault (keys & tokens)
  await electronDriver.disconnect();
  assert.equal(keys.size, 0);
  assert.equal(tokens.size, 0);
});

test('Windows Electron OAuth config reads userData JSON, strips quotes, broadcasts state without tokens, and blocks web fallback in Electron', async () => {
  const prevDesktopId = process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID;
  const prevDriveId = process.env.GOOGLE_DRIVE_CLIENT_ID;
  const prevViteId = process.env.VITE_GOOGLE_DRIVE_CLIENT_ID;
  const prevOAuthId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const prevSecret = process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_SECRET;
  const prevWindow = (globalThis as any).window;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberrabbit-win-oauth-cfg-'));

  try {
    delete process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID;
    delete process.env.GOOGLE_DRIVE_CLIENT_ID;
    delete process.env.VITE_GOOGLE_DRIVE_CLIENT_ID;
    delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    delete process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_SECRET;

    // 1. Quotes around env var are stripped cleanly
    process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID = '  "quoted-desktop-client.apps.googleusercontent.com"  ';
    const quotedCfg = resolveDesktopOAuthConfig(tmpDir);
    assert.equal(quotedCfg.configured, true);
    assert.equal(quotedCfg.clientId, 'quoted-desktop-client.apps.googleusercontent.com');

    // 2. Falls back to userData/google-oauth-config.json when env vars are unset (never reads clientSecret from file)
    delete process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID;
    fs.writeFileSync(
      path.join(tmpDir, 'google-oauth-config.json'),
      JSON.stringify({
        desktopClientId: 'userdata-desktop-client.apps.googleusercontent.com',
        clientSecret: 'should-never-be-read-from-json',
      }),
      'utf8'
    );
    const fileCfg = resolveDesktopOAuthConfig(tmpDir);
    assert.equal(fileCfg.configured, true);
    assert.equal(fileCfg.clientId, 'userdata-desktop-client.apps.googleusercontent.com');
    assert.equal(fileCfg.clientSecret, '');

    // 3. Loopback signIn opens Google auth URL in system browser and broadcasts sanitized state (no vaultToken)
    const broadcasted: Array<{ channel: string; payload: any }> = [];
    let openedUrl = '';
    let callbackPromise: Promise<Response> | null = null;
    const handlers = new Map<string, (...args: any[]) => any>();

    const auth = createDesktopGoogleAuth({
      app: { getPath: () => tmpDir },
      shell: {
        openExternal: async (url: string) => {
          openedUrl = url;
          const parsed = new URL(url);
          const redirectUri = parsed.searchParams.get('redirect_uri')!;
          const state = parsed.searchParams.get('state')!;
          callbackPromise = fetch(`${redirectUri}?code=test-auth-code&state=${encodeURIComponent(state)}`);
        },
      },
      ipcMain: {
        handle: (channel: string, fn: any) => handlers.set(channel, fn),
      },
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (s: string) => Buffer.from(s, 'utf8'),
        decryptString: (b: Buffer) => b.toString('utf8'),
      },
      net: {
        fetch: async (url: string) => {
          if (url.includes('oauth2.googleapis.com/token')) {
            return new Response(
              JSON.stringify({ access_token: 'ya29.win-broadcast-token', refresh_token: '1//win-rt', expires_in: 3600 }),
              { status: 200 }
            );
          }
          if (url.includes('/drive/v3/about')) {
            return new Response(
              JSON.stringify({ user: { emailAddress: 'win-user@gmail.com', displayName: 'Win User' } }),
              { status: 200 }
            );
          }
          if (url.includes('/drive/v3/files')) {
            return new Response(JSON.stringify({ files: [] }), { status: 200 });
          }
          return new Response(JSON.stringify({ email: 'win-user@gmail.com', name: 'Win User' }), { status: 200 });
        },
      },
      getWindow: () => ({
        isDestroyed: () => false,
        isMinimized: () => false,
        isVisible: () => true,
        moveTop: () => {},
        focus: () => {},
        webContents: {
          send: (channel: string, payload: any) => broadcasted.push({ channel, payload }),
        },
      }),
      isAuthorized: () => true,
      platform: 'win32',
    });

    const signInResult = await auth.signIn();
    if (callbackPromise) await callbackPromise;

    assert.equal(signInResult.ok, true);
    assert.equal(signInResult.status, 'connected');
    assert.equal(openedUrl.startsWith('https://accounts.google.com/o/oauth2/v2/auth?'), true);
    assert.equal(new URL(openedUrl).searchParams.get('client_id'), 'userdata-desktop-client.apps.googleusercontent.com');
    assert.equal(broadcasted.length, 1);
    assert.equal(broadcasted[0].channel, 'magicrabbit-google-auth-state-changed');
    assert.equal(broadcasted[0].payload.status, 'connected');
    assert.equal('vaultToken' in broadcasted[0].payload, false);

    await auth.disconnect();
    assert.equal(broadcasted.length, 2);
    assert.equal(broadcasted[1].payload.status, 'disconnected');

    // 4. Inside Electron without googleAuth bridge, detectGoogleAuthDriver MUST NOT fall back to web-firebase popup
    (globalThis as any).window = {
      cyberRabbitDesktop: { isDesktop: true, platform: 'win32', version: '1.0.1' },
    };
    const unavailableDriver = detectGoogleAuthDriver();
    assert.equal(unavailableDriver.kind, 'windows-electron');
    const unavailableStatus = await unavailableDriver.getStatus();
    assert.equal(unavailableStatus.status, 'error');
    assert.equal(unavailableStatus.clientConfigured, false);
    assert.ok(unavailableStatus.lastError);
  } finally {
    if (prevWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = prevWindow;
    if (prevDesktopId === undefined) delete process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID;
    else process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID = prevDesktopId;
    if (prevDriveId === undefined) delete process.env.GOOGLE_DRIVE_CLIENT_ID;
    else process.env.GOOGLE_DRIVE_CLIENT_ID = prevDriveId;
    if (prevViteId === undefined) delete process.env.VITE_GOOGLE_DRIVE_CLIENT_ID;
    else process.env.VITE_GOOGLE_DRIVE_CLIENT_ID = prevViteId;
    if (prevOAuthId === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    else process.env.GOOGLE_OAUTH_CLIENT_ID = prevOAuthId;
    if (prevSecret === undefined) delete process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_SECRET;
    else process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_SECRET = prevSecret;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Android GoogleAuthPlugin prevents double AuthorizationClient launch, inspects RESULT_CANCELED intents, and filters false CredentialManager cancellations', () => {
  const javaSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'android-native/GoogleAuthPlugin.java'),
    'utf8'
  );

  // 1. CredentialManager onResult must return immediately after launching Drive auth with selected account
  // so it never falls through to launch a second conflicting AuthorizationClient request.
  const onResultMatch = javaSrc.match(
    /public void onResult\(@NonNull GetCredentialResponse response\)[\s\S]*?public void onError\(/
  );
  assert.ok(onResultMatch, 'Expected CredentialManager onResult block');
  const onResultBody = onResultMatch[0];
  assert.match(
    onResultBody,
    /launchDriveAuthorizationStep\(call,\s*attemptId,\s*email,\s*hint,\s*true\);\s*return;/
  );

  // 2. Single-launch guards prevent duplicate authorize() or authLauncher.launch() calls per sign-in attempt
  assert.ok(javaSrc.includes('private boolean driveAuthStarted = false;'));
  assert.ok(javaSrc.includes('private boolean resolutionLaunched = false;'));
  assert.match(javaSrc, /if\s*\(pendingAuthCall != call \|\| activeAuthAttemptId != attemptId \|\| driveAuthStarted\)/);
  assert.match(javaSrc, /if\s*\(pendingAuthCall != call \|\| activeAuthAttemptId != attemptId \|\| resolutionLaunched\)/);

  // 3. handleAuthResolutionResult must unpack Intent data via getAuthorizationResultFromIntent(data)
  // BEFORE falling back to RESULT_CANCELED cancellation handling.
  const handleResMatch = javaSrc.match(
    /private void handleAuthResolutionResult\(ActivityResult result\)[\s\S]*?private void launchDriveAuthorizationStep\(/
  );
  assert.ok(handleResMatch, 'Expected handleAuthResolutionResult method');
  const handleResBody = handleResMatch[0];
  const inspectDataIdx = handleResBody.indexOf('getAuthorizationResultFromIntent(data)');
  const fallbackCancelIdx = handleResBody.indexOf('if (result.getResultCode() == Activity.RESULT_CANCELED)');
  assert.ok(inspectDataIdx > 0, 'Must call getAuthorizationResultFromIntent(data)');
  assert.ok(fallbackCancelIdx > inspectDataIdx, 'Must inspect Intent data before treating RESULT_CANCELED as user cancel');

  // 4. CredentialManager onError must filter Play Services internal reauth/blocked/developer errors
  // wrapped inside GetCredentialCancellationException and fall back to AuthorizationClient.
  assert.ok(javaSrc.includes('isExplicitUserCredentialCancellation(e)'));
  assert.ok(javaSrc.includes('lower.contains("reauth")'));
  assert.ok(javaSrc.includes('STATUS_SIGN_IN_FAILED = 12500'));
});



