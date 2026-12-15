import { normalizeTaskProject } from '../src/modules/controlCenter/engine/centralEngine.ts';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { PROJECTS } from '../server/controlCenter/releaseFlow.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import {
  PIPELINE_ID_BY_NODE_CODE,
  PIPELINE_NODE_CODE_BY_ID,
  createDefaultPipelineConfigs,
  formatPipelinePreview,
  getPipelineNodeCode,
  hydratePipelineConfigs,
  resolveAgentIdFromNodeCode,
  resolvePipelineTrackForTask,
  sanitizePipelineConfig,
  toTaskPipelineExecution,
} from '../src/modules/controlCenter/engine/pipelineEngine.ts';
import { createInitialStore } from '../src/modules/controlCenter/storage/sharedRepository.ts';
import type { RuntimeBridge } from '../src/modules/controlCenter/runtime/runtimeBridge.ts';
import type {
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
  SharedControlStore,
} from '../src/modules/controlCenter/types/controlCenter.ts';
import {
  captureWorkspaceDiff,
  isWindowsCDrivePath,
  resolveSafeWorkspaceDirSync,
} from '../server/controlCenter/pipelineWorkspaceService.ts';

function createMemoryStorage(initial: SharedControlStore) {
  let state = initial;
  return {
    async load() {
      return state;
    },
    async save(next: SharedControlStore) {
      state = next;
      return state;
    },
    async reset() {
      state = initial;
      return state;
    },
  };
}

function createMockBridge(
  onExecute: (req: ExecuteConnectorRequest) => Promise<ExecuteConnectorResponse>
): RuntimeBridge {
  return {
    getRuntimeInfo() {
      return {
        runtimeKind: 'web-preview',
        platform: 'win32',
        desktopBridgeAvailable: false,
        serverApiAvailable: true,
        appVersion: '1.0.1',
      };
    },
    async probeConnectors() {
      return [];
    },
    async executeConnector(req) {
      return onExecute(req);
    },
    async getHealth() {
      return { ok: true };
    },
  };
}

test('코딩팀 기본 설정은 1순위 안티 한 명이 끝까지 작업하고 2순위 클로드는 투입되지 않으며 토순이 검수까지 이어진다', async () => {
  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({
    ...a,
    connectionStatus: '연결됨',
    workStatus: '근무 중',
  }));

  const calls: Array<{ serviceId: string; prompt: string }> = [];
  const engine = new CentralControlEngine({
    initialStore: initial,
    storage: createMemoryStorage(initial),
    bridge: createMockBridge(async (req) => {
      calls.push({ serviceId: req.serviceId, prompt: req.prompt });
      if (req.serviceId === 'antigravity') {
        return {
          ok: true,
          serviceId: 'antigravity',
          channelUsed: 'mock',
          text: '결과: 완료\n1차로 src/app.ts 구조를 수정했습니다.',
          executedAt: new Date().toISOString(),
        };
      }
      if (req.serviceId === 'claude') {
        return {
          ok: true,
          serviceId: 'claude',
          channelUsed: 'mock',
          text: '결과: 완료\n안티 변경분을 이어받아 테스트 및 예외 처리를 마무리했습니다.',
          executedAt: new Date().toISOString(),
        };
      }
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: 'mock',
        text: '커밋 및 워크플로 실행 완료',
        executedAt: new Date().toISOString(),
      };
    }),
    onStoreChange: () => {},
  });

  let diffCaptured = 0;
  engine.workspaceDiffStage = {
    captureDiff: async () => {
      diffCaptured += 1;
      return '[git status]\n M src/app.ts\n[git diff HEAD]\n+console.log("by antigravity");';
    },
  };
  engine.tosuniStage = {
    review: async ({ assignee }) => {
      assert.equal(assignee, 'antigravity');
      return {
        release: {
          project: 'os',
          version: '1.2.0',
          command: '[토순이 명령] 1.2.0',
          issuedAt: '',
          headBefore: null,
          verdict: '판정: 통과',
        },
      };
    },
    execute: async () => '저장 완료',
    verify: async () => '빌드 완료',
  };

  const defaults = createDefaultPipelineConfigs();
  const codingExec = toTaskPipelineExecution(defaults.coding);
  const task = await engine.createManualTask({
    title: '코딩팀 릴레이 테스트',
    project: 'os',
    workerItems: [{ agentId: 'antigravity', instruction: 'OS 기능 수정' }],
    pipelineExecution: codingExec,
  });

  await engine.enqueueAndExecuteTask(task.id, true);
  await new Promise((r) => setTimeout(r, 150));

  const updated = engine.getStore().tasks.find((t) => t.id === task.id)!;
  assert.equal(updated.status, 'NEEDS_USER_CONFIRMATION');
  assert.equal(calls[0].serviceId, 'antigravity');
  assert.ok(!calls.some((c) => c.serviceId === 'claude'), '1순위가 끝냈으면 2순위는 일하지 않는다');
  assert.equal(diffCaptured, 0);
  assert.match(updated.finalSummary, /빌드 완료/);
});

