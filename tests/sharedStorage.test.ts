import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import {readFileSync} from 'node:fs';
import {
  checkSharedDriveTarget,
  createSharedDriveFolder,
  ensureCyberDiaryBackupFolder,
  ensureDriveFolderPath,
  parseGoogleDriveId,
  SHARED_WORK_OS_FOLDER_PATH,
} from '../src/utils/googleDriveClient';
import {RECOVERY_BACKUP_FOLDER_PATH} from '../src/utils/googleDriveBackupSchema';
import {
  changeSharedFolder,
  createSharedStorageFolder,
  ensureDefaultSharedOsFolder,
  readSharedFolders,
  resolveSharedStorageFolderId,
} from '../src/utils/sharedStorageConfig';
import {getGoogleAuthManager} from '../src/utils/googleAuthManager';
import {invalidateCachedAccessTokenAsync} from '../src/utils/googleDriveAuth';
import {
  inspectSharedProgramTarget,
  loadOsSharedArchiveFromDrive,
  resetSharedStartupStateForTest,
  saveOsSharedArchiveNow,
  startSharedData,
} from '../src/utils/sharedData';
import {collectSharedArchive, isExcludedOsDiaryKey} from '../src/utils/sharedArchiveSnapshots';
import {saveStoredCharacters} from '../src/utils/characterArchiveStorage';
import {SHARED_FORMAT, sharedFileProperties, type SharedSnapshot} from '../src/utils/sharedSnapshotProtocol';

let activeDesktopStatusProvider: (() => Promise<any>) | null = null;

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    },
  };
}

function createFakeIndexedDb() {
  const databases = new Map<string, Map<string, Map<IDBValidKey, unknown>>>();

  function ensureStore(dbName: string, storeName: string) {
    let db = databases.get(dbName);
    if (!db) {
      db = new Map();
      databases.set(dbName, db);
    }
    let store = db.get(storeName);
    if (!store) {
      store = new Map();
      db.set(storeName, store);
    }
    return store;
  }

  return {
    databases,
    indexedDB: {
      open(name: string) {
        const request: any = {
          result: null,
          error: null,
          onsuccess: null,
          onerror: null,
          onupgradeneeded: null,
          onblocked: null,
        };
        queueMicrotask(() => {
          const dbMap = databases.get(name) ?? new Map<string, Map<IDBValidKey, unknown>>();
          if (!databases.has(name)) databases.set(name, dbMap);
          const dbObj: any = {
            objectStoreNames: {
              contains: (storeName: string) => dbMap.has(storeName),
            },
            createObjectStore: (storeName: string) => {
              ensureStore(name, storeName);
            },
            close: () => {},
            onversionchange: null,
            onclose: null,
            transaction(storeName: string) {
              const map = ensureStore(name, storeName);
              const tx: any = {
                error: null,
                oncomplete: null,
                onabort: null,
                onerror: null,
                abort() {
                  queueMicrotask(() => tx.onabort?.());
                },
                objectStore() {
                  return {
                    get(key: IDBValidKey) {
                      const req: any = {result: undefined, error: null, onsuccess: null, onerror: null};
                      queueMicrotask(() => {
                        req.result = map.get(key);
                        req.onsuccess?.();
                      });
                      return req;
                    },
                    put(value: unknown, key: IDBValidKey) {
                      const req: any = {result: key, error: null, onsuccess: null, onerror: null};
                      queueMicrotask(() => {
                        map.set(key, value);
                        req.onsuccess?.();
                      });
                      return req;
                    },
                    delete(key: IDBValidKey) {
                      const req: any = {result: undefined, error: null, onsuccess: null, onerror: null};
                      queueMicrotask(() => {
                        map.delete(key);
                        req.onsuccess?.();
                      });
                      return req;
                    },
                  };
                },
              };
              queueMicrotask(() => {
                // Allow synchronous handlers inside request.onsuccess to settle first
                setTimeout(() => tx.oncomplete?.(), 0);
              });
              return tx;
            },
          };
          request.result = dbObj;
          request.onupgradeneeded?.();
          request.onsuccess?.();
        });
        return request;
      },
    } as unknown as IDBFactory,
  };
}

