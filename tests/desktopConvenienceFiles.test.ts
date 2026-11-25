import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createDesktopConvenienceFiles, sanitizeSingleEntryName } = require('../desktop/convenienceFiles.cjs');

function createHarness(options?: { authorized?: boolean }) {
  const root = mkdtempSync(path.join(tmpdir(), 'rabbit-desktop-conv-files-'));
  const userDataDir = path.join(root, 'userData');
  const privateDir = path.join(userDataDir, 'private');
  const driveC = path.join(root, 'C_Drive_Docs');
  const driveD = path.join(root, 'D_Drive_Archive');
  mkdirSync(privateDir, { recursive: true });
  mkdirSync(driveC, { recursive: true });
  mkdirSync(driveD, { recursive: true });

  const handlers = new Map<string, (event: unknown, payload?: unknown) => Promise<any>>();
  let nextOpenResult: { canceled: boolean; filePaths: string[] } = { canceled: true, filePaths: [] };

  createDesktopConvenienceFiles({
    app: {
      getPath: (name: string) => {
        if (name === 'userData') return userDataDir;
        return root;
      },
    },
    dialog: {
      showOpenDialog: async () => nextOpenResult,
    },
    ipcMain: {
      handle: (channel: string, cb: (event: unknown, payload?: unknown) => Promise<any>) => {
        handlers.set(channel, cb);
      },
    },
    getWindow: () => ({ isDestroyed: () => false }),
    isAuthorized: () => options?.authorized ?? true,
  });

  const invoke = async (channel: string, payload?: unknown) => {
    const fn = handlers.get(channel);
    assert.ok(fn, `Missing IPC handler: ${channel}`);
    return fn({}, payload);
  };

  return {
    root,
    privateDir,
    driveC,
    driveD,
    invoke,
    setNextOpenResult(res: { canceled: boolean; filePaths: string[] }) {
      nextOpenResult = res;
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

test('sanitizeSingleEntryName blocks traversal and invalid characters', () => {
  assert.equal(sanitizeSingleEntryName('memo.txt'), 'memo.txt');
  assert.equal(sanitizeSingleEntryName('..'), null);
  assert.equal(sanitizeSingleEntryName('.'), null);
  assert.equal(sanitizeSingleEntryName('a/b.txt'), null);
  assert.equal(sanitizeSingleEntryName('a\\b.txt'), null);
  assert.equal(sanitizeSingleEntryName('bad:name.txt'), null);
});

test('desktop convenience files blocks unauthorized frames and userData/private directory access', async () => {
  const unauth = createHarness({ authorized: false });
  try {
    const res = await unauth.invoke('magicrabbit-fs-pick-directory', {});
    assert.equal(res.ok, false);
  } finally {
    unauth.cleanup();
  }

  const h = createHarness();
  try {
    h.setNextOpenResult({ canceled: false, filePaths: [h.privateDir] });
    const pickedPrivate = await h.invoke('magicrabbit-fs-pick-directory', {});
    assert.equal(pickedPrivate.ok, false);

    const listTraversal = await h.invoke('magicrabbit-fs-list-directory', {
      rootDir: h.driveC,
      pathSegments: ['..'],
    });
    assert.equal(listTraversal.ok, false);
  } finally {
    h.cleanup();
  }
});

test('desktop convenience files picks real OS folders, checks conflicts, refuses silent overwrite, and moves files cleanly', async () => {
  const h = createHarness();
  try {
    // 1. Canceled dialog returns canceled: true and alters nothing
    h.setNextOpenResult({ canceled: true, filePaths: [] });
    const canceledRes = await h.invoke('magicrabbit-fs-pick-directory', {});
    assert.equal(canceledRes.ok, true);
    assert.equal(canceledRes.value.canceled, true);

    // 2. Picking D: folder succeeds
    h.setNextOpenResult({ canceled: false, filePaths: [h.driveD] });
    const pickedD = await h.invoke('magicrabbit-fs-pick-directory', {});
    assert.equal(pickedD.ok, true);
    assert.equal(pickedD.value.canceled, false);
    assert.equal(pickedD.value.dirPath, path.resolve(h.driveD));
    assert.equal(pickedD.value.name, 'D_Drive_Archive');

    // 3. Move file from C: folder to D: folder cleanly
    const srcFile = path.join(h.driveC, 'chapter1.txt');
    writeFileSync(srcFile, '사이버 토끼 OS 파일 이동 테스트', 'utf8');

    const conflictBefore = await h.invoke('magicrabbit-fs-check-conflict', {
      destDirPath: h.driveD,
      fileName: 'chapter1.txt',
    });
    assert.equal(conflictBefore.ok, true);
    assert.equal(conflictBefore.value.exists, false);

    const movedRes = await h.invoke('magicrabbit-fs-move-file', {
      sourceRootDir: h.driveC,
      sourcePathSegments: [],
      sourceFileName: 'chapter1.txt',
      destDirPath: h.driveD,
      fileName: 'chapter1.txt',
      overwrite: false,
    });
    assert.equal(movedRes.ok, true);
    const destFile = path.join(h.driveD, 'chapter1.txt');
    assert.equal(existsSync(srcFile), false);
    assert.equal(existsSync(destFile), true);
    assert.equal(readFileSync(destFile, 'utf8'), '사이버 토끼 OS 파일 이동 테스트');

    // 4. Same-path move fails cleanly while keeping source file intact
    const sameDirMove = await h.invoke('magicrabbit-fs-move-file', {
      sourceFilePath: destFile,
      destDirPath: h.driveD,
      fileName: 'chapter1.txt',
      overwrite: false,
    });
    assert.equal(sameDirMove.ok, false);
    assert.equal(existsSync(destFile), true);

    // 5. Moving file when destination already has same-name file returns EEXIST without overwriting
    const srcDup = path.join(h.driveC, 'chapter1.txt');
    writeFileSync(srcDup, '새로운 버전 내용', 'utf8');

    const conflictDetect = await h.invoke('magicrabbit-fs-check-conflict', {
      destDirPath: h.driveD,
      fileName: 'chapter1.txt',
    });
    assert.equal(conflictDetect.ok, true);
    assert.equal(conflictDetect.value.exists, true);
    assert.equal(conflictDetect.value.isDirectory, false);

    const refusedOverwrite = await h.invoke('magicrabbit-fs-move-file', {
      sourceFilePath: srcDup,
      destDirPath: h.driveD,
      fileName: 'chapter1.txt',
      overwrite: false,
    });
    assert.equal(refusedOverwrite.ok, false);
    assert.equal(refusedOverwrite.code, 'EEXIST');
    assert.equal(existsSync(srcDup), true);
    assert.equal(readFileSync(srcDup, 'utf8'), '새로운 버전 내용');
    assert.equal(readFileSync(destFile, 'utf8'), '사이버 토끼 OS 파일 이동 테스트');

    // 6. Moving with explicit overwrite: true after user confirmation replaces destination and removes source
    const confirmedOverwrite = await h.invoke('magicrabbit-fs-move-file', {
      sourceFilePath: srcDup,
      destDirPath: h.driveD,
      fileName: 'chapter1.txt',
      overwrite: true,
    });
    assert.equal(confirmedOverwrite.ok, true);
    assert.equal(existsSync(srcDup), false);
    assert.equal(readFileSync(destFile, 'utf8'), '새로운 버전 내용');
  } finally {
    h.cleanup();
  }
});

test('desktop convenience files rejects moving onto an existing directory and keeps source intact on failure', async () => {
  const h = createHarness();
  try {
    const srcFile = path.join(h.driveC, 'notes');
    writeFileSync(srcFile, 'important content', 'utf8');
    mkdirSync(path.join(h.driveD, 'notes'), { recursive: true });

    const res = await h.invoke('magicrabbit-fs-move-file', {
      sourceFilePath: srcFile,
      destDirPath: h.driveD,
      fileName: 'notes',
      overwrite: true,
    });
    assert.equal(res.ok, false);
    assert.equal(existsSync(srcFile), true);
    assert.equal(readFileSync(srcFile, 'utf8'), 'important content');
  } finally {
    h.cleanup();
  }
});
