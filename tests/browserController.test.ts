import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const require = createRequire(import.meta.url);
const core = require('../desktop/browserCore.cjs');
const { createBrowserController } = require('../desktop/browserView.cjs');
const { createBrowserMcp } = require('../desktop/browserMcp.cjs');

class FakeWebContents {
  destroyed = false; url = ''; title = ''; loading = false;
  inputs: any[] = []; inserted: string[] = []; commands: any[] = []; attached = false;
  handlers: Record<string, Function[]> = {};
  scriptResults: any[] = [];
  debugger = {
    isAttached: () => this.attached,
    attach: () => { this.attached = true; },
    detach: () => { this.attached = false; },
    sendCommand: async (method: string, params: any) => {
      this.commands.push({ method, params });
      if (method === 'Runtime.evaluate') return { result: { objectId: 'obj-1' } };
      if (method === 'Runtime.callFunctionOn') return { result: { value: true } };
      return {};
    },
  };
  isDestroyed() { return this.destroyed; }
  getURL() { return this.url; }
  getTitle() { return this.title; }
  isLoading() { return this.loading; }
  canGoBack() { return false; }
  canGoForward() { return false; }
  getUserAgent() { return 'Mozilla/5.0 Chrome/140 Electron/45 magic-rabbit/1.2'; }
  setUserAgent(ua: string) { (this as any).ua = ua; }
  setWindowOpenHandler() {}
  on(event: string, fn: Function) { (this.handlers[event] ||= []).push(fn); }
  async loadURL(url: string) { this.url = url; this.title = `title of ${url}`; }
  executeJavaScript(script: string) {
    if (script.includes('data-mr-ref') && script.includes('SEL')) {
      return Promise.resolve({ url: this.url, title: this.title, text: '본문', items: [{ ref: 1, tag: 'button', role: '', type: '', name: '저장' }] });
    }
    if (script.includes('getBoundingClientRect') && script.includes('scrollIntoView')) return Promise.resolve({ x: 40, y: 50 });
    return Promise.resolve(this.scriptResults.length ? this.scriptResults.shift() : true);
  }
  sendInputEvent(event: any) { this.inputs.push(event); }
  async insertText(text: string) { this.inserted.push(text); }
  async capturePage() {
    return { getSize: () => ({ width: 800, height: 600 }), resize: () => this, toPNG: () => Buffer.from('png-bytes') };
  }
  close() { this.destroyed = true; }
}
class FakeView {
  webContents = new FakeWebContents(); bounds: any = null;
  setBackgroundColor() {}
  setBounds(b: any) { this.bounds = b; }
}
function makeController(roots: string[] = [], policy?: any) {
  const children: any[] = [];
  const win = { isDestroyed: () => false, contentView: { children, addChildView: (v: any) => { if (!children.includes(v)) children.push(v); }, removeChildView: (v: any) => { const i = children.indexOf(v); if (i >= 0) children.splice(i, 1); } } };
  const states: any[] = [];
  let activity = 0;
  const controller = createBrowserController({ WebContentsView: FakeView, getWindow: () => win, allowedUploadRoots: roots, ...(policy ? { getPolicy: () => policy } : {}), onState: (s: any) => states.push(s), onAgentActivity: () => { activity += 1; } });
  return { controller, children, states, activity: () => activity };
}

test('normalizeBrowserUrl keeps http(s), adds https to hosts, searches plain text, rejects other schemes', () => {
  assert.equal(core.normalizeBrowserUrl('https://github.com/a'), 'https://github.com/a');
  assert.equal(core.normalizeBrowserUrl('notion.so'), 'https://notion.so/');
  assert.equal(core.normalizeBrowserUrl('localhost:3000/x'), 'http://localhost:3000/x');
  assert.match(core.normalizeBrowserUrl('토끼 사진'), /^https:\/\/www\.google\.com\/search\?q=/);
  assert.throws(() => core.normalizeBrowserUrl('javascript:alert(1)'));
  assert.throws(() => core.normalizeBrowserUrl('file:///C:/secret.txt'));
  assert.throws(() => core.normalizeBrowserUrl('  '));
});