function installBrowserEnv(accountEmail: string) {
  const fakeIdb = createFakeIndexedDb();
  const localStorage = createMemoryStorage();
  const events = new EventTarget();
  const prev = {
    window: (globalThis as any).window,
    localStorage: (globalThis as any).localStorage,
    indexedDB: (globalThis as any).indexedDB,
    CustomEvent: (globalThis as any).CustomEvent,
  };

  activeDesktopStatusProvider = async () => ({
    platform: 'windows-electron',
    clientConfigured: true,
    status: 'connected',
    account: {email: accountEmail, displayName: 'Rabbit Tester'},
    driveAccess: {verified: true, scopeSummary: 'drive.file'},
    needsReauth: false,
    lastError: null,
    vaultToken: {
      accessToken: 'test-token-win',
      expiresAt: Date.now() + 3600_000,
    },
  });

  const win: any = {
    localStorage,
    dispatchEvent: (ev: Event) => events.dispatchEvent(ev),
    addEventListener: (type: string, cb: any) => events.addEventListener(type, cb),
    removeEventListener: (type: string, cb: any) => events.removeEventListener(type, cb),
    cyberRabbitDesktop: {
      isDesktop: true,
      googleAuth: {
        getStatus: async () => activeDesktopStatusProvider!(),
      },
    },
  };

  (globalThis as any).window = win;
  (globalThis as any).localStorage = localStorage;
  (globalThis as any).indexedDB = fakeIdb.indexedDB;
  if (typeof (globalThis as any).CustomEvent === 'undefined') {
    (globalThis as any).CustomEvent = class CustomEvent extends Event {
      detail: unknown;
      constructor(type: string, init?: {detail?: unknown}) {
        super(type);
        this.detail = init?.detail;
      }
    };
  }

  return {
    fakeIdb,
    localStorage,
    win,
    restore() {
      (globalThis as any).window = prev.window;
      (globalThis as any).localStorage = prev.localStorage;
      (globalThis as any).indexedDB = prev.indexedDB;
      (globalThis as any).CustomEvent = prev.CustomEvent;
    },
  };
}

afterEach(() => {
  // Ensure clean fetch mock reset between tests
});

test('parseGoogleDriveId extracts IDs from folders, files, open links, and raw IDs', () => {
  assert.equal(parseGoogleDriveId('1aBcDeFgHiJkLmNoPqRsTuVwXyZ'), '1aBcDeFgHiJkLmNoPqRsTuVwXyZ');
  assert.equal(
    parseGoogleDriveId('https://drive.google.com/drive/folders/folder_123-ABC?usp=sharing'),
    'folder_123-ABC'
  );
  assert.equal(
    parseGoogleDriveId('https://drive.google.com/drive/u/0/folders/folder_u0_456'),
    'folder_u0_456'
  );
  assert.equal(
    parseGoogleDriveId('https://drive.google.com/file/d/file_987-xyz/view?usp=drive_link'),
    'file_987-xyz'
  );
  assert.equal(parseGoogleDriveId('https://drive.google.com/open?id=open_555'), 'open_555');
  assert.equal(parseGoogleDriveId('   '), null);
  assert.equal(parseGoogleDriveId('https://example.com/not-a-drive-link'), null);
});

test('createSharedDriveFolder and checkSharedDriveTarget handle folders and JSON files', async t => {
  const driveObjects = new Map<string, any>([
    [
      'folder-rw',
      {
        id: 'folder-rw',
        name: 'Shared RW',
        mimeType: 'application/vnd.google-apps.folder',
        capabilities: {canListChildren: true, canAddChildren: true},
      },
    ],
    [
      'folder-ro',
      {
        id: 'folder-ro',
        name: 'Shared RO',
        mimeType: 'application/vnd.google-apps.folder',
        capabilities: {canListChildren: true, canAddChildren: false},
      },
    ],
    [
      'file-in-rw',
      {
        id: 'file-in-rw',
        name: 'CyberRabbit_os_test.json',
        mimeType: 'application/json',
        parents: ['folder-rw'],
        capabilities: {canDownload: true},
      },
    ],
    [
      'file-orphan',
      {
        id: 'file-orphan',
        name: 'diary_export.json',
        mimeType: 'application/json',
        capabilities: {canDownload: true},
      },
    ],
  ]);

  t.mock.method(globalThis, 'fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method || 'GET').toUpperCase();

    if (url.pathname.endsWith('/drive/v3/files') && method === 'POST') {
      const body = JSON.parse(String(init?.body || '{}'));
      const created = {
        id: 'created-folder-1',
        name: body.name,
        mimeType: body.mimeType,
        capabilities: {canListChildren: true, canAddChildren: true},
      };
      driveObjects.set(created.id, created);
      return Response.json(created);
    }

    if (url.pathname.endsWith('/drive/v3/files') && method === 'GET') {
      return Response.json({files: []});
    }

    const match = url.pathname.match(/\/drive\/v3\/files\/([^/]+)$/);
    if (match) {
      const item = driveObjects.get(decodeURIComponent(match[1]));
      if (!item) return new Response('Not found', {status: 404});
      return Response.json(item);
    }
    return new Response('Unhandled', {status: 500});
  });

  const created = await createSharedDriveFolder('tok', 'CyberRabbit Shared');
  assert.equal(created.id, 'created-folder-1');
  assert.equal(created.name, 'CyberRabbit Shared');

  const fileInRw = await checkSharedDriveTarget(
    'tok',
    'https://drive.google.com/file/d/file-in-rw/view',
    true
  );
  assert.equal(fileInRw.kind, 'file');
  assert.equal(fileInRw.parentFolderId, 'folder-rw');
  assert.equal(fileInRw.canWrite, true);

  await assert.rejects(checkSharedDriveTarget('tok', 'folder-ro', true), /권한/);
  await assert.rejects(checkSharedDriveTarget('tok', 'file-orphan', true), /누적 저장/);

  const orphanReadOnly = await checkSharedDriveTarget('tok', 'file-orphan', false);
  assert.equal(orphanReadOnly.kind, 'file');
  assert.equal(orphanReadOnly.canRead, true);
  assert.equal(orphanReadOnly.canWrite, false);
});

