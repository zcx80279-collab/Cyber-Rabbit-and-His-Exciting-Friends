import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import {
  buildAssignmentEligibilityMap,
  buildControlCenterDataReference,
  buildQuotaReferenceMap,
  buildStorageAndPlanReference,
  buildTaskDataReference,
  resolveAgentQuotaReference,
} from '../src/modules/controlCenter/engine/controlCenterDataReference.ts';
import { createInitialStore } from '../src/modules/controlCenter/storage/sharedRepository.ts';
import type { EmployeeUsageLimitsMap } from '../src/modules/controlCenter/types/usageLimits.ts';
import { installControlCenterRoutes } from '../server/controlCenter/router.ts';

test('ControlCenterWindow re-exports modularized data reference helpers and documents integration guides', () => {
  const windowSource = fs.readFileSync(
    path.resolve('src/components/ControlCenterWindow.tsx'),
    'utf-8'
  );
  assert.ok(
    windowSource.includes(
      '[후속 담당자 연동 가이드 — AI 직원 한도 조회 및 업무 배정 데이터 참조 구조]'
    )
  );
  for (const symbol of [
    'buildControlCenterDataReference',
    'buildQuotaReferenceMap',
    'buildAssignmentEligibilityMap',
    'buildTaskDataReference',
    'buildStorageAndPlanReference',
    'resolveAgentQuotaReference',
    'ControlCenterDataReferenceSnapshot',
  ]) {
    assert.ok(windowSource.includes(symbol), `Missing symbol: ${symbol}`);
  }

  // Verify detailed guide comments exist directly above unimplemented hooks
  const dataRefSource = fs.readFileSync(
    path.resolve('src/modules/controlCenter/engine/controlCenterDataReference.ts'),
    'utf-8'
  );
  assert.ok(dataRefSource.includes('[후속 담당자 연동 가이드 — 미구현 항목 1'));
  assert.ok(dataRefSource.includes('[후속 담당자 연동 가이드 — 미구현 항목 2'));
  assert.ok(dataRefSource.includes('[후속 담당자 연동 가이드 — 미구현 항목 3'));

  const geminiWorkSource = fs.readFileSync(
    path.resolve('server/controlCenter/adapters/geminiWorkAdapter.ts'),
    'utf-8'
  );
  assert.ok(
    geminiWorkSource.includes('[후속 담당자 연동 가이드 — 미구현 항목: Gemini Work 커넥터 상태 점검')
  );
  assert.ok(
    geminiWorkSource.includes('[후속 담당자 연동 가이드 — 미구현 항목: Gemini Work 실제 명령 실행')
  );

  const engineSource = fs.readFileSync(
    path.resolve('src/modules/controlCenter/engine/centralEngine.ts'),
    'utf-8'
  );
  assert.ok(
    engineSource.includes('[후속 담당자 연동 가이드 — 미구현 항목: D/G 보관소 6종 Vault 자동 저장')
  );
  assert.ok(
    engineSource.includes('[후속 담당자 연동 가이드 — 미구현 항목: 승인된 작업 계획서 실행')
  );

  // Quick smoke check on individual modular helpers
  assert.equal(typeof buildQuotaReferenceMap, 'function');
  assert.equal(typeof buildAssignmentEligibilityMap, 'function');
  assert.equal(typeof buildTaskDataReference, 'function');
  assert.equal(typeof buildStorageAndPlanReference, 'function');
  assert.equal(typeof resolveAgentQuotaReference, 'function');
});

