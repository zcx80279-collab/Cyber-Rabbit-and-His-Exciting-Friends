import { access, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PRESET_QUERY_PACKAGES = [
  'com.cyberrabbit.diary',
  'com.droiddeck.launcher',
  'com.droiddeck.app',
  'com.droiddeck.droiddeck',
  'com.android.chrome',
  'com.google.android.youtube',
  'com.kakao.talk',
  'com.sec.android.gallery3d',
  'com.google.android.apps.photos',
  'com.miui.gallery',
  'com.android.gallery3d',
  'com.android.settings',
  'com.google.android.calendar',
  'com.samsung.android.calendar',
  'com.android.calendar',
  'notion.id',
  'com.google.android.apps.docs',
  'com.google.android.apps.labs.language.tailwind',
  'com.samsung.android.app.notes',
];

const QUERY_ALL_PERMISSION_LINE =
  '    <uses-permission android:name="android.permission.QUERY_ALL_PACKAGES" tools:ignore="QueryAllPackagesPermission" />';
const REQUEST_INSTALL_PACKAGES_LINE =
  '    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />';

const LAUNCHER_INTENT_BLOCK = [
  '        <intent>',
  '            <action android:name="android.intent.action.MAIN" />',
  '            <category android:name="android.intent.category.LAUNCHER" />',
  '        </intent>',
  '        <intent>',
  '            <action android:name="android.intent.action.MAIN" />',
  '            <category android:name="android.intent.category.HOME" />',
  '        </intent>',
  '        <intent>',
  '            <action android:name="android.intent.action.MAIN" />',
  '            <category android:name="android.intent.category.LEANBACK_LAUNCHER" />',
  '        </intent>',
  '        <intent>',
  '            <action android:name="android.intent.action.VIEW" />',
  '            <category android:name="android.intent.category.BROWSABLE" />',
  '            <data android:scheme="https" />',
  '        </intent>',
  '        <intent>',
  '            <action android:name="android.intent.action.VIEW" />',
  '            <category android:name="android.intent.category.BROWSABLE" />',
  '            <data android:scheme="http" />',
  '        </intent>',
].join('\n');

export const REQUIRED_MAIN_ACTIVITY_CONFIG_CHANGES = [
  'orientation',
  'keyboardHidden',
  'keyboard',
  'screenSize',
  'locale',
  'smallestScreenSize',
  'screenLayout',
  'uiMode',
  'navigation',
  'density',
  'fontScale',
];

const SESSION_BREAKING_ACTIVITY_ATTRS = [
  'android:noHistory',
  'android:clearTaskOnLaunch',
  'android:finishOnTaskLaunch',
];

/**
 * Ensures MainActivity in AndroidManifest.xml preserves WebView state and
 * delivers Google Credential Manager / AuthorizationClient results reliably
 * across configuration changes, backgrounding, and app restarts.
 */
export function patchMainActivityManifestElement(xml) {
  return xml.replace(
    /<activity\b([^>]*\bandroid:name="(?:\.MainActivity|com\.cyberrabbit\.os\.MainActivity)"[^>]*)>/,
    (_fullMatch, rawAttrs) => {
      let attrs = rawAttrs;

      // Remove flags that destroy MainActivity or wipe task state mid-login/restart.
      for (const forbiddenAttr of SESSION_BREAKING_ACTIVITY_ATTRS) {
        const attrRegex = new RegExp(`\\s*${forbiddenAttr}="[^"]*"`, 'g');
        attrs = attrs.replace(attrRegex, '');
      }

      // Ensure launchMode="singleTask" (singleInstance breaks startIntentSenderForResult callbacks).
      if (/\bandroid:launchMode="[^"]*"/.test(attrs)) {
        attrs = attrs.replace(/\bandroid:launchMode="[^"]*"/, 'android:launchMode="singleTask"');
      } else {
        attrs = `${attrs}\n            android:launchMode="singleTask"`;
      }

      // Ensure exported="true" for Android 12+ (API 31+) launcher intent-filter compliance.
      if (/\bandroid:exported="[^"]*"/.test(attrs)) {
        attrs = attrs.replace(/\bandroid:exported="[^"]*"/, 'android:exported="true"');
      } else {
        attrs = `${attrs}\n            android:exported="true"`;
      }

      // Ensure alwaysRetainTaskState="true" so Android does not clear the WebView task stack in background.
      if (/\bandroid:alwaysRetainTaskState="[^"]*"/.test(attrs)) {
        attrs = attrs.replace(
          /\bandroid:alwaysRetainTaskState="[^"]*"/,
          'android:alwaysRetainTaskState="true"'
        );
      } else {
        attrs = `${attrs}\n            android:alwaysRetainTaskState="true"`;
      }

      // Ensure resizeableActivity="true" for Android Tablet PC Mode / Samsung DeX / Freeform windows.
      if (/\bandroid:resizeableActivity="[^"]*"/.test(attrs)) {
        attrs = attrs.replace(
          /\bandroid:resizeableActivity="[^"]*"/,
          'android:resizeableActivity="true"'
        );
      } else {
        attrs = `${attrs}\n            android:resizeableActivity="true"`;
      }

      // Merge required configChanges so rotation / system dialogs never recreate MainActivity mid-auth.
      if (/\bandroid:configChanges="([^"]*)"/.test(attrs)) {
        attrs = attrs.replace(/\bandroid:configChanges="([^"]*)"/, (_m, existing) => {
          const tokens = existing
            .split('|')
            .map((t) => t.trim())
            .filter(Boolean);
          for (const required of REQUIRED_MAIN_ACTIVITY_CONFIG_CHANGES) {
            if (!tokens.includes(required)) {
              tokens.push(required);
            }
          }
          return `android:configChanges="${tokens.join('|')}"`;
        });
      } else {
        attrs = `${attrs}\n            android:configChanges="${REQUIRED_MAIN_ACTIVITY_CONFIG_CHANGES.join('|')}"`;
      }

      return `<activity${attrs}>`;
    }
  );
}

