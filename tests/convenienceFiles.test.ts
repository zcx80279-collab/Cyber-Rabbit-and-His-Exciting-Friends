import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AndroidDevicePermissionError,
  CONVENIENCE_ACTIVE_LOCATION_KEY,
  CONVENIENCE_DROP_TARGET_KEY,
  CONVENIENCE_FILES_KEY,
  CONVENIENCE_FOLDERS_KEY,
  DEFAULT_VAULT_LOCATION_ID,
  type CapacitorDeviceFolderPlugin,
  applyMovedFileRegistrationUpdate,
  createAndroidDeviceSubfolder,
  createVaultSubfolder,
  deleteAndroidDeviceEntry,
  deleteVaultEntry,
  extractDriveFolderId,
  formatFileTypeAndDate,
  getDropTargetDisplayLabel,
  getLocationDropdownLabel,
  hydrateConvenienceFileStorage,
  hydrateDropTarget,
  importFallbackDeviceFolderFiles,
  listAndroidDeviceDirectoryItems,
  listVaultItems,
  moveAndroidDeviceFile,
  moveVaultEntry,
  pickAndroidDeviceFolder,
  readActiveLocationIdSync,
  readAndroidDeviceFileAsBlob,
  readConvenienceFilesSync,
  readConvenienceLocationsSync,
  readDropTargetSync,
  renameAndroidDeviceEntry,
  renameVaultEntry,
  sanitizeConvenienceDropTarget,
  sanitizeConvenienceFiles,
  sanitizeConvenienceLocations,
  saveActiveLocationId,
  saveConvenienceFiles,
  saveConvenienceLocations,
  saveDropTarget,
  writeFilesToAndroidDeviceDirectory,
} from '../src/utils/convenienceFiles';
import { patchMainActivityJava } from '../scripts/configure-android-manifest.mjs';
import { clearCrossPlatformMemoryCache } from '../src/utils/crossPlatformStorage';
import { sanitizeLegacyStorage } from '../src/utils/storageSanitizer';
import { shouldExcludeLocalStorageKey } from '../src/utils/localBackupSchema';
import { isRetiredStorageKey } from '../src/utils/retiredFeatures';

function withMockBrowserEnv(
  fn: (ctx: { storage: Map<string, string>; events: Array<{ type: string; detail: unknown }> }) => Promise<void> | void
) {
  const storage = new Map<string, string>();
  const events: Array<{ type: string; detail: unknown }> = [];
  const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prevIndexedDb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');

  const store: Storage = {
    get length() {
      return storage.size;
    },
    clear: () => storage.clear(),
    key: (i: number) => Array.from(storage.keys())[i] ?? null,
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, String(value));
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
  };

  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: store });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      dispatchEvent: (event: any) => {
        events.push({ type: event?.type || '', detail: event?.detail });
        return true;
      },
    },
  });
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: undefined });
  clearCrossPlatformMemoryCache();

  const cleanup = () => {
    clearCrossPlatformMemoryCache();
    if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
    else delete (globalThis as any).window;
    if (prevStorage) Object.defineProperty(globalThis, 'localStorage', prevStorage);
    else delete (globalThis as any).localStorage;
    if (prevIndexedDb) Object.defineProperty(globalThis, 'indexedDB', prevIndexedDb);
    else delete (globalThis as any).indexedDB;
  };

  return Promise.resolve()
    .then(() => fn({ storage, events }))
    .finally(cleanup);
}

test('extractDriveFolderId parses Drive URLs, query params, root, and raw IDs safely', () => {
  assert.equal(
    extractDriveFolderId('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz'),
    '1AbCdEfGhIjKlMnOpQrStUvWxYz'
  );
  assert.equal(
    extractDriveFolderId('https://drive.google.com/drive/u/0/folders/1AbCdEfGhIjKlMnOpQr?usp=sharing'),
    '1AbCdEfGhIjKlMnOpQr'
  );
  assert.equal(
    extractDriveFolderId('https://drive.google.com/open?id=1XyZ_12345-abcde'),
    '1XyZ_12345-abcde'
  );
  assert.equal(extractDriveFolderId('1RawFolderId_98765'), '1RawFolderId_98765');
  assert.equal(extractDriveFolderId('root'), 'root');
  assert.equal(extractDriveFolderId('short'), null);
  assert.equal(extractDriveFolderId('https://example.com/not-drive'), null);
});

