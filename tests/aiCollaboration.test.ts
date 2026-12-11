import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectCollaborationRows,
  toCollaborationBarRow,
} from '../src/modules/controlCenter/components/collaborationBar.ts';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import {
  MAX_SUPPORT_ROUNDS,
  buildCollaborationProtocolInstruction,
  parseSupportRequest,
  requiresApprovalForSupportRequest,
  resolveAiAlias,
} from '../src/modules/controlCenter/engine/collaborationRelay.ts';
import type { RuntimeBridge } from '../src/modules/controlCenter/runtime/runtimeBridge.ts';
import {
  createInitialStore,
  createSharedRepository,
} from '../src/modules/controlCenter/storage/sharedRepository.ts';
import type {
  AiCollaborationRecord,
  AIServiceId,
  ConnectorProbeResult,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
  SharedControlStore,
} from '../src/modules/controlCenter/types/controlCenter.ts';

const ALL_IDS: AIServiceId[] = ['gpt', 'gemini', 'claude', 'antigravity', 'gemini_work', 'tosuni'];

function tag(payload: Record<string, unknown>): string {
  return `[AI_SUPPORT_REQUEST]${JSON.stringify(payload)}[/AI_SUPPORT_REQUEST]`;
}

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

async function createHarness(
  handler: (req: ExecuteConnectorRequest, callIndex: number) => Promise<ExecuteConnectorResponse>
) {
  let persisted: SharedControlStore | null = null;
  const calls: ExecuteConnectorRequest[] = [];
  const probes = Object.fromEntries(ALL_IDS.map((id) => [id, makeProbe(id)])) as Record<
    AIServiceId,
    ConnectorProbeResult
  >;
  const bridge: RuntimeBridge = {
    isDesktop: () => false,
    getRuntimeInfo: async () => ({
      runtimeKind: 'web-preview',
      platform: 'linux',
      desktopBridgeAvailable: false,
      serverApiAvailable: true,
      appVersion: '1.0.3',
    }),
    probeConnectors: async () => ({ connectors: probes, probedAt: new Date().toISOString() }),
    executeConnector: async (req) => {
      calls.push(req);
      return handler(req, calls.length - 1);
    },
    loadStore: async () => persisted,
    saveStore: async (s) => {
      persisted = JSON.parse(
        JSON.stringify({ ...s, lastSavedAt: new Date().toISOString() })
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
  const engine = new CentralControlEngine({
    initialStore: createInitialStore(),
    storage: createSharedRepository(bridge),
    bridge,
    onStoreChange: () => {},
  });
  await engine.refreshConnectorProbes();
  return { engine, calls };
}

function ok(req: ExecuteConnectorRequest, text: string): ExecuteConnectorResponse {
  return {
    ok: true,
    serviceId: req.serviceId,
    channelUsed: `channel:${req.serviceId}`,
    modelUsed: null,
    text,
    executedAt: new Date().toISOString(),
  };
}

async function runWorkOrder(engine: CentralControlEngine, targetAiId: AIServiceId) {
  const result = await engine.dispatchCommand({
    commandText: '로그인 기능을 개발해 주세요',
    targetMode: 'individual',
    targetAiId,
    chatMode: 'work_order',
    maxHops: 2,
    userApprovedExecution: true,
  });
  const task = engine.getStore().tasks.find((t) => t.id === result.taskId);
  assert.ok(task, '업무가 만들어져야 합니다');
  return task;
}

test('부탁 문구 읽기: 한글 별명을 AI 아이디로 바꾸고 문구를 걷어낸다', () => {
  assert.equal(resolveAiAlias('토순이'), 'tosuni');
  assert.equal(resolveAiAlias('GPT'), 'gpt');
  assert.equal(resolveAiAlias('제미나이'), 'gemini');
  assert.equal(resolveAiAlias('안티그라비티'), 'antigravity');
  assert.equal(resolveAiAlias('클로드'), 'claude');
  assert.equal(resolveAiAlias('모르는AI'), null);

  const parsed = parseSupportRequest(
    `여기까지 했습니다.\n${tag({ to: '토순이', type: 'code_review', summary: '검수 요청', instruction: '로그인 코드를 검수해 주세요' })}`,
    { requesterId: 'antigravity' }
  );
  assert.equal(parsed.kind, 'request');
  if (parsed.kind === 'request') {
    assert.equal(parsed.responderId, 'tosuni');
    assert.equal(parsed.requestType, 'code_review');
    assert.equal(parsed.cleanedText, '여기까지 했습니다.');
  }
});

test('부탁 문구 읽기: 자기 자신·모르는 AI·깨진 형식은 무시하고, 문구 없으면 none', () => {
  assert.equal(parseSupportRequest('그냥 답변', { requesterId: 'gpt' }).kind, 'none');
  assert.equal(
    parseSupportRequest(tag({ to: 'gpt', instruction: 'x' }), { requesterId: 'gpt' }).kind,
    'invalid'
  );
  assert.equal(
    parseSupportRequest(tag({ to: '없는AI', instruction: 'x' }), { requesterId: 'gpt' }).kind,
    'invalid'
  );
  assert.equal(
    parseSupportRequest('[AI_SUPPORT_REQUEST]{깨짐[/AI_SUPPORT_REQUEST]', { requesterId: 'gpt' })
      .kind,
    'invalid'
  );
});

test('승인 검사: 삭제·배포·비용 부탁은 막고, 검수·조사 부탁은 통과', () => {
  assert.equal(
    requiresApprovalForSupportRequest({ summary: '파일 정리', instruction: '오래된 파일을 삭제해 주세요' }),
    true
  );
  assert.equal(
    requiresApprovalForSupportRequest({ summary: '배포', instruction: '공개 배포를 진행해 주세요' }),
    true
  );
  assert.equal(
    requiresApprovalForSupportRequest({ summary: '검수', instruction: '삭제 로직을 검수해 주세요' }),
    false
  );
  assert.equal(
    requiresApprovalForSupportRequest({ summary: '조사', instruction: '로그인 방식을 조사해 주세요' }),
    false
  );
});

test('안내문: 자기 자신은 빼고 남은 횟수를 알려 주며, 횟수가 없으면 비운다', () => {
  const text = buildCollaborationProtocolInstruction(
    'antigravity',
    [
      { id: 'antigravity', name: '안티그라비티' },
      { id: 'tosuni', name: '토순이', role: '검수' },
    ],
    2
  );
  assert.match(text, /토순이/);
  assert.doesNotMatch(text, /id: antigravity/);
  assert.match(text, /남은 부탁 횟수: 2회/);
  assert.equal(buildCollaborationProtocolInstruction('gpt', [], 3), '');
  assert.equal(
    buildCollaborationProtocolInstruction('gpt', [{ id: 'tosuni', name: '토순이' }], 0),
    ''
  );
});

test('협업 흐름: 부탁 → 도와주는 AI 실행 → 결과 반환 → 같은 담당자가 업무 재개', async () => {
  const { engine, calls } = await createHarness(async (req) => {
    if (req.serviceId === 'antigravity' && !req.prompt.includes('[업무 재개]')) {
      return ok(
        req,
        `1차 작업 완료.\n${tag({ to: '토순이', type: 'code_review', summary: '코드 검수', instruction: '로그인 코드를 검수해 주세요' })}`
      );
    }
    if (req.serviceId === 'tosuni') return ok(req, '검수 결과: 문제 없음');
    return ok(req, '검수 결과를 반영해 마무리했습니다.');
  });

  const task = await runWorkOrder(engine, 'antigravity');

  assert.deepEqual(
    calls.map((c) => c.serviceId),
    ['antigravity', 'tosuni', 'antigravity']
  );
  assert.match(calls[1].prompt, /로그인 코드를 검수해 주세요/);
  const resumeCtx = JSON.stringify(calls[2].contextMessages);
  assert.match(resumeCtx, /검수 결과: 문제 없음/);
  assert.match(resumeCtx, /1차 작업 완료/);

  assert.deepEqual(task.assignedAgentIds, ['antigravity']);
  assert.equal(task.collaborations?.length, 1);
  const record = task.collaborations![0];
  assert.equal(record.requesterId, 'antigravity');
  assert.equal(record.responderId, 'tosuni');
  assert.equal(record.status, 'RESUMED');
  assert.equal(record.resultReturned, true);
  assert.equal(record.resumedOriginalTask, true);
  assert.match(task.latestOutput ?? task.finalSummary, /마무리했습니다/);
});

test('협업 실패: 도와주는 AI가 실패해도 업무는 유실 없이 이어진다', async () => {
  const { engine, calls } = await createHarness(async (req) => {
    if (req.serviceId === 'antigravity' && !req.prompt.includes('[업무 재개]')) {
      return ok(req, tag({ to: '제미나이', type: 'research', summary: '자료 조사', instruction: '기술 자료를 조사해 주세요' }));
    }
    if (req.serviceId === 'gemini') {
      return {
        ok: false,
        serviceId: 'gemini',
        channelUsed: null,
        text: '',
        errorCode: 'EXECUTION_FAILED',
        errorMessage: '제미나이 연결 오류',
        executedAt: new Date().toISOString(),
      };
    }
    return ok(req, '지원 없이 진행해 완료했습니다.');
  });

  const task = await runWorkOrder(engine, 'antigravity');

  assert.deepEqual(
    calls.map((c) => c.serviceId),
    ['antigravity', 'gemini', 'antigravity']
  );
  assert.match(JSON.stringify(calls[2].contextMessages), /지원 실패 사유/);
  const record = task.collaborations![0];
  assert.equal(record.status, 'FAILED');
  assert.equal(record.resultReturned, false);
  assert.equal(record.resumedOriginalTask, true);
  assert.match(task.latestOutput ?? task.finalSummary, /완료했습니다/);
});

test('승인 규칙: 삭제 부탁은 자동 실행하지 않고 승인 대기로 멈춘다', async () => {
  const { engine, calls } = await createHarness(async (req) =>
    ok(req, tag({ to: 'claude', type: 'general_support', summary: '정리', instruction: '오래된 파일을 삭제해 주세요' }))
  );

  const task = await runWorkOrder(engine, 'antigravity');

  assert.deepEqual(calls.map((c) => c.serviceId), ['antigravity']);
  assert.equal(task.collaborations?.[0]?.status, 'NEEDS_APPROVAL');
});

test('안전장치: 부탁은 한 업무에 최대 횟수까지만 실행된다', async () => {
  const { engine, calls } = await createHarness(async (req) => {
    if (req.serviceId === 'tosuni') return ok(req, '검수 의견');
    return ok(req, tag({ to: '토순이', summary: '또 검수', instruction: '다시 검수해 주세요' }));
  });

  const task = await runWorkOrder(engine, 'antigravity');

  assert.equal(task.collaborations?.length, MAX_SUPPORT_ROUNDS);
  assert.equal(calls.filter((c) => c.serviceId === 'tosuni').length, MAX_SUPPORT_ROUNDS);
});

test('일반 대화에서는 협업 기능이 꺼져 있다', async () => {
  const { engine, calls } = await createHarness(async (req) =>
    ok(req, tag({ to: '토순이', summary: '검수', instruction: '검수해 주세요' }))
  );
  await engine.dispatchCommand({
    commandText: '안녕',
    targetMode: 'individual',
    targetAiId: 'gpt',
    chatMode: 'chat',
    maxHops: 2,
    userApprovedExecution: true,
  });
  assert.equal(calls.filter((c) => c.serviceId === 'tosuni').length, 0);
});

test('화면 막대: 요청한 AI·받은 AI·상태·결과·재개 여부를 계산한다', () => {
  const base: AiCollaborationRecord = {
    id: 'c1',
    taskId: 't1',
    round: 1,
    requesterId: 'antigravity',
    responderId: 'tosuni',
    requestType: 'code_review',
    requestSummary: '코드 검수',
    instruction: '검수',
    status: 'IN_PROGRESS',
    resultReturned: false,
    resumedOriginalTask: false,
    createdAt: '2026-12-10T01:00:00.000Z',
  };
  const active = toCollaborationBarRow(base);
  assert.equal(active.requesterName, '안티그라비티');
  assert.equal(active.responderName, '토순이');
  assert.equal(active.statusLabel, '지원 작업 중');
  assert.equal(active.resultLabel, '대기 중');
  assert.equal(active.resumeLabel, '대기');
  assert.equal(active.isActive, true);

  const done = toCollaborationBarRow({
    ...base,
    id: 'c2',
    status: 'RESUMED',
    resultReturned: true,
    resumedOriginalTask: true,
    createdAt: '2026-12-10T00:00:00.000Z',
  });
  assert.equal(done.resultLabel, '반환 완료 ✓');
  assert.equal(done.resumeLabel, '재개 완료 ✓');
  assert.equal(done.tone, 'done');

  const failed = toCollaborationBarRow({ ...base, id: 'c3', status: 'FAILED' });
  assert.equal(failed.resultLabel, '실패 ✕');
  assert.equal(failed.tone, 'failed');

  const rows = collectCollaborationRows([
    { collaborations: [done, base].map((r) => ({ ...base, id: r.id, status: r.id === 'c2' ? 'RESUMED' : 'IN_PROGRESS', createdAt: r.createdAt })) },
  ]);
  assert.equal(rows[0].id, 'c1', '진행 중인 협업이 위에 옵니다');
});

test('검수: 조사 결과는 토순이가 검수하고, 검수 의견이 재개 문구에 들어간다', async () => {
  const { engine, calls } = await createHarness(async (req) => {
    if (req.serviceId === 'antigravity' && !req.prompt.includes('[업무 재개]')) {
      return ok(req, tag({ to: '제미나이', type: 'research', summary: '자료 조사', instruction: '기술 자료를 조사해 주세요' }));
    }
    if (req.serviceId === 'gemini') return ok(req, '조사 결과: A 방식 추천');
    if (req.serviceId === 'tosuni') return ok(req, '판정: 통과\n요청과 일치합니다.');
    return ok(req, '검수를 반영해 완료했습니다.');
  });

  const task = await runWorkOrder(engine, 'antigravity');

  assert.deepEqual(
    calls.map((c) => c.serviceId),
    ['antigravity', 'gemini', 'tosuni', 'antigravity']
  );
  assert.match(calls[2].prompt, /도움 결과 검수/);
  assert.match(JSON.stringify(calls[2].contextMessages), /조사 결과: A 방식 추천/);
  assert.match(JSON.stringify(calls[3].contextMessages), /토순이의 검수 의견/);
  const record = task.collaborations![0];
  assert.equal(record.reviewerId, 'tosuni');
  assert.equal(record.reviewVerdict, 'pass');
  assert.equal(record.status, 'RESUMED');
});

test('검수: 토순이가 안 되면 GPT가 이어서 검수한다', async () => {
  const { engine, calls } = await createHarness(async (req) => {
    if (req.serviceId === 'antigravity' && !req.prompt.includes('[업무 재개]')) {
      return ok(req, tag({ to: '제미나이', type: 'research', summary: '자료 조사', instruction: '기술 자료를 조사해 주세요' }));
    }
    if (req.serviceId === 'gemini') return ok(req, '조사 결과');
    if (req.serviceId === 'tosuni') {
      return { ok: false, serviceId: 'tosuni', channelUsed: null, text: '', errorCode: 'EXECUTION_FAILED', errorMessage: '토순이 오류', executedAt: new Date().toISOString() };
    }
    if (req.serviceId === 'gpt') return ok(req, '판정: 보완 필요\n근거가 부족합니다.');
    return ok(req, '보완해서 완료했습니다.');
  });

  const task = await runWorkOrder(engine, 'antigravity');

  assert.deepEqual(
    calls.map((c) => c.serviceId),
    ['antigravity', 'gemini', 'tosuni', 'gpt', 'antigravity']
  );
  const record = task.collaborations![0];
  assert.equal(record.reviewerId, 'gpt');
  assert.equal(record.reviewVerdict, 'revise');
});

test('검수: 검수 요청(code_review) 자체는 다시 검수하지 않고, 검수 담당이 모두 실패해도 업무는 이어진다', async () => {
  const { engine, calls } = await createHarness(async (req) => {
    if (req.serviceId === 'antigravity' && !req.prompt.includes('[업무 재개]')) {
      return ok(req, tag({ to: '제미나이', type: 'code_review', summary: '검수', instruction: '코드를 검수해 주세요' }));
    }
    return ok(req, '완료');
  });
  await runWorkOrder(engine, 'antigravity');
  assert.deepEqual(calls.map((c) => c.serviceId), ['antigravity', 'gemini', 'antigravity']);

  const failing = await createHarness(async (req) => {
    if (req.serviceId === 'antigravity' && !req.prompt.includes('[업무 재개]')) {
      return ok(req, tag({ to: '제미나이', type: 'research', summary: '조사', instruction: '조사해 주세요' }));
    }
    if (req.serviceId === 'tosuni' || req.serviceId === 'gpt') {
      return { ok: false, serviceId: req.serviceId, channelUsed: null, text: '', errorCode: 'EXECUTION_FAILED', errorMessage: '불가', executedAt: new Date().toISOString() };
    }
    return ok(req, '결과');
  });
  const task = await runWorkOrder(failing.engine, 'antigravity');
  assert.equal(task.collaborations![0].reviewVerdict, 'failed');
  assert.equal(task.collaborations![0].resumedOriginalTask, true);
});

test('검수·재개: 결과 속의 "코드를 작성…" 같은 말이 코딩 금지 직무 제한을 잘못 건드리지 않는다 (실검증에서 발견된 오류)', async () => {
  const { detectRequestedCapabilities } = await import('../src/modules/controlCenter/engine/aiRolePermissions.ts');
  const { buildSupportReviewPrompt, buildSupportPrompt, buildResumeAfterSupportPrompt } = await import(
    '../src/modules/controlCenter/engine/collaborationRelay.ts'
  );
  const quoted = '코드를 작성하거나 수정하지 않았습니다. 소스 코드 수정은 하지 않았습니다.';
  // 인용문은 프롬프트에 들어가지 않으므로 어떤 제한도 감지되지 않는다.
  assert.equal(detectRequestedCapabilities(buildSupportReviewPrompt({ requesterName: '클로드', responderName: '안티그라비티' })).size, 0);
  assert.equal(detectRequestedCapabilities(buildSupportPrompt({ requesterName: '클로드', taskTitle: '업무', instruction: '개념을 설명해 주세요' })).size, 0);
  assert.equal(
    detectRequestedCapabilities(buildResumeAfterSupportPrompt({ originalPrompt: '조사 업무', responderName: '제미나이', succeeded: true })).size,
    0
  );
  // 같은 인용문이 프롬프트에 직접 들어가면 감지된다(= 예전 방식이 오류였던 이유).
  assert.ok(detectRequestedCapabilities(`검수하세요\n${quoted}`).has('direct_coding'));
});

test('검수: 코딩이 제한된 토순이도 코드 이야기가 들어간 결과를 검수할 수 있다', async () => {
  const { evaluateAgentTaskPermission } = await import('../src/modules/controlCenter/engine/aiRolePermissions.ts');
  const { buildSupportReviewPrompt } = await import('../src/modules/controlCenter/engine/collaborationRelay.ts');
  const check = evaluateAgentTaskPermission({
    serviceId: 'tosuni',
    prompt: buildSupportReviewPrompt({ requesterName: '클로드', responderName: '안티그라비티' }),
    contextMessages: [{ from: '안티그라비티의 결과', content: '코드를 작성하거나 수정하지 않았습니다.' }],
  });
  assert.equal(check.allowed, true);
});
