import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectWorkCategory,
  dispatchWorkLetter,
  resolveAutoAssignee,
} from '../server/controlCenter/dotWorkflowService.ts';
import {
  getMailboxTestMode,
  listMailboxMessages,
  resetMailboxStore,
} from '../server/controlCenter/mailboxService.ts';
import { normalizeDotPriorityOrder } from '../src/modules/controlCenter/engine/dotPriority.ts';

test('#3 keyword classification: development wording wins over ambiguous words', () => {
  assert.equal(detectWorkCategory('README 문서 수정', '설치 방법 추가'), 'development');
  assert.equal(detectWorkCategory('코드 리뷰', '로그인 함수 검토 후 수정'), 'development');
  assert.equal(detectWorkCategory('시트 파서 버그', 'parser.ts 수정'), 'development');
  assert.equal(detectWorkCategory('회의록 검토', '오탈자 확인'), 'search_review_image');
  assert.equal(detectWorkCategory('배너 제작', '이미지 만들어줘'), 'search_review_image');
  assert.equal(detectWorkCategory('구글 문서 정리', '회의록 공유'), 'google');
  assert.equal(detectWorkCategory('일정 등록', '캘린더에 추가'), 'google');
});

test('#1 AI missing from availability info is treated as unavailable', () => {
  const r = resolveAutoAssignee({
    title: '로그인 API 구현',
    instruction: '토큰 검증',
    availability: { antigravity: { available: true } },
  });
  assert.equal(r.assignee, 'antigravity');

  const none = resolveAutoAssignee({ title: '버그 수정', instruction: '코드', availability: {} });
  assert.equal(none.assignee, null);
});

test('#2 mailbox approval test mode is off by default', () => {
  resetMailboxStore();
  assert.equal(getMailboxTestMode(), false);
});

test('#4 custom priority order is respected and normalized', () => {
  const r = resolveAutoAssignee({
    title: '버그 수정',
    instruction: '코드 고쳐줘',
    availability: {
      claude: { available: true },
      antigravity: { available: true },
      gpt: { available: true },
      gemini_work: { available: true },
    },
    priorityOrder: { development: ['gpt', 'claude'] },
  });
  assert.equal(r.assignee, 'gpt');
  assert.match(r.reason, /1순위/);

  const norm = normalizeDotPriorityOrder({ development: ['bogus', 'antigravity', 'antigravity', 'gemini_work'] });
  assert.deepEqual(norm.development, ['antigravity', 'claude', 'gpt']);
  assert.equal(norm.google.length, 4);
});

test('#5 dispatchWorkLetter records the work order letter in the mailbox', async () => {
  resetMailboxStore();
  const ok = await dispatchWorkLetter(
    { title: '버그 수정', instruction: '결제 코드 수정' },
    { probeAvailability: async () => ({ claude: { available: true } }) }
  );
  assert.equal(ok.ok, true);
  assert.equal(ok.assignee, 'claude');

  const fail = await dispatchWorkLetter(
    { title: '버그 수정', instruction: '결제 코드 수정' },
    {
      probeAvailability: async () => {
        throw new Error('probe failed');
      },
    }
  );
  assert.equal(fail.ok, false);

  const letters = listMailboxMessages();
  assert.equal(letters.length, 2);
  assert.ok(letters.every((m) => m.kind === 'task_assign'));
  assert.ok(letters.some((m) => m.to === 'claude' && m.subject.startsWith('[업무 지시]')));
  assert.ok(letters.some((m) => m.subject.startsWith('[배정 불가]')));
});