test('OS shared location persists, changes, saves cumulatively, and loads Archive-only data across devices', async t => {
  const env = installBrowserEnv('SyncUser@Example.com');
  const driveFiles = new Map<
    string,
    {id: string; name: string; parents: string[]; properties?: Record<string, string>; content: string}
  >();
  const driveFolders = new Map<string, {id: string; name: string}>();
  let seq = 1;

  t.mock.method(globalThis, 'fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method || 'GET').toUpperCase();

    if (url.pathname.endsWith('/drive/v3/files/generateIds')) {
      return Response.json({ids: [`reserved-file-${seq++}`]});
    }

    if (url.pathname.endsWith('/upload/drive/v3/files') && method === 'POST') {
      const bodyText = await new Response(init?.body as BodyInit).text();
      const parts = bodyText.split(/--cyberdiary_multipart_[^\r\n]+/);
      const metaRaw = parts[1]?.split('\r\n\r\n').slice(1).join('\r\n\r\n').trim();
      const jsonRaw = parts[2]?.split('\r\n\r\n').slice(1).join('\r\n\r\n').trim();
      const meta = JSON.parse(metaRaw);
      const fileId = meta.id || `uploaded-${seq++}`;
      // Append-only verification: never overwrite existing file ID
      assert.equal(driveFiles.has(fileId), false, 'cumulative save must not overwrite an existing Drive file');
      driveFiles.set(fileId, {
        id: fileId,
        name: meta.name,
        parents: meta.parents || [],
        properties: meta.properties,
        content: jsonRaw,
      });
      return Response.json({
        id: fileId,
        name: meta.name,
        size: jsonRaw.length,
        createdTime: new Date().toISOString(),
      });
    }

    if (url.pathname.endsWith('/drive/v3/files') && method === 'POST') {
      const body = JSON.parse(String(init?.body || '{}'));
      const id = `shared-folder-${seq++}`;
      driveFolders.set(id, {id, name: body.name});
      return Response.json({
        id,
        name: body.name,
        mimeType: 'application/vnd.google-apps.folder',
        capabilities: {canListChildren: true, canAddChildren: true},
      });
    }

    if (url.pathname.endsWith('/drive/v3/files') && method === 'GET') {
      const q = url.searchParams.get('q') || '';
      const parentMatch = q.match(/'([^']+)' in parents/);
      const parentId = parentMatch?.[1];
      const files = Array.from(driveFiles.values())
        .filter(f => !parentId || f.parents.includes(parentId))
        .map(f => ({id: f.id, name: f.name, properties: f.properties}));
      return Response.json({files});
    }

    const match = url.pathname.match(/\/drive\/v3\/files\/([^/]+)$/);
    if (match) {
      const id = decodeURIComponent(match[1]);
      if (url.searchParams.get('alt') === 'media') {
        const file = driveFiles.get(id);
        if (!file) return new Response('Not found', {status: 404});
        return new Response(file.content, {status: 200});
      }
      const folder = driveFolders.get(id);
      if (folder) {
        return Response.json({
          id: folder.id,
          name: folder.name,
          mimeType: 'application/vnd.google-apps.folder',
          capabilities: {canListChildren: true, canAddChildren: true},
        });
      }
      const file = driveFiles.get(id);
      if (file) {
        return Response.json({
          id: file.id,
          name: file.name,
          mimeType: 'application/json',
          parents: file.parents,
          capabilities: {canDownload: true},
        });
      }
      return new Response('Not found', {status: 404});
    }
    return new Response(`Unexpected ${method} ${url}`, {status: 500});
  });

  try {
    // Initialize auth state on Device A
    const authManager = getGoogleAuthManager();
    await authManager.initialize({verifyDrive: false});

    // Seed Device A archive + non-archive data (diary, non-archive scrap, Program Link V2)
    saveStoredCharacters([
      {id: 'char_a', name: 'Aries', category: 'MAIN', isPrivate: false, role: 'Runner', image: '', tags: []},
    ]);
    env.localStorage.setItem('omnis_lore_items_STORY', JSON.stringify([{id: 's1', title: 'Chapter One'}]));
    env.localStorage.setItem(
      'omnis_unclassified_scraps',
      JSON.stringify([
        {id: 'arc_1', title: 'Archive Scrap', tags: ['#아카이브']},
        {id: 'file_1', title: 'Personal File Drop', tags: ['#일반파일']},
      ])
    );
    env.localStorage.setItem('omnis_diary_entries_v1', JSON.stringify([{id: 'diary-keep', title: 'Keep Diary'}]));
    env.localStorage.setItem('cyberrabbit_program_link_v2', JSON.stringify({code: '042819'}));

    // 1. Create folder on Device A
    const afterCreate = await createSharedStorageFolder('syncuser@example.com', 'os', 'test-token-win', 'Shared Archive A');
    assert.equal(afterCreate.os?.id, 'shared-folder-1');
    assert.equal(resolveSharedStorageFolderId(afterCreate.os), 'shared-folder-1');

    // Verify persistence across simulated app restart (re-reading from CyberRabbitSharedStorage)
    const persisted = await readSharedFolders('syncuser@example.com');
    assert.equal(persisted.os?.id, 'shared-folder-1');
    assert.equal(persisted.os?.name, 'Shared Archive A');

    // 2. Cumulative save #1 and #2 from Device A
    const snap1 = await saveOsSharedArchiveNow();
    assert.ok(snap1);
    assert.equal(snap1.parentId, null);

    env.localStorage.setItem('omnis_lore_items_STORY', JSON.stringify([{id: 's1', title: 'Chapter One'}, {id: 's2', title: 'Chapter Two'}]));
    const snap2 = await saveOsSharedArchiveNow();
    assert.ok(snap2);
    assert.equal(snap2.parentId, snap1.id);
    assert.equal(driveFiles.size, 2, 'both cumulative snapshots remain in Drive');

    // Also verify changing target to a specific Drive JSON file inside folder resolves parentFolderId
    const afterFileTarget = await changeSharedFolder(
      'syncuser@example.com',
      'os',
      'test-token-win',
      `https://drive.google.com/file/d/${Array.from(driveFiles.keys())[1]}/view`
    );
    assert.equal(afterFileTarget.os?.kind, 'file');
    assert.equal(afterFileTarget.os?.parentFolderId, 'shared-folder-1');
    assert.equal(resolveSharedStorageFolderId(afterFileTarget.os), 'shared-folder-1');

    // 3. Simulate Device B (e.g. Android) with completely different archive state, pointing to the same folder
    const deviceBStore = env.fakeIdb.databases.get('CyberRabbitSharedStorage')?.get('state');
    deviceBStore?.delete('archive:syncuser@example.com:shared-folder-1');
    saveStoredCharacters([]);
    env.localStorage.setItem('omnis_lore_items_STORY', JSON.stringify([]));
    env.localStorage.setItem(
      'omnis_unclassified_scraps',
      JSON.stringify([{id: 'local_non_archive', title: 'Keep Local Scrap', tags: ['#메모']}])
    );
    env.localStorage.setItem('omnis_diary_entries_v1', JSON.stringify([{id: 'android-diary', title: 'Android Diary'}]));
    env.localStorage.setItem('cyberrabbit_program_link_v2', JSON.stringify({code: '042819'}));

    await changeSharedFolder('syncuser@example.com', 'os', 'test-token-win', 'shared-folder-1');

    // Inspect target on Device B — confirms Device A's 2 cumulative snapshots are visible
    const inspection = await inspectSharedProgramTarget('os', {interactive: false});
    assert.ok(inspection);
    assert.equal(inspection.accessible, true);
    assert.equal(inspection.totalSnapshots, 2);
    assert.equal(inspection.latestSnapshot?.id, snap2.id);

    // Load & apply Archive-only snapshot on Device B
    const loadResult = await loadOsSharedArchiveFromDrive({interactive: false});
    assert.equal(loadResult.applied, true);
    assert.equal(loadResult.snapshot?.id, snap2.id);

    const restoredArchive = await collectSharedArchive(true);
    assert.equal(JSON.parse(restoredArchive.records.omnis_lore_items_STORY).length, 2);
    assert.equal(JSON.parse(restoredArchive.records.omnis_characters_list_v2)[0].name, 'Aries');

    // Verify non-archive data (diary, non-archive scraps, Program Link V2) were NEVER overwritten
    assert.equal(
      JSON.parse(env.localStorage.getItem('omnis_diary_entries_v1')!)[0].id,
      'android-diary'
    );
    assert.equal(
      JSON.parse(env.localStorage.getItem('cyberrabbit_program_link_v2')!).code,
      '042819'
    );
    const mergedScraps = JSON.parse(env.localStorage.getItem('omnis_unclassified_scraps')!);
    assert.equal(mergedScraps.some((s: any) => s.id === 'arc_1'), true);
    assert.equal(mergedScraps.some((s: any) => s.id === 'local_non_archive'), true);

    // Clear designation cleanly (does NOT delete Drive files)
    const cleared = await changeSharedFolder('syncuser@example.com', 'os', null, null);
    assert.equal(cleared.os, undefined);
    assert.equal(driveFiles.size, 2);
  } finally {
    env.restore();
  }
});

