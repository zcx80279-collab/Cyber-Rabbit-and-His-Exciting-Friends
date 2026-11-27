import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  inspectImageStorageStats,
  pruneMediaCacheAndDuplicates,
  saveImage,
  getImage,
} from '../src/utils/imageStorage';
import { saveAppState } from '../src/utils/idbStorage';
import {
  consumePendingMemoryCleanupResult,
  runAutoMemoryOptimization,
} from '../src/utils/storageCleaner';
import { collectStorageSummarySnapshot } from '../src/utils/storageSummary';

class MockLocalStorage implements Storage {
  private store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(String(key), String(value));
  }
}

const openFakeDbs: Array<{ onclose?: (() => void) | null }> = [];

function createFakeIndexedDb() {
  for (const prev of openFakeDbs.splice(0, openFakeDbs.length)) {
    prev.onclose?.();
  }
  const databases = new Map<string, Map<string, Map<IDBValidKey, unknown>>>();
  const ensureStore = (dbName: string, storeName: string) => {
    let stores = databases.get(dbName);
    if (!stores) {
      stores = new Map();
      databases.set(dbName, stores);
    }
    let map = stores.get(storeName);
    if (!map) {
      map = new Map();
      stores.set(storeName, map);
    }
    return map;
  };

  return {
    open(name: string) {
      let stores = databases.get(name);
      const isNew = !stores;
      if (!stores) {
        stores = new Map();
        databases.set(name, stores);
      }

      const db: any = {
        onclose: null,
        onversionchange: null,
        objectStoreNames: {
          contains(storeName: string) {
            return stores!.has(storeName);
          },
        },
        createObjectStore(storeName: string) {
          ensureStore(name, storeName);
        },
        close() {
          this.onclose?.();
        },
        transaction(storeName: string) {
          const map = ensureStore(name, storeName);
          const tx: any = {
            oncomplete: null,
            onerror: null,
            onabort: null,
            error: null,
            abort() {
              tx.onabort?.();
            },
            objectStore() {
              return {
                get(key: IDBValidKey) {
                  const req: any = { result: map.get(key), onsuccess: null, error: null };
                  queueMicrotask(() => {
                    req.onsuccess?.();
                    tx.oncomplete?.();
                  });
                  return req;
                },
                put(value: unknown, key: IDBValidKey) {
                  map.set(key, value);
                  const req: any = { result: key, onsuccess: null, error: null };
                  queueMicrotask(() => {
                    req.onsuccess?.();
                    tx.oncomplete?.();
                  });
                  return req;
                },
                delete(key: IDBValidKey) {
                  map.delete(key);
                  const req: any = { result: undefined, onsuccess: null, error: null };
                  queueMicrotask(() => {
                    req.onsuccess?.();
                    tx.oncomplete?.();
                  });
                  return req;
                },
                openCursor() {
                  const entries = Array.from(map.entries());
                  let idx = 0;
                  const req: any = { result: null, onsuccess: null, error: null };
                  const advance = () => {
                    if (idx < entries.length) {
                      const [k, v] = entries[idx++];
                      req.result = {
                        key: k,
                        value: v,
                        continue() {
                          queueMicrotask(advance);
                        },
                      };
                      req.onsuccess?.();
                    } else {
                      req.result = null;
                      req.onsuccess?.();
                      tx.oncomplete?.();
                    }
                  };
                  queueMicrotask(advance);
                  return req;
                },
              };
            },
          };
          return tx;
        },
      };
      openFakeDbs.push(db);

      const request: any = {
        result: db,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };
      queueMicrotask(() => {
        if (isNew) {
          request.onupgradeneeded?.();
        }
        request.onsuccess?.();
      });
      return request;
    },
  };
}

function setupEnvironment() {
  const storage = new MockLocalStorage();
  const dispatched: Array<{ type: string; detail?: any }> = [];
  (globalThis as any).localStorage = storage;
  (globalThis as any).indexedDB = createFakeIndexedDb();
  (globalThis as any).window = {
    localStorage: storage,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: (event: { type: string; detail?: any }) => {
      dispatched.push({ type: event.type, detail: event.detail });
      return true;
    },
  };
  if (typeof (globalThis as any).CustomEvent === 'undefined') {
    (globalThis as any).CustomEvent = class CustomEvent {
      type: string;
      detail: any;
      constructor(type: string, init?: { detail?: any }) {
        this.type = type;
        this.detail = init?.detail;
      }
    };
  }
  if (typeof (globalThis as any).Event === 'undefined') {
    (globalThis as any).Event = class Event {
      type: string;
      constructor(type: string) {
        this.type = type;
      }
    };
  }
  return { storage, dispatched };
}

