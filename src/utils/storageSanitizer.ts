/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 로컬 스토리지에 남아있는 구 버전의 불필요한 설정 키를 정리하는 Storage Sanitizer 유틸리티.
 * 백업, 구글 드라이브 연동, 자동 저장, OAuth 인증 등 더 이상 사용되지 않는 레거시 localStorage 키를 정리합니다.
 */

export const LEGACY_STORAGE_PREFIXES = [
  'cyber_rabbit_backup',
  'magic_rabbit_google',
  'convenience_drive',
  'backup_directory',
  'omnis_backup',
  'omnis_google',
  'omnis_file_sync',
  'cyberrabbit_shared_folders_v1:',
  'cyberrabbit_shared_sync_v1:',
  'cyberrabbit_program_link_v2',
];

export const LEGACY_STORAGE_KEYS = new Set([
  'omnis_autosave',
  'omnis_auto_save',
  'omnis_google_token',
  'omnis_drive_sync_meta',
  'cyber_rabbit_backup_handle',
]);

/**
 * localStorage에서 구 버전 및 불필요한 레거시 키를 탐지하여 안전하게 삭제합니다.
 * 삭제된 키 목록을 배열로 반환합니다.
 */
export function sanitizeLegacyStorage(storage: Storage = window.localStorage): string[] {
  const removedKeys: string[] = [];
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key) continue;

      if (LEGACY_STORAGE_KEYS.has(key)) {
        keysToRemove.push(key);
        continue;
      }

      for (const prefix of LEGACY_STORAGE_PREFIXES) {
        if (key.startsWith(prefix)) {
          keysToRemove.push(key);
          break;
        }
      }
    }

    for (const key of keysToRemove) {
      storage.removeItem(key);
      removedKeys.push(key);
    }
  } catch (err) {
    console.warn('Failed to sanitize legacy local storage:', err);
  }
  return removedKeys;
}
