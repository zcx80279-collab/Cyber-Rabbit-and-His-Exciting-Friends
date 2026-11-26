import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareVersions,
  detectUpdatePlatform,
  extractVersionTuple,
  GITHUB_REPO,
  normalizeVersionString,
  OS_ANDROID_TAG_PREFIX,
  OS_WINDOWS_TAG_PREFIX,
  parseGitHubReleasePayload,
  pickLatestOsRelease,
  selectAssetForPlatform,
} from '../src/utils/appUpdater.ts';

test('extractVersionTuple and normalizeVersionString parse desktop-v tags and standard semver', () => {
  assert.deepEqual(extractVersionTuple('desktop-v1.0.15'), [1, 0, 15]);
  assert.deepEqual(extractVersionTuple('v2.3.4'), [2, 3, 4]);
  assert.deepEqual(extractVersionTuple('1.2'), [1, 2, 0]);
  assert.equal(normalizeVersionString('desktop-v1.0.15'), '1.0.15');
  assert.equal(normalizeVersionString('v1.0.2'), '1.0.2');
});

test('compareVersions compares major, minor, and patch accurately', () => {
  assert.equal(compareVersions('desktop-v1.0.15', '1.0.1'), 1);
  assert.equal(compareVersions('v1.1.0', '1.0.99'), 1);
  assert.equal(compareVersions('1.0.1', 'v1.0.1'), 0);
  assert.equal(compareVersions('1.0.0', '1.0.1'), -1);
});

test('detectUpdatePlatform distinguishes windows-desktop, android-app, and web', () => {
  assert.equal(
    detectUpdatePlatform({
      isDesktop: true,
      desktopPlatform: 'win32',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Electron/45.3.3',
    }),
    'windows-desktop'
  );

  assert.equal(
    detectUpdatePlatform({
      isDesktop: false,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-X910 Build/UP1A; wv) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
    }),
    'android-app'
  );

  assert.equal(
    detectUpdatePlatform({
      isDesktop: false,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
      isStandalone: true,
    }),
    'android-app'
  );

  assert.equal(
    detectUpdatePlatform({
      isDesktop: false,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36',
      isStandalone: false,
      hasNativeAndroidBridge: false,
      protocol: 'https:',
      hostname: 'example.com',
      referrer: '',
    }),
    'web'
  );
});

test('selectAssetForPlatform picks .apk for android-app, .exe for windows-desktop, and null for web', () => {
  const release = parseGitHubReleasePayload({
    tag_name: 'desktop-v1.0.20',
    name: 'Cyber Rabbit OS 1.0.20',
    body: '새 기능 추가',
    html_url: 'https://github.com/zcx80279-collab/Magic-Rabbit/releases/tag/desktop-v1.0.20',
    assets: [
      {
        name: 'CyberRabbitOS-debug.apk',
        browser_download_url: 'https://github.com/zcx80279-collab/Magic-Rabbit/releases/download/desktop-v1.0.20/CyberRabbitOS-debug.apk',
        url: 'https://api.github.com/repos/zcx80279-collab/Magic-Rabbit/releases/assets/1',
        size: 12000000,
      },
      {
        name: 'CyberRabbitOS-release.apk',
        browser_download_url: 'https://github.com/zcx80279-collab/Magic-Rabbit/releases/download/desktop-v1.0.20/CyberRabbitOS-release.apk',
        url: 'https://api.github.com/repos/zcx80279-collab/Magic-Rabbit/releases/assets/2',
        size: 14000000,
      },
      {
        name: 'CyberRabbitOS-portable.exe',
        browser_download_url: 'https://github.com/zcx80279-collab/Magic-Rabbit/releases/download/desktop-v1.0.20/CyberRabbitOS-portable.exe',
        url: 'https://api.github.com/repos/zcx80279-collab/Magic-Rabbit/releases/assets/3',
        size: 85000000,
      },
      {
        name: 'CyberRabbitOS-Setup-1.0.20.exe',
        browser_download_url: 'https://github.com/zcx80279-collab/Magic-Rabbit/releases/download/desktop-v1.0.20/CyberRabbitOS-Setup-1.0.20.exe',
        url: 'https://api.github.com/repos/zcx80279-collab/Magic-Rabbit/releases/assets/4',
        size: 92000000,
      },
    ],
  });

  assert.equal(release.version, '1.0.20');
  assert.equal(selectAssetForPlatform(release.assets, 'android-app')?.name, 'CyberRabbitOS-release.apk');
  assert.equal(selectAssetForPlatform(release.assets, 'windows-desktop')?.name, 'CyberRabbitOS-Setup-1.0.20.exe');
  assert.equal(selectAssetForPlatform(release.assets, 'web'), null);
});

test('release lookup targets the shared repository and only CyberRabbit OS releases', () => {
  assert.equal(GITHUB_REPO, 'Cyber-Rabbit-and-His-Exciting-Friends');
  const list = [
    {tag_name: 'diary-system/android/v1.0.84', draft: false},
    {tag_name: 'cyberrabbit-os/windows/v1.0.96', draft: false},
    {tag_name: 'cyberrabbit-os/android/v1.0.110', draft: true},
    {tag_name: 'cyberrabbit-os/android/v1.0.109', draft: false},
    {tag_name: 'diary-system/windows/v1.0.1', draft: false},
  ];
  assert.equal(pickLatestOsRelease(list, 'android-app').tag_name, 'cyberrabbit-os/android/v1.0.109');
  assert.equal(pickLatestOsRelease(list, 'windows-desktop').tag_name, 'cyberrabbit-os/windows/v1.0.96');
  assert.equal(pickLatestOsRelease(list, 'web').tag_name, 'cyberrabbit-os/windows/v1.0.96');
  assert.equal(pickLatestOsRelease([{tag_name: 'diary-system/android/v1.0.84'}], 'android-app'), null);
  assert.ok(OS_ANDROID_TAG_PREFIX.startsWith('cyberrabbit-os/') && OS_WINDOWS_TAG_PREFIX.startsWith('cyberrabbit-os/'));
});
