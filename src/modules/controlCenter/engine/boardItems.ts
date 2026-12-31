/** 벽 보드에 올라가는 업무 목록. 화면에서 만든 업무와 서버 작업 지시를 한 줄로 모읍니다. */
import type { TaskRecord, TaskStatus } from '../types/controlCenter.ts';

export interface BoardOrder {
  id: string;
  title: string;
  instruction: string;
  currentAssignee: string | null;
  status: string;
  project?: string;
  initialReport?: string;
  latestOutput?: string;
  failureReason?: string;
  revisionRequests?: string[];
  pendingPermission?: { kind?: 'permission' | 'question'; reason: string; requestedAt: string };
  history?: Array<{ at: string; actor: string; action: string; detail: string }>;
  createdAt?: string;
}

export type BoardCategory = 'dev' | 'general';

export interface BoardItem {
  id: string;
  source: 'task' | 'order';
  title: string;
  category: BoardCategory;
  assignees: string[];
  status: string;
  /** 사용자의 답·승인이 있어야 다음으로 갑니다. */
  needsAnswer: boolean;
  createdAt: string;
}

const ANSWER_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set([
  'NEEDS_USER_CONFIRMATION',
  'WORK_CONFIRMATION_REQUESTED',
  'ERROR',
]);
const ANSWER_ORDER_STATUSES: ReadonlySet<string> = new Set([
  'pending_permission',
  'pending_approval',
  'failed',
  'interrupted',
]);

export function boardCategory(project: string | undefined): BoardCategory {
  return project && project !== 'etc' && project !== 'general' ? 'dev' : 'general';
}

export function boardItems(
  tasks: readonly TaskRecord[],
  orders: readonly BoardOrder[],
  archivedTaskIds: ReadonlySet<string> = new Set()
): BoardItem[] {
  const fromTasks: BoardItem[] = tasks
    .filter((t) => !t.signedAt && !archivedTaskIds.has(t.id))
    .map((t) => ({
      id: t.id,
      source: 'task',
      title: t.title || t.commandText.slice(0, 40),
      category: boardCategory(t.project),
      assignees: t.assignedAgentIds ?? (t.targetAiId ? [t.targetAiId] : []),
      status: t.status,
      needsAnswer: ANSWER_TASK_STATUSES.has(t.status),
      createdAt: t.createdAt,
    }));
  const fromOrders: BoardItem[] = orders
    .filter((o) => o.status !== 'approved')
    .map((o) => ({
      id: o.id,
      source: 'order',
      title: o.title,
      category: boardCategory(o.project),
      assignees: o.currentAssignee ? [o.currentAssignee] : [],
      status: o.status,
      needsAnswer: ANSWER_ORDER_STATUSES.has(o.status),
      createdAt: o.createdAt ?? '',
    }));
  return [...fromTasks, ...fromOrders].sort(
    (a, b) => Number(b.needsAnswer) - Number(a.needsAnswer) || b.createdAt.localeCompare(a.createdAt)
  );
}
