import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import {
  buildSelectiveReferencePromptBlock,
  findRelevantReferenceMatches,
} from '../src/modules/controlCenter/engine/governancePolicy.ts';
import {
  ensureProjectSubfolder,
  listProjectDiskDocuments,
  readProjectDiskDocument,
  sanitizeWindowsEntryName,
  saveSignedReportToProjectFolder,
  writeManualDocumentToProjectFolder,
  type ReferenceLibraryFsAdapter,
} from '../src/modules/controlCenter/storage/referenceLibraryStorage.ts';
import {
  createInitialStore,
  type SharedStorageProvider,
} from '../src/modules/controlCenter/storage/sharedRepository.ts';
import type {
  AIServiceId,
  SharedControlStore,
} from '../src/modules/controlCenter/types/controlCenter.ts';
import type { RuntimeBridge } from '../src/modules/controlCenter/runtime/runtimeBridge.ts';

function createNodeTempFsAdapter(): ReferenceLibraryFsAdapter {
  return {
    isAvailable: () => true,
    async pickDirectory() {
      return { canceled: true };
    },
    async listDirectory({ rootDir, pathSegments = [] }) {
      const targetDir = path.join(rootDir, ...pathSegments);
      const entries = fs.readdirSync(targetDir, { withFileTypes: true }).map((entry) => {
        const fullPath = path.join(targetDir, entry.name);
        const stat = fs.statSync(fullPath);
        return {
          name: entry.name,
          kind: (entry.isDirectory() ? 'folder' : 'file') as 'folder' | 'file',
          size: entry.isDirectory() ? 0 : stat.size,
          modifiedAt: stat.mtime.toISOString(),
          fullPath,
        };
      });
      return { dirPath: targetDir, entries };
    },
    async createDirectory({ rootDir, pathSegments = [], folderName }) {
      const targetDir = path.join(rootDir, ...pathSegments, folderName);
      fs.mkdirSync(targetDir, { recursive: true });
      return { dirPath: targetDir, name: folderName };
    },
    async checkConflict({ destDirPath, pathSegments = [], fileName }) {
      const dirPath = path.join(destDirPath, ...pathSegments);
      const destFilePath = path.join(dirPath, fileName);
      const exists = fs.existsSync(destFilePath);
      const isDirectory = exists ? fs.statSync(destFilePath).isDirectory() : false;
      return {
        exists,
        isDirectory,
        destDirPath: dirPath,
        destFilePath,
      };
    },
    async writeFileUtf8({ destDirPath, pathSegments = [], fileName, content }) {
      const dirPath = path.join(destDirPath, ...pathSegments);
      fs.mkdirSync(dirPath, { recursive: true });
      const filePath = path.join(dirPath, fileName);
      fs.writeFileSync(filePath, content, 'utf-8');
      return { dirPath, filePath };
    },
    async readFileUtf8({ rootDir, pathSegments = [], fileName }) {
      const filePath = path.join(rootDir, ...pathSegments, fileName);
      const content = fs.readFileSync(filePath, 'utf-8');
      return { fileName, filePath, content };
    },
  };
}

