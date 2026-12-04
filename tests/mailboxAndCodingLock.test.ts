import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ackMailboxMessage,
  approveMailboxMessage,
  deliverPendingWithDot,
  listMailboxMessages,
  rejectMailboxMessage,
  resetMailboxStore,
  sendMailboxMessage,
  setMailboxTestMode,
} from '../server/controlCenter/mailboxService.ts';
import {
  executeConnectorById,
  registerConnector,
} from '../server/controlCenter/adapters/connectorRegistry.ts';
import {
  getConnectorRuntimeState,
  resetConnectorRuntimeStates,
} from '../server/controlCenter/adapters/connectorState.ts';

test('mailbox enforces controlled freedom: qa/share/result deliver immediately, task_assign/file_op require admin approval', () => {
  resetMailboxStore();
  resetConnectorRuntimeStates();
  setMailboxTestMode(false);

  const qa = sendMailboxMessage({
    from: 'gpt',
    to: 'codex',
    kind: 'qa',
    subject: 'API 질문',
    body: '이 함수 반환 타입이 뭔가요?',
    dedupeKey: 'qa-1',
  });
  assert.equal(qa.deduplicated, false);
  assert.equal(qa.message.requiresAdminApproval, false);
  assert.equal(qa.message.status, 'delivered');
  assert.equal(getConnectorRuntimeState('codex').workPhase, 'awaiting_ack');

  // Deduplication check
  const qaDup = sendMailboxMessage({
    from: 'gpt',
    to: 'codex',
    kind: 'qa',
    subject: 'API 질문',
    body: '중복',
    dedupeKey: 'qa-1',
  });
  assert.equal(qaDup.deduplicated, true);
  assert.equal(qaDup.message.id, qa.message.id);

  // Ack transitions awaiting_ack -> idle
  const acked = ackMailboxMessage(qa.message.id);
  assert.equal(acked?.status, 'acked');
  assert.equal(getConnectorRuntimeState('codex').workPhase, 'idle');

  // task_assign requires admin approval
  const assign = sendMailboxMessage({
    from: 'gpt',
    to: 'antigravity',
    kind: 'task_assign',
    subject: '신규 기능 구현',
    body: '로그인 리팩토링',
  });
  assert.equal(assign.message.requiresAdminApproval, true);
  assert.equal(assign.message.status, 'pending_approval');

  const approved = approveMailboxMessage(assign.message.id);
  assert.equal(approved?.status, 'approved');
  assert.equal(getConnectorRuntimeState('antigravity').workPhase, 'awaiting_ack');

  // file_op requires admin approval and can be rejected
  const fileOp = sendMailboxMessage({
    from: 'codex',
    to: 'antigravity',
    kind: 'file_op',
    subject: '파일 삭제 요청',
    body: 'old.ts 삭제',
  });
  assert.equal(fileOp.message.status, 'pending_approval');
  const rejected = rejectMailboxMessage(fileOp.message.id);
  assert.equal(rejected?.status, 'rejected');

  assert.equal(listMailboxMessages().length, 3);

  // Test mode opens all permissions and Dot postman delivers & acks pending mail
  setMailboxTestMode(true);
  const freeAssign = sendMailboxMessage({
    from: 'gpt',
    to: 'codex',
    kind: 'task_assign',
    subject: '테스트 전체권한 배정',
    body: '테스트',
  });
  assert.equal(freeAssign.message.requiresAdminApproval, false);
  const dotResult = deliverPendingWithDot();
  assert.ok(dotResult.deliveredCount >= 1);
  assert.match(dotResult.summary, /Dot 우체부/);
});

test('strict single-coder lock blocks concurrent coding tasks across coding services', async () => {
  resetConnectorRuntimeStates();

  let releaseCodex!: () => void;
  const codexBlocker = new Promise<void>((resolve) => {
    releaseCodex = resolve;
  });

  registerConnector({
    serviceId: 'codex',
    probe: async () => ({
      serviceId: 'codex',
      connectionStatus: '연결됨',
      activeChannel: 'mock',
      officialMethods: [],
      subscriptionSupportNote: '',
      requiresPaidApproval: false,
      probedAt: new Date().toISOString(),
    }),
    execute: async () => {
      await codexBlocker;
      return {
        ok: true,
        serviceId: 'codex',
        channelUsed: 'mock',
        text: 'codex done',
        executedAt: new Date().toISOString(),
      };
    },
  });

  registerConnector({
    serviceId: 'antigravity',
    probe: async () => ({
      serviceId: 'antigravity',
      connectionStatus: '연결됨',
      activeChannel: 'mock',
      officialMethods: [],
      subscriptionSupportNote: '',
      requiresPaidApproval: false,
      probedAt: new Date().toISOString(),
    }),
    execute: async () => ({
      ok: true,
      serviceId: 'antigravity',
      channelUsed: 'mock',
      text: 'antigravity done',
      executedAt: new Date().toISOString(),
    }),
  });

  // Start codex coding task
  const codexPromise = executeConnectorById('codex', {
    serviceId: 'codex',
    prompt: 'build feature',
    mode: 'work_order',
    department: 'development',
  });

  // Attempt concurrent antigravity coding task -> must be blocked
  const blocked = await executeConnectorById('antigravity', {
    serviceId: 'antigravity',
    prompt: 'edit another file',
    mode: 'work_order',
    department: 'development',
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.errorCode, 'EXECUTION_FAILED');
  assert.match(blocked.errorMessage ?? '', /동시 코딩 금지 락/);

  // Release codex -> antigravity should now succeed
  releaseCodex();
  const codexResult = await codexPromise;
  assert.equal(codexResult.ok, true);

  const afterLock = await executeConnectorById('antigravity', {
    serviceId: 'antigravity',
    prompt: 'edit after codex finished',
    mode: 'work_order',
    department: 'development',
  });
  assert.equal(afterLock.ok, true);
});
