import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getTaskDisplayGroup,
  getTaskStatusMeta,
} from '../src/modules/controlCenter/components/controlCenterAssets.ts';
import { formatCompactUsageSummary } from '../src/modules/controlCenter/components/DepartmentRosterPanel.tsx';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import { CHAT_AUTO_CLEANUP_INTERVAL_MS } from '../src/modules/controlCenter/engine/chatModePolicy.ts';
import type { RuntimeBridge } from '../src/modules/controlCenter/runtime/runtimeBridge.ts';
import {
  createInitialStore,
  createSharedRepository,
} from '../src/modules/controlCenter/storage/sharedRepository.ts';
import type {
  AIServiceId,
  ConnectorProbeResult,
  SharedControlStore,
  TaskStatus,
} from '../src/modules/controlCenter/types/controlCenter.ts';
import type { EmployeeUsageLimitStatus } from '../src/modules/controlCenter/types/usageLimits.ts';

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

function createHarness(seedStore?: SharedControlStore) {
  let persisted: SharedControlStore | null = seedStore ?? null;

  const probes: Record<AIServiceId, ConnectorProbeResult> = {
    gpt: makeProbe('gpt'),
    gemini: makeProbe('gemini'),
    claude: makeProbe('claude', { connectionStatus: '미연결', activeChannel: null }),
    antigravity: makeProbe('antigravity', {
      connectionStatus: '미연결',
      activeChannel: null,
    }),
    gemini_work: makeProbe('gemini_work'),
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
    executeConnector: async (req) => ({
      ok: true,
      serviceId: req.serviceId,
      channelUsed: `channel:${req.serviceId}`,
      modelUsed: req.model ?? null,
      text: `[${req.serviceId} 보고] ${req.prompt}`,
      executedAt: new Date().toISOString(),
    }),
    loadStore: async () => persisted,
    saveStore: async (s) => {
      persisted = { ...s, lastSavedAt: new Date().toISOString() };
      return { ok: true, lastSavedAt: persisted.lastSavedAt };
    },
  };

  const repo = createSharedRepository(bridge);
  const engine = new CentralControlEngine({
    initialStore: seedStore ?? createInitialStore(),
    storage: repo,
    bridge,
    onStoreChange: () => {},
  });

  return {
    engine,
    bridge,
    repo,
    getPersisted: () => persisted,
  };
}

test('admin signAndArchiveTask enforces admin-only authority, moves signed task to savedDeliverables, and prevents duplicates', async () => {
  const { engine } = createHarness();
  await engine.refreshConnectorProbes();

  const dispatch = await engine.dispatchCommand({
    commandText: '대시보드 레이아웃 최종 점검 및 결과 보고서 작성',
    targetMode: 'individual',
    targetAiId: 'gpt',
    chatMode: 'work_order',
    userApprovedExecution: true,
  });
  assert.ok(dispatch);
  const taskId = dispatch.taskId;

  // Unsigned task remains in admin review-pending state and is not auto-archived
  assert.equal(engine.getStore().tasks.length, 1);
  assert.equal(engine.getStore().tasks[0].status, 'NEEDS_USER_CONFIRMATION');
  assert.equal(getTaskDisplayGroup(engine.getStore().tasks[0].status), 'review');
  assert.equal((engine.getStore().savedDeliverables ?? []).length, 0);

  // Non-admin cannot sign
  await assert.rejects(
    () =>
      engine.signAndArchiveTask({
        taskId,
        actorId: 'gpt',
      }),
    /업무 서명 및 저장은 관리자만/
  );
  assert.equal(engine.getStore().tasks.length, 1);
  assert.equal((engine.getStore().savedDeliverables ?? []).length, 0);

  // Admin signs -> archived to savedDeliverables & removed from active tasks
  const signed = await engine.signAndArchiveTask({
    taskId,
    actorId: 'USER',
  });
  assert.ok(signed);
  assert.equal(signed.signedBy, '관리자');
  assert.ok(signed.signedAt);
  assert.equal(engine.getStore().tasks.length, 0);
  assert.equal((engine.getStore().savedDeliverables ?? []).length, 1);

  // Re-signing the same taskId does not create a duplicate archive item
  const signedAgain = await engine.signAndArchiveTask({
    taskId,
    actorId: 'USER',
  });
  assert.ok(signedAgain);
  assert.equal((engine.getStore().savedDeliverables ?? []).length, 1);
});

