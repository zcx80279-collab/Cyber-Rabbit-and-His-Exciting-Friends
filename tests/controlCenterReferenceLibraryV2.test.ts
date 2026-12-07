import assert from 'node:assert/strict';
import test from 'node:test';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import {
  STORAGE_VAULT_DEFINITIONS,
  buildReferenceIndexCatalog,
  createDefaultStorageVaultRegistry,
  getProjectLinkedWorkPlans,
  hydrateReferenceProject,
  hydrateStorageVaultRegistry,
  resolveProjectStorageEntry,
  resolveStorageVaultPath,
} from '../src/modules/controlCenter/engine/governancePolicy.ts';
import {
  createInitialStore,
  createSharedRepository,
  type SharedStorageProvider,
} from '../src/modules/controlCenter/storage/sharedRepository.ts';
import type {
  AIServiceId,
  SharedControlStore,
} from '../src/modules/controlCenter/types/controlCenter.ts';
import type { RuntimeBridge } from '../src/modules/controlCenter/runtime/runtimeBridge.ts';

function createMemoryStorage(initial?: SharedControlStore): {
  storage: SharedStorageProvider;
  getSaved: () => SharedControlStore;
} {
  let state = initial ?? createInitialStore();
  return {
    storage: {
      async load() {
        return structuredClone(state);
      },
      async save(next: SharedControlStore) {
        state = structuredClone(next);
        return structuredClone(state);
      },
    },
    getSaved: () => state,
  };
}

function createConnectedBridge(
  onExecute?: (req: {
    serviceId: AIServiceId;
    prompt: string;
    systemInstruction: string;
  }) => string
): { bridge: RuntimeBridge; getExecuteCount: () => number } {
  let executeCount = 0;
  const makeProbe = (serviceId: AIServiceId) => ({
    serviceId,
    checkedAt: new Date().toISOString(),
    connectionStatus: '연결됨' as const,
    availableChannels: ['backend_api_key' as const],
    activeChannel: 'backend_api_key' as const,
    reason: '테스트 연결됨',
    quota: {
      limitKnown: false,
      remainingEstimate: null,
      isExhausted: false,
      sessionCallCount: 0,
    },
  });

  const bridge: RuntimeBridge = {
    isDesktop: () => true,
    async getRuntimeInfo() {
      return {
        runtimeKind: 'electron-desktop',
        platform: 'win32',
        hasBackendProxy: true,
        localStorePath: null,
        availableAdapters: [],
      };
    },
    async probeConnectors() {
      return {
        connectors: {
          gpt: makeProbe('gpt'),
          gemini: makeProbe('gemini'),
          claude: makeProbe('claude'),
          antigravity: makeProbe('antigravity'),
          gemini_work: makeProbe('gemini_work'),
        },
        probedAt: new Date().toISOString(),
      };
    },
    async executeConnector(req) {
      executeCount += 1;
      const text = onExecute
        ? onExecute({
            serviceId: req.serviceId,
            prompt: req.prompt,
            systemInstruction: req.systemInstruction ?? '',
          })
        : '테스트 응답';
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: 'backend_api_key',
        text,
        executedAt: new Date().toISOString(),
      };
    },
    async loadStore() {
      return null;
    },
    async saveStore(store) {
      return store;
    },
    async clearStore() {},
    async signInGpt() {},
    async signOutGpt() {},
    async resumeGptAfterLimit() {},
    async checkGeminiQuota() {
      return { ok: true, exhausted: false, message: 'ok' };
    },
    async resumeGeminiAfterLimit() {},
  };

  return { bridge, getExecuteCount: () => executeCount };
}

test('ReferenceLibrary V2: defines exact 8 vaults in order with 중앙 데이터베이스 and null defaults', () => {
  assert.deepEqual(
    STORAGE_VAULT_DEFINITIONS.map((v) => ({
      order: v.order,
      kind: v.kind,
      label: v.label,
    })),
    [
      { order: 1, kind: 'backup', label: '백업' },
      { order: 2, kind: 'project_hub', label: '프로젝트 모음실' },
      { order: 3, kind: 'central_db', label: '중앙 데이터베이스' },
      { order: 4, kind: 'plan_room', label: '계획소' },
      { order: 5, kind: 'work_reports', label: '작업완료보고서' },
      { order: 6, kind: 'handoff', label: '인수인계' },
      { order: 7, kind: 'progress_reports', label: '보고서' },
      { order: 8, kind: 'review', label: '검수' },
    ]
  );

  // Ensure old label 공용자료실 is replaced
  assert.equal(
    STORAGE_VAULT_DEFINITIONS.some((v) => v.label.includes('공용자료실')),
    false
  );

  // Default store MUST NOT set arbitrary default paths
  const defaults = createDefaultStorageVaultRegistry();
  const initialStore = createInitialStore();
  for (const def of STORAGE_VAULT_DEFINITIONS) {
    assert.equal(defaults[def.kind].driveD, null);
    assert.equal(defaults[def.kind].driveG, null);
    assert.equal(
      resolveStorageVaultPath(initialStore.storageVaults, def.kind, 'driveD'),
      null
    );
    assert.equal(
      resolveStorageVaultPath(initialStore.storageVaults, def.kind, 'driveG'),
      null
    );
  }
});

