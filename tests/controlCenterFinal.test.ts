import assert from 'node:assert/strict';
import test from 'node:test';
import { getConnectionTone } from '../src/modules/controlCenter/components/controlCenterAssets.ts';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import {
  EXTERNAL_ACCESS_DESCRIPTORS,
  WORK_PERMISSION_DESCRIPTORS,
  buildGuidelineInjectionContract,
  buildReferenceIndexCatalog,
  canCodingAgentStartWork,
  canRankHoldCommandAuthority,
  checkCommandAuthorityForAssignment,
  clampLayoutPreferences,
  createDefaultCodingTeamLock,
  getReferenceDocumentBody,
  normalizeRank,
  resolveCommandAuthority,
} from '../src/modules/controlCenter/engine/governancePolicy.ts';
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
      remainingQuotaLabel: '미연동 (조회 불가)',
      resetTimeLabel: '미연동 (조회 불가)',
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

function createFinalHarness(seedStore?: SharedControlStore) {
  let persisted: SharedControlStore | null = seedStore ?? null;
  const executedRequests: ExecuteConnectorRequest[] = [];

  const probes: Record<AIServiceId, ConnectorProbeResult> = {
    gpt: makeProbe('gpt'),
    gemini: makeProbe('gemini'),
    claude: makeProbe('claude'),
    antigravity: makeProbe('antigravity'),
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

test('Final [1]: 패널 크기·접기 레이아웃 설정 클램핑 및 저장·복원', async () => {
  const { engine, storage } = createFinalHarness();

  const clamped = clampLayoutPreferences({
    leftWidth: 9999,
    rightWidth: 10,
    leftCollapsed: true,
    rightCollapsed: false,
  });
  assert.equal(clamped.leftWidth, 380);
  assert.equal(clamped.rightWidth, 240);
  assert.equal(clamped.leftCollapsed, true);

  await engine.updateLayoutPreferences({
    leftWidth: 270,
    rightWidth: 330,
    leftCollapsed: true,
  });

  const reloaded = await storage.load();
  assert.equal(reloaded.layoutPreferences?.leftWidth, 270);
  assert.equal(reloaded.layoutPreferences?.rightWidth, 330);
  assert.equal(reloaded.layoutPreferences?.leftCollapsed, true);
  assert.equal(reloaded.layoutPreferences?.rightCollapsed, false);
});

test('Final [2]: 캐릭터 프로필 연결 상태 점(연결=초록, 미연결=검은색) 및 레거시 데이터 무손실 로드', async () => {
  assert.match(getConnectionTone('연결됨').profileDot, /bg-emerald-400/);
  assert.match(getConnectionTone('미연결').profileDot, /bg-\[#09090d\]/);

  const legacyStore: SharedControlStore = {
    version: 1,
    lastSavedAt: '2026-01-01T00:00:00.000Z',
    agents: [
      {
        id: 'gpt',
        name: 'GPT',
        department: 'general_chat',
        rank: '부장',
        isCentralLead: true,
        responsibilities: ['총괄'],
        connectionStatus: '미연결',
        workStatus: '근무 중',
        currentTaskId: null,
        activeChannel: null,
      },
      {
        id: 'antigravity',
        name: 'Antigravity',
        department: 'development',
        rank: '신입',
        isCentralLead: false,
        responsibilities: ['보조'],
        connectionStatus: '미연결',
        workStatus: '근무 중',
        currentTaskId: null,
        activeChannel: null,
      },
    ],
    commands: [],
    tasks: [],
    assignments: [],
    messages: [],
    errors: [],
    savedDeliverables: [
      {
        id: 'legacy-del-1',
        taskId: 'legacy-task-1',
        title: '기존 아카이브',
        agentIds: ['gpt'],
        kind: 'final_report',
        content: '기존 결과물 보호 확인',
        savedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  };

  const { storage } = createFinalHarness(legacyStore);
  const loaded = await storage.load();

  assert.equal(loaded.savedDeliverables?.length, 1);
  assert.equal(loaded.savedDeliverables?.[0]?.title, '기존 아카이브');
  assert.equal(
    loaded.agents.find((a) => a.id === 'antigravity')?.rank,
    '신입사원'
  );
  assert.equal(
    loaded.agents.find((a) => a.id === 'gpt')?.hasCommandAuthority,
    true
  );
  assert.ok(loaded.unifiedGuidelines);
  assert.ok(loaded.layoutPreferences);
  assert.ok(loaded.agentSettingsById?.gpt);
  assert.ok(loaded.personalGuidelinesById?.gpt);
});

test('Final [3]: 통합 지침서 관리자 전용 저장·버전 증가 및 기록 초기화 시 보존', async () => {
  const { engine, storage } = createFinalHarness();

  await engine.saveUnifiedGuidelines(
    '1. 모든 응답은 근거를 명시한다.\n2. 코딩팀은 순차 작업한다.'
  );
  assert.equal(engine.getStore().unifiedGuidelines?.version, 2);
  assert.equal(engine.getStore().unifiedGuidelines?.updatedBy, '관리자');

  // Same content save should not bump version unnecessarily
  await engine.saveUnifiedGuidelines(
    '1. 모든 응답은 근거를 명시한다.\n2. 코딩팀은 순차 작업한다.'
  );
  assert.equal(engine.getStore().unifiedGuidelines?.version, 2);

  await engine.resetAllRecords();
  const afterReset = await storage.load();
  assert.equal(afterReset.unifiedGuidelines?.version, 2);
  assert.match(afterReset.unifiedGuidelines?.content ?? '', /코딩팀은 순차 작업/);
});

test('Final [4]: 통합 자료실 프로젝트/문서 CRUD 및 색인(목록) vs 개별 본문 선택 조회 분리', async () => {
  const { engine } = createFinalHarness();

  const project = await engine.upsertReferenceProject({
    name: 'CyberRabbit OS Core',
    summary: '사이버래빗 OS 핵심 아키텍처와 연동 규격 문서 모음.',
  });
  assert.ok(project);

  const doc = await engine.upsertReferenceDocument({
    projectId: project!.id,
    title: 'architecture-spec',
    format: 'md',
    content:
      '# 아키텍처 본문\n매우 긴 상세 설계 문서 내용 (매 요청 자동 주입 금지)',
  });
  assert.ok(doc);
  assert.equal(doc?.format, 'md');

  const projects = engine.getStore().referenceLibrary ?? [];
  // All staff receive ONLY project names & document titles (NO body content)
  const catalog = buildReferenceIndexCatalog(projects);
  assert.equal(catalog.length, 1);
  assert.equal(catalog[0].projectName, 'CyberRabbit OS Core');
  assert.equal(catalog[0].documents.length, 1);
  assert.equal(catalog[0].documents[0].title, 'architecture-spec');
  assert.equal('content' in catalog[0].documents[0], false);

  // Full body is retrieved ONLY when explicitly requested
  const loadedDoc = getReferenceDocumentBody(projects, project!.id, doc!.id);
  assert.ok(loadedDoc);
  assert.match(loadedDoc!.content, /매우 긴 상세 설계 문서/);

  // Guideline injection contract references ONLY the catalog (never raw body text)
  const contract = buildGuidelineInjectionContract({
    unifiedGuidelines: engine.getStore().unifiedGuidelines,
    personalGuideline: engine.getStore().personalGuidelinesById?.gpt,
    referenceIndex: catalog,
  });
  assert.equal(contract.referenceProjectCount, 1);
  assert.equal(
    JSON.stringify(contract).includes('매우 긴 상세 설계 문서'),
    false
  );

  await engine.deleteReferenceDocument(project!.id, doc!.id);
  assert.equal(engine.getStore().referenceLibrary?.[0]?.documents.length, 0);

  await engine.deleteReferenceProject(project!.id);
  assert.equal(engine.getStore().referenceLibrary?.length, 0);
});

test('Final [5]: 직원별 세부 설정·개인 지침서 저장 및 실제 지원 여부 vs 관리자 허용 권한 분리', async () => {
  const { engine, storage } = createFinalHarness();

  await engine.updateAgentDetailedConfig({
    agentId: 'claude',
    rank: '팀장',
    responsibilities: ['핵심 코딩', '테스트 검증'],
    settings: {
      workPermissions: {
        webSearch: false,
        imageGeneration: false,
        coding: true,
        programExecution: true,
        fileRead: true,
        fileWrite: true,
        agentCollaboration: true,
        noSmallTalk: true,
      },
      externalAccess: {
        github: true,
        googleDrive: false,
        driveC: false,
        driveD: true,
      },
    },
    personalGuideline: {
      assignedWork: '프론트엔드 및 타입 안정성 검증',
      personalRole: '코딩팀 순차 작업 1번 주자',
      workRules: '작업 완료 후 10개 항목 작업일지 작성 필수',
    },
  });

  const reloaded = await storage.load();
  const claudeSettings = reloaded.agentSettingsById?.claude;
  const claudePersonal = reloaded.personalGuidelinesById?.claude;
  assert.equal(claudeSettings?.workPermissions.noSmallTalk, true);
  assert.equal(claudeSettings?.externalAccess.github, true);
  assert.equal(claudeSettings?.externalAccess.driveD, true);
  assert.equal(claudePersonal?.assignedWork, '프론트엔드 및 타입 안정성 검증');
  assert.equal(claudePersonal?.personalRole, '코딩팀 순차 작업 1번 주자');

  // Actual runtime support descriptors reflect integrated vs unintegrated capabilities
  const githubDesc = EXTERNAL_ACCESS_DESCRIPTORS.find((d) => d.key === 'github');
  const googleDriveDesc = EXTERNAL_ACCESS_DESCRIPTORS.find((d) => d.key === 'googleDrive');
  const codingDesc = WORK_PERMISSION_DESCRIPTORS.find((d) => d.key === 'coding');
  const imageGenDesc = WORK_PERMISSION_DESCRIPTORS.find((d) => d.key === 'imageGeneration');
  assert.equal(githubDesc?.actualSupport, 'integrated');
  assert.equal(githubDesc?.actualSupportLabel, '연결됨');
  assert.equal(googleDriveDesc?.actualSupport, 'integrated');
  assert.equal(codingDesc?.actualSupport, 'integrated');
  assert.equal(imageGenDesc?.actualSupport, 'integrated');
  assert.equal(imageGenDesc?.actualSupportLabel, '연결됨');
});

test('Final [6]: 직급 체계(관리자>부장>팀장>일반사원>신입사원) 및 명령권 분리 검증', async () => {
  const { engine } = createFinalHarness();
  await engine.refreshConnectorProbes();

  assert.equal(normalizeRank('신입'), '신입사원');
  assert.equal(canRankHoldCommandAuthority('부장'), true);
  assert.equal(canRankHoldCommandAuthority('팀장'), false);
  assert.equal(canRankHoldCommandAuthority('일반사원'), false);
  assert.equal(canRankHoldCommandAuthority('신입사원'), false);

  const agents = engine.getStore().agents;
  const gpt = agents.find((a) => a.id === 'gpt')!;
  const gemini = agents.find((a) => a.id === 'gemini')!;
  assert.equal(resolveCommandAuthority(gpt), true);
  assert.equal(resolveCommandAuthority(gemini), false);

  assert.equal(
    checkCommandAuthorityForAssignment({ actorId: 'USER', agents }).allowed,
    true
  );
  assert.equal(
    checkCommandAuthorityForAssignment({ actorId: 'gpt', agents }).allowed,
    true
  );
  assert.equal(
    checkCommandAuthorityForAssignment({ actorId: 'gemini', agents }).allowed,
    false
  );

  // Create a work order, then verify non-command agent cannot order a handoff
  await engine.dispatchCommand({
    commandText: '명령권 테스트 업무',
    targetMode: 'individual',
    targetAiId: 'gemini',
    chatMode: 'work_order',
    userApprovedExecution: true,
  });
  const taskId = engine.getStore().tasks[0].id;

  await assert.rejects(
    () =>
      engine.addHandoffRecord({
        taskId,
        fromAgentId: 'gemini',
        toAgentId: 'claude',
        orderedBy: 'gemini',
        summary: '임의 인수인계 시도',
        nextAction: '넘김',
      }),
    /명령권/
  );

  // GPT(부장) CAN order a handoff
  const handoff = await engine.addHandoffRecord({
    taskId,
    fromAgentId: 'gemini',
    toAgentId: 'claude',
    orderedBy: 'gpt',
    reason: '기획 완료 후 코딩팀 이관',
    summary: '요구사항 확정 완료',
    nextAction: '코딩 구현 진행',
    acknowledgedByNextAgent: true,
  });
  assert.equal(handoff?.orderedBy, 'gpt');
  assert.equal(handoff?.acknowledgedByNextAgent, true);
});

test('Final [7]: 코딩팀 순차 작업(동시 실행 방지), 이전 작업일지 확인 게이트, 잡담 금지 규칙', async () => {
  const { engine, executedRequests } = createFinalHarness();
  await engine.refreshConnectorProbes();

  // Enable noSmallTalk for claude -> chat mode must emit BLOCKED and NOT execute connector
  await engine.updateAgentDetailedConfig({
    agentId: 'claude',
    settings: {
      workPermissions: {
        ...engine.getStore().agentSettingsById!.claude!.workPermissions,
        noSmallTalk: true,
      },
    },
  });

  await engine.dispatchCommand({
    commandText: '안녕 코덱스 잡담하자',
    targetMode: 'individual',
    targetAiId: 'claude',
    chatMode: 'chat',
    userApprovedExecution: true,
  });
  assert.equal(executedRequests.length, 0);
  assert.equal(
    engine
      .getStore()
      .messages.some(
        (m) => m.messageType === 'BLOCKED' && m.content.includes('잡담 금지')
      ),
    true
  );

  // Coding team work order 1: Claude acquires sequential lock
  await engine.dispatchCommand({
    commandText: '로그인 모듈 타입 정리',
    targetMode: 'individual',
    targetAiId: 'claude',
    chatMode: 'work_order',
    userApprovedExecution: true,
  });
  const task1 = engine.getStore().tasks[0];
  assert.equal(engine.getStore().codingTeamLock?.activeAgentId, 'claude');
  assert.equal(executedRequests.length, 1);

  // While Claude holds lock, Antigravity MUST be blocked from concurrent coding execution
  await engine.dispatchCommand({
    commandText: '동시 코드 수정 시도',
    targetMode: 'individual',
    targetAiId: 'antigravity',
    chatMode: 'work_order',
    userApprovedExecution: true,
  });
  // Connector must NOT have been called for Antigravity
  assert.equal(executedRequests.length, 1);
  assert.equal(
    engine
      .getStore()
      .messages.some(
        (m) =>
          m.fromId === 'antigravity' &&
          m.messageType === 'BLOCKED' &&
          m.content.includes('동시 작업이 금지')
      ),
    true
  );

  // Releasing lock without a prior work log still blocks Antigravity on the same task
  await engine.releaseCodingTeamLock();
  const gateCheck = canCodingAgentStartWork({
    agents: engine.getStore().agents,
    codingTeamLock:
      engine.getStore().codingTeamLock ?? createDefaultCodingTeamLock(),
    agentId: 'antigravity',
    taskId: task1.id,
    workLogs: engine.getStore().workLogs ?? [],
  });
  assert.equal(gateCheck.allowed, false);
  assert.match(gateCheck.reason ?? '', /작업일지/);

  // Record 10-field work log for Claude -> satisfies prior work log gate for Antigravity
  const wl = await engine.addWorkLog({
    taskId: task1.id,
    agentIds: ['claude'],
    receivedInstruction: '로그인 모듈 타입 정리',
    workSummary: '타입 인터페이스 정리 및 strict 검증 완료',
    modifiedFiles: ['src/modules/controlCenter/types/controlCenter.ts'],
    testVerificationResult: 'node --test 통과',
    unresolvedErrors: '',
    handoffNoteForNextAgent: 'UI 바인딩 후속 확인 필요',
    artifactPath: 'src/modules/controlCenter/types/controlCenter.ts',
    sourceVersion: 'v1.0.3-rc1',
  });
  assert.equal(wl?.receivedInstruction, '로그인 모듈 타입 정리');
  assert.equal(wl?.sourceVersion, 'v1.0.3-rc1');

  const gateAfterLog = canCodingAgentStartWork({
    agents: engine.getStore().agents,
    codingTeamLock:
      engine.getStore().codingTeamLock ?? createDefaultCodingTeamLock(),
    agentId: 'antigravity',
    taskId: task1.id,
    workLogs: engine.getStore().workLogs ?? [],
  });
  assert.equal(gateAfterLog.allowed, true);

  // Now Antigravity can start sequentially on follow-up work
  await engine.dispatchCommand({
    commandText: '후속 UI 바인딩 작업',
    targetMode: 'individual',
    targetAiId: 'antigravity',
    chatMode: 'work_order',
    linkedTaskId: task1.id,
    userApprovedExecution: true,
  });
  assert.equal(engine.getStore().codingTeamLock?.activeAgentId, 'antigravity');
  assert.equal(executedRequests.length, 2);
});
