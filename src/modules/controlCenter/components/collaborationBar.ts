import type { AiCollaborationRecord, TaskRecord } from '../types/controlCenter.ts';
import { getAiDisplayName, getCollaborationStatusLabel } from '../engine/collaborationRelay.ts';

export type CollaborationTone = 'active' | 'done' | 'failed' | 'waiting';

export interface CollaborationBarRow {
  id: string;
  taskId: string;
  round: number;
  requesterName: string;
  responderName: string;
  requestSummary: string;
  statusLabel: string;
  tone: CollaborationTone;
  /** 결과 반환 여부 표시 */
  resultLabel: '반환 완료 ✓' | '대기 중' | '실패 ✕';
  /** 기존 업무 재개 여부 표시 */
  resumeLabel: '재개 완료 ✓' | '재개 중…' | '대기';
  /** 도와준 결과를 검수했을 때만 있음. 예: "검수 토순이 통과" */
  reviewLabel?: string;
  isActive: boolean;
  createdAt: string;
}

function getReviewLabel(record: AiCollaborationRecord): string | undefined {
  if (!record.reviewVerdict) return undefined;
  if (record.reviewVerdict === 'failed') return '검수 못 함';
  const who = record.reviewerId ? getAiDisplayName(record.reviewerId) : '';
  return `검수 ${who} ${record.reviewVerdict === 'pass' ? '통과' : '보완 필요'}`.replace('  ', ' ');
}

export function getCollaborationTone(record: AiCollaborationRecord): CollaborationTone {
  if (record.status === 'NEEDS_APPROVAL') return 'waiting';
  if (record.status === 'FAILED' && !record.resumedOriginalTask) return 'failed';
  if (record.status === 'RESUMED' || record.status === 'FAILED') return 'done';
  return 'active';
}

export function toCollaborationBarRow(record: AiCollaborationRecord): CollaborationBarRow {
  const failedResult = record.status === 'FAILED' || record.status === 'NEEDS_APPROVAL';
  const resultLabel = record.resultReturned ? '반환 완료 ✓' : failedResult ? '실패 ✕' : '대기 중';
  const resumeLabel = record.resumedOriginalTask
    ? '재개 완료 ✓'
    : record.status === 'RESUMING'
      ? '재개 중…'
      : '대기';
  const tone = getCollaborationTone(record);
  return {
    id: record.id,
    taskId: record.taskId,
    round: record.round,
    requesterName: getAiDisplayName(record.requesterId),
    responderName: getAiDisplayName(record.responderId),
    requestSummary: record.requestSummary,
    statusLabel: getCollaborationStatusLabel(record),
    tone,
    resultLabel,
    resumeLabel,
    reviewLabel: getReviewLabel(record),
    isActive: tone === 'active',
    createdAt: record.createdAt,
  };
}

/** 진행 중인 협업은 위에, 끝난 것은 최근순으로 최대 recentLimit건 보여 줍니다. */
export function collectCollaborationRows(
  tasks: ReadonlyArray<Pick<TaskRecord, 'collaborations'>>,
  recentLimit = 5
): CollaborationBarRow[] {
  const rows = tasks
    .flatMap((task) => task.collaborations ?? [])
    .map(toCollaborationBarRow)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const active = rows.filter((row) => row.isActive);
  const finished = rows.filter((row) => !row.isActive).slice(0, recentLimit);
  return [...active, ...finished];
}
