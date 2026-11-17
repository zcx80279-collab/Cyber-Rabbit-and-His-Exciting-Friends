import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {nativeBackupDirectory, backupFileInfo} from '../src/utils/desktopBackup';
import {writeToFileHandle} from '../src/utils/fileSync';
const require = createRequire(import.meta.url);
const {createBackupService, registerBackupIPC} = require('../desktop/backup.cjs');
async function fixture() {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'rabbit-backup-'));
  const folder = path.join(root, 'chosen');
  await fs.mkdir(folder);
  return {root, folder, userData: path.join(root, 'profile')};
}
async function cleanup(root: string) {
  const target = path.resolve(root);
  assert.equal(path.dirname(target), path.resolve(tmpdir()));
  assert.match(path.basename(target), /^rabbit-backup-/);
  await fs.rm(target, {recursive: true, force: true});
}

test('chosen-folder backups round-trip through the renderer adapter and keep the connection after restart', async () => {
  const f = await fixture();
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  try {
    const service = createBackupService({...f, chooseDirectory: async () => f.folder});
    const directory = await service.select();
    Object.defineProperty(globalThis, 'window', {configurable: true, value: {cyberRabbitBackup: {
      current: () => service.current(), stat: (...args: any[]) => service.stat(...args),
      list: (...args: any[]) => service.list(...args), read: (...args: any[]) => service.read(...args), write: (...args: any[]) => service.write(...args),
    }}});
    const handle = nativeBackupDirectory(directory);
    const fileHandle = await handle.getFileHandle('siriana_main.json', {create: true});
    const payload = {folders: [{name: '테스트 자료'}], imageAssets: [], zoneImages: {main: null}};
    await writeToFileHandle(fileHandle, new Blob([JSON.stringify(payload)]));
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.folder, 'siriana_main.json'), 'utf8')), payload);
    assert.deepEqual(JSON.parse(await (await fileHandle.getFile()).text()), payload);
    assert.equal((await backupFileInfo(fileHandle)).size > 0, true);
    const restarted = createBackupService({...f, chooseDirectory: async () => null});
    assert.deepEqual(await restarted.current(), directory);
    assert.equal((await restarted.list(directory.id))[0].name, 'siriana_main.json');
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow); else Reflect.deleteProperty(globalThis, 'window');
    await cleanup(f.root);
  }
});

test('canceling a folder chooser preserves the existing connection and an old handle cannot write into a new selection', async () => {
  const f = await fixture();
  try {
    let choice: string | null = f.folder;
    const service = createBackupService({...f, chooseDirectory: async () => choice});
    const old = await service.select();
    choice = null;
    assert.equal(await service.select(), null);
    assert.deepEqual(await service.current(), old);
    choice = path.join(f.root, 'other'); await fs.mkdir(choice);
    const replacement = await service.select();
    await assert.rejects(service.write(old.id, 'siriana_main.json', '{}'));
    assert.notEqual(replacement.id, old.id);
    assert.deepEqual(await fs.readdir(choice), []);
  } finally { await cleanup(f.root); }
});

test('backup capabilities reject arbitrary paths and unrelated files', async () => {
  const f = await fixture();
  try {
    const service = createBackupService({...f, chooseDirectory: async () => f.folder});
    const directory = await service.select();
    for (const name of ['../outside.json', 'secret.txt', path.join(f.root, 'outside.json')]) {
      await assert.rejects(service.write(directory.id, name, '{}'));
      await assert.rejects(service.read(directory.id, name));
    }
    assert.deepEqual(await fs.readdir(f.folder), []);
  } finally { await cleanup(f.root); }
});

test('failed atomic replacement keeps the previous backup and cleans only its own temporary file', async () => {
  const f = await fixture();
  try {
    const filename = path.join(f.folder, 'siriana_main.json');
    await fs.writeFile(filename, '{"version":"old"}');
    await fs.writeFile(path.join(f.folder, 'keep.txt'), 'keep');
    let fail = true;
    const service = createBackupService({...f, chooseDirectory: async () => f.folder, fsImpl: {...fs,
      rename: async (from: string, to: string) => {
        if (path.basename(to) === 'siriana_main.json' && fail) throw Object.assign(new Error('simulated disk failure'), {code: 'EIO'});
        return fs.rename(from, to);
      },
    }});
    const directory = await service.select();
    await assert.rejects(service.write(directory.id, 'siriana_main.json', '{"version":"new"}'));
    assert.equal(await fs.readFile(filename, 'utf8'), '{"version":"old"}');
    assert.deepEqual((await fs.readdir(f.folder)).sort(), ['keep.txt', 'siriana_main.json']);
    fail = false;
    await service.write(directory.id, 'siriana_main.json', '{"version":"retry"}');
    assert.equal(await fs.readFile(filename, 'utf8'), '{"version":"retry"}');
  } finally { await cleanup(f.root); }
});

test('backup IPC rejects other windows, child frames, and foreign origins before invoking disk operations', async () => {
  const handlers = new Map();
  let calls = 0;
  const frame = {url: 'http://localhost:47831/'};
  const contents = {mainFrame: frame};
  registerBackupIPC({ipcMain: {handle: (name: string, fn: unknown) => handlers.set(name, fn)},
    getWindow: () => ({webContents: contents}), origin: 'http://localhost:47831', service: {write: () => { calls++; }}});
  for (const event of [{sender: {}, senderFrame: frame}, {sender: contents, senderFrame: {url: frame.url}}]) {
    assert.equal((await handlers.get('magicrabbit-backup-write')(event, 'id', 'siriana_main.json', '{}')).ok, false);
  }
  frame.url = 'https://example.com/';
  assert.equal((await handlers.get('magicrabbit-backup-write')({sender: contents, senderFrame: frame})).ok, false);
  assert.equal(calls, 0);
});