test('buildControlCenterDataReference normalizes quota lookup from both connector probe and scheduled usageLimits', () => {
  const store = createInitialStore();

  // Connect GPT, Claude, and Gemini with different quota states
  store.agents = store.agents.map((agent) => {
    if (agent.id === 'gpt') {
      return {
        ...agent,
        connectionStatus: '연결됨',
        workStatus: '근무 중',
        probe: {
          serviceId: 'gpt',
          connectionStatus: '연결됨',
          activeChannel: 'local_session',
          officialMethods: [],
          subscriptionSupportNote: '',
          requiresPaidApproval: false,
          reason: '정상 연결',
          probedAt: '2026-04-20T00:00:00.000Z',
          accountTier: 'paid',
          quota: {
            remainingQuotaLabel: '잔여 80%',
            resetTimeLabel: '내일 00:00',
            isExhausted: false,
            isApproachingLimit: false,
            source: 'http_headers',
            sessionCallCount: 3,
            lastUpdatedAt: '2026-04-20T00:00:00.000Z',
          },
        },
      };
    }
    if (agent.id === 'claude') {
      return {
        ...agent,
        connectionStatus: '연결됨',
        workStatus: '근무 중',
      };
    }
    if (agent.id === 'gemini') {
      return {
        ...agent,
        connectionStatus: '연결됨',
        workStatus: '퇴근',
        probe: {
          serviceId: 'gemini',
          connectionStatus: '연결됨',
          activeChannel: 'paid_api_key',
          officialMethods: [],
          subscriptionSupportNote: '',
          requiresPaidApproval: true,
          reason: '한도 소진',
          probedAt: '2026-04-20T00:00:00.000Z',
          quota: {
            remainingQuotaLabel: '0%',
            resetTimeLabel: '1시간 후',
            isExhausted: true,
            isApproachingLimit: false,
            source: 'http_headers',
            sessionCallCount: 15,
            lastUpdatedAt: '2026-04-20T00:00:00.000Z',
          },
        },
      };
    }
    return agent;
  });

  const usageLimits: EmployeeUsageLimitsMap = {
    claude: {
      employeeId: 'claude',
      employeeName: 'Claude',
      supported: true,
      schedulerStatus: 'RUNNING',
      intervalMinutes: 5,
      isStale: false,
      data: {
        employeeName: 'Claude',
        queriedBy: 'GPT',
        queriedAtKST: '2026-04-20 12:00:00 KST',
        lastAttemptAtKST: '2026-04-20 12:00:00 KST',
        lastSuccessAtKST: '2026-04-20 12:00:00 KST',
        success: true,
        lastError: null,
        shortTerm: {
          windowHours: 5,
          usedPercent: 88,
          remainingPercent: 12,
          resetsAtKST: '2026-04-20 17:00:00 KST',
        },
        weekly: {
          usedPercent: 40,
          remainingPercent: 60,
          resetsAtKST: '2026-04-27 00:00:00 KST',
        },
      },
    },
  };

  const snapshot = buildControlCenterDataReference(store, usageLimits);

  // GPT is connected and has healthy probe quota
  assert.equal(snapshot.quotaByAgentId.gpt.isExhausted, false);
  assert.equal(snapshot.quotaByAgentId.gpt.isApproachingLimit, false);
  assert.equal(snapshot.quotaByAgentId.gpt.isQuotaAvailableForDispatch, true);
  assert.equal(snapshot.quotaByAgentId.gpt.quotaBlockReason, null);

  // Claude is connected and approaching limit (12% remaining <= 15% threshold)
  assert.equal(snapshot.quotaByAgentId.claude.isExhausted, false);
  assert.equal(snapshot.quotaByAgentId.claude.isApproachingLimit, true);
  assert.equal(snapshot.quotaByAgentId.claude.isQuotaAvailableForDispatch, true);
  assert.equal(
    snapshot.quotaByAgentId.claude.scheduledUsageLimit?.data?.shortTerm
      ?.remainingPercent,
    12
  );

  // Gemini is exhausted and off-duty
  assert.equal(snapshot.quotaByAgentId.gemini.isExhausted, true);
  assert.equal(snapshot.quotaByAgentId.gemini.isQuotaAvailableForDispatch, false);
  assert.ok(
    snapshot.quotaByAgentId.gemini.quotaBlockReason?.includes('한도가 소진')
  );

  // Antigravity is disconnected by default
  assert.equal(
    snapshot.quotaByAgentId.antigravity.isQuotaAvailableForDispatch,
    false
  );
  assert.ok(snapshot.quotaByAgentId.antigravity.quotaBlockReason);
});