test('ReferenceLibrary V2: D-drive and G-drive vaults save independently, persist across reload, and survive resetAllRecords', async () => {
  const { storage } = createMemoryStorage();
  const { bridge, getExecuteCount } = createConnectedBridge();

  const engine1 = new CentralControlEngine({
    initialStore: await storage.load(),
    storage,
    bridge,
    onStoreChange: () => {},
  });

  // Save D and G simultaneously and independently
  await engine1.saveStorageVaultPaths([
    { kind: 'backup', drive: 'driveD', path: 'D:\\CyberRabbit\\Backup' },
    { kind: 'backup', drive: 'driveG', path: 'G:\\Backup\\CyberRabbit' },
    { kind: 'central_db', drive: 'driveD', path: 'D:\\CyberRabbit\\CentralDB' },
    { kind: 'plan_room', drive: 'driveG', path: 'G:\\Backup\\PlanRoom' },
  ]);

  assert.equal(
    resolveStorageVaultPath(engine1.getStore().storageVaults, 'backup', 'driveD'),
    'D:\\CyberRabbit\\Backup'
  );
  assert.equal(
    resolveStorageVaultPath(engine1.getStore().storageVaults, 'backup', 'driveG'),
    'G:\\Backup\\CyberRabbit'
  );
  assert.equal(
    resolveStorageVaultPath(engine1.getStore().storageVaults, 'central_db', 'driveD'),
    'D:\\CyberRabbit\\CentralDB'
  );
  // G-drive central_db remains unset (independent from D-drive)
  assert.equal(
    resolveStorageVaultPath(engine1.getStore().storageVaults, 'central_db', 'driveG'),
    null
  );
  // D-drive plan_room remains unset (independent from G-drive)
  assert.equal(
    resolveStorageVaultPath(engine1.getStore().storageVaults, 'plan_room', 'driveD'),
    null
  );
  assert.equal(
    resolveStorageVaultPath(engine1.getStore().storageVaults, 'plan_room', 'driveG'),
    'G:\\Backup\\PlanRoom'
  );

  // Update D-drive path without affecting G-drive, and clear G-drive plan_room
  await engine1.saveStorageVaultPaths([
    { kind: 'backup', drive: 'driveD', path: 'D:\\CyberRabbit\\Backup_V2' },
    { kind: 'plan_room', drive: 'driveG', path: null },
  ]);
  assert.equal(
    resolveStorageVaultPath(engine1.getStore().storageVaults, 'backup', 'driveD'),
    'D:\\CyberRabbit\\Backup_V2'
  );
  assert.equal(
    resolveStorageVaultPath(engine1.getStore().storageVaults, 'backup', 'driveG'),
    'G:\\Backup\\CyberRabbit'
  );
  assert.equal(
    resolveStorageVaultPath(engine1.getStore().storageVaults, 'plan_room', 'driveG'),
    null
  );

  // Resetting operational records must preserve configured storageVaults
  await engine1.resetAllRecords();

  // Simulated app restart
  const engine2 = new CentralControlEngine({
    initialStore: await storage.load(),
    storage,
    bridge,
    onStoreChange: () => {},
  });
  assert.equal(
    resolveStorageVaultPath(engine2.getStore().storageVaults, 'backup', 'driveD'),
    'D:\\CyberRabbit\\Backup_V2'
  );
  assert.equal(
    resolveStorageVaultPath(engine2.getStore().storageVaults, 'backup', 'driveG'),
    'G:\\Backup\\CyberRabbit'
  );
  assert.equal(
    resolveStorageVaultPath(engine2.getStore().storageVaults, 'central_db', 'driveD'),
    'D:\\CyberRabbit\\CentralDB'
  );

  // Saving vault paths must NOT trigger any AI execution or auto-backup calls
  assert.equal(getExecuteCount(), 0);
});