test('retries once when cached Drive token expires (401) and protects unpushed local edits on load', async t => {
  const env = installBrowserEnv('RetryUser@Example.com');
  let issuedToken = 'stale-token-1';
  activeDesktopStatusProvider = async () => ({
    platform: 'windows-electron',
    clientConfigured: true,
    status: 'connected',
    account: {email: 'RetryUser@Example.com', displayName: 'Retry Tester'},
    driveAccess: {verified: true, scopeSummary: 'drive.file'},
    needsReauth: false,
    lastError: null,
    vaultToken: {
      accessToken: issuedToken,
      expiresAt: Date.now() + 3600_000,
    },
  });

  const driveFiles = new Map<
    string,
    {id: string; name: string; parents: string[]; properties?: Record<string, string>; content: string}
  >();
  let authAttempts = 0;

  t.mock.method(globalThis, 'fetch', async (input: string | URL, init?: RequestInit) => {
    const authHeader = new Headers(init?.headers || {}).get('Authorization');
    if (authHeader === 'Bearer stale-token-1') {
      authAttempts++;
      issuedToken = 'fresh-token-2';
      return Response.json({error: {message: 'Invalid Credentials'}}, {status: 401});
    }
    const url = new URL(String(input));
    const method = (init?.method || 'GET').toUpperCase();

    if (url.pathname.endsWith('/drive/v3/files/generateIds')) {
      return Response.json({ids: ['reserved-retry-1']});
    }
    if (url.pathname.endsWith('/upload/drive/v3/files') && method === 'POST') {
      const bodyText = await new Response(init?.body as BodyInit).text();
      const parts = bodyText.split(/--cyberdiary_multipart_[^\r\n]+/);
      const meta = JSON.parse(parts[1]!.split('\r\n\r\n').slice(1).join('\r\n\r\n').trim());
      const jsonRaw = parts[2]!.split('\r\n\r\n').slice(1).join('\r\n\r\n').trim();
      driveFiles.set(meta.id, {
        id: meta.id,
        name: meta.name,
        parents: meta.parents,
        properties: meta.properties,
        content: jsonRaw,
      });
      return Response.json({id: meta.id, name: meta.name, size: jsonRaw.length, createdTime: new Date().toISOString()});
    }
    if (url.pathname.endsWith('/drive/v3/files') && method === 'GET') {
      return Response.json({
        files: Array.from(driveFiles.values()).map(f => ({id: f.id, name: f.name, properties: f.properties})),
      });
    }
    const match = url.pathname.match(/\/drive\/v3\/files\/([^/]+)$/);
    if (match) {
      const id = decodeURIComponent(match[1]);
      if (url.searchParams.get('alt') === 'media') {
        const file = driveFiles.get(id);
        return file ? new Response(file.content) : new Response('Not found', {status: 404});
      }
      if (id === 'retry-folder') {
        return Response.json({
          id: 'retry-folder',
          name: 'Retry Folder',
          mimeType: 'application/vnd.google-apps.folder',
          capabilities: {canListChildren: true, canAddChildren: true},
        });
      }
      const file = driveFiles.get(id);
      return file
        ? Response.json({id: file.id, name: file.name, size: file.content.length, createdTime: new Date().toISOString()})
        : new Response('Not found', {status: 404});
    }
    return new Response('Unhandled', {status: 500});
  });

  try {
    await invalidateCachedAccessTokenAsync();
    await getGoogleAuthManager().refreshStatus({verifyDrive: false});
    saveStoredCharacters([
      {id: 'c1', name: 'Origin', category: 'MAIN', isPrivate: false, role: '', image: '', tags: []},
    ]);

    const assigned = await changeSharedFolder('retryuser@example.com', 'os', 'fresh-token-2', 'retry-folder');
    assert.equal(assigned.os?.id, 'retry-folder');
    // Save reads cached stale-token-1, hits 401, refreshes via getStatus -> fresh-token-2, and retries cleanly
    const saved = await saveOsSharedArchiveNow();
    assert.ok(saved);
    assert.equal(authAttempts, 1);

    // Make unpushed local edit, verify loadOsSharedArchiveFromDrive warns without overwrite
    saveStoredCharacters([
      {id: 'c1', name: 'Local Unpushed', category: 'MAIN', isPrivate: false, role: '', image: '', tags: []},
    ]);
    const blocked = await loadOsSharedArchiveFromDrive({interactive: false});
    assert.equal(blocked.applied, false);
    assert.equal(blocked.reason, 'local-changes');
    assert.equal(JSON.parse(env.localStorage.getItem('omnis_characters_list_v2')!)[0].name, 'Local Unpushed');

    // With explicit confirmation flag, remote snapshot applies cleanly
    const forced = await loadOsSharedArchiveFromDrive({interactive: false, forceOverwriteLocal: true});
    assert.equal(forced.applied, true);
    assert.equal(JSON.parse(env.localStorage.getItem('omnis_characters_list_v2')!)[0].name, 'Origin');
  } finally {
    env.restore();
  }
});

