import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdir, readFile, writeFile, appendFile} from 'node:fs/promises';
import path from 'node:path';

const repository = process.env.GITHUB_REPOSITORY;
if (!repository || !process.env.RUNNER_TEMP || !process.env.GITHUB_ENV) throw new Error('Run this signer only in GitHub Actions.');
const execute = (command, args, optional = false) => {
  const result = spawnSync(command, args, {encoding: 'utf8', env: process.env});
  if (result.status !== 0 && !optional) throw new Error(`${command} failed while preparing Android signing.`);
  return result;
};
if (execute('gh', ['api', `repos/${repository}`, '--jq', '.private']).stdout.trim() !== 'true') {
  throw new Error('Android signing material may only be stored in this private repository.');
}
const directory = path.join(process.env.RUNNER_TEMP, 'magicrabbit-android-signing');
await mkdir(directory, {recursive: true, mode: 0o700});
const tag = 'android-signing-key';
const existing = execute('gh', ['release', 'view', tag, '--json', 'assets,isDraft'], true);
const bundleFile = path.join(directory, 'android-signing.json');
let material;
if (existing.status === 0) {
  const release = JSON.parse(existing.stdout);
  if (!release.isDraft || !release.assets.some(asset => asset.name === 'android-signing.json')) {
    throw new Error('The saved Android signing identity is incomplete. Do not generate a replacement for an existing app.');
  }
  execute('gh', ['release', 'download', tag, '--pattern', 'android-signing.json', '--dir', directory]);
  material = JSON.parse(await readFile(bundleFile, 'utf8'));
} else {
  const password = randomBytes(32).toString('base64url');
  process.env.ANDROID_KEY_PASSWORD = password;
  const keystore = path.join(directory, 'release.p12');
  execute('keytool', ['-genkeypair', '-keystore', keystore, '-storetype', 'PKCS12', '-alias', 'magicrabbit',
    '-storepass:env', 'ANDROID_KEY_PASSWORD', '-keypass:env', 'ANDROID_KEY_PASSWORD', '-keyalg', 'RSA', '-keysize', '3072',
    '-validity', '10000', '-dname', 'CN=Magic Rabbit Android, OU=Personal App, O=Magic Rabbit, C=KR']);
  material = {password, keystore: (await readFile(keystore)).toString('base64')};
  await writeFile(bundleFile, JSON.stringify(material), {mode: 0o600});
  execute('gh', ['release', 'create', tag, '--target', process.env.GITHUB_SHA, '--title', 'Android signing identity — keep private',
    '--notes', 'Private build signing material. Keep this draft and its asset to preserve APK updates. Do not publish or share.', '--draft']);
  execute('gh', ['release', 'upload', tag, bundleFile]);
}
if (typeof material.password !== 'string' || !/^[A-Za-z0-9_-]{40,}$/.test(material.password) || typeof material.keystore !== 'string') throw new Error('Invalid signing identity.');
console.log(`::add-mask::${material.password}`);
const keystore = path.join(directory, 'release.p12');
await writeFile(keystore, Buffer.from(material.keystore, 'base64'), {mode: 0o600});
await appendFile(process.env.GITHUB_ENV, `ANDROID_KEYSTORE=${keystore}\nANDROID_KEY_PASSWORD=${material.password}\n`);
console.log('Android signing identity is ready.');
