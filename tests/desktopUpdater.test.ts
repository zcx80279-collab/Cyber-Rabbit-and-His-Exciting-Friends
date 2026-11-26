import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, existsSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {EventEmitter} from 'node:events';
const require = createRequire(import.meta.url);
const {createCredentialStore, createDesktopUpdater} = require('../desktop/updater.cjs');
const TOKEN = 'github_pat_TEST_ONLY_NOT_A_REAL_TOKEN_1234567890';
const storage = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from([...Buffer.from(value)].map(n => n ^ 0xa5)),
  decryptString: (value: Buffer) => Buffer.from([...value].map(n => n ^ 0xa5)).toString(),
};

test('update credentials stay out of plaintext and can be removed without touching app data', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'rabbit-updater-'));
  try {
    const store = createCredentialStore(storage, directory);
    assert.equal(store.read(), null);
    store.write(TOKEN);
    const file = path.join(directory, 'private/github-update-connection.bin');
    assert.equal(readFileSync(file).includes(Buffer.from(TOKEN)), false);
    assert.equal(store.read(), TOKEN);
    store.clear(); assert.equal(existsSync(file), false);
    assert.equal(store.read(), null);
  } finally { rmSync(directory, {recursive: true, force: true}); }
});

test('unavailable OS encryption never falls back to plaintext credentials', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'rabbit-updater-'));
  try {
    const store = createCredentialStore({...storage, isEncryptionAvailable: () => false}, directory);
    assert.throws(() => store.write(TOKEN));
    assert.equal(existsSync(path.join(directory, 'private')), false);
    assert.equal(store.read(), null);
  } finally { rmSync(directory, {recursive: true, force: true}); }
});

test('a page outside the updater dialog cannot read or replace update credentials', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'rabbit-updater-'));
  try {
    const handlers = new Map();
    createDesktopUpdater({app: {getPath: () => directory}, ipcMain: {handle: (name: string, callback: unknown) => handlers.set(name, callback)}, safeStorage: storage});
    const foreign = {sender: {}, senderFrame: {url: 'http://localhost:47831'}};
    await assert.rejects(handlers.get('magicrabbit-update-save')(foreign, TOKEN));
    assert.throws(() => handlers.get('magicrabbit-update-disconnect')(foreign));
    assert.throws(() => handlers.get('magicrabbit-update-open-guide')(foreign));
    assert.equal(existsSync(path.join(directory, 'private')), false);
  } finally { rmSync(directory, {recursive: true, force: true}); }
});

test('declining an update does not download or install it and credentials are not forwarded across origins', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'rabbit-updater-'));
  try {
    createCredentialStore(storage, directory).write(TOKEN);
    let instance: any;
    class FakeUpdater extends EventEmitter {
      downloads = 0;
      installs = 0;
      autoDownload = true;
      autoInstallOnAppQuit = true;
      crossOriginHeaders: string[] = ['Authorization'];
      constructor(public options: unknown) { super(); instance = this; }
      async checkForUpdates() { this.emit('update-available'); return {updateInfo: {version: '1.0.2'}}; }
      async downloadUpdate() { this.downloads++; }
      quitAndInstall() { this.installs++; }
    }
    const updater = createDesktopUpdater({
      app: {getPath: () => directory, isPackaged: true, getVersion: () => '1.0.1'},
      ipcMain: {handle: () => {}}, safeStorage: storage, NsisUpdater: FakeUpdater,
      dialog: {showMessageBox: async () => ({response: 1})}, getWindow: () => ({setProgressBar: () => {}}),
    });
    await updater.check(true);
    assert.equal(instance.autoDownload, false);
    assert.equal(instance.autoInstallOnAppQuit, false);
    assert.equal(instance.downloads, 0);
    assert.equal(instance.installs, 0);
    assert.deepEqual(instance.crossOriginHeaders, []);
  } finally { rmSync(directory, {recursive: true, force: true}); }
});

test('the installed HTTP runtime strips authentication when GitHub redirects to its asset host', () => {
  const {HttpExecutor} = require('builder-util-runtime');
  const options = {protocol: 'https:', hostname: 'api.github.com', path: '/repos/owner/repo/releases/assets/1',
    headers: {authorization: `token ${TOKEN}`, accept: 'application/octet-stream'}};
  const redirected = HttpExecutor.prepareRedirectUrlOptions('https://release-assets.githubusercontent.com/example', options);
  assert.equal(redirected.headers.authorization, undefined);
  assert.equal(redirected.headers.accept, 'application/octet-stream');
  assert.equal(options.headers.authorization, `token ${TOKEN}`);
});
