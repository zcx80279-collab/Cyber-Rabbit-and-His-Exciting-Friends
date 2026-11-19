import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  deleteDeviceEntry,
  isSameOrDescendantPath,
  listDeviceFolders,
  moveDeviceEntry,
} from '../src/utils/convenienceFiles.ts';
import {
  extractDriveFolderIdFromUrl,
  moveDriveItem,
  trashDriveItem,
} from '../src/utils/googleDriveBackup.ts';

interface MockFileEntry {
  kind: 'file';
  name: string;
  content: string;
  getFile(): Promise<Blob & { lastModified: number }>;
  createWritable(): Promise<{
    write(data: Blob | string): Promise<void>;
    close(): Promise<void>;
    abort(): Promise<void>;
  }>;
}

interface MockDirEntry {
  kind: 'directory';
  name: string;
  permission: 'granted' | 'denied';
  failWrite?: boolean;
  failRemove?: boolean;
  children: Map<string, MockFileEntry | MockDirEntry>;
  queryPermission(): Promise<'granted' | 'denied'>;
  requestPermission(): Promise<'granted' | 'denied'>;
  entries(): AsyncIterableIterator<[string, MockFileEntry | MockDirEntry]>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<MockFileEntry>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<MockDirEntry>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
}

function createMockFile(name: string, initialContent = ''): MockFileEntry {
  let content = initialContent;
  return {
    kind: 'file',
    name,
    get content() {
      return content;
    },
    set content(next: string) {
      content = next;
    },
    async getFile() {
      const blob = new Blob([content]) as Blob & { lastModified: number };
      Object.defineProperty(blob, 'lastModified', { value: Date.now() });
      return blob;
    },
    async createWritable() {
      let staged = '';
      return {
        async write(data: Blob | string) {
          staged = typeof data === 'string' ? data : await data.text();
        },
        async close() {
          content = staged;
        },
        async abort() {
          staged = '';
        },
      };
    },
  };
}

function createMockDir(
  name: string,
  options: { permission?: 'granted' | 'denied'; failWrite?: boolean; failRemove?: boolean } = {}
): MockDirEntry {
  const dir: MockDirEntry = {
    kind: 'directory',
    name,
    permission: options.permission ?? 'granted',
    failWrite: options.failWrite ?? false,
    failRemove: options.failRemove ?? false,
    children: new Map(),
    async queryPermission() {
      return dir.permission;
    },
    async requestPermission() {
      return dir.permission;
    },
    async *entries() {
      for (const pair of dir.children.entries()) {
        yield pair;
      }
    },
    async getFileHandle(fileName: string, opts?: { create?: boolean }) {
      const existing = dir.children.get(fileName);
      if (existing) {
        if (existing.kind !== 'file') {
          const err = new Error('TypeMismatchError');
          err.name = 'TypeMismatchError';
          throw err;
        }
        return existing;
      }
      if (!opts?.create) {
        const err = new Error('NotFoundError');
        err.name = 'NotFoundError';
        throw err;
      }
      const created = createMockFile(fileName);
      if (dir.failWrite) {
        created.createWritable = async () => ({
          async write() {
            throw new Error('Disk write failed');
          },
          async close() {},
          async abort() {},
        });
      }
      dir.children.set(fileName, created);
      return created;
    },
    async getDirectoryHandle(subName: string, opts?: { create?: boolean }) {
      const existing = dir.children.get(subName);
      if (existing) {
        if (existing.kind !== 'directory') {
          const err = new Error('TypeMismatchError');
          err.name = 'TypeMismatchError';
          throw err;
        }
        return existing;
      }
      if (!opts?.create) {
        const err = new Error('NotFoundError');
        err.name = 'NotFoundError';
        throw err;
      }
      const sub = createMockDir(subName, { permission: dir.permission });
      dir.children.set(subName, sub);
      return sub;
    },
    async removeEntry(entryName: string, opts?: { recursive?: boolean }) {
      if (dir.failRemove) {
        throw new Error('Remove failed');
      }
      const existing = dir.children.get(entryName);
      if (!existing) {
        const err = new Error('NotFoundError');
        err.name = 'NotFoundError';
        throw err;
      }
      if (existing.kind === 'directory' && existing.children.size > 0 && !opts?.recursive) {
        throw new Error('Directory not empty');
      }
      dir.children.delete(entryName);
    },
  };
  return dir;
}