test('separates recovery and Ravi work Drive paths without creating duplicate folders', async t => {
  const createdFolders: Array<{id: string; name: string; parent: string}> = [];

  t.mock.method(globalThis, 'fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method || 'GET').toUpperCase();

    if (url.pathname.endsWith('/drive/v3/files') && method === 'GET') {
      const q = url.searchParams.get('q') || '';
      const nameMatch = q.match(/name='([^']+)'/);
      const parentMatch = q.match(/'([^']+)' in parents/);
      const matches = createdFolders.filter(
        f =>
          (!nameMatch || f.name === nameMatch[1]) &&
          (!parentMatch || f.parent === parentMatch[1])
      );
      return Response.json({
        files: matches.map(f => ({
          id: f.id,
          name: f.name,
          mimeType: 'application/vnd.google-apps.folder',
          parents: [f.parent],
        })),
      });
    }

    if (url.pathname.endsWith('/drive/v3/files') && method === 'POST') {
      const body = JSON.parse(String(init?.body || '{}'));
      const entry = {
        id: `folder-${createdFolders.length + 1}`,
        name: body.name,
        parent: body.parents?.[0] || 'root',
      };
      createdFolders.push(entry);
      return Response.json({
        id: entry.id,
        name: entry.name,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [entry.parent],
      });
    }

    return new Response('Unhandled', {status: 500});
  });

  // Path 1: Recovery backup
  assert.equal(RECOVERY_BACKUP_FOLDER_PATH, '사이버 토끼 OS백업 > 사이버 토끼 OS 백업');
  const recoveryId1 = await ensureCyberDiaryBackupFolder('tok-1');
  const recoveryId2 = await ensureCyberDiaryBackupFolder('tok-1');
  assert.equal(recoveryId1, recoveryId2);

  // Path 2: Shared / Ravi work backup
  assert.equal(SHARED_WORK_OS_FOLDER_PATH, '매직토끼의 두근두근 데이터 > 사이버 토끼 OS');
  const work1 = await ensureDriveFolderPath('tok-1', SHARED_WORK_OS_FOLDER_PATH);
  const work2 = await ensureDriveFolderPath('tok-1', SHARED_WORK_OS_FOLDER_PATH);
  assert.equal(work1.id, work2.id);
  assert.equal(work1.path, '매직토끼의 두근두근 데이터 > 사이버 토끼 OS');

  // Verify completely independent folder IDs and zero duplicate creations (exactly 4 folders total: 2 + 2)
  assert.notEqual(recoveryId1, work1.id);
  assert.equal(createdFolders.length, 4);
  assert.deepEqual(
    createdFolders.map(f => f.name),
    ['사이버 토끼 OS백업', '사이버 토끼 OS 백업', '매직토끼의 두근두근 데이터', '사이버 토끼 OS']
  );
});

