import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DRIVE_BACKUP_FOLDER_NAME,
  DRIVE_BACKUP_FILE_NAME,
  buildDriveDatedBackupName,
  formatDriveApiErrorPayload,
  formatDriveFileSize,
  isDrivePermissionDeniedError,
} from '../src/utils/googleDriveBackup';

test('googleDriveBackup constants and helpers format backup names and file sizes cleanly', () => {
  assert.equal(DRIVE_BACKUP_FOLDER_NAME, 'CyberRabbitOS_Backups');
  assert.equal(DRIVE_BACKUP_FILE_NAME, 'cyber_rabbit_os_backup.json');
  const sampleDate = new Date(2026, 10, 16, 15, 30);
  assert.equal(buildDriveDatedBackupName(sampleDate), 'cyber_rabbit_os_backup_20261116_1530.json');
  assert.equal(formatDriveFileSize('512'), '512 B');
  assert.equal(formatDriveFileSize('2048'), '2.0 KB');
});

test('formatDriveApiErrorPayload distinguishes insufficient Drive scopes from disabled Drive API', () => {
  const scopeMsg = formatDriveApiErrorPayload(
    403,
    {
      error: {
        status: 'PERMISSION_DENIED',
        message: 'Request had insufficient authentication scopes.',
        errors: [{ reason: 'insufficientPermissions' }],
      },
    },
    'fallback'
  );
  assert.match(scopeMsg, /Google Drive 항목을 모두 체크/);
  assert.match(scopeMsg, /ACCESS_TOKEN_SCOPE_INSUFFICIENT/);
  assert.equal(isDrivePermissionDeniedError(scopeMsg), true);

  const apiDisabledMsg = formatDriveApiErrorPayload(
    403,
    {
      error: {
        status: 'PERMISSION_DENIED',
        message: 'Google Drive API has not been used in project gen-lang-client-0476966009 before or it is disabled.',
        errors: [{ reason: 'accessNotConfigured' }],
      },
    },
    'fallback'
  );
  assert.match(apiDisabledMsg, /Google Drive API가 활성화되어 있지 않습니다/);
  assert.match(apiDisabledMsg, /DRIVE_API_DISABLED/);
  assert.equal(isDrivePermissionDeniedError(apiDisabledMsg), true);
});
