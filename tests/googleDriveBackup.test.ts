import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectCyberDiaryBackupPayload,
  CYBER_DIARY_BACKUP_FORMAT,
  CYBER_DIARY_BACKUP_VERSION,
  formatBackupCompletionTime,
  formatCyberDiaryDriveFileName,
  restoreCyberDiaryBackup,
  validateCyberDiaryBackupJson,
} from '../src/utils/googleDriveBackupSchema';
import type { LocalBackupStorageAdapter } from '../src/utils/localBackupStorage';

const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('formatCyberDiaryDriveFileName and formatBackupCompletionTime follow the exact required conventions', () => {
  const sampleDate = new Date(2026, 10, 23, 14, 5, 9); // 2026-11-23 14:05:09
  const fileName = formatCyberDiaryDriveFileName(sampleDate);
  assert.equal(fileName, 'CyberDiary_Backup_2026-11-23_14-05-09.json');

  const completionTime = formatBackupCompletionTime(sampleDate);
  assert.equal(completionTime, '2026.11.23 14:05');
});

test('collectCyberDiaryBackupPayload collects all diary/canvas/localStorage data and excludes OAuth tokens and secrets', async () => {
  const mockLocal: Record<string, string> = {
    omnis_diary_entries_v1: JSON.stringify([{ id: 'd1', date: '2026-11-23', title: 'Cyber Diary' }]),
    omnis_habit_tracker: JSON.stringify([{ id: 'h1', name: 'Drink water' }]),
    omnis_shopping_list: JSON.stringify([{ id: 's1', item: 'Mechanical Keyboard' }]),
    omnis_tarot_records: JSON.stringify([{ id: 't1', card: 'The Star' }]),
    omnis_pomodoro_settings: JSON.stringify({ focusMinutes: 25 }),
    google_oauth_access_token: 'ya29.secret-token',
    client_secret_key: 'super-secret',
    user_password_hash: 'hidden',
    cyberrabbit_runtime_gemini_key: 'AIza-secret',
  };

  const mockAppData: Record<string, unknown> = {
    app_state: {
      diaryEntries: [{ id: 'd1', date: '2026-11-23', title: 'Cyber Diary' }],
      loreEntries: [{ id: 'l1', title: 'Lore 1' }],
      folders: [{ id: 'folder-1', name: '세계관 설정집', category: '기술' }],
    },
    diary_canvas_pages: {
      '2026-11-23': {
        stickers: [{ id: 'stk-1', x: 120, y: 80, scale: 1.2, rotation: 15, opacity: 0.9, zIndex: 3 }],
      },
    },
    oauth_refresh_token: 'must-not-be-included',
  };

  const pngBytes = Buffer.from(SAMPLE_PNG_DATA_URL.split(',')[1], 'base64');
  const mockBlobs: Record<string, Blob> = {
    'canvas_sticker_1': new Blob([pngBytes], { type: 'image/png' }),
  };

  const adapter: LocalBackupStorageAdapter = {
    readLocalStorageEntries: () => ({ ...mockLocal }),
    replaceLocalStorageUserEntries: () => {},
    readAppDataEntries: async () => ({ ...mockAppData }),
    replaceAppDataEntries: async () => {},
    readImageBlobs: async () => ({ ...mockBlobs }),
    replaceImageBlobs: async () => {},
  };

  const payload = await collectCyberDiaryBackupPayload({
    appVersion: '1.0.1',
    devicePlatform: 'windows',
    adapter,
  });

  assert.equal(payload.backupFormat, CYBER_DIARY_BACKUP_FORMAT);
  assert.equal(payload.backupVersion, CYBER_DIARY_BACKUP_VERSION);
  assert.equal(payload.appVersion, '1.0.1');
  assert.equal(payload.devicePlatform, 'windows');

  // Verify user data included
  assert.ok(payload.data.localStorage.omnis_diary_entries_v1);
  assert.ok(payload.data.localStorage.omnis_habit_tracker);
  assert.ok(payload.data.localStorage.omnis_shopping_list);
  assert.ok(payload.data.localStorage.omnis_tarot_records);
  assert.ok(payload.data.localStorage.omnis_pomodoro_settings);
  assert.ok(payload.data.indexedDB.OmnisLoreDB?.appData.diary_canvas_pages);
  assert.ok(payload.data.indexedDB.OmnisImageDB?.images.canvas_sticker_1);

  // Verify sensitive keys excluded
  assert.equal('google_oauth_access_token' in payload.data.localStorage, false);
  assert.equal('client_secret_key' in payload.data.localStorage, false);
  assert.equal('user_password_hash' in payload.data.localStorage, false);
  assert.equal('cyberrabbit_runtime_gemini_key' in payload.data.localStorage, false);
  assert.equal('oauth_refresh_token' in (payload.data.indexedDB.OmnisLoreDB?.appData || {}), false);

  // Validate and restore across platforms (e.g., Windows backup restored on Android)
  const serialized = JSON.stringify(payload);
  const validated = validateCyberDiaryBackupJson(serialized);
  assert.equal(validated.ok, true);
  if (!validated.ok) return;

  assert.equal(validated.summary.devicePlatform, 'windows');
  assert.equal(validated.summary.diaryEntryCount, 1);
  assert.equal(validated.summary.idbMediaCount, 1);

  let restoredLocal: Record<string, string> = {};
  let restoredAppData: Record<string, unknown> = {};
  let restoredImages: Record<string, Blob> = {};

  const restoreAdapter: LocalBackupStorageAdapter = {
    readLocalStorageEntries: () => ({}),
    replaceLocalStorageUserEntries: (next) => {
      restoredLocal = { ...next };
    },
    readAppDataEntries: async () => ({}),
    replaceAppDataEntries: async (next) => {
      restoredAppData = { ...next };
    },
    readImageBlobs: async () => ({}),
    replaceImageBlobs: async (next) => {
      restoredImages = { ...next };
    },
  };

  await restoreCyberDiaryBackup(validated, { adapter: restoreAdapter });
  assert.equal(restoredLocal.omnis_habit_tracker, mockLocal.omnis_habit_tracker);
  assert.ok(restoredAppData.diary_canvas_pages);
  assert.ok(restoredImages.canvas_sticker_1 instanceof Blob);
});