function createMemoryStorage(initial?: SharedControlStore): {
  storage: SharedStorageProvider;
  getSaved: () => SharedControlStore;
} {
  let state = initial ?? createInitialStore();
  return {
    storage: {
      async load() {
        return state;
      },
      async save(next: SharedControlStore) {
        state = structuredClone(next);
        return state;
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
): RuntimeBridge {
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

  return {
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
      const text = onExecute
        ? onExecute({
            serviceId: req.serviceId,
            prompt: req.prompt,
            systemInstruction: req.systemInstruction ?? '',
          })
        : '완료 보고서 초안';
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
}

test('Patch 2: Windows-safe entry name sanitization blocks forbidden chars and reserved names', () => {
  const sanitizedTraversal = sanitizeWindowsEntryName('..\\..\\evil/name:test*?', 'fallback');
  assert.doesNotMatch(sanitizedTraversal, /[\\/:"*?<>|]/);
  assert.equal(sanitizeWindowsEntryName('CON', 'project'), 'CON_item');
  assert.equal(sanitizeWindowsEntryName('nul', 'doc'), 'nul_item');
  assert.equal(sanitizeWindowsEntryName('사이버래빗 프로젝트 v2.', 'project'), '사이버래빗 프로젝트 v2');
  assert.equal(sanitizeWindowsEntryName('   ...   ', 'project'), 'project');
});

test('Patch 2: referenceStorageDir persists across restart and survives resetAllRecords', async () => {
  const { storage, getSaved } = createMemoryStorage();
  const bridge = createConnectedBridge();
  const engine1 = new CentralControlEngine({
    initialStore: await storage.load(),
    storage,
    bridge,
    onStoreChange: () => {},
  });

  await engine1.setReferenceStorageConfig({
    referenceStorageDir: 'C:\\CyberRabbit\\Library',
    referenceReportFormat: 'txt',
  });
  const proj = await engine1.upsertReferenceProject({
    name: '마케팅 자동화',
    summary: '캠페인 기획 자료',
  });
  assert.ok(proj);
  assert.equal(getSaved().referenceStorageDir, 'C:\\CyberRabbit\\Library');
  assert.equal(getSaved().referenceReportFormat, 'txt');
  assert.equal(getSaved().defaultReportProjectId, proj.id);

  // Resetting operational records must preserve storage path & project library
  await engine1.resetAllRecords();
  assert.equal(getSaved().referenceStorageDir, 'C:\\CyberRabbit\\Library');
  assert.equal(getSaved().referenceReportFormat, 'txt');
  assert.equal(getSaved().referenceLibrary?.length, 1);

  // Simulated app restart loads persisted storage path
  const engine2 = new CentralControlEngine({
    initialStore: await storage.load(),
    storage,
    bridge,
    onStoreChange: () => {},
  });
  assert.equal(engine2.getStore().referenceStorageDir, 'C:\\CyberRabbit\\Library');
  assert.equal(engine2.getStore().referenceReportFormat, 'txt');
});

test('Patch 2: refuses to write anywhere when storage folder is unset', async () => {
  const adapter = createNodeTempFsAdapter();
  const project = {
    id: 'proj_1',
    name: '보안 프로젝트',
    summary: '테스트',
    documents: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const res = await saveSignedReportToProjectFolder({
    adapter,
    rootDir: '',
    project,
    deliverable: {
      id: 'deliv_1',
      taskId: 'task_1',
      title: '보안 점검 보고서',
      content: '점검 완료',
      kind: 'final_report',
      agentIds: ['gpt'],
      savedAt: new Date().toISOString(),
    },
    format: 'md',
  });
  assert.equal(res.saved, false);
  assert.equal(res.skippedNoStorageDir, true);
});

test('Patch 2: project subfolder creation, signed report accumulation (.md/.txt), no overwrite, no duplicate', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-reflib-'));
  try {
    const adapter = createNodeTempFsAdapter();
    const { storage } = createMemoryStorage();
    const bridge = createConnectedBridge();
    const engine = new CentralControlEngine({
      initialStore: await storage.load(),
      storage,
      bridge,
      onStoreChange: () => {},
    });

    await engine.setReferenceStorageConfig({
      referenceStorageDir: tmpRoot,
      referenceReportFormat: 'md',
    });

    const project = await engine.upsertReferenceProject({
      name: '사이버래빗 OS 2차 패치',
      summary: '중앙통제실 고도화 자료실',
    });
    assert.ok(project);

    const ensured = await ensureProjectSubfolder(
      adapter,
      tmpRoot,
      project.folderName || project.name
    );
    assert.equal(ensured.ok, true);
    assert.ok(ensured.dirPath);
    assert.equal(fs.existsSync(ensured.dirPath), true);

    // 1. Save first signed report as Markdown
    const deliverable1 = {
      id: 'deliv_a',
      taskId: 'task_a',
      title: '상단 메뉴 간소화 완료',
      content: '상단 연결 진단 버튼 삭제 완료',
      finalReport: '상단 연결 진단 버튼 삭제 및 내부 진단 유지 완료',
      kind: 'final_report' as const,
      agentIds: ['gpt' as const],
      savedAt: '2026-11-28T01:00:00.000Z',
      signedBy: '관리자',
      signedAt: '2026-11-28T01:05:00.000Z',
    };

    const exp1 = await saveSignedReportToProjectFolder({
      adapter,
      rootDir: tmpRoot,
      project,
      deliverable: deliverable1,
      format: 'md',
      agentLabels: { gpt: 'GPT 부장' },
    });
    assert.equal(exp1.saved, true);
    assert.ok(exp1.fileName && exp1.filePath);
    assert.equal(exp1.fileName.endsWith('.md'), true);
    assert.equal(fs.existsSync(exp1.filePath), true);
    const mdContent = fs.readFileSync(exp1.filePath, 'utf-8');
    assert.match(mdContent, /# 상단 메뉴 간소화 완료/);
    assert.match(mdContent, /상단 연결 진단 버튼 삭제 및 내부 진단 유지 완료/);

    await engine.recordSignedReportExport({
      taskId: deliverable1.taskId,
      projectId: project.id,
      title: deliverable1.title,
      fileName: exp1.fileName,
      filePath: exp1.filePath,
      format: 'md',
    });

    // 2. Re-saving the SAME taskId skips duplicate export
    const updatedProj = engine.getStore().referenceLibrary![0];
    const expDup = await saveSignedReportToProjectFolder({
      adapter,
      rootDir: tmpRoot,
      project: updatedProj,
      deliverable: deliverable1,
      format: 'md',
    });
    assert.equal(expDup.saved, false);
    assert.equal(expDup.skippedDuplicate, true);
    assert.equal(expDup.fileName, exp1.fileName);

    // 3. Different task with the EXACT SAME title & timestamp must NOT overwrite (auto-suffix _2)
    const deliverableSameTitle = {
      ...deliverable1,
      id: 'deliv_b',
      taskId: 'task_b',
      finalReport: '두 번째 보고서 본문',
    };
    const exp2 = await saveSignedReportToProjectFolder({
      adapter,
      rootDir: tmpRoot,
      project: updatedProj,
      deliverable: deliverableSameTitle,
      format: 'md',
    });
    assert.equal(exp2.saved, true);
    assert.ok(exp2.fileName && exp2.filePath);
    assert.notEqual(exp2.fileName, exp1.fileName);
    assert.match(exp2.fileName, /_2\.md$/);
    // Original file content must remain intact
    assert.match(fs.readFileSync(exp1.filePath, 'utf-8'), /내부 진단 유지 완료/);
    assert.match(fs.readFileSync(exp2.filePath, 'utf-8'), /두 번째 보고서 본문/);

    // 4. TXT format export works cleanly too
    const deliverableTxt = {
      ...deliverable1,
      id: 'deliv_c',
      taskId: 'task_c',
      title: '조직도 개편 보고',
      finalReport: '아이콘 중심 배치 완료',
    };
    const expTxt = await saveSignedReportToProjectFolder({
      adapter,
      rootDir: tmpRoot,
      project: updatedProj,
      deliverable: deliverableTxt,
      format: 'txt',
    });
    assert.equal(expTxt.saved, true);
    assert.ok(expTxt.fileName && expTxt.filePath);
    assert.equal(expTxt.fileName.endsWith('.txt'), true);
    assert.match(
      fs.readFileSync(expTxt.filePath, 'utf-8'),
      /\[업무 완료 보고서\] 조직도 개편 보고/
    );

    // 5. Disk listing discovers all 3 files without reading bodies
    const diskFiles = await listProjectDiskDocuments(
      adapter,
      tmpRoot,
      ensured.folderName
    );
    assert.equal(diskFiles.length, 3);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Patch 2: AI receives project/file index and selectively reads ONLY referenced disk files', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-selective-'));
  try {
    const adapter = createNodeTempFsAdapter();
    const { storage } = createMemoryStorage();
    const capturedInstructions: string[] = [];
    const readLog: string[] = [];

    const bridge = createConnectedBridge(({ systemInstruction }) => {
      capturedInstructions.push(systemInstruction);
      return '참고 자료 확인 완료';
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
      readDiskReferenceDocument: async (project, doc) => {
        if (!doc.fileName) return null;
        readLog.push(doc.fileName);
        return readProjectDiskDocument(
          adapter,
          tmpRoot,
          project.folderName || project.name,
          doc.fileName
        );
      },
    });

    await engine.setReferenceStorageConfig({ referenceStorageDir: tmpRoot });

    const projA = await engine.upsertReferenceProject({
      name: '결제 시스템',
      summary: 'PG 연동 및 정산 규칙',
    });
    const projB = await engine.upsertReferenceProject({
      name: '디자인 가이드',
      summary: '토끼 아이콘 컬러 팔레트',
    });
    assert.ok(projA && projB);

    const docA = await writeManualDocumentToProjectFolder({
      adapter,
      rootDir: tmpRoot,
      project: projA,
      title: '정산 API 명세서',
      format: 'md',
      content: 'SECRET_PAYMENT_RULE: 정산 주기는 D+2 영업일입니다.',
    });
    const docB = await writeManualDocumentToProjectFolder({
      adapter,
      rootDir: tmpRoot,
      project: projB,
      title: '아이콘 색상표',
      format: 'txt',
      content: 'SECRET_DESIGN_PALETTE: 보라색 #a855f7 기본 테마',
    });
    assert.equal(docA.saved, true);
    assert.equal(docB.saved, true);
    assert.ok(docA.fileName && docA.filePath && docB.fileName && docB.filePath);

    await engine.upsertReferenceDocument({
      projectId: projA.id,
      title: '정산 API 명세서',
      format: 'md',
      content: '',
      fileName: docA.fileName,
      filePath: docA.filePath,
      storageKind: 'filesystem',
    });
    await engine.upsertReferenceDocument({
      projectId: projB.id,
      title: '아이콘 색상표',
      format: 'txt',
      content: '',
      fileName: docB.fileName,
      filePath: docB.filePath,
      storageKind: 'filesystem',
    });

    // Prompt 1: General unrelated chat -> index present, NO disk files read!
    await engine.dispatchCommand({
      commandText: '오늘 점심 메뉴 추천해줘',
      targetMode: 'individual',
      targetAiId: 'gpt',
      chatMode: 'chat',
      maxHops: 1,
      userApprovedExecution: true,
    });
    assert.equal(readLog.length, 0);
    assert.match(capturedInstructions[0], /\[통합 자료실 인덱스/);
    assert.match(capturedInstructions[0], /결제 시스템/);
    assert.match(capturedInstructions[0], /디자인 가이드/);
    assert.doesNotMatch(capturedInstructions[0], /SECRET_PAYMENT_RULE/);
    assert.doesNotMatch(capturedInstructions[0], /SECRET_DESIGN_PALETTE/);

    // Prompt 2: Specifically mentions 정산 API 명세서 -> ONLY docA is read from disk!
    await engine.dispatchCommand({
      commandText: '정산 API 명세서 기준으로 정산 주기를 확인해줘',
      targetMode: 'individual',
      targetAiId: 'gpt',
      chatMode: 'chat',
      maxHops: 1,
      userApprovedExecution: true,
    });
    assert.deepEqual(readLog, [docA.fileName]);
    assert.match(capturedInstructions[1], /SECRET_PAYMENT_RULE/);
    assert.doesNotMatch(capturedInstructions[1], /SECRET_DESIGN_PALETTE/);

    // Verify helper directly
    const matches = findRelevantReferenceMatches(
      engine.getStore().referenceLibrary!,
      '아이콘 색상표 알려줘'
    );
    assert.equal(matches.length, 1);
    assert.equal(matches[0].doc.title, '아이콘 색상표');
    const block = buildSelectiveReferencePromptBlock({
      projects: engine.getStore().referenceLibrary!,
      queryText: '아이콘 색상표',
      resolvedBodies: [],
    });
    assert.match(block, /아이콘 색상표/);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
