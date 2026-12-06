import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type AddressInfo } from 'node:http';
import { createCompanionApp, isCompanionRouteAllowed } from '../server/controlCenter/security/companionAuth.ts';
import { sanitizeSecretPayload, sanitizeSecretText } from '../server/controlCenter/security/secretSanitizer.ts';
import { installControlCenterRoutes } from '../server/controlCenter/router.ts';
import { sendMailboxMessage } from '../server/controlCenter/mailboxService.ts';

async function listen(app: ReturnType<typeof createCompanionApp>) {
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test('companion route whitelist allows only monitor/control routes and blocks sensitive OS routes', () => {
  assert.equal(isCompanionRouteAllowed('GET', '/api/control-center/companion/summary'), true);
  assert.equal(isCompanionRouteAllowed('GET', '/api/control-center/mailbox'), true);
  assert.equal(isCompanionRouteAllowed('POST', '/api/control-center/work-orders/wo-1/approve'), true);
  assert.equal(isCompanionRouteAllowed('POST', '/api/control-center/work-orders/wo-1/revise'), true);

  assert.equal(isCompanionRouteAllowed('POST', '/api/control-center/system/shutdown'), false);
  assert.equal(isCompanionRouteAllowed('GET', '/api/control-center/storage'), false);
  assert.equal(isCompanionRouteAllowed('POST', '/api/control-center/storage'), false);
  assert.equal(isCompanionRouteAllowed('DELETE', '/api/control-center/storage'), false);
  assert.equal(isCompanionRouteAllowed('POST', '/api/control-center/connectors/claude/execute'), false);
  assert.equal(isCompanionRouteAllowed('DELETE', '/api/control-center/mailbox/msg-1'), true);
  assert.equal(isCompanionRouteAllowed('POST', '/api/control-center/mailbox/send'), true);
  assert.equal(isCompanionRouteAllowed('GET', '/api/control-center/mailbox/auto-approve'), true);
  assert.equal(isCompanionRouteAllowed('DELETE', '/api/control-center/work-orders/w1'), false);
  assert.equal(isCompanionRouteAllowed('POST', '/api/control-center/mailbox/test-mode'), false);
});

test('companion port blocks requests with NO Authorization and NO Origin even on loopback', async () => {
  const app = createCompanionApp({ companionToken: 'super-secret-companion-token-123456' });
  installControlCenterRoutes(app);
  const srv = await listen(app);
  try {
    const res = await fetch(`${srv.baseUrl}/api/control-center/companion/summary`);
    assert.equal(res.status, 401);
  } finally {
    await srv.close();
  }
});

test('companion port returns 503 when companionToken is not configured', async () => {
  const app = createCompanionApp({ companionToken: '' });
  installControlCenterRoutes(app);
  const srv = await listen(app);
  try {
    const res = await fetch(`${srv.baseUrl}/api/control-center/companion/summary`, {
      headers: { Authorization: 'Bearer anything' },
    });
    assert.equal(res.status, 503);
  } finally {
    await srv.close();
  }
});

test('companion port rejects invalid token and non-whitelisted routes', async () => {
  const token = 'valid-companion-token-abcdef123456';
  const app = createCompanionApp({ companionToken: token });
  installControlCenterRoutes(app);
  const srv = await listen(app);
  try {
    const badToken = await fetch(`${srv.baseUrl}/api/control-center/companion/summary`, {
      headers: { Authorization: 'Bearer wrong-token' },
    });
    assert.equal(badToken.status, 403);

    const blockedRoute = await fetch(`${srv.baseUrl}/api/control-center/storage`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(blockedRoute.status, 403);

    const blockedShutdown = await fetch(`${srv.baseUrl}/api/control-center/system/shutdown`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(blockedShutdown.status, 403);
  } finally {
    await srv.close();
  }
});

test('companion port returns summary and redacts API keys and tokens in mailbox/reports', async () => {
  const token = 'companion-live-token-xyz987654321';
  const app = createCompanionApp({
    companionToken: token,
    getExtraSecrets: () => ['my-extra-secret-value-999'],
  });
  installControlCenterRoutes(app);
  const srv = await listen(app);
  try {
    sendMailboxMessage({
      from: 'claude',
      to: 'admin',
      kind: 'result',
      subject: '보고서 비밀정보 테스트',
      body: `키 노출 테스트: AIzaSyDummyTestKey12345678901234567890 / sk-ant-testsecret1234567890 / ${token} / my-extra-secret-value-999`,
    });

    const summaryRes = await fetch(`${srv.baseUrl}/api/control-center/companion/summary`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(summaryRes.status, 200);
    const summary = (await summaryRes.json()) as {
      ok: boolean;
      employees: Array<{ id: string }>;
      mailboxRecentCount: number;
    };
    assert.equal(summary.ok, true);
    assert.ok(Array.isArray(summary.employees));
    assert.ok(summary.mailboxRecentCount >= 1);

    const mailboxRes = await fetch(`${srv.baseUrl}/api/control-center/mailbox`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(mailboxRes.status, 200);
    const rawMailboxText = await mailboxRes.text();
    assert.equal(rawMailboxText.includes('AIzaSyDummyTestKey'), false);
    assert.equal(rawMailboxText.includes('sk-ant-testsecret'), false);
    assert.equal(rawMailboxText.includes(token), false);
    assert.equal(rawMailboxText.includes('my-extra-secret-value-999'), false);
    assert.equal(rawMailboxText.includes('[REDACTED_'), true);
  } finally {
    await srv.close();
  }
});

test('secret sanitizer redacts nested credential fields and bearer tokens', () => {
  const cleanedText = sanitizeSecretText('Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc');
  assert.equal(cleanedText.includes('eyJhbGci'), false);
  assert.equal(cleanedText.includes('[REDACTED_TOKEN]'), true);

  const cleanedObj = sanitizeSecretPayload({
    apiKey: 'secret-val',
    nested: { botToken: '123456789:AAHfakeTelegramBotToken1234567890', note: 'safe text' },
  });
  assert.equal(cleanedObj.apiKey, '[REDACTED_SECRET]');
  assert.equal(cleanedObj.nested.botToken, '[REDACTED_SECRET]');
  assert.equal(cleanedObj.nested.note, 'safe text');
});

test('companion port serves the web UI without a token but keeps the API protected', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'companion-web-'));
  await writeFile(join(dir, 'index.html'), '<title>web-ui</title>');
  const srv = await listen(createCompanionApp({ companionToken: 'token-for-web-ui-test', webDir: dir }));
  try {
    const page = await fetch(`${srv.baseUrl}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /web-ui/);
    assert.equal((await fetch(`${srv.baseUrl}/api/control-center/companion/summary`)).status, 401);
    assert.equal((await fetch(`${srv.baseUrl}/missing.txt`)).status, 401);
    assert.equal((await fetch(`${srv.baseUrl}/`, { method: 'POST' })).status, 401);
  } finally {
    await srv.close();
    await rm(dir, { recursive: true, force: true });
  }
});
