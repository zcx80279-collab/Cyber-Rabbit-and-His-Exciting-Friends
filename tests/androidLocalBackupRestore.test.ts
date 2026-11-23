import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidDataUrl,
  LOCAL_BACKUP_FORMAT,
  LOCAL_BACKUP_SCHEMA_VERSION,
  validateLocalBackupJson,
  type LocalBackupPayload,
} from '../src/utils/localBackupSchema.ts';
import {
  blobToDataUrlSafe,
  dataUrlToBlobSafe,
  restoreLocalBackupPayload,
  type LocalBackupStorageAdapter,
} from '../src/utils/localBackupStorage.ts';
import { LocalBackupManager } from '../src/utils/localBackupManager.ts';
import type { LocalBackupPlatformDriver } from '../src/utils/localBackupPlatform.ts';

function createMemoryStorageAdapter(initial?: {
  local?: Record<string, string>;
  appData?: Record<string, unknown>;
  images?: Record<string, Blob>;
}) {
  const local: Record<string, string> = { ...(initial?.local ?? {}) };
  const appData: Record<string, unknown> = { ...(initial?.appData ?? {}) };
  const images: Record<string, Blob> = { ...(initial?.images ?? {}) };

  let failAppDataWrite = false;

  const adapter: LocalBackupStorageAdapter = {
    readLocalStorageEntries: () => ({ ...local }),
    replaceLocalStorageUserEntries: (nextEntries, isExcludedKey) => {
      for (const k of Object.keys(local)) {
        if (!isExcludedKey(k) && !(k in nextEntries)) {
          delete local[k];
        }
      }
      for (const [k, v] of Object.entries(nextEntries)) {
        if (!isExcludedKey(k)) local[k] = v;
      }
    },
    readAppDataEntries: async () => ({ ...appData }),
    replaceAppDataEntries: async (nextEntries) => {
      if (failAppDataWrite) {
        throw new Error('Simulated IndexedDB appData failure');
      }
      for (const k of Object.keys(appData)) {
        delete appData[k];
      }
      Object.assign(appData, nextEntries);
    },
    readImageBlobs: async () => ({ ...images }),
    replaceImageBlobs: async (nextBlobs) => {
      for (const k of Object.keys(images)) {
        delete images[k];
      }
      Object.assign(images, nextBlobs);
    },
  };

  return {
    adapter,
    local,
    appData,
    images,
    setFailAppDataWrite(val: boolean) {
      failAppDataWrite = val;
    },
  };
}

function makeSamplePayload(overrides?: Partial<LocalBackupPayload>): LocalBackupPayload {
  return {
    format: LOCAL_BACKUP_FORMAT,
    version: LOCAL_BACKUP_SCHEMA_VERSION,
    appVersion: '1.0.1',
    exportedAt: '2026-11-22T19:00:00.000Z',
    data: {
      localStorage: {
        omnis_theme: 'cyber',
      },
      idb: {
        appData: {
          app_state: {
            loreEntries: [{ id: '1', title: '테스트' }],
            folders: [],
            bookmarks: [],
            galleryImages: [],
          },
        },
        images: {
          'img-1': {
            mimeType: 'image/png',
            dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
          },
        },
      },
    },
    ...overrides,
  };
}

test('isValidDataUrl and validateLocalBackupJson handle valid and corrupt payloads cleanly', () => {
  assert.equal(isValidDataUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isValidDataUrl('data:image/png;base64,not*valid!'), false);
  assert.equal(isValidDataUrl('not-a-data-url'), false);

  const payload = makeSamplePayload();
  const rawJson = JSON.stringify(payload);
  const res = validateLocalBackupJson(rawJson, 12345);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.summary.estimatedBytes, 12345);
    assert.equal(res.summary.loreEntryCount, 1);
    assert.equal(res.summary.idbMediaCount, 1);
  }

  const badJson = validateLocalBackupJson('{ broken json');
  assert.equal(badJson.ok, false);
});