test('pruneMediaCacheAndDuplicates deletes old temp files and duplicate blobs while keeping referenced media intact', async () => {
  setupEnvironment();

  const sharedBytes = new Uint8Array(64 * 1024).fill(7);
  const sharedBlobA = new Blob([sharedBytes], { type: 'image/png' });
  const sharedBlobB = new Blob([sharedBytes], { type: 'image/png' });
  const tempOldBytes = new Uint8Array(48 * 1024).fill(3);
  const tempOldBlob = new Blob([tempOldBytes], { type: 'image/webp' });
  const uniqueBytes = new Uint8Array(16 * 1024).fill(9);
  const uniqueBlob = new Blob([uniqueBytes], { type: 'image/jpeg' });

  // Active referenced key + unreferenced byte-identical duplicate + old temp key + protected singleton
  await saveImage('zone_main_active', sharedBlobA);
  await saveImage('dup_unreferenced_copy', sharedBlobB);
  await saveImage(`temp_preview_${Date.now() - 4 * 60 * 60 * 1000}`, tempOldBlob);
  await saveImage('world_main_image', uniqueBlob);

  const statsBefore = await inspectImageStorageStats(['idb://zone_main_active']);
  assert.equal(statsBefore.totalCount, 4);
  assert.equal(statsBefore.tempCacheCount, 1);
  assert.equal(statsBefore.duplicateCount, 1);
  assert.ok(statsBefore.reclaimableBytes >= 112 * 1024);

  const result = await pruneMediaCacheAndDuplicates(['idb://zone_main_active']);
  assert.equal(result.removedTempCount, 1);
  assert.equal(result.removedDuplicateCount, 1);
  assert.equal(result.removedCount, 2);
  assert.ok(result.freedBytes >= 112 * 1024);

  // Active reference and protected singleton must remain intact
  assert.notEqual(await getImage('zone_main_active'), null);
  assert.notEqual(await getImage('world_main_image'), null);
  assert.equal(await getImage('dup_unreferenced_copy'), null);
});

test('runAutoMemoryOptimization emits MB toast event and collectStorageSummarySnapshot aggregates IndexedDB + Drive status', async () => {
  const { dispatched } = setupEnvironment();

  const payload = new Uint8Array(128 * 1024).fill(42);
  await saveImage('custom_active_cover', new Blob([payload], { type: 'image/png' }));
  await saveImage('custom_dup_cover', new Blob([payload], { type: 'image/png' }));
  await saveAppState({
    loreEntries: [],
    loreImage: 'idb://custom_active_cover',
    zoneImages: { main: 'idb://custom_active_cover', bgSlot: null, cardMain: null, cardLeft: null, cardRight: null },
  });

  const summaryBefore = await collectStorageSummarySnapshot();
  assert.equal(summaryBefore.indexedDbStores.length, 3);
  const imageStoreBefore = summaryBefore.indexedDbStores.find((s) => s.id === 'omnis_image_db');
  assert.ok(imageStoreBefore);
  assert.equal(imageStoreBefore.recordCount, 2);
  assert.ok(summaryBefore.reclaimableBytes >= 128 * 1024);
  assert.equal(summaryBefore.googleDrive.authStatus, 'disconnected');

  const optResult = await runAutoMemoryOptimization({ automatic: true });
  assert.equal(optResult.automatic, true);
  assert.ok(optResult.freedBytes >= 128 * 1024);
  assert.ok(optResult.freedMbFormatted.endsWith('MB'));
  assert.notEqual(optResult.freedMbFormatted, '0.00 MB');

  const event = dispatched.find((e) => e.type === 'omnis-memory-cleaned');
  assert.ok(event);
  assert.equal(event.detail.freedMbFormatted, optResult.freedMbFormatted);
  assert.ok(consumePendingMemoryCleanupResult());

  const summaryAfter = await collectStorageSummarySnapshot();
  assert.equal(summaryAfter.reclaimableBytes, 0);
});
