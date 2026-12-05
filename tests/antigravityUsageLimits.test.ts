import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getAntigravityUsageLimitStatus,
  parseAgyUsageJson,
} from '../server/controlCenter/antigravityUsageService.ts';

test('parses agy usage --json output for Gemini Models 5h and weekly buckets', () => {
  const futureIso5h = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
  const futureIsoWeekly = new Date(Date.now() + 3 * 86400 * 1000).toISOString();
  const sample = JSON.stringify({
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: {
        groups: [
          {
            name: 'Gemini Models',
            buckets: [
              {
                id: 'gemini-weekly',
                window: 'weekly',
                remaining_fraction: 0.57749,
                reset_time: futureIsoWeekly,
              },
              {
                id: 'gemini-5h',
                window: '5h',
                remaining_fraction: 0.9862,
                reset_time: futureIso5h,
              },
            ],
          },
          {
            name: 'Claude and GPT models',
            buckets: [
              { id: '3p-weekly', window: 'weekly', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' },
              { id: '3p-5h', window: '5h', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' },
            ],
          },
        ],
      },
    },
  });

  const snap = parseAgyUsageJson(sample);
  assert.ok(snap);
  assert.equal(snap.fiveHour?.remainingPercent, 98.6);
  assert.equal(snap.fiveHour?.usedPercent, 1.4);
  assert.equal(snap.weekly?.remainingPercent, 57.7);
  assert.equal(snap.weekly?.usedPercent, 42.3);
  assert.ok(snap.fiveHour?.resetsAtMs && snap.fiveHour.resetsAtMs > Date.now());
});

test('treats 1970-01-01T00:00:00Z reset_time as null and ignores invalid JSON', () => {
  assert.equal(parseAgyUsageJson('not json'), null);
  assert.equal(parseAgyUsageJson('{}'), null);

  const untouched = JSON.stringify({
    command: {
      data: {
        groups: [
          {
            name: 'Gemini Models',
            buckets: [
              { window: '5h', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' },
            ],
          },
        ],
      },
    },
  });
  const snap = parseAgyUsageJson(untouched);
  assert.ok(snap);
  assert.equal(snap.fiveHour?.remainingPercent, 100);
  assert.equal(snap.fiveHour?.resetsAtMs, null);
});

test('getAntigravityUsageLimitStatus returns supported EmployeeUsageLimitStatus shape', () => {
  const status = getAntigravityUsageLimitStatus();
  assert.equal(status.employeeId, 'antigravity');
  assert.equal(status.employeeName, 'Antigravity');
  assert.equal(status.supported, true);
  assert.ok(status.schedulerStatus === 'running' || status.schedulerStatus === 'stopped');
});
