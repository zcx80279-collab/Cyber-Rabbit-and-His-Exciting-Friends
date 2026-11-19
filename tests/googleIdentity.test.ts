import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  consumeConvenienceDriveRedirectFlag,
  consumeRedirectFeedback,
  getGoogleAuthMode,
  GOOGLE_DRIVE_SCOPES,
  isEmbeddedInIframe,
  shouldUseRedirectAuth,
} from '../src/utils/googleIdentity.ts';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('googleIdentity separates web popup auth from Android redirect auth without spawning duplicate OS windows', async () => {
  const identitySource = await fs.readFile(path.join(rootDir, 'src/utils/googleIdentity.ts'), 'utf8');
  const panelSource = await fs.readFile(path.join(rootDir, 'src/components/GoogleDriveBackupPanelV4.tsx'), 'utf8');
  const desktopAuthSource = await fs.readFile(path.join(rootDir, 'src/desktopGoogleAuth.ts'), 'utf8');

  assert.match(identitySource, /signInWithPopup/);
  assert.match(identitySource, /signInWithRedirect/);
  assert.match(identitySource, /getRedirectResult/);
  assert.doesNotMatch(identitySource, /Google sign-in failed:/);
  assert.doesNotMatch(identitySource, /getTopLevelGoogleAuthHref/);

  assert.doesNotMatch(panelSource, /target="_blank"/);
  assert.doesNotMatch(panelSource, /getTopLevelGoogleAuthHref/);

  assert.match(desktopAuthSource, /signInWithRedirect/);
  assert.match(desktopAuthSource, /getRedirectResult/);
  assert.doesNotMatch(desktopAuthSource, /signInWithPopup/);

  assert.deepEqual([...GOOGLE_DRIVE_SCOPES], [
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/drive.appdata',
    'https://www.googleapis.com/auth/drive.readonly',
  ]);
});

test('googleIdentity auth mode distinguishes web preview/desktop, Android app, and Electron bridge', () => {
  assert.equal(isEmbeddedInIframe(), false);
  assert.equal(shouldUseRedirectAuth(), false);
  assert.equal(getGoogleAuthMode(), 'popup');
  assert.equal(consumeConvenienceDriveRedirectFlag(), false);
  assert.deepEqual(consumeRedirectFeedback(), {error: null, successNotice: null});

  const prevWindow = (globalThis as any).window;
  const prevDocument = (globalThis as any).document;
  try {
    // Web preview iframe -> popup in original window
    (globalThis as any).window = { self: {}, top: {} };
    (globalThis as any).document = { documentElement: { dataset: {} } };
    assert.equal(isEmbeddedInIframe(), true);
    assert.equal(getGoogleAuthMode(), 'popup');

    // Android Capacitor app -> in-place redirect
    (globalThis as any).window = {
      self: null,
      top: null,
      Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
    };
    (globalThis as any).window.self = (globalThis as any).window;
    (globalThis as any).window.top = (globalThis as any).window;
    assert.equal(shouldUseRedirectAuth(), true);
    assert.equal(getGoogleAuthMode(), 'redirect');

    // Desktop Electron bridge -> desktop-bridge
    (globalThis as any).window = {
      self: null,
      top: null,
      cyberRabbitGoogle: { signIn: async () => ({ idToken: null, accessToken: '' }), cancel: async () => true },
    };
    (globalThis as any).window.self = (globalThis as any).window;
    (globalThis as any).window.top = (globalThis as any).window;
    assert.equal(getGoogleAuthMode(), 'desktop-bridge');
  } finally {
    if (prevWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = prevWindow;
    if (prevDocument === undefined) delete (globalThis as any).document;
    else (globalThis as any).document = prevDocument;
  }
});

test('capacitor.config.json allows in-app Google OAuth redirect domains for Android APK', async () => {
  const raw = await fs.readFile(path.join(rootDir, 'capacitor.config.json'), 'utf8');
  const config = JSON.parse(raw);
  assert.equal(config.appId, 'com.cyberrabbit.os');
  assert.equal(config.webDir, 'dist');
  assert.ok(config.server?.allowNavigation?.includes('gen-lang-client-0421684601.firebaseapp.com'));
  assert.ok(config.server?.allowNavigation?.includes('accounts.google.com'));
  assert.ok(typeof config.android?.overrideUserAgent === 'string' && !config.android.overrideUserAgent.includes('; wv)'));
});
