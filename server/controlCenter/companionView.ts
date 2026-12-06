import type { WorkOrder } from './workOrderService.ts';

/**
 * 휴대폰 앱이 읽는 이름으로 업무 항목을 맞춰 줍니다.
 * (서버 이름과 달라서 실패 사유·권한 요청·보고서가 비어 보이던 문제 방지)
 */
export function toCompanionWorkOrder(order: WorkOrder) {
  const permission = order.pendingPermission;
  return {
    ...order,
    lastError: order.failureReason,
    permissionReason: permission
      ? [permission.reason, permission.requestedAction].filter(Boolean).join('\n')
      : undefined,
    output: order.latestOutput,
    reviewSteps: order.reviewQueue,
    handoffs: order.handoffRecords,
  };
}