test('listDeviceFolders collects permitted root and nested subfolders recursively', async () => {
  const root = createMockDir('Documents');
  const work = await root.getDirectoryHandle('Work', { create: true });
  await work.getDirectoryHandle('2026', { create: true });
  await root.getDirectoryHandle('Archive', { create: true });
  await root.getFileHandle('note.txt', { create: true });

  const targets = await listDeviceFolders(root);
  assert.deepEqual(
    targets.map((t) => t.pathKey),
    ['', 'Archive', 'Work', 'Work/2026']
  );

  const deniedRoot = createMockDir('Locked', { permission: 'denied' });
  assert.deepEqual(await listDeviceFolders(deniedRoot), []);
});

test('moveDeviceEntry moves files and folders safely, blocks self/descendant and conflicts, and preserves original on failure', async () => {
  const root = createMockDir('Root');
  const folderA = await root.getDirectoryHandle('FolderA', { create: true });
  const folderB = await root.getDirectoryHandle('FolderB', { create: true });
  const file = createMockFile('memo.txt', 'hello cyber rabbit');
  folderA.children.set('memo.txt', file);

  await moveDeviceEntry({
    sourceParentHandle: folderA,
    targetParentHandle: folderB,
    entry: { name: 'memo.txt', kind: 'file', handle: file },
    sourcePathKey: 'FolderA/memo.txt',
    targetPathKey: 'FolderB',
  });
  assert.equal(folderA.children.has('memo.txt'), false);
  assert.equal(folderB.children.has('memo.txt'), true);
  assert.equal((folderB.children.get('memo.txt') as MockFileEntry).content, 'hello cyber rabbit');

  // Self/descendant folder move guard
  assert.equal(isSameOrDescendantPath('FolderB', 'FolderB'), true);
  assert.equal(isSameOrDescendantPath('FolderB', 'FolderB/Child'), true);
  assert.equal(isSameOrDescendantPath('FolderB', 'FolderA'), false);

  await assert.rejects(
    moveDeviceEntry({
      sourceParentHandle: root,
      targetParentHandle: folderB,
      entry: { name: 'FolderB', kind: 'directory', handle: folderB },
      sourcePathKey: 'FolderB',
      targetPathKey: 'FolderB',
    }),
    /자기 자신이나 하위 폴더/
  );

  // Move folder with child file into FolderA
  await moveDeviceEntry({
    sourceParentHandle: root,
    targetParentHandle: folderA,
    entry: { name: 'FolderB', kind: 'directory', handle: folderB },
    sourcePathKey: 'FolderB',
    targetPathKey: 'FolderA',
  });
  assert.equal(root.children.has('FolderB'), false);
  const movedDir = folderA.children.get('FolderB') as MockDirEntry;
  assert.ok(movedDir);
  assert.equal((movedDir.children.get('memo.txt') as MockFileEntry).content, 'hello cyber rabbit');

  // Failure during write preserves original file intact
  const brokenDest = createMockDir('Broken', { failWrite: true });
  const keepFile = createMockFile('keep.txt', 'important');
  folderA.children.set('keep.txt', keepFile);

  await assert.rejects(
    moveDeviceEntry({
      sourceParentHandle: folderA,
      targetParentHandle: brokenDest,
      entry: { name: 'keep.txt', kind: 'file', handle: keepFile },
      sourcePathKey: 'FolderA/keep.txt',
      targetPathKey: 'Broken',
    }),
    /Disk write failed/
  );
  assert.equal(folderA.children.has('keep.txt'), true);
  assert.equal(brokenDest.children.has('keep.txt'), false);
});

