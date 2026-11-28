import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEPARTMENT_DISPLAY_NAMES,
  formatRecipientLabel,
  getWorkPlanStatusMeta,
} from '../src/modules/controlCenter/components/controlCenterAssets.ts';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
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
  SharedControlStore,
} from '../src/modules/controlCenter/types/controlCenter.ts';

function makeProbe(serviceId: AIServiceId): ConnectorProbeResult {
  return {
    serviceId,
    connectionStatus: '연결됨',
    activeChannel: `channel:${serviceId}`,
    officialMethods: [],
    subscriptionSupportNote: 'test',
    requiresPaidApproval: false,
    reason: 'connected',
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

function createWorkPlanTestHarness(seedStore?: SharedControlStore) {
  let persisted: SharedControlStore | null = seedStore ?? null;
  const executedRequests: ExecuteConnectorRequest[] = [];

  const probes: Record<AIServiceId, ConnectorProbeResult> = {
    gpt: makeProbe('gpt'),
    gemini: makeProbe('gemini'),
    codex: makeProbe('codex'),
    antigravity: makeProbe('antigravity'),
    gemini_work: makeProbe('gemini_work'),
  };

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

  return { engine, storage, executedRequests };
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

  // Permanent deletion removes entry
  await engine.deleteWorkPlan(created.id);
  assert.equal(engine.getStore().workPlans?.length, 0);
});

test('WorkPlan [2]: 기존 저장소(workPlans 미포함) 로드 호환성 및 resetAllRecords 보존', async () => {
  const legacyStore = createInitialStore();
  delete legacyStore.workPlans;

  const { engine, storage } = createWorkPlanTestHarness(legacyStore);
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
