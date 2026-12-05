import assert from 'node:assert/strict';
import test from 'node:test';
import { getTaskStatusMeta } from '../src/modules/controlCenter/components/controlCenterAssets.ts';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import {
  deriveTaskTitle,
  isOpenWorkOrderStatus,
  looksLikeFollowUpInstruction,
  shouldArchiveDeliverable,
} from '../src/modules/controlCenter/engine/chatModePolicy.ts';
import type { RuntimeBridge } from '../src/modules/controlCenter/runtime/runtimeBridge.ts';
import {
  createInitialStore,
  createSharedRepository,
  type SharedStorageProvider,
} from '../src/modules/controlCenter/storage/sharedRepository.ts';
import type {
  AIServiceId,
  ConnectorProbeResult,
  ExecuteConnectorRequest,
  SharedControlStore,
} from '../src/modules/controlCenter/types/controlCenter.ts';

function makeProbe(
  serviceId: AIServiceId,
  overrides: Partial<ConnectorProbeResult> = {}
): ConnectorProbeResult {
  return {
    serviceId,
    connectionStatus: '연결됨',
    activeChannel: `channel:${serviceId}`,
    officialMethods: [],
    subscriptionSupportNote: 'test',
    requiresPaidApproval: false,
    reason: 'connected',
    quota: {
      remainingQuotaLabel: '확인 불가',
      resetTimeLabel: '확인 불가',
      isExhausted: false,
      isApproachingLimit: false,
      source: 'not_exposed',
      sessionCallCount: 0,
      lastUpdatedAt: null,
    },
    probedAt: new Date().toISOString(),
    ...overrides,
  };
}

function createPhase2Harness(seedStore?: SharedControlStore) {
  let persisted: SharedControlStore | null = seedStore ?? null;
  const executedRequests: ExecuteConnectorRequest[] = [];

  const probes: Record<AIServiceId, ConnectorProbeResult> = {
    gpt: makeProbe('gpt'),
    gemini: makeProbe('gemini'),
    claude: makeProbe('claude', { connectionStatus: '미연결', activeChannel: null }),
    antigravity: makeProbe('antigravity', {
      connectionStatus: '미연결',
      activeChannel: null,
    }),
  };

  const bridge: RuntimeBridge = {
    isDesktop: () => false,
    getRuntimeInfo: async () => ({
      runtimeKind: 'web-preview',
      platform: 'linux',
      desktopBridgeAvailable: false,
      serverApiAvailable: true,
      appVersion: '1.0.2',
    }),
    probeConnectors: async () => ({
      connectors: probes,
      probedAt: new Date().toISOString(),
    }),
    executeConnector: async (req) => {
      executedRequests.push(req);
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: `channel:${req.serviceId}`,
        modelUsed: req.model ?? null,
        text: `[${req.serviceId} 응답] ${req.prompt}`,
        executedAt: new Date().toISOString(),
      };
    },
    loadStore: async () => persisted,
    saveStore: async (s) => {
      persisted = { ...s, lastSavedAt: new Date().toISOString() };
      return persisted;
    },
    clearStore: async () => {
      persisted = null;
    },
    signInGpt: async () => {},
    signOutGpt: async () => {},
    resumeGptAfterLimit: async () => {},
    checkGeminiQuota: async () => ({ ok: true, exhausted: false, message: 'ok' }),
    resumeGeminiAfterLimit: async () => {},
  };

  const storage: SharedStorageProvider = createSharedRepository(bridge);
  const engine = new CentralControlEngine({
    initialStore: persisted ?? createInitialStore(),
    storage,
    bridge,
    onStoreChange: () => {},
  });

  return { engine, storage, executedRequests };
}

test('Phase 2 [1 & 2]: 일반 대화 및 회의 시 업무가 생성되지 않고 업무 저장에도 누적되지 않음', async () => {
  const { engine } = createPhase2Harness();
  await engine.refreshConnectorProbes();

  await engine.dispatchCommand({
    commandText: '오늘 상태 점검 어때?',
    targetMode: 'individual',
    targetAiId: 'gemini',
    chatMode: 'chat',
    maxHops: 4,
    userApprovedExecution: true,
  });

  await engine.dispatchCommand({
    commandText: '2단계 패널 분리 방향을 회의해보자',
    targetMode: 'department_general',
    chatMode: 'meeting',
    maxHops: 4,
    userApprovedExecution: true,
  });

  const store = engine.getStore();
  assert.equal(store.tasks.length, 0);
  assert.equal((store.savedDeliverables ?? []).length, 0);
  assert.ok(store.messages.length >= 4);
});

