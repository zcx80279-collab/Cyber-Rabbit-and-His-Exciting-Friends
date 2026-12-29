import type { AIServiceId, TaskRecord } from '../types/controlCenter.ts';
import type { VillagePhase } from './VillageSprite.tsx';

export interface MuseAlertState {
  active: boolean;
  key: string | null;
  phase: VillagePhase;
  speechBubble: string | null;
  openMailboxOnClick: boolean;
}

export interface MuseAlertInput {
  workOrders: Array<{ id: string; status: string }>;
  mailbox: Array<{ id: string; status: string }>;
  tasks: Array<Pick<TaskRecord, 'id' | 'status'>>;
  runtimeStates: Record<string, { workPhase?: string }>;
  dismissedKey: string | null;
}

/**
 * 차차가 확인해야 할 알림 상태를 우선순위에 따라 계산한다.
 * 같은 알림 키를 이미 닫았거나 확인한 경우에는 반복해서 띄우지 않는다.
 */
export function resolveMuseAlert({
  workOrders,
  mailbox,
  tasks,
  runtimeStates,
  dismissedKey,
}: MuseAlertInput): MuseAlertState {
  let key: string | null = null;
  let speechBubble: string | null = null;
  let phase: VillagePhase = 'idle';
  let openMailboxOnClick = false;

  const pendingPermissions = workOrders
    .filter((o) => o.status === 'pending_permission')
    .map((o) => o.id)
    .sort();

  if (pendingPermissions.length > 0) {
    key = `perm:${pendingPermissions.join(',')}`;
    speechBubble = '권한 수락할 게 있어요';
    phase = 'awaiting_ack';
  } else {
    const pendingApprovals = [
      ...workOrders.filter((o) => o.status === 'pending_approval').map((o) => `wo:${o.id}`),
      ...mailbox.filter((m) => m.status === 'pending_approval').map((m) => `mail:${m.id}`),
    ].sort();

    if (pendingApprovals.length > 0) {
      key = `approval:${pendingApprovals.join(',')}`;
      speechBubble = '확인할 보고서가 있어요';
      phase = 'awaiting_ack';
      openMailboxOnClick = true;
    } else {
      const pendingTasks = tasks
        .filter((t) => t.status === 'WORK_CONFIRMATION_REQUESTED' || t.status === 'NEEDS_USER_CONFIRMATION')
        .map((t) => t.id)
        .sort();

      if (pendingTasks.length > 0) {
        key = `task:${pendingTasks.join(',')}`;
        speechBubble = '확인할 작업이 있어요';
        phase = 'awaiting_ack';
      } else {
        const alertAgents = Object.entries(runtimeStates)
          .filter(([, s]) => s?.workPhase === 'awaiting_ack' || s?.workPhase === 'error')
          .map(([id, s]) => `${id as AIServiceId}:${s.workPhase}`)
          .sort();

        if (alertAgents.length > 0) {
          const hasError = alertAgents.some((entry) => entry.endsWith(':error'));
          key = `runtime:${alertAgents.join(',')}`;
          speechBubble = hasError ? '오류 확인이 필요해요' : '확인할 알림이 있어요';
          phase = hasError ? 'error' : 'awaiting_ack';
        }
      }
    }
  }

  if (!key || key === dismissedKey) {
    return {
      active: false,
      key,
      phase: 'idle',
      speechBubble: null,
      openMailboxOnClick: false,
    };
  }

  return {
    active: true,
    key,
    phase,
    speechBubble,
    openMailboxOnClick,
  };
}
