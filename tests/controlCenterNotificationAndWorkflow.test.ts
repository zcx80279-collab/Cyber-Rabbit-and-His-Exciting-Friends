import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import express from 'express';
import {
  canMutateOrExecuteTask,
  completeTaskStep,
  createNumberedTaskSteps,
  pauseAndLockTask,
  prepareTaskHandoff,
  resumeTaskByAdmin,
  sanitizeSecretsForReport,
} from '../src/modules/controlCenter/engine/taskWorkflowEngine.ts';
import {
  buildPromptWithAttachments,
  isTextLikeFile,
} from '../src/modules/controlCenter/engine/attachmentHelper.ts';
import {
  saveReportAndBackup,
  verifyBackupFile,
} from '../server/controlCenter/workBackupService.ts';
import {
  clearNotificationDedupeCache,
  dispatchNotification,
  maskNotificationSettings,
  saveNotificationSettings,
} from '../server/controlCenter/notificationService.ts';
import { installControlCenterRoutes } from '../server/controlCenter/router.ts';
import type { TaskRecord } from '../src/modules/controlCenter/types/controlCenter.ts';

function makeSampleTask(): TaskRecord {
  return {
    id: 'task-qa-001',
    title: '중앙 통제실 개선',
    commandText: '1단계부터 3단계까지 진행',
    targetMode: 'individual',
    targetAiId: 'claude',
    assignedAgentIds: ['claude'],
    centralLeadAtCreation: 'gpt',
    status: 'IN_PROGRESS',
    finalSummary: '',
    totalAiCalls: 1,
    maxHops: 4,
    createdAt: '2026-11-29T00:00:00.000Z',
    updatedAt: '2026-11-29T00:00:00.000Z',
    steps: createNumberedTaskSteps([
      { title: '기존 검증', description: '기존 기능 점검', completionCriteria: '테스트 통과' },
      { title: '알림 구축', description: '알림 시스템 구현', completionCriteria: '알림 발송 확인' },
    ]),
  };
}

test('2단계: 번호별 작업 완료, 보고서 생성, 인증정보 마스킹 및 D드라이브 백업 검증', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyberrabbit-qa-'));
  const task = makeSampleTask();

  const stepRes = completeTaskStep(task, {
    stepNumber: 1,
    agentId: 'claude',
    workSummary: '검증 완료. token=sk-secret1234567890123456 노출 방지 확인',
    modifiedFiles: ['server/controlCenter/router.ts'],
    testVerificationResult: 'npm test 통과',
    backupPath: path.join(tmpDir, 'backup.json'),
  });

  assert.equal(stepRes.ok, true);
  if (!stepRes.ok) return;
  assert.equal(stepRes.allStepsCompleted, false);
  assert.equal(stepRes.task.steps?.[0].status, 'COMPLETED');
  assert.equal(stepRes.reportMarkdown.includes('sk-secret1234567890123456'), false);
  assert.equal(stepRes.reportMarkdown.includes('[REDACTED_CREDENTIAL]'), true);

  const saved = await saveReportAndBackup({
    taskId: task.id,
    stepNumber: 1,
    reportMarkdown: stepRes.reportMarkdown,
    taskSnapshot: stepRes.task,
    reportsDir: path.join(tmpDir, 'reports'),
    backupDir: path.join(tmpDir, 'backups'),
  });
  assert.equal(saved.ok, true);

  const verified = await verifyBackupFile(saved.backupPath);
  assert.equal(verified.ok, true);
  assert.ok((verified.sizeBytes ?? 0) > 10);
});