test('Phase 2 [3 & 5]: 업무 지시만 등록되며, AI 단순 답변만으로 완료/업무 저장 처리되지 않음', async () => {
  const { engine } = createPhase2Harness();
  await engine.refreshConnectorProbes();

  const res = await engine.dispatchCommand({
    commandText: '우측 업무 지시 및 업무 저장 패널 구조 개편',
    targetMode: 'individual',
    targetAiId: 'gemini',
    chatMode: 'work_order',
    maxHops: 4,
    userApprovedExecution: true,
  });

  assert.ok(res.taskId);
  assert.equal(res.attachedToExistingTask, false);

  const store = engine.getStore();
  assert.equal(store.tasks.length, 1);
  const task = store.tasks[0];
  assert.equal(task.title, deriveTaskTitle('우측 업무 지시 및 업무 저장 패널 구조 개편'));
  assert.deepEqual(task.assignedAgentIds, ['gemini']);
  assert.ok(task.createdAt);
  // AI reply does NOT mark task COMPLETED or auto-archive
  assert.equal(task.status, 'NEEDS_USER_CONFIRMATION');
  assert.equal((store.savedDeliverables ?? []).length, 0);
  assert.equal(
    shouldArchiveDeliverable({
      chatMode: 'work_order',
      taskStatus: 'COMPLETED',
      isIntermediate: false,
      finalOutputText: '단순 답변',
      explicitCompletionConfirmed: false,
    }),
    false
  );
});

test('Phase 2 [4]: 추가 설명 및 수정 요청은 중복 업무를 만들지 않고 기존 업무에 연결됨 (암묵적 + 명시적)', async () => {
  const { engine, executedRequests } = createPhase2Harness();
  await engine.refreshConnectorProbes();

  const created = await engine.dispatchCommand({
    commandText: '로그인 예외 처리 리팩터링',
    targetMode: 'individual',
    targetAiId: 'gemini',
    chatMode: 'work_order',
    maxHops: 4,
    userApprovedExecution: true,
  });
  assert.equal(engine.getStore().tasks.length, 1);

  // 1) Implicit follow-up / revision phrase
  assert.equal(looksLikeFollowUpInstruction('추가로 오류 메시지도 한국어로 보완해 주세요'), true);
  const followUp1 = await engine.dispatchCommand({
    commandText: '추가로 오류 메시지도 한국어로 보완해 주세요',
    targetMode: 'individual',
    targetAiId: 'gemini',
    chatMode: 'work_order',
    maxHops: 4,
    userApprovedExecution: true,
  });

  assert.equal(followUp1.attachedToExistingTask, true);
  assert.equal(followUp1.taskId, created.taskId);
  assert.equal(engine.getStore().tasks.length, 1);
  assert.equal(engine.getStore().tasks[0].followUpNotes?.length, 1);

  // 2) Explicit linkedTaskId (even without follow-up keywords)
  const followUp2 = await engine.dispatchCommand({
    commandText: '세션 만료 시 재시도 횟수는 3회로 제한',
    targetMode: 'individual',
    targetAiId: 'gemini',
    chatMode: 'work_order',
    linkedTaskId: created.taskId,
    maxHops: 4,
    userApprovedExecution: true,
  });

  assert.equal(followUp2.attachedToExistingTask, true);
  assert.equal(followUp2.taskId, created.taskId);
  assert.equal(engine.getStore().tasks.length, 1);
  assert.equal(engine.getStore().tasks[0].followUpNotes?.length, 2);

  // Context from original task was sent to AI
  const lastContext = executedRequests[executedRequests.length - 1].contextMessages ?? [];
  assert.ok(lastContext.some((c) => c.content.includes('로그인 예외 처리 리팩터링')));

  // Multiple AI replies still do NOT accumulate into savedDeliverables before completion confirmation
  assert.equal((engine.getStore().savedDeliverables ?? []).length, 0);
});