test('buildControlCenterDataReference evaluates command authority, coding team lock, and storage helpers', () => {
  const store = createInitialStore();

  // Mark all agents connected and on-duty to test assignment & coding lock rules
  store.agents = store.agents.map((a) => ({
    ...a,
    connectionStatus: '연결됨',
    workStatus: '근무 중',
  }));

  // Lock coding team to 'claude'
  store.codingTeamLock = {
    activeAgentId: 'claude',
    activeTaskId: 'task-coding-1',
    lockedAt: '2026-04-20T00:00:00.000Z',
    lastHandedOffBy: null,
    lastCompletedWorkLogId: null,
    waitingAgentIds: ['antigravity'],
  };

  // Add an approved work plan and storage vault paths
  store.workPlans = [
    {
      id: 'plan-approved-1',
      title: '통합 자료실 자동 백업 계획',
      content: 'D드라이브 원본과 G드라이브 백업 동기화',
      status: 'APPROVED',
      createdAt: '2026-04-20T00:00:00.000Z',
      updatedAt: '2026-04-20T00:00:00.000Z',
    },
    {
      id: 'plan-draft-1',
      title: '초안 계획서',
      content: '미승인 초안',
      status: 'SAVED',
      createdAt: '2026-04-20T00:00:00.000Z',
      updatedAt: '2026-04-20T00:00:00.000Z',
    },
  ];
  store.storageVaults!.central_db.driveD = 'D:\\CyberRabbit\\CentralDB';
  store.storageVaults!.backup.driveG = 'G:\\CyberRabbit\\Backup';

  const snapshot = buildControlCenterDataReference(
    store,
    {},
    'task-coding-1'
  );

  // Command authority: only 부장 ('gpt') has command authority
  assert.equal(snapshot.centralLeadAgentId, 'gpt');
  assert.deepEqual(snapshot.commandAuthorityAgentIds, ['gpt']);
  assert.equal(snapshot.assignmentByAgentId.gpt.hasCommandAuthority, true);
  assert.equal(snapshot.assignmentByAgentId.gemini.hasCommandAuthority, false);
  assert.equal(snapshot.assignmentByAgentId.claude.hasCommandAuthority, false);
  assert.equal(
    snapshot.assignmentByAgentId.antigravity.hasCommandAuthority,
    false
  );
  assert.equal(
    snapshot.assignmentByAgentId.gemini_work.hasCommandAuthority,
    false
  );

  // Coding team lock: claude can work on active task, antigravity is blocked by sequential lock
  assert.equal(snapshot.assignmentByAgentId.claude.canAssign, true);
  assert.equal(snapshot.assignmentByAgentId.claude.canAssignCodingWork, true);
  assert.equal(snapshot.assignmentByAgentId.antigravity.canAssign, false);
  assert.equal(
    snapshot.assignmentByAgentId.antigravity.canAssignCodingWork,
    false
  );
  assert.ok(
    snapshot.assignmentByAgentId.antigravity.blockReason?.includes(
      '동시 작업이 금지'
    )
  );

  // Multi-track unified team employee ('gemini_work'): can do general work, blocked on coding work while claude holds lock
  assert.equal(snapshot.assignmentByAgentId.gemini_work.jobTrack, 'multi');
  assert.equal(
    snapshot.assignmentByAgentId.gemini_work.canAssignGeneralWork,
    true
  );
  assert.equal(
    snapshot.assignmentByAgentId.gemini_work.canAssignCodingWork,
    false
  );
  assert.equal(snapshot.assignmentByAgentId.gemini_work.canAssign, true);

  // Approved work plans and storage vault lookup
  assert.equal(snapshot.approvedWorkPlans.length, 1);
  assert.equal(snapshot.approvedWorkPlans[0].id, 'plan-approved-1');
  assert.equal(
    snapshot.resolveVaultPath('central_db', 'driveD'),
    'D:\\CyberRabbit\\CentralDB'
  );
  assert.equal(
    snapshot.resolveVaultPath('backup', 'driveG'),
    'G:\\CyberRabbit\\Backup'
  );
});

test('usage-limits start/stop routes validate employeeId and return structured 501 JSON for unintegrated employees', async () => {
  const app = express();
  app.use(express.json());
  installControlCenterRoutes(app);

  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Invalid employeeId -> 400 INVALID_SERVICE
    const invalidRes = await fetch(
      `${baseUrl}/api/control-center/usage-limits/unknown_ai/start`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ intervalMinutes: 5 }),
      }
    );
    assert.equal(invalidRes.status, 400);
    const invalidJson = (await invalidRes.json()) as {
      errorCode?: string;
      error?: string;
    };
    assert.equal(invalidJson.errorCode, 'INVALID_SERVICE');

    // Unintegrated employee ('gemini_work') -> 501 USAGE_UPDATER_NOT_INTEGRATED
    const unintegratedRes = await fetch(
      `${baseUrl}/api/control-center/usage-limits/gemini_work/start`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ intervalMinutes: 5 }),
      }
    );
    assert.equal(unintegratedRes.status, 501);
    const unintegratedJson = (await unintegratedRes.json()) as {
      errorCode?: string;
      error?: string;
    };
    assert.equal(unintegratedJson.errorCode, 'USAGE_UPDATER_NOT_INTEGRATED');
    assert.ok(unintegratedJson.error?.includes('gemini_work'));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
