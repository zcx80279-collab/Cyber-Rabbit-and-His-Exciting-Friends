import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAlarm,
  getDueAlarms,
  getNextAlarm,
  markFired,
  sanitizeAlarms,
  snoozeAlarm,
} from '../src/utils/alarmStorage.ts';

// 2026-12-14 는 월요일
const at = (h: number, m: number, day = 14) => new Date(2026, 11, day, h, m, 5);

test('시간이 맞으면 울리고 다른 시간엔 안 울린다', () => {
  const a = createAlarm({ id: 'a', time: '07:30', repeat: 'daily' });
  assert.equal(getDueAlarms([a], at(7, 30)).length, 1);
  assert.equal(getDueAlarms([a], at(7, 31)).length, 0);
});

test('같은 분에는 한 번만 울린다', () => {
  const a = createAlarm({ id: 'a', time: '07:30', repeat: 'daily' });
  const fired = markFired([a], ['a'], at(7, 30));
  assert.equal(getDueAlarms(fired, at(7, 30)).length, 0);
  assert.equal(getDueAlarms(fired, at(7, 30, 15)).length, 1); // 다음 날은 다시 울림
});

test('한 번짜리는 울린 뒤 자동으로 꺼진다', () => {
  const a = createAlarm({ id: 'a', time: '07:30', repeat: 'once' });
  const [fired] = markFired([a], ['a'], at(7, 30));
  assert.equal(fired.enabled, false);
});

test('평일/요일 반복', () => {
  const wk = createAlarm({ id: 'w', time: '08:00', repeat: 'weekdays' });
  assert.equal(getDueAlarms([wk], at(8, 0, 14)).length, 1); // 월
  assert.equal(getDueAlarms([wk], at(8, 0, 20)).length, 0); // 일
  const custom = createAlarm({ id: 'c', time: '08:00', repeat: 'custom', days: [0] });
  assert.equal(getDueAlarms([custom], at(8, 0, 20)).length, 1);
  assert.equal(getDueAlarms([custom], at(8, 0, 14)).length, 0);
});

test('꺼진 알람은 울리지 않는다', () => {
  const a = createAlarm({ id: 'a', time: '07:30', repeat: 'daily', enabled: false });
  assert.equal(getDueAlarms([a], at(7, 30)).length, 0);
});

test('스누즈는 지정 시간 뒤에 다시 울린다', () => {
  const a = createAlarm({ id: 'a', time: '07:30', repeat: 'once' });
  const fired = markFired([a], ['a'], at(7, 30));
  const snoozed = snoozeAlarm(fired, 'a', at(7, 30), 5);
  assert.equal(getDueAlarms(snoozed, at(7, 33)).length, 0);
  assert.equal(getDueAlarms(snoozed, at(7, 36)).length, 1);
  const after = markFired(snoozed, ['a'], at(7, 36));
  assert.equal(after[0].snoozedUntil, undefined);
  assert.equal(after[0].enabled, false);
});

test('다음 알람 계산', () => {
  const a = createAlarm({ id: 'a', time: '07:30', repeat: 'daily' });
  const b = createAlarm({ id: 'b', time: '09:00', repeat: 'daily' });
  const next = getNextAlarm([b, a], at(8, 0));
  assert.equal(next?.alarm.id, 'b');
  const tomorrow = getNextAlarm([a], at(8, 0));
  assert.equal(tomorrow?.at.getDate(), 15);
  assert.equal(getNextAlarm([createAlarm({ enabled: false })], at(8, 0)), null);
});

test('잘못된 저장값은 걸러낸다', () => {
  const out = sanitizeAlarms([
    null,
    { id: 'x', time: '25:00' },
    { id: 'ok', time: '06:05', repeat: 'custom', days: [1, 9, 'a'] },
    { id: 'ok', time: '06:05' },
    { id: 'bad-custom', time: '06:05', repeat: 'custom', days: [] },
  ]);
  assert.deepEqual(out.map((a) => a.id), ['ok', 'bad-custom']);
  assert.deepEqual(out[0].days, [1]);
  assert.equal(out[1].repeat, 'once');
  assert.deepEqual(sanitizeAlarms('nope'), []);
});
