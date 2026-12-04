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

test('GPT default settings and runtime permission gate allow research/image/review/Google Drive and block coding/computer/local drive', () => {
  const gptDefaults = createDefaultAgentDetailedSettings({
    id: 'gpt',
    department: 'general_chat',
  });
  assert.equal(gptDefaults.workPermissions.webSearch, true);
  assert.equal(gptDefaults.workPermissions.imageGeneration, true);
  assert.equal(gptDefaults.workPermissions.agentCollaboration, true);
  assert.equal(gptDefaults.workPermissions.coding, false);
  assert.equal(gptDefaults.workPermissions.programExecution, false);
  assert.equal(gptDefaults.workPermissions.fileRead, false);
  assert.equal(gptDefaults.workPermissions.fileWrite, false);
  assert.equal(gptDefaults.externalAccess.googleDrive, true);
  assert.equal(gptDefaults.externalAccess.driveC, false);
  assert.equal(gptDefaults.externalAccess.driveD, false);
  assert.equal(gptDefaults.externalAccess.github, false);

  // Allowed tasks
  assert.equal(
    evaluateAgentTaskPermission({
      serviceId: 'gpt',
      prompt: '최신 AI 트렌드 인터넷 검색 및 자료 조사 후 구글 드라이브에 정리해줘',
      agentSettings: gptDefaults,
    }).allowed,
    true
  );
  assert.equal(
    evaluateAgentTaskPermission({
      serviceId: 'gpt',
      prompt: '다른 AI의 작업 결과 검수 및 피드백 작성',
      agentSettings: gptDefaults,
    }).allowed,
    true
  );

  // Excluded tasks
  const codingCheck = evaluateAgentTaskPermission({
    serviceId: 'gpt',
    prompt: 'server/router.ts 소스 코드 수정 및 함수 구현해줘',
    agentSettings: gptDefaults,
  });
  assert.equal(codingCheck.allowed, false);
  assert.equal(codingCheck.errorCode, 'PERMISSION_DENIED');

  const computerCheck = evaluateAgentTaskPermission({
    serviceId: 'gpt',
    prompt: '컴퓨터 직접 조작으로 터미널 명령 실행해줘',
    agentSettings: gptDefaults,
  });
  assert.equal(computerCheck.allowed, false);
  assert.equal(computerCheck.violatedCapability, 'computer_control');

  const localDriveCheck = evaluateAgentTaskPermission({
    serviceId: 'gpt',
    prompt: 'D:\\projects 폴더의 로컬 파일 열람해줘',
    agentSettings: gptDefaults,
  });
  assert.equal(localDriveCheck.allowed, false);
  assert.equal(localDriveCheck.violatedCapability, 'local_drive_access');
});

test('Gemini Task default settings and runtime gate allow computer/local/Google/auxiliary edit and block independent dev & GitHub', () => {
  const geminiTaskDefaults = createDefaultAgentDetailedSettings({
    id: 'gemini_work',
    department: 'shared_support',
  });
  assert.equal(geminiTaskDefaults.workPermissions.programExecution, true);
  assert.equal(geminiTaskDefaults.workPermissions.fileRead, true);
  assert.equal(geminiTaskDefaults.workPermissions.fileWrite, true);
  assert.equal(geminiTaskDefaults.workPermissions.coding, false);
  assert.equal(geminiTaskDefaults.externalAccess.googleDrive, true);
  assert.equal(geminiTaskDefaults.externalAccess.driveC, true);
  assert.equal(geminiTaskDefaults.externalAccess.driveD, true);
  assert.equal(geminiTaskDefaults.externalAccess.github, false);

  // Allowed: computer control, local drive, Google Workspace, auxiliary code edit
  assert.equal(
    evaluateAgentTaskPermission({
      serviceId: 'gemini_work',
      prompt: '컴퓨터 직접 조작으로 D:\\work 폴더 파일 정리하고 구글 드라이브에 업로드해줘',
      agentSettings: geminiTaskDefaults,
    }).allowed,
    true
  );
  assert.equal(
    evaluateAgentTaskPermission({
      serviceId: 'gemini_work',
      prompt: '다른 AI가 작성한 개발 결과물의 보조 수정 진행해줘',
      agentSettings: geminiTaskDefaults,
    }).allowed,
    true
  );

  // Excluded: independent program development & GitHub access
  const independentDevCheck = evaluateAgentTaskPermission({
    serviceId: 'gemini_work',
    prompt: '독립적인 프로그램 개발로 새로운 데스크톱 앱 개발해줘',
    agentSettings: geminiTaskDefaults,
  });
  assert.equal(independentDevCheck.allowed, false);
  assert.equal(independentDevCheck.violatedCapability, 'independent_coding');

  const githubCheck = evaluateAgentTaskPermission({
    serviceId: 'gemini_work',
    prompt: '깃허브 저장소에 직접 접근하여 git push 해줘',
    agentSettings: geminiTaskDefaults,
  });
  assert.equal(githubCheck.allowed, false);
  assert.equal(githubCheck.violatedCapability, 'github_access');
});

test('Server connectorRegistry blocks unauthorized execution at system level before invoking adapter', async () => {
  resetConnectorRuntimeStates();
  let invoked = false;
  registerConnector({
    serviceId: 'gpt',
    probe: async () => ({
      serviceId: 'gpt',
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
        serviceId: 'gpt',
        channelUsed: 'mock',
        text: 'should not run',
        executedAt: new Date().toISOString(),
      };
    },
  });

  const res = await executeConnectorById('gpt', {
    serviceId: 'gpt',
    prompt: '직접 코딩으로 새 기능 코드 작성해줘',
    userApprovedExecution: true,
  });
  assert.equal(res.ok, false);
  assert.equal(res.errorCode, 'PERMISSION_DENIED');
  assert.equal(invoked, false);
});

test('Dot mailbox blocks unauthorized task assignment and preserves pending user approvals', () => {
  resetMailboxStore();
  resetConnectorRuntimeStates();
  setMailboxTestMode(false);

  assert.equal(DOT_ROLE_POLICY.roleTitle, '업무 전달 및 관리');
  assert.equal(AI_ROLE_POLICIES.antigravity, undefined);

  // Dot must block assigning coding task to GPT
  const blocked = sendMailboxMessage({
    from: 'admin',
    to: 'gpt',
    kind: 'task_assign',
    subject: '코드 수정 배정',
    body: '직접 코딩으로 로그인 모듈 소스 코드 수정',
  });
  assert.equal(blocked.blockedByPermission, true);
  assert.equal(blocked.message.status, 'rejected');

  // Dot must NOT auto-approve pending_approval items when delivering
  const pending = sendMailboxMessage({
    from: 'gpt',
    to: 'codex',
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