test('우선순위 대타 체인에서 1순위 안티 한도 소진 시 git diff와 함께 2순위 클로드가 즉시 투입된다', async () => {
  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({
    ...a,
    connectionStatus: '연결됨',
    workStatus: '근무 중',
  }));

  const calls: Array<{ serviceId: string; prompt: string }> = [];
  const engine = new CentralControlEngine({
    initialStore: initial,
    storage: createMemoryStorage(initial),
    bridge: createMockBridge(async (req) => {
      calls.push({ serviceId: req.serviceId, prompt: req.prompt });
      if (req.serviceId === 'antigravity') {
        return {
          ok: false,
          serviceId: 'antigravity',
          channelUsed: 'mock',
          text: '',
          errorCode: 'QUOTA_EXHAUSTED',
          errorMessage: '한도 소진',
          executedAt: new Date().toISOString(),
        };
      }
      return {
        ok: true,
        serviceId: 'claude',
        channelUsed: 'mock',
        text: '결과: 완료\n중단 지점부터 이어서 완료했습니다.',
        executedAt: new Date().toISOString(),
      };
    }),
    onStoreChange: () => {},
  });

  engine.workspaceDiffStage = {
    captureDiff: async () => '[git status]\n M src/partial.ts',
  };

  const task = await engine.createManualTask({
    title: '대타 인계 테스트',
    project: 'etc',
    workerItems: [{ agentId: 'antigravity', instruction: '작업 진행' }],
    pipelineExecution: {
      trackId: 'coding',
      tosuniGateEnabled: false,
      stages: [
        {
          id: 'fb_1',
          label: '대타 체인',
          mode: 'fallback_chain',
          blocks: [
            { id: 'b1', agentId: 'antigravity' },
            { id: 'b2', agentId: 'claude' },
          ],
        },
      ],
    },
  });

  await engine.enqueueAndExecuteTask(task.id, true);
  await new Promise((r) => setTimeout(r, 150));

  const updated = engine.getStore().tasks.find((t) => t.id === task.id)!;
  assert.equal(updated.status, 'NEEDS_USER_CONFIRMATION');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].serviceId, 'antigravity');
  assert.equal(calls[1].serviceId, 'claude');
  assert.match(calls[1].prompt, /M src\/partial\.ts/);
  assert.match(calls[1].prompt, /대타 인계 지침/);
});

