import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  executeAiderConnector,
  probeAiderConnector,
} from '../server/controlCenter/adapters/aiderAdapter.ts';
import {
  executeGeminiWorkTool,
} from '../server/controlCenter/adapters/geminiWorkTools.ts';
import {
  listDriveFiles,
  listGmailMessages,
  listGoogleCalendarEvents,
} from '../server/controlCenter/adapters/googleWorkspaceTools.ts';
import {
  performWebSearch,
  shouldRunWebSearchForGpt,
} from '../server/controlCenter/adapters/gptTools.ts';
import {
  collectDeliverableWithDot,
  deliverPendingWithDot,
  getDotProgressSummary,
  listDotDeliverables,
  notifyUserViaDot,
  resetMailboxStore,
  sendMailboxMessage,
  setMailboxTestMode,
} from '../server/controlCenter/mailboxService.ts';
import { resetConnectorRuntimeStates } from '../server/controlCenter/adapters/connectorState.ts';

test('Aider preserves probe connection while blocking all coding/execution and Dot assignments (standby hold)', async () => {
  resetMailboxStore();
  resetConnectorRuntimeStates();
  setMailboxTestMode(false);

  const probe = await probeAiderConnector();
  assert.equal(probe.serviceId, 'aider');

  const execRes = await executeAiderConnector({
    serviceId: 'aider',
    prompt: 'math.mjs 버그 수정해줘',
    userApprovedExecution: true,
  });
  assert.equal(execRes.ok, false);
  assert.equal(execRes.errorCode, 'PERMISSION_DENIED');

  const dotAssign = sendMailboxMessage({
    from: 'admin',
    to: 'aider',
    kind: 'task_assign',
    subject: '코드 수정',
    body: '운영 프로젝트 파일 수정',
  });
  assert.equal(dotAssign.blockedByPermission, true);
  assert.equal(dotAssign.message.status, 'rejected');
});

test('GPT live web search fetches real results and Google Drive requires OAuth token cleanly', async () => {
  assert.equal(shouldRunWebSearchForGpt('TypeScript 자료 조사해줘'), true);
  const searchRes = await performWebSearch('TypeScript');
  assert.equal(searchRes.ok, true);
  assert.ok(searchRes.results.length > 0);
  assert.ok(searchRes.results[0].url.startsWith('http'));

  const driveRes = await listDriveFiles(null);
  assert.equal(driveRes.ok, false);
  assert.equal(driveRes.errorCode, 'GOOGLE_AUTH_REQUIRED');
});

test('Gemini Task real local file, auxiliary edit, and computer command tools work while blocking GitHub', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gemini-task-verify-'));
  try {
    const subDir = path.join(tmpDir, 'docs');
    const createdDir = await executeGeminiWorkTool('create_local_directory', { path: subDir });
    assert.equal(createdDir.ok, true);

    const filePath = path.join(subDir, 'sample.txt');
    const written = await executeGeminiWorkTool('write_local_file', {
      path: filePath,
      content: 'hello world from AI',
    });
    assert.equal(written.ok, true);

    const listed = await executeGeminiWorkTool('list_local_directory', { path: subDir });
    assert.equal(listed.ok, true);

    const edited = await executeGeminiWorkTool('auxiliary_edit_local_file', {
      path: filePath,
      target: 'world',
      replacement: 'CyberRabbit',
    });
    assert.equal(edited.ok, true);

    const read = await executeGeminiWorkTool('read_local_file', { path: filePath });
    assert.equal(read.ok, true);
    assert.match(String((read.output as { content: string }).content), /CyberRabbit/);

    const cmdOk = await executeGeminiWorkTool('run_local_command', {
      command: 'Write-Output "GEMINI_TASK_OK"',
      cwd: tmpDir,
    });
    assert.equal(cmdOk.ok, true);
    assert.match(String((cmdOk.output as { stdout: string }).stdout), /GEMINI_TASK_OK/);

    // GitHub direct development must be blocked
    const cmdBlocked = await executeGeminiWorkTool('run_local_command', {
      command: 'git push origin main',
      cwd: tmpDir,
    });
    assert.equal(cmdBlocked.ok, false);
    assert.equal(cmdBlocked.errorCode, 'PERMISSION_DENIED');

    // Google Calendar & Gmail require OAuth token cleanly
    const calRes = await listGoogleCalendarEvents(null);
    assert.equal(calRes.ok, false);
    assert.equal(calRes.errorCode, 'GOOGLE_AUTH_REQUIRED');

    const gmailRes = await listGmailMessages(null);
    assert.equal(gmailRes.ok, false);
    assert.equal(gmailRes.errorCode, 'GOOGLE_AUTH_REQUIRED');

    const deleted = await executeGeminiWorkTool('delete_local_path', { path: filePath });
    assert.equal(deleted.ok, true);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Dot full workflow: intake, verbatim delivery, progress tracking, report receipt, deliverable collection, and notification', async () => {
  resetMailboxStore();
  resetConnectorRuntimeStates();
  setMailboxTestMode(false);

  // 1. User command intake & dispatch to authorized AI (GPT for research)
  const cmd = sendMailboxMessage({
    from: 'admin',
    to: 'gpt',
    kind: 'task_assign',
    subject: '자료 조사 요청',
    body: '최신 AI 동향 자료 조사',
  });
  assert.equal(cmd.blockedByPermission, undefined);
  assert.equal(cmd.message.body, '최신 AI 동향 자료 조사'); // Verbatim, never mutated

  // 2. Deliver with Dot
  const delivery = deliverPendingWithDot();
  assert.equal(delivery.deliveredCount, 1);

  // 3. Receive AI report
  const report = sendMailboxMessage({
    from: 'gpt',
    to: 'admin',
    kind: 'result',
    subject: '자료 조사 완료 보고',
    body: '조사 결과 요약 완료',
  });
  assert.equal(report.message.status, 'delivered');

  // 4. Collect deliverable
  const deliv = collectDeliverableWithDot({
    sourceAi: 'gpt',
    title: 'AI 동향 리포트',
    filePath: 'reports/ai-trends.md',
    summary: '최신 AI 동향 정리본',
  });
  assert.equal(listDotDeliverables().length, 1);
  assert.equal(listDotDeliverables()[0].id, deliv.id);

  // 5. Progress summary
  const progress = getDotProgressSummary();
  assert.equal(progress.completedReportsCount, 1);
  assert.equal(progress.collectedDeliverablesCount, 1);

  // 6. User notification dispatch
  const notif = await notifyUserViaDot({
    eventType: 'TASK_ALL_COMPLETED',
    title: '자료 조사 완료',
    body: 'GPT의 자료 조사가 완료되었습니다.',
    dedupeKey: `dot_test_${Date.now()}`,
  });
  assert.ok(notif);
});
