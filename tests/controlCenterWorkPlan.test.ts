import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEPARTMENT_DISPLAY_NAMES,
  formatRecipientLabel,
  getWorkPlanStatusMeta,
} from '../src/modules/controlCenter/components/controlCenterAssets.ts';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import {
  buildWorkPlanRevisionPrompts,
  parseWorkPlanRevisionResponse,
} from '../src/modules/controlCenter/engine/workPlanRevision.ts';
import type { RuntimeBridge } from '../src/modules/controlCenter/runtime/runtimeBridge.ts';
import {
  DEPARTMENTS,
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
  connectionStatus: ConnectorProbeResult['connectionStatus'] = '연결됨'
): ConnectorProbeResult {
  return {
    serviceId,
    connectionStatus,
    activeChannel: `channel:${serviceId}`,
    officialMethods: [],
    subscriptionSupportNote: 'test',
    requiresPaidApproval: false,
    reason: connectionStatus === '연결됨' ? 'connected' : 'disconnected',
    quota: {
      remainingQuotaLabel: '미연동 (조회 불가)',
      resetTimeLabel: '미연동 (조회 불가)',
      isExhausted: false,
      isApproachingLimit: false,
      source: 'not_exposed',
      sessionCallCount: 0,
      lastUpdatedAt: null,
    },
    probedAt: new Date().toISOString(),
  };
}