test('dataUrlToBlobSafe decodes chunked base64 payloads accurately and preserves MIME type', async () => {
  const payloadBytes = new Uint8Array(64 * 1024);
  for (let i = 0; i < payloadBytes.length; i++) {
    payloadBytes[i] = i % 251;
  }
  const sourceBlob = new Blob([payloadBytes], { type: 'image/webp' });
  const dataUrl = await blobToDataUrlSafe(sourceBlob);
  const decoded = dataUrlToBlobSafe(dataUrl);
  assert.equal(decoded.type, 'image/webp');
  assert.equal(decoded.size, sourceBlob.size);
});

test('restoreLocalBackupPayload rolls back all stores when restore fails mid-way', async () => {
  const oldBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
  const store = createMemoryStorageAdapter({
    local: {
      omnis_theme: 'original-theme',
      cyberrabbit_runtime_gemini_key: 'keep-secret-key',
    },
    appData: {
      app_state: { loreEntries: [{ id: 'orig', title: '기존 데이터' }] },
    },
    images: {
      'old-img': oldBlob,
    },
  });

  store.setFailAppDataWrite(true);

  const incoming = makeSamplePayload();
  await assert.rejects(
    () => restoreLocalBackupPayload(incoming, { adapter: store.adapter }),
    /Simulated IndexedDB appData failure/
  );

  assert.equal(store.local.omnis_theme, 'original-theme');
  assert.equal(store.local.cyberrabbit_runtime_gemini_key, 'keep-secret-key');
  assert.deepEqual(store.appData.app_state, { loreEntries: [{ id: 'orig', title: '기존 데이터' }] });
  assert.ok(store.images['old-img']);
  assert.equal(store.images['img-1'], undefined);
});

test('LocalBackupManager clears loading state and preserves data on read/validation/restore errors', async () => {
  const store = createMemoryStorageAdapter({
    local: { omnis_theme: 'safe-existing' },
  });

  let mode: 'native-error' | 'invalid-json' | 'valid' = 'native-error';

  const driver: LocalBackupPlatformDriver = {
    kind: 'android-saf',
    supportsPersistentAutoSave: true,
    getAutoSaveTarget: async () => ({ configured: false, accessible: false }),
    selectAutoSaveTarget: async () => ({ configured: false, accessible: false, canceled: true }),
    writeAutoSave: async () => ({ ok: true }),
    clearAutoSaveTarget: async () => ({ ok: true }),
    manualBackupSave: async () => ({ ok: true }),
    openRestoreFile: async () => {
      if (mode === 'native-error') {
        throw new Error('SAF 스트림 열기 실패');
      }
      if (mode === 'invalid-json') {
        return { ok: true, canceled: false, fileName: 'corrupt.json', content: '{invalid' };
      }
      return {
        ok: true,
        canceled: false,
        fileName: 'valid.json',
        byteLength: 512,
        content: JSON.stringify(makeSamplePayload()),
      };
    },
  };

  const manager = new LocalBackupManager({
    driver,
    storageAdapter: store.adapter,
    installGlobalObservers: false,
  });
  await manager.initialize();

  // 1. Native error must stop loading and report error
  const r1 = await manager.pickAndValidateRestoreFile();
  assert.equal(r1, null);
  assert.equal(manager.getState().isBusy, false);
  assert.equal(manager.getState().busyAction, null);
  assert.match(manager.getState().lastError || '', /SAF 스트림 열기 실패/);

  // 2. Invalid JSON must stop loading and report error
  mode = 'invalid-json';
  const r2 = await manager.pickAndValidateRestoreFile();
  assert.equal(r2, null);
  assert.equal(manager.getState().isBusy, false);
  assert.equal(manager.getState().busyAction, null);
  assert.match(manager.getState().lastError || '', /백업 파일 검증 실패/);

  // 3. Valid JSON -> confirm restore failure -> rollback preserves existing data & clears loading
  mode = 'valid';
  const r3 = await manager.pickAndValidateRestoreFile();
  assert.ok(r3);
  assert.equal(manager.getState().isBusy, false);
  assert.equal(manager.getState().pendingRestore?.fileName, 'valid.json');

  store.setFailAppDataWrite(true);
  const ok = await manager.confirmRestorePendingBackup();
  assert.equal(ok, false);
  assert.equal(manager.getState().isRestoring, false);
  assert.equal(manager.getState().isBusy, false);
  assert.equal(manager.getState().busyAction, null);
  assert.equal(store.local.omnis_theme, 'safe-existing');
  assert.match(manager.getState().lastError || '', /기존 데이터를 그대로 보존했어요/);
});

