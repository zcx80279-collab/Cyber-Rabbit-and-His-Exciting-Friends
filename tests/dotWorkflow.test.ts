import test from 'node:test';
import assert from 'node:assert/strict';
import {
  approveWorkOrder,
  cancelWorkOrderDelivery,
  createAndDispatchWorkOrder,
  listApprovedWorkArchive,
  requestCrossReview,
  resetDotWorkflowStore,
  resolveAutoAssignee,
  restartWorkOrder,
} from '../server/controlCenter/dotWorkflowService.ts';
import { listMailboxMessages, resetMailboxStore } from '../server/controlCenter/mailboxService.ts';

test('Auto-assignment respects manual override, domain priorities, and Claude -> Antigravity fallback', () => {
  const manual = resolveAutoAssignee({
    title: '코드 수정',
    instruction: '버튼 색 변경',
    manualAssignee: 'gpt',
  });
  assert.equal(manual.assignee, 'gpt');
  assert.equal(manual.mode, 'manual');

  const search = resolveAutoAssignee({
    title: '경쟁사 자료 조사',
    instruction: '인터넷 검색 후 검수해줘',
  });
  assert.equal(search.assignee, 'gpt');

  const google = resolveAutoAssignee({
    title: '구글 드라이브 정리',
    instruction: '스프레드시트 업데이트',
  });
  assert.equal(google.assignee, 'gemini_work');

  const devPrimary = resolveAutoAssignee({
    title: '로그인 API 구현',
    instruction: '토큰 검증 로직 작성',
    availability: { claude: { available: true }, antigravity: { available: true } },
  });
  assert.equal(devPrimary.assignee, 'claude');

  const devFallback = resolveAutoAssignee({
    title: '로그인 API 구현',
    instruction: '토큰 검증 로직 작성',
    availability: { claude: { available: false, reason: '한도 소진' }, antigravity: { available: true } },
  });
  assert.equal(devFallback.assignee, 'antigravity');

  const devNone = resolveAutoAssignee({
    title: '로그인 API 구현',
    instruction: '토큰 검증 로직 작성',
    availability: {
      claude: { available: false },
      antigravity: { available: false },
      gpt: { available: false },
      gemini_work: { available: false },
    },
  });
  assert.equal(devNone.assignee, null);
});

test('Dot workflow: dispatch -> pending_approval -> cross-review (4 AIs in click order) -> admin approval saves to archive', async () => {
  resetDotWorkflowStore();
  resetMailboxStore();

  const calls: Array<{ ai: string; prompt: string }> = [];
  const created = await createAndDispatchWorkOrder(
    {
      title: '결제 모듈 버그 수정',
      instruction: '결제 실패 시 재시도 로직 추가',
    },
    {
      probeAvailability: async () => ({
        claude: { available: true },
        antigravity: { available: true },
        gpt: { available: true },
        gemini_work: { available: true },
      }),
      executeAgent: async ({ serviceId, prompt }) => {
        calls.push({ ai: serviceId, prompt });
        return { ok: true, text: `[${serviceId}] 처리 결과 v${calls.length}` };
      },
    }
  );

  assert.equal(created.ok, true);
  assert.equal(created.order.currentAssignee, 'claude');
  assert.equal(created.order.status, 'pending_approval');
  assert.equal(listApprovedWorkArchive().length, 0, 'Must not save to archive before admin approval');
  assert.ok(listMailboxMessages().length >= 2, 'Dot should record assignment and result in mailbox');

  // Cross-review with 4 AIs in exact click order
  const reviewed = await requestCrossReview(
    created.order.id,
    {
      revisionRequest: '예외 처리 보강 및 문서 확인',
      reviewers: ['claude', 'gpt', 'antigravity', 'gemini_work'],
    },
    {
      executeAgent: async ({ serviceId, prompt }) => {
        calls.push({ ai: serviceId, prompt });
        return { ok: true, text: `[${serviceId}] 검증 완료 v${calls.length}` };
      },
    }
  );

  assert.equal(reviewed.ok, true);
  assert.equal(reviewed.order?.status, 'pending_approval');
  assert.deepEqual(
    calls.slice(1).map((c) => c.ai),
    ['claude', 'gpt', 'antigravity', 'gemini_work']
  );
  // Each reviewer receives the previous reviewer's latest output
  assert.ok(calls[2].prompt.includes('[claude] 검증 완료 v2'));
  assert.ok(calls[3].prompt.includes('[gpt] 검증 완료 v3'));
  assert.equal(listApprovedWorkArchive().length, 0, 'Cross-review completion must not auto-approve');

  // Final admin approval
  const approved = approveWorkOrder(created.order.id);
  assert.equal(approved.ok, true);
  assert.equal(approved.order?.status, 'approved');
  assert.equal(approved.order?.savedToArchive, true);
  assert.equal(listApprovedWorkArchive().length, 1);
});

