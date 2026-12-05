import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  deleteMailboxMessage,
  enableMailboxPersistence,
  listMailboxMessages,
  resetMailboxStore,
  sendMailboxMessage,
} from '../server/controlCenter/mailboxService.ts';

const require = createRequire(import.meta.url);
const { createDesktopMailboxDrive } = require('../desktop/mailboxDrive.cjs');

const letter = {
  id: 'mail_1',
  from: 'claude',
  to: 'admin',
  kind: 'result',
  subject: '결과 보고',
  body: '당근 7391',
  status: 'delivered',
  createdAt: '2026-01-01T00:00:00.000Z',
};

function createHarness() {
  const dir = mkdtempSync(path.join(tmpdir(), 'rabbit-mailbox-drive-'));
  const calls: { method: string; body: string; auth: string }[] = [];
  const state = { messages: [letter], token: 'tkn' as string | null, trashed: false };
  const drive = createDesktopMailboxDrive({
    settingsPath: path.join(dir, 'sync.json'),
    getAccessToken: async () => state.token,
    fetchMailbox: async () => state.messages,
    fetchFn: async (_url: string, options: { method?: string; body?: string; headers: Record<string, string> }) => {
      const method = options.method || 'GET';
      calls.push({ method, body: String(options.body || ''), auth: options.headers.Authorization });
      return Response.json({ id: 'doc1', trashed: method === 'GET' && state.trashed });
    },
  });
  return { drive, calls, state, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('mailbox drive sync is off by default and sends nothing', async () => {
  const { drive, calls, cleanup } = createHarness();
  assert.equal(drive.isEnabled(), false);
  assert.equal((await drive.syncNow({ force: true })).status, 'disabled');
  assert.equal(calls.length, 0);
  cleanup();
});

test('mailbox drive sync creates one doc, skips unchanged mail, then updates it', async () => {
  const { drive, calls, state, cleanup } = createHarness();
  drive.setEnabled(true);
  const [first, second] = await Promise.all([drive.syncNow(), drive.syncNow()]);
  assert.equal(first.status, 'uploaded');
  assert.equal(second.status, 'unchanged');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].auth, 'Bearer tkn');
  assert.match(calls[0].body, /application\/vnd\.google-apps\.document/);
  assert.match(calls[0].body, /당근 7391/);

  state.messages = [{ ...letter, status: 'acked' }];
  assert.equal((await drive.syncNow()).status, 'uploaded');
  assert.deepEqual(calls.slice(1).map((c) => c.method), ['GET', 'PATCH']);
  cleanup();
});

test('mailbox drive sync recreates a trashed doc and reports a missing Google login', async () => {
  const { drive, calls, state, cleanup } = createHarness();
  drive.setEnabled(true);
  await drive.syncNow();
  state.trashed = true;
  await drive.syncNow({ force: true });
  assert.deepEqual(calls.slice(1).map((c) => c.method), ['GET', 'POST']);

  state.token = null;
  const result = await drive.syncNow({ force: true });
  assert.equal(result.ok, false);
  assert.match(result.error, /Google 계정/);
  assert.equal(calls.length, 3);
  cleanup();
});

test('mailbox letters survive a restart once persistence is enabled', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rabbit-mailbox-store-'));
  try {
    enableMailboxPersistence(dir);
    resetMailboxStore();
    const { message } = sendMailboxMessage({ from: 'admin', to: 'admin', kind: 'qa', subject: '유지', body: '본문' });
    resetMailboxStore();
    assert.deepEqual(listMailboxMessages().map((m) => m.id), [message.id]);

    deleteMailboxMessage(message.id);
    resetMailboxStore();
    assert.equal(listMailboxMessages().length, 0);

    writeFileSync(path.join(dir, 'dot-mailbox.json'), '{broken');
    resetMailboxStore();
    assert.equal(listMailboxMessages().length, 0);
    const kept = readdirSync(dir).find((name) => name.startsWith('dot-mailbox.json.corrupt-'));
    assert.equal(readFileSync(path.join(dir, kept!), 'utf8'), '{broken');
  } finally {
    enableMailboxPersistence(null);
    resetMailboxStore();
    rmSync(dir, { recursive: true, force: true });
  }
});
