import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearProbeCache,
  executeConnectorById,
  getConnector,
  listConnectors,
  probeConnectorWithCache,
  registerConnector,
  type AIConnector,
} from '../server/controlCenter/adapters/connectorRegistry.ts';
import { registerBuiltInConnectors } from '../server/controlCenter/adapters/registerBuiltInConnectors.ts';
import {
  getAllConnectorRuntimeStates,
  getConnectorRuntimeState,
  markConnectorAck,
  markConnectorAwaitingAck,
  resetConnectorRuntimeStates,
} from '../server/controlCenter/adapters/connectorState.ts';

test('registerBuiltInConnectors registers all 8 AI services', () => {
  registerBuiltInConnectors();
  const ids = listConnectors().map((c) => c.serviceId);
  for (const expected of ['gpt', 'gemini', 'claude', 'antigravity', 'aider', 'gemini_work', 'claude', 'cezar'] as const) {
    assert.ok(ids.includes(expected), `Expected ${expected} to be registered`);
    assert.ok(getConnector(expected), `Expected getConnector(${expected}) to return connector`);
  }
});

test('probeConnectorWithCache caches results and deduplicates in-flight probes', async () => {
  clearProbeCache('claude');
  let probeCalls = 0;
  const mockConnector: AIConnector = {
    serviceId: 'claude',
    probe: async () => {
      probeCalls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return {
        serviceId: 'claude',
        connectionStatus: '연결됨',
        activeChannel: 'mock',
        officialMethods: [],
        subscriptionSupportNote: '',
        requiresPaidApproval: false,
        probedAt: new Date().toISOString(),
      };
    },
    execute: async () => ({
      ok: true,
      serviceId: 'claude',
      channelUsed: 'mock',
      text: 'ok',
      executedAt: new Date().toISOString(),
    }),
  };

  // Concurrent calls should share a single in-flight probe
  const [r1, r2] = await Promise.all([
    probeConnectorWithCache(mockConnector, undefined, 5000),
    probeConnectorWithCache(mockConnector, undefined, 5000),
  ]);
  assert.equal(probeCalls, 1);
  assert.equal(r1.activeChannel, 'mock');
  assert.equal(r2.activeChannel, 'mock');

  // Subsequent call within TTL should hit cache
  await probeConnectorWithCache(mockConnector, undefined, 5000);
  assert.equal(probeCalls, 1);

  // forceRefresh bypasses cache
  await probeConnectorWithCache(mockConnector, { forceRefresh: true }, 5000);
  assert.equal(probeCalls, 2);
});

test('executeConnectorById tracks working, idle, error, and ack states', async () => {
  resetConnectorRuntimeStates();
  registerConnector({
    serviceId: 'claude',
    probe: async () => ({
      serviceId: 'claude',
      connectionStatus: '연결됨',
      activeChannel: 'mock',
      officialMethods: [],
      subscriptionSupportNote: '',
      requiresPaidApproval: false,
      reason: 'mock',
      quota: {
        remainingQuotaLabel: 'mock',
        resetTimeLabel: 'mock',
        isExhausted: false,
        isApproachingLimit: false,
        source: 'cli_status',
        sessionCallCount: 0,
        lastUpdatedAt: null,
      },
      probedAt: new Date().toISOString(),
    }),
    execute: async (req) => {
      const during = getConnectorRuntimeState('claude');
      assert.equal(during.workPhase, 'working');
      assert.equal(during.activeTaskCount, 1);
      if (req.prompt === 'fail') {
        return {
          ok: false,
          serviceId: 'claude',
          channelUsed: 'mock',
          text: '',
          errorMessage: 'failed',
          executedAt: new Date().toISOString(),
        };
      }
      return {
        ok: true,
        serviceId: 'claude',
        channelUsed: 'mock',
        text: 'done',
        executedAt: new Date().toISOString(),
      };
    },
  });

  const okRes = await executeConnectorById(
    'claude',
    {
      serviceId: 'claude',
      prompt: 'hello',
      userApprovedExecution: true,
    },
    { messageId: 'msg-101' }
  );
  assert.equal(okRes.ok, true);

  const afterOk = getConnectorRuntimeState('claude');
  assert.equal(afterOk.workPhase, 'idle');
  assert.equal(afterOk.activeTaskCount, 0);
  assert.equal(afterOk.lastMessageId, 'msg-101');
  assert.ok(afterOk.lastAckAt);

  const failRes = await executeConnectorById('claude', {
    serviceId: 'claude',
    prompt: 'fail',
    userApprovedExecution: true,
  });
  assert.equal(failRes.ok, false);
  assert.equal(getConnectorRuntimeState('claude').workPhase, 'error');

  markConnectorAwaitingAck('claude', 'msg-202');
  assert.equal(getConnectorRuntimeState('claude').workPhase, 'awaiting_ack');
  markConnectorAck('claude', 'msg-202');
  assert.equal(getConnectorRuntimeState('claude').workPhase, 'idle');
  assert.ok(getAllConnectorRuntimeStates().claude);
});
