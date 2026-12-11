import type { TaskPriority, TaskRecord } from '../types/controlCenter.ts';

const RANK: Record<TaskPriority, number> = { urgent: 0, normal: 1, low: 2 };

/** 대기열에서 우선순위가 가장 높은 업무를 꺼냅니다. 같은 순위는 먼저 들어온 순서입니다. */
export function takeNextByPriority<T extends { taskId: string }>(
  queue: T[],
  tasks: ReadonlyArray<Pick<TaskRecord, 'id' | 'priority'>>
): T | undefined {
  const rank = (item: T) => RANK[tasks.find((t) => t.id === item.taskId)?.priority ?? 'normal'];
  let best = 0;
  for (let i = 1; i < queue.length; i += 1) {
    if (rank(queue[i]) < rank(queue[best])) best = i;
  }
  return queue.splice(best, 1)[0];
}
