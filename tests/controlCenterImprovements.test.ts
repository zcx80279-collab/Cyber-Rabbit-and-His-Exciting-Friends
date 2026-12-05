import test from 'node:test';
import assert from 'node:assert/strict';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import { createInitialStore } from '../src/modules/controlCenter/storage/sharedRepository.ts';
import { getTaskStatusMeta } from '../src/modules/controlCenter/components/controlCenterAssets.ts';
import type {
  ChatAttachment,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
  SharedControlStore,
} from '../src/modules/controlCenter/types/controlCenter.ts';
import type { RuntimeBridge } from '../src/modules/controlCenter/runtime/runtimeBridge.ts';
import {
  dispatchWorkLetter,
  resetDotWorkflowStore,
} from '../server/controlCenter/dotWorkflowService.ts';
import {
  listMailboxMessages,
  notifyUserViaDot,
  resetMailboxStore,
} from '../server/controlCenter/mailboxService.ts';

function createMemoryStorage(initial: SharedControlStore) {
  let state = initial;
  return {
    async load() {
      return state;
    },
    async save(next: SharedControlStore) {
      state = next;
    },
  };
}

function createMockBridge(
  onExecute: (req: ExecuteConnectorRequest) => Promise<ExecuteConnectorResponse>
): RuntimeBridge {
  return {
    getRuntimeInfo() {
      return {
        runtimeKind: 'web-preview',
        platform: 'win32',
        desktopBridgeAvailable: false,
        serverApiAvailable: true,
        appVersion: '1.0.1',
      };
    },
    async probeConnectors() {
      return [];
    },
    async executeConnector(req) {
      return onExecute(req);
    },
    async getHealth() {
      return { ok: true };
    },
  };
}

test('Status classification labels match required Korean status table', () => {
  assert.equal(getTaskStatusMeta('WORK_CONFIRMATION_REQUESTED').label, '업무 확인 요청');
  assert.equal(getTaskStatusMeta('IN_PROGRESS').label, '진행 중');
  assert.equal(getTaskStatusMeta('ERROR').label, '오류 보고');
  assert.equal(getTaskStatusMeta('STOPPED').label, '업무 중단');
  assert.equal(getTaskStatusMeta('NEEDS_USER_CONFIRMATION').label, '완료 보고·승인 대기');
  assert.equal(getTaskStatusMeta('COMPLETED').label, '완료');
});

test('Attachment delivery validates real content, forwards to AI, and never auto-completes', async () => {
  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({
    ...a,
    connectionStatus: '연결됨',
    workStatus: '근무 중',
  }));
  const storage = createMemoryStorage(initial);
  const receivedRequests: ExecuteConnectorRequest[] = [];

  const engine = new CentralControlEngine({
    initialStore: initial,
    storage,
    bridge: createMockBridge(async (req) => {
      receivedRequests.push(req);
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: 'mock',
        text: '첨부된 spec.ts 내용을 확인하고 작업을 완료했습니다.',
        executedAt: new Date().toISOString(),
      };
    }),
    onStoreChange: () => {},
  });

  const task = await engine.createManualTask({
    title: '첨부파일 테스트 업무',
    workerItems: [{ agentId: 'claude', instruction: '첨부된 코드를 분석하세요.' }],
  });

  // 1. Reject filename-only attachment with no actual content
  const badRes = await engine.attachFilesToTask({
    taskId: task.id,
    attachments: [
      {
        id: 'att-empty',
        kind: 'file',
        name: 'empty.ts',
        mimeType: 'text/plain',
        sizeBytes: 10,
        createdAt: new Date().toISOString(),
      },
    ],
  });
  assert.equal(badRes.ok, false);
  assert.match(badRes.error ?? '', /실제 내용을 읽지 못했습니다/);

  // 2. Accept attachment with actual text content
  const validAttachment: ChatAttachment = {
    id: 'att-1',
    kind: 'file',
    name: 'spec.ts',
    mimeType: 'text/typescript',
    sizeBytes: 42,
    textContent: 'export const MAGIC_TOKEN = "CYBER_RABBIT";',
    createdAt: new Date().toISOString(),
  };
  const okRes = await engine.attachFilesToTask({
    taskId: task.id,
    attachments: [validAttachment],
    note: 'MAGIC_TOKEN 값을 확인해 주세요.',
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.task?.attachments?.length, 1);
  // Attaching files alone must NEVER mark task COMPLETED
  assert.notEqual(okRes.task?.status, 'COMPLETED');

  // 3. Execute task and confirm AI actually receives file content + attachments array
  await engine.enqueueAndExecuteTask(task.id, true);
  // Wait for async queue to finish
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(receivedRequests.length, 1);
  assert.match(receivedRequests[0].prompt, /CYBER_RABBIT/);
  assert.equal(receivedRequests[0].attachments?.length, 1);
  const finished = engine.getStore().tasks.find((t) => t.id === task.id);
  assert.equal(finished?.status, 'NEEDS_USER_CONFIRMATION');
});

