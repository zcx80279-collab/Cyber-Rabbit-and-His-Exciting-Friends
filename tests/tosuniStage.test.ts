import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CentralControlEngine,
  detectWorkConfirmationRequest,
} from '../src/modules/controlCenter/engine/centralEngine.ts';
import { isAwaitingPermissionApproval } from '../src/modules/controlCenter/components/MailReportActions.tsx';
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
    execute: async () => '저장 완료',

    verify: async () => "빌드 완료",
  };
  const task = await engine.createManualTask({ title: "수정", workerItems: [{ agentId: "claude", instruction: "코드 수정" }], project });
  await engine.enqueueAndExecuteTask(task.id, true);
  await new Promise((r) => setTimeout(r, 200));
  return { prompts, reviews, task: engine.getStore().tasks.find((t) => t.id === task.id)! };
}

test("업무 목록에서 검수 통과 시 명령을 내리고 빌드 결과를 보고한다", async () => {
  const { prompts, task } = await runWithStage(false, "os");
  assert.equal(prompts.length, 1); // 커밋·워크는 작업자에게 시키지 않음
  assert.ok(prompts.every((p) => !/토순이 명령/.test(p)));
  assert.equal(task.status, "NEEDS_USER_CONFIRMATION");
  assert.match(task.finalSummary, /빌드 완료/);
});

test("이상이 계속 반복되면 커밋 명령 없이 보류하고, 기타 업무는 검수하지 않는다", async () => {
  const held = await runWithStage(true, "os");
  // 초기 작업 1회 + 토순이 재작업 지시 2회, 커밋·워크 명령은 내리지 않음
  assert.equal(held.prompts.length, 3);
  assert.ok(held.prompts.slice(1).every((p) => /토순이 재작업 지시/.test(p)));
  assert.ok(held.prompts.every((p) => !/토순이 명령/.test(p)));
  assert.match(held.task.finalSummary, /보류/);
  const etc = await runWithStage(false, "etc");
  assert.equal(etc.reviews, 0);
});

test("검수 불통과 시 토순이가 재작업을 지시하고 재검수 통과 후 커밋·빌드 확인으로 이어진다", async () => {
  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({ ...a, connectionStatus: "연결됨", workStatus: "근무 중" }));
  const prompts: string[] = [];
  const engine = new CentralControlEngine({
    initialStore: initial,
    storage: createMemoryStorage(initial) as never,
    bridge: createMockBridge(async (req) => {
      prompts.push(req.prompt);
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: "mock",
        text: "결과: 완료\n오류 없음, 단위 테스트 327개 통과 확인했습니다.",
        executedAt: new Date().toISOString(),
      };
    }),
    onStoreChange: () => {},
  });

  let reviewCount = 0;
  engine.tosuniStage = {
    review: async () => {
      reviewCount += 1;
      if (reviewCount === 1) {
        return { hold: "판정: 이상\n경계 케이스 단위 테스트를 추가하세요." };
      }
      return {
        release: {
          project: "os",
          version: "1.1.66",
          command: "[토순이 명령] 1.1.66",
          issuedAt: "",
          headBefore: null,
          verdict: "판정: 통과",
        },
      };
    },
    execute: async () => '저장 완료',

    verify: async () => "빌드 완료",
  };

  const task = await engine.createManualTask({
    title: "재작업 검증",
    workerItems: [{ agentId: "claude", instruction: "기능 수정" }],
    project: "os",
  });
  await engine.enqueueAndExecuteTask(task.id, true);
  await new Promise((r) => setTimeout(r, 200));

  const updated = engine.getStore().tasks.find((t) => t.id === task.id)!;
  assert.equal(reviewCount, 2);
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /토순이 재작업 지시/);
  assert.ok(prompts.every((p) => !/토순이 명령/.test(p)));
  assert.equal(updated.status, "NEEDS_USER_CONFIRMATION");
  assert.match(updated.finalSummary, /빌드 완료/);
});

