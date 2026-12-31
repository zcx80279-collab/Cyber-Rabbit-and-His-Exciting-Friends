/**
 * 개발 업무 수칙: 기획을 보고하고 답을 기다립니다.
 * 답이 없는 기획이 있으면 다음 개발 업무는 1시간 뒤에야 시작합니다(그 업무도 기획 보고까지만).
 */
import type { TaskRecord } from '../types/controlCenter.ts';
import { PLAN_APPROVAL_REASON, detectPlanApprovalRequest } from './chatModePolicy.ts';
import { boardCategory } from './boardItems.ts';

export const PLAN_FEEDBACK_WAIT_MS = 60 * 60 * 1000;

function awaitsPlanFeedback(task: TaskRecord): boolean {
  if (task.signedAt) return false;
  if (task.status === 'WORK_CONFIRMATION_REQUESTED') {
    return task.confirmationRequest?.reason === PLAN_APPROVAL_REASON;
  }
  return (
    task.status === 'NEEDS_USER_CONFIRMATION' &&
    detectPlanApprovalRequest(task.finalReport ?? task.latestOutput ?? '')
  );
}

/** 이 업무를 지금 시작해도 되면 0, 아니면 기다릴 시간(ms). */
export function planWaitMs(task: TaskRecord, tasks: readonly TaskRecord[], now: number): number {
  // 일상 업무와, 이미 한 번 실행한 업무(승인·수정 뒤 이어 하기)는 막지 않습니다.
  if (boardCategory(task.project) !== 'dev' || task.totalAiCalls > 0) return 0;
  let wait = 0;
  for (const other of tasks) {
    if (other.id === task.id || boardCategory(other.project) !== 'dev' || !awaitsPlanFeedback(other)) continue;
    const left = Date.parse(other.updatedAt) + PLAN_FEEDBACK_WAIT_MS - now;
    if (left > wait) wait = left;
  }
  return wait;
}