test('Restart preserves completed work, transfers context & attachments on AI change, and blocks duplicates', async () => {
  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({
    ...a,
    connectionStatus: '연결됨',
    workStatus: '근무 중',
  }));
  const storage = createMemoryStorage(initial);
  const calls: Array<{ serviceId: string; prompt: string; attachmentsCount: number }> = [];

  const engine = new CentralControlEngine({
    initialStore: initial,
    storage,
    bridge: createMockBridge(async (req) => {
      calls.push({
        serviceId: req.serviceId,
        prompt: req.prompt,
        attachmentsCount: req.attachments?.length ?? 0,
      });
      if (req.serviceId === 'claude') {
        return {
          ok: false,
          serviceId: req.serviceId,
          channelUsed: 'mock',
          text: '',
          errorCode: 'QUOTA_EXHAUSTED',
          errorMessage: '한도 소진',
          executedAt: new Date().toISOString(),
        };
      }
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: 'mock',
        text: '인계받아 남은 작업을 완료했습니다.',
        executedAt: new Date().toISOString(),
      };
    }),
    onStoreChange: () => {},
  });

  const task = await engine.createManualTask({
    title: '재시작 및 AI 변경 테스트',
    workerItems: [
      { agentId: 'antigravity', instruction: '1단계 설계' },
      { agentId: 'claude', instruction: '2단계 구현' },
    ],
  });

  await engine.attachFilesToTask({
    taskId: task.id,
    attachments: [
      {
        id: 'att-design',
        kind: 'file',
        name: 'design.md',
        mimeType: 'text/markdown',
        sizeBytes: 30,
        textContent: '# Design Spec v1',
        createdAt: new Date().toISOString(),
      },
    ],
  });

  // First run: antigravity succeeds (DONE), claude fails with QUOTA_EXHAUSTED -> STOPPED
  await engine.enqueueAndExecuteTask(task.id, true);
  await new Promise((r) => setTimeout(r, 30));

  const afterFirst = engine.getStore().tasks.find((t) => t.id === task.id);
  assert.equal(afterFirst?.status, 'STOPPED');
  assert.equal(afterFirst?.workerItems?.[0].status, 'DONE');
  assert.equal(afterFirst?.workerItems?.[1].status, 'FAILED');
  assert.equal(calls.length, 2);

  // Restart with a different AI (gpt): step 1 (DONE) must NOT be repeated!
  const restartRes = await engine.restartTask({
    taskId: task.id,
    nextAgentId: 'gpt',
    additionalInstruction: '2단계만 이어서 완료하세요.',
  });
  assert.equal(restartRes.ok, true);
  await new Promise((r) => setTimeout(r, 30));

  // Only 1 additional call (for gpt on step 2), NOT repeating step 1!
  assert.equal(calls.length, 3);
  assert.equal(calls[2].serviceId, 'gpt');
  assert.equal(calls[2].attachmentsCount, 1);
  assert.match(calls[2].prompt, /Design Spec v1/);

  const afterRestart = engine.getStore().tasks.find((t) => t.id === task.id);
  assert.equal(afterRestart?.status, 'NEEDS_USER_CONFIRMATION');
  assert.equal(afterRestart?.restartCount, 1);
  assert.ok((engine.getStore().handoffRecords ?? []).some((h) => h.taskId === task.id && h.toAgentId === 'gpt'));
});

test('Work confirmation request separates clarification/permission from completion and never auto-completes on response', async () => {
  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({
    ...a,
    connectionStatus: '연결됨',
    workStatus: '근무 중',
  }));
  const storage = createMemoryStorage(initial);

  const engine = new CentralControlEngine({
    initialStore: initial,
    storage,
    bridge: createMockBridge(async (req) => ({
      ok: true,
      serviceId: req.serviceId,
      channelUsed: 'mock',
      text: '작업을 진행하려면 추가 권한 허락이 필요합니다.',
      executedAt: new Date().toISOString(),
    })),
    onStoreChange: () => {},
  });

  const task = await engine.createManualTask({
    title: '확인 요청 분리 테스트',
    workerItems: [{ agentId: 'antigravity', instruction: '설정 변경' }],
  });

  await engine.enqueueAndExecuteTask(task.id, true);
  await new Promise((r) => setTimeout(r, 30));

  const awaitingConfirm = engine.getStore().tasks.find((t) => t.id === task.id);
  assert.equal(awaitingConfirm?.status, 'WORK_CONFIRMATION_REQUESTED');
  assert.equal(awaitingConfirm?.confirmationRequest?.kind, 'permission');

  const submitRes = await engine.submitWorkConfirmationResponse({
    taskId: task.id,
    note: '권한 승인합니다.',
    permissionGranted: true,
    resumeAfter: false,
  });
  assert.equal(submitRes.ok, true);
  // Submitting response alone must NEVER mark task COMPLETED
  assert.notEqual(submitRes.task?.status, 'COMPLETED');
  assert.equal(submitRes.task?.confirmationRequest?.permissionGranted, true);
});