test("첨부파일·확인 단어가 포함된 정상 완료 보고는 첨부파일 요청으로 오분류하지 않고 토순이에게 자동 전달한다", async () => {
  const normalReport = [
    "# 작업 완료 보고서",
    "- 결과: 완료",
    "- 기존 첨부파일 기능 및 UI는 변경하지 않았습니다.",
    "- 오류 없음, 단위 테스트 327개 통과 확인",
    "- 추가 첨부파일은 필요하지 않습니다.",
  ].join("\n");

  const classified = detectWorkConfirmationRequest(normalReport);
  assert.equal(classified.isConfirmation, false);

  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({ ...a, connectionStatus: "연결됨", workStatus: "근무 중" }));
  const engine = new CentralControlEngine({
    initialStore: initial,
    storage: createMemoryStorage(initial) as never,
    bridge: createMockBridge(async (req) => ({
      ok: true,
      serviceId: req.serviceId,
      channelUsed: "mock",
      text: normalReport,
      executedAt: new Date().toISOString(),
    })),
    onStoreChange: () => {},
  });

  let reviewCalls = 0;
  engine.tosuniStage = {
    review: async () => {
      reviewCalls += 1;
      return {
        release: {
          project: "os",
          version: "1.1.66",
          command: "[토순이 명령] 1.1.66",
          issuedAt: "",
          headBefore: null,
          verdict: "판정: 통과",
        },
      };
    },
    execute: async () => '저장 완료',

    verify: async () => "빌드 완료",
  };

  const task = await engine.createManualTask({
    title: "정상 완료 자동 전달 검증",
    workerItems: [{ agentId: "claude", instruction: "오류 수정" }],
    project: "os",
  });
  await engine.enqueueAndExecuteTask(task.id, true);
  await new Promise((r) => setTimeout(r, 200));

  const updated = engine.getStore().tasks.find((t) => t.id === task.id)!;
  assert.equal(reviewCalls, 1);
  assert.equal(updated.status, "NEEDS_USER_CONFIRMATION");
  assert.equal(updated.confirmationRequest, undefined);
});

test("승인 규칙(삭제·공개 배포·비용·권한 변경·범위 외 작업)과 실제 첨부파일 요청만 사용자 확인 요청으로 분류한다", async () => {
  assert.equal(
    detectWorkConfirmationRequest("기존 백업 폴더를 삭제하려면 사용자 승인이 필요합니다.").isConfirmation,
    true
  );
  assert.equal(
    detectWorkConfirmationRequest("유료 API 사용으로 비용 발생이 예상되어 승인을 요청합니다.").isConfirmation,
    true
  );
  assert.equal(
    detectWorkConfirmationRequest("업무 범위 외 작업이라 진행해도 될까요?").isConfirmation,
    true
  );
  assert.equal(
    detectWorkConfirmationRequest("권한 변경 승인이 필요합니다.").isConfirmation,
    true
  );
  assert.equal(
    detectWorkConfirmationRequest("공개 배포 승인을 요청합니다.").isConfirmation,
    true
  );
  assert.equal(
    detectWorkConfirmationRequest("작업을 진행하려면 오류 화면 스크린샷을 첨부해 주세요.").kind,
    "attachment"
  );
  assert.equal(
    detectWorkConfirmationRequest("기존 기능은 삭제하지 않았고 오류 없음 확인했습니다.").isConfirmation,
    false
  );

  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({ ...a, connectionStatus: "연결됨", workStatus: "근무 중" }));
  const engine = new CentralControlEngine({
    initialStore: initial,
    storage: createMemoryStorage(initial) as never,
    bridge: createMockBridge(async (req) => ({
      ok: true,
      serviceId: req.serviceId,
      channelUsed: "mock",
      text: "기존 데이터를 삭제하려면 사용자 승인이 필요합니다.",
      executedAt: new Date().toISOString(),
    })),
    onStoreChange: () => {},
  });
  let reviewCalls = 0;
  engine.tosuniStage = {
    review: async () => {
      reviewCalls += 1;
      return { hold: "판정: 이상" };
    },
    execute: async () => '저장 완료',

    verify: async () => "빌드 완료",
  };

  const task = await engine.createManualTask({
    title: "승인 규칙 확인",
    workerItems: [{ agentId: "claude", instruction: "정리 작업" }],
    project: "os",
  });
  await engine.enqueueAndExecuteTask(task.id, true);
  await new Promise((r) => setTimeout(r, 150));

  const updated = engine.getStore().tasks.find((t) => t.id === task.id)!;
  assert.equal(reviewCalls, 0);
  assert.equal(updated.status, "WORK_CONFIRMATION_REQUESTED");
  assert.equal(updated.confirmationRequest?.kind, "permission");
});