test('Android SAF driver reads staged cache file via convertFileSrc and falls back to chunked UTF-8 reads with cleanup', async () => {
  const { createAndroidSafDriver } = await import('../src/utils/localBackupPlatform.ts');
  const samplePayload = makeSamplePayload({
    data: {
      localStorage: { omnis_note: '안녕하세요 한글 멀티바이트 🚀 테스트 데이터' },
      idb: { appData: {}, images: {} },
    },
  });
  const jsonText = JSON.stringify(samplePayload);
  const rawBytes = Buffer.from(jsonText, 'utf8');
  const tempPath = '/data/user/0/com.cyberrabbit.os/cache/local-backup-restore/restore-test.json';

  const cleanupCalls: string[] = [];
  let fetchShouldFail = false;
  const prevFetch = globalThis.fetch;

  try {
    globalThis.fetch = (async (input: any) => {
      if (fetchShouldFail) {
        throw new Error('WebView local server unavailable');
      }
      assert.equal(input, `https://localhost/_capacitor_file_${tempPath}`);
      return new Response(jsonText, { status: 200 });
    }) as typeof fetch;

    const driver = createAndroidSafDriver(
      {
        getAutoSaveTarget: async () => ({ configured: false, accessible: false }),
        selectAutoSaveTarget: async () => ({ configured: false, accessible: false, canceled: true }),
        writeAutoSave: async () => ({ ok: true }),
        clearAutoSaveTarget: async () => ({ ok: true }),
        manualBackupSave: async () => ({ ok: true }),
        openRestoreFile: async () => ({
          ok: true,
          canceled: false,
          fileName: 'backup-korean.json',
          uri: 'content://com.android.externalstorage.documents/document/backup.json',
          tempPath,
          byteLength: rawBytes.length,
        }),
        readRestoreFileChunk: async (options) => {
          const offset = Number(options.offset || 0);
          // Force small 7-byte slices to split multi-byte Korean/emoji UTF-8 sequences across chunks
          const slice = rawBytes.subarray(offset, offset + 7);
          const eof = offset + slice.length >= rawBytes.length;
          return {
            ok: true,
            dataBase64: slice.toString('base64'),
            bytesRead: slice.length,
            eof,
          };
        },
        cleanupRestoreTempFile: async (options) => {
          if (options.tempPath) cleanupCalls.push(options.tempPath);
          return { ok: true };
        },
      },
      (p) => `https://localhost/_capacitor_file_${p}`
    );

    assert.equal(driver.kind, 'android-saf');

    // 1. Primary path: fetch(Capacitor.convertFileSrc(tempPath))
    const primaryRes = await driver.openRestoreFile();
    assert.equal(primaryRes.ok, true);
    assert.equal(primaryRes.fileName, 'backup-korean.json');
    assert.equal(primaryRes.content, jsonText);
    assert.equal(primaryRes.byteLength, rawBytes.length);

    // 2. Fallback path: chunked UTF-8 decode across multi-byte boundaries
    fetchShouldFail = true;
    const chunkedRes = await driver.openRestoreFile();
    assert.equal(chunkedRes.ok, true);
    assert.equal(chunkedRes.content, jsonText);

    // Allow microtask finally cleanup calls to flush
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(cleanupCalls.length, 2);
    assert.deepEqual(cleanupCalls, [tempPath, tempPath]);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('LocalBackupManager tracks multi-stage restoreProgress (reading -> parsing -> ready -> applying) and resets cleanly', async () => {
  const store = createMemoryStorageAdapter({
    local: { omnis_theme: 'before-theme' },
  });
  const payloadJson = JSON.stringify(makeSamplePayload());

  let shouldCancelPick = false;

  const driver: LocalBackupPlatformDriver = {
    kind: 'android-saf',
    supportsPersistentAutoSave: true,
    getAutoSaveTarget: async () => ({ configured: false, accessible: false }),
    selectAutoSaveTarget: async () => ({ configured: false, accessible: false, canceled: true }),
    writeAutoSave: async () => ({ ok: true }),
    clearAutoSaveTarget: async () => ({ ok: true }),
    manualBackupSave: async () => ({ ok: true }),
    openRestoreFile: async (onProgress) => {
      onProgress?.({ stage: 'picking', percent: 6, detail: '파일 선택 중' });
      if (shouldCancelPick) {
        return { ok: true, canceled: true };
      }
      onProgress?.({ stage: 'reading', percent: 24, detail: '파일 읽는 중' });
      return {
        ok: true,
        canceled: false,
        fileName: 'staged-progress.json',
        byteLength: payloadJson.length,
        content: payloadJson,
      };
    },
  };

  const manager = new LocalBackupManager({
    driver,
    storageAdapter: store.adapter,
    installGlobalObservers: false,
  });
  await manager.initialize();

  const observedStages: Array<{ stage: string; percent: number }> = [];
  const unsubscribe = manager.subscribe((st) => {
    if (st.restoreProgress) {
      observedStages.push({
        stage: st.restoreProgress.stage,
        percent: st.restoreProgress.percent,
      });
    }
  });

  try {
    // 1. Happy path: picking -> reading -> parsing -> ready -> applying -> null
    const candidate = await manager.pickAndValidateRestoreFile();
    assert.ok(candidate);
    assert.equal(manager.getState().restoreProgress?.stage, 'ready');
    assert.equal(manager.getState().restoreProgress?.percent, 67);

    const restored = await manager.confirmRestorePendingBackup();
    assert.equal(restored, true);
    assert.equal(manager.getState().restoreProgress, null);
    assert.equal(manager.getState().pendingRestore, null);
    assert.equal(store.local.omnis_theme, 'cyber');

    const stagesOnly = observedStages.map((s) => s.stage);
    assert.ok(stagesOnly.includes('picking'));
    assert.ok(stagesOnly.includes('reading'));
    assert.ok(stagesOnly.includes('parsing'));
    assert.ok(stagesOnly.includes('ready'));
    assert.ok(stagesOnly.includes('applying'));

    // Ensure stage order matches file reading -> json parsing -> ready -> applying data
    const idxRead = stagesOnly.indexOf('reading');
    const idxParse = stagesOnly.indexOf('parsing');
    const idxReady = stagesOnly.indexOf('ready');
    const idxApply = stagesOnly.indexOf('applying');
    assert.ok(idxRead < idxParse);
    assert.ok(idxParse < idxReady);
    assert.ok(idxReady < idxApply);

    // Ensure progress reaches 100% during applying before resetting to null
    assert.ok(observedStages.some((s) => s.stage === 'applying' && s.percent === 100));

    // 2. Cancel on confirm resets restoreProgress to null
    const candidate2 = await manager.pickAndValidateRestoreFile();
    assert.ok(candidate2);
    assert.equal(manager.getState().restoreProgress?.stage, 'ready');
    manager.cancelPendingRestore();
    assert.equal(manager.getState().pendingRestore, null);
    assert.equal(manager.getState().restoreProgress, null);

    // 3. Cancel in native picker resets restoreProgress to null
    shouldCancelPick = true;
    const canceledRes = await manager.pickAndValidateRestoreFile();
    assert.equal(canceledRes, null);
    assert.equal(manager.getState().restoreProgress, null);
    assert.equal(manager.getState().isBusy, false);
  } finally {
    unsubscribe();
  }
});