test('admin discardTask enforces admin-only authority, excludes task from savedDeliverables, and removes it from active tasks', async () => {
  const { engine } = createHarness();
  await engine.refreshConnectorProbes();

  const dispatch = await engine.dispatchCommand({
    commandText: '폐기 테스트용 임시 작업 지시',
    targetMode: 'individual',
    targetAiId: 'gemini',
    chatMode: 'work_order',
    userApprovedExecution: true,
  });
  assert.ok(dispatch);
  const taskId = dispatch.taskId;

  // Non-admin cannot discard
  await assert.rejects(
    () => engine.discardTask({ taskId, actorId: 'gemini' }),
    /업무 폐기는 관리자만/
  );
  assert.equal(engine.getStore().tasks.length, 1);

  // Admin discards -> removed from tasks, never added to savedDeliverables
  const discarded = await engine.discardTask({ taskId, actorId: 'USER' });
  assert.equal(discarded, true);
  assert.equal(engine.getStore().tasks.length, 0);
  assert.equal((engine.getStore().savedDeliverables ?? []).length, 0);
});

test('general chat and meeting modes operate cleanly without creating tasks or archiving deliverables', async () => {
  const { engine } = createHarness();
  await engine.refreshConnectorProbes();

  await engine.dispatchCommand({
    commandText: '오늘 컨디션 어때요?',
    targetMode: 'individual',
    targetAiId: 'gpt',
    chatMode: 'chat',
    userApprovedExecution: true,
  });

  await engine.dispatchCommand({
    commandText: '다음 주 배포 전략 회의 의견을 공유해 주세요.',
    targetMode: 'department_general',
    chatMode: 'meeting',
    userApprovedExecution: true,
  });

  const store = engine.getStore();
  assert.equal(store.tasks.length, 0);
  assert.equal((store.savedDeliverables ?? []).length, 0);
  assert.ok(store.messages.some((m) => m.chatMode === 'chat'));
  assert.ok(store.messages.some((m) => m.chatMode === 'meeting'));
});

test('3-day collaboration chat auto-cleanup clears missed windows on launch while preserving signed archives and active/review tasks', async () => {
  const baseMs = Date.UTC(2026, 5, 1, 0, 0, 0);
  const seed = createInitialStore();
  seed.lastChatCleanupAt = new Date(baseMs).toISOString();

  const { engine, bridge, repo, getPersisted } = createHarness(seed);
  await engine.refreshConnectorProbes();

  // 1) Normal chat message
  await engine.dispatchCommand({
    commandText: '일반 잡담 메시지',
    targetMode: 'individual',
    targetAiId: 'gpt',
    chatMode: 'chat',
    userApprovedExecution: true,
  });

  // 2) Signed work order (saved in savedDeliverables)
  const signedDispatch = await engine.dispatchCommand({
    commandText: '서명 보관 대상 업무',
    targetMode: 'individual',
    targetAiId: 'gpt',
    chatMode: 'work_order',
    userApprovedExecution: true,
  });
  assert.ok(signedDispatch);
  await engine.addWorkLog({
    taskId: signedDispatch.taskId,
    workSummary: '핵심 로직 구현 완료',
    modifiedFiles: ['src/example.ts'],
    testVerificationResult: '통과',
    unresolvedErrors: '',
    handoffNoteForNextAgent: '',
    artifactPath: 'src/example.ts',
  });
  await engine.signAndArchiveTask({
    taskId: signedDispatch.taskId,
    actorId: 'USER',
  });

  // 3) In-progress task
  const inProgressDispatch = await engine.dispatchCommand({
    commandText: '진행 중인 업무',
    targetMode: 'individual',
    targetAiId: 'gemini',
    chatMode: 'work_order',
    userApprovedExecution: true,
  });
  assert.ok(inProgressDispatch);
  await engine.updateTaskStatus(inProgressDispatch.taskId, 'IN_PROGRESS');

  // 4) Admin review-pending task
  const reviewDispatch = await engine.dispatchCommand({
    commandText: '관리자 검토 대기 업무',
    targetMode: 'individual',
    targetAiId: 'gpt',
    chatMode: 'work_order',
    userApprovedExecution: true,
  });
  assert.ok(reviewDispatch);

  assert.ok(engine.getStore().messages.length > 0);

  // Before 3 days: cleanup does NOT clear messages
  const earlyResult = await engine.runScheduledChatCleanup(
    baseMs + CHAT_AUTO_CLEANUP_INTERVAL_MS - 60_000
  );
  assert.equal(earlyResult.cleaned, false);
  assert.ok(engine.getStore().messages.length > 0);

  // Simulate app closed & relaunched 4 days later (missed 3-day cleanup window)
  const persistedBeforeRestart = getPersisted();
  assert.ok(persistedBeforeRestart);
  const relaunchedEngine = new CentralControlEngine({
    initialStore: persistedBeforeRestart,
    storage: repo,
    bridge,
    onStoreChange: () => {},
  });

  const relaunchNowMs = baseMs + CHAT_AUTO_CLEANUP_INTERVAL_MS + 24 * 60 * 60 * 1000;
  const cleanupResult = await relaunchedEngine.runScheduledChatCleanup(relaunchNowMs);

  assert.equal(cleanupResult.cleaned, true);
  assert.ok(cleanupResult.removedCount > 0);

  const afterStore = relaunchedEngine.getStore();
  assert.equal(afterStore.messages.length, 0);
  assert.equal(afterStore.lastChatCleanupAt, new Date(relaunchNowMs).toISOString());

  // Protected records MUST survive cleanup
  assert.equal((afterStore.savedDeliverables ?? []).length, 1);
  assert.equal(afterStore.savedDeliverables?.[0].signedBy, '관리자');
  assert.equal(afterStore.tasks.length, 2);
  assert.ok(afterStore.tasks.some((t) => t.status === 'IN_PROGRESS'));
  assert.ok(afterStore.tasks.some((t) => t.status === 'NEEDS_USER_CONFIRMATION'));
  assert.equal((afterStore.workLogs ?? []).length, 1);
});