test('shared folder persists ID + path across restart, excludes OS diary, backs up once on startup, and protects backups on failure', async t => {
  const env = installBrowserEnv('ravi-user@example.com');
  resetSharedStartupStateForTest();

  const driveFolders = new Map<string, {id: string; name: string; parents: string[]}>();
  const driveFiles = new Map<string, {id: string; folderId: string; name: string; content: string; properties?: Record<string, string>}>();
  let seq = 0;
  let failNextUpload = false;

  t.mock.method(globalThis, 'fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method || 'GET').toUpperCase();

    if (url.pathname.endsWith('/files/generateIds')) {
      seq += 1;
      return Response.json({ids: [`ravi-file-${seq}`]});
    }

    if (url.pathname.includes('/upload/drive/v3/files') && method === 'POST') {
      if (failNextUpload) {
        failNextUpload = false;
        return new Response(JSON.stringify({error: {message: 'Simulated network failure'}}), {status: 503});
      }
      const rawBody = init?.body instanceof Blob ? await init.body.text() : String(init?.body ?? '');
      const parts = rawBody.split(/\r?\n\r?\n/);
      const meta = JSON.parse(parts[1].split(/\r?\n--/)[0]);
      const jsonRaw = parts[2].split(/\r?\n--/)[0];
      driveFiles.set(meta.id, {
        id: meta.id,
        folderId: meta.parents[0],
        name: meta.name,
        content: jsonRaw,
        properties: meta.properties,
      });
      return Response.json({
        id: meta.id,
        name: meta.name,
        size: jsonRaw.length,
        createdTime: new Date().toISOString(),
      });
    }

    if (url.pathname.endsWith('/drive/v3/files') && method === 'POST') {
      const body = JSON.parse(String(init?.body || '{}'));
      const id = `ravi-folder-${driveFolders.size + 1}`;
      const folder = {id, name: body.name, parents: body.parents || ['root']};
      driveFolders.set(id, folder);
      return Response.json({
        id: folder.id,
        name: folder.name,
        mimeType: 'application/vnd.google-apps.folder',
        parents: folder.parents,
      });
    }

    if (url.pathname.endsWith('/drive/v3/files') && method === 'GET') {
      const q = url.searchParams.get('q') || '';
      if (q.includes('application/vnd.google-apps.folder')) {
        const nameMatch = q.match(/name='([^']+)'/);
        const parentMatch = q.match(/'([^']+)' in parents/);
        const matched = Array.from(driveFolders.values()).filter(
          f =>
            (!nameMatch || f.name === nameMatch[1]) &&
            (!parentMatch || f.parents.includes(parentMatch[1]))
        );
        return Response.json({
          files: matched.map(f => ({
            id: f.id,
            name: f.name,
            mimeType: 'application/vnd.google-apps.folder',
            parents: f.parents,
          })),
        });
      }
      const parentMatch = q.match(/'([^']+)' in parents/);
      const targetFolderId = parentMatch?.[1];
      const matchedFiles = Array.from(driveFiles.values()).filter(
        f => !targetFolderId || f.folderId === targetFolderId
      );
      return Response.json({
        files: matchedFiles.map(f => ({id: f.id, name: f.name, properties: f.properties})),
      });
    }

    const match = url.pathname.match(/\/drive\/v3\/files\/([^/]+)$/);
    if (match) {
      const id = decodeURIComponent(match[1]);
      if (url.searchParams.get('alt') === 'media') {
        const file = driveFiles.get(id);
        return file ? new Response(file.content) : new Response('Not found', {status: 404});
      }
      const folder = driveFolders.get(id);
      if (folder) {
        // Deliberately omit `capabilities` to verify folders without explicit capabilities still succeed
        return Response.json({
          id: folder.id,
          name: folder.name,
          mimeType: 'application/vnd.google-apps.folder',
          parents: folder.parents,
        });
      }
      const file = driveFiles.get(id);
      return file
        ? Response.json({id: file.id, name: file.name, size: file.content.length, createdTime: new Date().toISOString()})
        : new Response('Not found', {status: 404});
    }

    return new Response('Unhandled', {status: 500});
  });

  try {
    await invalidateCachedAccessTokenAsync();
    await getGoogleAuthManager().refreshStatus({verifyDrive: false});

    // Seed both archive work data AND forbidden OS diary data
    saveStoredCharacters([
      {id: 'char-ravi', name: 'Ravi Target', category: 'MAIN', isPrivate: false, role: 'Hero', image: '', tags: []},
    ]);
    env.localStorage.setItem('omnis_diary_entries_v1', JSON.stringify([{id: 'secret-diary', title: 'Private Diary'}]));
    env.localStorage.setItem('omnis_diary_selected_date_v1', '2026-11-26');
    env.localStorage.setItem('omnis_lore_categories', JSON.stringify([{id: 'cat-1', name: 'World'}]));

    assert.equal(isExcludedOsDiaryKey('omnis_diary_entries_v1'), true);
    assert.equal(isExcludedOsDiaryKey('CyberRabbitOsDiary'), true);
    assert.equal(isExcludedOsDiaryKey('diary_canvas_pages'), true);

    const collected = await collectSharedArchive(true);
    assert.equal('omnis_diary_entries_v1' in collected.records, false);
    assert.equal('omnis_diary_selected_date_v1' in collected.records, false);
    assert.ok('omnis_lore_categories' in collected.records);

    // Startup triggers one-time backup to default Path 2 (`매직토끼의 두근두근 데이터 > 사이버 토끼 OS`)
    const stop = startSharedData();
    const waitStart = Date.now();
    while (driveFiles.size === 0 && Date.now() - waitStart < 3000) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    stop();

    const configuredAfterStartup = await readSharedFolders('ravi-user@example.com');
    assert.ok(configuredAfterStartup.os?.id);
    assert.equal(configuredAfterStartup.os?.path, '매직토끼의 두근두근 데이터 > 사이버 토끼 OS');
    assert.equal(driveFiles.size, 1);

    const [startupFile] = Array.from(driveFiles.values());
    assert.equal(startupFile.folderId, configuredAfterStartup.os!.id);
    assert.equal(startupFile.content.includes('Private Diary'), false);
    assert.equal(startupFile.content.includes('Ravi Target'), true);

    // Simulate app restart with cleared IndexedDB: localStorage mirror restores designated folder ID & path
    env.fakeIdb.databases.delete('CyberRabbitSharedStorage');
    const restoredAfterRestart = await readSharedFolders('ravi-user@example.com');
    assert.equal(restoredAfterRestart.os?.id, configuredAfterStartup.os?.id);
    assert.equal(restoredAfterRestart.os?.path, '매직토끼의 두근두근 데이터 > 사이버 토끼 OS');

    // Manual backup succeeds and keeps designated folder intact
    const manualSnapshot = await saveOsSharedArchiveNow();
    assert.ok(manualSnapshot);
    const afterManual = await readSharedFolders('ravi-user@example.com');
    assert.equal(afterManual.os?.id, configuredAfterStartup.os?.id);
    assert.equal(driveFiles.size, 2);

    // Failed manual backup must NOT corrupt previously uploaded valid backups
    failNextUpload = true;
    await assert.rejects(() => saveOsSharedArchiveNow(), /Simulated network failure|검증/);
    assert.equal(driveFiles.size, 2);
    assert.equal(driveFiles.get(startupFile.id)?.content, startupFile.content);

    // Calling ensureDefaultSharedOsFolder again reuses existing folder without duplicating
    const again = await ensureDefaultSharedOsFolder('ravi-user@example.com', 'test-token-win');
    assert.equal(again.os?.id, configuredAfterStartup.os?.id);
    assert.equal(driveFolders.size, 2);
  } finally {
    env.restore();
  }
});

test('SharedStoragePage replaces 지정 해제 button with 백업하기 and never triggers full page reload', () => {
  const source = readFileSync(
    new URL('../src/components/SharedStoragePage.tsx', import.meta.url),
    'utf8'
  );
  assert.equal(source.includes('지정 해제'), false);
  assert.equal(source.includes('지정해제'), false);
  assert.equal(source.includes('백업하기'), true);
  assert.equal(source.includes('location.reload'), false);
});
