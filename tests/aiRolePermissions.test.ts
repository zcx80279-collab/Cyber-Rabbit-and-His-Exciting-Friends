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
  assert.equal(geminiTaskDefaults.workPermissions.webSearch, true);
  assert.equal(geminiTaskDefaults.workPermissions.coding, false);
  assert.equal(geminiTaskDefaults.externalAccess.googleDrive, true);
  assert.equal(geminiTaskDefaults.externalAccess.github, false);

  assert.equal(
    evaluateAgentTaskPermission({
      serviceId: 'gemini_work',
      prompt: '구글 드라이브 자료 정리 및 검색 조사해줘',
      agentSettings: geminiTaskDefaults,
    }).allowed,
    true
  );

  assert.ok(AI_ROLE_POLICIES.antigravity);
  assert.ok(AI_ROLE_POLICIES.claude);
});

test('Dot mailbox preserves pending user approvals', () => {
  resetMailboxStore();
  resetConnectorRuntimeStates();
  setMailboxTestMode(false);

  assert.equal(DOT_ROLE_POLICY.roleTitle, '업무 전달 및 관리');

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