test('parseKeyCombo understands names and modifiers', () => {
  assert.deepEqual(core.parseKeyCombo('Enter'), { keyCode: 'Enter', modifiers: [], isChar: false });
  assert.deepEqual(core.parseKeyCombo('Control+a'), { keyCode: 'a', modifiers: ['control'], isChar: true });
  assert.deepEqual(core.parseKeyCombo('shift+tab'), { keyCode: 'Tab', modifiers: ['shift'], isChar: false });
  assert.throws(() => core.parseKeyCombo('Hyper+x'));
  assert.throws(() => core.parseKeyCombo('Banana'));
});

test('resolveUploadFiles only accepts real files inside allowed folders', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'br-up-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'br-out-'));
  const ok = path.join(root, 'a.png'); fs.writeFileSync(ok, 'x');
  const bad = path.join(outside, 'b.png'); fs.writeFileSync(bad, 'x');
  assert.deepEqual(core.resolveUploadFiles([ok], [root]), [fs.realpathSync(ok)]);
  assert.throws(() => core.resolveUploadFiles([bad], [root]), /허용되지 않은/);
  assert.throws(() => core.resolveUploadFiles(['a.png'], [root]), /절대 경로/);
  assert.throws(() => core.resolveUploadFiles([root], [root]), /파일이 아닙니다/);
  assert.throws(() => core.resolveUploadFiles([path.join(root, '..', path.basename(outside), 'b.png')], [root]), /허용되지 않은/);
  assert.throws(() => core.resolveUploadFiles([], [root]));
});

test('formatSnapshot lists numbered elements and page text', () => {
  const out = core.formatSnapshot({ url: 'https://x.test/', title: 'T', text: '안녕', items: [{ ref: 3, tag: 'input', type: 'file', role: '', name: '', hidden: true }] });
  assert.match(out, /\[3\] input:file/);
  assert.match(out, /숨김 파일 입력/);
  assert.match(out, /안녕/);
});

test('controller opens tabs, shows only the active one, and reports agent activity', async () => {
  const { controller, children, activity } = makeController();
  controller.show({ x: 10, y: 20, width: 600, height: 400 });
  await controller.api.openTab('https://www.notion.so/');
  await controller.api.openTab('github.com');
  const state = controller.api.listTabs();
  assert.equal(state.tabs.length, 2);
  assert.equal(state.tabs.filter((t: any) => t.active).length, 1);
  assert.equal(children.length, 1, 'only the active tab is attached');
  assert.deepEqual(children[0].bounds, { x: 10, y: 20, width: 600, height: 400 });
  assert.ok(activity() >= 2);
  controller.api.selectTab(1);
  assert.equal(controller.getState().activeId, 1);
  controller.api.closeTab(1);
  assert.equal(controller.getState().tabs.length, 1);
});

test('hidden panel keeps the page rendering off-screen for the agent', async () => {
  const { controller, children } = makeController();
  await controller.api.openTab('https://github.com/');
  assert.equal(children.length, 1);
  assert.ok(children[0].bounds.x < 0);
});

test('click uses real mouse events, type inserts text, key presses are forwarded', async () => {
  const { controller, children } = makeController();
  await controller.api.openTab('https://example.com/');
  const wc = children[0].webContents as FakeWebContents;
  await controller.api.click({ ref: 1 });
  assert.deepEqual(wc.inputs.map((e) => e.type), ['mouseMove', 'mouseDown', 'mouseUp']);
  assert.equal(wc.inputs[1].x, 40);
  wc.inputs.length = 0;
  await controller.api.type({ ref: 1, text: '안녕', clear: true, submit: true });
  assert.deepEqual(wc.inserted, ['안녕']);
  assert.ok(wc.inputs.some((e) => e.keyCode === 'Enter'));
  wc.inputs.length = 0;
  await controller.api.pressKey({ key: 'Control+a' });
  assert.equal(wc.inputs[0].type, 'keyDown');
  assert.deepEqual(wc.inputs[0].modifiers, ['control']);
  assert.ok(!wc.inputs.some((e) => e.type === 'char'));
  await assert.rejects(() => controller.api.click({ ref: 0 }), /ref/);
});

