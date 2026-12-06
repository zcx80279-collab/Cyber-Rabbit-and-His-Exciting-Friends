import test from 'node:test';
import assert from 'node:assert/strict';
import { toCompanionWorkOrder } from '../server/controlCenter/companionView.ts';
import type { WorkOrder } from '../server/controlCenter/workOrderService.ts';

test('companion work order exposes failure, permission request, output and reviews under the names the phone app reads', () => {
  const base = {
    id: 'work_1', title: 't', instruction: 'i', currentAssignee: 'claude', participants: ['claude'],
    status: 'interrupted', executionEpoch: 1, revisionRequests: [], currentReviewIndex: -1,
    savedToArchive: false, createdAt: 'x', updatedAt: 'x', history: [],
    failureReason: '권한 없음', latestOutput: '결과',
    pendingPermission: { reason: '명령 실행 필요', requestedAction: 'npm test', requestedAt: 'x' },
    reviewQueue: [{ order: 1, assignedAi: 'gpt', status: 'pending' }],
    handoffRecords: [{ at: 'x', fromAi: 'claude', toAi: 'gpt', reason: 'r', preservedOutputSummary: 's' }],
  } as unknown as WorkOrder;
  const v = toCompanionWorkOrder(base);
  assert.equal(v.lastError, '권한 없음');
  assert.equal(v.permissionReason, ['명령 실행 필요', 'npm test'].join('\n'));
  assert.equal(v.output, '결과');
  assert.equal(v.reviewSteps?.length, 1);
  assert.equal(v.handoffs?.length, 1);
  assert.equal(v.id, 'work_1');
});
