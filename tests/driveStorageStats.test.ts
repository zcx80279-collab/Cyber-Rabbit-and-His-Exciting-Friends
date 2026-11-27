import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  classifyDriveRecordFolder,
  computeFolderStatsForPeriod,
  formatStorageBytes,
  isFileWithinPeriod,
  sortDriveFolderStats,
} from '../src/utils/driveStorageStats';

test('formatStorageBytes formats bytes correctly', () => {
  assert.equal(formatStorageBytes(0), '0 B');
  assert.equal(formatStorageBytes(500), '500 B');
  assert.equal(formatStorageBytes(1024), '1.0 KB');
  assert.equal(formatStorageBytes(1024 * 1024), '1.0 MB');
  assert.equal(formatStorageBytes(1024 * 1024 * 1024), '1.00 GB');
});

test('isFileWithinPeriod filters files according to period', () => {
  const now = Date.now();
  const recentFile = {
    id: 'f1',
    name: 'recent.json',
    mimeType: 'application/json',
    size: 100,
    modifiedTime: new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString(),
  };
  const oldFile = {
    id: 'f2',
    name: 'old.json',
    mimeType: 'application/json',
    size: 200,
    modifiedTime: new Date(now - 45 * 24 * 60 * 60 * 1000).toISOString(),
  };

  assert.equal(isFileWithinPeriod(recentFile, 'all', now), true);
  assert.equal(isFileWithinPeriod(recentFile, '7d', now), true);
  assert.equal(isFileWithinPeriod(oldFile, '7d', now), false);
  assert.equal(isFileWithinPeriod(oldFile, '30d', now), false);
  assert.equal(isFileWithinPeriod(oldFile, '90d', now), true);
});

test('classifyDriveRecordFolder categorizes folders correctly', () => {
  const configured = {
    os: {id: 'folder-os', name: 'CyberOS Shared', kind: 'folder' as const},
    diary: {id: 'folder-diary', name: 'Diary Shared', kind: 'folder' as const},
  };

  const osResult = classifyDriveRecordFolder({id: 'folder-os', name: 'CyberOS Shared'}, configured);
  assert.equal(osResult.category, 'shared-os');
  assert.equal(osResult.programKey, 'os');

  const diaryResult = classifyDriveRecordFolder({id: 'folder-diary', name: 'Diary Shared'}, configured);
  assert.equal(diaryResult.category, 'shared-diary');
  assert.equal(diaryResult.programKey, 'diary');

  const backupResult = classifyDriveRecordFolder({id: 'folder-backup', name: 'CyberDiary Backup'}, configured);
  assert.equal(backupResult.category, 'backup');

  const otherResult = classifyDriveRecordFolder({id: 'folder-other', name: 'Random Folder'}, configured);
  assert.equal(otherResult.category, 'other');
});

test('computeFolderStatsForPeriod and sortDriveFolderStats compute and sort correctly', () => {
  const rawFolders = [
    {
      folderId: 'folder-1',
      folderName: 'Alpha Folder',
      files: [
        {id: '1', name: 'a.json', mimeType: 'application/json', size: 5000, modifiedTime: new Date().toISOString()},
      ],
      lastInspectedAt: new Date().toISOString(),
    },
    {
      folderId: 'folder-2',
      folderName: 'Beta Folder',
      files: [
        {id: '2', name: 'b.json', mimeType: 'application/json', size: 20000, modifiedTime: new Date().toISOString()},
        {id: '3', name: 'c.json', mimeType: 'application/json', size: 10000, modifiedTime: new Date().toISOString()},
      ],
      lastInspectedAt: new Date().toISOString(),
    },
  ];

  const {stats, summary} = computeFolderStatsForPeriod(rawFolders, {}, 'all');
  assert.equal(summary.folderCount, 2);
  assert.equal(summary.totalFileCount, 3);
  assert.equal(summary.totalBytes, 35000);

  const sortedBySizeDesc = sortDriveFolderStats(stats, 'size', 'desc');
  assert.equal(sortedBySizeDesc[0].folderId, 'folder-2');
  assert.equal(sortedBySizeDesc[0].totalBytes, 30000);

  const sortedByNameAsc = sortDriveFolderStats(stats, 'name', 'asc');
  assert.equal(sortedByNameAsc[0].folderName, 'Alpha Folder');
});
