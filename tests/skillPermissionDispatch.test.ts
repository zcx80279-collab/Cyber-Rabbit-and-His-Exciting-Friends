import test from 'node:test';
import assert from 'node:assert/strict';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import { isAwaitingPermissionApproval } from '../src/modules/controlCenter/components/MailReportActions.tsx';
import { buildSkillCommand, EMPLOYEE_PROFILES } from '../src/modules/controlCenter/components/employeeProfiles.ts';
import { createInitialStore } from '../src/modules/controlCenter/storage/sharedRepository.ts';
import type {
  AIServiceId,
  ExecuteConnectorRequest,
  SharedControlStore,
} from '../src/modules/controlCenter/types/controlCenter.ts';

// 직원 프로필의 "사용"과 업무 지시는 대기열이 아닌 바로 지시 경로로 갑니다.
async function useSkill(agentId: AIServiceId, deniedAsError: boolean) {
  let state: SharedControlStore = createInitialStore();
  state.agents = state.agents.map((a) => ({ ...a, connectionStatus: '연결됨', workStatus: '근무 중' }));
  const calls: ExecuteConnectorRequest[] = [];
  const engine = new CentralControlEngine({
    initialStore: state,
    storage: { load: async () => state, save: async (next: SharedControlStore) => { state = next; } } as never,
    bridge: {
      getRuntimeInfo: () => ({ runtimeKind: 'web-preview', platform: 'win32', desktopBridgeAvailable: false, serverApiAvailable: true, appVersion: '1.0.1' }),
      probeConnectors: async () => [],
      getHealth: async () => ({ ok: true }),
      executeConnector: async (req: ExecuteConnectorRequest) => {
        calls.push(req);
        const base = { serviceId: req.serviceId, channelUsed: 'mock', executedAt: new Date().toISOString() };
        if (req.permissionGranted) return { ...base, ok: true, text: '결과: 완료' };
        return deniedAsError
          ? { ...base, ok: false, text: '', errorCode: 'PERMISSION_DENIED' as const, errorMessage: 'Antigravity가 명령 실행 권한을 얻지 못해 작업을 마치지 못했습니다.' }
          : { ...base, ok: true, text: '[PERMISSION_REQUIRED] 기억 쓰기에는 관리자 권한 허락이 필요해 거부되었습니다.\n- 결과: 보류' };
      },
    },
    onStoreChange: () => {},
  });
  const agent = state.agents.find((a) => a.id === agentId)!;
  const skill = EMPLOYEE_PROFILES[agentId]!.skills[0];
  await engine.dispatchCommand({
    commandText: `@${agent.name} ${buildSkillCommand(skill)}`,
    targetMode: 'individual',
    targetAiId: agentId,
    chatMode: 'work_order',
    maxHops: 2,
    userApprovedExecution: true,
  });
  const task = () => engine.getStore().tasks[0];
  return { engine, calls, task, skill };
}

for (const [agentId, deniedAsError] of [['antigravity', true], ['gpt', false]] as const) {
  test(`${agentId} 스킬이 권한에 막히면 "권한 수락"이 뜨고, 수락하면 같은 지시를 권한과 함께 다시 한다`, async () => {
    const { engine, calls, task, skill } = await useSkill(agentId, deniedAsError);
    assert.equal(isAwaitingPermissionApproval(task()), true, `status=${task().status}`);

    const resumed = await engine.submitWorkConfirmationResponse({ taskId: task().id, permissionGranted: true, resumeAfter: true });
    assert.equal(resumed.ok, true, resumed.error);
    await new Promise((r) => setTimeout(r, 200));

    const retry = calls.find((c) => c.permissionGranted);
    assert.ok(retry, '권한과 함께 다시 실행하지 않음');
    assert.equal(retry.serviceId, agentId);
    assert.ok(retry.prompt.includes(skill.order), '원래 지시가 빠짐');
    assert.equal(isAwaitingPermissionApproval(task()), false);
    assert.deepEqual([...new Set(calls.map((c) => c.serviceId))], [agentId], '다른 직원이 호출됨');
  });
}