test('convenience file/folder keys are preserved by sanitizer, backup schema, and retired-feature checks', () => {
  for (const key of [CONVENIENCE_FOLDERS_KEY, CONVENIENCE_FILES_KEY, CONVENIENCE_ACTIVE_LOCATION_KEY]) {
    assert.equal(shouldExcludeLocalStorageKey(key), false, `${key} should be backed up`);
    assert.equal(isRetiredStorageKey(key), false, `${key} should not be retired`);
  }

  return withMockBrowserEnv(({ storage }) => {
    localStorage.setItem(CONVENIENCE_FOLDERS_KEY, JSON.stringify([{ id: 'dev-1', kind: 'device', name: '새 폴더' }]));
    localStorage.setItem(CONVENIENCE_FILES_KEY, JSON.stringify([{ id: 'f-1', name: 'memo.txt' }]));
    localStorage.setItem(CONVENIENCE_ACTIVE_LOCATION_KEY, 'dev-1');
    sanitizeLegacyStorage(localStorage);

    assert.ok(storage.has(CONVENIENCE_FOLDERS_KEY));
    assert.ok(storage.has(CONVENIENCE_FILES_KEY));
    assert.ok(storage.has(CONVENIENCE_ACTIVE_LOCATION_KEY));
  });
});

test('location registration, dropdown labels, and hydration keep existing registered data intact', async () => {
  await withMockBrowserEnv(async ({ events }) => {
    const savedLocs = await saveConvenienceLocations([
      {
        id: 'dev-1',
        kind: 'device',
        name: '새 폴더',
        handleKey: 'device-dir-1',
        createdAt: '2026-11-16T09:00:00.000Z',
      },
      {
        id: 'drive-1',
        kind: 'drive',
        name: '시나리오 자료',
        driveFolderId: '1AbCdEfGhIjKlMnOp',
        createdAt: '2026-11-16T09:05:00.000Z',
      },
    ]);

    assert.equal(savedLocs.length, 3); // device + drive + default vault
    assert.equal(getLocationDropdownLabel(savedLocs[0]), '기기 · 새 폴더');
    assert.equal(getLocationDropdownLabel(savedLocs[1]), 'Drive · 시나리오 자료');
    assert.equal(savedLocs[2].id, DEFAULT_VAULT_LOCATION_ID);
    assert.ok(events.some((e) => e.type === 'omnis-convenience-updated'));

    saveActiveLocationId('drive-1');
    assert.equal(readActiveLocationIdSync(), 'drive-1');
    assert.equal(readConvenienceLocationsSync().length, 3);

    const hydrated = await hydrateConvenienceFileStorage();
    assert.equal(hydrated.locations.length, 3);
    assert.equal(hydrated.activeLocationId, 'drive-1');
  });
});

