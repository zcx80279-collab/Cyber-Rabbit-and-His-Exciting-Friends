import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  consumeConvenienceDriveRedirectFlag,
  consumeRedirectFeedback,
  getTopLevelGoogleAuthHref,
  GOOGLE_DRIVE_SCOPES,
  isEmbeddedInIframe,
} from '../src/utils/googleIdentity.ts';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('googleIdentity uses redirect auth instead of popup auth', async () => {
  const identitySource = await fs.readFile(path.join(rootDir, 'src/utils/googleIdentity.ts'), 'utf8');
  const desktopAuthSource = await fs.readFile(path.join(rootDir, 'src/desktopGoogleAuth.ts'), 'utf8');

  assert.match(identitySource, /signInWithRedirect/);
  assert.match(identitySource, /getRedirectResult/);
  assert.doesNotMatch(identitySource, /signInWithPopup/);
  assert.doesNotMatch(identitySource, /Google sign-in failed:/);
  assert.match(identitySource, /requiresTopLevel/);

  assert.match(desktopAuthSource, /signInWithRedirect/);
  assert.match(desktopAuthSource, /getRedirectResult/);
  assert.doesNotMatch(desktopAuthSource, /signInWithPopup/);

  assert.deepEqual([...GOOGLE_DRIVE_SCOPES], [
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/drive.appdata',
    'https://www.googleapis.com/auth/drive.readonly',
  ]);
});

test('googleIdentity helper defaults safely in non-browser environment', () => {
  assert.equal(isEmbeddedInIframe(), false);
  assert.equal(getTopLevelGoogleAuthHref('settings'), '#');
  assert.equal(getTopLevelGoogleAuthHref('convenience'), '#');
  assert.equal(consumeConvenienceDriveRedirectFlag(), false);
  assert.deepEqual(consumeRedirectFeedback(), {error: null, successNotice: null});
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