test('1순위가 권한·승인 요청이나 일반 오류로 멈추면 2순위로 넘기지 않고 그대로 보고한다', async () => {
  for (const errorCode of ['PERMISSION_DENIED', 'EXECUTION_FAILED']) {
    const initial = createInitialStore();
    initial.agents = initial.agents.map((a) => ({
      ...a,
      connectionStatus: '연결됨',
      workStatus: '근무 중',
    }));

    const calls: string[] = [];
    const engine = new CentralControlEngine({
      initialStore: initial,
      storage: createMemoryStorage(initial),
      bridge: createMockBridge(async (req) => {
        calls.push(req.serviceId);
        return {
          ok: false,
          serviceId: req.serviceId,
          channelUsed: 'mock',
          text: '',
          errorCode,
          errorMessage: '막힘',
          executedAt: new Date().toISOString(),
        };
      }),
      onStoreChange: () => {},
    });
    engine.workspaceDiffStage = { captureDiff: async () => '' };

    const task = await engine.createManualTask({
      title: '대타 금지 테스트',
      project: 'etc',
      workerItems: [{ agentId: 'antigravity', instruction: '작업 진행' }],
      pipelineExecution: toTaskPipelineExecution(createDefaultPipelineConfigs().coding),
    });
    await engine.enqueueAndExecuteTask(task.id, true);
    await new Promise((r) => setTimeout(r, 150));

    assert.deepEqual(calls, ['antigravity'], `${errorCode}: 2순위가 투입되면 안 된다`);
  }
});

test('일반팀 동시 묶음([GPT + Gemini]) 실행 후 토순이가 결과를 종합 정리한다', async () => {
  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({
    ...a,
    connectionStatus: '연결됨',
    workStatus: '근무 중',
  }));

  const calledAgents: string[] = [];
  const engine = new CentralControlEngine({
    initialStore: initial,
    storage: createMemoryStorage(initial),
    bridge: createMockBridge(async (req) => {
      calledAgents.push(req.serviceId);
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: 'mock',
        text: `${req.serviceId} 응답 결과`,
        executedAt: new Date().toISOString(),
      };
    }),
    onStoreChange: () => {},
  });

  const defaults = createDefaultPipelineConfigs();
  const task = await engine.createManualTask({
    title: '일반팀 조사',
    project: 'etc',
    workerItems: [{ agentId: 'gpt', instruction: '자료 조사' }],
    pipelineExecution: toTaskPipelineExecution(defaults.general),
  });

  await engine.enqueueAndExecuteTask(task.id, true);
  await new Promise((r) => setTimeout(r, 150));

  const updated = engine.getStore().tasks.find((t) => t.id === task.id)!;
  assert.equal(updated.status, 'NEEDS_USER_CONFIRMATION');
  assert.ok(calledAgents.includes('gpt'));
  assert.ok(calledAgents.includes('gemini'));
  assert.equal(calledAgents.at(-1), 'tosuni');
  assert.match(updated.finalReport ?? '', /3번 · 토순이 종합 보고/);
});

test('코딩팀에 parallel_group을 넣어도 순차 relay_step으로 안전 정규화되고 순서 번호 미리보기가 생성된다', () => {
  const defaults = createDefaultPipelineConfigs();
  const sanitized = sanitizePipelineConfig({
    ...defaults.coding,
    stages: [
      {
        id: 'unsafe',
        label: '병렬 시도',
        mode: 'parallel_group',
        blocks: [
          { id: 'b1', agentId: 'antigravity' },
          { id: 'b2', agentId: 'claude' },
        ],
      },
      {
        id: 'review',
        label: '검수',
        mode: 'relay_step',
        blocks: [{ id: 'b3', agentId: 'tosuni' }],
      },
    ],
  });

  // 코딩팀은 동시 실행(parallel_group)만 순차 relay_step으로 펼치고, 순차·대타 조합을 유지한다.
  assert.equal(sanitized.stages.length, 3);
  assert.equal(sanitized.stages[0].mode, 'relay_step');
  assert.equal(sanitized.stages[1].mode, 'relay_step');
  assert.equal(sanitized.stages[2].mode, 'relay_step');
  assert.deepEqual(
    sanitized.stages.map((s) => ({
      agentId: s.blocks[0].agentId,
      nodeCode: s.blocks[0].nodeCode,
      orderNumber: s.blocks[0].orderNumber,
    })),
    [
      { agentId: 'antigravity', nodeCode: '02', orderNumber: 1 },
      { agentId: 'claude', nodeCode: '03', orderNumber: 2 },
      { agentId: 'tosuni', nodeCode: '01', orderNumber: 3 },
    ]
  );

  const initial = createInitialStore();
  const preview = formatPipelinePreview(sanitized, initial.agents);
  assert.equal(preview, '00(우체통) → 1(Antigravity) → 2(Claude) → 3(토순이) → 사용자');
  // 숨겨진 AI 모듈 번호(01~06)는 화면 미리보기에 노출되지 않는다.
  assert.doesNotMatch(preview, /\b0[1-6]\b/);

  // 개발팀 예시: 00(우체통) → 1(Claude) → 2(토순이) → 사용자
  const claudeTosuni = sanitizePipelineConfig({
    ...defaults.coding,
    stages: [
      { id: 'a', label: '1단계', mode: 'relay_step', blocks: [{ id: 'b1', agentId: 'claude' }] },
      { id: 'b', label: '2단계', mode: 'relay_step', blocks: [{ id: 'b2', agentId: 'tosuni' }] },
    ],
  });
  assert.equal(
    formatPipelinePreview(claudeTosuni, initial.agents),
    '00(우체통) → 1(Claude) → 2(토순이) → 사용자'
  );
});

