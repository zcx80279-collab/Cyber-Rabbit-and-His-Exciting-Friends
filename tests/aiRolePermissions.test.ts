import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AI_ROLE_POLICIES,
  DOT_ROLE_POLICY,
  evaluateAgentTaskPermission,
} from '../src/modules/controlCenter/engine/aiRolePermissions.ts';
import { createDefaultAgentDetailedSettings } from '../src/modules/controlCenter/engine/governancePolicy.ts';
import {
  executeConnectorById,
  registerConnector,
} from '../server/controlCenter/adapters/connectorRegistry.ts';
import {
  deliverPendingWithDot,
  resetMailboxStore,
  sendMailboxMessage,
  setMailboxTestMode,
} from '../server/controlCenter/mailboxService.ts';
import { resetConnectorRuntimeStates } from '../server/controlCenter/adapters/connectorState.ts';

test('Priority-based role policy allows GPT, Gemini Task, Antigravity, and Claude Code to participate in development', () => {
  const gptDefaults = createDefaultAgentDetailedSettings({
    id: 'gpt',
    department: 'general_chat',
  });
  assert.equal(gptDefaults.workPermissions.webSearch, true);
  assert.equal(gptDefaults.workPermissions.imageGeneration, true);
  assert.equal(gptDefaults.workPermissions.coding, true);
  assert.equal(gptDefaults.externalAccess.googleDrive, true);
  assert.equal(gptDefaults.externalAccess.github, true);

  assert.equal(
    evaluateAgentTaskPermission({
      serviceId: 'gpt',
      prompt: 'server/router.ts 소스 코드 수정 및 함수 구현해줘',
      agentSettings: gptDefaults,
    }).allowed,
    true
  );

  const geminiTaskDefaults = createDefaultAgentDetailedSettings({
    id: 'gemini_work',
    department: 'shared_support',
  });
  assert.equal(geminiTaskDefaults.workPermissions.coding, true);
  assert.equal(geminiTaskDefaults.externalAccess.googleDrive, true);
  assert.equal(geminiTaskDefaults.externalAccess.github, true);

  assert.equal(
    evaluateAgentTaskPermission({
      serviceId: 'gemini_work',
      prompt: '독립적인 프로그램 개발로 새로운 기능 구현해줘',
      agentSettings: geminiTaskDefaults,
    }).allowed,
    true
  );

  assert.ok(AI_ROLE_POLICIES.antigravity);
  assert.ok(AI_ROLE_POLICIES.claude);
});

test('Server connectorRegistry blocks standby-hold agent (Aider) at system level before invoking adapter', async () => {
  resetConnectorRuntimeStates();
  let invoked = false;
  registerConnector({
    serviceId: 'aider',
    probe: async () => ({
      serviceId: 'aider',
      connectionStatus: '연결됨',
      activeChannel: 'mock',
      officialMethods: [],
      subscriptionSupportNote: '',
      requiresPaidApproval: false,
      reason: 'ok',
      quota: {
        remainingQuotaLabel: 'ok',
        resetTimeLabel: 'ok',
        isExhausted: false,
        isApproachingLimit: false,
        source: 'not_exposed',
        sessionCallCount: 0,
        lastUpdatedAt: null,
      },
      probedAt: new Date().toISOString(),
    }),
    execute: async () => {
      invoked = true;
      return {
        ok: true,
        serviceId: 'aider',
        channelUsed: 'mock',
        text: 'should not run',
        executedAt: new Date().toISOString(),
      };
    },
  });

  const res = await executeConnectorById('aider', {
    serviceId: 'aider',
    prompt: '직접 코딩으로 새 기능 코드 작성해줘',
    userApprovedExecution: true,
  });
  assert.equal(res.ok, false);
  assert.equal(res.errorCode, 'PERMISSION_DENIED');
  assert.equal(invoked, false);
});

test('Dot mailbox preserves pending user approvals and blocks standby-hold assignment', () => {
  resetMailboxStore();
  resetConnectorRuntimeStates();
  setMailboxTestMode(false);

  assert.equal(DOT_ROLE_POLICY.roleTitle, '업무 전달 및 관리');

  // Dot blocks standby-hold Aider assignment
  const blocked = sendMailboxMessage({
    from: 'admin',
    to: 'aider',
    kind: 'task_assign',
    subject: '코드 수정 배정',
    body: '직접 코딩으로 로그인 모듈 소스 코드 수정',
  });
  assert.equal(blocked.blockedByPermission, true);
  assert.equal(blocked.message.status, 'rejected');

  // Dot must NOT auto-approve pending_approval items when delivering
  const pending = sendMailboxMessage({
    from: 'gpt',
    to: 'claude',
    kind: 'task_assign',
    subject: '정상 코딩 배정',
    body: '테스트 케이스 보완',
  });
  assert.equal(pending.message.status, 'pending_approval');

  const dotResult = deliverPendingWithDot();
  assert.equal(dotResult.deliveredCount, 0);
  assert.equal(dotResult.pendingApprovalCount, 1);
  assert.equal(pending.message.status, 'pending_approval');
});
