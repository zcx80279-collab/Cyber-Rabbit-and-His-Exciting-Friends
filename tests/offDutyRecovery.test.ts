import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveWorkStatusFromProbe } from '../src/modules/controlCenter/connectors/aiConnectors.ts';

const probe = (isExhausted: boolean) =>
  ({
    connectionStatus: '연결됨',
    quota: { isExhausted, isApproachingLimit: false },
  }) as never;
const agent = (extra: Record<string, unknown>) => ({ id: 'antigravity', workStatus: '퇴근', ...extra }) as never;

test('a manual clock-out stays until the admin returns the agent', () => {
  assert.equal(deriveWorkStatusFromProbe(agent({ offDutyReason: 'manual' }), probe(false)), '퇴근');
});

test('a quota or unknown clock-out recovers once the connector reports quota is available', () => {
  assert.equal(deriveWorkStatusFromProbe(agent({ offDutyReason: 'quota' }), probe(false)), '근무 중');
  assert.equal(deriveWorkStatusFromProbe(agent({}), probe(false)), '근무 중');
});

test('an exhausted connector is still off duty', () => {
  assert.equal(deriveWorkStatusFromProbe(agent({ offDutyReason: 'quota' }), probe(true)), '퇴근');
});