/**
 * Patches AndroidManifest.xml content idempotently so @capacitor/app-launcher
 * can query and launch external installed apps on Android 11+ (API 30+) and
 * MainActivity preserves auth session/activity results safely.
 */
export function patchAndroidManifestContent(xml) {
  if (typeof xml !== 'string' || !xml.includes('<manifest') || !xml.includes('</manifest>')) {
    throw new Error('유효한 AndroidManifest.xml 형식이 아닙니다.');
  }

  let next = xml;

  // 1. Ensure xmlns:tools is declared on <manifest ...> so tools:ignore passes Android Lint
  next = next.replace(/<manifest\b([^>]*)>/, (fullMatch, attrs) => {
    if (/\bxmlns:tools\s*=/.test(attrs)) {
      return fullMatch;
    }
    return `<manifest${attrs} xmlns:tools="http://schemas.android.com/tools">`;
  });

  // 2. Ensure QUERY_ALL_PACKAGES & REQUEST_INSTALL_PACKAGES permissions are present
  if (!next.includes('android.permission.QUERY_ALL_PACKAGES')) {
    next = next.replace('</manifest>', `\n${QUERY_ALL_PERMISSION_LINE}\n</manifest>`);
  }
  if (!next.includes('android.permission.REQUEST_INSTALL_PACKAGES')) {
    next = next.replace('</manifest>', `\n${REQUEST_INSTALL_PACKAGES_LINE}\n</manifest>`);
  }

  // 3. Ensure <queries> block with MAIN/LAUNCHER intent + preset packages is present
  if (/<queries\b[^>]*>[\s\S]*?<\/queries>/.test(next)) {
    next = next.replace(/<queries\b([^>]*)>([\s\S]*?)<\/queries>/, (_full, attrs, inner) => {
      let updatedInner = inner;
      if (!updatedInner.includes('android.intent.category.LAUNCHER')) {
        updatedInner = `\n${LAUNCHER_INTENT_BLOCK}${updatedInner}`;
      } else {
        if (!updatedInner.includes('android.intent.category.HOME')) {
          updatedInner = `${updatedInner.trimEnd()}\n        <intent>\n            <action android:name="android.intent.action.MAIN" />\n            <category android:name="android.intent.category.HOME" />\n        </intent>\n    `;
        }
        if (!updatedInner.includes('android.intent.category.LEANBACK_LAUNCHER')) {
          updatedInner = `${updatedInner.trimEnd()}\n        <intent>\n            <action android:name="android.intent.action.MAIN" />\n            <category android:name="android.intent.category.LEANBACK_LAUNCHER" />\n        </intent>\n    `;
        }
      }
      const missingPkgs = PRESET_QUERY_PACKAGES.filter(
        (pkg) => !updatedInner.includes(`android:name="${pkg}"`)
      );
      if (missingPkgs.length > 0) {
        const pkgLines = missingPkgs
          .map((pkg) => `        <package android:name="${pkg}" />`)
          .join('\n');
        updatedInner = `${updatedInner.trimEnd()}\n${pkgLines}\n    `;
      }
      return `<queries${attrs}>${updatedInner}</queries>`;
    });
  } else {
    const pkgLines = PRESET_QUERY_PACKAGES.map(
      (pkg) => `        <package android:name="${pkg}" />`
    ).join('\n');
    const queriesBlock = [
      '    <!-- Cyber Rabbit OS: AppLauncher 외부 앱 탐색 및 실행 허용 -->',
      '    <queries>',
      LAUNCHER_INTENT_BLOCK,
      pkgLines,
      '    </queries>',
    ].join('\n');
    next = next.replace('</manifest>', `\n${queriesBlock}\n</manifest>`);
  }

  // 4. Validate and patch MainActivity <activity> attributes for stable native auth & session retention
  next = patchMainActivityManifestElement(next);

  return next;
}