test('getTaskDisplayGroup consolidates all internal TaskStatus values into 3 UI groups while preserving individual badges', () => {
  const expectedMap: Record<TaskStatus, 'waiting' | 'in_progress' | 'review'> = {
    QUEUED: 'waiting',
    ANALYZING: 'in_progress',
    DELEGATED: 'in_progress',
    IN_PROGRESS: 'in_progress',
    HANDOFF_WAITING: 'in_progress',
    NEEDS_USER_CONFIRMATION: 'review',
    PARTIAL: 'review',
    COMPLETED: 'review',
    BLOCKED: 'review',
    STOPPED: 'review',
    ERROR: 'review',
  };

  for (const [status, group] of Object.entries(expectedMap) as Array<
    [TaskStatus, 'waiting' | 'in_progress' | 'review']
  >) {
    assert.equal(getTaskDisplayGroup(status), group);
    // Individual card badge metadata remains intact (e.g., 인수인계, 중단/오류)
    assert.ok(getTaskStatusMeta(status).shortLabel.length > 0);
  }
  assert.equal(getTaskStatusMeta('HANDOFF_WAITING').shortLabel, '인수인계');
  assert.equal(getTaskStatusMeta('ERROR').shortLabel, '오류 보고');
  assert.equal(getTaskStatusMeta('STOPPED').shortLabel, '업무 중단');
  assert.equal(getTaskStatusMeta('WORK_CONFIRMATION_REQUESTED').shortLabel, '업무 확인 요청');
});

test('formatCompactUsageSummary formats collapsed 1-line quota summaries honestly without fabricating data', () => {
  const base: EmployeeUsageLimitStatus = {
    employeeId: 'claude',
    supported: true,
    schedulerStatus: 'running',
    schedulerTaskName: 'CyberRabbitClaudeUsageUpdater',
    intervalMinutes: 5,
    isStale: false,
    data: null,
  };

  assert.equal(formatCompactUsageSummary(base), '한도 데이터 대기 중');

  assert.equal(
    formatCompactUsageSummary({
      ...base,
      data: {
        provider: 'claude',
        updatedAt: new Date().toISOString(),
        success: true,
        shortTerm: { label: '5h', remainingPercent: 82, usedPercent: 18 },
        weekly: { label: 'weekly', remainingPercent: 64, usedPercent: 36 },
      },
    }),
    '한도 5시간 82% · 주간 64%'
  );

  assert.equal(
    formatCompactUsageSummary({
      ...base,
      data: {
        provider: 'claude',
        updatedAt: new Date().toISOString(),
        success: false,
        lastError: 'token expired',
      },
    }),
    '한도 조회 오류'
  );
});
