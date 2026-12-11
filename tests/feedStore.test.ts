import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createFeedStore } = require('../desktop/feedStore.cjs');

function tempFile() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'feed-')), 'feed.json');
}

test('새 알림은 맨 위에 쌓이고 지우기 전까지 남는다', () => {
  let t = 1_000_000;
  const store = createFeedStore({ file: tempFile(), now: () => (t += 1000) });
  store.add({ title: '백업했어요', source: '백업', level: 'success' });
  store.add({ title: '중앙통제실 승인 필요', source: '중앙통제실', level: 'warn', body: '계획서 확인' });
  const list = store.list();
  assert.equal(list.length, 2);
  assert.equal(list[0].title, '중앙통제실 승인 필요');
  assert.equal(list[1].level, 'success');
});

test('같은 알림이 짧은 시간에 반복되면 한 번만 보여준다', () => {
  let t = 5_000_000;
  const store = createFeedStore({ file: tempFile(), dedupeMs: 60_000, now: () => t });
  assert.ok(store.add({ title: '오류', source: 'X', body: 'a', level: 'error' }));
  t += 10_000;
  assert.equal(store.add({ title: '오류', source: 'X', body: 'a', level: 'error' }), null);
  t += 61_000;
  assert.ok(store.add({ title: '오류', source: 'X', body: 'a', level: 'error' }));
  assert.equal(store.list().length, 2);
});

test('하나씩 지우기와 전체 지우기', () => {
  let t = 1;
  const store = createFeedStore({ file: tempFile(), now: () => (t += 1000) });
  const a = store.add({ title: 'A' });
  store.add({ title: 'B' });
  assert.equal(store.remove(a.id), true);
  assert.equal(store.remove('없는-id'), false);
  assert.deepEqual(store.list().map((i: { title: string }) => i.title), ['B']);
  assert.equal(store.clear(), true);
  assert.equal(store.list().length, 0);
  assert.equal(store.clear(), false);
});

test('앱을 껐다 켜도 알림이 남아 있다', () => {
  const file = tempFile();
  let t = 10;
  const first = createFeedStore({ file, now: () => (t += 1000) });
  first.add({ title: '남아 있어야 함', source: '백업' });
  const second = createFeedStore({ file });
  assert.equal(second.list().length, 1);
  assert.equal(second.list()[0].title, '남아 있어야 함');
});

test('제목이 없거나 잘못된 값은 버리고 알 수 없는 단계는 info로 바꾼다', () => {
  const file = tempFile();
  const store = createFeedStore({ file });
  assert.equal(store.add({ title: '   ' }), null);
  assert.equal(store.add(null), null);
  assert.equal(store.add({ title: 'ok', level: '???' }).level, 'info');
  fs.writeFileSync(file, '이건 JSON이 아님');
  assert.deepEqual(createFeedStore({ file }).list(), []);
});

test('목록이 바뀌면 구독자에게 알린다', () => {
  const store = createFeedStore({ file: tempFile() });
  const seen: number[] = [];
  const off = store.subscribe((items: unknown[]) => seen.push(items.length));
  store.add({ title: 'A' });
  store.clear();
  off();
  store.add({ title: 'B' });
  assert.deepEqual(seen, [1, 0]);
});

test('최대 개수를 넘으면 오래된 것부터 버린다', () => {
  let t = 0;
  const store = createFeedStore({ file: tempFile(), max: 3, now: () => (t += 1000) });
  for (const n of ['1', '2', '3', '4']) store.add({ title: n });
  assert.deepEqual(store.list().map((i: { title: string }) => i.title), ['4', '3', '2']);
});

test('토큰·키·개인 경로는 알림에 그대로 남지 않는다', () => {
  const store = createFeedStore({ file: tempFile() });
  // 배포 전 비밀값 검사에 걸리지 않도록 가짜 토큰은 조각을 이어 붙여 만든다.
  const fakePat = ['github', 'pat', 'ABCDEFGHIJKLMNOPQRSTUV'].join('_');
  const item = store.add({
    title: '오류 token=abc123secretvalue',
    body: `실패: Bearer abcdefghijklmnop12345 / ${fakePat} / C:\\Users\\me\\private\\data.json`,
  });
  assert.ok(!item.title.includes('abc123secretvalue'));
  assert.ok(!item.body.includes('abcdefghijklmnop12345'));
  assert.ok(!item.body.includes(fakePat));
  assert.ok(!item.body.includes('C:\\Users'));
  assert.ok(item.body.includes('[REDACTED'));
});
