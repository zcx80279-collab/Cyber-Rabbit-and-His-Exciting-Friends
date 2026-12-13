import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeLegacyStorage } from '../src/utils/storageSanitizer';

class MockStorage implements Storage {
  private store: Map<string, string> = new Map();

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
    const keys = Array.from(this.store.keys());
    return keys[index] || null;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

test('sanitizeLegacyStorage removes legacy backup and auth keys while preserving valid OS data', () => {
  const mockStorage = new MockStorage();
  mockStorage.setItem('omnis_lore_data', '{"loreEntries":[]}');
  mockStorage.setItem('omnis_zone_images', '{}');
  mockStorage.setItem('omnis_autosave', 'true');
  mockStorage.setItem('omnis_auto_save', 'false');
  mockStorage.setItem('cyber_rabbit_backup_dir', '/path');
  mockStorage.setItem('magic_rabbit_google_token', 'token');
  mockStorage.setItem('convenience_drive_link', '{}');
  mockStorage.setItem('cyberrabbit_program_link_v2_state', '{"accounts":{}}');
  mockStorage.setItem('cyberrabbit_program_link_v2_device', '{"deviceId":"dev-1"}');

  const removed = sanitizeLegacyStorage(mockStorage);

  assert.equal(mockStorage.getItem('omnis_lore_data'), '{"loreEntries":[]}');
  assert.equal(mockStorage.getItem('omnis_zone_images'), '{}');
  assert.equal(mockStorage.getItem('omnis_autosave'), null);
  assert.equal(mockStorage.getItem('omnis_auto_save'), null);
  assert.equal(mockStorage.getItem('cyber_rabbit_backup_dir'), null);
  assert.equal(mockStorage.getItem('magic_rabbit_google_token'), null);
  assert.equal(mockStorage.getItem('convenience_drive_link'), null);
  assert.equal(mockStorage.getItem('cyberrabbit_program_link_v2_state'), '{"accounts":{}}');
  assert.equal(mockStorage.getItem('cyberrabbit_program_link_v2_device'), '{"deviceId":"dev-1"}');
  assert.ok(removed.includes('omnis_autosave'));
  assert.ok(removed.includes('cyber_rabbit_backup_dir'));
});