export async function configureAndroidManifestFile(customManifestPath) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const manifestPath = customManifestPath
    ? path.resolve(customManifestPath)
    : path.join(rootDir, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');

  try {
    await access(manifestPath);
  } catch {
    return { updated: false, skipped: true, path: manifestPath };
  }

  const original = await readFile(manifestPath, 'utf8');
  const patched = patchAndroidManifestContent(original);

  if (patched === original) {
    return { updated: false, skipped: false, path: manifestPath };
  }

  await writeFile(manifestPath, patched, 'utf8');
  return { updated: true, skipped: false, path: manifestPath };
}

/**
 * Patches Capacitor Android MainActivity.java idempotently to register LocalBackupPlugin
 * and GoogleAuthPlugin before super.onCreate(savedInstanceState).
 */
export function patchMainActivityJava(javaSource) {
  if (typeof javaSource !== 'string' || !javaSource.includes('MainActivity')) {
    throw new Error('유효한 MainActivity.java 형식이 아닙니다.');
  }

  let next = javaSource;
  if (!next.includes('import android.os.Bundle;')) {
    next = next.replace(
      /(package\s+[^;]+;\s*)/,
      '$1\nimport android.os.Bundle;\n'
    );
  }

  const missingRegistrations = [];
  if (!next.includes('registerPlugin(LocalBackupPlugin.class)')) {
    missingRegistrations.push('registerPlugin(LocalBackupPlugin.class);');
  }
  if (!next.includes('registerPlugin(GoogleAuthPlugin.class)')) {
    missingRegistrations.push('registerPlugin(GoogleAuthPlugin.class);');
  }
  if (!next.includes('registerPlugin(DeviceFolderPlugin.class)')) {
    missingRegistrations.push('registerPlugin(DeviceFolderPlugin.class);');
  }
  if (!next.includes('registerPlugin(TabletAppLauncherPlugin.class)')) {
    missingRegistrations.push('registerPlugin(TabletAppLauncherPlugin.class);');
  }

  if (missingRegistrations.length === 0) {
    return next;
  }

  const regBlock = missingRegistrations.join('\n        ');

  if (/\bsuper\.onCreate\s*\(\s*savedInstanceState\s*\)\s*;/.test(next)) {
    const injectedLines = missingRegistrations.map((stmt) => `$1${stmt}\n`).join('');
    next = next.replace(
      /([ \t]*)(super\.onCreate\s*\(\s*savedInstanceState\s*\)\s*;)/,
      `${injectedLines}$1$2`
    );
    return next;
  }

  // Standard Capacitor 8 empty MainActivity class: public class MainActivity extends BridgeActivity {}
  if (/class\s+MainActivity\s+extends\s+BridgeActivity\s*\{\s*\}/.test(next)) {
    return next.replace(
      /class\s+MainActivity\s+extends\s+BridgeActivity\s*\{\s*\}/,
      [
        'class MainActivity extends BridgeActivity {',
        '    @Override',
        '    public void onCreate(Bundle savedInstanceState) {',
        `        ${regBlock}`,
        '        super.onCreate(savedInstanceState);',
        '    }',
        '}',
      ].join('\n')
    );
  }

  // Fallback: insert onCreate right after class opening brace
  return next.replace(
    /(class\s+MainActivity\s+extends\s+BridgeActivity\s*\{)/,
    [
      '$1',
      '    @Override',
      '    public void onCreate(Bundle savedInstanceState) {',
      `        ${regBlock}`,
      '        super.onCreate(savedInstanceState);',
      '    }',
    ].join('\n')
  );
}

export const REQUIRED_GOOGLE_AUTH_GRADLE_DEPS = [
  "implementation 'com.google.android.gms:play-services-auth:21.3.0'",
  "implementation 'androidx.credentials:credentials:1.3.0'",
  "implementation 'androidx.credentials:credentials-play-services-auth:1.3.0'",
  "implementation 'com.google.android.libraries.identity.googleid:googleid:1.1.1'",
];

/**
 * Patches android/app/build.gradle idempotently to include play-services-auth
 * and Jetpack Credential Manager + Google ID dependencies required by GoogleAuthPlugin.java.
 */
export function patchAndroidBuildGradle(gradleSource) {
  if (typeof gradleSource !== 'string' || !gradleSource.includes('dependencies')) {
    throw new Error('유효한 android/app/build.gradle 형식이 아닙니다.');
  }
  const missingDeps = REQUIRED_GOOGLE_AUTH_GRADLE_DEPS.filter((dep) => {
    const match = dep.match(/'([^:]+:[^:]+):/);
    const artifactKey = match ? match[1] : dep;
    return !gradleSource.includes(artifactKey);
  });
  if (missingDeps.length === 0) {
    return gradleSource;
  }
  const block = missingDeps.map((dep) => `    ${dep}`).join('\n');
  return gradleSource.replace(/dependencies\s*\{/, `dependencies {\n${block}`);
}

function escapeXmlValue(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, "\\'");
}

const GOOGLE_WEB_CLIENT_ID_REGEX = /^\d+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i;

export function normalizeAndroidWebClientId(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
  if (!cleaned || /^MY_/i.test(cleaned)) return '';
  return GOOGLE_WEB_CLIENT_ID_REGEX.test(cleaned) ? cleaned : '';
}

/**
 * Generates android/app/src/main/res/values/cyberrabbit_google_auth.xml containing
 * the validated public Web OAuth Client ID for Credential Manager (GetSignInWithGoogleOption).
 */
export function generateAndroidGoogleAuthResourcesXml(webClientId) {
  const safeId = escapeXmlValue(normalizeAndroidWebClientId(webClientId));
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<resources>',
    `    <string name="cyberrabbit_google_web_client_id" translatable="false">${safeId}</string>`,
    '</resources>',
    '',
  ].join('\n');
}

async function resolveAndroidWebClientId(rootDir) {
  const fromEnv = normalizeAndroidWebClientId(process.env.ANDROID_GOOGLE_WEB_CLIENT_ID);
  if (fromEnv) return fromEnv;
  try {
    const firebaseCfgPath = path.join(rootDir, 'firebase-applet-config.json');
    const parsed = JSON.parse(await readFile(firebaseCfgPath, 'utf8'));
    const fromConfig = normalizeAndroidWebClientId(parsed?.oAuthClientId);
    if (fromConfig) return fromConfig;
  } catch {}
  return '';
}

/**
 * Copies android-native/LocalBackupPlugin.java and android-native/GoogleAuthPlugin.java
 * into the Capacitor Android project, patches MainActivity.java, updates build.gradle,
 * and writes res/values/cyberrabbit_google_auth.xml.
 */
export async function configureAndroidLocalBackupPlugin(customAndroidDir) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const androidDir = customAndroidDir
    ? path.resolve(customAndroidDir)
    : path.join(rootDir, 'android');
  const javaPkgDir = path.join(androidDir, 'app', 'src', 'main', 'java', 'com', 'cyberrabbit', 'os');
  const mainActivityPath = path.join(javaPkgDir, 'MainActivity.java');
  const buildGradlePath = path.join(androidDir, 'app', 'build.gradle');
  const valuesDir = path.join(androidDir, 'app', 'src', 'main', 'res', 'values');
  const googleAuthXmlPath = path.join(valuesDir, 'cyberrabbit_google_auth.xml');
  const pluginSrcPath = path.join(rootDir, 'android-native', 'LocalBackupPlugin.java');
  const pluginDestPath = path.join(javaPkgDir, 'LocalBackupPlugin.java');
  const googleAuthSrcPath = path.join(rootDir, 'android-native', 'GoogleAuthPlugin.java');
  const googleAuthDestPath = path.join(javaPkgDir, 'GoogleAuthPlugin.java');
  const deviceFolderSrcPath = path.join(rootDir, 'android-native', 'DeviceFolderPlugin.java');
  const deviceFolderDestPath = path.join(javaPkgDir, 'DeviceFolderPlugin.java');
  const tabletLauncherSrcPath = path.join(rootDir, 'android-native', 'TabletAppLauncherPlugin.java');
  const tabletLauncherDestPath = path.join(javaPkgDir, 'TabletAppLauncherPlugin.java');

  try {
    await access(mainActivityPath);
    await access(pluginSrcPath);
  } catch {
    return { updated: false, skipped: true, pluginPath: pluginDestPath, mainActivityPath };
  }

  let pluginUpdated = false;
  for (const [src, dest] of [
    [pluginSrcPath, pluginDestPath],
    [googleAuthSrcPath, googleAuthDestPath],
    [deviceFolderSrcPath, deviceFolderDestPath],
    [tabletLauncherSrcPath, tabletLauncherDestPath],
  ]) {
    try {
      await access(src);
      const source = await readFile(src, 'utf8');
      let existing = null;
      try {
        existing = await readFile(dest, 'utf8');
      } catch {}
      if (existing !== source) {
        await writeFile(dest, source, 'utf8');
        pluginUpdated = true;
      }
    } catch {}
  }

  const originalActivity = await readFile(mainActivityPath, 'utf8');
  const patchedActivity = patchMainActivityJava(originalActivity);
  let activityUpdated = false;
  if (patchedActivity !== originalActivity) {
    await writeFile(mainActivityPath, patchedActivity, 'utf8');
    activityUpdated = true;
  }

  let gradleUpdated = false;
  try {
    await access(buildGradlePath);
    const originalGradle = await readFile(buildGradlePath, 'utf8');
    const patchedGradle = patchAndroidBuildGradle(originalGradle);
    if (patchedGradle !== originalGradle) {
      await writeFile(buildGradlePath, patchedGradle, 'utf8');
      gradleUpdated = true;
    }
  } catch {}

  let resourcesUpdated = false;
  try {
    await access(valuesDir);
    const webClientId = await resolveAndroidWebClientId(rootDir);
    const nextXml = generateAndroidGoogleAuthResourcesXml(webClientId);
    let existingXml = null;
    try {
      existingXml = await readFile(googleAuthXmlPath, 'utf8');
    } catch {}
    if (existingXml !== nextXml) {
      await writeFile(googleAuthXmlPath, nextXml, 'utf8');
      resourcesUpdated = true;
    }
  } catch {}

  return {
    updated: pluginUpdated || activityUpdated || gradleUpdated || resourcesUpdated,
    skipped: false,
    pluginPath: pluginDestPath,
    googleAuthPluginPath: googleAuthDestPath,
    deviceFolderPluginPath: deviceFolderDestPath,
    tabletLauncherPluginPath: tabletLauncherDestPath,
    googleAuthXmlPath,
    mainActivityPath,
  };
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const currentPath = fileURLToPath(import.meta.url);

if (invokedPath === currentPath) {
  const argPath = process.argv[2];
  Promise.all([
    configureAndroidManifestFile(argPath),
    configureAndroidLocalBackupPlugin(),
  ])
    .then(([manifestRes, pluginRes]) => {
      if (manifestRes.skipped) {
        console.log(
          '[android-manifest] android/app/src/main/AndroidManifest.xml 파일이 아직 없습니다. (npx cap add android && npx cap sync android 실행 시 자동 반영됩니다.)'
        );
      } else if (manifestRes.updated) {
        console.log(
          `[android-manifest] QUERY_ALL_PACKAGES 및 <queries> 설정이 반영되었습니다: ${manifestRes.path}`
        );
      } else {
        console.log(`[android-manifest] 이미 최신 권한 설정이 적용되어 있습니다: ${manifestRes.path}`);
      }

      if (pluginRes.skipped) {
        console.log(
          '[android-native-plugins] android/app/src/main/java/com/cyberrabbit/os/MainActivity.java가 아직 없습니다. (npx cap add android 실행 후 자동 반영됩니다.)'
        );
      } else if (pluginRes.updated) {
        console.log(
          `[android-native-plugins] LocalBackupPlugin 및 GoogleAuthPlugin 설치·Gradle·MainActivity 등록이 완료되었습니다: ${pluginRes.pluginPath}`
        );
      } else {
        console.log('[android-native-plugins] 이미 최신 네이티브 플러그인 설정이 적용되어 있습니다.');
      }
    })
    .catch((err) => {
      console.error('[android-config] 설정 반영 실패:', err);
      process.exitCode = 1;
    });
}
