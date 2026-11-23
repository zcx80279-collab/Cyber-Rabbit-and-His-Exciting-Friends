import { access, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PRESET_QUERY_PACKAGES = [
  'com.cyberrabbit.diary',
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

const LAUNCHER_INTENT_BLOCK = [
  '        <intent>',
  '            <action android:name="android.intent.action.MAIN" />',
  '            <category android:name="android.intent.category.LAUNCHER" />',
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

  // 2. Ensure QUERY_ALL_PACKAGES permission is present
  if (!next.includes('android.permission.QUERY_ALL_PACKAGES')) {
    next = next.replace('</manifest>', `\n${QUERY_ALL_PERMISSION_LINE}\n</manifest>`);
  }

  // 3. Ensure <queries> block with MAIN/LAUNCHER intent + preset packages is present
  if (/<queries\b[^>]*>[\s\S]*?<\/queries>/.test(next)) {
    next = next.replace(/<queries\b([^>]*)>([\s\S]*?)<\/queries>/, (_full, attrs, inner) => {
      let updatedInner = inner;
      if (!updatedInner.includes('android.intent.category.LAUNCHER')) {
        updatedInner = `\n${LAUNCHER_INTENT_BLOCK}${updatedInner}`;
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
 * before super.onCreate(savedInstanceState).
 */
export function patchMainActivityJava(javaSource) {
  if (typeof javaSource !== 'string' || !javaSource.includes('MainActivity')) {
    throw new Error('유효한 MainActivity.java 형식이 아닙니다.');
  }
  if (javaSource.includes('registerPlugin(LocalBackupPlugin.class)')) {
    return javaSource;
  }

  let next = javaSource;
  if (!next.includes('import android.os.Bundle;')) {
    next = next.replace(
      /(package\s+[^;]+;\s*)/,
      '$1\nimport android.os.Bundle;\n'
    );
  }

  if (/\bsuper\.onCreate\s*\(\s*savedInstanceState\s*\)\s*;/.test(next)) {
    next = next.replace(
      /(\s*)(super\.onCreate\s*\(\s*savedInstanceState\s*\)\s*;)/,
      '$1registerPlugin(LocalBackupPlugin.class);$1$2'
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
        '        registerPlugin(LocalBackupPlugin.class);',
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
      '        registerPlugin(LocalBackupPlugin.class);',
      '        super.onCreate(savedInstanceState);',
      '    }',
    ].join('\n')
  );
}

/**
 * Copies android-native/LocalBackupPlugin.java into the Capacitor Android project
 * and patches MainActivity.java so Capacitor registers the SAF LocalBackup plugin.
 */
export async function configureAndroidLocalBackupPlugin(customAndroidDir) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const androidDir = customAndroidDir
    ? path.resolve(customAndroidDir)
    : path.join(rootDir, 'android');
  const javaPkgDir = path.join(androidDir, 'app', 'src', 'main', 'java', 'com', 'cyberrabbit', 'os');
  const mainActivityPath = path.join(javaPkgDir, 'MainActivity.java');
  const pluginSrcPath = path.join(rootDir, 'android-native', 'LocalBackupPlugin.java');
  const pluginDestPath = path.join(javaPkgDir, 'LocalBackupPlugin.java');

  try {
    await access(mainActivityPath);
    await access(pluginSrcPath);
  } catch {
    return { updated: false, skipped: true, pluginPath: pluginDestPath, mainActivityPath };
  }

  const pluginSource = await readFile(pluginSrcPath, 'utf8');
  let pluginUpdated = false;
  let existingPlugin = null;
  try {
    existingPlugin = await readFile(pluginDestPath, 'utf8');
  } catch {}
  if (existingPlugin !== pluginSource) {
    await writeFile(pluginDestPath, pluginSource, 'utf8');
    pluginUpdated = true;
  }

  const originalActivity = await readFile(mainActivityPath, 'utf8');
  const patchedActivity = patchMainActivityJava(originalActivity);
  let activityUpdated = false;
  if (patchedActivity !== originalActivity) {
    await writeFile(mainActivityPath, patchedActivity, 'utf8');
    activityUpdated = true;
  }

  return {
    updated: pluginUpdated || activityUpdated,
    skipped: false,
    pluginPath: pluginDestPath,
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
          '[android-local-backup] android/app/src/main/java/com/cyberrabbit/os/MainActivity.java가 아직 없습니다. (npx cap add android 실행 후 자동 반영됩니다.)'
        );
      } else if (pluginRes.updated) {
        console.log(
          `[android-local-backup] SAF LocalBackupPlugin 설치 및 MainActivity 등록이 완료되었습니다: ${pluginRes.pluginPath}`
        );
      } else {
        console.log('[android-local-backup] 이미 최신 SAF LocalBackupPlugin 설정이 적용되어 있습니다.');
      }
    })
    .catch((err) => {
      console.error('[android-config] 설정 반영 실패:', err);
      process.exitCode = 1;
    });
}