test('Phase 2 [6]: 작업일지(9개 항목) + 인수인계 기록 + 완료 확정 시 업무당 1건으로 묶여 저장됨', async () => {
  const { engine } = createPhase2Harness();
  await engine.refreshConnectorProbes();

  const created = await engine.dispatchCommand({
    commandText: '중앙통제실 2단계 패널 분리 작업',
    targetMode: 'individual',
    targetAiId: 'gemini',
    chatMode: 'work_order',
    maxHops: 4,
    userApprovedExecution: true,
  });
  const taskId = created.taskId!;

  // Add structured 9-field WorkLogEntry
  const log = await engine.addWorkLog({
    taskId,
    agentIds: ['gemini'],
    workSummary: '업무 지시와 업무 저장 패널을 독립 스크롤 영역으로 분리함',
    modifiedFiles: [
      'src/modules/controlCenter/components/RightOperationsPanel.tsx',
      'src/modules/controlCenter/controlCenter.css',
    ],
    testVerificationResult: 'controlCenterPhase2.test.ts 통과',
    unresolvedErrors: '',
    handoffNoteForNextAgent: '코딩팀 순차 작업 시 WorkLogEntry 스키마 재사용 가능',
    artifactPath: 'src/modules/controlCenter/components/RightOperationsPanel.tsx',
  });
  assert.ok(log);
  assert.equal(log!.taskId, taskId);
  assert.equal(log!.modifiedFiles.length, 2);

  // Add HandoffRecord and switch status to HANDOFF_WAITING
  const handoff = await engine.addHandoffRecord({
    taskId,
    fromAgentId: 'gemini',
    toAgentId: 'claude',
    summary: 'UI 분리 완료',
    nextAction: '후속 코딩팀 테스트 검토',
    artifactPath: 'tests/controlCenterPhase2.test.ts',
    markHandoffWaiting: true,
  });
  assert.ok(handoff);
  assert.equal(engine.getStore().tasks[0].status, 'HANDOFF_WAITING');
  assert.equal((engine.getStore().savedDeliverables ?? []).length, 0);

  // Explicit completion confirmation archives ONE grouped entry per taskId
  const saved1 = await engine.completeAndArchiveTask({
    taskId,
    finalReport: '최종 결과 보고서: 업무 지시/저장 패널 분리 및 상세 보기 적용 완료',
    artifactReferences: ['docs/phase2-summary.md'],
  });
  assert.ok(saved1);
  assert.equal(engine.getStore().tasks[0].status, 'COMPLETED');
  assert.equal((engine.getStore().savedDeliverables ?? []).length, 1);

  const archived = engine.getStore().savedDeliverables![0];
  assert.equal(archived.taskId, taskId);
  assert.equal(archived.workLogs?.length, 1);
  assert.equal(archived.handoffRecords?.length, 1);
  assert.ok(archived.artifactReferences?.includes('docs/phase2-summary.md'));
  assert.ok(
    archived.artifactReferences?.includes(
      'src/modules/controlCenter/components/RightOperationsPanel.tsx'
    )
  );

  // Updating completion report or adding another work log must NOT create duplicate archive rows
  await engine.addWorkLog({
    taskId,
    workSummary: '최종 점검 메모 추가',
    modifiedFiles: [],
    testVerificationResult: '재검증 완료',
    unresolvedErrors: '',
    handoffNoteForNextAgent: '',
    artifactPath: '',
  });
  await engine.completeAndArchiveTask({
    taskId,
    finalReport: '최종 결과 보고서 (보완판)',
  });

  const finalDeliverables = engine.getStore().savedDeliverables ?? [];
  assert.equal(finalDeliverables.length, 1);
  assert.equal(finalDeliverables[0].workLogs?.length, 2);
  assert.equal(finalDeliverables[0].finalReport, '최종 결과 보고서 (보완판)');
});

test('Phase 2 [6-states & 8]: 6개 진행 상태 매핑 및 기존 저장 데이터 무손실 호환', async () => {
  assert.equal(getTaskStatusMeta('QUEUED').label, '대기');
  assert.equal(getTaskStatusMeta('IN_PROGRESS').label, '진행 중');
  assert.equal(getTaskStatusMeta('WORK_CONFIRMATION_REQUESTED').label, '업무 확인 요청');
  assert.equal(getTaskStatusMeta('NEEDS_USER_CONFIRMATION').label, '완료 보고·승인 대기');
  assert.equal(getTaskStatusMeta('HANDOFF_WAITING').label, '인수인계 대기');
  assert.equal(getTaskStatusMeta('COMPLETED').label, '완료');
  assert.equal(getTaskStatusMeta('ERROR').label, '오류 보고');
  assert.equal(getTaskStatusMeta('STOPPED').label, '업무 중단');

  assert.equal(isOpenWorkOrderStatus('NEEDS_USER_CONFIRMATION'), true);
  assert.equal(isOpenWorkOrderStatus('HANDOFF_WAITING'), true);
  assert.equal(isOpenWorkOrderStatus('COMPLETED'), false);

  // Legacy store without workLogs / handoffRecords loads cleanly with zero data loss
  const legacy = createInitialStore();
  legacy.savedDeliverables = [
    {
      id: 'legacy_deliv_1',
      taskId: 'legacy_task_1',
      title: '1단계 기존 저장 결과물',
      content: '기존 보고서 내용',
      kind: 'final_report',
      agentIds: ['gemini'],
      savedAt: '2026-01-01T00:00:00.000Z',
    },
  ];
  delete legacy.workLogs;
  delete legacy.handoffRecords;

  const { storage } = createPhase2Harness(legacy);
  const loaded = await storage.load();
  assert.equal(loaded.savedDeliverables?.length, 1);
  assert.equal(loaded.savedDeliverables![0].id, 'legacy_deliv_1');
  assert.deepEqual(loaded.workLogs, []);
  assert.deepEqual(loaded.handoffRecords, []);
});
