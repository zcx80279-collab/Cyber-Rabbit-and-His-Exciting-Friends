import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  consumePendingMemoryCleanupResult,
  formatMegabytes,
  getStorageUsageReport,
  initAutoMemoryManager,
  runAutoStorageCleanup,
  runDeepStorageCleanup,
} from '../src/utils/storageCleaner';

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

function installDomMocks() {
  const storage = new MockLocalStorage();
  const dispatched: Array<{ type: string; detail?: any }> = [];
  (globalThis as any).localStorage = storage;
  (globalThis as any).window = {
    localStorage: storage,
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

test('runAutoStorageCleanup and runDeepStorageCleanup work distinctly while protecting core user data', () => {
  const { storage } = installDomMocks();

  // Core protected user data (manuscripts, characters, diary, program link V2)
  storage.setItem('omnis_characters_list_v2', JSON.stringify([{ id: 'char-1', name: '루시엔' }]));
  storage.setItem('omnis_diary_entries_v1', JSON.stringify([{ id: 'd-1', title: '일기' }]));
  storage.setItem('cyberrabbit_program_link_v2_state', JSON.stringify({ version: 2 }));

  // Disposable / orphaned / log items
  storage.setItem('temp_media_valid', JSON.stringify({ preview: 'ok' }));
  storage.setItem('temp_preview_corrupted', '{bad_json');
  storage.setItem('icon_retired_old_position', JSON.stringify({ x: 10, y: 20 }));
  storage.setItem('icon_archive_position', JSON.stringify({ x: 100, y: 200 }));
  storage.setItem(
    'desktop_activity',
    JSON.stringify([
      { text: '최근 작업', time: Date.now() },
      { text: '오래된 작업', time: Date.now() - 30 * 86400000 },
    ])
  );

  const reportBefore = getStorageUsageReport();
  assert.ok(reportBefore.totalBytes > 0);

  // 1. Auto cleanup trims old logs, removes corrupted temp cache & orphaned icon positions, but keeps valid temp_media_valid
  const autoRes = runAutoStorageCleanup(false);
  assert.ok(autoRes.freedBytes > 0);
  assert.ok(autoRes.freedMbFormatted.endsWith('MB'));
  assert.equal(storage.getItem('temp_preview_corrupted'), null);
  assert.equal(storage.getItem('icon_retired_old_position'), null);
  assert.notEqual(storage.getItem('temp_media_valid'), null);
  assert.notEqual(storage.getItem('icon_archive_position'), null);

  // Core data must remain untouched
  assert.notEqual(storage.getItem('omnis_characters_list_v2'), null);
  assert.notEqual(storage.getItem('omnis_diary_entries_v1'), null);
  assert.notEqual(storage.getItem('cyberrabbit_program_link_v2_state'), null);

  // 2. Deep storage cleanup with cleanTempMediaCache=true and cleanLogs=true removes temp_media_valid and desktop_activity
  const deepRes = runDeepStorageCleanup({
    cleanLogs: true,
    cleanCorrupted: true,
    cleanOrphanedPositions: true,
    cleanTempMediaCache: true,
  });
  assert.ok(deepRes.freedBytes > 0);
  assert.equal(storage.getItem('temp_media_valid'), null);
  assert.equal(storage.getItem('desktop_activity'), null);

  // Core data and valid desktop icon position are still 100% preserved
  assert.notEqual(storage.getItem('icon_archive_position'), null);
  assert.notEqual(storage.getItem('omnis_characters_list_v2'), null);
  assert.notEqual(storage.getItem('omnis_diary_entries_v1'), null);
  assert.notEqual(storage.getItem('cyberrabbit_program_link_v2_state'), null);
});

test('formatMegabytes formats byte values strictly in MB units', () => {
  assert.equal(formatMegabytes(0), '0.00 MB');
  assert.equal(formatMegabytes(512), '0.001 MB');
  assert.equal(formatMegabytes(1024 * 1024 * 2.5), '2.50 MB');
});

test('initAutoMemoryManager removes expired/duplicate temp caches and buffers pending toast result', () => {
  const { storage, dispatched } = installDomMocks();

  // Expired temp cache (10 days old) + duplicate temp caches
  storage.setItem(
    'temp_preview_expired',
    JSON.stringify({ url: 'x', timestamp: Date.now() - 10 * 86400000 })
  );
  const dupPayload = JSON.stringify({ cached: 'same-blob', width: 640 });
  storage.setItem('cache_img_dup_a', dupPayload);
  storage.setItem('cache_img_dup_b', dupPayload);

  initAutoMemoryManager();

  assert.equal(storage.getItem('temp_preview_expired'), null);
  // First copy stays, duplicate copy is removed
  assert.notEqual(storage.getItem('cache_img_dup_a'), null);
  assert.equal(storage.getItem('cache_img_dup_b'), null);

  const cleanedEvent = dispatched.find((e) => e.type === 'omnis-memory-cleaned');
  assert.ok(cleanedEvent);
  assert.equal(cleanedEvent.detail.automatic, true);
  assert.ok(cleanedEvent.detail.freedMbFormatted.endsWith('MB'));

  const pending = consumePendingMemoryCleanupResult();
  assert.ok(pending);
  assert.equal(pending.automatic, true);
  assert.equal(consumePendingMemoryCleanupResult(), null);
});
