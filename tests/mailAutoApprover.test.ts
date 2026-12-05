import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createGeminiMailAutoReviewer,
  detectHighRiskReason,
  parseReviewDecision,
} from '../server/controlCenter/mailAutoApprover.ts';
import { createAndDispatchWorkOrder } from '../server/controlCenter/workOrderService.ts';

test('detectHighRiskReason blocks dangerous commands before LLM review', async () => {
  assert.ok(detectHighRiskReason('rm -rf ./dist'));
  assert.ok(detectHighRiskReason('git push --force origin main'));
  assert.ok(detectHighRiskReason('shutdown /s /t 15'));
  assert.ok(detectHighRiskReason('.env 파일 수정'));
  assert.equal(detectHighRiskReason('src/components/Button.tsx 수정 후 테스트 실행'), null);

  const reviewer = createGeminiMailAutoReviewer('dummy-key');
  const res = await reviewer({
    reviewKind: 'permission',
    title: '정리 작업',
    originalInstruction: '임시 파일 정리',
    proposalOrRequest: 'rm -rf C:\\temp 실행 권한 요청',
    requester: 'claude',
  });
  assert.equal(res.decision, 'escalate');
  assert.equal(res.guarded, true);
  assert.equal(res.reviewedBy, 'guardrail');
});

test('parseReviewDecision parses approve, reject, escalate and rejects invalid payloads', () => {
  assert.deepEqual(
    parseReviewDecision('```json\n{"decision":"approve","reason":"목적에 부합합니다."}\n```'),
    { decision: 'approve', reason: '목적에 부합합니다.' }
  );
  assert.deepEqual(
    parseReviewDecision('{"decision":"reject","reason":"중복 제안입니다."}'),
    { decision: 'reject', reason: '중복 제안입니다.' }
  );
  assert.equal(parseReviewDecision('{"decision":"unknown"}'), null);
  assert.equal(parseReviewDecision('not json'), null);
});

test('falls back to escalate when Gemini API key is missing', async () => {
  const prev = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const reviewer = createGeminiMailAutoReviewer('');
    const res = await reviewer({
      reviewKind: 'proposal',
      title: '코드 정리',
      originalInstruction: '버튼 색상 수정',
      proposalOrRequest: '컴포넌트 스타일 정리 제안',
      requester: 'claude',
    });
    assert.equal(res.decision, 'escalate');
    assert.equal(res.reviewedBy, 'fallback');
  } finally {
    if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
  }
});

test('workOrderService auto-approves simple proposal/permission and includes summary in final report', async () => {
  let callIndex = 0;
  const result = await createAndDispatchWorkOrder(
    {
      title: '버튼 텍스트 수정',
      instruction: '로그인 버튼 문구를 확인으로 변경해 주세요.',
      assignee: 'claude',
    },
    {
      probeAvailability: async () => ({ claude: { available: true } }),
      executeAgent: async () => {
        callIndex += 1;
        if (callIndex === 1) {
          return {
            ok: true,
            text: '[PROPOSAL] 버튼 컴포넌트 접근성 aria-label도 함께 보완하겠습니다.',
          };
        }
        return {
          ok: true,
          text: '수정 완료했습니다.',
        };
      },
      autoReview: async () => ({
        decision: 'approve',
        reason: '접근성 개선이 원래 목적에 부합합니다.',
        guarded: false,
        reviewedBy: 'gemini_ai',
      }),
    }
  );

  assert.equal(result.ok, true);
  assert.equal(callIndex, 2);
  assert.equal(result.order.status, 'pending_approval');
  assert.equal(result.order.autoReviewNotes?.length, 1);
  assert.equal(result.order.autoReviewNotes?.[0]?.decision, 'approve');
  assert.match(result.order.latestOutput ?? '', /\[우체통 AI 자동 검토 내역\]/);
  assert.match(result.order.latestOutput ?? '', /자동 승인/);
});

test('workOrderService rejects redundant proposal and instructs agent to continue original task', async () => {
  const prompts: string[] = [];
  let callIndex = 0;
  const result = await createAndDispatchWorkOrder(
    {
      title: '오타 수정',
      instruction: 'README 오타 한 글자만 수정해 주세요.',
      assignee: 'claude',
    },
    {
      probeAvailability: async () => ({ claude: { available: true } }),
      executeAgent: async ({ prompt }) => {
        prompts.push(prompt);
        callIndex += 1;
        if (callIndex === 1) {
          return {
            ok: true,
            text: '[PROPOSAL] 전체 문서를 영어로 전면 재작성하겠습니다.',
          };
        }
        return {
          ok: true,
          text: '오타만 수정 완료했습니다.',
        };
      },
      autoReview: async () => ({
        decision: 'reject',
        reason: '불필요한 범위 확대이므로 오타만 수정하세요.',
        guarded: false,
        reviewedBy: 'gemini_ai',
      }),
    }
  );

  assert.equal(result.ok, true);
  assert.equal(callIndex, 2);
  assert.equal(result.order.status, 'pending_approval');
  assert.equal(result.order.autoReviewNotes?.[0]?.decision, 'reject');
  assert.match(prompts[1] ?? '', /우체통 AI 제안 반려됨/);
  assert.match(result.order.latestOutput ?? '', /제안 반려/);
});