test('DOT live test message delivery verifies send, receive, and notification', async () => {
  resetDotWorkflowStore();
  resetMailboxStore();

  const dispatchRes = await dispatchWorkLetter(
    {
      title: 'DOT 실제 배달 테스트',
      instruction: '테스트 메시지 송수신 확인',
      manualAssignee: 'antigravity',
    },
    {
      probeAvailability: async () => ({
        antigravity: { available: true },
      }),
    }
  );
  assert.equal(dispatchRes.ok, true);
  assert.equal(dispatchRes.assignee, 'antigravity');
  assert.ok(dispatchRes.mailId);

  const messages = listMailboxMessages();
  assert.ok(messages.some((m) => m.id === dispatchRes.mailId && m.to === 'antigravity'));

  const notifyRes = await notifyUserViaDot({
    title: 'DOT 배달 테스트 알림',
    body: '테스트 메시지가 정상 배달되었습니다.',
    taskId: dispatchRes.mailId,
    severity: 'info',
  });
  assert.ok(notifyRes);
});

test('Independent review prioritizes GPT, forbids self-review, excludes Gemini from dev review, and waits for user decision', async () => {
  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({
    ...a,
    connectionStatus: '연결됨',
    workStatus: '근무 중',
  }));
  const storage = createMemoryStorage(initial);
  const reviewCalls: Array<{ serviceId: string; prompt: string }> = [];

  const engine = new CentralControlEngine({
    initialStore: initial,
    storage,
    bridge: createMockBridge(async (req) => {
      reviewCalls.push({ serviceId: req.serviceId, prompt: req.prompt });
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: 'mock',
        text: [
          '- 최초 작업 담당자: claude',
          '- 검수 담당자: ' + req.serviceId,
          '- 검수 결과: 수정 필요',
          '- 정상적으로 구현된 항목: 기본 기능',
          '- 누락 및 오류 항목: 예외 처리 누락',
          '- 추가 수정이 필요한 부분: 에러 핸들링 보완',
          '- 권장 수정 방법: try/catch 추가',
          '- 실제 검증하지 못한 항목: 없음',
        ].join('\n'),
        executedAt: new Date().toISOString(),
      };
    }),
    onStoreChange: () => {},
  });

  // 1. Dev task assigned to claude -> GPT is Priority 1 reviewer
  const devTask = await engine.createManualTask({
    title: '개발 기능 구현',
    workerItems: [{ agentId: 'claude', instruction: '코드 수정 및 테스트 구현' }],
  });
  const rev1 = await engine.runIndependentReview({ taskId: devTask.id });
  assert.equal(rev1.ok, true);
  assert.equal(rev1.review?.reviewerId, 'gpt');
  assert.equal(rev1.review?.reviewerChangedFromDefault, false);
  assert.equal(rev1.review?.needsFollowUp, true);
  assert.equal(rev1.review?.status, 'NEEDS_REVISION');
  // Must NOT auto-start follow-up edits before user decision
  assert.equal(reviewCalls.length, 1);

  // 2. Dev task assigned to GPT -> self-review forbidden, falls back to claude with reason
  const gptTask = await engine.createManualTask({
    title: 'GPT 개발 작업',
    workerItems: [{ agentId: 'gpt', instruction: '코드 리팩터링 구현' }],
  });
  const rev2 = await engine.runIndependentReview({ taskId: gptTask.id });
  assert.equal(rev2.ok, true);
  assert.notEqual(rev2.review?.reviewerId, 'gpt');
  assert.notEqual(rev2.review?.reviewerId, 'gemini');
  assert.notEqual(rev2.review?.reviewerId, 'gemini_work');
  assert.equal(rev2.review?.reviewerChangedFromDefault, true);
  assert.match(rev2.review?.reviewerSelectionReason ?? '', /최초 작업 담당자/);

  // 3. User chooses CLOSE_WITHOUT_FOLLOWUP -> no extra execution
  const closeRes = await engine.resolveIndependentReviewDecision({
    taskId: devTask.id,
    reviewId: rev1.review!.id,
    decision: 'CLOSE_WITHOUT_FOLLOWUP',
  });
  assert.equal(closeRes.ok, true);
  assert.equal(reviewCalls.length, 2);
});