function createWorkPlanTestHarness(options?: {
  seedStore?: SharedControlStore;
  executeHandler?: (
    req: ExecuteConnectorRequest,
    engine: CentralControlEngine
  ) => Promise<ExecuteConnectorResponse>;
  saveStoreGuard?: (store: SharedControlStore, saveCallIndex: number) => void;
  gptConnectionStatus?: ConnectorProbeResult['connectionStatus'];
}) {
  let persisted: SharedControlStore | null = options?.seedStore ?? null;
  const executedRequests: ExecuteConnectorRequest[] = [];
  let saveCallCount = 0;

  const probes: Record<AIServiceId, ConnectorProbeResult> = {
    gpt: makeProbe('gpt', options?.gptConnectionStatus ?? '연결됨'),
    gemini: makeProbe('gemini'),
    claude: makeProbe('claude'),
    antigravity: makeProbe('antigravity'),
    gemini_work: makeProbe('gemini_work'),
  };

  let engineRef: CentralControlEngine | null = null;

  const bridge: RuntimeBridge = {
    isDesktop: () => false,
    getRuntimeInfo: async () => ({
      runtimeKind: 'web-preview',
      platform: 'linux',
      desktopBridgeAvailable: false,
      serverApiAvailable: true,
      appVersion: '1.0.3',
    }),
    probeConnectors: async () => ({
      connectors: probes,
      probedAt: new Date().toISOString(),
    }),
    executeConnector: async (req) => {
      executedRequests.push(req);
      if (options?.executeHandler && engineRef) {
        return options.executeHandler(req, engineRef);
      }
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
      saveCallCount += 1;
      options?.saveStoreGuard?.(s, saveCallCount);
      persisted = JSON.parse(
        JSON.stringify({
          ...s,
          lastSavedAt: new Date().toISOString(),
        })
      ) as SharedControlStore;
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
  engineRef = engine;

  return { engine, storage, executedRequests, probes };
}

test('Organization [1]: 공용 지원 명칭이 통합팀으로 일관되게 변경됨', () => {
  assert.equal(DEPARTMENT_DISPLAY_NAMES.shared_support, '통합팀');
  assert.equal(DEPARTMENTS.shared_support.name, '통합팀');
  assert.equal(formatRecipientLabel('SHARED_SUPPORT'), '통합팀');
});

test('WorkPlan [1]: 작업 계획서 작성·수정·저장·승인·폐기·삭제 및 상태 메타 확인', async () => {
  const { engine, storage } = createWorkPlanTestHarness();

  const created = await engine.upsertWorkPlan({
    title: '1차 UI 구조 개편 계획',
    content: '1단계: 조직도 카드 여백 축소\n2단계: 작업 계획서 영역 추가',
    status: 'SAVED',
  });
  assert.equal(created.status, 'SAVED');
  assert.equal(getWorkPlanStatusMeta(created.status).label, '저장됨');

  const edited = await engine.upsertWorkPlan({
    id: created.id,
    title: '1차 UI 구조 개편 계획 (수정)',
    content: '수정된 자유 본문 내용\n- 스크롤 확인',
    status: 'SAVED',
  });
  assert.equal(edited.id, created.id);
  assert.equal(edited.title, '1차 UI 구조 개편 계획 (수정)');
  assert.equal(engine.getStore().workPlans?.length, 1);

  const approved = await engine.approveWorkPlan(created.id);
  assert.equal(approved?.status, 'APPROVED');
  assert.equal(getWorkPlanStatusMeta('APPROVED').label, '승인됨');
  assert.ok(approved?.approvedAt);

  // Persist & reload across simulated restart
  const reloaded = await storage.load();
  assert.equal(reloaded.workPlans?.length, 1);
  assert.equal(reloaded.workPlans?.[0]?.status, 'APPROVED');
  assert.equal(
    reloaded.workPlans?.[0]?.content,
    '수정된 자유 본문 내용\n- 스크롤 확인'
  );

  // Discard marks status DISCARDED without deleting immediately
  const discarded = await engine.discardWorkPlan(created.id);
  assert.equal(discarded?.status, 'DISCARDED');
  assert.equal(getWorkPlanStatusMeta('DISCARDED').label, '폐기됨');
  assert.equal(getWorkPlanStatusMeta('DRAFT').label, '작성 중');
  assert.equal(getWorkPlanStatusMeta('ON_HOLD').label, '보류');
  assert.equal(getWorkPlanStatusMeta('PENDING_APPROVAL').label, '승인 대기');

  // Permanent deletion removes entry
  await engine.deleteWorkPlan(created.id);
  assert.equal(engine.getStore().workPlans?.length, 0);
});

test('WorkPlan [2]: 기존 저장소(workPlans 미포함) 로드 호환성 및 resetAllRecords 보존', async () => {
  const legacyStore = createInitialStore();
  delete legacyStore.workPlans;

  const { engine, storage } = createWorkPlanTestHarness({
    seedStore: legacyStore,
  });
  const loadedLegacy = await storage.load();
  assert.deepEqual(loadedLegacy.workPlans, []);

  await engine.upsertWorkPlan({
    title: '보존 대상 계획서',
    content: '초기화 이후에도 유지되어야 하는 본문',
    status: 'SAVED',
  });

  await engine.resetAllRecords();
  const afterReset = await storage.load();
  assert.equal(afterReset.workPlans?.length, 1);
  assert.equal(afterReset.workPlans?.[0]?.title, '보존 대상 계획서');
});

test('WorkPlan [3]: 계획서 승인 시 업무 배정·업무 지시 등록·AI 자동 실행이 트리거되지 않음', async () => {
  const { engine, executedRequests } = createWorkPlanTestHarness();
  await engine.refreshConnectorProbes();

  const plan = await engine.upsertWorkPlan({
    title: '자동 실행 방지 검증 계획서',
    content: 'GPT 자동 등록이나 직원 배정을 실행하면 안 됩니다.',
    status: 'SAVED',
  });
  await engine.approveWorkPlan(plan.id);

  assert.equal(executedRequests.length, 0);
  assert.equal(engine.getStore().tasks.length, 0);
  assert.equal(engine.getStore().assignments.length, 0);
  assert.equal(engine.getStore().commands.length, 0);
});

test('WorkPlan [4]: GPT 수정 프롬프트 생성 및 응답 파싱(JSON/코드펜스/텍스트/빈 응답 거부)', () => {
  const built = buildWorkPlanRevisionPrompts({
    plan: {
      title: '원본 계획서',
      content: '1단계: 분석\n2단계: 개발',
    },
    revisionRequest: '3단계로 테스트 검증 항목을 추가해 주세요.',
  });
  assert.ok(built.prompt.includes('원본 계획서'));
  assert.ok(built.prompt.includes('1단계: 분석'));
  assert.ok(built.prompt.includes('3단계로 테스트 검증 항목을 추가해 주세요.'));

  const parsedJson = parseWorkPlanRevisionResponse(
    JSON.stringify({
      title: '원본 계획서 (보완)',
      content: '1단계: 분석\n2단계: 개발\n3단계: 테스트 검증',
    }),
    '원본 계획서'
  );
  assert.equal(parsedJson.ok, true);
  if (parsedJson.ok) {
    assert.equal(parsedJson.title, '원본 계획서 (보완)');
    assert.ok(parsedJson.content.includes('3단계: 테스트 검증'));
  }

  const parsedFence = parseWorkPlanRevisionResponse(
    '```json\n{"title":"","content":"1단계: 분석\\n2단계: 보완"}\n```',
    '기존 제목 유지'
  );
  assert.equal(parsedFence.ok, true);
  if (parsedFence.ok) {
    assert.equal(parsedFence.title, '기존 제목 유지');
    assert.equal(parsedFence.content, '1단계: 분석\n2단계: 보완');
  }

  const parsedEmpty = parseWorkPlanRevisionResponse('   ', '원본 계획서');
  assert.equal(parsedEmpty.ok, false);

  const parsedEmptyJsonContent = parseWorkPlanRevisionResponse(
    '{"title":"제목","content":"   "}',
    '원본 계획서'
  );
  assert.equal(parsedEmptyJsonContent.ok, false);
});

test('WorkPlan [5]: GPT 수정 요청 전체 흐름(보류 전환 → 기존 GPT 커넥터 전달 → 기존 계획서 갱신 저장 → 승인 대기 전환 → 반복 수정 및 승인)', async () => {
  let observedStatusDuringGptCall: string | null = null;
  let callCounter = 0;

  const { engine, storage, executedRequests } = createWorkPlanTestHarness({
    executeHandler: async (req, eng) => {
      callCounter += 1;
      const currentPlan = eng.getStore().workPlans?.[0];
      observedStatusDuringGptCall = currentPlan?.status ?? null;
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: 'channel:gpt',
        modelUsed: req.model ?? 'gpt-5',
        text: JSON.stringify({
          title:
            callCounter === 1
              ? '1차 출시 계획 (보안 보강)'
              : '1차 출시 계획 (최종)',
          content:
            callCounter === 1
              ? '1단계: 기능 구현\n2단계: 보안 점검 추가'
              : '1단계: 기능 구현\n2단계: 보안 점검 추가\n3단계: 배포 체크리스트',
        }),
        executedAt: new Date().toISOString(),
      };
    },
  });

  await engine.refreshConnectorProbes();
  const created = await engine.upsertWorkPlan({
    title: '1차 출시 계획',
    content: '1단계: 기능 구현',
    status: 'SAVED',
  });

  // 1st revision request
  const res1 = await engine.requestWorkPlanRevision({
    planId: created.id,
    revisionRequest: '2단계에 보안 점검을 추가해 주세요.',
  });

  assert.equal(res1.ok, true);
  assert.equal(observedStatusDuringGptCall, 'ON_HOLD');
  assert.equal(executedRequests.length, 1);
  assert.equal(executedRequests[0]?.serviceId, 'gpt');
  assert.ok(executedRequests[0]?.prompt.includes('1차 출시 계획'));
  assert.ok(executedRequests[0]?.prompt.includes('1단계: 기능 구현'));
  assert.ok(
    executedRequests[0]?.prompt.includes('2단계에 보안 점검을 추가해 주세요.')
  );

  // Must update existing work plan in place (no duplicate created)
  assert.equal(engine.getStore().workPlans?.length, 1);
  assert.equal(res1.plan?.id, created.id);
  assert.equal(res1.plan?.status, 'PENDING_APPROVAL');
  assert.equal(res1.plan?.title, '1차 출시 계획 (보안 보강)');
  assert.equal(res1.plan?.content, '1단계: 기능 구현\n2단계: 보안 점검 추가');
  assert.equal(res1.plan?.revisionCount, 1);

  // Must persist to storage
  const reloaded1 = await storage.load();
  assert.equal(reloaded1.workPlans?.length, 1);
  assert.equal(reloaded1.workPlans?.[0]?.id, created.id);
  assert.equal(reloaded1.workPlans?.[0]?.status, 'PENDING_APPROVAL');
  assert.equal(
    reloaded1.workPlans?.[0]?.content,
    '1단계: 기능 구현\n2단계: 보안 점검 추가'
  );

  // Should not dump revision output into chat messages or tasks
  assert.equal(engine.getStore().messages.length, 0);
  assert.equal(engine.getStore().tasks.length, 0);

  // 2nd revision request (repeatable)
  const res2 = await engine.requestWorkPlanRevision({
    planId: created.id,
    revisionRequest: '3단계 배포 체크리스트도 추가해 주세요.',
  });
  assert.equal(res2.ok, true);
  assert.equal(engine.getStore().workPlans?.length, 1);
  assert.equal(res2.plan?.id, created.id);
  assert.equal(res2.plan?.status, 'PENDING_APPROVAL');
  assert.equal(res2.plan?.title, '1차 출시 계획 (최종)');
  assert.equal(res2.plan?.revisionCount, 2);

  // User approves after reviewing revised plan
  const approved = await engine.approveWorkPlan(created.id);
  assert.equal(approved?.status, 'APPROVED');
  assert.equal(engine.canExecuteWorkPlan(created.id).allowed, true);
});

test('WorkPlan [6]: 보류 상태에서는 계획서 승인 및 업무 실행이 차단됨', async () => {
  const { engine, executedRequests } = createWorkPlanTestHarness({
    executeHandler: async (req) => ({
      ok: false,
      serviceId: req.serviceId,
      channelUsed: 'channel:gpt',
      text: '',
      errorCode: 'EXECUTION_FAILED',
      errorMessage: 'GPT 세션 일시 오류',
      executedAt: new Date().toISOString(),
    }),
  });

  await engine.refreshConnectorProbes();
  const created = await engine.upsertWorkPlan({
    title: '보류 차단 검증 계획서',
    content: '기존 본문 유지 확인',
    status: 'APPROVED',
  });

  const failed = await engine.requestWorkPlanRevision({
    planId: created.id,
    revisionRequest: '일정을 보강해 주세요.',
  });

  assert.equal(failed.ok, false);
  assert.equal(failed.plan?.status, 'ON_HOLD');
  assert.equal(failed.plan?.title, '보류 차단 검증 계획서');
  assert.equal(failed.plan?.content, '기존 본문 유지 확인');
  assert.ok(failed.error?.includes('GPT 세션 일시 오류'));

  // Block approveWorkPlan while ON_HOLD
  await assert.rejects(
    () => engine.approveWorkPlan(created.id),
    /보류 상태의 작업 계획서는 승인할 수 없습니다/
  );

  // Block upsertWorkPlan(..., status: 'APPROVED') while ON_HOLD
  await assert.rejects(
    () =>
      engine.upsertWorkPlan({
        id: created.id,
        title: created.title,
        content: created.content,
        status: 'APPROVED',
      }),
    /보류 상태의 작업 계획서는 승인할 수 없습니다/
  );

  // Block work execution while ON_HOLD
  const execCheck = engine.canExecuteWorkPlan(created.id);
  assert.equal(execCheck.allowed, false);
  assert.ok(execCheck.reason?.includes('보류'));

  const requestsBeforeDispatch = executedRequests.length;
  await assert.rejects(
    () =>
      engine.dispatchCommand({
        commandText: '이 계획서대로 실행해 주세요.',
        targetMode: 'individual',
        targetAiId: 'gpt',
        chatMode: 'work_order',
        maxHops: 2,
        userApprovedExecution: true,
        workPlanId: created.id,
      }),
    /보류 상태의 작업 계획서는 업무를 실행할 수 없습니다/
  );
  assert.equal(executedRequests.length, requestsBeforeDispatch);
  assert.equal(engine.getStore().tasks.length, 0);
});

test('WorkPlan [7]: 저장 실패 시 보류 상태를 유지하고 기존 본문 보존 및 오류 반환', async () => {
  let failOnPendingApprovalSave = false;

  const { engine, storage } = createWorkPlanTestHarness({
    executeHandler: async (req) => ({
      ok: true,
      serviceId: req.serviceId,
      channelUsed: 'channel:gpt',
      text: JSON.stringify({
        title: '저장 실패 테스트 수정 제목',
        content: '저장 실패 테스트 수정 본문',
      }),
      executedAt: new Date().toISOString(),
    }),
    saveStoreGuard: (candidateStore) => {
      if (
        failOnPendingApprovalSave &&
        candidateStore.workPlans?.some((p) => p.status === 'PENDING_APPROVAL')
      ) {
        throw new Error('디스크 쓰기 권한 오류');
      }
    },
  });

  await engine.refreshConnectorProbes();
  const created = await engine.upsertWorkPlan({
    title: '원본 제목',
    content: '원본 본문',
    status: 'SAVED',
  });

  failOnPendingApprovalSave = true;
  const res = await engine.requestWorkPlanRevision({
    planId: created.id,
    revisionRequest: '본문을 개선해 주세요.',
  });

  assert.equal(res.ok, false);
  assert.equal(res.errorCode, 'STORAGE_SAVE_ERROR');
  assert.ok(res.error?.includes('디스크 쓰기 권한 오류'));

  // In-memory state must stay ON_HOLD with original content (never falsely PENDING_APPROVAL)
  const inMemory = engine.getStore().workPlans?.find((p) => p.id === created.id);
  assert.equal(inMemory?.status, 'ON_HOLD');
  assert.equal(inMemory?.title, '원본 제목');
  assert.equal(inMemory?.content, '원본 본문');
  assert.ok(inMemory?.lastRevisionError?.includes('디스크 쓰기 권한 오류'));

  // Persisted storage must also still be ON_HOLD (not PENDING_APPROVAL)
  const persisted = await storage.load();
  const persistedPlan = persisted.workPlans?.find((p) => p.id === created.id);
  assert.equal(persistedPlan?.status, 'ON_HOLD');
  assert.equal(persistedPlan?.content, '원본 본문');
});

test('WorkPlan [8]: GPT 미연결 또는 빈 수정 요청 시 기존 내용 유지 및 보류/오류 처리 검증', async () => {
  const { engine, executedRequests } = createWorkPlanTestHarness({
    gptConnectionStatus: '미연결',
  });
  await engine.refreshConnectorProbes();

  const created = await engine.upsertWorkPlan({
    title: '미연결 테스트 계획서',
    content: '원본 내용',
    status: 'SAVED',
  });

  // Empty revision request does not change status or content
  const emptyRes = await engine.requestWorkPlanRevision({
    planId: created.id,
    revisionRequest: '   ',
  });
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.errorCode, 'EMPTY_REVISION_REQUEST');
  assert.equal(engine.getStore().workPlans?.[0]?.status, 'SAVED');
  assert.equal(executedRequests.length, 0);

  // Disconnected GPT transitions to ON_HOLD and keeps ON_HOLD with clear error
  const disconnectedRes = await engine.requestWorkPlanRevision({
    planId: created.id,
    revisionRequest: '항목을 보강해 주세요.',
  });
  assert.equal(disconnectedRes.ok, false);
  assert.equal(disconnectedRes.errorCode, 'NOT_CONNECTED');
  assert.equal(engine.getStore().workPlans?.[0]?.status, 'ON_HOLD');
  assert.equal(engine.getStore().workPlans?.[0]?.content, '원본 내용');
  assert.ok(disconnectedRes.error?.includes('미연결'));
});

