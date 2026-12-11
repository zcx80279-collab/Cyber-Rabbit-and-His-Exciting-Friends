import 'dotenv/config';
import { build } from 'esbuild';
import sharp from 'sharp';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function normalizeClientId(raw) {
  return String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stage = path.join(root, 'desktop-app');
await mkdir(path.join(stage, 'desktop-build'), { recursive: true });
await mkdir(path.join(stage, 'desktop'), { recursive: true });
await build({ entryPoints: [path.join(root, 'server.ts')], outfile: path.join(stage, 'desktop-build/server.mjs'),
  bundle: true, platform: 'node', format: 'esm', target: 'node22', packages: 'external' });
await cp(path.join(root, 'dist'), path.join(stage, 'dist'), { recursive: true });
// 알람 판단 로직은 앱 안(TypeScript)과 바탕화면 위젯이 같은 코드를 쓰도록 번들해서 넣는다.
await build({ entryPoints: [path.join(root, 'src/utils/alarmStorage.ts')], outfile: path.join(stage, 'desktop/alarmCore.cjs'),
  bundle: true, platform: 'node', format: 'cjs', target: 'node22' });
for (const file of ['main.cjs', 'alarmWidget.cjs', 'alarmWidgetPreload.cjs', 'alarmWidget.html', 'preload.cjs', 'widgetWindow.cjs', 'widget-preload.cjs', 'widget.html', 'widget.css', 'widget.js', 'streamDeck.cjs', 'streamDeckInput.ps1', 'notionWebView.cjs', 'localBackup.cjs', 'convenienceFiles.cjs', 'googleAuth.cjs', 'updater.cjs', 'updater-preload.cjs', 'updater-settings.html', 'updater-settings.css', 'updater-settings.js']) {
  await cp(path.join(root, 'desktop', file), path.join(stage, 'desktop', file));
}
let existingDesktopClientId = '';
try {
  const existingCfg = JSON.parse(await readFile(path.join(root, 'desktop/google-oauth-config.json'), 'utf8'));
  existingDesktopClientId = normalizeClientId(
    existingCfg?.desktopClientId ||
      existingCfg?.GOOGLE_DESKTOP_OAUTH_CLIENT_ID ||
      existingCfg?.clientId
  );
} catch {}
const desktopClientId = normalizeClientId(
  process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID ||
    process.env.GOOGLE_DRIVE_CLIENT_ID ||
    process.env.VITE_GOOGLE_DRIVE_CLIENT_ID ||
    process.env.GOOGLE_OAUTH_CLIENT_ID ||
    existingDesktopClientId
);
const stagedOAuthConfigPath = path.join(stage, 'desktop/google-oauth-config.json');
if (desktopClientId && !desktopClientId.startsWith('MY_')) {
  await writeFile(
    stagedOAuthConfigPath,
    JSON.stringify({ desktopClientId }, null, 2) + '\n',
    'utf8'
  );
} else {
  await rm(stagedOAuthConfigPath, { force: true });
}
const icon = await sharp(path.join(root, 'public/assets/aistudio/icon_2cff82d2.png'))
  .resize(256, 256, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toBuffer();
await writeFile(path.join(stage, 'desktop/icon.png'), icon);
const header = Buffer.alloc(22);
header.writeUInt16LE(1, 2); header.writeUInt16LE(1, 4);
header[8] = 0; header[9] = 0; header.writeUInt16LE(1, 10); header.writeUInt16LE(32, 12);
header.writeUInt32LE(icon.length, 14); header.writeUInt32LE(22, 18);
await writeFile(path.join(root, 'desktop/icon.ico'), Buffer.concat([header, icon]));
const source = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
await writeFile(path.join(stage, 'package.json'), JSON.stringify({
  name: source.name, version: source.version, description: source.description, author: source.author,
  type: 'module', main: 'desktop/main.cjs',
  dependencies: Object.fromEntries(['@google/genai', '@modelcontextprotocol/sdk', 'dotenv', 'express', 'ws', 'electron-updater', 'jose', 'openai', 'proper-lockfile'].map(name => [name, source.dependencies[name]])),
}, null, 2) + '\n');
console.log('Desktop app staged in desktop-app/');
