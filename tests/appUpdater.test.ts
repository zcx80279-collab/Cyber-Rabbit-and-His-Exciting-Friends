import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCacheBustedUrl,
  checkForWebBundleUpdate,
  compareVersions,
  detectUpdatePlatform,
  extractVersionTuple,
  GITHUB_REPO,
  isValidAndroidApkAsset,
  normalizeVersionString,
  OS_ANDROID_TAG_PREFIX,
  OS_WINDOWS_TAG_PREFIX,
  parseGitHubReleasePayload,
  parseWebBuildMetaFromHtml,
  performPlatformUpdate,
  pickLatestOsRelease,
  selectAssetForPlatform,
  UPDATE_CACHE_QUERY_PARAM,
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

test('Android updater rejects .pem/.asc/certificate assets and uses native DownloadManager with exact .apk filename', async () => {
  const release = parseGitHubReleasePayload({
    tag_name: 'cyberrabbit-os/android/v1.0.112',
    name: 'CyberRabbit OS Android v1.0.112',
    html_url: 'https://github.com/zcx80279-collab/Cyber-Rabbit-and-His-Exciting-Friends/releases/tag/cyberrabbit-os/android/v1.0.112',
    assets: [
      {
        name: 'cyberrabbit-release-gpg-public.asc',
        browser_download_url: 'https://github.com/zcx80279-collab/Cyber-Rabbit-and-His-Exciting-Friends/releases/download/cyberrabbit-os/android/v1.0.112/cyberrabbit-release-gpg-public.asc',
        content_type: 'text/plain; charset=utf-8',
        size: 3971,
      },
      {
        name: 'cert.pem',
        browser_download_url: 'https://github.com/zcx80279-collab/Cyber-Rabbit-and-His-Exciting-Friends/releases/download/cyberrabbit-os/android/v1.0.112/cert.pem',
        content_type: 'application/x-pem-file',
        size: 1024,
      },
      {
        name: 'CyberRabbitOS-Android-1.0.112.apk',
        browser_download_url: 'https://github.com/zcx80279-collab/Cyber-Rabbit-and-His-Exciting-Friends/releases/download/cyberrabbit-os/android/v1.0.112/CyberRabbitOS-Android-1.0.112.apk',
        content_type: 'application/vnd.android.package-archive',
        size: 35439547,
      },
      {
        name: 'CyberRabbitOS-Android-1.0.112.apk.asc',
        browser_download_url: 'https://github.com/zcx80279-collab/Cyber-Rabbit-and-His-Exciting-Friends/releases/download/cyberrabbit-os/android/v1.0.112/CyberRabbitOS-Android-1.0.112.apk.asc',
        content_type: 'text/plain; charset=utf-8',
        size: 833,
      },
    ],
  });

  const selected = selectAssetForPlatform(release.assets, 'android-app');
  assert.equal(selected?.name, 'CyberRabbitOS-Android-1.0.112.apk');
  assert.equal(isValidAndroidApkAsset(release.assets[0]), false);
  assert.equal(isValidAndroidApkAsset(release.assets[1]), false);
  assert.equal(isValidAndroidApkAsset(release.assets[2]), true);
  assert.equal(isValidAndroidApkAsset(release.assets[3]), false);

  // Even if a bogus .pem matchedAsset is passed, performPlatformUpdate ignores it and downloads the verified .apk
  let downloadedUrl = '';
  let downloadedFile = '';
  const res = await performPlatformUpdate({
    platform: 'android-app',
    release,
    matchedAsset: release.assets[1],
    nativeAndroidDownloader: async (url, fileName) => {
      downloadedUrl = url;
      downloadedFile = fileName;
      return true;
    },
  });

  assert.equal(res.ok, true);
  assert.equal(downloadedFile, 'CyberRabbitOS-Android-1.0.112.apk');
  assert.ok(downloadedUrl.endsWith('/CyberRabbitOS-Android-1.0.112.apk'));
});

test('pickLatestOsRelease skips prerelease builds and selects latest stable release', () => {
  const list = [
    {tag_name: 'cyberrabbit-os/windows/v1.0.108', draft: false, prerelease: true},
    {tag_name: 'cyberrabbit-os/windows/v1.0.104', draft: false, prerelease: false},
    {tag_name: 'cyberrabbit-os/android/v1.0.122', draft: false, prerelease: false},
  ];
  assert.equal(pickLatestOsRelease(list, 'windows-desktop').tag_name, 'cyberrabbit-os/windows/v1.0.104');
  assert.equal(pickLatestOsRelease(list, 'web').tag_name, 'cyberrabbit-os/windows/v1.0.104');
  assert.equal(pickLatestOsRelease(list, 'android-app').tag_name, 'cyberrabbit-os/android/v1.0.122');
});

