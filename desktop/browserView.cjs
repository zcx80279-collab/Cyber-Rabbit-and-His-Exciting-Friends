// 다이어리 창 안의 내장 브라우저(Chromium 탭들). 사용자 화면과 에이전트(MCP) 조작이 같은 탭을 쓴다.
const {
  SNAPSHOT_SCRIPT, ALLOW_ALL_POLICY, normalizeBrowserUrl, parseKeyCombo, resolveUploadFiles, formatSnapshot,
  isUrlAllowed, classifyAction, blockedReason,
} = require('./browserCore.cjs');

const PARTITION = 'persist:notion-workspace';
const START_URL = 'https://www.notion.so/';
const HIDDEN_BOUNDS = { x: -20000, y: 0, width: 1280, height: 800 };
const DEFAULT_BOUNDS = { x: 0, y: 0, width: 1280, height: 800 };
const MAX_TABS = 12;
const AUTH_POPUP_HOSTS = ['accounts.google.com', 'appleid.apple.com', 'login.microsoftonline.com', 'login.live.com'];

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

// 로그인 기록이 있는 사용자의 실제 크롬을 찾는다. 없으면 null.
function findChromeExe() {
  const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe');
    try { if (fs.existsSync(candidate)) return candidate; } catch { /* 다음 후보 */ }
  }
  return null;
}

