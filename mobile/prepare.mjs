import {build} from 'esbuild';
import sharp from 'sharp';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assets = path.join(root, 'android/app/src/main/assets/google-auth');
await mkdir(assets, {recursive: true});
await build({entryPoints: [path.join(root, 'src/desktopGoogleAuth.ts')], outfile: path.join(assets, 'client.js'),
  bundle: true, platform: 'browser', format: 'iife', target: 'chrome100', minify: true,
  plugins: [{name: 'mobile-login-wording', setup(builder) {
    builder.onLoad({filter: /desktopGoogleAuth\.ts$/}, async args => ({contents: (await readFile(args.path, 'utf8')).replaceAll('PC앱', '앱'), loader: 'ts'}));
  }}]});
for (const name of ['index.html', 'style.css']) await writeFile(path.join(assets, name), (await readFile(path.join(root, 'desktop/google-auth', name), 'utf8')).replaceAll('PC앱', '앱'));
// Use the app's existing rabbit artwork for native launcher and splash assets.
const res = path.join(root, 'android/app/src/main/res');
const logo = path.join(root, 'public/os-icons/main.webp');
for (const [density, size] of Object.entries({mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192})) {
  const directory = path.join(res, `mipmap-${density}`); await mkdir(directory, {recursive: true});
  const icon = await sharp(logo).resize(size, size).png().toBuffer();
  for (const name of ['ic_launcher.png', 'ic_launcher_round.png']) await writeFile(path.join(directory, name), icon);
  await sharp(logo).resize(size * 2, size * 2, {fit: 'contain', background: '#050208'}).png().toFile(path.join(directory, 'ic_launcher_foreground.png'));
}
await sharp({create: {width: 640, height: 640, channels: 4, background: '#050208'}})
  .composite([{input: await sharp(logo).resize(240, 240).png().toBuffer(), gravity: 'centre'}]).png().toFile(path.join(res, 'drawable/splash.png'));
console.log('Android Google sign-in and launcher assets prepared.');
