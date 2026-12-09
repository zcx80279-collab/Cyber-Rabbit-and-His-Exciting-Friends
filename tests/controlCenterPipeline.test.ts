import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { PROJECTS } from '../server/controlCenter/releaseFlow.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import {
  createDefaultPipelineConfigs,
  formatPipelinePreview,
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

test('2번 그림 코딩팀 순차 릴레이(1.안티 -> 2.클로드) 실행 시 git diff와 1번 보고가 2번에 인계되고 토순이 검수까지 이어진다', async () => {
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
      assert.equal(assignee, 'claude');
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
  assert.equal(calls[1].serviceId, 'claude');
  assert.match(calls[1].prompt, /1차로 src\/app\.ts 구조를 수정했습니다/);
  assert.match(calls[1].prompt, /git diff HEAD/);
  assert.match(calls[1].prompt, /by antigravity/);
  assert.equal(calls[2].serviceId, 'claude');
  assert.match(calls[2].prompt, /토순이 명령/);
  assert.equal(diffCaptured, 1);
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
  assert.match(updated.finalReport ?? '', /\[토순이 종합 보고\]/);
});

test('코딩팀에 parallel_group을 넣어도 순차 relay_step으로 안전 정규화되고 미리보기가 생성된다', () => {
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
    ],
  });

  assert.equal(sanitized.stages.length, 2);
  assert.ok(sanitized.stages.every((s) => s.mode === 'relay_step'));

  const initial = createInitialStore();
  const preview = formatPipelinePreview(sanitized, initial.agents);
  assert.match(preview, /1\. Antigravity → 2\. Claude → 토순이\(검수·릴리스\) → 사용자 보고/);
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
