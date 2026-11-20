import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TABLET_APP_PRESETS,
  classifyShortcutTarget,
  findMatchingTabletPreset,
  isValidShortcutTarget,
  launchTabletOrPcShortcut,
} from '../src/utils/tabletAppLauncher';
import {
  patchAndroidManifestContent,
  patchMainActivityForSocialLogin,
} from '../scripts/configure-android-manifest.mjs';

test('TABLET_APP_PRESETS includes Cyber Diary and essential Android tablet presets', () => {
  const pkgSet = new Set(TABLET_APP_PRESETS.map((p) => p.packageName));
  assert.ok(pkgSet.has('com.cyberrabbit.diary'), 'Cyber Diary preset must exist');
  assert.ok(pkgSet.has('com.android.chrome'), 'Chrome preset must exist');
  assert.ok(pkgSet.has('com.google.android.youtube'), 'YouTube preset must exist');
  assert.ok(pkgSet.has('com.kakao.talk'), 'KakaoTalk preset must exist');
  assert.ok(pkgSet.has('com.sec.android.gallery3d'), 'Gallery preset must exist');
  assert.ok(pkgSet.has('com.android.settings'), 'Settings preset must exist');
  assert.ok(pkgSet.has('com.google.android.calendar'), 'Calendar preset must exist');
});

test('classifyShortcutTarget handles package names, Play Store URLs, deep links, OS targets, and invalid inputs', () => {
  assert.deepEqual(classifyShortcutTarget('com.cyberrabbit.diary'), {
    kind: 'android-package',
    packageName: 'com.cyberrabbit.diary',
    raw: 'com.cyberrabbit.diary',
  });

  assert.deepEqual(classifyShortcutTarget('custom.vendor.app_01'), {
    kind: 'android-package',
    packageName: 'custom.vendor.app_01',
    raw: 'custom.vendor.app_01',
  });

  assert.deepEqual(
    classifyShortcutTarget('https://play.google.com/store/apps/details?id=com.kakao.talk'),
    {
      kind: 'android-package',
      packageName: 'com.kakao.talk',
      raw: 'https://play.google.com/store/apps/details?id=com.kakao.talk',
    }
  );

  assert.deepEqual(classifyShortcutTarget('cyberdiary://open/today'), {
    kind: 'deep-link',
    url: 'cyberdiary://open/today',
    scheme: 'cyberdiary',
  });

  assert.deepEqual(classifyShortcutTarget('https://ai.studio'), {
    kind: 'web-url',
    url: 'https://ai.studio',
  });

  assert.deepEqual(classifyShortcutTarget('subboard'), {
    kind: 'os-internal',
    target: 'subboard',
  });

  assert.equal(isValidShortcutTarget('google.com'), false);
  assert.equal(isValidShortcutTarget('javascript:alert(1)'), false);
  assert.equal(findMatchingTabletPreset('com.cyberrabbit.diary')?.label, '사이버 다이어리');
});

test('launchTabletOrPcShortcut launches via Capacitor AppLauncher on native Android and falls back across OEM system packages', async () => {
  const calls: string[] = [];
  const mockLauncher = {
    canOpenUrl: async ({ url }: { url: string }) => {
      calls.push(`can:${url}`);
      // Simulate non-Samsung tablet where Google Photos is installed instead of Samsung Gallery
      return { value: url === 'com.google.android.apps.photos' || url === 'com.cyberrabbit.diary' };
    },
    openUrl: async ({ url }: { url: string }) => {
      calls.push(`open:${url}`);
      return { completed: url === 'com.google.android.apps.photos' || url === 'com.cyberrabbit.diary' };
    },
  };

  const diaryRes = await launchTabletOrPcShortcut({
    name: '사이버 다이어리',
    target: 'com.cyberrabbit.diary',
    onOpenInternalShortcut: () => {},
    isNativeAndroid: true,
    launcher: mockLauncher,
  });
  assert.equal(diaryRes.ok, true);
  assert.equal(diaryRes.mode, 'native-launched');
  assert.ok(calls.includes('open:com.cyberrabbit.diary'));

  const galleryRes = await launchTabletOrPcShortcut({
    name: '갤러리',
    target: 'com.sec.android.gallery3d',
    onOpenInternalShortcut: () => {},
    isNativeAndroid: true,
    launcher: mockLauncher,
  });
  assert.equal(galleryRes.ok, true);
  assert.equal(galleryRes.mode, 'native-launched');
  assert.ok(calls.includes('open:com.google.android.apps.photos'));
});