test('Interruption & Restart: hands off to another AI, preserves context, and resumes interrupted cross-review step', async () => {
  resetDotWorkflowStore();
  resetMailboxStore();

  // 1. Initial task interrupted on Claude due to quota exhaustion
  const interrupted = await createAndDispatchWorkOrder(
    {
      title: '신규 대시보드 구현',
      instruction: '차트 컴포넌트 작성',
    },
    {
      probeAvailability: async () => ({
        claude: { available: true },
        antigravity: { available: true },
      }),
      executeAgent: async () => ({
        ok: false,
        text: '',
        errorCode: 'QUOTA_EXHAUSTED',
        errorMessage: 'Claude 한도 소진',
      }),
    }
  );

  assert.equal(interrupted.ok, false);
  assert.equal(interrupted.order.status, 'interrupted');

  // 2. Admin clicks restart -> must hand off to Antigravity (excluding Claude)
  let handoffPrompt = '';
  const restarted = await restartWorkOrder(interrupted.order.id, {
    probeAvailability: async () => ({
      claude: { available: true },
      antigravity: { available: true },
    }),
    executeAgent: async ({ serviceId, prompt }) => {
      handoffPrompt = prompt;
      return { ok: true, text: `[${serviceId}] 이어서 완료` };
    },
  });

  assert.equal(restarted.ok, true);
  assert.equal(restarted.order?.currentAssignee, 'antigravity');
  assert.equal(restarted.order?.status, 'pending_approval');
  assert.equal(restarted.order?.handoffRecords.length, 1);
  assert.ok(handoffPrompt.includes('미완료 작업부터 이어서 진행'));

  // 3. Cross-review interrupted at step 2 (gpt) -> restart resumes at step 2 with replacement AI, skipping step 1
  const executedReviewers: string[] = [];
  const partialReview = await requestCrossReview(
    interrupted.order.id,
    {
      revisionRequest: '코드 및 문구 교차 검증',
      reviewers: ['claude', 'gpt', 'gemini_work'],
    },
    {
      executeAgent: async ({ serviceId }) => {
        executedReviewers.push(serviceId);
        if (serviceId === 'gpt') {
          return { ok: false, text: '', errorCode: 'QUOTA_EXHAUSTED', errorMessage: 'GPT 한도 소진' };
        }
        return { ok: true, text: `[${serviceId}] 검증 OK` };
      },
    }
  );

  assert.equal(partialReview.ok, false);
  assert.equal(partialReview.order?.status, 'interrupted');
  assert.deepEqual(executedReviewers, ['claude', 'gpt']);

  const resumedReview = await restartWorkOrder(interrupted.order.id, {
    probeAvailability: async () => ({
      claude: { available: true },
      antigravity: { available: true },
      gpt: { available: false },
      gemini_work: { available: true },
    }),
    executeAgent: async ({ serviceId }) => {
      executedReviewers.push(`resumed:${serviceId}`);
      return { ok: true, text: `[${serviceId}] 대체 검증 완료` };
    },
  });

  assert.equal(resumedReview.ok, true);
  assert.equal(resumedReview.order?.status, 'pending_approval');
  // Step 1 (claude) was NOT repeated; step 2 replaced by claude/antigravity, then step 3 (gemini_work) ran
  assert.equal(executedReviewers.length, 4);
  assert.equal(executedReviewers[3], 'resumed:gemini_work');
});

test('Delivery cancel works only in pending_delivery state', async () => {
  resetDotWorkflowStore();
  const deferred = await createAndDispatchWorkOrder(
    {
      title: '대기 취소 테스트',
      instruction: '테스트',
      deferDelivery: true,
    },
    {
      probeAvailability: async () => ({ claude: { available: true } }),
    }
  );
  assert.equal(deferred.order.status, 'pending_delivery');
  const canceled = cancelWorkOrderDelivery(deferred.order.id);
  assert.equal(canceled.ok, true);
  assert.equal(canceled.order?.status, 'interrupted');
});