test('ReferenceLibrary V2: multiple projects manage independent D/G paths, single-source-of-truth work plans, and reserved additionalRecords', async () => {
  const { storage } = createMemoryStorage();
  const { bridge } = createConnectedBridge();
  const engine = new CentralControlEngine({
    initialStore: await storage.load(),
    storage,
    bridge,
    onStoreChange: () => {},
  });

  // Create two independent projects
  const projA = await engine.upsertReferenceProject({
    name: '사이버래빗 웹 포털',
    summary: '포털 개편 프로젝트',
    storagePaths: {
      driveD: 'D:\\Projects\\CyberRabbitWeb',
      driveG: 'G:\\Backup\\Projects\\CyberRabbitWeb',
    },
  });
  const projB = await engine.upsertReferenceProject({
    name: '데이터 파이프라인',
    summary: '수집·정제 파이프라인',
    storagePaths: {
      driveD: 'D:\\Projects\\DataPipeline',
      driveG: null,
    },
  });
  assert.ok(projA && projB);

  // Verify structured project lookup
  const resolvedA = resolveProjectStorageEntry(
    engine.getStore().referenceLibrary,
    projA.id
  );
  assert.ok(resolvedA);
  assert.equal(resolvedA.projectName, '사이버래빗 웹 포털');
  assert.equal(resolvedA.storagePaths.driveD, 'D:\\Projects\\CyberRabbitWeb');
  assert.equal(
    resolvedA.storagePaths.driveG,
    'G:\\Backup\\Projects\\CyberRabbitWeb'
  );
  assert.deepEqual(resolvedA.linkedWorkPlanIds, []);
  assert.deepEqual(resolvedA.additionalRecords, {
    workLogIds: [],
    extraItems: [],
  });

  // Updating name/summary alone preserves existing D/G storagePaths
  await engine.upsertReferenceProject({
    id: projA.id,
    name: '사이버래빗 웹 포털 v2',
    summary: '개편 완료 관리',
  });
  const afterNameEdit = resolveProjectStorageEntry(
    engine.getStore().referenceLibrary,
    projA.id
  );
  assert.equal(afterNameEdit?.projectName, '사이버래빗 웹 포털 v2');
  assert.equal(afterNameEdit?.storagePaths.driveD, 'D:\\Projects\\CyberRabbitWeb');
  assert.equal(
    afterNameEdit?.storagePaths.driveG,
    'G:\\Backup\\Projects\\CyberRabbitWeb'
  );

  // Create plans in the single source of truth (store.workPlans) and link to projects
  const plan1 = await engine.upsertWorkPlan({
    title: '포털 1단계 아키텍처 계획서',
    content: '초기 계획 본문 v1',
  });
  const plan2 = await engine.upsertWorkPlan({
    title: '파이프라인 수집 계획서',
    content: '수집 계획 본문',
  });
  assert.ok(plan1 && plan2);

  await engine.linkWorkPlanToProject(projA.id, plan1.id);
  // Duplicate link is idempotent
  await engine.linkWorkPlanToProject(projA.id, plan1.id);
  await engine.linkWorkPlanToProject(projB.id, plan2.id);

  // Editing plan1 in store.workPlans automatically reflects in project A (single source of truth)
  await engine.upsertWorkPlan({
    id: plan1.id,
    title: '포털 1단계 아키텍처 계획서 (수정)',
    content: '최신 본문 v2',
  });

  const storeAfterEdit = engine.getStore();
  const linkedToA = getProjectLinkedWorkPlans(
    storeAfterEdit.referenceLibrary?.find((p) => p.id === projA.id),
    storeAfterEdit.workPlans
  );
  assert.equal(linkedToA.length, 1);
  assert.equal(linkedToA[0].title, '포털 1단계 아키텍처 계획서 (수정)');
  assert.equal(linkedToA[0].content, '최신 본문 v2');

  // Unlinking from project A does NOT delete the plan from store.workPlans
  await engine.unlinkWorkPlanFromProject(projA.id, plan1.id);
  assert.equal(
    engine
      .getStore()
      .referenceLibrary?.find((p) => p.id === projA.id)?.linkedWorkPlanIds?.length,
    0
  );
  assert.equal(
    engine.getStore().workPlans?.some((p) => p.id === plan1.id),
    true
  );

  // Deleting plan2 from store.workPlans prunes dangling reference in project B
  await engine.deleteWorkPlan(plan2.id);
  const projBAfterDelete = engine
    .getStore()
    .referenceLibrary?.find((p) => p.id === projB.id);
  assert.deepEqual(projBAfterDelete?.linkedWorkPlanIds, []);

  // Reload persistence check
  const reloaded = new CentralControlEngine({
    initialStore: await storage.load(),
    storage,
    bridge,
    onStoreChange: () => {},
  });
  assert.equal(reloaded.getStore().referenceLibrary?.length, 2);
  assert.equal(
    resolveProjectStorageEntry(reloaded.getStore().referenceLibrary, projB.id)
      ?.storagePaths.driveD,
    'D:\\Projects\\DataPipeline'
  );
});