test('web bundle update check detects real same-origin deployments and avoids blind reload loops', async () => {
  const sameHtml = `<!doctype html><html><head>
    <meta name="cyberrabbit-app-version" content="1.0.1" />
    <meta name="cyberrabbit-build-id" content="1.0.1-buildA" />
  </head><body><script type="module" src="/assets/index-AAA.js"></script></body></html>`;

  const parsed = parseWebBuildMetaFromHtml(sameHtml);
  assert.equal(parsed.appVersion, '1.0.1');
  assert.equal(parsed.buildId, '1.0.1-buildA');
  assert.deepEqual(parsed.entryScripts, ['/assets/index-AAA.js']);

  const unchanged = await checkForWebBundleUpdate({
    pageUrl: 'https://example.com/',
    currentVersion: '1.0.1',
    currentBuildId: '1.0.1-buildA',
    currentEntryScripts: ['/assets/index-AAA.js'],
    fetchImpl: async () =>
      new Response(sameHtml, {status: 200, headers: {'content-type': 'text/html'}}),
  });
  assert.equal(unchanged.hasUpdate, false);

  const updatedHtml = `<!doctype html><html><head>
    <meta name="cyberrabbit-app-version" content="1.0.2" />
    <meta name="cyberrabbit-build-id" content="1.0.2-buildB" />
  </head><body><script type="module" src="/assets/index-BBB.js"></script></body></html>`;

  const changed = await checkForWebBundleUpdate({
    pageUrl: 'https://example.com/',
    currentVersion: '1.0.1',
    currentBuildId: '1.0.1-buildA',
    currentEntryScripts: ['/assets/index-AAA.js'],
    fetchImpl: async () =>
      new Response(updatedHtml, {status: 200, headers: {'content-type': 'text/html'}}),
  });
  assert.equal(changed.hasUpdate, true);
  assert.equal(changed.remoteVersion, '1.0.2');

  const release = parseGitHubReleasePayload({
    tag_name: 'cyberrabbit-os/windows/v1.0.104',
    name: 'CyberRabbit OS Windows v1.0.104',
    html_url: 'https://github.com/zcx80279-collab/Cyber-Rabbit-and-His-Exciting-Friends/releases/tag/cyberrabbit-os/windows/v1.0.104',
    assets: [],
  });

  let reloadCount = 0;
  let openedUrl = '';
  const noWebUpdateRes = await performPlatformUpdate({
    platform: 'web',
    release,
    webUpdateAvailable: false,
    reloadPage: () => { reloadCount += 1; },
    openExternalUrl: (url) => { openedUrl = url; },
  });
  assert.equal(reloadCount, 0);
  assert.equal(noWebUpdateRes.reloaded, false);
  assert.equal(openedUrl, release.htmlUrl);

  let reloadedBustedUrl = '';
  const webUpdateRes = await performPlatformUpdate({
    platform: 'web',
    release,
    webUpdateAvailable: true,
    reloadPage: (bustedUrl) => {
      reloadCount += 1;
      reloadedBustedUrl = bustedUrl || '';
    },
  });
  assert.equal(reloadCount, 1);
  assert.equal(webUpdateRes.reloaded, true);
  assert.ok(reloadedBustedUrl.includes(`${UPDATE_CACHE_QUERY_PARAM}=`));
});

test('buildCacheBustedUrl and /version.json fast-path detect buildId changes and preserve URLs', async () => {
  const busted = buildCacheBustedUrl('https://example.com/app?tab=home#sec', '_cr_refresh', 'tok99');
  assert.equal(busted, 'https://example.com/app?tab=home&_cr_refresh=tok99#sec');

  const fetchedUrls: string[] = [];
  const sameBuild = await checkForWebBundleUpdate({
    versionUrl: 'https://example.com/version.json',
    currentVersion: '1.0.1',
    currentBuildId: '1.0.1-abc',
    fetchImpl: async (input) => {
      fetchedUrls.push(String(input));
      return new Response(JSON.stringify({version: '1.0.1', buildId: '1.0.1-abc'}), {
        status: 200,
        headers: {'content-type': 'application/json'},
      });
    },
  });
  assert.equal(sameBuild.hasUpdate, false);
  assert.ok(fetchedUrls[0].includes('_cr_v='));

  const newerBuildSameVersion = await checkForWebBundleUpdate({
    versionUrl: 'https://example.com/version.json',
    currentVersion: '1.0.1',
    currentBuildId: '1.0.1-abc',
    fetchImpl: async () =>
      new Response(JSON.stringify({version: '1.0.1', buildId: '1.0.1-xyz'}), {
        status: 200,
        headers: {'content-type': 'application/json'},
      }),
  });
  assert.equal(newerBuildSameVersion.hasUpdate, true);
  assert.equal(newerBuildSameVersion.remoteBuildId, '1.0.1-xyz');
});