test('vault subfolder creation, file listing, renaming, moving, and deletion work cleanly', async () => {
  await withMockBrowserEnv(async () => {
    const seed = sanitizeConvenienceFiles([
      {
        id: 'file-1',
        locationId: DEFAULT_VAULT_LOCATION_ID,
        folderPath: '',
        name: 'outline.md',
        kind: 'file',
        mimeType: 'text/markdown',
        size: 2048,
        modifiedAt: '2026-11-23T08:00:00.000Z',
        storageKind: 'idb',
        storageRef: 'blob-file-1',
      },
    ]);
    await saveConvenienceFiles(seed);
    assert.equal(readConvenienceFilesSync().length, 1);

    const withSub = await createVaultSubfolder(seed, DEFAULT_VAULT_LOCATION_ID, [], '초안');
    const rootItems = listVaultItems(withSub, DEFAULT_VAULT_LOCATION_ID, []);
    assert.equal(rootItems.length, 2);
    assert.equal(rootItems[0].kind, 'folder');
    assert.equal(rootItems[0].name, '초안');
    assert.equal(rootItems[1].name, 'outline.md');
    assert.ok(formatFileTypeAndDate(rootItems[1]).startsWith('MD · 2.0 KB'));

    const moved = await moveVaultEntry(withSub, 'file-1', DEFAULT_VAULT_LOCATION_ID, '초안');
    assert.equal(listVaultItems(moved, DEFAULT_VAULT_LOCATION_ID, []).length, 1);
    assert.equal(listVaultItems(moved, DEFAULT_VAULT_LOCATION_ID, ['초안']).length, 1);

    // Renaming parent folder updates child folderPath
    const subId = withSub.find((e) => e.kind === 'folder')!.id;
    const renamed = await renameVaultEntry(moved, subId, '최종원고');
    assert.equal(listVaultItems(renamed, DEFAULT_VAULT_LOCATION_ID, ['최종원고']).length, 1);

    // Deleting parent folder cascades to descendants
    const afterDelete = await deleteVaultEntry(renamed, subId);
    assert.equal(afterDelete.length, 0);
  });
});

test('sanitizeConvenienceLocations filters malformed Drive locations without folderId and preserves Android treeUri', () => {
  const cleaned = sanitizeConvenienceLocations([
    { id: 'bad-drive', kind: 'drive', name: 'No ID' },
    { id: 'good-drive', kind: 'drive', name: 'Valid', driveFolderId: '1ValidDriveFolderId' },
    {
      id: 'android-dev-1',
      kind: 'device',
      name: '내문서',
      treeUri: 'content://com.android.externalstorage.documents/tree/primary%3ADocuments',
    },
    {
      id: 'android-dev-blank',
      kind: 'device',
      name: '공백URI',
      treeUri: '   ',
    },
  ]);
  assert.equal(cleaned.some((l) => l.id === 'bad-drive'), false);
  assert.equal(cleaned.some((l) => l.id === 'good-drive'), true);
  assert.equal(cleaned.some((l) => l.id === DEFAULT_VAULT_LOCATION_ID), true);

  const androidLoc = cleaned.find((l) => l.id === 'android-dev-1');
  assert.ok(androidLoc);
  assert.equal(androidLoc.treeUri, 'content://com.android.externalstorage.documents/tree/primary%3ADocuments');

  const blankLoc = cleaned.find((l) => l.id === 'android-dev-blank');
  assert.ok(blankLoc);
  assert.equal(blankLoc.treeUri, undefined);
});

