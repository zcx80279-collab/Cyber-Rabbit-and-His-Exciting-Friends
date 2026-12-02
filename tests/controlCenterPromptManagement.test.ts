import assert from 'node:assert/strict';
import test from 'node:test';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import { hydrateTeamPromptsMap } from '../src/modules/controlCenter/engine/governancePolicy.ts';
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

function createPromptTestHarness(seedStore?: SharedControlStore) {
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
      persisted = JSON.parse(JSON.stringify({
        ...s,
        lastSavedAt: new Date().toISOString(),
      })) as SharedControlStore;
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

  return { engine, storage, bridge, executedRequests };
}

test('개별 성격 프롬프트를 저장하고 다시 불러오면 직원별 본문이 유지된다', async () => {
  const { engine, storage } = createPromptTestHarness();
  await engine.updateAgentDetailedConfig({
    agentId: 'gpt',
    personalGuideline: { content: '차차에게 친근하고 명료하게 답한다.' },
  });
  await engine.updateAgentDetailedConfig({
    agentId: 'gemini',
    personalGuideline: { content: '차분하게 답한다.' },
  });
  assert.equal(engine.getStore().personalGuidelinesById?.gpt?.content, '차차에게 친근하고 명료하게 답한다.');
  const reloaded = await storage.load();
  assert.equal(reloaded.personalGuidelinesById?.gpt?.content, '차차에게 친근하고 명료하게 답한다.');
  assert.equal(reloaded.personalGuidelinesById?.gemini?.content, '차분하게 답한다.');
  await engine.updateAgentDetailedConfig({ agentId: 'gpt', personalGuideline: { content: '' } });
  assert.equal((await storage.load()).personalGuidelinesById?.gpt?.content, '');
});


test('Prompt Management [1]: 중앙·일반팀·코딩팀·통합팀 프롬프트 독립 저장 및 상호 비간섭', async () => {
  const { engine, storage } = createPromptTestHarness();

  await engine.saveUnifiedGuidelines('중앙 공통 프롬프트 내용');
  await engine.saveTeamPrompt('general', '일반팀 프롬프트 내용');
  await engine.saveTeamPrompt('coding', '코딩팀 프롬프트 내용');
  await engine.saveTeamPrompt('unified', '통합팀 프롬프트 내용');

  // Re-saving same content should not bump version unnecessarily
  await engine.saveTeamPrompt('coding', '코딩팀 프롬프트 내용');

  const store = engine.getStore();
  assert.equal(store.unifiedGuidelines?.content, '중앙 공통 프롬프트 내용');
  assert.equal(store.unifiedGuidelines?.version, 2);

  assert.equal(store.teamPrompts?.general?.content, '일반팀 프롬프트 내용');
  assert.equal(store.teamPrompts?.general?.version, 1);

  assert.equal(store.teamPrompts?.coding?.content, '코딩팀 프롬프트 내용');
  assert.equal(store.teamPrompts?.coding?.version, 1);

  assert.equal(store.teamPrompts?.unified?.content, '통합팀 프롬프트 내용');
  assert.equal(store.teamPrompts?.unified?.version, 1);

  // Updating one team prompt must leave central and other team prompts untouched
  await engine.saveTeamPrompt('general', '일반팀 프롬프트 수정본\n긴 내용 테스트');
  const updated = engine.getStore();
  assert.equal(updated.teamPrompts?.general?.version, 2);
  assert.equal(updated.teamPrompts?.coding?.content, '코딩팀 프롬프트 내용');
  assert.equal(updated.teamPrompts?.unified?.content, '통합팀 프롬프트 내용');
  assert.equal(updated.unifiedGuidelines?.content, '중앙 공통 프롬프트 내용');

  // Persisted store survives reload (simulated restart)
  const reloaded = await storage.load();
  assert.equal(reloaded.unifiedGuidelines?.content, '중앙 공통 프롬프트 내용');
  assert.equal(reloaded.teamPrompts?.general?.content, '일반팀 프롬프트 수정본\n긴 내용 테스트');
  assert.equal(reloaded.teamPrompts?.coding?.content, '코딩팀 프롬프트 내용');
  assert.equal(reloaded.teamPrompts?.unified?.content, '통합팀 프롬프트 내용');
});