function openInChrome(rawUrl, shell) {
  const url = normalizeBrowserUrl(rawUrl);
  if (!url) throw new Error('열 수 없는 주소예요.');
  const exe = findChromeExe();
  if (!exe) {
    void shell.openExternal(url);
    return { browser: 'default' };
  }
  const child = spawn(exe, [url], { detached: true, stdio: 'ignore' });
  child.on('error', () => { void shell.openExternal(url); });
  child.unref();
  return { browser: 'chrome' };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sanitizeBounds(raw) {
  return {
    x: Math.max(0, Math.round(Number(raw?.x) || 0)),
    y: Math.max(0, Math.round(Number(raw?.y) || 0)),
    width: Math.max(1, Math.round(Number(raw?.width) || 1)),
    height: Math.max(1, Math.round(Number(raw?.height) || 1)),
  };
}

function toChromeUserAgent(rawUa) {
  return String(rawUa || '')
    .replace(/\s*Electron\/[^\s]+/gi, '')
    .replace(/\s*magic-rabbit\/[^\s]+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isAuthPopupUrl(url) {
  if (!url || url === 'about:blank') return true;
  try {
    const parsed = new URL(url);
    if (!['https:', 'http:'].includes(parsed.protocol)) return false;
    const host = parsed.hostname.toLowerCase();
    return AUTH_POPUP_HOSTS.includes(host) || host.endsWith('.notion.so') || host.endsWith('.notion.com') || host === 'notion.so';
  } catch {
    return false;
  }
}

function createBrowserController({
  WebContentsView,
  nativeImage,
  shell,
  getWindow,
  allowedUploadRoots = [],
  getPolicy = () => ALLOW_ALL_POLICY,
  onState = () => {},
  onAgentActivity = () => {},
}) {
  const tabs = [];
  let nextId = 1;
  let activeId = null;
  let bounds = { ...DEFAULT_BOUNDS };
  let visible = false;
  let stateTimer = null;

  const win = () => (typeof getWindow === 'function' ? getWindow() : null);
  const winAlive = () => { const w = win(); return Boolean(w && !w.isDestroyed()); };
  const alive = (tab) => Boolean(tab && !tab.view.webContents.isDestroyed());

  function snapshotState() {
    return {
      activeId,
      visible,
      tabs: tabs.filter(alive).map((tab) => {
        const wc = tab.view.webContents;
        return {
          id: tab.id,
          title: wc.getTitle() || '',
          url: wc.getURL() || '',
          loading: wc.isLoading(),
          active: tab.id === activeId,
          canGoBack: wc.canGoBack(),
          canGoForward: wc.canGoForward(),
        };
      }),
    };
  }

  function notifyState() {
    if (stateTimer) return;
    stateTimer = setTimeout(() => {
      stateTimer = null;
      try { onState(snapshotState()); } catch {}
    }, 30);
  }

  function getTab(tabId) {
    const id = tabId ?? activeId;
    const tab = tabs.find((t) => t.id === id);
    if (!alive(tab)) throw new Error(tabId == null ? '열려 있는 탭이 없습니다. browser_open_tab으로 먼저 여세요.' : `탭 ${tabId}을(를) 찾을 수 없습니다.`);
    return tab;
  }

  function detach(tab) {
    const w = win();
    if (!w || w.isDestroyed()) return;
    try { w.contentView.removeChildView(tab.view); } catch {}
  }

  function attachActive() {
    if (!winAlive()) return;
    const w = win();
    for (const tab of tabs) {
      if (!alive(tab)) continue;
      if (tab.id === activeId) {
        try {
          if (!w.contentView.children.includes(tab.view)) w.contentView.addChildView(tab.view);
          tab.view.setBounds(visible ? bounds : HIDDEN_BOUNDS);
        } catch {}
      } else {
        detach(tab);
      }
    }
  }

  function createTab(url) {
    if (!WebContentsView) throw new Error('내장 브라우저를 사용할 수 없습니다.');
    if (tabs.filter(alive).length >= MAX_TABS) throw new Error(`탭은 최대 ${MAX_TABS}개까지 열 수 있습니다.`);
    const view = new WebContentsView({
      webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true },
    });
    view.setBackgroundColor('#ffffff');
    const tab = { id: nextId++, view };
    const wc = view.webContents;
    const cleanUa = toChromeUserAgent(wc.getUserAgent());
    if (cleanUa) wc.setUserAgent(cleanUa);

    wc.setWindowOpenHandler(({ url: target }) => {
      if (isAuthPopupUrl(target)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520, height: 680, autoHideMenuBar: true, backgroundColor: '#ffffff',
            webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true },
          },
        };
      }
      try {
        const parsed = new URL(target);
        if (['https:', 'http:'].includes(parsed.protocol)) {
          const child = createTab(parsed.toString());
          selectTab(child.id);
        }
      } catch {}
      return { action: 'deny' };
    });
    wc.on('did-create-window', (childWin) => {
      try {
        if (cleanUa) childWin.webContents.setUserAgent(cleanUa);
        childWin.setMenuBarVisibility(false);
      } catch {}
    });
    for (const event of ['page-title-updated', 'did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading']) {
      wc.on(event, notifyState);
    }
    wc.on('destroyed', () => {
      const index = tabs.findIndex((t) => t.id === tab.id);
      if (index >= 0) tabs.splice(index, 1);
      if (activeId === tab.id) activeId = tabs.length ? tabs[tabs.length - 1].id : null;
      attachActive();
      notifyState();
    });
    tabs.push(tab);
    if (activeId == null) activeId = tab.id;
    if (url) wc.loadURL(url).catch(() => {});
    attachActive();
    notifyState();
    return tab;
  }

  function selectTab(tabId) {
    const tab = getTab(tabId);
    activeId = tab.id;
    attachActive();
    notifyState();
    return snapshotState();
  }

  function closeTab(tabId) {
    const tab = getTab(tabId);
    detach(tab);
    try { tab.view.webContents.close(); } catch {}
    const index = tabs.findIndex((t) => t.id === tab.id);
    if (index >= 0) tabs.splice(index, 1);
    if (activeId === tab.id) activeId = tabs.length ? tabs[Math.min(index, tabs.length - 1)].id : null;
    attachActive();
    notifyState();
    return snapshotState();
  }

  // ---- 사용자 화면(UI)용 ----
  function ensureTab(url) {
    if (!tabs.some(alive)) createTab(normalizeBrowserUrl(url || START_URL));
    else if (url) {
      const wc = getTab().view.webContents;
      const target = normalizeBrowserUrl(url);
      if (wc.getURL() !== target) wc.loadURL(target).catch(() => {});
    }
    return snapshotState();
  }

  function show(nextBounds) {
    if (nextBounds) bounds = sanitizeBounds(nextBounds);
    visible = true;
    attachActive();
    notifyState();
  }

  function setBounds(nextBounds) {
    bounds = sanitizeBounds(nextBounds);
    if (visible) attachActive();
  }

  function setVisible(next) {
    visible = Boolean(next);
    attachActive();
    notifyState();
  }

  function destroyAll() {
    for (const tab of [...tabs]) {
      detach(tab);
      try { if (alive(tab)) tab.view.webContents.close(); } catch {}
    }
    tabs.length = 0;
    activeId = null;
    visible = false;
  }

  // ---- 에이전트(MCP)용 ----
  function touch() {
    // 화면에 보이지 않아도 에이전트가 쓸 수 있게 화면 밖에서 렌더링되도록 붙여 둔다.
    attachActive();
    try { onAgentActivity(); } catch {}
  }

  async function evaluate(tab, script) {
    return tab.view.webContents.executeJavaScript(script, true);
  }

  const refSelector = (ref) => {
    const n = Number(ref);
    if (!Number.isInteger(n) || n < 1) throw new Error('ref는 browser_snapshot이 알려 준 번호(1 이상의 정수)여야 합니다.');
    return `[data-mr-ref="${n}"]`;
  };

  async function elementCenter(tab, ref) {
    const sel = refSelector(ref);
    const result = await evaluate(tab, `(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
    if (!result) throw new Error(`ref ${ref} 요소가 없습니다. browser_snapshot을 다시 실행해 번호를 새로 받으세요.`);
    return result;
  }

  // ---- 보안 설정 검사 (에이전트 행동에만 적용, 사용자가 직접 쓰는 화면에는 적용하지 않는다) ----
  const requireAllowedUrl = (url) => {
    if (!isUrlAllowed(url, getPolicy())) throw new Error('허용한 사이트 목록에 없는 주소라 이동할 수 없습니다. 사용자가 에이전트 설정의 허용 사이트에 추가해야 합니다.');
  };
  const requireNotBlocked = (kind) => {
    const message = blockedReason(getPolicy(), kind);
    if (message) throw new Error(message);
  };

  // 요소의 이름(버튼 글자 등)으로 위험한 행동인지 확인하고, 막힌 행동이면 오류를 낸다.
  async function guardElement(tab, ref, { typing = false } = {}) {
    const policy = getPolicy();
    const watchesLabel = policy.allowDelete === false || policy.allowSend === false || policy.allowAccount === false || policy.restrictSites;
    const watchesPassword = typing && policy.allowPassword === false;
    if (!watchesLabel && !watchesPassword) return;
    const sel = refSelector(ref);
    const info = await evaluate(tab, `(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if (!el) return null;
      const tag = el.tagName.toLowerCase();
      const type = tag === 'input' ? String(el.type || 'text').toLowerCase() : '';
      const isButtonLike = tag === 'button' || type === 'button' || type === 'submit' || el.getAttribute('role') === 'button' || tag === 'a';
      const icon = el.querySelector('svg title, [aria-label]');
      const parts = [el.getAttribute('aria-label'), el.title, isButtonLike ? String(el.innerText || '').slice(0, 80) : '', (type === 'button' || type === 'submit') ? el.value : '', icon ? (icon.getAttribute('aria-label') || icon.textContent) : ''];
      return { label: parts.filter(Boolean).join(' '), type, href: tag === 'a' ? el.href : '' };
    })()`);
    if (!info || typeof info !== 'object') return;
    if (watchesPassword && info.type === 'password') requireNotBlocked('password');
    if (typing) return;
    const kind = classifyAction(info.label);
    if (kind) requireNotBlocked(kind);
    if (info.href && /^https?:/i.test(info.href)) requireAllowedUrl(info.href);
  }

  const api = {
    listTabs() { return snapshotState(); },

    async openTab(url) {
      const target = normalizeBrowserUrl(url || START_URL);
      requireAllowedUrl(target);
      const tab = createTab(target);
      activeId = tab.id;
      touch();
      await api.waitForLoad(tab.id);
      return snapshotState();
    },

    selectTab(tabId) { const state = selectTab(tabId); touch(); return state; },
    closeTab(tabId) { return closeTab(tabId); },

    async navigate({ url, action, tabId }) {
      const tab = getTab(tabId);
      touch();
      const wc = tab.view.webContents;
      if (url) {
        const target = normalizeBrowserUrl(url);
        requireAllowedUrl(target);
        await wc.loadURL(target).catch(() => {});
      } else if (action === 'back') { if (wc.canGoBack()) wc.goBack(); }
      else if (action === 'forward') { if (wc.canGoForward()) wc.goForward(); }
      else if (action === 'reload') { wc.reload(); }
      else throw new Error('url 또는 action(back/forward/reload)이 필요합니다.');
      await api.waitForLoad(tab.id);
      return snapshotState();
    },

    async waitForLoad(tabId, timeoutMs = 15000) {
      const tab = getTab(tabId);
      const wc = tab.view.webContents;
      const deadline = Date.now() + timeoutMs;
      await sleep(50);
      while (wc.isLoading() && Date.now() < deadline) await sleep(100);
    },

    async snapshot({ tabId } = {}) {
      const tab = getTab(tabId);
      touch();
      const data = await evaluate(tab, SNAPSHOT_SCRIPT);
      return { data, text: formatSnapshot(data) };
    },

    async click({ ref, tabId }) {
      const tab = getTab(tabId);
      touch();
      await guardElement(tab, ref);
      const { x, y } = await elementCenter(tab, ref);
      const wc = tab.view.webContents;
      wc.sendInputEvent({ type: 'mouseMove', x, y });
      wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      await sleep(250);
      return { clicked: ref };
    },

    async type({ ref, text, clear = false, submit = false, tabId }) {
      const tab = getTab(tabId);
      touch();
      await guardElement(tab, ref, { typing: true });
      const sel = refSelector(ref);
      const focused = await evaluate(tab, `(() => {
        const el = document.querySelector(${JSON.stringify(sel)});
        if (!el) return false;
        el.scrollIntoView({ block: 'center' });
        el.focus();
        if (${clear ? 'true' : 'false'}) {
          if (typeof el.select === 'function') el.select();
          else document.execCommand('selectAll');
        }
        return true;
      })()`);
      if (!focused) throw new Error(`ref ${ref} 요소가 없습니다. browser_snapshot을 다시 실행해 번호를 새로 받으세요.`);
      const wc = tab.view.webContents;
      if (clear) {
        wc.sendInputEvent({ type: 'keyDown', keyCode: 'Backspace' });
        wc.sendInputEvent({ type: 'keyUp', keyCode: 'Backspace' });
      }
      if (text) await wc.insertText(String(text));
      if (submit) {
        wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
        wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
      }
      await sleep(150);
      return { typed: String(text || '').length, submitted: Boolean(submit) };
    },

    async pressKey({ key, tabId }) {
      const tab = getTab(tabId);
      touch();
      const { keyCode, modifiers, isChar } = parseKeyCombo(key);
      if (keyCode === 'Delete') requireNotBlocked('delete');
      const wc = tab.view.webContents;
      wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      if (isChar && !modifiers.some((m) => m === 'control' || m === 'meta' || m === 'alt')) {
        wc.sendInputEvent({ type: 'char', keyCode, modifiers });
      }
      wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
      await sleep(100);
      return { pressed: key };
    },

    async scroll({ direction = 'down', amount = 600, tabId }) {
      const tab = getTab(tabId);
      touch();
      const delta = Math.max(1, Math.min(5000, Number(amount) || 600));
      const wc = tab.view.webContents;
      const x = Math.round(bounds.width / 2);
      const y = Math.round(bounds.height / 2);
      wc.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: 0, deltaY: direction === 'up' ? delta : -delta, canScroll: true });
      await sleep(200);
      return { scrolled: direction };
    },

    async waitForText({ text, timeoutMs = 10000, tabId }) {
      const tab = getTab(tabId);
      touch();
      const needle = String(text || '');
      if (!needle) throw new Error('기다릴 글자가 비어 있습니다.');
      const deadline = Date.now() + Math.max(500, Math.min(60000, Number(timeoutMs) || 10000));
      while (Date.now() < deadline) {
        const found = await evaluate(tab, `(document.body ? document.body.innerText : '').includes(${JSON.stringify(needle)})`);
        if (found) return { found: true };
        await sleep(300);
      }
      return { found: false };
    },

    async screenshot({ tabId } = {}) {
      const tab = getTab(tabId);
      touch();
      await sleep(80);
      let image = await tab.view.webContents.capturePage();
      const size = image.getSize();
      if (nativeImage && size.width > 1280) {
        image = image.resize({ width: 1280 });
      }
      return { base64: image.toPNG().toString('base64'), mimeType: 'image/png' };
    },

    async uploadFile({ ref, paths, tabId }) {
      const tab = getTab(tabId);
      touch();
      requireNotBlocked('upload');
      const files = resolveUploadFiles(paths, allowedUploadRoots);
      const selector = ref == null ? 'input[type="file"]' : refSelector(ref);
      const wc = tab.view.webContents;
      const dbg = wc.debugger;
      const wasAttached = dbg.isAttached();
      if (!wasAttached) dbg.attach('1.3');
      try {
        const evaluated = await dbg.sendCommand('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(selector)})` });
        const objectId = evaluated?.result?.objectId;
        if (!objectId) throw new Error(ref == null ? '페이지에 파일 입력창이 없습니다. 먼저 업로드 메뉴를 열어 주세요.' : `ref ${ref} 요소가 없습니다.`);
        const described = await dbg.sendCommand('Runtime.callFunctionOn', {
          objectId,
          functionDeclaration: 'function(){ return this.tagName === "INPUT" && this.type === "file"; }',
          returnByValue: true,
        });
        if (described?.result?.value !== true) throw new Error('선택한 요소는 파일 입력창이 아닙니다.');
        await dbg.sendCommand('DOM.setFileInputFiles', { files, objectId });
      } finally {
        if (!wasAttached) { try { dbg.detach(); } catch {} }
      }
      await sleep(400);
      return { uploaded: files.length };
    },
  };

  return {
    api,
    ensureTab,
    show,
    setBounds,
    setVisible,
    openTab: (url) => { const tab = createTab(normalizeBrowserUrl(url || START_URL)); activeId = tab.id; attachActive(); notifyState(); return snapshotState(); },
    selectTab,
    closeTab,
    gotoUrl: (url) => { const tab = getTab(); tab.view.webContents.loadURL(normalizeBrowserUrl(url)).catch(() => {}); return snapshotState(); },
    navigateAction: (action) => {
      const tab = getTab();
      const wc = tab.view.webContents;
      if (action === 'back' && wc.canGoBack()) wc.goBack();
      else if (action === 'forward' && wc.canGoForward()) wc.goForward();
      else if (action === 'reload') wc.reload();
      return snapshotState();
    },
    getState: snapshotState,
    destroyAll,
  };
}

