import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  deleteMailboxMessage,
  enableMailboxPersistence,
  listMailboxMessages,
  resetMailboxStore,
  sendMailboxMessage,
} from '../server/controlCenter/mailboxService.ts';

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

    writeFileSync(path.join(dir, 'mailbox.json'), '{broken');
    resetMailboxStore();
    assert.equal(listMailboxMessages().length, 0);
    const kept = readdirSync(dir).find((name) => name.startsWith('mailbox.json.corrupt-'));
    assert.equal(readFileSync(path.join(dir, kept!), 'utf8'), '{broken');
  } finally {
    enableMailboxPersistence(null);
    resetMailboxStore();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('letters saved under the previous file name are carried over', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rabbit-mailbox-legacy-'));
  try {
    const old = path.join(dir, 'dot-mailbox.json');
    writeFileSync(old, JSON.stringify([{ id: 'mail_old', status: 'delivered' }]));
    enableMailboxPersistence(dir);
    resetMailboxStore();
    assert.deepEqual(listMailboxMessages().map((m) => m.id), ['mail_old']);
    assert.equal(existsSync(old), false);
    assert.equal(existsSync(path.join(dir, 'mailbox.json')), true);
  } finally {
    enableMailboxPersistence(null);
    resetMailboxStore();
    rmSync(dir, { recursive: true, force: true });
  }
});
