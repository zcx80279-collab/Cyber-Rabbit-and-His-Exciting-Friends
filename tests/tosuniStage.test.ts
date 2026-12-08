import test from 'node:test';
import assert from 'node:assert/strict';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import { createInitialStore } from '../src/modules/controlCenter/storage/sharedRepository.ts';
import { getTaskStatusMeta } from '../src/modules/controlCenter/components/controlCenterAssets.ts';
import type {
  ChatAttachment,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
  SharedControlStore,
} from '../src/modules/controlCenter/types/controlCenter.ts';
import type { RuntimeBridge } from '../src/modules/controlCenter/runtime/runtimeBridge.ts';

function createMemoryStorage(initial: SharedControlStore) {
  let state = initial;
  return {
    async load() {
      return state;
    },
    async save(next: SharedControlStore) {
      state = next;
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

async function runWithStage(hold: boolean, project: "os" | "etc") {
  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({ ...a, connectionStatus: "연결됨", workStatus: "근무 중" }));
  const prompts: string[] = [];
  const engine = new CentralControlEngine({
    initialStore: initial,
    storage: createMemoryStorage(initial) as never,
    bridge: createMockBridge(async (req) => {
      prompts.push(req.prompt);
      return { ok: true, serviceId: req.serviceId, channelUsed: "mock", text: "작업을 마쳤습니다.", executedAt: new Date().toISOString() };
    }),
    onStoreChange: () => {},
  });
  let reviews = 0;
  engine.tosuniStage = {
    review: async () => {
      reviews += 1;
      return hold
        ? { hold: "판정: 이상" }
        : { release: { project, version: "1.1.46", command: "[토순이 명령] 1.1.46", issuedAt: "", headBefore: null, verdict: "판정: 통과" } };
    },
    verify: async () => "빌드 완료",
  };
  const task = await engine.createManualTask({ title: "수정", workerItems: [{ agentId: "claude", instruction: "코드 수정" }], project });
  await engine.enqueueAndExecuteTask(task.id, true);
  await new Promise((r) => setTimeout(r, 200));
  return { prompts, reviews, task: engine.getStore().tasks.find((t) => t.id === task.id)! };
}

test("업무 목록에서 검수 통과 시 명령을 내리고 빌드 결과를 보고한다", async () => {
  const { prompts, task } = await runWithStage(false, "os");
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /토순이 명령/);
  assert.equal(task.status, "NEEDS_USER_CONFIRMATION");
  assert.match(task.finalSummary, /빌드 완료/);
});

test("이상이면 명령이 없고, 기타 업무는 검수하지 않는다", async () => {
  const held = await runWithStage(true, "os");
  assert.equal(held.prompts.length, 1);
  assert.match(held.task.finalSummary, /보류/);
  const etc = await runWithStage(false, "etc");
  assert.equal(etc.reviews, 0);
});
