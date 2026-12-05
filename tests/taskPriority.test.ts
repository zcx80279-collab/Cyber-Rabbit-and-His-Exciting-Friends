import test from 'node:test';
import assert from 'node:assert/strict';
import { takeNextByPriority } from '../src/modules/controlCenter/engine/taskPriority.ts';

test('긴급 → 보통 → 낮음, 같은 순위는 들어온 순서로 꺼낸다', () => {
  const tasks = [
    { id: 'low', priority: 'low' as const },
    { id: 'first' },
    { id: 'urgent', priority: 'urgent' as const },
    { id: 'second', priority: 'normal' as const },
  ];
  const queue = tasks.map((t) => ({ taskId: t.id }));
  const order: string[] = [];
  while (queue.length) order.push(takeNextByPriority(queue, tasks)!.taskId);
  assert.deepEqual(order, ['urgent', 'first', 'second', 'low']);
});