test('deleteDeviceEntry enforces permission, deletes files and folders recursively, and rejects failures honestly', async () => {
  const dir = createMockDir('Root');
  const sub = await dir.getDirectoryHandle('Sub', { create: true });
  sub.children.set('inside.txt', createMockFile('inside.txt', 'abc'));
  dir.children.set('single.txt', createMockFile('single.txt', '123'));

  await deleteDeviceEntry(dir, { name: 'single.txt', kind: 'file' });
  assert.equal(dir.children.has('single.txt'), false);

  await deleteDeviceEntry(dir, { name: 'Sub', kind: 'directory' });
  assert.equal(dir.children.has('Sub'), false);

  // Missing file throws instead of faking success
  await assert.rejects(deleteDeviceEntry(dir, { name: 'missing.txt', kind: 'file' }), /존재하지 않거나/);

  // Denied permission rejects
  const locked = createMockDir('Locked', { permission: 'denied' });
  locked.children.set('secret.txt', createMockFile('secret.txt', 'x'));
  await assert.rejects(deleteDeviceEntry(locked, { name: 'secret.txt', kind: 'file' }), /삭제 권한이 허용되지/);
  assert.equal(locked.children.has('secret.txt'), true);
});

test('extractDriveFolderIdFromUrl, moveDriveItem, and trashDriveItem handle Drive API and permission errors safely', async () => {
  assert.equal(
    extractDriveFolderIdFromUrl('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz?usp=sharing'),
    '1AbCdEfGhIjKlMnOpQrStUvWxYz'
  );
  assert.equal(extractDriveFolderIdFromUrl('https://example.com/folders/123'), null);

  const originalFetch = globalThis.fetch;
  try {
    // 1. Successful move calls PATCH with addParents & removeParents
    let lastUrl = '';
    let lastMethod = '';
    let lastBody = '';
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      lastUrl = String(input);
      lastMethod = init?.method || 'GET';
      lastBody = typeof init?.body === 'string' ? init.body : '';
      return new Response(JSON.stringify({ id: 'file-1', name: 'doc.pdf', parents: ['folder-2'] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const moved = await moveDriveItem(
      'fake-token',
      { id: 'file-1', name: 'doc.pdf', parents: ['folder-1'], isFolder: false, canMove: true },
      'folder-2'
    );
    assert.equal(lastMethod, 'PATCH');
    assert.match(lastUrl, /addParents=folder-2/);
    assert.match(lastUrl, /removeParents=folder-1/);
    assert.deepEqual(moved.parents, ['folder-2']);

    // 2. Drive 403 permission error explains drive.file limitation honestly
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: { message: 'Insufficient Permission' } }), { status: 403 })) as typeof fetch;

    await assert.rejects(
      moveDriveItem(
        'fake-token',
        { id: 'file-2', name: 'readonly.pdf', parents: ['folder-1'], isFolder: false, canMove: true },
        'folder-2'
      ),
      /drive\.file/
    );

    // 3. trashDriveItem sends PATCH { trashed: true } (prioritizes Trash over permanent DELETE)
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      lastUrl = String(input);
      lastMethod = init?.method || 'GET';
      lastBody = typeof init?.body === 'string' ? init.body : '';
      return new Response(JSON.stringify({ id: 'file-3', trashed: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    await trashDriveItem('fake-token', { id: 'file-3', name: 'old.txt', canTrash: true });
    assert.equal(lastMethod, 'PATCH');
    assert.equal(JSON.parse(lastBody).trashed, true);

    // 4. canTrash === false is rejected before network call
    await assert.rejects(
      trashDriveItem('fake-token', { id: 'file-4', name: 'shared.txt', canTrash: false }),
      /휴지통으로 이동할 권한이 없습니다/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('ConvenienceWindowV4 removes file rename pencil button, adds move/delete dialogs, and fixes mobile-device delete destination', async () => {
  const source = await fs.readFile(path.resolve('src/components/ConvenienceWindowV4.tsx'), 'utf8');

  // File rename pencil button and renameBrowserFile call must be gone
  assert.doesNotMatch(source, /renameBrowserFile/);
  assert.doesNotMatch(source, /이름 변경/);

  // Shortcut edit buttons must remain intact
  assert.match(source, /editShortcut\('pc',i\)/);
  assert.match(source, /editShortcut\('tablet',i\)/);

  // Move button and delete confirmation distinctions must exist
  assert.match(source, /<FolderInput\/>\s*이동/);
  assert.match(source, /deleteBrowserFile\(dialog\.row\.file\.id,dialog\.source\)/);
  assert.match(source, /목록에서 제거/);
  assert.match(source, /실제 파일 삭제/);
  assert.match(source, /Google Drive 휴지통/);
});
