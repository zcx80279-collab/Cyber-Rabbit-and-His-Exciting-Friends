import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  createDesktopLocalBackup,
  extractFileName,
  sanitizeJsonFileName,
} = require('../desktop/localBackup.cjs');

function createHarness(options?: {
  userDataDir?: string;
  documentsDir?: string;
  authorized?: boolean;
}) {
  const root = mkdtempSync(path.join(tmpdir(), 'rabbit-desktop-backup-'));
  const userDataDir = options?.userDataDir ?? path.join(root, 'C_drive_AppData', 'MagicRabbitOS');
  const documentsDir = options?.documentsDir ?? path.join(root, 'C_drive_Users', 'Documents');
  mkdirSync(userDataDir, { recursive: true });
  mkdirSync(documentsDir, { recursive: true });

  const handlers = new Map<string, (event: unknown, payload?: unknown) => Promise<any>>();
  let nextSaveResult: { canceled: boolean; filePath?: string } = { canceled: true };
  let nextOpenResult: { canceled: boolean; filePaths: string[] } = { canceled: true, filePaths: [] };

  const fakeWindow = {
    isDestroyed: () => false,
  };

  const controller = createDesktopLocalBackup({
    app: {
      getPath: (name: string) => {
        if (name === 'userData') return userDataDir;
        if (name === 'documents') return documentsDir;
        return root;
      },
    },
    dialog: {
      showSaveDialog: async (_winOrOpts: unknown, maybeOpts?: unknown) => {
        assert.ok(maybeOpts !== undefined || _winOrOpts !== undefined);
        return nextSaveResult;
      },
      showOpenDialog: async (_winOrOpts: unknown, maybeOpts?: unknown) => {
        assert.ok(maybeOpts !== undefined || _winOrOpts !== undefined);
        return nextOpenResult;
      },
    },
    ipcMain: {
      handle: (channel: string, cb: (event: unknown, payload?: unknown) => Promise<any>) => {
        handlers.set(channel, cb);
      },
    },
    getWindow: () => fakeWindow,
    isAuthorized: () => options?.authorized ?? true,
  });

  return {
    root,
    userDataDir,
    documentsDir,
    handlers,
    controller,
    setNextSaveResult(res: { canceled: boolean; filePath?: string }) {
      nextSaveResult = res;
    },
    setNextOpenResult(res: { canceled: boolean; filePaths: string[] }) {
      nextOpenResult = res;
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

test('createDesktopLocalBackup exports factory, registers all 6 IPC handlers, and enforces frame authorization', async () => {
  assert.equal(typeof createDesktopLocalBackup, 'function');

  const h = createHarness({ authorized: false });
  try {
    const expectedChannels = [
      'magicrabbit-backup-get-auto-target',
      'magicrabbit-backup-select-auto-target',
      'magicrabbit-backup-write-auto',
      'magicrabbit-backup-clear-auto-target',
      'magicrabbit-backup-manual-save',
      'magicrabbit-backup-open-restore-file',
    ];
    for (const ch of expectedChannels) {
      const handler = h.handlers.get(ch);
      assert.ok(handler, `Missing IPC handler: ${ch}`);
      const res = await handler!({ senderFrame: { url: 'https://evil.example' } }, { content: '{}' });
      assert.equal(res.ok, false);
      assert.match(res.error || '', /요청한 창을 확인할 수 없어요/);
    }
  } finally {
    h.cleanup();
  }
});

test('extractFileName and sanitizeJsonFileName handle Windows C:/D: paths safely', () => {
  assert.equal(extractFileName('D:\\Backups\\CyberRabbit\\auto-backup.json'), 'auto-backup.json');
  assert.equal(extractFileName('C:/Users/Alice/Documents/save.json'), 'save.json');
  assert.equal(sanitizeJsonFileName('..\\..\\my:bad*backup'), 'my_bad_backup.json');
  assert.equal(sanitizeJsonFileName('custom.json'), 'custom.json');
});

test('auto-save designation, cross-directory atomic writes, restart persistence, access-lost detection, and clear preserve user data', async () => {
  const h = createHarness({ authorized: true });
  try {
    // Simulate choosing a backup target on a separate D: volume directory from userData (C:)
    const dDriveBackupDir = path.join(h.root, 'D_drive_Backups');
    const dDriveBackupFile = path.join(dDriveBackupDir, 'cyberrabbit-os-backup.json');

    const getHandler = h.handlers.get('magicrabbit-backup-get-auto-target')!;
    const selectHandler = h.handlers.get('magicrabbit-backup-select-auto-target')!;
    const writeHandler = h.handlers.get('magicrabbit-backup-write-auto')!;
    const clearHandler = h.handlers.get('magicrabbit-backup-clear-auto-target')!;
    const manualHandler = h.handlers.get('magicrabbit-backup-manual-save')!;
    const openHandler = h.handlers.get('magicrabbit-backup-open-restore-file')!;

    // 1. Initially unconfigured
    const initial = await getHandler({});
    assert.equal(initial.ok, true);
    assert.deepEqual(initial.value, { configured: false, accessible: false });

    // 2. Select auto-save file on D:
    h.setNextSaveResult({ canceled: false, filePath: dDriveBackupFile });
    const selected = await selectHandler({}, { defaultFileName: 'cyberrabbit-os-backup.json', mode: 'create' });
    assert.equal(selected.ok, true);
    assert.equal(selected.value.configured, true);
    assert.equal(selected.value.accessible, true);
    assert.equal(selected.value.fileName, 'cyberrabbit-os-backup.json');
    assert.equal(selected.value.filePath, dDriveBackupFile);

    // 3. Initial auto-save write (requireExisting: false creates file atomically)
    const sampleJson = JSON.stringify({ format: 'cyberrabbit-os-local-backup', version: 1, hello: '안녕하세요' });
    const written = await writeHandler({}, { content: sampleJson, requireExisting: false });
    assert.equal(written.ok, true);
    assert.equal(written.value.ok, true);
    assert.equal(written.value.fileName, 'cyberrabbit-os-backup.json');
    assert.equal(readFileSync(dDriveBackupFile, 'utf8'), sampleJson);
    assert.deepEqual(readdirSync(dDriveBackupDir), ['cyberrabbit-os-backup.json']);

    // 4. Simulate app restart by instantiating a fresh controller against the same userDataDir
    const h2 = createHarness({ userDataDir: h.userDataDir, documentsDir: h.documentsDir, authorized: true });
    const reloaded = await h2.handlers.get('magicrabbit-backup-get-auto-target')!({});
    assert.equal(reloaded.ok, true);
    assert.equal(reloaded.value.configured, true);
    assert.equal(reloaded.value.accessible, true);
    assert.equal(reloaded.value.filePath, dDriveBackupFile);

    // 5. Manual backup writes to a different file without touching auto-save target
    const manualFile = path.join(h.root, 'D_drive_Manual', 'manual-snapshot.json');
    h.setNextSaveResult({ canceled: false, filePath: manualFile });
    const manualRes = await manualHandler({}, { content: '{"manual":true}', defaultFileName: 'manual-snapshot.json' });
    assert.equal(manualRes.ok, true);
    assert.equal(manualRes.value.ok, true);
    assert.equal(readFileSync(manualFile, 'utf8'), '{"manual":true}');
    const afterManualTarget = await getHandler({});
    assert.equal(afterManualTarget.value.filePath, dDriveBackupFile);

    // 6. Open restore file reads UTF-8 JSON accurately
    h.setNextOpenResult({ canceled: false, filePaths: [dDriveBackupFile] });
    const opened = await openHandler({});
    assert.equal(opened.ok, true);
    assert.equal(opened.value.ok, true);
    assert.equal(opened.value.content, sampleJson);
    assert.equal(opened.value.byteLength, Buffer.byteLength(sampleJson, 'utf8'));

    // 7. Missing file triggers accessLost with FILE_NOT_FOUND
    rmSync(dDriveBackupFile);
    const lostRes = await writeHandler({}, { content: sampleJson, requireExisting: true });
    assert.equal(lostRes.ok, true);
    assert.equal(lostRes.value.ok, false);
    assert.equal(lostRes.value.accessLost, true);
    assert.equal(lostRes.value.errorCode, 'FILE_NOT_FOUND');

    // 8. Recreate and test clearAutoSaveTarget leaves the actual JSON file intact
    writeFileSync(dDriveBackupFile, sampleJson, 'utf8');
    const cleared = await clearHandler({});
    assert.equal(cleared.ok, true);
    assert.equal(cleared.value.ok, true);
    assert.equal(existsSync(dDriveBackupFile), true);
    const postClear = await getHandler({});
    assert.deepEqual(postClear.value, { configured: false, accessible: false });
  } finally {
    h.cleanup();
  }
});

test('desktop localBackup rejects designating files inside userData/private and detects read-only files', async () => {
  const h = createHarness({ authorized: true });
  try {
    const selectHandler = h.handlers.get('magicrabbit-backup-select-auto-target')!;
    const getHandler = h.handlers.get('magicrabbit-backup-get-auto-target')!;

    // 1. Refuse storing backups inside private credential directory
    const forbiddenPath = path.join(h.userDataDir, 'private', 'google-auth-session.json');
    h.setNextSaveResult({ canceled: false, filePath: forbiddenPath });
    const forbiddenRes = await selectHandler({}, { defaultFileName: 'bad.json', mode: 'create' });
    assert.equal(forbiddenRes.ok, true);
    assert.equal(forbiddenRes.value.configured, false);
    assert.match(forbiddenRes.value.error || '', /보안 저장소/);

    // 2. Read-only target file reports PERMISSION_REVOKED when running non-root
    const readOnlyFile = path.join(h.root, 'D_drive_RO', 'readonly.json');
    mkdirSync(path.dirname(readOnlyFile), { recursive: true });
    writeFileSync(readOnlyFile, '{"ok":true}', 'utf8');
    h.setNextOpenResult({ canceled: false, filePaths: [readOnlyFile] });
    const picked = await selectHandler({}, { mode: 'open' });
    assert.equal(picked.value.configured, true);

    chmodSync(readOnlyFile, 0o444);
    try {
      const checked = await getHandler({});
      if (process.getuid && process.getuid() !== 0) {
        assert.equal(checked.value.configured, true);
        assert.equal(checked.value.accessible, false);
        assert.equal(checked.value.errorCode, 'PERMISSION_REVOKED');
      }
    } finally {
      chmodSync(readOnlyFile, 0o644);
    }
  } finally {
    h.cleanup();
  }
});

test('desktop localBackup rejects corrupt/empty JSON before overwriting existing backups and strips UTF-8 BOM on restore', async () => {
  const h = createHarness({ authorized: true });
  try {
    const backupFile = path.join(h.root, 'D_drive_Safe', 'cyberrabbit-os-backup.json');
    const selectHandler = h.handlers.get('magicrabbit-backup-select-auto-target')!;
    const writeHandler = h.handlers.get('magicrabbit-backup-write-auto')!;
    const manualHandler = h.handlers.get('magicrabbit-backup-manual-save')!;
    const openHandler = h.handlers.get('magicrabbit-backup-open-restore-file')!;

    h.setNextSaveResult({ canceled: false, filePath: backupFile });
    await selectHandler({}, { defaultFileName: 'cyberrabbit-os-backup.json', mode: 'create' });

    const healthyJson = JSON.stringify({
      format: 'cyberrabbit-os-local-backup',
      version: 1,
      appVersion: '1.0.1',
      exportedAt: '2026-11-23T00:00:00.000Z',
      data: {
        localStorage: { omnis_theme: 'neon-violet' },
        idb: { appData: {}, images: {} },
      },
    });

    const firstWrite = await writeHandler({}, { content: healthyJson, requireExisting: false });
    assert.equal(firstWrite.ok, true);
    assert.equal(firstWrite.value.ok, true);

    // 1. Corrupt/truncated JSON must NOT overwrite the existing healthy backup and must NOT trigger accessLost
    const corruptWrite = await writeHandler({}, { content: '{"format":"broken', requireExisting: true });
    assert.equal(corruptWrite.ok, true);
    assert.equal(corruptWrite.value.ok, false);
    assert.equal(corruptWrite.value.accessLost, false);
    assert.equal(corruptWrite.value.errorCode, 'INVALID_CONTENT');
    assert.equal(readFileSync(backupFile, 'utf8'), healthyJson);

    // 2. Empty content in manual backup must fail safely before opening dialog
    const emptyManual = await manualHandler({}, { content: '   ', defaultFileName: 'bad.json' });
    assert.equal(emptyManual.ok, true);
    assert.equal(emptyManual.value.ok, false);

    // 3. UTF-8 BOM prefixed JSON (e.g. re-saved with Windows Notepad/PowerShell) restores cleanly
    const bomFile = path.join(h.root, 'D_drive_Safe', 'notepad-bom-backup.json');
    writeFileSync(bomFile, '\uFEFF' + healthyJson, 'utf8');
    h.setNextOpenResult({ canceled: false, filePaths: [bomFile] });
    const openedBom = await openHandler({});
    assert.equal(openedBom.ok, true);
    assert.equal(openedBom.value.ok, true);
    assert.equal(openedBom.value.content, healthyJson);
    assert.equal(openedBom.value.byteLength, Buffer.byteLength(healthyJson, 'utf8'));

    const { validateLocalBackupJson } = await import('../src/utils/localBackupSchema.ts');
    const validated = validateLocalBackupJson(openedBom.value.content, openedBom.value.byteLength);
    assert.equal(validated.ok, true);
  } finally {
    h.cleanup();
  }
});

test('end-to-end Windows Electron LocalBackupManager save, restart, and restore round-trip preserves schema compatibility and excluded secrets', async () => {
  const { LocalBackupManager } = await import('../src/utils/localBackupManager.ts');
  const h = createHarness({ authorized: true });

  const makeDriverFromHarness = (harness: ReturnType<typeof createHarness>) => ({
    kind: 'windows-electron' as const,
    supportsPersistentAutoSave: true,
    getAutoSaveTarget: async () => {
      const res = await harness.handlers.get('magicrabbit-backup-get-auto-target')!({});
      if (!res.ok) throw new Error(res.error);
      return res.value;
    },
    selectAutoSaveTarget: async (payload?: { defaultFileName?: string; mode?: 'create' | 'open' }) => {
      const res = await harness.handlers.get('magicrabbit-backup-select-auto-target')!({}, payload);
      if (!res.ok) throw new Error(res.error);
      return res.value;
    },
    writeAutoSave: async (payload: { content: string; requireExisting?: boolean }) => {
      const res = await harness.handlers.get('magicrabbit-backup-write-auto')!({}, payload);
      if (!res.ok) throw new Error(res.error);
      return res.value;
    },
    clearAutoSaveTarget: async () => {
      const res = await harness.handlers.get('magicrabbit-backup-clear-auto-target')!({});
      if (!res.ok) throw new Error(res.error);
      return res.value;
    },
    manualBackupSave: async (payload: { content: string; defaultFileName: string }) => {
      const res = await harness.handlers.get('magicrabbit-backup-manual-save')!({}, payload);
      if (!res.ok) throw new Error(res.error);
      return res.value;
    },
    openRestoreFile: async () => {
      const res = await harness.handlers.get('magicrabbit-backup-open-restore-file')!({});
      if (!res.ok) throw new Error(res.error);
      return res.value;
    },
  });

  const makeMemAdapter = (initial: {
    local: Record<string, string>;
    appData: Record<string, unknown>;
    images: Record<string, Blob>;
  }) => ({
    local: initial.local,
    appData: initial.appData,
    images: initial.images,
    adapter: {
      readLocalStorageEntries: () => ({ ...initial.local }),
      replaceLocalStorageUserEntries: (
        nextEntries: Record<string, string>,
        isExcludedKey: (key: string) => boolean
      ) => {
        for (const k of Object.keys(initial.local)) {
          if (!isExcludedKey(k) && !(k in nextEntries)) delete initial.local[k];
        }
        for (const [k, v] of Object.entries(nextEntries)) {
          if (!isExcludedKey(k)) initial.local[k] = v;
        }
      },
      readAppDataEntries: async () => ({ ...initial.appData }),
      replaceAppDataEntries: async (nextEntries: Record<string, unknown>) => {
        for (const k of Object.keys(initial.appData)) delete initial.appData[k];
        Object.assign(initial.appData, nextEntries);
      },
      readImageBlobs: async () => ({ ...initial.images }),
      replaceImageBlobs: async (nextBlobs: Record<string, Blob>) => {
        for (const k of Object.keys(initial.images)) delete initial.images[k];
        Object.assign(initial.images, nextBlobs);
      },
    },
  });

  try {
    const autoFile = path.join(h.root, 'D_drive_E2E', 'cyberrabbit-os-backup.json');
    const sourceStore = makeMemAdapter({
      local: {
        omnis_theme: 'cyber-pink',
        cyberrabbit_runtime_gemini_key: 'secret-should-not-export',
      },
      appData: {
        app_state: {
          loreEntries: [{ id: 'lore-1', title: '시리아나 기록' }],
          folders: [{ id: 'f-1', name: '아카이브' }],
          bookmarks: [],
          galleryImages: [],
        },
      },
      images: {
        'avatar-1': new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' }),
      },
    });

    const mgr1 = new LocalBackupManager({
      driver: makeDriverFromHarness(h),
      storageAdapter: sourceStore.adapter,
      appVersion: '1.0.1',
      installGlobalObservers: false,
    });
    await mgr1.initialize();

    // 1. Designate auto-save file and verify immediate write excludes secret keys
    h.setNextSaveResult({ canceled: false, filePath: autoFile });
    const bound = await mgr1.selectAndBindAutoSaveFile('create');
    assert.equal(bound, true);
    assert.equal(mgr1.getState().status, 'saved');
    const savedOnDisk = JSON.parse(readFileSync(autoFile, 'utf8'));
    assert.equal(savedOnDisk.format, 'cyberrabbit-os-local-backup');
    assert.equal(savedOnDisk.version, 1);
    assert.equal(savedOnDisk.data.localStorage.omnis_theme, 'cyber-pink');
    assert.equal(savedOnDisk.data.localStorage.cyberrabbit_runtime_gemini_key, undefined);
    assert.ok(savedOnDisk.data.idb.images['avatar-1']?.dataUrl.startsWith('data:image/png;base64,'));

    // 2. Restore into a fresh storage state (simulating another PC / after reinstall)
    const targetStore = makeMemAdapter({
      local: {
        omnis_theme: 'default-dark',
        cyberrabbit_runtime_gemini_key: 'keep-local-secret',
      },
      appData: { app_state: { loreEntries: [], folders: [], bookmarks: [], galleryImages: [] } },
      images: {},
    });

    const h2 = createHarness({ userDataDir: h.userDataDir, documentsDir: h.documentsDir, authorized: true });
    const mgr2 = new LocalBackupManager({
      driver: makeDriverFromHarness(h2),
      storageAdapter: targetStore.adapter,
      appVersion: '1.0.1',
      installGlobalObservers: false,
    });
    const initState = await mgr2.initialize();
    assert.equal(initState.status, 'ready');
    assert.equal(initState.target?.filePath, autoFile);

    h2.setNextOpenResult({ canceled: false, filePaths: [autoFile] });
    const candidate = await mgr2.pickAndValidateRestoreFile();
    assert.ok(candidate);
    assert.equal(candidate.summary.loreEntryCount, 1);
    assert.equal(candidate.summary.idbMediaCount, 1);

    const restored = await mgr2.confirmRestorePendingBackup();
    assert.equal(restored, true);
    assert.equal(targetStore.local.omnis_theme, 'cyber-pink');
    assert.equal(targetStore.local.cyberrabbit_runtime_gemini_key, 'keep-local-secret');
    assert.equal((targetStore.appData.app_state as any).loreEntries[0].title, '시리아나 기록');
    assert.equal(targetStore.images['avatar-1']?.size, 8);
  } finally {
    h.cleanup();
  }
});

