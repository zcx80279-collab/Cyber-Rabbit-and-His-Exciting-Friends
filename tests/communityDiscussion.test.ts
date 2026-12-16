import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DiscussionRunner,
  TurnApiError,
  buildSystemPrompt,
  buildTranscript,
  parseEnd,
  type CallTurn,
  type RunOptions,
  type TurnSpeaker,
} from '../src/modules/community/discussionEngine.ts';
import { DEFAULT_LIMITS, END_TAG } from '../src/modules/community/defaults.ts';
import type { CommunityMessage, SafetyLimits } from '../src/modules/community/types.ts';

const speakers: TurnSpeaker[] = [
  { id: 'a', name: '루미', provider: 'gpt', model: 'gpt-4o-mini', systemPrompt: 'sys-a' },
  { id: 'b', name: '율리', provider: 'gemini', model: 'gemini-2.5-flash', systemPrompt: 'sys-b' },
];
const names: Record<string, string> = { user: '나', a: '루미', b: '율리' };
const nameOf = (id: string) => names[id] ?? id;
const noSleep = async () => {};

function userMsg(text: string): CommunityMessage {
  return { id: `u_${text}`, author: 'user', text, at: 1 };
}

function setup(over: Partial<RunOptions> & { limits?: Partial<SafetyLimits> } = {}) {
  const out: CommunityMessage[] = [];
  const opts: RunOptions = {
    speakers,
    history: [userMsg('시작해 보자')],
    nameOf,
    limits: { ...DEFAULT_LIMITS, ...(over.limits ?? {}) },
    callTurn: async () => ({ text: '의견', inputTokens: 10, outputTokens: 5 }),
    onMessage: (m) => out.push(m),
    sleep: noSleep,
    ...over,
  } as RunOptions;
  opts.limits = { ...DEFAULT_LIMITS, ...(over.limits ?? {}) };
  return { opts, out };
}

test('기본 최대 6턴이고, 6턴을 반드시 채워야 하는 것은 아니다', async () => {
  assert.equal(DEFAULT_LIMITS.maxTurns, 6);

  const full = setup();
  const r1 = await new DiscussionRunner().runAuto(full.opts);
  assert.equal(r1.reason, 'max_turns');
  assert.equal(r1.turns, 6);
  assert.deepEqual(full.out.map((m) => m.author), ['a', 'b', 'a', 'b', 'a', 'b']);

  let n = 0;
  const early = setup({
    callTurn: async () => ({ text: ++n === 2 ? `동의합니다 ${END_TAG}` : '의견', inputTokens: 1, outputTokens: 1 }),
  });
  const r2 = await new DiscussionRunner().runAuto(early.opts);
  assert.equal(r2.reason, 'ended');
  assert.equal(r2.turns, 2);
  assert.equal(early.out.at(-1)?.text, '동의합니다'); // 종료 태그는 화면에 남지 않는다
});

test('parseEnd: 종료 태그 제거와 종료 판정', () => {
  assert.deepEqual(parseEnd(`좋아요 ${END_TAG}`), { text: '좋아요', ended: true });
  assert.deepEqual(parseEnd('계속 이야기해요'), { text: '계속 이야기해요', ended: false });
});

test('개별 호출은 지정한 AI 한 명만 한 번 답변한다', async () => {
  const { opts, out } = setup();
  const r = await new DiscussionRunner().runSingle(opts, 'b');
  assert.equal(r.turns, 1);
  assert.deepEqual(out.map((m) => m.author), ['b']);
  const none = await new DiscussionRunner().runSingle(opts, 'zzz');
  assert.equal(none.reason, 'no_speakers');
});

test('발언 순서는 마지막 발언자 다음부터 이어진다', async () => {
  const { opts, out } = setup({ lastSpeakerId: 'a', limits: { maxTurns: 3 } });
  await new DiscussionRunner().runAuto(opts);
  assert.deepEqual(out.map((m) => m.author), ['b', 'a', 'b']);
});

test('중지 버튼: 진행 중 요청을 끊고, 늦게 온 응답은 버리며, 다음 호출을 예약하지 않는다', async () => {
  let calls = 0;
  const runner = new DiscussionRunner();
  const { opts, out } = setup({
    callTurn: (req) =>
      new Promise((resolve, reject) => {
        calls++;
        req.signal.addEventListener('abort', () => reject(new Error('aborted')));
        setTimeout(() => resolve({ text: '늦은 응답', inputTokens: 1, outputTokens: 1 }), 30);
      }),
  });
  const p = runner.runAuto(opts);
  setTimeout(() => runner.stop('user_stop'), 5);
  const r = await p;
  assert.equal(r.reason, 'user_stop');
  assert.equal(out.length, 0);
  await new Promise((res) => setTimeout(res, 80));
  assert.equal(calls, 1, '중단 뒤 추가 API 호출이 없어야 한다');
  assert.equal(runner.running, false);
});

test('응답이 abort 신호를 무시하고 그대로 도착해도 중단 뒤에는 저장·추가 호출하지 않는다', async () => {
  let calls = 0;
  const runner = new DiscussionRunner();
  const { opts, out } = setup({
    callTurn: async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 20));
      return { text: '무시된 응답', inputTokens: 1, outputTokens: 1 };
    },
  });
  const p = runner.runAuto(opts);
  setTimeout(() => runner.stop('user_interrupt'), 5);
  const r = await p;
  assert.equal(r.reason, 'user_interrupt');
  assert.equal(out.length, 0);
  assert.equal(calls, 1);
});

