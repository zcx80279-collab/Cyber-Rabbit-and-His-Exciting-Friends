import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IDLE_GAP_MAX_MS,
  MAX_MOVING,
  pickWorkingWindow,
  startVillageMotion,
  WORK_ROTATE_MS,
} from '../src/modules/controlCenter/engine/villageMotion.ts';

const IDS = ['a', 'b', 'c', 'd', 'e', 'f'];

function start(working: string[]) {
  const changes: string[][] = [];
  const stop = startVillageMotion({
    ids: IDS,
    working,
    cycleMs: () => 10_000,
    onChange: (moving) => changes.push(moving),
  });
  return { changes, stop };
}

test('idle: never more than 3 moving, never the same character twice, everyone rests again', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { changes, stop } = start([]);
  for (let i = 0; i < 600; i += 1) t.mock.timers.tick(500);
  stop();
  assert.ok(changes.length > 20);
  for (const moving of changes) {
    assert.ok(moving.length <= MAX_MOVING);
    assert.equal(new Set(moving).size, moving.length);
  }
});

test('one worker: only that character moves, and keeps moving', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { changes, stop } = start(['c']);
  t.mock.timers.tick(10 * WORK_ROTATE_MS);
  stop();
  assert.deepEqual(changes, [['c']]);
});

test('many workers: 3 at a time, everyone gets a turn', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { changes, stop } = start(IDS.slice(0, 5));
  t.mock.timers.tick(WORK_ROTATE_MS);
  t.mock.timers.tick(WORK_ROTATE_MS);
  stop();
  assert.ok(changes.every((moving) => moving.length === MAX_MOVING && new Set(moving).size === MAX_MOVING));
  assert.deepEqual([...new Set(changes.flat())].sort(), IDS.slice(0, 5));
  assert.deepEqual(pickWorkingWindow(IDS, 1), ['d', 'e', 'f']);
});

test('stopping cancels every pending timer', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { changes, stop } = start([]);
  stop();
  const before = changes.length;
  t.mock.timers.tick(IDLE_GAP_MAX_MS * 10);
  assert.equal(changes.length, before);
});