test("수동 토순이 전달(forwardTaskToTosuni)로 업무를 토순이 검수에 보낼 수 있다", async () => {
  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({ ...a, connectionStatus: "연결됨", workStatus: "근무 중" }));
  const prompts: string[] = [];
  const engine = new CentralControlEngine({
    initialStore: initial,
    storage: createMemoryStorage(initial) as never,
    bridge: createMockBridge(async (req) => {
      prompts.push(req.prompt);
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: "mock",
        text: "커밋과 워크플로 실행 완료",
        executedAt: new Date().toISOString(),
      };
    }),
    onStoreChange: () => {},
  });

  let reviewCalls = 0;
  engine.tosuniStage = {
    review: async () => {
      reviewCalls += 1;
      return {
        release: {
          project: "os",
          version: "1.1.66",
          command: "[토순이 명령] 1.1.66",
          issuedAt: "",
          headBefore: null,
          verdict: "판정: 통과",
        },
      };
    },
    execute: async () => '저장 완료',

    verify: async () => "빌드 완료",
  };

  let callNo = 0;
  const engineWithConfirm = new CentralControlEngine({
    initialStore: initial,
    storage: createMemoryStorage(initial) as never,
    bridge: createMockBridge(async (req) => {
      callNo += 1;
      prompts.push(req.prompt);
      if (callNo === 1) {
        return {
          ok: true,
          serviceId: req.serviceId,
          channelUsed: "mock",
          text: "오류 화면 스크린샷을 첨부해 주세요.",
          executedAt: new Date().toISOString(),
        };
      }
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: "mock",
        text: "커밋과 워크플로 실행 완료",
        executedAt: new Date().toISOString(),
      };
    }),
    onStoreChange: () => {},
  });
  engineWithConfirm.tosuniStage = engine.tosuniStage;

  const task = await engineWithConfirm.createManualTask({
    title: "수동 전달 검증",
    workerItems: [{ agentId: "claude", instruction: "수정 작업" }],
    project: "os",
  });
  await engineWithConfirm.enqueueAndExecuteTask(task.id, true);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(reviewCalls, 0);
  assert.equal(engineWithConfirm.getStore().tasks.find((t) => t.id === task.id)?.status, "WORK_CONFIRMATION_REQUESTED");

  const forwarded = await engineWithConfirm.forwardTaskToTosuni(task.id, true);
  assert.equal(forwarded.ok, true);
  assert.equal(reviewCalls, 1);
  assert.equal(prompts.length, 1); // 커밋·워크는 작업자에게 시키지 않음
  assert.ok(prompts.every((p) => !/토순이 명령/.test(p)));
  assert.equal(forwarded.task?.status, "NEEDS_USER_CONFIRMATION");
  assert.equal(forwarded.task?.confirmationRequest, undefined);
  assert.match(forwarded.task?.finalSummary ?? "", /빌드 완료/);
});

