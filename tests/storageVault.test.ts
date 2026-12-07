import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildStorageGuide,
  canAccessVault,
} from '../src/modules/controlCenter/engine/storageLayout.ts';
import { createInitialStore } from '../src/modules/controlCenter/storage/sharedRepository.ts';
import {
  isInsideDir,
  mirrorStoreToVaults,
  resolveVaultDir,
} from '../server/controlCenter/vaultService.ts';
import { saveReportAndBackup, verifyBackupFile } from '../server/controlCenter/workBackupService.ts';

function useTempRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-'));
  process.env.CYBERRABBIT_CONTROL_DIR = root;
  return root;
}

function sampleStore() {
  const store = createInitialStore();
  const at = '2026-03-05T03:00:00.000Z';
  store.savedDeliverables = [
    { id: 'd1', taskId: 't1', title: '완료/보고', content: '본문', kind: 'final_report', agentIds: ['claude'], savedAt: at, signedBy: '관리자' },
  ];
  store.workLogs = [
    { id: 'log1', taskId: 't1', taskTitle: '일지', agentIds: ['claude'], workedAt: at, workSummary: 's', modifiedFiles: [], testVerificationResult: '', unresolvedErrors: '', handoffNoteForNextAgent: '', artifactPath: '' },
    { id: 'log2', taskId: 't1', taskTitle: '중간', agentIds: ['claude'], workedAt: at, workSummary: 's', modifiedFiles: [], testVerificationResult: '', unresolvedErrors: '', handoffNoteForNextAgent: '', artifactPath: '', isInterimReport: true },
  ];
  store.handoffRecords = [
    { id: 'h1', taskId: 't1', fromAgentId: 'claude', summary: 's', nextAction: 'n', createdAt: at },
  ];
  store.workPlans = [
    { id: 'p1', title: '계획', content: 'c', status: 'APPROVED', createdAt: at, updatedAt: at },
  ];
  return store;
}

test('records are written once into the matching vault folders', () => {
  const root = useTempRoot();
  const written = mirrorStoreToVaults(sampleStore()).map((file) => path.dirname(path.relative(root, file)));
  assert.deepEqual(written.sort(), [
    path.join('계획소'),
    path.join('보고서', '중간보고'),
    path.join('인수인계', '인수인계'),
    path.join('인수인계', '작업일지'),
    path.join('작업완료보고서', '코딩팀', '2026-03'),
  ].sort());
  assert.deepEqual(mirrorStoreToVaults(sampleStore()), []);
  assert.ok(fs.existsSync(path.join(root, '검수', '최종수정본')));
});

test('nothing is created when the shared root is missing', () => {
  const root = path.join(useTempRoot(), 'missing');
  process.env.CYBERRABBIT_CONTROL_DIR = root;
  assert.deepEqual(mirrorStoreToVaults(sampleStore()), []);
  assert.equal(fs.existsSync(root), false);
});

test('user-set vault path wins over the default', () => {
  const root = useTempRoot();
  const store = createInitialStore();
  store.storageVaults!.plan_room.driveD = path.join(root, '다른곳');
  assert.equal(resolveVaultDir('plan_room', store.storageVaults), path.join(root, '다른곳'));
});

test('team access rules', () => {
  assert.equal(canAccessVault('claude', 'handoff', 'write'), true);
  assert.equal(canAccessVault('claude', 'plan_room', 'write'), false);
  assert.equal(canAccessVault('tosuni', 'review', 'write'), true);
  assert.equal(canAccessVault('tosuni', 'handoff', 'read'), false);
  assert.equal(canAccessVault('gemini', 'backup', 'read'), false);
  const dirOf = (kind: string) => `X:/${kind}`;
  assert.match(buildStorageGuide('claude', dirOf), /X:\/handoff/);
  assert.doesNotMatch(buildStorageGuide('claude', dirOf), /X:\/review/);
  assert.doesNotMatch(buildStorageGuide('tosuni', dirOf), /X:\//);
});

test('paths outside a vault are rejected', () => {
  const root = useTempRoot();
  assert.equal(isInsideDir(root, path.join(root, 'a', 'b')), true);
  assert.equal(isInsideDir(root, path.join(root, '..', 'x')), false);
  assert.equal(isInsideDir(root, os.homedir()), false);
});

test('report backup goes to the shared vaults', async () => {
  const root = useTempRoot();
  const saved = await saveReportAndBackup({ taskId: 't9', reportMarkdown: '# r', taskSnapshot: {} });
  assert.equal(saved.ok, true);
  assert.ok(isInsideDir(path.join(root, '보고서'), saved.reportPath));
  assert.ok(isInsideDir(path.join(root, '백업'), saved.backupPath));
  assert.equal((await verifyBackupFile(saved.backupPath)).ok, true);
});
