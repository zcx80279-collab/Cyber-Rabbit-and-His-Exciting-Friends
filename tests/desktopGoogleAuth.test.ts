import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import http from 'node:http';

const require = createRequire(import.meta.url);
const {createGoogleAuthService, registerGoogleAuthIPC} = require('../desktop/google-auth.cjs');
const assetDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../desktop/google-auth');
// The JS bundle is built at packaging time; serve an existing static file for broker tests.
const fs = require('node:fs/promises');
const os = require('node:os');
async function fixture(t: any, timeoutMs = 3000) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'magicrabbit-auth-test-'));
  for (const name of ['index.html', 'style.css']) await fs.copyFile(path.join(assetDirectory, name), path.join(directory, name));
  await fs.writeFile(path.join(directory, 'client.js'), '/* bundled auth client */');
  let opened: (url: string) => void;
  const browser = new Promise<string>(resolve => { opened = resolve; });
  const service = createGoogleAuthService({assetDirectory: directory, timeoutMs, openExternal: async (url: string) => opened(url)});
  t.after(async () => {
    service.cancel();
    const resolved = path.resolve(directory);
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()));
    assert.ok(path.basename(resolved).startsWith('magicrabbit-auth-test-'));
    await fs.rm(resolved, {recursive: true, force: true});
  });
  const result = service.signIn();
  result.catch(() => {});
  const url = await browser;
  const origin = new URL(url).origin;
  const post = (action: string, body: object, requestOrigin = origin) => fetch(url + action, {
    method: 'POST', headers: {'Content-Type': 'application/json', Origin: requestOrigin}, body: JSON.stringify(body),
  });
  return {service, result, url, origin, post};
}
const tokens = {accessToken: 'test-access-token-not-real-123456', idToken: 'test-id-token-not-real-1234567890'};

test('system browser receives an isolated one-use login page and credentials return only to its pending request', async t => {
  const f = await fixture(t);
  assert.match(f.url, /^http:\/\/localhost:\d+\/connect\/[0-9a-f]{64}\/$/);
  const page = await fetch(f.url);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  assert.match(page.headers.get('content-security-policy')!, /frame-ancestors 'none'/);
  assert.match(await page.text(), /Google로 로그인/);
  const redirectQueryPage = await fetch(f.url + '?state=oauth-redirect');
  assert.equal(redirectQueryPage.status, 200);
  await redirectQueryPage.text();
  assert.equal((await fetch(f.url + 'client.js')).status, 200);
  assert.equal((await fetch(f.origin + '/api/gemini/settings')).status, 404);
  assert.equal((await fetch(f.origin + '/')).status, 404);
  assert.equal((await fetch(f.url + '../../firebase-applet-config.json')).status, 404);
  const response = await f.post('complete', tokens);
  assert.equal(response.status, 200);
  await response.text();
  assert.deepEqual(await f.result, tokens);
  const replay = await f.post('complete', tokens).catch(() => null);
  if (replay) { assert.ok(replay.status >= 400); await replay.text(); }
});

test('login callback rejects foreign origins, missing JSON type, forged hosts and malformed credentials', async t => {
  const f = await fixture(t);
  const foreign = await f.post('complete', tokens, 'https://example.com');
  assert.equal(foreign.status, 403);
  await foreign.text();
  const noOrigin = await fetch(f.url + 'complete', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(tokens)});
  assert.equal(noOrigin.status, 403); await noOrigin.text();
  const form = await fetch(f.url + 'complete', {method: 'POST', headers: {Origin: f.origin}, body: 'accessToken=x'});
  assert.equal(form.status, 403); await form.text();
  const forgedHost = await new Promise<number>(resolve => {
    const request = http.get(f.url, {headers: {Host: 'attacker.example'}}, response => { response.resume(); resolve(response.statusCode!); });
    request.on('error', () => resolve(0));
  });
  assert.equal(forgedHost, 404);
  for (const invalid of [{accessToken: 'x', idToken: null}, {...tokens, idToken: {}}, {...tokens, accessToken: 'x\n'.repeat(25)}, {accessToken: tokens.accessToken}]) {
    const response = await f.post('complete', invalid);
    assert.equal(response.status, 400); await response.text();
  }
  const oversized = await f.post('complete', {...tokens, idToken: 'a'.repeat(70000)});
  assert.equal(oversized.status, 413); await oversized.text();
  const response = await f.post('complete', {...tokens, idToken: null});
  assert.equal(response.status, 200); await response.text();
  assert.deepEqual(await f.result, {...tokens, idToken: null});
});