test('AI 숨겨진 모듈 번호(00~06) 매핑과 레거시 tosuniGateEnabled 자동 마이그레이션이 정확히 동작한다', () => {
  assert.deepEqual(PIPELINE_NODE_CODE_BY_ID, {
    mailbox: '00',
    tosuni: '01',
    antigravity: '02',
    claude: '03',
    gemini: '04',
    gemini_work: '05',
    gpt: '06',
  });
  assert.equal(PIPELINE_ID_BY_NODE_CODE['00'], 'mailbox');
  assert.equal(resolveAgentIdFromNodeCode('00'), null);
  assert.equal(resolveAgentIdFromNodeCode('01'), 'tosuni');
  assert.equal(resolveAgentIdFromNodeCode('02'), 'antigravity');
  assert.equal(resolveAgentIdFromNodeCode('03'), 'claude');
  assert.equal(resolveAgentIdFromNodeCode('04'), 'gemini');
  assert.equal(resolveAgentIdFromNodeCode('05'), 'gemini_work');
  assert.equal(resolveAgentIdFromNodeCode('06'), 'gpt');

  const initial = createInitialStore();
  for (const agent of initial.agents) {
    assert.equal(agent.moduleCode, getPipelineNodeCode(agent.id));
  }

  // 일반팀 기본 미리보기 확인
  const defaults = createDefaultPipelineConfigs();
  assert.equal(
    formatPipelinePreview(defaults.general, initial.agents),
    '00(우체통) → [1(GPT) + 2(Gemini) 동시] → 3(토순이) → 사용자'
  );

  // 레거시 저장 데이터(tosuniGateEnabled: true, stages에 토순이 미포함) 자동 마이그레이션
  const migrated = hydratePipelineConfigs({
    coding: {
      trackId: 'coding',
      name: '코딩팀 파이프라인',
      enabled: true,
      stages: [
        {
          id: 'legacy_1',
          label: '1단계',
          mode: 'relay_step',
          blocks: [{ id: 'legacy_b1', agentId: 'claude' }],
        },
      ],
      tosuniGateEnabled: true,
      updatedAt: new Date().toISOString(),
    },
  });
  assert.equal(migrated.coding.entryNodeCode, '00');
  assert.equal(migrated.coding.stages.length, 2);
  assert.equal(migrated.coding.stages[1].blocks[0].agentId, 'tosuni');
  assert.equal(migrated.coding.stages[1].blocks[0].nodeCode, '01');
  assert.equal(migrated.coding.stages[1].blocks[0].orderNumber, 2);
});

