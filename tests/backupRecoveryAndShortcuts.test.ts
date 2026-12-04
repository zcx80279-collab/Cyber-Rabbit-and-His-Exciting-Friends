import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  createDesktopLocalBackup,
  writeFileAtomicallySameDir,
} = require('../desktop/localBackup.cjs');

import { LocalBackupManager } from '../src/utils/localBackupManager.ts';
import type { LocalBackupPlatformDriver } from '../src/utils/localBackupPlatform.ts';
import type { LocalBackupStorageAdapter } from '../src/utils/localBackupStorage.ts';
import {
  hasOpenBlockingDomModal,
  isSaveShortcutEvent,
  resolveTopmostClosableWindowId,
  runKeyboardBackupShortcut,
} from '../src/utils/keyboardShortcuts.ts';

function createMemStorageAdapter(): LocalBackupStorageAdapter {
  const local: Record<string, string> = { omnis_theme: 'cyber-green' };
  const appData: Record<string, unknown> = { app_state: { loreEntries: [], folders: [], bookmarks: [], galleryImages: [] } };
  const images: Record<string, Blob> = {};
  return {
    readLocalStorageEntries: () => ({ ...local }),
    replaceLocalStorageUserEntries: (nextEntries, isExcludedKey) => {
      for (const k of Object.keys(local)) {
        if (!isExcludedKey(k) && !(k in nextEntries)) delete local[k];
      }
      for (const [k, v] of Object.entries(nextEntries)) {
        if (!isExcludedKey(k)) local[k] = v;
      }
    },
    readAppDataEntries: async () => ({ ...appData }),
    replaceAppDataEntries: async (nextEntries) => {
      for (const k of Object.keys(appData)) delete appData[k];
      Object.assign(appData, nextEntries);
    },
    readImageBlobs: async () => ({ ...images }),
    replaceImageBlobs: async (nextBlobs) => {
      for (const k of Object.keys(images)) delete images[k];
      Object.assign(images, nextBlobs);
    },
  };
}