test("권한 요청 시 권한 수락 버튼 대상이 되고, 수락하면 permissionGranted=true로 하던 작업을 이어한다", async () => {
  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({ ...a, connectionStatus: "연결됨", workStatus: "근무 중" }));
  const seenGrants: Array<boolean | undefined> = [];

  const engine = new CentralControlEngine({
    initialStore: initial,
    storage: createMemoryStorage(initial) as never,
    bridge: createMockBridge(async (req) => {
      seenGrants.push(req.permissionGranted);
      if (!req.permissionGranted) {
        return {
          ok: false,
          serviceId: req.serviceId,
          channelUsed: "mock",
          text: "",
          errorCode: "PERMISSION_DENIED",
          errorMessage: "Antigravity가 명령 실행 권한을 얻지 못해 작업을 마치지 못했습니다.",
          executedAt: new Date().toISOString(),
        };
      }
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: "mock",
        text: "결과: 완료\n권한 수락 후 첨부파일 표시 오류를 수정하고 테스트를 통과했습니다.",
        executedAt: new Date().toISOString(),
      };
    }),
    onStoreChange: () => {},
  });

  let reviewCalls = 0;
  engine.tosuniStage = {
    review: async () => {
      reviewCalls += 1;
      return {
        release: {
          project: "os",
          version: "1.1.71",
          command: "[토순이 명령] 1.1.71",
          issuedAt: "",
          headBefore: null,
          verdict: "판정: 통과",
        },
      };
    },
    execute: async () => '저장 완료',

    verify: async () => "빌드 완료",
  };

  const task = await engine.createManualTask({
    title: "첨부파일 표시 오류 수정",
    workerItems: [{ agentId: "antigravity", instruction: "첨부파일 표시 오류 수정" }],
    project: "os",
  });
  await engine.enqueueAndExecuteTask(task.id, true);
  await new Promise((r) => setTimeout(r, 120));

  const paused = engine.getStore().tasks.find((t) => t.id === task.id)!;
  assert.equal(paused.status, "WORK_CONFIRMATION_REQUESTED");
  assert.equal(isAwaitingPermissionApproval(paused), true);
  assert.equal(reviewCalls, 0);

  // 과거 ERROR로 저장된 권한 거부 업무도 권한 수락 버튼 대상이 된다
  assert.equal(
    isAwaitingPermissionApproval({
      ...paused,
      status: "ERROR",
      lastErrorCode: "EXECUTION_FAILED",
      lastErrorMessage: "Antigravity가 명령 실행 권한을 얻지 못해 작업을 마치지 못했습니다. permissions.allow",
    }),
    true
  );

  // 사용자가 '권한 수락' 버튼 클릭
  const resumed = await engine.submitWorkConfirmationResponse({
    taskId: task.id,
    note: "관리자가 권한 요청을 수락했습니다. 중단된 작업을 이어서 진행하세요.",
    permissionGranted: true,
    resumeAfter: true,
  });
  assert.equal(resumed.ok, true);
  await new Promise((r) => setTimeout(r, 200));

  const finished = engine.getStore().tasks.find((t) => t.id === task.id)!;
  assert.equal(seenGrants[0], false);
  assert.equal(seenGrants[1], true);
  assert.equal(reviewCalls, 1);
  assert.equal(finished.status, "NEEDS_USER_CONFIRMATION");
  assert.match(finished.finalSummary, /빌드 완료/);
});

test("강제 커밋·워크(forceCommitAndWorkflow)는 토순이 검수를 건너뛰고 즉시 실행·검증한다", async () => {
  const initial = createInitialStore();
  initial.agents = initial.agents.map((a) => ({ ...a, connectionStatus: "연결됨", workStatus: "근무 중" }));
  const engine = new CentralControlEngine({
    initialStore: initial,
    storage: createMemoryStorage(initial) as never,
    bridge: createMockBridge(async (req) => ({
      ok: true,
      serviceId: req.serviceId,
      channelUsed: "mock",
      text: "작업 완료",
      executedAt: new Date().toISOString(),
    })),
    onStoreChange: () => {},
  });

  let reviewCalls = 0;
  let forceCalls = 0;
  let verifyCalls = 0;
  engine.tosuniStage = {
    review: async () => {
      reviewCalls += 1;
      return { hold: "판정: 이상" };
    },
    execute: async () => "저장 완료",
    forceExecute: async (project) => {
      forceCalls += 1;
      return {
        result: "저장 완료 (abc1234), 1.1.78 배포 시작",
        release: {
          project,
          version: "1.1.78",
          command: "[토순이 명령] 1.1.78",
          issuedAt: new Date().toISOString(),
          headBefore: "0000000",
          verdict: "판정: 강제 커밋·워크 명령",
        },
      };
    },
    verify: async () => {
      verifyCalls += 1;
      return "빌드 완료: 1.1.78 릴리스 확인";
    },
  };

  const task = await engine.createManualTask({
    title: "강제 커밋 테스트",
    workerItems: [{ agentId: "claude", instruction: "수정 작업" }],
    project: "os",
  });
  await engine.enqueueAndExecuteTask(task.id, true);
  await new Promise((r) => setTimeout(r, 150));

  const reviewBeforeForce = reviewCalls;
  const forced = await engine.forceCommitAndWorkflow(task.id);
  assert.equal(forced.ok, true);
  assert.equal(reviewCalls, reviewBeforeForce);
  assert.equal(forceCalls, 1);
  assert.equal(verifyCalls, 1);
  assert.equal(forced.task?.status, "NEEDS_USER_CONFIRMATION");
  assert.match(forced.task?.finalSummary ?? "", /빌드 완료/);
  assert.match(forced.task?.finalReport ?? "", /\[토순이 강제 커밋·워크\]/);
});