test('cancellation, configuration failures and expiry settle the pending sign-in', async t => {
  const canceled = await fixture(t);
  await assert.rejects(canceled.service.signIn(), /이미/);
  const cancelResponse = await canceled.post('cancel', {});
  assert.equal(cancelResponse.status, 200); await cancelResponse.text();
  await assert.rejects(canceled.result, /취소/);
  const missingDomain = await fixture(t);
  const failed = await missingDomain.post('fail', {code: 'auth/unauthorized-domain'});
  await failed.text();
  await assert.rejects(missingDomain.result, /localhost/);
  const expired = await fixture(t, 100);
  await assert.rejects(expired.result, /대기 시간/);
});

test('only the main app frame can initiate or cancel system-browser authentication', async () => {
  const handlers = new Map(); let calls = 0; let cancels = 0;
  const frame = {url: 'http://localhost:47831/'};
  const contents = {mainFrame: frame};
  const win = {isDestroyed: () => false, webContents: contents, isMinimized: () => false, show() {}, focus() {}};
  registerGoogleAuthIPC({ipcMain: {handle: (name: string, handler: Function) => handlers.set(name, handler)}, getWindow: () => win, origin: 'http://localhost:47831',
    service: {signIn: async () => { calls++; return tokens; }, cancel: () => { cancels++; }}});
  const signIn = handlers.get('magicrabbit-google-sign-in');
  const cancel = handlers.get('magicrabbit-google-cancel');
  for (const event of [{sender: {}, senderFrame: frame}, {sender: contents, senderFrame: {url: frame.url}}]) {
    assert.equal((await signIn(event)).ok, false);
    assert.equal(cancel(event), false);
  }
  frame.url = 'https://example.com/';
  assert.equal((await signIn({sender: contents, senderFrame: frame})).ok, false);
  frame.url = 'http://localhost:47831/';
  assert.deepEqual(await signIn({sender: contents, senderFrame: frame}), {ok: true, value: tokens});
  assert.equal(cancel({sender: contents, senderFrame: frame}), true);
  assert.equal(calls, 1); assert.equal(cancels, 1);
});

test('desktop auth CSP allows Firebase popup auth and fail endpoint preserves actual error details', async t => {
  const f = await fixture(t);
  const page = await fetch(f.url);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cross-origin-opener-policy'), 'same-origin-allow-popups');
  const csp = page.headers.get('content-security-policy') || '';
  assert.match(csp, /connect-src[^;]*https:\/\/\*\.firebaseapp\.com/);
  assert.match(csp, /frame-src[^;]*https:\/\/\*\.firebaseapp\.com/);
  await page.text();

  const failed = await f.post('fail', {
    code: 'auth/custom-oauth-error',
    detail: 'OAuth handshake failed at provider',
  });
  assert.equal(failed.status, 200);
  await failed.text();
  await assert.rejects(f.result, /OAuth handshake failed at provider.*\[auth\/custom-oauth-error\]/);
});

test('classifyDesktopGoogleAuthError reports real causes and never falsely blames third-party cookies', async () => {
  const {classifyDesktopGoogleAuthError} = await import('../src/utils/desktopGoogleAuthError.ts');

  const blocked = classifyDesktopGoogleAuthError({code: 'auth/popup-blocked'});
  assert.equal(blocked.retryable, true);
  assert.match(blocked.userMessage, /팝업이 차단/);
  assert.doesNotMatch(blocked.userMessage, /서드파티 쿠키|쿠키/);

  const closedManual = classifyDesktopGoogleAuthError({code: 'auth/popup-closed-by-user'}, {elapsedMs: 4500});
  assert.equal(closedManual.retryable, true);
  assert.match(closedManual.userMessage, /팝업이 닫혔습니다/);
  assert.doesNotMatch(closedManual.userMessage, /쿠키/);

  const closedFast = classifyDesktopGoogleAuthError({code: 'auth/popup-closed-by-user'}, {elapsedMs: 250});
  assert.equal(closedFast.retryable, true);
  assert.match(closedFast.userMessage, /열리자마자 닫혔습니다/);
  assert.doesNotMatch(closedFast.userMessage, /쿠키/);

  const missingToken = classifyDesktopGoogleAuthError({code: 'auth/missing-access-token'});
  assert.equal(missingToken.retryable, true);
  assert.match(missingToken.userMessage, /액세스 토큰/);
  assert.doesNotMatch(missingToken.userMessage, /쿠키/);

  const unauthorized = classifyDesktopGoogleAuthError({code: 'auth/unauthorized-domain'});
  assert.equal(unauthorized.retryable, false);
  assert.match(unauthorized.userMessage, /localhost/);

  const unknown = classifyDesktopGoogleAuthError(new Error('Unexpected token exchange error'));
  assert.equal(unknown.retryable, false);
  assert.match(unknown.userMessage, /Unexpected token exchange error/);
  assert.doesNotMatch(unknown.userMessage, /쿠키/);
});