test('2단계: 업무 보류/잠금 6단계 절차, 자동 재개 차단, 관리자 재개 및 인계 검증', () => {
  const task = makeSampleTask();
  const paused = pauseAndLockTask(task, {
    reason: '관리자 외출 보류',
    backupPath: 'D:\\ai용 파일\\백업\\interim.json',
  });

  assert.equal(paused.task.status, 'PAUSED');
  assert.equal(paused.task.isPaused, true);
  assert.equal(paused.task.isLocked, true);
  assert.equal(paused.interimReport.isInterimReport, true);
  assert.equal(canMutateOrExecuteTask(paused.task), false);

  // 한도 초기화 등 자동 재개 시도 차단
  const autoResume = resumeTaskByAdmin(paused.task, {
    actor: 'AUTO_QUOTA_RESET',
    backupVerified: true,
  });
  assert.equal(autoResume.ok, false);

  // 관리자 직접 재개만 허용
  const adminResume = resumeTaskByAdmin(paused.task, {
    actor: '관리자',
    backupVerified: true,
  });
  assert.equal(adminResume.ok, true);
  if (!adminResume.ok) return;
  assert.equal(adminResume.task.status, 'IN_PROGRESS');
  assert.equal(adminResume.task.isLocked, false);
  assert.equal(adminResume.resumeFromStep?.stepNumber, 1);

  // 업무 인계 (백업 검증 필수)
  const handoffFail = prepareTaskHandoff(adminResume.task, {
    fromAgentId: 'claude',
    toAgentId: 'antigravity',
    reason: '한도 소진',
    backupVerified: false,
  });
  assert.equal(handoffFail.ok, false);

  const handoffOk = prepareTaskHandoff(adminResume.task, {
    fromAgentId: 'claude',
    toAgentId: 'antigravity',
    reason: '한도 소진',
    backupVerified: true,
  });
  assert.equal(handoffOk.ok, true);
  if (!handoffOk.ok) return;
  assert.equal(handoffOk.task.targetAiId, 'antigravity');
  assert.equal(handoffOk.handoff.toAgentId, 'antigravity');
});

test('3단계: 알림 설정 마스킹, 중복 알림 방지 및 발송 검증', async () => {
  clearNotificationDedupeCache();
  const saved = await saveNotificationSettings({
    telegram: {
      enabled: false,
      botToken: '123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ12345',
      chatId: '999999',
      connected: false,
    },
  });
  const masked = maskNotificationSettings(saved);
  assert.equal(masked.telegram.botToken, '***');

  const first = await dispatchNotification({
    eventType: 'PLAN_APPROVAL_REQUEST',
    title: '작업계획서 승인 요청',
    body: '테스트',
    dedupeKey: 'qa-dedupe-1',
    skipWindowsExec: true,
  });
  assert.equal(first.deduped, false);

  const second = await dispatchNotification({
    eventType: 'PLAN_APPROVAL_REQUEST',
    title: '작업계획서 승인 요청',
    body: '테스트',
    dedupeKey: 'qa-dedupe-1',
    skipWindowsExec: true,
  });
  assert.equal(second.deduped, true);
});

test('4단계: PC 원격 종료는 관리자 직접 승인 없이 차단되고 dryRun 승인 시 정상 응답', async () => {
  const app = express();
  app.use(express.json());
  installControlCenterRoutes(app);
  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  try {
    const denied = await fetch(`http://127.0.0.1:${port}/api/control-center/system/shutdown`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminConfirmed: false }),
    });
    assert.equal(denied.status, 403);

    const approved = await fetch(`http://127.0.0.1:${port}/api/control-center/system/shutdown`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminConfirmed: true, forceWithActiveTasks: true, dryRun: true }),
    });
    assert.equal(approved.status, 200);
    const json = (await approved.json()) as { ok: boolean; antigravityOffDuty: boolean };
    assert.equal(json.ok, true);
    assert.equal(json.antigravityOffDuty, true);
  } finally {
    server.close();
  }
});

test('5단계: 첨부 자료(텍스트/이미지)가 실제 AI 프롬프트에 포함되어 인식 가능', () => {
  assert.equal(isTextLikeFile('report.md', 'text/markdown'), true);
  assert.equal(isTextLikeFile('screen.png', 'image/png'), false);

  const enriched = buildPromptWithAttachments('이 파일 검토해줘', [
    {
      id: 'att-1',
      kind: 'file',
      name: 'notes.txt',
      mimeType: 'text/plain',
      sizeBytes: 24,
      textContent: '핵심 버그 원인: 포트 충돌',
      createdAt: '2026-11-29T00:00:00.000Z',
    },
    {
      id: 'att-2',
      kind: 'screenshot',
      name: 'capture.png',
      mimeType: 'image/png',
      sizeBytes: 1200,
      dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
      createdAt: '2026-11-29T00:00:00.000Z',
    },
  ]);

  assert.ok(enriched.includes('핵심 버그 원인: 포트 충돌'));
  assert.ok(enriched.includes('data:image/png;base64'));
  assert.equal(sanitizeSecretsForReport('Bearer abcdefghijklmnop12345'), '[REDACTED_CREDENTIAL]');
});