test('ReferenceLibrary V2: legacy store without storageVaults or new project fields hydrates safely without data loss', async () => {
  const legacyStore = createInitialStore();
  delete legacyStore.storageVaults;
  legacyStore.referenceStorageDir = 'C:\\Legacy\\Library';
  legacyStore.referenceLibrary = [
    {
      id: 'legacy_proj_1',
      name: '레거시 프로젝트',
      summary: '기존 자료실 데이터',
      folderName: '레거시 프로젝트',
      documents: [
        {
          id: 'legacy_doc_1',
          title: '운영 지침',
          format: 'md',
          content: '기존 본문 유지',
          updatedAt: '2026-11-01T00:00:00.000Z',
        },
      ],
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    },
  ];

  const { bridge } = createConnectedBridge();
  const legacyBridge: RuntimeBridge = {
    ...bridge,
    async loadStore() {
      return structuredClone(legacyStore);
    },
  };

  const repo = createSharedRepository(legacyBridge);
  const loaded = await repo.load();

  // Existing data preserved
  assert.equal(loaded.referenceStorageDir, 'C:\\Legacy\\Library');
  assert.equal(loaded.referenceLibrary?.length, 1);
  assert.equal(loaded.referenceLibrary?.[0].name, '레거시 프로젝트');
  assert.equal(loaded.referenceLibrary?.[0].documents.length, 1);
  assert.equal(loaded.referenceLibrary?.[0].documents[0].content, '기존 본문 유지');

  // New fields hydrated safely with null / empty defaults
  const vaults = hydrateStorageVaultRegistry(loaded.storageVaults);
  assert.equal(vaults.central_db.driveD, null);
  assert.equal(vaults.central_db.driveG, null);

  const proj = hydrateReferenceProject(loaded.referenceLibrary![0]);
  assert.deepEqual(proj.storagePaths, { driveD: null, driveG: null });
  assert.deepEqual(proj.linkedWorkPlanIds, []);
  assert.deepEqual(proj.additionalRecords, { workLogIds: [], extraItems: [] });

  // Reference index catalog continues to work unchanged
  const index = buildReferenceIndexCatalog(loaded.referenceLibrary);
  assert.equal(index.length, 1);
  assert.equal(index[0].projectName, '레거시 프로젝트');
});

test('ReferenceLibrary V2: configured D/G vault paths are NOT auto-injected into AI execution prompts', async () => {
  const { storage } = createMemoryStorage();
  const capturedInstructions: string[] = [];
  const { bridge } = createConnectedBridge(({ systemInstruction }) => {
    capturedInstructions.push(systemInstruction);
    return '확인했습니다.';
  });

  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) =>
    a.id === 'gpt'
      ? { ...a, connectionStatus: '연결됨', workStatus: '근무 중' }
      : a
  );

  const engine = new CentralControlEngine({
    initialStore: initial,
    storage,
    bridge,
    onStoreChange: () => {},
  });

  await engine.saveStorageVaultPaths([
    { kind: 'backup', drive: 'driveD', path: 'D:\\SECRET_VAULT_D_BACKUP' },
    { kind: 'central_db', drive: 'driveG', path: 'G:\\SECRET_VAULT_G_DB' },
  ]);
  await engine.upsertReferenceProject({
    name: '알파 프로젝트',
    summary: '테스트',
    storagePaths: {
      driveD: 'D:\\SECRET_PROJECT_ALPHA_D',
      driveG: 'G:\\SECRET_PROJECT_ALPHA_G',
    },
  });

  await engine.dispatchCommand({
    commandText: '간단히 인사만 해줘',
    targetMode: 'individual',
    targetAiId: 'gpt',
    chatMode: 'chat',
    maxHops: 1,
    userApprovedExecution: true,
  });

  assert.equal(capturedInstructions.length, 1);
  assert.doesNotMatch(capturedInstructions[0], /SECRET_VAULT_D_BACKUP/);
  assert.doesNotMatch(capturedInstructions[0], /SECRET_VAULT_G_DB/);
  assert.doesNotMatch(capturedInstructions[0], /SECRET_PROJECT_ALPHA_D/);
  assert.doesNotMatch(capturedInstructions[0], /SECRET_PROJECT_ALPHA_G/);
});