test('uploadFile validates the path and sets the file on the file input through CDP', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'br-up-'));
  const file = path.join(root, 'rabbit.png'); fs.writeFileSync(file, 'x');
  const { controller, children } = makeController([root]);
  await controller.api.openTab('https://www.notion.so/');
  const wc = children[0].webContents as FakeWebContents;
  const result = await controller.api.uploadFile({ ref: 2, paths: [file] });
  assert.equal(result.uploaded, 1);
  const set = wc.commands.find((c) => c.method === 'DOM.setFileInputFiles');
  assert.deepEqual(set.params.files, [fs.realpathSync(file)]);
  assert.equal(wc.attached, false, 'debugger detached afterwards');
  await assert.rejects(() => controller.api.uploadFile({ paths: [path.join(os.tmpdir(), 'nope.png')] }), /찾을 수 없|허용되지/);
});

test('MCP server requires the token and exposes the browser tools over HTTP', async () => {
  const { controller } = makeController();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'br-mcp-'));
  const port = 47900 + Math.floor(Math.random() * 90);
  const configFile = path.join(dir, 'browser-mcp.json');
  fs.writeFileSync(configFile, JSON.stringify({ enabled: false, port, token: 'a'.repeat(48) }));
  const mcp = createBrowserMcp({ configFile, api: controller.api });
  const info = await mcp.setEnabled(true);
  try {
    assert.equal(info.running, true, info.error);
    const noToken = await fetch(info.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(noToken.status, 401);
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(info.url), { requestInit: { headers: { Authorization: `Bearer ${info.token}` } } }));
    const tools = (await client.listTools()).tools.map((t) => t.name);
    for (const name of ['browser_tabs', 'browser_open_tab', 'browser_navigate', 'browser_snapshot', 'browser_click', 'browser_type', 'browser_press_key', 'browser_screenshot', 'browser_upload_file']) {
      assert.ok(tools.includes(name), `missing ${name}`);
    }
    const opened: any = await client.callTool({ name: 'browser_open_tab', arguments: { url: 'https://www.notion.so/' } });
    assert.match(opened.content[0].text, /notion\.so/);
    const snap: any = await client.callTool({ name: 'browser_snapshot', arguments: {} });
    assert.match(snap.content[0].text, /\[1\] button "저장"/);
    const shot: any = await client.callTool({ name: 'browser_screenshot', arguments: {} });
    assert.equal(shot.content[0].type, 'image');
    const bad: any = await client.callTool({ name: 'browser_navigate', arguments: { url: 'javascript:alert(1)' } });
    assert.equal(bad.isError, true);
    await client.close();
  } finally {
    await mcp.stop();
  }
});

test('MCP server turns itself off after the idle time and keeps working while used', async () => {
  const { controller } = makeController();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'br-mcp-idle-'));
  const port = 47800 + Math.floor(Math.random() * 90);
  const configFile = path.join(dir, 'browser-mcp.json');
  fs.writeFileSync(configFile, JSON.stringify({ enabled: false, port, token: 'b'.repeat(48) }));
  const mcp = createBrowserMcp({ configFile, api: controller.api, idleMs: 300 });
  const info = await mcp.setEnabled(true);
  try {
    assert.equal(info.running, true, info.error);
    for (let i = 0; i < 3; i += 1) {
      await new Promise((r) => setTimeout(r, 150));
      const res = await fetch(info.url, { method: 'POST', headers: { authorization: `Bearer ${info.token}`, 'content-type': 'application/json' }, body: 'x' });
      assert.equal(res.status, 400); // 인증은 통과해서 사용 중으로 친다
    }
    assert.equal(mcp.info().running, true);
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(mcp.info().running, false);
    assert.equal(mcp.info().enabled, false);
    assert.equal(JSON.parse(fs.readFileSync(configFile, 'utf8')).enabled, false);
  } finally {
    await mcp.stop();
  }
});

test('classifyAction spots delete, send and account buttons', () => {
  assert.equal(core.classifyAction('휴지통으로 이동'), 'delete');
  assert.equal(core.classifyAction('Delete page'), 'delete');
  assert.equal(core.classifyAction('보내기'), 'send');
  assert.equal(core.classifyAction('Submit'), 'send');
  assert.equal(core.classifyAction('로그아웃'), 'account');
  assert.equal(core.classifyAction('계정 삭제'), 'account');
  assert.equal(core.classifyAction('저장'), null);
  assert.equal(core.classifyAction(''), null);
});

