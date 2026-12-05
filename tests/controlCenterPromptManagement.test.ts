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
    claude: makeProbe('claude'),
    antigravity: makeProbe('antigravity'),
    aider: makeProbe('aider'),
    gemini_work: makeProbe('gemini_work'),
    claude: makeProbe('claude'),
    cezar: makeProbe('cezar'),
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

test('Prompt Management [4]: general chat forwards saved prompts to GPT, Gemini and Gemini Work, including edits in the same session', async () => {
  const { engine, executedRequests, storage } = createPromptTestHarness();
  await engine.refreshConnectorProbes();
  await engine.saveUnifiedGuidelines('CENTRAL_V1');
  await engine.saveTeamPrompt('unified', 'SHARED_V1');
  await engine.saveTeamPrompt('general', 'GENERAL_V1');
  await engine.saveTeamPrompt('coding', 'CODING_ONLY');
  for (const id of ['gpt', 'gemini', 'gemini_work'] as AIServiceId[]) {
    await engine.updateAgentDetailedConfig({
      agentId: id,
      personalGuideline: {
        assignedWork: `ASSIGNED_${id}`,
        personalRole: `ROLE_${id}`,
        workRules: `RULES_${id}`,
        content: `PERSONAL_${id}`,
      },
    });
    await engine.dispatchCommand({
      commandText: `message_${id}`,
      chatMode: 'chat',
      targetMode: 'individual',
      targetAiId: id,
      userApprovedExecution: true,
    });
  }
  assert.equal(executedRequests.length, 3);
  for (const request of executedRequests) {
    const instruction = request.systemInstruction ?? '';
    const agent = engine.getStore().agents.find((a) => a.id === request.serviceId);
    for (const marker of [
      'CENTRAL_V1', 'SHARED_V1', 'GENERAL_V1',
      `ASSIGNED_${request.serviceId}`,
      `ROLE_${request.serviceId}`,
      `RULES_${request.serviceId}`,
      `PERSONAL_${request.serviceId}`,
      agent?.rank ?? '',
    ]) {
      assert.ok(instruction.includes(marker), `${request.serviceId} missing ${marker}`);
    }
    assert.equal(instruction.includes('CODING_ONLY'), false);
  }
  const saved = await storage.load();
  assert.equal(saved.teamPrompts?.general?.content, 'GENERAL_V1');

  await engine.saveTeamPrompt('general', 'GENERAL_V2');
  await engine.saveUnifiedGuidelines('CENTRAL_V2');
  await engine.dispatchCommand({
    commandText: 'message_after_edit',
    chatMode: 'chat',
    targetMode: 'individual',
    targetAiId: 'gpt',
    userApprovedExecution: true,
  });
  const latest = executedRequests.at(-1)?.systemInstruction ?? '';
  assert.ok(latest.includes('GENERAL_V2'));
  assert.ok(latest.includes('CENTRAL_V2'));
  assert.ok(latest.includes('PERSONAL_gpt'));
  assert.equal(latest.includes('GENERAL_V1'), false);
  assert.equal(latest.includes('CENTRAL_V1'), false);
});

test('Prompt Management [5]: a failed disk save cannot report a saved general prompt', async () => {
  const { engine, bridge } = createPromptTestHarness();
  bridge.saveStore = async () => { throw new Error('disk unavailable'); };
  await assert.rejects(engine.saveTeamPrompt('general', 'UNSAVED_GENERAL'), /disk unavailable/);
  assert.equal(engine.getStore().teamPrompts?.general?.content, '');
});
