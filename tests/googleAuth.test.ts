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
  GOOGLE_DRIVE_SCOPES,
} from '../src/utils/googleAuthPlatform.ts';
import { GoogleAuthManager } from '../src/utils/googleAuthManager.ts';
import { shouldExcludeLocalStorageKey } from '../src/utils/localBackupSchema.ts';
import {
  patchAndroidBuildGradle,
  patchMainActivityJava,
} from '../scripts/configure-android-manifest.mjs';

const require = createRequire(import.meta.url);
const { createDesktopGoogleAuth } = require('../desktop/googleAuth.cjs');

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

test('Android patchers register GoogleAuthPlugin and play-services-auth idempotently', () => {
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
  assert.ok(patchedGradle.includes("com.google.android.gms:play-services-auth:21.3.0"));
  assert.equal(patchAndroidBuildGradle(patchedGradle), patchedGradle);
});
