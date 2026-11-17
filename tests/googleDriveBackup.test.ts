import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DRIVE_BACKUP_FOLDER_NAME,
  DRIVE_BACKUP_FILE_NAME,
  buildDriveDatedBackupName,
  formatDriveFileSize,
} from '../src/utils/googleDriveBackup';

test('googleDriveBackup constants and helpers format backup names and file sizes cleanly', () => {
  assert.equal(DRIVE_BACKUP_FOLDER_NAME, 'CyberRabbitOS_Backups');
  assert.equal(DRIVE_BACKUP_FILE_NAME, 'cyber_rabbit_os_backup.json');
  const sampleDate = new Date(2026, 10, 16, 15, 30);
  assert.equal(buildDriveDatedBackupName(sampleDate), 'cyber_rabbit_os_backup_20261116_1530.json');
  assert.equal(formatDriveFileSize('512'), '512 B');
  assert.equal(formatDriveFileSize('2048'), '2.0 KB');
});
