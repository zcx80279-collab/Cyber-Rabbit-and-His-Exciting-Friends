import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAndDispatchWorkOrder,
  resetWorkOrderStore,
} from '../server/controlCenter/workOrderService.ts';
import { resetMailboxStore } from '../server/controlCenter/mailboxService.ts';

const availability = async () => ({
  claude: { available: true },
  antigravity: { available: true },
  gpt: { available: true },
  gemini: { available: true },
  tosuni: { available: true },
});

function tag(payload: Record<string, unknown>): string {
  return `[AI_SUPPORT_REQUEST]${JSON.stringify(payload)}[/AI_SUPPORT_REQUEST]`;
}

async function run(
  handler: (p: { serviceId: string; prompt: string; systemInstruction?: string; contextMessages?: Array<{ from: string; content: string }> }) => Promise<{
    ok: boolean;
    text: string;
    errorMessage?: string;
  }>
) {
  resetWorkOrderStore();
  resetMailboxStore();
  const calls: string[] = [];
  const prompts: string[] = [];
  const created = await createAndDispatchWorkOrder(
    { title: '로그인 개발', instruction: '로그인 기능을 만들어 주세요', assignee: 'antigravity' },
    {
      probeAvailability: availability,
      executeAgent: async (p) => {
        calls.push(p.serviceId);
        prompts.push(p.prompt + '\n' + JSON.stringify(p.contextMessages ?? []));
        return handler(p);
      },
    }
  );
  return { created, calls, prompts };
}

test('업무 지시서: 부탁 → 도와주는 AI 실행 → 결과 반환 → 같은 담당자가 업무 재개', async () => {
  const { created, calls, prompts } = await run(async ({ serviceId, prompt }) => {
    if (serviceId === 'antigravity' && !prompt.includes('[업무 재개]')) {
      return {
        ok: true,
        text: `1차 작업 완료.\n${tag({ to: '토순이', type: 'code_review', summary: '코드 검수', instruction: '로그인 코드를 검수해 주세요' })}`,
      };
    }
    if (serviceId === 'tosuni') return { ok: true, text: '검수 결과: 문제 없음' };
    return { ok: true, text: '검수를 반영해 마무리했습니다.' };
  });

  assert.equal(created.ok, true);
  assert.deepEqual(calls.slice(0, 3), ['antigravity', 'tosuni', 'antigravity']);
  assert.match(prompts[2], /검수 결과: 문제 없음/);
  assert.equal(created.order.currentAssignee, 'antigravity');
  const record = created.order.collaborations?.[0];
  assert.equal(record?.responderId, 'tosuni');
  assert.equal(record?.status, 'RESUMED');
  assert.equal(record?.resultReturned, true);
  assert.equal(record?.resumedOriginalTask, true);
  assert.match(created.order.latestOutput ?? '', /마무리했습니다/);
});

test('업무 지시서: 도와주는 AI가 실패해도 업무는 유실 없이 이어진다', async () => {
  const { created, calls, prompts } = await run(async ({ serviceId, prompt }) => {
    if (serviceId === 'antigravity' && !prompt.includes('[업무 재개]')) {
      return { ok: true, text: tag({ to: '제미나이', summary: '자료 조사', instruction: '자료를 조사해 주세요' }) };
    }
    if (serviceId === 'gemini') return { ok: false, text: '', errorMessage: '연결 오류' };
    return { ok: true, text: '지원 없이 완료했습니다.' };
  });

  assert.deepEqual(calls.slice(0, 3), ['antigravity', 'gemini', 'antigravity']);
  assert.match(prompts[2], /지원 실패/);
  const record = created.order.collaborations?.[0];
  assert.equal(record?.status, 'FAILED');
  assert.equal(record?.resumedOriginalTask, true);
  assert.match(created.order.latestOutput ?? '', /완료했습니다/);
});

test('업무 지시서: 삭제 부탁은 실행하지 않고 권한 승인 대기로 멈춘다', async () => {
  const { created, calls } = await run(async () => ({
    ok: true,
    text: tag({ to: 'claude', summary: '정리', instruction: '오래된 파일을 삭제해 주세요' }),
  }));

  assert.deepEqual(calls, ['antigravity']);
  assert.equal(created.order.status, 'pending_permission');
  assert.equal(created.order.collaborations?.[0]?.status, 'NEEDS_APPROVAL');
});

test('업무 지시서: 부탁은 한 업무에 최대 3회까지만 실행된다', async () => {
  const { created, calls } = await run(async ({ serviceId }) =>
    serviceId === 'tosuni'
      ? { ok: true, text: '검수 의견' }
      : { ok: true, text: tag({ to: '토순이', summary: '또 검수', instruction: '다시 검수해 주세요' }) }
  );

  assert.equal(created.order.collaborations?.length, 3);
  assert.equal(calls.filter((c) => c === 'tosuni').length >= 3, true);
  assert.equal(created.order.collaborations?.filter((c) => c.responderId === 'tosuni').length, 3);
});

test('업무 지시서: 조사 결과는 토순이가 검수하고, 토순이가 안 되면 GPT가 검수한다', async () => {
  const first = await run(async ({ serviceId, prompt }) => {
    if (serviceId === 'antigravity' && !prompt.includes('[업무 재개]')) {
      return { ok: true, text: tag({ to: '제미나이', type: 'research', summary: '자료 조사', instruction: '자료를 조사해 주세요' }) };
    }
    if (serviceId === 'gemini') return { ok: true, text: '조사 결과' };
    if (serviceId === 'tosuni') return { ok: true, text: '판정: 통과\n일치합니다.' };
    return { ok: true, text: '완료했습니다.' };
  });
  assert.deepEqual(first.calls.slice(0, 4), ['antigravity', 'gemini', 'tosuni', 'antigravity']);
  assert.match(first.prompts[3], /토순이의 검수 의견/);
  assert.equal(first.created.order.collaborations?.[0]?.reviewVerdict, 'pass');

  const second = await run(async ({ serviceId, prompt }) => {
    if (serviceId === 'antigravity' && !prompt.includes('[업무 재개]')) {
      return { ok: true, text: tag({ to: '제미나이', type: 'research', summary: '자료 조사', instruction: '자료를 조사해 주세요' }) };
    }
    if (serviceId === 'gemini') return { ok: true, text: '조사 결과' };
    if (serviceId === 'tosuni') return { ok: false, text: '', errorMessage: '토순이 오류' };
    if (serviceId === 'gpt') return { ok: true, text: '판정: 보완 필요\n근거 부족' };
    return { ok: true, text: '보완해 완료했습니다.' };
  });
  assert.deepEqual(second.calls.slice(0, 5), ['antigravity', 'gemini', 'tosuni', 'gpt', 'antigravity']);
  const record = second.created.order.collaborations?.[0];
  assert.equal(record?.reviewerId, 'gpt');
  assert.equal(record?.reviewVerdict, 'revise');
});
