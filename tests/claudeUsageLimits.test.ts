import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getClaudeUsageState,
  parseClaudeRateLimitLine,
  recordClaudeRateLimitsFromStream,
} from '../server/controlCenter/claudeUsageStore.ts';
import { extractClaudeStreamResult } from '../server/controlCenter/adapters/claudeAdapter.ts';
import { getClaudeUsageLimitStatus } from '../server/controlCenter/claudeUsageService.ts';

const FUTURE_SEC = Math.floor(Date.now() / 1000) + 3600;
const PAST_SEC = Math.floor(Date.now() / 1000) - 60;

function rateLimitLine(fiveHourUtil: number, fiveHourReset: number): string {
  return JSON.stringify({
    type: 'rate_limit_event',
    rate_limit_info: {
      status: 'allowed',
      rateLimitType: 'five_hour',
      unifiedWindows: {
        five_hour: { utilization: fiveHourUtil, resetsAt: fiveHourReset, status: 'allowed' },
        seven_day: { utilization: 0.02, resetsAt: FUTURE_SEC + 86400, status: 'allowed' },
      },
    },
  });
}

test('parses Claude Code rate_limit_event utilization (0..1) into used percent', () => {
  const snap = parseClaudeRateLimitLine(rateLimitLine(0.114, FUTURE_SEC));
  assert.ok(snap);
  assert.equal(snap.fiveHour?.usedPercent, 11.4);
  assert.equal(snap.fiveHour?.resetsAtMs, FUTURE_SEC * 1000);
  assert.equal(snap.sevenDay?.usedPercent, 2);
});

test('ignores non rate-limit lines and malformed JSON', () => {
  assert.equal(parseClaudeRateLimitLine('{"type":"result","result":"ok"}'), null);
  assert.equal(parseClaudeRateLimitLine('{"type":"rate_limit_event"'), null);
  assert.equal(parseClaudeRateLimitLine('plain text'), null);
});

test('records the latest snapshot from a stream and exposes remaining percent for the UI', () => {
  const stream = [
    '{"type":"system","subtype":"init"}',
    rateLimitLine(0.1, FUTURE_SEC),
    rateLimitLine(0.25, FUTURE_SEC),
    '{"type":"result","subtype":"success","is_error":false,"result":"ok"}',
  ].join('\n');
  assert.equal(recordClaudeRateLimitsFromStream(stream), true);
  assert.equal(getClaudeUsageState().snapshot?.fiveHour?.usedPercent, 25);

  const status = getClaudeUsageLimitStatus();
  assert.equal(status.employeeId, 'claude');
  assert.equal(status.supported, true);
  assert.equal(status.data?.shortTerm?.remainingPercent, 75);
  assert.equal(status.data?.weekly?.remainingPercent, 98);
  assert.match(status.data?.shortTerm?.resetsAtKST ?? '', /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
});

test('a window whose reset time has passed is shown as fully available', () => {
  recordClaudeRateLimitsFromStream(rateLimitLine(0.9, PAST_SEC));
  const status = getClaudeUsageLimitStatus();
  assert.equal(status.data?.shortTerm?.remainingPercent, 100);
  assert.equal(status.data?.shortTerm?.resetsAtKST, '');
});

test('extracts the final reply text and error flag from stream-json output', () => {
  const ok = extractClaudeStreamResult(
    `${rateLimitLine(0.1, FUTURE_SEC)}\n{"type":"result","subtype":"success","is_error":false,"result":"안녕하세요"}\n`
  );
  assert.deepEqual(ok, { text: '안녕하세요', isError: false });

  const failed = extractClaudeStreamResult(
    '{"type":"result","subtype":"error","is_error":true,"result":"usage limit reached"}'
  );
  assert.deepEqual(failed, { text: 'usage limit reached', isError: true });

  assert.equal(extractClaudeStreamResult('{"type":"system"}'), null);
});
