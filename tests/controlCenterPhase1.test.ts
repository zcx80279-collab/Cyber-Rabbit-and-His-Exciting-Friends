import assert from 'node:assert/strict';
import test from 'node:test';
import { validateExecuteConnectorRequest } from '../server/controlCenter/security/validators.ts';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import {
  CHAT_MODE_OPTIONS,
  DEFAULT_CHAT_MODE,
  isAgentPaidConnected,
  resolveAgentSelectedModel,
  shouldArchiveDeliverable,
  shouldRegisterTaskForMode,
  shouldSubmitOnEnterKeyDown,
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
  ExecuteConnectorResponse,
  SharedControlStore,
} from '../src/modules/controlCenter/types/controlCenter.ts';

function makeProbe(
  serviceId: AIServiceId,
  overrides: Partial<ConnectorProbeResult> = {}
): ConnectorProbeResult {
  return {
    serviceId,
    connectionStatus: '연결됨',
    activeChannel: `test-channel:${serviceId}`,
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

function createHarness(options?: {
  onExecute?: (
    req: ExecuteConnectorRequest,
    getStore: () => SharedControlStore
  ) => Promise<ExecuteConnectorResponse> | ExecuteConnectorResponse;
  probes?: Partial<Record<AIServiceId, ConnectorProbeResult>>;
  seedStore?: SharedControlStore;
}) {
  let persisted: SharedControlStore | null = options?.seedStore ?? null;
  const executedRequests: ExecuteConnectorRequest[] = [];
  let storeChanges = 0;

  const probes: Record<AIServiceId, ConnectorProbeResult> = {
    gpt:
      options?.probes?.gpt ??
      makeProbe('gpt', {
        accountTier: 'paid',
        accountTierLabel: 'ChatGPT 유료 구독',
        modelCatalog: {
          source: 'live',
          models: [
            { id: 'gpt-5-mini', label: 'GPT-5 mini' },
            { id: 'gpt-5', label: 'GPT-5' },
          ],
          defaultModelId: 'gpt-5-mini',
          supportsRuntimeSelection: true,
        },
      }),
    gemini:
      options?.probes?.gemini ??
      makeProbe('gemini', {
        accountTier: 'paid',
        accountTierLabel: 'Gemini API 유료/종량제 경로',
        modelCatalog: {
          source: 'configured',
          models: [{ id: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen' }],
          defaultModelId: 'gemini-4-hydrogen',
          supportsRuntimeSelection: false,
        },
      }),
    claude:
      options?.probes?.claude ??
      makeProbe('claude', {
        connectionStatus: '미연결',
        activeChannel: null,
        accountTier: 'unknown',
        modelCatalog: {
          source: 'unavailable',
          models: [],
          defaultModelId: null,
          supportsRuntimeSelection: false,
        },
      }),
    antigravity:
      options?.probes?.antigravity ??
      makeProbe('antigravity', {
        connectionStatus: '미연결',
        activeChannel: null,
        accountTier: 'unknown',
        modelCatalog: {
          source: 'unavailable',
          models: [],
          defaultModelId: null,
          supportsRuntimeSelection: false,
        },
      }),
  };

  let engineRef: CentralControlEngine | null = null;

  const bridge: RuntimeBridge = {
    isDesktop: () => false,
    getRuntimeInfo: async () => ({
      runtimeKind: 'web-preview',
      platform: 'linux',
      desktopBridgeAvailable: false,
      serverApiAvailable: true,
      appVersion: '1.0.1',
    }),
    probeConnectors: async () => ({
      connectors: probes,
      probedAt: new Date().toISOString(),
    }),
    executeConnector: async (req) => {
      executedRequests.push(req);
      if (options?.onExecute) {
        return options.onExecute(req, () => engineRef!.getStore());
      }
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: `channel:${req.serviceId}`,
        modelUsed: req.model ?? null,
        text: `[${req.serviceId}] 완료 응답: ${req.prompt}`,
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
  const initial = persisted ?? createInitialStore();

  const engine = new CentralControlEngine({
    initialStore: initial,
    storage,
    bridge,
    onStoreChange: () => {
      storeChanges += 1;
    },
  });
  engineRef = engine;

  return {
    engine,
    bridge,
    storage,
    executedRequests,
    getStoreChanges: () => storeChanges,
  };
}

test('default chat mode is 일반 대화 (chat) and all 3 modes exist', () => {
  assert.equal(DEFAULT_CHAT_MODE, 'chat');
  assert.deepEqual(
    CHAT_MODE_OPTIONS.map((o) => [o.mode, o.label]),
    [
      ['chat', '일반 대화'],
      ['meeting', '회의'],
      ['work_order', '업무 지시'],
    ]
  );
  assert.equal(shouldRegisterTaskForMode('chat'), false);
  assert.equal(shouldRegisterTaskForMode('meeting'), false);
  assert.equal(shouldRegisterTaskForMode('work_order'), true);
});

test('일반 대화 and 회의 modes do NOT register tasks or archive deliverables', async () => {
  const { engine } = createHarness();
  await engine.refreshConnectorProbes();

  await engine.dispatchCommand({
    commandText: '안녕하세요 오늘 기분 어때요?',
    targetMode: 'individual',
    targetAiId: 'gemini',
    chatMode: 'chat',
    maxHops: 4,
    userApprovedExecution: true,
  });

  await engine.dispatchCommand({
    commandText: '다음 스프린트 우선순위를 어떻게 잡을까요?',
    targetMode: 'department_general',
    chatMode: 'meeting',
    maxHops: 4,
    userApprovedExecution: true,
  });

  const store = engine.getStore();
  assert.equal(store.tasks.length, 0);
  assert.equal(store.commands.length, 0);
  assert.equal(store.assignments.length, 0);
  assert.equal((store.savedDeliverables ?? []).length, 0);
  assert.ok(store.messages.length >= 4);
  assert.equal(store.messages[0].chatMode, 'chat');
  assert.equal(store.messages[2].chatMode, 'meeting');
});

test('업무 지시 mode registers task once, blocks duplicates, and archives only completed final deliverables', async () => {
  let midRunDeliverableCount = -1;
  const { engine, executedRequests } = createHarness({
    onExecute: (req, getStore) => {
      // During execution (intermediate stage), no deliverable should be auto-saved yet
      midRunDeliverableCount = (getStore().savedDeliverables ?? []).length;
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: `channel:${req.serviceId}`,
        modelUsed: req.model ?? null,
        text: `최종 결과 보고서 (${req.serviceId})`,
        executedAt: new Date().toISOString(),
      };
    },
  });
  await engine.refreshConnectorProbes();

  const first = await engine.dispatchCommand({
    commandText: '메인 대시보드 버그 수정 보고서 작성',
    targetMode: 'individual',
    targetAiId: 'gemini',
    chatMode: 'work_order',
    maxHops: 4,
    userApprovedExecution: true,
  });

  assert.equal(first.skippedDuplicate, undefined);
  assert.equal(midRunDeliverableCount, 0);

  const afterFirst = engine.getStore();
  assert.equal(afterFirst.tasks.length, 1);
  // Phase 2 rule: AI reply alone does NOT mark COMPLETED or auto-archive
  assert.equal(afterFirst.tasks[0].status, 'NEEDS_USER_CONFIRMATION');
  assert.equal((afterFirst.savedDeliverables ?? []).length, 0);

  // Explicit completion confirmation marks COMPLETED and archives final deliverable
  await engine.completeAndArchiveTask({
    taskId: afterFirst.tasks[0].id,
    finalReport: afterFirst.tasks[0].latestOutput,
  });
  const afterComplete = engine.getStore();
  assert.equal(afterComplete.tasks[0].status, 'COMPLETED');
  assert.equal((afterComplete.savedDeliverables ?? []).length, 1);
  assert.match(afterComplete.savedDeliverables![0].content, /최종 결과 보고서/);

  // Duplicate work order with extra spacing should be prevented
  const dup = await engine.dispatchCommand({
    commandText: '  메인   대시보드 버그 수정 보고서 작성  ',
    targetMode: 'individual',
    targetAiId: 'gemini',
    chatMode: 'work_order',
    maxHops: 4,
    userApprovedExecution: true,
  });

  assert.equal(dup.skippedDuplicate, true);
  assert.equal(dup.duplicateTaskId, afterFirst.tasks[0].id);
  assert.equal(engine.getStore().tasks.length, 1);
  assert.equal(executedRequests.length, 1);
});

test('partial/incomplete work orders and intermediate replies are NOT auto-archived', async () => {
  assert.equal(
    shouldArchiveDeliverable({
      chatMode: 'work_order',
      taskStatus: 'IN_PROGRESS',
      isIntermediate: true,
      finalOutputText: '중간 답변',
      explicitCompletionConfirmed: false,
    }),
    false
  );
  assert.equal(
    shouldArchiveDeliverable({
      chatMode: 'work_order',
      taskStatus: 'NEEDS_USER_CONFIRMATION',
      isIntermediate: false,
      finalOutputText: '확인 대기 답변',
      explicitCompletionConfirmed: false,
    }),
    false
  );

  // broadcast_all includes disconnected claude/antigravity -> NEEDS_USER_CONFIRMATION -> must NOT archive
  const { engine } = createHarness();
  await engine.refreshConnectorProbes();

  await engine.dispatchCommand({
    commandText: '전 부서 배포 점검 수행',
    targetMode: 'broadcast_all',
    chatMode: 'work_order',
    maxHops: 6,
    userApprovedExecution: true,
  });

  const store = engine.getStore();
  assert.equal(store.tasks.length, 1);
  assert.equal(store.tasks[0].status, 'NEEDS_USER_CONFIRMATION');
  assert.equal((store.savedDeliverables ?? []).length, 0);
});

test('existing saved store data is preserved on load without deletion', async () => {
  const legacyStore = createInitialStore();
  legacyStore.tasks = [
    {
      id: 'legacy_task_1',
      commandText: '기존 저장된 업무',
      targetMode: 'individual',
      targetAiId: 'gemini',
      centralLeadAtCreation: 'gpt',
      status: 'COMPLETED',
      finalSummary: '기존 완료 요약',
      totalAiCalls: 1,
      maxHops: 4,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];
  delete legacyStore.savedDeliverables;
  delete legacyStore.selectedModelsByAgent;

  const { storage } = createHarness({ seedStore: legacyStore });
  const loaded = await storage.load();
  assert.equal(loaded.tasks.length, 1);
  assert.equal(loaded.tasks[0].id, 'legacy_task_1');
  assert.deepEqual(loaded.savedDeliverables, []);
  assert.deepEqual(loaded.selectedModelsByAgent, {});
});

test('paid badge & independent per-agent model selection without fabricated models', async () => {
  const { engine, executedRequests } = createHarness();
  await engine.refreshConnectorProbes();

  const agents = engine.getStore().agents;
  const gpt = agents.find((a) => a.id === 'gpt')!;
  const gemini = agents.find((a) => a.id === 'gemini')!;
  const claude = agents.find((a) => a.id === 'claude')!;

  assert.equal(isAgentPaidConnected(gpt), true);
  assert.equal(isAgentPaidConnected(gemini), true);
  assert.equal(isAgentPaidConnected(claude), false);

  // Select model for GPT independently; Gemini must remain on its own model
  await engine.setSelectedModelForAgent('gpt', 'gpt-5');
  assert.equal(
    resolveAgentSelectedModel(gpt, engine.getStore().selectedModelsByAgent),
    'gpt-5'
  );
  assert.equal(
    resolveAgentSelectedModel(gemini, engine.getStore().selectedModelsByAgent),
    'gemini-4-hydrogen'
  );

  // Unsupported/fabricated model selection falls back safely to real catalog default
  await engine.setSelectedModelForAgent('gemini', 'fake-unsupported-model-999');
  assert.equal(
    resolveAgentSelectedModel(gemini, engine.getStore().selectedModelsByAgent),
    'gemini-4-hydrogen'
  );

  // Dispatch to GPT and verify selected model is sent in request
  await engine.dispatchCommand({
    commandText: '모델 전달 확인',
    targetMode: 'individual',
    targetAiId: 'gpt',
    chatMode: 'chat',
    maxHops: 4,
    userApprovedExecution: true,
  });
  assert.equal(executedRequests[0].model, 'gpt-5');

  // Server validator accepts valid model and rejects unsafe characters
  const validRes = validateExecuteConnectorRequest(
    {
      serviceId: 'gpt',
      prompt: '테스트',
      model: 'gpt-5',
      userApprovedExecution: true,
    },
    'gpt'
  );
  assert.equal(validRes.ok, true);
  if (validRes.ok) assert.equal(validRes.payload.model, 'gpt-5');

  const invalidRes = validateExecuteConnectorRequest(
    {
      serviceId: 'gpt',
      prompt: '테스트',
      model: 'bad model with spaces; rm -rf',
      userApprovedExecution: true,
    },
    'gpt'
  );
  assert.equal(invalidRes.ok, false);
});

test('Korean IME Enter guard prevents premature submit during or right after composition', () => {
  // Active native IME composition
  assert.equal(
    shouldSubmitOnEnterKeyDown({
      key: 'Enter',
      shiftKey: false,
      isComposing: true,
      keyCode: 13,
      composingRefActive: false,
      compositionJustEnded: false,
    }),
    false
  );

  // Ref composition active
  assert.equal(
    shouldSubmitOnEnterKeyDown({
      key: 'Enter',
      shiftKey: false,
      isComposing: false,
      keyCode: 13,
      composingRefActive: true,
      compositionJustEnded: false,
    }),
    false
  );

  // Post-compositionend immediate Enter race (Safari / Electron / Windows IME)
  assert.equal(
    shouldSubmitOnEnterKeyDown({
      key: 'Enter',
      shiftKey: false,
      isComposing: false,
      keyCode: 13,
      composingRefActive: false,
      compositionJustEnded: true,
    }),
    false
  );

  // Standard IME Process keyCode 229
  assert.equal(
    shouldSubmitOnEnterKeyDown({
      key: 'Enter',
      shiftKey: false,
      isComposing: false,
      keyCode: 229,
      composingRefActive: false,
      compositionJustEnded: false,
    }),
    false
  );

  // Shift+Enter newline
  assert.equal(
    shouldSubmitOnEnterKeyDown({
      key: 'Enter',
      shiftKey: true,
      isComposing: false,
      keyCode: 13,
      composingRefActive: false,
      compositionJustEnded: false,
    }),
    false
  );

  // Plain Enter after composition finished
  assert.equal(
    shouldSubmitOnEnterKeyDown({
      key: 'Enter',
      shiftKey: false,
      isComposing: false,
      keyCode: 13,
      composingRefActive: false,
      compositionJustEnded: false,
    }),
    true
  );
});

test('retired codex employee is dropped from a saved store and releases its coding lock', async () => {
  const saved = createInitialStore();
  saved.agents.push({ ...saved.agents[0], id: 'codex' as AIServiceId, name: 'Codex' });
  saved.codingTeamLock = { ...saved.codingTeamLock!, activeAgentId: 'codex' as AIServiceId };
  const loaded = await createSharedRepository({
    loadStore: async () => saved,
  } as unknown as Parameters<typeof createSharedRepository>[0]).load();
  assert.equal(loaded.agents.some((a) => (a.id as string) === 'codex'), false);
  assert.ok(loaded.agents.some((a) => a.id === 'gemini'));
  assert.notEqual(loaded.codingTeamLock?.activeAgentId as string, 'codex');
});
