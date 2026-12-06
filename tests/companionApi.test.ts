import test from 'node:test';
import assert from 'node:assert/strict';
import { companionApi } from '../companion-app/src/services/companionApi.ts';

test('companion new work order uses the field names the PC server reads', async () => {
  const originalFetch = globalThis.fetch;
  let sent: Record<string, unknown> = {};
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    sent = JSON.parse(String(init?.body));
    return new Response('{"ok":true}', { status: 200 });
  }) as typeof fetch;
  try {
    await companionApi.createWorkOrder('https://pc.example', 'token', {
      title: 't', instruction: 'i', assignee: 'claude',
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.deepEqual(sent, { title: 't', instruction: 'i', assignee: 'claude', waitForResult: false });
});