test('Android SAF DeviceFolder bridge helpers handle folder picking, listing, chunked writes, CRUD, and permission errors', async () => {
  const calls: Array<{ method: string; args: unknown }> = [];
  const appendedChunks: string[] = [];

  const mockPlugin: CapacitorDeviceFolderPlugin = {
    async pickDeviceFolder() {
      calls.push({ method: 'pickDeviceFolder', args: null });
      return {
        ok: true,
        treeUri: 'content://com.android.externalstorage.documents/tree/primary%3ADownload',
        name: 'Download',
      };
    },
    async listFolderEntries(args) {
      calls.push({ method: 'listFolderEntries', args });
      if (args.pathSegments[0] === 'locked') {
        return { ok: false, needsPermission: true, error: '권한이 만료되었어요.' };
      }
      return {
        ok: true,
        entries: [
          {
            documentId: 'doc-file-1',
            name: 'notes.txt',
            kind: 'file',
            mimeType: 'text/plain',
            size: 120,
            modifiedAt: '2026-11-23T10:00:00.000Z',
          },
          {
            documentId: 'doc-dir-1',
            name: '원고',
            kind: 'folder',
            mimeType: 'vnd.android.document/directory',
            size: 0,
            modifiedAt: '2026-11-23T09:00:00.000Z',
          },
        ],
      };
    },
    async createSubfolder(args) {
      calls.push({ method: 'createSubfolder', args });
      return { ok: true, documentId: 'doc-dir-new', name: args.folderName };
    },
    async beginWriteFile() {
      calls.push({ method: 'beginWriteFile', args: null });
      return { ok: true, uploadId: 'up-1' };
    },
    async appendWriteChunk(args) {
      appendedChunks.push(args.dataBase64);
      return { ok: true };
    },
    async commitWriteFile(args) {
      calls.push({ method: 'commitWriteFile', args });
      return { ok: true, documentId: 'doc-written-1' };
    },
    async abortWriteFile(args) {
      calls.push({ method: 'abortWriteFile', args });
      return { ok: true };
    },
    async openDocument() {
      return { ok: true };
    },
    async beginReadFile() {
      return { ok: true, readId: 'r-1', byteLength: 0 };
    },
    async readFileChunk() {
      return { ok: true, dataBase64: '', bytesRead: 0, eof: true };
    },
    async closeReadFile() {
      return { ok: true };
    },
    async renameEntry(args) {
      calls.push({ method: 'renameEntry', args });
      return { ok: true, documentId: args.documentId };
    },
    async deleteEntry(args) {
      calls.push({ method: 'deleteEntry', args });
      return { ok: true };
    },
    async moveEntry(args) {
      calls.push({ method: 'moveEntry', args });
      return { ok: true };
    },
    async releaseFolderPermission(args) {
      calls.push({ method: 'releaseFolderPermission', args });
      return { ok: true };
    },
  };

  const picked = await pickAndroidDeviceFolder(mockPlugin);
  assert.equal(picked.canceled, false);
  assert.equal(picked.name, 'Download');
  assert.ok(picked.treeUri?.startsWith('content://'));

  const items = await listAndroidDeviceDirectoryItems(picked.treeUri!, [], mockPlugin);
  assert.equal(items.length, 2);
  // Folders sort before files
  assert.equal(items[0].kind, 'folder');
  assert.equal(items[0].name, '원고');
  assert.equal(items[1].kind, 'file');
  assert.equal(items[1].androidTreeUri, picked.treeUri);
  assert.equal(items[1].androidDocId, 'doc-file-1');

  await assert.rejects(
    () => listAndroidDeviceDirectoryItems(picked.treeUri!, ['locked'], mockPlugin),
    (err: unknown) => err instanceof AndroidDevicePermissionError
  );

  // Write a >384KB file to confirm multi-chunk streaming
  const bigBytes = new Uint8Array(450 * 1024);
  bigBytes.fill(65);
  const bigFile = new File([bigBytes], 'big.bin', { type: 'application/octet-stream' });
  const writtenCount = await writeFilesToAndroidDeviceDirectory(picked.treeUri!, ['원고'], [bigFile], mockPlugin);
  assert.equal(writtenCount, 1);
  assert.equal(appendedChunks.length, 2);

  await createAndroidDeviceSubfolder(picked.treeUri!, [], '하위폴더', mockPlugin);
  await renameAndroidDeviceEntry(picked.treeUri!, 'doc-file-1', 'notes-v2.txt', mockPlugin);
  await moveAndroidDeviceFile(picked.treeUri!, [], items[1], '원고', mockPlugin);
  await deleteAndroidDeviceEntry(picked.treeUri!, 'doc-file-1', mockPlugin);

  assert.ok(calls.some((c) => c.method === 'createSubfolder'));
  assert.ok(calls.some((c) => c.method === 'renameEntry'));
  assert.ok(calls.some((c) => c.method === 'moveEntry'));
  assert.ok(calls.some((c) => c.method === 'deleteEntry'));
});