test('launchTabletOrPcShortcut blocks native app launch on web browser with a clear guidance message', async () => {
  let launcherCalled = false;
  let webOpened = false;

  const res = await launchTabletOrPcShortcut({
    name: '사이버 다이어리',
    target: 'com.cyberrabbit.diary',
    onOpenInternalShortcut: () => {},
    isNativeAndroid: false,
    launcher: {
      canOpenUrl: async () => {
        launcherCalled = true;
        return { value: true };
      },
      openUrl: async () => {
        launcherCalled = true;
        return { completed: true };
      },
    },
    openWebLink: () => {
      webOpened = true;
    },
  });

  assert.equal(res.ok, false);
  assert.equal(res.mode, 'web-blocked');
  assert.equal(launcherCalled, false);
  assert.equal(webOpened, false);
  assert.match(res.message || '', /웹 브라우저 환경/);
  assert.match(res.message || '', /com\.cyberrabbit\.diary/);
});

test('patchAndroidManifestContent injects QUERY_ALL_PACKAGES, <queries>, and safe MainActivity attributes idempotently', () => {
  const sampleManifest = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:label="Cyber Rabbit OS">
        <activity
            android:configChanges="orientation|keyboardHidden|screenSize"
            android:name=".MainActivity"
            android:label="@string/title_activity_main"
            android:launchMode="singleInstance"
            android:noHistory="true"
            android:clearTaskOnLaunch="true"
            android:exported="false">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
    <uses-permission android:name="android.permission.INTERNET" />
</manifest>
`;

  const once = patchAndroidManifestContent(sampleManifest);
  assert.match(once, /xmlns:tools="http:\/\/schemas\.android\.com\/tools"/);
  assert.match(once, /android\.permission\.QUERY_ALL_PACKAGES/);
  assert.match(once, /<queries>/);
  assert.match(once, /android\.intent\.category\.LAUNCHER/);
  assert.match(once, /<package android:name="com\.cyberrabbit\.diary" \/>/);
  assert.match(once, /android:launchMode="singleTask"/);
  assert.match(once, /android:exported="true"/);
  assert.match(once, /android:alwaysRetainTaskState="true"/);
  assert.match(once, /android:configChanges="[^"]*smallestScreenSize[^"]*density\|fontScale"/);
  assert.doesNotMatch(once, /android:noHistory=/);
  assert.doesNotMatch(once, /android:clearTaskOnLaunch=/);
  assert.doesNotMatch(once, /android:launchMode="singleInstance"/);

  const twice = patchAndroidManifestContent(once);
  assert.equal(twice, once, 'Manifest patching must be strictly idempotent');
});

test('patchMainActivityForSocialLogin adds ModifiedMainActivityForSocialLoginPlugin and Drive scope intent callback idempotently', () => {
  const defaultMainActivity = `package com.cyberrabbit.os;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {}
`;

  const once = patchMainActivityForSocialLogin(defaultMainActivity);
  assert.match(once, /^package com\.cyberrabbit\.os;/);
  assert.match(once, /implements ModifiedMainActivityForSocialLoginPlugin/);
  assert.match(once, /GoogleProvider\.REQUEST_AUTHORIZE_GOOGLE_MIN/);
  assert.match(once, /GoogleProvider\.REQUEST_AUTHORIZE_GOOGLE_MAX/);
  assert.match(once, /\(\(SocialLoginPlugin\) plugin\)\.handleGoogleLoginIntent\(requestCode, data\);/);
  assert.match(once, /IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin\(\)/);
  assert.match(once, /CookieManager\.getInstance\(\)\.setAcceptCookie\(true\)/);
  assert.match(once, /CookieManager\.getInstance\(\)\.setAcceptThirdPartyCookies\(/);
  assert.match(once, /CookieManager\.getInstance\(\)\.flush\(\)/);

  const twice = patchMainActivityForSocialLogin(once);
  assert.equal(twice, once, 'MainActivity patching must be strictly idempotent');
});