test('Prompt Management [2]: 기존 저장소(중앙 프롬프트만 존재) 로드 시 기존 데이터 유지 및 팀 프롬프트 기본 보완', async () => {
  const legacyStore = createInitialStore();
  legacyStore.unifiedGuidelines = {
    content: '기존 운영 중인 중앙 지침',
    version: 5,
    updatedAt: '2026-10-01T00:00:00.000Z',
    updatedBy: '관리자',
  };
  delete legacyStore.teamPrompts;

  const { storage } = createPromptTestHarness(legacyStore);
  const loaded = await storage.load();

  assert.equal(loaded.unifiedGuidelines?.content, '기존 운영 중인 중앙 지침');
  assert.equal(loaded.unifiedGuidelines?.version, 5);

  const hydrated = hydrateTeamPromptsMap(loaded.teamPrompts);
  assert.equal(hydrated.general.content, '');
  assert.equal(hydrated.general.version, 0);
  assert.equal(hydrated.coding.content, '');
  assert.equal(hydrated.unified.content, '');
});

test('Prompt Management [3]: 기록 초기화(resetAllRecords) 시 4개 프롬프트 모두 보존', async () => {
  const { engine, storage } = createPromptTestHarness();

  await engine.saveUnifiedGuidelines('보존될 중앙 프롬프트');
  await engine.saveTeamPrompt('general', '보존될 일반팀 프롬프트');
  await engine.saveTeamPrompt('coding', '보존될 코딩팀 프롬프트');
  await engine.saveTeamPrompt('unified', '보존될 통합팀 프롬프트');

  await engine.resetAllRecords();

  const afterReset = await storage.load();
  assert.equal(afterReset.unifiedGuidelines?.content, '보존될 중앙 프롬프트');
  assert.equal(afterReset.teamPrompts?.general?.content, '보존될 일반팀 프롬프트');
  assert.equal(afterReset.teamPrompts?.coding?.content, '보존될 코딩팀 프롬프트');
  assert.equal(afterReset.teamPrompts?.unified?.content, '보존될 통합팀 프롬프트');
});

test('Prompt Management [4]: 팀 프롬프트 저장 후에도 AI 실행 시 자동 전달 및 조합을 수행하지 않음', async () => {
  const { engine, executedRequests } = createPromptTestHarness();
  await engine.refreshConnectorProbes();

  await engine.saveUnifiedGuidelines('CENTRAL_SECRET_MARKER');
  await engine.saveTeamPrompt('general', 'GENERAL_TEAM_SECRET_MARKER');
  await engine.saveTeamPrompt('coding', 'CODING_TEAM_SECRET_MARKER');
  await engine.saveTeamPrompt('unified', 'UNIFIED_TEAM_SECRET_MARKER');

  await engine.dispatchCommand({
    commandText: '안녕하세요',
    chatMode: 'chat',
    targetMode: 'individual',
    targetAiId: 'gpt',
    userApprovedExecution: true,
  });

  assert.equal(executedRequests.length, 1);
  const sent = executedRequests[0];
  const combinedText = `${sent.prompt}\n${sent.systemInstruction ?? ''}`;
  assert.equal(combinedText.includes('CENTRAL_SECRET_MARKER'), false);
  assert.equal(combinedText.includes('GENERAL_TEAM_SECRET_MARKER'), false);
  assert.equal(combinedText.includes('CODING_TEAM_SECRET_MARKER'), false);
  assert.equal(combinedText.includes('UNIFIED_TEAM_SECRET_MARKER'), false);
});
