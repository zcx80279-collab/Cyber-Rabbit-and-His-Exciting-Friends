import test from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter, shouldReportError } from '../src/utils/desktopFeedReporter.ts';

test('무해한 브라우저 경고와 사용자가 취소한 요청은 알림창에 올리지 않는다', () => {
  assert.equal(shouldReportError('ResizeObserver loop completed with undelivered notifications.'), false);
  assert.equal(shouldReportError('Script error.'), false);
  assert.equal(shouldReportError('AbortError: The operation was aborted'), false);
  assert.equal(shouldReportError('   '), false);
});

test('진짜 오류는 알림창에 올린다', () => {
  assert.equal(shouldReportError("Cannot read properties of undefined (reading 'map')"), true);
});

test('오류가 반복돼도 1분에 5개까지만 올리고, 시간이 지나면 다시 올린다', () => {
  let t = 0;
  const allow = createRateLimiter(5, 60_000, () => t);
  const first = Array.from({ length: 8 }, () => allow());
  assert.deepEqual(first, [true, true, true, true, true, false, false, false]);
  t = 59_999;
  assert.equal(allow(), false);
  t = 60_000;
  assert.equal(allow(), true);
});