test('writeFileAtomicallySameDir succeeds when fsyncSync throws EINVAL/EPERM (cloud/OneDrive folder) and handles EACCES rename fallback', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'rabbit-fsync-test-'));
  try {
    const targetFile = path.join(root, 'OneDriveSync', 'cyberrabbit-os-backup.json');
    const content = JSON.stringify({ format: 'cyberrabbit-os-local-backup', version: 1, ok: true });

    const mockFs = {
      ...fs,
      fsyncSync: () => {
        const err = new Error('EINVAL: invalid argument, fsync') as NodeJS.ErrnoException;
        err.code = 'EINVAL';
        throw err;
      },
      renameSync: () => {
        const err = new Error('EACCES: locked by sync client') as NodeJS.ErrnoException;
        err.code = 'EACCES';
        throw err;
      },
    };

    writeFileAtomicallySameDir(targetFile, content, mockFs, 'utf8');
    assert.equal(existsSync(targetFile), true);
    assert.equal(readFileSync(targetFile, 'utf8'), content);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('writeFileAtomicallySameDir fails loudly when target file size verification fails after write', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'rabbit-verify-test-'));
  try {
    const targetFile = path.join(root, 'backup.json');
    const mockFs = {
      ...fs,
      renameSync: () => {
        // Pretend rename completed without placing target file
      },
    };

    assert.throws(
      () => writeFileAtomicallySameDir(targetFile, '{"ok":true}', mockFs, 'utf8'),
      /ENOENT|생성되지|실패/
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('desktop selectAutoSaveTarget catches directory write blocks during create probe', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'rabbit-probe-test-'));
  const userDataDir = path.join(root, 'userData');
  const blockedDir = path.join(root, 'ControlledFolder');
  mkdirSync(userDataDir, { recursive: true });
  mkdirSync(blockedDir, { recursive: true });

  const handlers = new Map<string, (event: unknown, payload?: unknown) => Promise<any>>();
  const mockFs = {
    ...fs,
    openSync: (filePath: fs.PathLike, flags: fs.OpenMode) => {
      if (String(filePath).startsWith(blockedDir) && String(filePath).includes('.cyberrabbit-probe.')) {
        const err = new Error('EPERM: Controlled Folder Access') as NodeJS.ErrnoException;
        err.code = 'EPERM';
        throw err;
      }
      return fs.openSync(filePath, flags);
    },
  };

  try {
    createDesktopLocalBackup({
      app: { getPath: () => userDataDir },
      dialog: {
        showSaveDialog: async () => ({
          canceled: false,
          filePath: path.join(blockedDir, 'cyberrabbit-os-backup.json'),
        }),
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
      },
      ipcMain: {
        handle: (channel: string, cb: (event: unknown, payload?: unknown) => Promise<any>) => {
          handlers.set(channel, cb);
        },
      },
      fs: mockFs,
    });

    const selectHandler = handlers.get('magicrabbit-backup-select-auto-target')!;
    const res = await selectHandler({}, { mode: 'create', defaultFileName: 'cyberrabbit-os-backup.json' });
    assert.equal(res.ok, true);
    assert.equal(res.value.configured, false);
    assert.equal(res.value.accessible, false);
    assert.match(res.value.error || '', /쓰기 권한/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('LocalBackupManager clears phantom target when initial save fails, pauses repeated auto-save attempts, deduplicates warnings, and recovers on retry', async () => {
  const accessLostWarnings: string[] = [];
  let shouldFailWrite = true;
  let clearedCount = 0;
  let writeAttempts = 0;
  const targetInfo = {
    configured: true,
    accessible: true,
    fileName: 'cyberrabbit-os-backup.json',
    filePath: '/tmp/backup/cyberrabbit-os-backup.json',
  };

  let storedConfigured = false;
  const driver: LocalBackupPlatformDriver = {
    kind: 'windows-electron',
    supportsPersistentAutoSave: true,
    getAutoSaveTarget: async () =>
      storedConfigured ? targetInfo : { configured: false, accessible: false },
    selectAutoSaveTarget: async () => {
      storedConfigured = true;
      return { ...targetInfo, canceled: false };
    },
    writeAutoSave: async ({ content }) => {
      writeAttempts++;
      if (shouldFailWrite) {
        return {
          ok: false,
          accessLost: true,
          fileName: targetInfo.fileName,
          filePath: targetInfo.filePath,
          errorCode: 'IO_ERROR',
          error: '저장 위치에 실제 백업 파일을 쓰지 못했어요.',
        };
      }
      return {
        ok: true,
        bytesWritten: Buffer.byteLength(content, 'utf8'),
        fileName: targetInfo.fileName,
        filePath: targetInfo.filePath,
        savedAt: '2026-11-30T00:00:00.000Z',
      };
    },
    clearAutoSaveTarget: async () => {
      clearedCount++;
      storedConfigured = false;
      return { ok: true };
    },
    manualBackupSave: async () => ({ ok: true, canceled: true }),
    openRestoreFile: async () => ({ ok: true, canceled: true }),
  };

  const mgr = new LocalBackupManager({
    driver,
    storageAdapter: createMemStorageAdapter(),
    debounceMs: 10,
    installGlobalObservers: false,
    onAccessLost: (msg) => accessLostWarnings.push(msg),
  });

  await mgr.initialize();

  // 1. Initial select + immediate save failure must clear phantom config and report error cleanly
  const bound = await mgr.selectAndBindAutoSaveFile('create');
  assert.equal(bound, false);
  assert.equal(clearedCount, 1);
  assert.equal(mgr.getState().target, null);
  assert.equal(mgr.getState().status, 'unconfigured');
  assert.equal(mgr.getState().lastNotice, null);
  assert.match(mgr.getState().lastError || '', /쓰지 못했어요/);
  assert.equal(accessLostWarnings.length, 1);

  // 2. If a valid target fails later, automatic notifyDataChanged must NOT enter retry loop or spam duplicate warnings
  shouldFailWrite = false;
  assert.equal(await mgr.selectAndBindAutoSaveFile('create'), true);
  assert.equal(mgr.getState().status, 'saved');

  shouldFailWrite = true;
  writeAttempts = 0;
  accessLostWarnings.length = 0;

  // Trigger multiple rapid data changes after failure -> should fail once and pause retries
  assert.equal(await mgr.flushAutoSaveNow(true), false);
  mgr.notifyDataChanged();
  mgr.notifyDataChanged();
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(writeAttempts, 1);
  assert.equal(accessLostWarnings.length, 1);

  // Explicit flush fails again? Warning for identical broken target+message is still deduplicated
  assert.equal(await mgr.flushAutoSaveNow(true), false);
  assert.equal(accessLostWarnings.length, 1);

  // 3. Once underlying write works, explicit retry clears pause and saves successfully
  shouldFailWrite = false;
  assert.equal(await mgr.flushAutoSaveNow(true), true);
  assert.equal(mgr.getState().status, 'saved');
  assert.equal(mgr.getState().lastError, null);
  mgr.dispose();
});

test('LocalBackupManager rejects zero-byte saves instead of reporting false success', async () => {
  let accessLostCount = 0;
  const driver: LocalBackupPlatformDriver = {
    kind: 'windows-electron',
    supportsPersistentAutoSave: true,
    getAutoSaveTarget: async () => ({
      configured: true,
      accessible: true,
      fileName: 'backup.json',
      filePath: '/tmp/backup.json',
    }),
    selectAutoSaveTarget: async () => ({
      canceled: false,
      configured: true,
      accessible: true,
      fileName: 'backup.json',
      filePath: '/tmp/backup.json',
    }),
    writeAutoSave: async () => ({
      ok: true,
      bytesWritten: 0,
      fileName: 'backup.json',
    }),
    clearAutoSaveTarget: async () => ({ ok: true }),
    manualBackupSave: async () => ({ ok: true, canceled: false, bytesWritten: 0, fileName: 'm.json' }),
    openRestoreFile: async () => ({ ok: true, canceled: true }),
  };

  const mgr = new LocalBackupManager({
    driver,
    storageAdapter: createMemStorageAdapter(),
    installGlobalObservers: false,
    onAccessLost: () => {
      accessLostCount++;
    },
  });

  await mgr.initialize();
  const autoOk = await mgr.flushAutoSaveNow(true);
  assert.equal(autoOk, false);
  assert.equal(mgr.getState().status, 'access-lost');
  assert.equal(accessLostCount, 1);

  const manualOk = await mgr.performManualBackup();
  assert.equal(manualOk, false);
  assert.match(mgr.getState().lastError || '', /0바이트/);
  assert.equal(mgr.getState().lastNotice, null);
  mgr.dispose();
});

test('isSaveShortcutEvent accurately matches Ctrl/Cmd+S including Korean IME key layout and ignores conflicting modifiers', () => {
  assert.equal(isSaveShortcutEvent({ ctrlKey: true, key: 's', code: 'KeyS' }), true);
  assert.equal(isSaveShortcutEvent({ ctrlKey: true, key: 'ㄴ', code: 'KeyS' }), true);
  assert.equal(isSaveShortcutEvent({ metaKey: true, key: 's', code: 'KeyS' }), true);
  assert.equal(isSaveShortcutEvent({ ctrlKey: true, shiftKey: true, key: 's', code: 'KeyS' }), false);
  assert.equal(isSaveShortcutEvent({ ctrlKey: true, altKey: true, key: 's', code: 'KeyS' }), false);
  assert.equal(isSaveShortcutEvent({ key: 's', code: 'KeyS' }), false);
});

test('runKeyboardBackupShortcut executes recovered backup, blocks concurrent duplicates, and respects canceled manual saves', async () => {
  let resolveBackup!: (val: { ok: boolean; tone: 'success' | 'error'; message: string }) => void;
  let configuredCalls = 0;
  const notices: Array<{ message: string; tone: string }> = [];

  const p1 = runKeyboardBackupShortcut({
    getLocalState: () => ({
      initialized: true,
      supportsAutoSave: true,
      status: 'ready',
      target: { configured: true, accessible: true, fileName: 'auto.json' },
      isBusy: false,
      isRestoring: false,
      lastError: null,
      lastNotice: null,
    }),
    initializeLocal: async () => undefined,
    runConfiguredBackup: () => {
      configuredCalls++;
      return new Promise((res) => {
        resolveBackup = res;
      });
    },
    performManualBackup: async () => false,
    notify: (message, tone) => notices.push({ message, tone }),
  });

  // Wait a microtask so p1 reaches runConfiguredBackup
  await Promise.resolve();

  const p2 = await runKeyboardBackupShortcut({
    getLocalState: () => ({
      initialized: true,
      supportsAutoSave: true,
      status: 'saving',
      target: { configured: true, accessible: true, fileName: 'auto.json' },
      isBusy: false,
      isRestoring: false,
      lastError: null,
      lastNotice: null,
    }),
    initializeLocal: async () => undefined,
    runConfiguredBackup: async () => {
      configuredCalls++;
      return { ok: true, tone: 'success', message: 'should not run' };
    },
    performManualBackup: async () => false,
    notify: (message, tone) => notices.push({ message, tone }),
  });

  assert.equal(p2.skipped, true);
  assert.equal(configuredCalls, 1);

  resolveBackup({ ok: true, tone: 'success', message: '내장 폴더 백업 완료 (auto.json)' });
  const r1 = await p1;
  assert.equal(r1.ok, true);
  assert.deepEqual(notices, [{ message: '내장 폴더 백업 완료 (auto.json)', tone: 'success' }]);

  // Canceled manual fallback emits no false success notification
  notices.length = 0;
  const canceled = await runKeyboardBackupShortcut({
    getLocalState: () => ({
      initialized: true,
      supportsAutoSave: false,
      status: 'unsupported',
      target: null,
      isBusy: false,
      isRestoring: false,
      lastError: null,
      lastNotice: null,
    }),
    initializeLocal: async () => undefined,
    runConfiguredBackup: async () => ({ ok: false, tone: 'error', message: 'unused' }),
    performManualBackup: async () => false,
    notify: (message, tone) => notices.push({ message, tone }),
  });
  assert.equal(canceled.ok, false);
  assert.equal(canceled.canceled, true);
  assert.equal(notices.length, 0);
});

test('resolveTopmostClosableWindowId closes only topmost visible non-main_os window and returns null when none open', () => {
  const baseWindows = {
    main_os: { id: 'main_os', isOpen: true, isMinimized: false },
    settings: { id: 'settings', isOpen: true, isMinimized: false },
    convenience: { id: 'convenience', isOpen: true, isMinimized: true },
    'folder-1': { id: 'folder-1', isOpen: true, isMinimized: false },
  };

  assert.equal(
    resolveTopmostClosableWindowId(baseWindows, ['main_os', 'settings', 'folder-1', 'convenience']),
    'folder-1'
  );

  // After closing folder-1, next ESC resolves settings
  const afterCloseOne = {
    ...baseWindows,
    'folder-1': { id: 'folder-1', isOpen: false, isMinimized: false },
  };
  assert.equal(
    resolveTopmostClosableWindowId(afterCloseOne, ['main_os', 'settings', 'folder-1', 'convenience']),
    'settings'
  );

  // When only main_os and minimized convenience remain, nothing is returned (OS never exits)
  const onlyMainAndMin = {
    ...afterCloseOne,
    settings: { id: 'settings', isOpen: false, isMinimized: false },
  };
  assert.equal(
    resolveTopmostClosableWindowId(onlyMainAndMin, ['main_os', 'settings', 'folder-1', 'convenience']),
    null
  );
});

test('hasOpenBlockingDomModal detects active modal/lightbox/popover markers safely', () => {
  assert.equal(hasOpenBlockingDomModal(null), false);
  assert.equal(
    hasOpenBlockingDomModal({
      querySelector: (selector: string) =>
        selector.includes('[aria-modal="true"]') ? ({} as Element) : null,
    }),
    true
  );
  assert.equal(
    hasOpenBlockingDomModal({
      querySelector: () => null,
    }),
    false
  );
});