test('patchMainActivityJava registers DeviceFolderPlugin idempotently alongside LocalBackupPlugin and GoogleAuthPlugin', () => {
  const sampleMainActivity = [
    'package com.cyberrabbit.os;',
    '',
    'import com.getcapacitor.BridgeActivity;',
    '',
    'public class MainActivity extends BridgeActivity {}',
  ].join('\n');

  const patchedOnce = patchMainActivityJava(sampleMainActivity);
  assert.ok(patchedOnce.includes('registerPlugin(LocalBackupPlugin.class);'));
  assert.ok(patchedOnce.includes('registerPlugin(GoogleAuthPlugin.class);'));
  assert.ok(patchedOnce.includes('registerPlugin(DeviceFolderPlugin.class);'));

  const patchedTwice = patchMainActivityJava(patchedOnce);
  assert.equal(patchedTwice, patchedOnce);
});

test('independent File Drop target persists separately from active viewer location and is preserved by backup checks', async () => {
  assert.equal(shouldExcludeLocalStorageKey(CONVENIENCE_DROP_TARGET_KEY), false);
  assert.equal(isRetiredStorageKey(CONVENIENCE_DROP_TARGET_KEY), false);
  assert.equal(sanitizeConvenienceDropTarget({ kind: 'invalid', id: 'x' }), null);
  assert.equal(getDropTargetDisplayLabel(null), '위치 미지정');

  await withMockBrowserEnv(async ({ storage }) => {
    saveActiveLocationId('viewer-folder-1');
    const saved = await saveDropTarget({
      kind: 'device',
      id: 'drop-android-1',
      name: 'Downloads',
      treeUri: 'content://com.android.externalstorage.documents/tree/primary%3ADownload',
      updatedAt: '2026-11-23T12:00:00.000Z',
    });

    assert.ok(saved);
    assert.equal(getDropTargetDisplayLabel(saved), '기기 · Downloads');
    assert.equal(readActiveLocationIdSync(), 'viewer-folder-1');
    assert.equal(readDropTargetSync()?.id, 'drop-android-1');

    sanitizeLegacyStorage(localStorage);
    assert.ok(storage.has(CONVENIENCE_DROP_TARGET_KEY));

    const hydrated = await hydrateDropTarget();
    assert.equal(hydrated?.treeUri, 'content://com.android.externalstorage.documents/tree/primary%3ADownload');

    await saveDropTarget(null);
    assert.equal(readDropTargetSync(), null);
    assert.equal(readActiveLocationIdSync(), 'viewer-folder-1');
  });
});

test('importFallbackDeviceFolderFiles preserves nested subfolders and supports moving and deleting entries', async () => {
  await withMockBrowserEnv(async () => {
    const rootFile = new File(['hello'], 'readme.txt', { type: 'text/plain' });
    Object.defineProperty(rootFile, 'webkitRelativePath', { value: '내폴더/readme.txt' });

    const nestedFile = new File(['chapter 1'], 'ch1.md', { type: 'text/markdown' });
    Object.defineProperty(nestedFile, 'webkitRelativePath', { value: '내폴더/원고/초안/ch1.md' });

    const saved = await importFallbackDeviceFolderFiles({
      existingFiles: [],
      locationId: 'device-local-1',
      files: [rootFile, nestedFile],
    });

    const rootItems = listVaultItems(saved, 'device-local-1', []);
    assert.equal(rootItems.length, 2);
    assert.equal(rootItems[0].kind, 'folder');
    assert.equal(rootItems[0].name, '원고');
    assert.equal(rootItems[1].kind, 'file');
    assert.equal(rootItems[1].name, 'readme.txt');

    const nestedItems = listVaultItems(saved, 'device-local-1', ['원고', '초안']);
    assert.equal(nestedItems.length, 1);
    assert.equal(nestedItems[0].name, 'ch1.md');

    // Move rootFile into '원고' subfolder
    const moved = await moveVaultEntry(saved, rootItems[1].refId, 'device-local-1', '원고');
    assert.equal(listVaultItems(moved, 'device-local-1', []).length, 1);
    assert.ok(listVaultItems(moved, 'device-local-1', ['원고']).some((i) => i.name === 'readme.txt'));

    // Delete '원고' cascades to nested folders/files
    const afterDelete = await deleteVaultEntry(moved, rootItems[0].refId);
    assert.equal(afterDelete.length, 0);
  });
});