test('작업 저장소 경로 해석은 C 드라이브 홈(os.homedir)을 기본값으로 사용하지 않는다', () => {
  const homeWorkspace = path.join(os.homedir(), 'CyberRabbitWorkspace');
  const resolved = resolveSafeWorkspaceDirSync(null, {});
  assert.notEqual(resolved, homeWorkspace);
  if (process.platform !== 'win32') {
    assert.equal(isWindowsCDrivePath(resolved), false);
  }
  const custom = resolveSafeWorkspaceDirSync(
    { customWorkspaceDir: 'D:\\MyWorkspace' },
    {}
  );
  assert.equal(custom, 'D:\\MyWorkspace');
  assert.equal(isWindowsCDrivePath('C:\\Users\\test\\repo'), true);
  assert.equal(isWindowsCDrivePath('D:\\CyberRabbitWorkspace'), false);
});

test('diff 인계는 요청한 프로젝트의 저장소가 아니면 넘기지 않는다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diff-match-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/someone/Other.git'], { cwd: dir });
    const other = await captureWorkspaceDiff({ projectId: 'os', workspaceDir: dir });
    assert.notEqual(other.repoDir, dir);
    execFileSync('git', ['remote', 'set-url', 'origin', `https://github.com/${PROJECTS.os.repo}.git`], { cwd: dir });
    const own = await captureWorkspaceDiff({ projectId: 'os', workspaceDir: dir });
    assert.equal(own.repoDir, dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('검색/조사 · 기타(etc) 업무는 커밋·서버 단어가 포함되어도 개발팀이 아닌 일반팀 파이프라인으로 연결된다', () => {
  assert.equal(
    resolvePipelineTrackForTask({
      project: 'etc',
      title: '깃허브에서 최근 커밋 5개를 조회하고 변경 사항 요약',
      instruction: '깃허브에서 최근 커밋 5개를 조회하고 변경 사항 요약',
    }),
    'general'
  );
  assert.equal(
    resolvePipelineTrackForTask({
      project: 'etc',
      title: '서버 API 구조 검색/조사',
      instruction: 'MCP 서버 구조 조사해줘',
    }),
    'general'
  );
  assert.equal(
    resolvePipelineTrackForTask({
      title: '검색/조사: 깃허브 커밋 요약',
      instruction: '최근 커밋 내역을 조회해서 요약해줘',
    }),
    'general'
  );
  assert.equal(
    resolvePipelineTrackForTask({
      project: 'os',
      title: '스트림덱 UI 수정',
      instruction: '반반모드 버튼 위치 조정',
    }),
    'coding'
  );
});

test('개발 단어가 없어도 점검·파이프라인·오류 지시서는 코딩팀으로, 자료 조사는 일반팀으로 연결된다', () => {
  assert.equal(
    resolvePipelineTrackForTask({
      title: '파이프라인 점검',
      instruction: '파이프라인 점검해주세요',
    }),
    'coding'
  );
  assert.equal(
    resolvePipelineTrackForTask({ title: '로그인 오류 확인', instruction: '에러 원인 확인' }),
    'coding'
  );
  assert.equal(
    resolvePipelineTrackForTask({ title: '자료 조사', instruction: '뉴스 요약' }),
    'general'
  );
});

test('일반팀 병렬 단계에서 GPT가 성공하고 Gemini가 역할 권한 제외(PERMISSION_DENIED)이면 전체 오류 대신 토순이 종합까지 정상 완료된다', async () => {
  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({
    ...a,
    connectionStatus: '연결됨',
    workStatus: '근무 중',
  }));
  const engine = new CentralControlEngine({
    initialStore: initial,
    storage: createMemoryStorage(initial),
    bridge: createMockBridge(async (req) => {
      if (req.serviceId === 'gpt') {
        return {
          ok: true,
          serviceId: 'gpt',
          channelUsed: 'gpt',
          text: '깃허브 최근 커밋 5건 요약 완료',
          executedAt: new Date().toISOString(),
        };
      }
      if (req.serviceId === 'gemini') {
        return {
          ok: false,
          serviceId: 'gemini',
          channelUsed: null,
          text: '',
          errorCode: 'PERMISSION_DENIED',
          errorMessage: 'Gemini 권한 제한: GitHub 저장소 직접 접근 제외',
          executedAt: new Date().toISOString(),
        };
      }
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: req.serviceId,
        text: '토순이 종합: 깃허브 최근 커밋 5건 정리 완료',
        executedAt: new Date().toISOString(),
      };
    }),
    onStoreChange: () => {},
  });

  const defaults = createDefaultPipelineConfigs();
  const task = await engine.createManualTask({
    title: '깃허브 최근 커밋 5개 조회',
    project: 'etc',
    workerItems: [{ agentId: 'gpt', instruction: '깃허브 최근 커밋 5개 조회 및 요약' }],
    pipelineExecution: toTaskPipelineExecution(defaults.general),
  });

  await engine.enqueueAndExecuteTask(task.id, true);
  await new Promise((r) => setTimeout(r, 150));

  const updated = engine.getStore().tasks.find((t) => t.id === task.id)!;
  assert.equal(updated.status, 'NEEDS_USER_CONFIRMATION');
  assert.match(updated.finalReport ?? '', /깃허브 최근 커밋 5건 요약 완료/);
  assert.match(updated.finalReport ?? '', /역할 제외로 건너뜀/);
});