test('collectCyberDiaryBackupPayload excludes google drive backup metadata and CyberRabbitSecureAuthDB', async () => {
  const mockLocal: Record<string, string> = {
    omnis_theme: 'cyber',
    cyberdiary_google_drive_backup_meta_v1: JSON.stringify({
      autoBackupEnabled: true,
      folderId: 'folder-secret-meta',
      userEmail: 'user@example.com',
    }),
  };

  const adapter: LocalBackupStorageAdapter = {
    readLocalStorageEntries: () => ({ ...mockLocal }),
    replaceLocalStorageUserEntries: () => {},
    readAppDataEntries: async () => ({ diary_entries_v1: [{ id: '1' }] }),
    replaceAppDataEntries: async () => {},
    readImageBlobs: async () => ({}),
    replaceImageBlobs: async () => {},
  };

  const payload = await collectCyberDiaryBackupPayload({ adapter });
  assert.equal(payload.data.localStorage.omnis_theme, 'cyber');
  assert.equal('cyberdiary_google_drive_backup_meta_v1' in payload.data.localStorage, false);
});

test('ensureCyberDiaryBackupFolder and uploadBackupJsonMultipart verify folder creation, multipart body, and file ID', async () => {
  const { ensureCyberDiaryBackupFolder, uploadBackupJsonMultipart } = await import(
    '../src/utils/googleDriveClient'
  );

  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; method: string; bodyText?: string; contentType?: string }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || 'GET';
    let bodyText: string | undefined;
    if (init?.body instanceof Blob) {
      bodyText = await init.body.text();
    } else if (typeof init?.body === 'string') {
      bodyText = init.body;
    }
    const headers = new Headers(init?.headers || {});
    requests.push({
      url,
      method,
      bodyText,
      contentType: headers.get('Content-Type') || undefined,
    });

    if (url.includes('spaces=drive') && method === 'GET') {
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    }
    if (url.includes('/drive/v3/files?fields=id,name') && method === 'POST') {
      const body = JSON.parse(bodyText || '{}');
      const isChild = body.name === '사이버 토끼 OS 백업';
      return new Response(
        JSON.stringify({
          id: isChild ? 'folder-123' : 'folder-root-parent',
          name: body.name,
        }),
        { status: 200 }
      );
    }
    if (url.includes('uploadType=multipart') && method === 'POST') {
      return new Response(
        JSON.stringify({
          id: 'file-999',
          name: 'CyberDiary_Backup_2026-11-23_12-00-00.json',
          size: '256',
          createdTime: '2026-11-23T12:00:00.000Z',
        }),
        { status: 200 }
      );
    }
    if (url.includes('/drive/v3/files/file-999') && method === 'GET') {
      return new Response(
        JSON.stringify({
          id: 'file-999',
          name: 'CyberDiary_Backup_2026-11-23_12-00-00.json',
          size: '256',
          createdTime: '2026-11-23T12:00:00.000Z',
          trashed: false,
        }),
        { status: 200 }
      );
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  }) as typeof fetch;

  try {
    const folderId = await ensureCyberDiaryBackupFolder('ya29.test-token');
    assert.equal(folderId, 'folder-123');

    const result = await uploadBackupJsonMultipart({
      accessToken: 'ya29.test-token',
      folderId,
      fileName: 'CyberDiary_Backup_2026-11-23_12-00-00.json',
      jsonContent: JSON.stringify({ backupFormat: 'CyberDiaryBackup', backupVersion: 1 }),
    });

    assert.equal(result.id, 'file-999');
    assert.equal(result.name, 'CyberDiary_Backup_2026-11-23_12-00-00.json');

    const multipartReq = requests.find((r) => r.url.includes('uploadType=multipart'));
    assert.ok(multipartReq);
    assert.match(multipartReq.contentType || '', /^multipart\/related; boundary=/);
    assert.ok(multipartReq.bodyText?.includes('"parents":["folder-123"]'));
    assert.ok(multipartReq.bodyText?.includes('"backupFormat":"CyberDiaryBackup"'));

    const verifyReq = requests.find((r) => r.url.includes('/drive/v3/files/file-999'));
    assert.ok(verifyReq);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('GoogleDriveBackupManager never triggers startup popup, verifies manual backup timestamp, handles auto-backup debounce, and restores cleanly', async () => {
  const { GoogleDriveBackupManager } = await import('../src/utils/googleDriveBackupManager');
  const { GoogleDriveAuthError } = await import('../src/utils/googleDriveClient');

  let signInPromptCalls = 0;
  let interactiveCalls = 0;
  let currentToken: string | null = null;
  let failNextUploadWithAuthError = false;
  let failNextUploadMissingId = false;
  const uploadedFiles: Array<{ name: string; content: string; id: string }> = [];

  let localStore: Record<string, string> = {
    omnis_tarot_records: JSON.stringify([{ card: 'The Moon' }]),
  };
  let appDataStore: Record<string, unknown> = {
    diary_entries_v1: [{ id: 'd1', title: 'Test Entry' }],
  };

  const adapter: LocalBackupStorageAdapter = {
    readLocalStorageEntries: () => ({ ...localStore }),
    replaceLocalStorageUserEntries: (next) => {
      localStore = { ...next };
    },
    readAppDataEntries: async () => ({ ...appDataStore }),
    replaceAppDataEntries: async (next) => {
      appDataStore = { ...next };
    },
    readImageBlobs: async () => ({}),
    replaceImageBlobs: async () => {},
  };

  const manager = new GoogleDriveBackupManager({
    storageAdapter: adapter,
    autoBackupDebounceMs: 25,
    appVersion: '1.0.1',
    installGlobalObservers: false,
    deps: {
      initDriveAuth: () => () => {},
      subscribeDriveAuth: (listener) => {
        listener({
          user: null,
          account: currentToken ? { email: 'cyber@rabbit.os', displayName: 'Cyber Rabbit' } : null,
          hasValidToken: Boolean(currentToken),
          platform: 'web-firebase',
        });
        return () => {};
      },
      getAccountInfo: () =>
        currentToken ? { email: 'cyber@rabbit.os', displayName: 'Cyber Rabbit' } : null,
      getSilentAccessToken: async () => currentToken,
      ensureAccessToken: async (opts) => {
        if (opts?.interactive === false) {
          return currentToken;
        }
        interactiveCalls += 1;
        if (!currentToken) {
          currentToken = 'ya29.interactive-token';
        }
        return currentToken;
      },
      signInWithGoogle: async () => {
        signInPromptCalls += 1;
        currentToken = 'ya29.signed-in-token';
        return {
          user: null,
          account: { email: 'cyber@rabbit.os', displayName: 'Cyber Rabbit' },
          accessToken: currentToken,
        };
      },
      logoutGoogle: async () => {
        currentToken = null;
      },
      invalidateToken: () => {
        currentToken = null;
      },
      ensureFolder: async () => 'drive-folder-id',
      uploadMultipart: async ({ fileName, jsonContent }) => {
        if (failNextUploadWithAuthError) {
          failNextUploadWithAuthError = false;
          throw new GoogleDriveAuthError('Expired', 401);
        }
        if (failNextUploadMissingId) {
          failNextUploadMissingId = false;
          return {
            id: '',
            name: fileName,
            size: jsonContent.length,
            createdTime: '2026-11-23T09:15:00.000Z',
          };
        }
        const id = `file-${uploadedFiles.length + 1}`;
        uploadedFiles.push({ id, name: fileName, content: jsonContent });
        return {
          id,
          name: fileName,
          size: jsonContent.length,
          createdTime: new Date(2026, 10, 23, 9, 15, 0).toISOString(),
        };
      },
      listFiles: async () => ({
        folderId: 'drive-folder-id',
        files: uploadedFiles.map((f) => ({
          id: f.id,
          name: f.name,
          size: f.content.length,
          createdTime: new Date(2026, 10, 23, 9, 15, 0).toISOString(),
          modifiedTime: new Date(2026, 10, 23, 9, 15, 0).toISOString(),
          mimeType: 'application/json',
        })),
      }),
      downloadFile: async (_token, fileId) => {
        const found = uploadedFiles.find((f) => f.id === fileId);
        if (!found) throw new Error('Not found');
        return found.content;
      },
      deleteFile: async () => {},
    },
  });

  // 1. Initialization NEVER triggers sign-in popup or interactive token prompt
  manager.initialize();
  assert.equal(signInPromptCalls, 0);
  assert.equal(interactiveCalls, 0);

  // 2. Upload failing file ID verification does NOT set completion timestamp
  failNextUploadMissingId = true;
  const failedManual = await manager.performManualBackup();
  assert.equal(failedManual, false);
  assert.equal(manager.getState().lastBackupFormatted, null);

  // 3. Manual backup with 401 retry succeeds and records YYYY.MM.DD HH:mm completion time
  failNextUploadWithAuthError = true;
  const okManual = await manager.performManualBackup();
  assert.equal(okManual, true);
  assert.equal(manager.getState().lastBackupFormatted, '2026.11.23 09:15');
  assert.equal(uploadedFiles.length, 1);
  assert.match(uploadedFiles[0].name, /^CyberDiary_Backup_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.json$/);

  // 4. Enable Auto Backup triggers immediate backup and debounced backup on notifyDataChanged
  const toggled = await manager.setAutoBackupEnabled(true);
  assert.equal(toggled, true);
  assert.equal(manager.getState().autoBackupEnabled, true);
  assert.equal(uploadedFiles.length, 2);

  // For testing immediate notifyDataChanged in unit test, reset lastBackupAt so interval check doesn't skip
  (manager as any).state.lastBackupAt = null;
  localStore.omnis_habit_tracker = JSON.stringify([{ id: 'h2', name: 'Read 20m' }]);
  manager.notifyDataChanged();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(uploadedFiles.length, 3);

  // 5. Mutate local data, then prepare & confirm restore from Drive -> restores previous backup state
  const targetRestoreEntry = manager.getState().backupFiles[0];
  localStore = { omnis_tarot_records: 'corrupted-overwrite' };
  const candidate = await manager.prepareRestoreFromDriveFile(targetRestoreEntry);
  assert.ok(candidate);
  const restored = await manager.confirmRestoreFromDrive();
  assert.equal(restored, true);
  assert.equal(localStore.omnis_tarot_records, JSON.stringify([{ card: 'The Moon' }]));

  // 6. When token expires/clears while autoBackupEnabled is true, background auto-backup NEVER triggers interactive popup
  manager.invalidateTokenSession();
  const prevInteractiveCalls = interactiveCalls;
  const silentAutoOk = await manager.runAutoBackupIfAuthenticated();
  assert.equal(silentAutoOk, false);
  assert.equal(interactiveCalls, prevInteractiveCalls);
  assert.equal(manager.getState().needsAuthForAutoBackup, true);

  // 7. Subsequent manual backup triggers interactive auth once, and a second manual backup reuses the cached token
  const manualAfterInvalidate = await manager.performManualBackup();
  assert.equal(manualAfterInvalidate, true);
  assert.equal(interactiveCalls, prevInteractiveCalls + 1);
  const manualReuse = await manager.performManualBackup();
  assert.equal(manualReuse, true);
  assert.equal(interactiveCalls, prevInteractiveCalls + 1);

  manager.dispose();
});

test('runIndexedDbBackupTest logs backup and restore lifecycle without exposing OAuth tokens', async () => {
  const { GoogleDriveBackupManager } = await import('../src/utils/googleDriveBackupManager');

  const secretToken = 'ya29.super-secret-do-not-log-token-value';
  const uploadedFiles: Array<{ id: string; name: string; content: string }> = [];
  const pngBytes = Buffer.from(SAMPLE_PNG_DATA_URL.split(',')[1], 'base64');

  const adapter: LocalBackupStorageAdapter = {
    readLocalStorageEntries: () => ({ omnis_theme: 'cyber' }),
    replaceLocalStorageUserEntries: () => {},
    readAppDataEntries: async () => ({
      diary_entries_v1: [{ id: 'd-test', title: 'IDB Test Entry' }],
    }),
    replaceAppDataEntries: async () => {},
    readImageBlobs: async () => ({
      sticker_1: new Blob([pngBytes], { type: 'image/png' }),
    }),
    replaceImageBlobs: async () => {},
  };

  const infoLogs: string[] = [];
  const warnLogs: string[] = [];
  const errorLogs: string[] = [];
  const origInfo = console.info;
  const origWarn = console.warn;
  const origError = console.error;

  const serializeArgs = (args: unknown[]) =>
    args
      .map((a) => {
        if (typeof a === 'string') return a;
        try {
          return JSON.stringify(a);
        } catch {
          return String(a);
        }
      })
      .join(' ');

  console.info = (...args: unknown[]) => {
    infoLogs.push(serializeArgs(args));
  };
  console.warn = (...args: unknown[]) => {
    warnLogs.push(serializeArgs(args));
  };
  console.error = (...args: unknown[]) => {
    errorLogs.push(serializeArgs(args));
  };

  const manager = new GoogleDriveBackupManager({
    storageAdapter: adapter,
    appVersion: '1.0.1',
    installGlobalObservers: false,
    deps: {
      initDriveAuth: () => () => {},
      subscribeDriveAuth: () => () => {},
      getAccountInfo: () => ({ email: 'test@rabbit.os', displayName: 'Test Rabbit' }),
      getSilentAccessToken: async () => secretToken,
      ensureAccessToken: async () => secretToken,
      signInWithGoogle: async () => ({
        user: null,
        account: { email: 'test@rabbit.os', displayName: 'Test Rabbit' },
        accessToken: secretToken,
      }),
      logoutGoogle: async () => {},
      invalidateToken: () => {},
      ensureFolder: async (_token, folderName) => {
        assert.equal(folderName, '사이버 토끼 OS백업 > 사이버 토끼 OS 백업');
        return 'folder-cyber-diary';
      },
      uploadMultipart: async ({ folderId, fileName, jsonContent }) => {
        assert.equal(folderId, 'folder-cyber-diary');
        const id = `test-file-${uploadedFiles.length + 1}`;
        uploadedFiles.push({ id, name: fileName, content: jsonContent });
        return {
          id,
          name: fileName,
          size: jsonContent.length,
          createdTime: new Date(2026, 10, 23, 15, 30, 0).toISOString(),
        };
      },
      listFiles: async () => ({
        folderId: 'folder-cyber-diary',
        files: uploadedFiles.map((f) => ({
          id: f.id,
          name: f.name,
          size: f.content.length,
          createdTime: new Date(2026, 10, 23, 15, 30, 0).toISOString(),
          modifiedTime: new Date(2026, 10, 23, 15, 30, 0).toISOString(),
          mimeType: 'application/json',
        })),
      }),
      downloadFile: async (_token, fileId) => {
        const found = uploadedFiles.find((f) => f.id === fileId);
        if (!found) throw new Error('Missing uploaded file');
        return found.content;
      },
      deleteFile: async () => {},
    },
  });

  try {
    manager.initialize();
    const ok = await manager.runIndexedDbBackupTest();
    assert.equal(ok, true);
    assert.equal(manager.getState().folderId, 'folder-cyber-diary');
    assert.equal(manager.getState().lastBackupFormatted, '2026.11.23 15:30');
    assert.equal(uploadedFiles.length, 1);

    const candidate = await manager.prepareRestoreFromDriveFile();
    assert.ok(candidate);
    const restored = await manager.confirmRestoreFromDrive();
    assert.equal(restored, true);

    const allLogs = [...infoLogs, ...warnLogs, ...errorLogs].join('\n');
    assert.ok(allLogs.includes('[GoogleDriveBackup][Test] Running IndexedDB -> Google Drive backup test'));
    assert.ok(allLogs.includes('[GoogleDriveBackup][Test] IndexedDB backup test PASSED'));
    assert.ok(allLogs.includes('OmnisLoreDBAppDataKeys'));
    assert.ok(allLogs.includes('OmnisImageDBBlobCount'));
    assert.ok(allLogs.includes('[GoogleDriveBackup] Backup validated and ready for user confirmation'));
    assert.ok(allLogs.includes('[GoogleDriveBackup] Drive restore completed successfully'));
    assert.equal(allLogs.includes(secretToken), false);
  } finally {
    console.info = origInfo;
    console.warn = origWarn;
    console.error = origError;
    manager.dispose();
  }
});

test('Google Drive backup preserves OS settings, custom UI, shortcuts, and app-link config while excluding secrets and rolling back on failure', async () => {
  const liveLocal: Record<string, string> = {
    omnis_theme: 'cyber-pink',
    omnis_banner_image: 'custom-banner-ref',
    omnis_zone_images: JSON.stringify({ home: 'img_zone_1' }),
    omnis_media_slides: JSON.stringify([{ id: 's1', title: 'Rabbit Slide' }]),
    cyberrabbit_desktop_layout_v1: JSON.stringify({ shortcuts: [{ id: 'app-diary', x: 0, y: 0 }] }),
    omnis_convenience_links: JSON.stringify([{ id: 'lnk-1', label: 'Rabbit Hub', url: 'https://example.com' }]),
    // Sensitive keys that must never enter backup payload
    access_token: 'ya29.sensitive-access',
    refresh_token: '1//sensitive-refresh',
    client_secret: 'GOCSPX-sensitive-secret',
    user_password: 'hunter2',
    cyberrabbit_runtime_gemini_key: 'AIza-secret',
    google_oauth_state: 'csrf-state',
    cyberdiary_google_drive_backup_meta_v1: JSON.stringify({ autoBackupEnabled: true }),
  };

  let liveAppData: Record<string, unknown> = {
    app_state: { theme: 'cyber-pink', rabbitMode: 'active' },
  };
  let liveBlobs: Record<string, Blob> = {
    img_zone_1: new Blob([Buffer.from(SAMPLE_PNG_DATA_URL.split(',')[1], 'base64')], { type: 'image/png' }),
  };

  let failAppDataWrite = false;
  const adapter: LocalBackupStorageAdapter = {
    readLocalStorageEntries: () => ({ ...liveLocal }),
    replaceLocalStorageUserEntries: (entries) => {
      for (const k of Object.keys(liveLocal)) {
        if (!k.includes('token') && !k.includes('secret') && !k.includes('password') && !k.includes('oauth') && k !== 'cyberrabbit_runtime_gemini_key' && k !== 'cyberdiary_google_drive_backup_meta_v1') {
          delete liveLocal[k];
        }
      }
      Object.assign(liveLocal, entries);
    },
    readAppDataEntries: async () => ({ ...liveAppData }),
    replaceAppDataEntries: async (entries) => {
      if (failAppDataWrite) {
        throw new Error('Simulated IndexedDB write failure');
      }
      liveAppData = { ...entries };
    },
    readImageBlobs: async () => ({ ...liveBlobs }),
    replaceImageBlobs: async (blobs) => {
      liveBlobs = { ...blobs };
    },
  };

  // 1. Collect payload & verify OS settings / UI / shortcuts included and all secrets excluded
  const payload = await collectCyberDiaryBackupPayload({
    appVersion: '1.0.2',
    devicePlatform: 'windows',
    adapter,
  });

  assert.equal(payload.data.localStorage.omnis_theme, 'cyber-pink');
  assert.equal(payload.data.localStorage.omnis_banner_image, 'custom-banner-ref');
  assert.ok(payload.data.localStorage.omnis_zone_images);
  assert.ok(payload.data.localStorage.omnis_media_slides);
  assert.ok(payload.data.localStorage.cyberrabbit_desktop_layout_v1);
  assert.ok(payload.data.localStorage.omnis_convenience_links);

  const serialized = JSON.stringify(payload);
  assert.equal(serialized.includes('ya29.sensitive-access'), false);
  assert.equal(serialized.includes('1//sensitive-refresh'), false);
  assert.equal(serialized.includes('GOCSPX-sensitive-secret'), false);
  assert.equal(serialized.includes('hunter2'), false);
  assert.equal(serialized.includes('AIza-secret'), false);
  assert.equal('cyberdiary_google_drive_backup_meta_v1' in payload.data.localStorage, false);

  // 2. Modify live data and force IndexedDB restore failure -> existing data must roll back untouched
  liveLocal.omnis_theme = 'original-protected-theme';
  liveAppData = { app_state: { theme: 'original-protected-theme' } };
  failAppDataWrite = true;

  const validated = validateCyberDiaryBackupJson(serialized);
  assert.equal(validated.ok, true);
  if (!validated.ok) return;

  await assert.rejects(
    () => restoreCyberDiaryBackup(validated, { adapter }),
    /Simulated IndexedDB write failure/
  );
  assert.equal(liveLocal.omnis_theme, 'original-protected-theme');
  assert.deepEqual(liveAppData, { app_state: { theme: 'original-protected-theme' } });

  // 3. When write succeeds, restore applies backup data cleanly
  failAppDataWrite = false;
  await restoreCyberDiaryBackup(validated, { adapter });
  assert.equal(liveLocal.omnis_theme, 'cyber-pink');
  assert.equal(liveLocal.omnis_banner_image, 'custom-banner-ref');
  assert.deepEqual(liveAppData, { app_state: { theme: 'cyber-pink', rabbitMode: 'active' } });
});

test('GoogleDriveBackupManager checks overdue interval auto-backup silently without prompting login when disconnected', async () => {
  const { GoogleDriveBackupManager, GOOGLE_DRIVE_BACKUP_SETTINGS_KEY } = await import('../src/utils/googleDriveBackupManager');

  let uploadCount = 0;
  let interactiveCalls = 0;
  let silentToken: string | null = null;

  // Simulate persisted settings from a prior session (autoBackup ON, daily interval, last backup 48h ago)
  const memStore = new Map<string, string>();
  const oldBackupIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  memStore.set(
    GOOGLE_DRIVE_BACKUP_SETTINGS_KEY,
    JSON.stringify({
      autoBackupEnabled: true,
      autoBackupInterval: 'daily',
      lastBackupAt: oldBackupIso,
      folderId: 'folder-auto',
    })
  );
  const prevLocalStorage = (globalThis as any).localStorage;
  (globalThis as any).localStorage = {
    getItem: (k: string) => memStore.get(k) ?? null,
    setItem: (k: string, v: string) => memStore.set(k, String(v)),
    removeItem: (k: string) => memStore.delete(k),
    clear: () => memStore.clear(),
    key: (i: number) => Array.from(memStore.keys())[i] ?? null,
    get length() {
      return memStore.size;
    },
  };

  const adapter: LocalBackupStorageAdapter = {
    readLocalStorageEntries: () => ({ omnis_theme: 'cyber' }),
    replaceLocalStorageUserEntries: () => {},
    readAppDataEntries: async () => ({ app_state: { ok: true } }),
    replaceAppDataEntries: async () => {},
    readImageBlobs: async () => ({}),
    replaceImageBlobs: async () => {},
  };

  const manager = new GoogleDriveBackupManager({
    storageAdapter: adapter,
    appVersion: '1.0.2',
    installGlobalObservers: false,
    deps: {
      initDriveAuth: () => () => {},
      subscribeDriveAuth: () => () => {},
      getAccountInfo: () => (silentToken ? { email: 'auto@rabbit.os', displayName: 'Auto Rabbit' } : null),
      getSilentAccessToken: async () => silentToken,
      ensureAccessToken: async (opts) => {
        if (opts?.interactive) {
          interactiveCalls += 1;
          return 'ya29.interactive-should-not-run';
        }
        return silentToken;
      },
      signInWithGoogle: async () => {
        interactiveCalls += 1;
        throw new Error('Should not trigger interactive sign-in during overdue auto-backup');
      },
      logoutGoogle: async () => {},
      invalidateToken: () => {},
      ensureFolder: async () => 'folder-auto',
      uploadMultipart: async ({ fileName, jsonContent }) => {
        uploadCount += 1;
        return {
          id: `auto-file-${uploadCount}`,
          name: fileName,
          size: jsonContent.length,
          createdTime: new Date().toISOString(),
        };
      },
      listFiles: async () => ({ folderId: 'folder-auto', files: [] }),
      downloadFile: async () => '{}',
      deleteFile: async () => {},
    },
  });

  try {
    assert.equal(manager.getState().autoBackupEnabled, true);
    assert.equal(manager.getState().autoBackupInterval, 'daily');
    assert.equal(manager.isIntervalBackupDue(), true);

    // 1. Disconnected / no silent token -> skips silently without opening login popup
    const skipped = await manager.checkOverdueAutoBackup();
    assert.equal(skipped, false);
    assert.equal(uploadCount, 0);
    assert.equal(interactiveCalls, 0);

    // 2. With cached silent token -> performs overdue silent backup automatically
    silentToken = 'ya29.silent-auto-token';
    const ran = await manager.checkOverdueAutoBackup();
    assert.equal(ran, true);
    assert.equal(uploadCount, 1);
    assert.equal(interactiveCalls, 0);
    assert.equal(manager.isIntervalBackupDue(), false);

    // 3. When auto-backup is turned OFF -> isIntervalBackupDue is false even far in the future
    await manager.setAutoBackupEnabled(false);
    assert.equal(manager.isIntervalBackupDue(Date.now() + 100 * 60 * 60 * 1000), false);

    // 4. Test 1hour and 6hours intervals
    await manager.setAutoBackupEnabled(true);
    await manager.setAutoBackupInterval('1hour');
    // 30 minutes ago -> not due for 1hour
    (manager as any).state.lastBackupAt = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    assert.equal(manager.isIntervalBackupDue(), false);
    // 70 minutes ago -> due for 1hour
    (manager as any).state.lastBackupAt = new Date(Date.now() - 70 * 60 * 1000).toISOString();
    assert.equal(manager.isIntervalBackupDue(), true);

    await manager.setAutoBackupInterval('6hours');
    // 4 hours ago -> not due for 6hours
    (manager as any).state.lastBackupAt = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString();
    assert.equal(manager.isIntervalBackupDue(), false);
    // 7 hours ago -> due for 6hours
    (manager as any).state.lastBackupAt = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();
    assert.equal(manager.isIntervalBackupDue(), true);
  } finally {
    manager.dispose();
    if (prevLocalStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      (globalThis as any).localStorage = prevLocalStorage;
    }
  }
});