test('readAndroidDeviceFileAsBlob streams multi-chunk data and closes read session cleanly', async () => {
  let closedReadId = '';
  const chunks = [btoa('hello '), btoa('cyber world')];
  let idx = 0;

  const mockPlugin = {
    async beginReadFile() {
      return { ok: true, readId: 'read-42', byteLength: 17 };
    },
    async readFileChunk() {
      const dataBase64 = chunks[idx] || '';
      const bytesRead = atob(dataBase64).length;
      idx++;
      return { ok: true, dataBase64, bytesRead, eof: idx >= chunks.length };
    },
    async closeReadFile(opts: { readId: string }) {
      closedReadId = opts.readId;
      return { ok: true };
    },
  } as unknown as CapacitorDeviceFolderPlugin;

  const blob = await readAndroidDeviceFileAsBlob('content://tree/test', 'doc-1', 'text/plain', mockPlugin);
  assert.equal(await blob.text(), 'hello cyber world');
  assert.equal(closedReadId, 'read-42');
});

test('desktopPath is preserved by sanitizers and applyMovedFileRegistrationUpdate refreshes registered file path after move', () => {
  const locs = sanitizeConvenienceLocations([
    {
      id: 'dev-d-drive',
      kind: 'device',
      name: 'WorkFiles',
      desktopPath: 'D:\\WorkFiles',
      createdAt: '2026-11-24T00:00:00.000Z',
    },
  ]);
  const matchedLoc = locs.find((l) => l.id === 'dev-d-drive');
  assert.equal(matchedLoc?.desktopPath, 'D:\\WorkFiles');

  const dropTarget = sanitizeConvenienceDropTarget({
    kind: 'device',
    id: 'drop-1',
    name: 'DropOut',
    desktopPath: 'D:\\DropOut',
  });
  assert.equal(dropTarget?.desktopPath, 'D:\\DropOut');

  const existingFiles = sanitizeConvenienceFiles([
    {
      id: 'reg-file-1',
      locationId: DEFAULT_VAULT_LOCATION_ID,
      folderPath: '초안',
      name: 'script.txt',
      kind: 'file',
      mimeType: 'text/plain',
      size: 128,
      modifiedAt: '2026-11-24T00:00:00.000Z',
      storageKind: 'handle',
      storageRef: 'old-ref',
    },
  ]);

  const result = applyMovedFileRegistrationUpdate({
    existingFiles,
    movedItem: {
      id: 'reg-file-1',
      name: 'script.txt',
      kind: 'file',
      mimeType: 'text/plain',
      size: 128,
      modifiedAt: '2026-11-24T00:00:00.000Z',
      source: 'vault',
      refId: 'reg-file-1',
      vaultRecord: existingFiles[0],
    },
    sourceLocationId: DEFAULT_VAULT_LOCATION_ID,
    destLocationId: 'dev-d-drive',
    destFolderPath: '',
    destDesktopPath: 'D:\\WorkFiles\\script.txt',
    destStorageKind: 'handle',
    destStorageRef: '',
    size: 128,
  });

  assert.equal(result.updated, true);
  assert.equal(result.nextFiles[0].locationId, 'dev-d-drive');
  assert.equal(result.nextFiles[0].folderPath, '');
  assert.equal(result.nextFiles[0].desktopPath, 'D:\\WorkFiles\\script.txt');
  assert.equal(result.nextFiles[0].storageRef, undefined);
});