test('policy defaults, site list add/remove and domain matching', () => {
  const base = core.normalizePolicy(null);
  assert.equal(base.allowDelete, false);
  assert.equal(base.restrictSites, false);
  assert.equal(core.isUrlAllowed('https://anything.test/', base), true);
  let policy = core.applyPolicyPatch(base, { addSite: 'https://www.Notion.so/page' });
  assert.deepEqual(policy.allowedSites, ['www.notion.so']);
  policy = core.applyPolicyPatch(policy, { addSite: 'github.com', restrictSites: true });
  assert.throws(() => core.applyPolicyPatch(policy, { addSite: 'GitHub.com' }), /이미/);
  assert.throws(() => core.applyPolicyPatch(policy, { addSite: 'not a site' }), /확인/);
  assert.equal(core.isUrlAllowed('https://github.com/a', policy), true);
  assert.equal(core.isUrlAllowed('https://gist.github.com/a', policy), true);
  assert.equal(core.isUrlAllowed('https://evilgithub.com/', policy), false);
  assert.equal(core.isUrlAllowed('https://www.google.com/search?q=x', policy), false);
  policy = core.applyPolicyPatch(policy, { removeSite: 'github.com' });
  assert.equal(core.isUrlAllowed('https://github.com/', policy), false);
  assert.deepEqual(core.normalizePolicy({ allowedSites: ['a.com', 'a.com', 'bad one'] }).allowedSites, ['a.com']);
});

test('controller refuses blocked actions but lets the rest through', async () => {
  const policy = core.normalizePolicy({ allowSend: false, restrictSites: true, allowedSites: ['example.com'] });
  const { controller, children } = makeController([], policy);
  await controller.api.openTab('https://example.com/');
  const wc = children[0].webContents as FakeWebContents;
  await assert.rejects(() => controller.api.openTab('https://www.google.com/'), /허용한 사이트/);
  await assert.rejects(() => controller.api.navigate({ url: 'https://evil.test/' }), /허용한 사이트/);
  wc.scriptResults = [{ label: '휴지통으로 이동', type: '', href: '' }];
  await assert.rejects(() => controller.api.click({ ref: 1 }), /삭제를 막아/);
  wc.scriptResults = [{ label: '보내기', type: '', href: '' }];
  await assert.rejects(() => controller.api.click({ ref: 1 }), /보내기·제출을 막아/);
  wc.scriptResults = [{ label: '다른 사이트', type: '', href: 'https://evil.test/x' }];
  await assert.rejects(() => controller.api.click({ ref: 1 }), /허용한 사이트/);
  wc.inputs.length = 0;
  wc.scriptResults = [{ label: '저장', type: '', href: '' }];
  await controller.api.click({ ref: 1 });
  assert.equal(wc.inputs.length, 3);
  await assert.rejects(() => controller.api.pressKey({ key: 'Delete' }), /삭제를 막아/);
  await assert.rejects(() => controller.api.uploadFile({ paths: ['/x'] }), /찾을 수 없|허용되지/);
});

test('password fields and uploads follow the policy', async () => {
  const policy = core.normalizePolicy({ allowUpload: false, allowPassword: false, allowDelete: true, allowSend: true, allowAccount: true });
  const { controller, children } = makeController([], policy);
  await controller.api.openTab('https://example.com/');
  const wc = children[0].webContents as FakeWebContents;
  wc.scriptResults = [{ label: '', type: 'password', href: '' }];
  await assert.rejects(() => controller.api.type({ ref: 1, text: 'secret' }), /비밀번호/);
  assert.deepEqual(wc.inserted, []);
  await assert.rejects(() => controller.api.uploadFile({ paths: ['/x'] }), /파일 올리기를 막아/);
});

test('MCP server saves the policy and reports it', async () => {
  const { controller } = makeController();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'br-mcp-pol-'));
  const configFile = path.join(dir, 'browser-mcp.json');
  const mcp = createBrowserMcp({ configFile, api: controller.api, smoke: true });
  assert.equal(mcp.info().policy.allowDelete, false);
  const info = mcp.setPolicy({ allowDelete: true, addSite: 'notion.so' });
  assert.equal(info.policy.allowDelete, true);
  assert.deepEqual(info.policy.allowedSites, ['notion.so']);
  const again = createBrowserMcp({ configFile, api: controller.api, smoke: true });
  assert.deepEqual(again.getPolicy().allowedSites, ['notion.so']);
  assert.throws(() => mcp.setPolicy({ addSite: '' }), /확인/);
});