test('토큰 상한: 한도를 넘길 호출은 시작하지 않는다', async () => {
  let calls = 0;
  const { opts } = setup({
    limits: { maxTotalTokens: 1000, maxOutputTokens: 600 },
    callTurn: async () => { calls++; return { text: 'x', inputTokens: 300, outputTokens: 200 }; },
  });
  const r = await new DiscussionRunner().runAuto(opts);
  assert.equal(r.reason, 'token_limit');
  assert.ok(r.totalTokens <= 1000);
  assert.ok(calls <= 2);
});

test('비용 상한: 추정 비용이 상한을 넘기기 전에 멈춘다', async () => {
  let calls = 0;
  const { opts } = setup({
    limits: { maxCostUsd: 0.0005, maxTotalTokens: 10_000_000 },
    callTurn: async () => { calls++; return { text: 'x', inputTokens: 1000, outputTokens: 500 }; },
  });
  const r = await new DiscussionRunner().runAuto(opts);
  assert.equal(r.reason, 'cost_limit');
  assert.ok(r.costUsd <= 0.0005 + 1e-9);
  assert.ok(calls <= 1);
});

test('API 오류: 재시도는 상한까지만 하고 그 뒤에는 토론을 멈춘다(무한 재시도 없음)', async () => {
  let calls = 0;
  const { opts, out } = setup({
    limits: { maxRetries: 2 },
    callTurn: async () => { calls++; throw new Error('503'); },
  });
  const r = await new DiscussionRunner().runAuto(opts);
  assert.equal(r.reason, 'error');
  assert.equal(calls, 3); // 최초 1 + 재시도 2
  assert.equal(r.turns, 0);
  assert.equal(out.length, 0);
});

test('재시도해도 소용없는 오류(키 오류 등)는 즉시 멈춘다, 일시 오류는 재시도 후 이어간다', async () => {
  let calls = 0;
  const fatal = setup({ callTurn: async () => { calls++; throw new TurnApiError('401', false); } });
  const r1 = await new DiscussionRunner().runAuto(fatal.opts);
  assert.equal(r1.reason, 'error');
  assert.equal(calls, 1);

  let n = 0;
  const flaky = setup({
    limits: { maxTurns: 2, maxRetries: 2 },
    callTurn: async () => { if (++n === 1) throw new TurnApiError('429', true); return { text: '복구', inputTokens: 1, outputTokens: 1 }; },
  });
  const r2 = await new DiscussionRunner().runAuto(flaky.opts);
  assert.equal(r2.reason, 'max_turns');
  assert.equal(r2.turns, 2);
});

test('방 격리: 대화록에는 전달한 방의 메시지만 들어가고, 길이·개수가 잘린다', () => {
  const roomA: CommunityMessage[] = Array.from({ length: 30 }, (_, i) => userMsg(`A방-${i}`));
  const t = buildTranscript(roomA, nameOf, { contextMessages: 5, maxCharsPerMessage: 4 }, '루미');
  const lines = t.split('\n').filter((l) => l.startsWith('['));
  assert.equal(lines.length, 5);
  assert.ok(lines.every((l) => l.includes('A방')));
  assert.ok(!t.includes('B방'));
  assert.ok(lines[0].endsWith('…'));
  assert.ok(t.includes('루미님 차례'));
  assert.ok(!buildTranscript([{ ...userMsg('안내'), author: 'system' }], nameOf, DEFAULT_LIMITS, '루미').includes('안내'));
});

test('시스템 프롬프트 = 공통 지침 + 개별 프롬프트 + 방별 역할', () => {
  const p = buildSystemPrompt('공통', '개성문장', '이 방 역할', '루미');
  assert.ok(p.includes('공통') && p.includes('개성문장') && p.includes('이 방 역할') && p.includes('루미'));
  const bare = buildSystemPrompt('공통', '', '', '루미');
  assert.ok(!bare.includes('[개성]') && !bare.includes('[이 방에서의 역할]'));
});

test('같은 러너로 동시에 두 토론을 돌릴 수 없다', async () => {
  const runner = new DiscussionRunner();
  const { opts } = setup({ callTurn: () => new Promise((r) => setTimeout(() => r({ text: 'x', inputTokens: 1, outputTokens: 1 }), 20)) });
  const first = runner.runAuto(opts);
  await assert.rejects(() => runner.runAuto(opts), /이미 토론/);
  runner.stop();
  await first;
});

// 타입 확인용: CallTurn 시그니처가 바뀌면 컴파일 단계에서 알 수 있다.
const _typecheck: CallTurn = async () => ({ text: '', inputTokens: 0, outputTokens: 0 });
void _typecheck;

test('오류로 멈추면 어느 AI에서 났는지 알려 준다', async () => {
  const { opts } = setup({
    callTurn: async (req) => {
      if (req.speaker.id === 'b') throw new TurnApiError('401', false);
      return { text: '의견', inputTokens: 1, outputTokens: 1 };
    },
  });
  const r = await new DiscussionRunner().runAuto(opts);
  assert.equal(r.reason, 'error');
  assert.equal(r.errorSpeaker, '율리');
  assert.equal(r.turns, 1, '앞선 AI의 발언은 남는다');
});

test('첫 AI가 혼자 [END]를 내도 토론은 이어지고, 모두 한 번씩 말한 뒤의 [END]만 인정한다', async () => {
  let n = 0;
  const { opts, out } = setup({
    callTurn: async () => ({ text: ++n <= 2 ? `의견${n} ${END_TAG}` : '더 말함', inputTokens: 1, outputTokens: 1 }),
  });
  const r = await new DiscussionRunner().runAuto(opts);
  assert.equal(r.reason, 'ended');
  assert.equal(r.turns, 2, '두 번째 AI(모두가 말한 시점)의 [END]에서 끝난다');
  assert.equal(r.endedBy, '율리');
  assert.deepEqual(out.map((m) => m.author), ['a', 'b']);
  assert.ok(out.every((m) => !m.text.includes(END_TAG)));
});
