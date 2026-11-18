import { build } from 'esbuild';
import sharp from 'sharp';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stage = path.join(root, 'desktop-app');
await mkdir(path.join(stage, 'desktop-build'), { recursive: true });
await mkdir(path.join(stage, 'desktop'), { recursive: true });
await build({ entryPoints: [path.join(root, 'server.ts')], outfile: path.join(stage, 'desktop-build/server.mjs'),
  bundle: true, platform: 'node', format: 'esm', target: 'node22', packages: 'external' });
await mkdir(path.join(stage, 'desktop/google-auth'), {recursive: true});
await build({entryPoints: [path.join(root, 'src/desktopGoogleAuth.ts')],
  outfile: path.join(stage, 'desktop/google-auth/client.js'), bundle: true, platform: 'browser',
  format: 'iife', target: 'chrome140', minify: true});
for (const file of ['index.html', 'style.css']) {
  await cp(path.join(root, 'desktop/google-auth', file), path.join(stage, 'desktop/google-auth', file));
}
await cp(path.join(root, 'dist'), path.join(stage, 'dist'), { recursive: true });
for (const file of ['main.cjs', 'backup.cjs', 'google-auth.cjs', 'preload.cjs', 'updater.cjs', 'updater-preload.cjs', 'updater-settings.html', 'updater-settings.css', 'updater-settings.js']) {
  await cp(path.join(root, 'desktop', file), path.join(stage, 'desktop', file));
}
await cp(path.join(root, 'firebase-applet-config.json'), path.join(stage, 'firebase-applet-config.json'));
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
  dependencies: Object.fromEntries(['@google/genai', 'dotenv', 'express', 'ws', 'electron-updater'].map(name => [name, source.dependencies[name]])),
}, null, 2) + '\n');
console.log('Desktop app staged in desktop-app/');