test('일반팀 병렬 단계에서 GPT가 성공하고 Gemini가 일시적 빈 응답이면 전체 오류 대신 토순이 종합까지 정상 완료된다', async () => {
  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({
    ...a,
    connectionStatus: '연결됨',
    workStatus: '근무 중',
  }));
  const engine = new CentralControlEngine({
    initialStore: initial,
    storage: createMemoryStorage(initial),
    bridge: createMockBridge(async (req) => {
      if (req.serviceId === 'gpt') {
        return {
          ok: true,
          serviceId: 'gpt',
          channelUsed: 'gpt',
          text: '노션 개발일지 최근 작업 3건 정리 완료',
          executedAt: new Date().toISOString(),
        };
      }
      if (req.serviceId === 'gemini') {
        return {
          ok: false,
          serviceId: 'gemini',
          channelUsed: null,
          text: '',
          errorCode: 'EXECUTION_FAILED',
          errorMessage: 'Gemini가 빈 응답을 반환했습니다.',
          executedAt: new Date().toISOString(),
        };
      }
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: req.serviceId,
        text: '토순이 종합: 노션 개발일지 3건 요약 완료',
        executedAt: new Date().toISOString(),
      };
    }),
    onStoreChange: () => {},
  });

  const defaults = createDefaultPipelineConfigs();
  const task = await engine.createManualTask({
    title: '노션 개발일지 조회',
    project: 'etc',
    workerItems: [{ agentId: 'gpt', instruction: '노션 개발일지 최근 3건 조회' }],
    pipelineExecution: toTaskPipelineExecution(defaults.general),
  });

  await engine.enqueueAndExecuteTask(task.id, true);
  await new Promise((r) => setTimeout(r, 150));

  const updated = engine.getStore().tasks.find((t) => t.id === task.id)!;
  assert.equal(updated.status, 'NEEDS_USER_CONFIRMATION');
  assert.match(updated.finalReport ?? '', /응답 미수신으로 건너뜀/);
  assert.match(updated.finalReport ?? '', /토순이 종합 보고/);
});

test('업무 지시서의 일반·개발 버튼 값은 토순이가 아는 작업 대상으로 바뀐다', () => {
  assert.equal(normalizeTaskProject('dev', '파이프라인 점검'), 'os');
  assert.equal(normalizeTaskProject('dev', '러비러비톡 오류 수정'), 'lovey');
  assert.equal(normalizeTaskProject('general', '자료 조사'), 'etc');
  assert.equal(normalizeTaskProject('diary', ''), 'diary');
  assert.equal(resolvePipelineTrackForTask({ project: normalizeTaskProject('dev', '뉴스 요약') }), 'coding');
  assert.equal(resolvePipelineTrackForTask({ project: normalizeTaskProject('general', '서버 점검') }), 'general');
});