// 렌더러(OS 화면) <-> 메인 프로세스 IPC 연결
function createDesktopBrowser({ ipcMain, shell, WebContentsView, nativeImage, getWindow, isAuthorized, allowedUploadRoots, getPolicy }) {
  const send = (channel, payload) => {
    const w = typeof getWindow === 'function' ? getWindow() : null;
    if (w && !w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send(channel, payload);
  };
  const controller = createBrowserController({
    WebContentsView,
    nativeImage,
    shell,
    getWindow,
    allowedUploadRoots,
    getPolicy,
    onState: (state) => send('magicrabbit-browser-state', state),
    onAgentActivity: () => send('magicrabbit-browser-agent-activity', true),
  });

  const handle = (channel, fn) => {
    ipcMain.handle(channel, async (event, payload) => {
      if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
      try { return { ok: true, value: await fn(payload) }; }
      catch (error) { return { ok: false, error: error?.message || String(error) }; }
    });
  };

  handle('magicrabbit-browser-open', (payload) => {
    controller.ensureTab(payload?.url);
    controller.show(payload?.bounds);
    return controller.getState();
  });
  handle('magicrabbit-browser-bounds', (bounds) => { controller.setBounds(bounds); return true; });
  handle('magicrabbit-browser-visible', (visible) => { controller.setVisible(visible); return controller.getState(); });
  handle('magicrabbit-browser-nav', (action) => controller.navigateAction(action));
  handle('magicrabbit-browser-goto', (url) => controller.gotoUrl(url));
  handle('magicrabbit-browser-new-tab', (url) => controller.openTab(url));
  handle('magicrabbit-browser-select-tab', (id) => controller.selectTab(id));
  handle('magicrabbit-browser-close-tab', (id) => controller.closeTab(id));
  handle('magicrabbit-browser-state', () => controller.getState());
  handle('magicrabbit-browser-open-chrome', (url) => openInChrome(url, shell));

  return { controller, handle, destroy: () => controller.destroyAll() };
}

module.exports = { createDesktopBrowser, createBrowserController, PARTITION, START_URL };
