// 다이어리 창 안의 내장 브라우저(Chromium 탭들). 사용자 화면과 에이전트(MCP) 조작이 같은 탭을 쓴다.
const {
  SNAPSHOT_SCRIPT,
  refElementScript,
  ALLOW_ALL_POLICY,
  normalizeBrowserUrl,
  parseKeyCombo,
  resolveUploadFiles,
  listFolderFiles,
  readFolderText,
  formatSnapshot,
  isUrlAllowed,
  classifyAction,
  assertActionAllowed,
} = require('./browserCore.cjs');

const PARTITION = 'persist:notion-workspace';
const START_URL = 'https://www.notion.so/';
const HIDDEN_BOUNDS = { x: -20000, y: 0, width: 1280, height: 800 };
const DEFAULT_BOUNDS = { x: 0, y: 0, width: 1280, height: 800 };
const MAX_TABS = 12;
const AUTH_POPUP_HOSTS = ['accounts.google.com', 'appleid.apple.com', 'login.microsoftonline.com', 'login.live.com'];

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
  let layoutSlots = null;
  let visible = false;
  let stateTimer = null;

  const win = () => (typeof getWindow === 'function' ? getWindow() : null);
  const winAlive = () => { const w = win(); return Boolean(w && !w.isDestroyed()); };
  const alive = (tab) => Boolean(tab && tab.view && !tab.view.webContents.isDestroyed());
  const exists = (tab) => Boolean(tab && (tab.suspended || alive(tab)));
  const currentPolicy = () => (typeof getPolicy === 'function' ? (getPolicy() || ALLOW_ALL_POLICY) : ALLOW_ALL_POLICY);

  function snapshotState() {
    return {
      activeId,
      visible,
      tabs: tabs.filter(exists).map((tab) => {
        if (tab.suspended || !alive(tab)) {
          return {
            id: tab.id,
            title: tab.savedTitle || tab.savedUrl || '일시정지됨',
            url: tab.savedUrl || '',
            loading: false,
            active: tab.id === activeId,
            suspended: true,
            canGoBack: false,
            canGoForward: false,
          };
        }
        const wc = tab.view.webContents;
        return {
          id: tab.id,
          title: wc.getTitle() || tab.savedTitle || '',
          url: wc.getURL() || tab.savedUrl || '',
          loading: wc.isLoading(),
          active: tab.id === activeId,
          suspended: false,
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

  function getTab(tabId, { autoResume = false } = {}) {
    const id = tabId ?? activeId;
    const tab = tabs.find((t) => t.id === id);
    if (!exists(tab)) throw new Error(tabId == null ? '열려 있는 탭이 없습니다. browser_open_tab으로 먼저 여세요.' : `탭 ${tabId}을(를) 찾을 수 없습니다.`);
    if (tab.suspended && autoResume) {
      materializeTabView(tab, tab.savedUrl || START_URL);
    }
    if (!alive(tab)) throw new Error(`탭 ${tab.id}이(가) 일시정지 상태입니다. 먼저 다시 켜 주세요.`);
    return tab;
  }

  function detach(tab) {
    const w = win();
    if (!w || w.isDestroyed() || !tab.view) return;
    try { w.contentView.removeChildView(tab.view); } catch {}
  }

  function attachActive() {
    if (!winAlive()) return;
    const w = win();
    if (Array.isArray(layoutSlots)) {
      const slotMap = new Map();
      for (const slot of layoutSlots) {
        if (slot && Number.isInteger(slot.tabId) && slot.bounds) {
          slotMap.set(slot.tabId, sanitizeBounds(slot.bounds));
        }
      }
      for (const tab of tabs) {
        if (!alive(tab)) continue;
        const slotBounds = slotMap.get(tab.id);
        if (slotBounds) {
          try {
            if (!w.contentView.children.includes(tab.view)) w.contentView.addChildView(tab.view);
            tab.view.setBounds(visible ? slotBounds : HIDDEN_BOUNDS);
          } catch {}
        } else if (tab.id === activeId && slotMap.size === 0) {
          try {
            if (!w.contentView.children.includes(tab.view)) w.contentView.addChildView(tab.view);
            tab.view.setBounds(HIDDEN_BOUNDS);
          } catch {}
        } else {
          detach(tab);
        }
      }
      return;
    }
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

  function materializeTabView(tab, url) {
    if (!WebContentsView) throw new Error('내장 브라우저를 사용할 수 없습니다.');
    const view = new WebContentsView({
      webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true },
    });
    view.setBackgroundColor('#ffffff');
    tab.view = view;
    tab.suspended = false;
    tab.lastActiveAt = Date.now();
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
      wc.on(event, () => {
        if (alive(tab)) {
          const curUrl = wc.getURL();
          const curTitle = wc.getTitle();
          if (curUrl) tab.savedUrl = curUrl;
          if (curTitle) tab.savedTitle = curTitle;
        }
        notifyState();
      });
    }
    wc.on('destroyed', () => {
      if (tab.suspended) return;
      if (tab.view && tab.view.webContents !== wc) return;
      const index = tabs.findIndex((t) => t.id === tab.id);
      if (index >= 0) tabs.splice(index, 1);
      if (activeId === tab.id) activeId = tabs.length ? tabs[tabs.length - 1].id : null;
      attachActive();
      notifyState();
    });
    if (url) {
      tab.savedUrl = url;
      wc.loadURL(url).catch(() => {});
    }
    return tab;
  }

  function createTab(url) {
    if (!WebContentsView) throw new Error('내장 브라우저를 사용할 수 없습니다.');
    if (tabs.filter(exists).length >= MAX_TABS) throw new Error(`탭은 최대 ${MAX_TABS}개까지 열 수 있습니다.`);
    const tab = { id: nextId++, view: null, suspended: false, savedUrl: url || START_URL, savedTitle: '', lastActiveAt: Date.now() };
    materializeTabView(tab, url);
    tabs.push(tab);
    if (activeId == null) activeId = tab.id;
    attachActive();
    notifyState();
    return tab;
  }

  function selectTab(tabId) {
    const tab = tabs.find((t) => t.id === tabId);
    if (!exists(tab)) throw new Error(`탭 ${tabId}을(를) 찾을 수 없습니다.`);
    if (tab.suspended) {
      materializeTabView(tab, tab.savedUrl || START_URL);
    }
    tab.lastActiveAt = Date.now();
    activeId = tab.id;
    attachActive();
    notifyState();
    return snapshotState();
  }

  function suspendTab(tabId) {
    const id = tabId ?? activeId;
    const tab = tabs.find((t) => t.id === id);
    if (!exists(tab)) throw new Error(`탭 ${id}을(를) 찾을 수 없습니다.`);
    if (tab.suspended) return snapshotState();
    if (alive(tab)) {
      const wc = tab.view.webContents;
      tab.savedUrl = wc.getURL() || tab.savedUrl || START_URL;
      tab.savedTitle = wc.getTitle() || tab.savedTitle || tab.savedUrl;
    }
    tab.suspended = true;
    const oldView = tab.view;
    tab.view = null;
    if (oldView) {
      const w = win();
      if (w && !w.isDestroyed()) {
        try { w.contentView.removeChildView(oldView); } catch {}
      }
      try { oldView.webContents.close(); } catch {}
    }
    attachActive();
    notifyState();
    return snapshotState();
  }

  function resumeTab(tabId) {
    const id = tabId ?? activeId;
    const tab = tabs.find((t) => t.id === id);
    if (!exists(tab)) throw new Error(`탭 ${id}을(를) 찾을 수 없습니다.`);
    if (tab.suspended || !alive(tab)) {
      materializeTabView(tab, tab.savedUrl || START_URL);
    }
    tab.lastActiveAt = Date.now();
    attachActive();
    notifyState();
    return snapshotState();
  }

  function suspendInactiveTabs() {
    const activeIds = new Set();
    if (Array.isArray(layoutSlots) && layoutSlots.length > 0) {
      for (const slot of layoutSlots) {
        if (slot && Number.isInteger(slot.tabId)) activeIds.add(slot.tabId);
      }
    } else if (activeId != null) {
      activeIds.add(activeId);
    }
    let suspendedCount = 0;
    for (const tab of tabs) {
      if (!tab.suspended && alive(tab) && !activeIds.has(tab.id)) {
        suspendTab(tab.id);
        suspendedCount += 1;
      }
    }
    return { suspendedCount, state: snapshotState() };
  }

  function closeTab(tabId) {
    const tab = tabs.find((t) => t.id === tabId);
    if (!exists(tab)) throw new Error(`탭 ${tabId}을(를) 찾을 수 없습니다.`);
    detach(tab);
    try { if (alive(tab)) tab.view.webContents.close(); } catch {}
    const index = tabs.findIndex((t) => t.id === tab.id);
    if (index >= 0) tabs.splice(index, 1);
    if (activeId === tab.id) activeId = tabs.length ? tabs[Math.min(index, tabs.length - 1)].id : null;
    attachActive();
    notifyState();
    return snapshotState();
  }

  // ---- 사용자 화면(UI)용 ----
  function ensureTab(url) {
    if (!tabs.some(exists)) createTab(normalizeBrowserUrl(url || START_URL));
    else if (url) {
      const tab = getTab(undefined, { autoResume: true });
      const wc = tab.view.webContents;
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
    layoutSlots = null;
    if (visible) attachActive();
  }

  function setLayout(slots) {
    if (!Array.isArray(slots) || slots.length === 0) {
      layoutSlots = null;
    } else {
      layoutSlots = slots
        .filter((s) => s && Number.isInteger(Number(s.tabId)) && s.bounds)
        .map((s) => ({ tabId: Number(s.tabId), bounds: sanitizeBounds(s.bounds) }));
      for (const slot of layoutSlots) {
        const tab = tabs.find((t) => t.id === slot.tabId);
        if (tab && !tab.suspended) tab.lastActiveAt = Date.now();
      }
    }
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
    layoutSlots = null;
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

  const refElement = (ref) => {
    const n = Number(ref);
    if (!Number.isInteger(n) || n < 1) throw new Error('ref는 browser_snapshot이 알려 준 번호(1 이상의 정수)여야 합니다.');
    return refElementScript(n);
  };

  async function elementMeta(tab, ref) {
    const find = refElement(ref);
    const result = await evaluate(tab, `(() => {
      const el = ${find};
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      const label = [el.getAttribute('aria-label'), el.innerText, el.value, el.placeholder, el.title, el.alt].filter(Boolean).join(' ').replace(/\\s+/g, ' ').trim();
      const tag = el.tagName ? el.tagName.toLowerCase() : '';
      const type = tag === 'input' ? (el.type || 'text').toLowerCase() : '';
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), label, tag, type };
    })()`);
    if (!result) throw new Error(`ref ${ref} 요소가 없습니다. browser_snapshot을 다시 실행해 번호를 새로 받으세요.`);
    return result;
  }

  function assertUrlAllowed(url) {
    const policy = currentPolicy();
    if (!isUrlAllowed(url, policy)) {
      throw new Error(`보안 설정: 허용되지 않은 사이트(${url})로 이동할 수 없습니다.`);
    }
  }

  const api = {
    listTabs() { return snapshotState(); },

    async openTab(url) {
      const target = normalizeBrowserUrl(url || START_URL);
      assertUrlAllowed(target);
      const tab = createTab(target);
      activeId = tab.id;
      touch();
      await api.waitForLoad(tab.id);
      return snapshotState();
    },

    selectTab(tabId) { const state = selectTab(tabId); touch(); return state; },
    closeTab(tabId) { return closeTab(tabId); },
    suspendTab(tabId) { return suspendTab(tabId); },
    resumeTab(tabId) { return resumeTab(tabId); },

    async navigate({ url, action, tabId }) {
      const tab = getTab(tabId, { autoResume: true });
      touch();
      const wc = tab.view.webContents;
      if (url) {
        const target = normalizeBrowserUrl(url);
        assertUrlAllowed(target);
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
      const tab = getTab(tabId, { autoResume: true });
      touch();
      const data = await evaluate(tab, SNAPSHOT_SCRIPT);
      return { data, text: formatSnapshot(data) };
    },

    async click({ ref, tabId }) {
      const tab = getTab(tabId, { autoResume: true });
      touch();
      const meta = await elementMeta(tab, ref);
      const policy = currentPolicy();
      const kind = classifyAction(meta.label);
      assertActionAllowed(kind, policy);
      const { x, y } = meta;
      const wc = tab.view.webContents;
      wc.sendInputEvent({ type: 'mouseMove', x, y });
      wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      await sleep(250);
      return { clicked: ref };
    },

    async type({ ref, text, clear = false, submit = false, tabId }) {
      const tab = getTab(tabId, { autoResume: true });
      touch();
      const policy = currentPolicy();
      const find = refElement(ref);
      const inspected = await evaluate(tab, `(() => {
        const el = ${find};
        if (!el) return null;
        const tag = el.tagName ? el.tagName.toLowerCase() : '';
        const type = tag === 'input' ? (el.type || 'text').toLowerCase() : '';
        return { tag, type };
      })()`);
      if (!inspected) throw new Error(`ref ${ref} 요소가 없습니다. browser_snapshot을 다시 실행해 번호를 새로 받으세요.`);
      if (inspected.type === 'password') assertActionAllowed('password', policy);
      assertActionAllowed('edit', policy);
      if (submit) assertActionAllowed('send', policy);

      await evaluate(tab, `(() => {
        const el = ${find};
        if (!el) return false;
        el.scrollIntoView({ block: 'center' });
        el.focus();
        // 편집 영역 안의 칸은 focus만으로는 커서가 옮겨지지 않아 칸 끝에 직접 놓는다.
        if (el.isContentEditable) {
          const range = document.createRange();
          range.selectNodeContents(el);
          range.collapse(false);
          getSelection().removeAllRanges();
          getSelection().addRange(range);
        }
        if (${clear ? 'true' : 'false'}) {
          if (typeof el.select === 'function') el.select();
          else document.execCommand('selectAll');
        }
        return true;
      })()`);
      const wc = tab.view.webContents;
      // 첫 줄로 반영 여부를 확인한다. 편집기가 바꾸는 머리 기호(#, -, 1.)는 뺀다.
      const probe = (String(text || '').split('\n').map((line) => line.replace(/^\s*(#{1,6}|[-*>]|\d+\.)\s+/, '').trim()).find(Boolean) || '').slice(0, 30);
      const countScript = `(() => (document.body.innerText || '').split(${JSON.stringify(probe)}).length - 1)()`;
      const before = probe ? await evaluate(tab, countScript) : 0;
      wc.focus?.();
      if (clear) {
        wc.sendInputEvent({ type: 'keyDown', keyCode: 'Backspace' });
        wc.sendInputEvent({ type: 'keyUp', keyCode: 'Backspace' });
      }
      if (text) await wc.insertText(String(text));
      if (probe) {
        await sleep(150);
        const inField = await evaluate(tab, `(() => {
          const el = ${find};
          return Boolean(el) && String(el.value ?? el.textContent ?? '').includes(${JSON.stringify(probe)});
        })()`);
        if (inField === false && !((await evaluate(tab, countScript)) > before)) {
          throw new Error('입력이 화면에 반영되지 않았습니다. 화면을 다시 확인하고, 그 칸을 click한 뒤 입력하세요.');
        }
      }
      if (submit) {
        wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
        wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
      }
      await sleep(150);
      return { typed: String(text || '').length, submitted: Boolean(submit) };
    },

    async pressKey({ key, tabId }) {
      const tab = getTab(tabId, { autoResume: true });
      touch();
      const { keyCode, modifiers, isChar } = parseKeyCombo(key);
      const policy = currentPolicy();
      if (keyCode === 'Delete' || keyCode === 'Backspace') {
        assertActionAllowed('delete', policy);
        assertActionAllowed('edit', policy);
      } else if (keyCode === 'Enter') {
        assertActionAllowed('send', policy);
      } else if (isChar && !modifiers.includes('control') && !modifiers.includes('meta') && !modifiers.includes('alt')) {
        assertActionAllowed('edit', policy);
      }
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
      const tab = getTab(tabId, { autoResume: true });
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
      const tab = getTab(tabId, { autoResume: true });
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
      const tab = getTab(tabId, { autoResume: true });
      touch();
      await sleep(80);
      let image = await tab.view.webContents.capturePage();
      const size = image.getSize();
      if (nativeImage && size.width > 1280) {
        image = image.resize({ width: 1280 });
      }
      return { base64: image.toPNG().toString('base64'), mimeType: 'image/png' };
    },

    listFiles({ folder } = {}) {
      touch();
      return listFolderFiles(folder, currentPolicy().fileFolders);
    },

    readFile({ path: filePath } = {}) {
      touch();
      return readFolderText(filePath, currentPolicy().fileFolders);
    },

    // 노션에 바로 작성하기 전 보안 설정을 확인하고, 사진은 자료 폴더의 것만 넘긴다.
    authorizeNotionWrite({ paths } = {}) {
      touch();
      const policy = currentPolicy();
      assertActionAllowed('send', policy);
      if (!Array.isArray(paths) || !paths.length) return { paths: [] };
      assertActionAllowed('upload', policy);
      const files = resolveUploadFiles(paths, policy.fileFolders);
      const other = files.find((file) => !/\.(png|jpe?g|gif|webp)$/i.test(file));
      if (other) throw new Error(`사진 파일만 넣을 수 있습니다: ${other}`);
      return { paths: files };
    },

    // foldersOnly: 다이어리 대화 AI는 자료 폴더의 파일만 올릴 수 있다.
    async uploadFile({ ref, paths, tabId }, { foldersOnly = false } = {}) {
      const tab = getTab(tabId, { autoResume: true });
      touch();
      const policy = currentPolicy();
      assertActionAllowed('upload', policy);
      const folders = policy.fileFolders || [];
      const files = resolveUploadFiles(paths, foldersOnly ? folders : [...allowedUploadRoots, ...folders]);
      const expression = ref == null ? 'document.querySelector(\'input[type="file"]\')' : refElement(ref);
      const wc = tab.view.webContents;
      const dbg = wc.debugger;
      const wasAttached = dbg.isAttached();
      if (!wasAttached) dbg.attach('1.3');
      try {
        const evaluated = await dbg.sendCommand('Runtime.evaluate', { expression });
        const objectId = evaluated?.result?.objectId;
        let isFileInput = false;
        if (objectId) {
          const described = await dbg.sendCommand('Runtime.callFunctionOn', {
            objectId,
            functionDeclaration: 'function(){ return this.tagName === "INPUT" && this.type === "file"; }',
            returnByValue: true,
          });
          isFileInput = described?.result?.value === true;
        }
        if (isFileInput) {
          await dbg.sendCommand('DOM.setFileInputFiles', { files, objectId });
        } else {
          if (ref == null) throw new Error('페이지에 파일 입력창이 없습니다. 업로드 버튼의 ref를 지정해 주세요.');
          if (!objectId) throw new Error(`ref ${ref} 요소가 없습니다.`);
          await chooseFilesByClick(tab, ref, files);
        }
      } finally {
        if (!wasAttached) { try { dbg.detach(); } catch {} }
      }
      await sleep(400);
      return { uploaded: files.length };
    },
  };

  // 노션처럼 버튼을 누를 때 파일 선택창을 여는 곳: 선택창을 가로채 파일을 넣는다.
  async function chooseFilesByClick(tab, ref, files) {
    const dbg = tab.view.webContents.debugger;
    let onMessage;
    let timer;
    const chooser = new Promise((resolve, reject) => {
      onMessage = (_event, method, params) => { if (method === 'Page.fileChooserOpened') resolve(params); };
      dbg.on('message', onMessage);
      timer = setTimeout(() => reject(new Error('파일 선택창이 열리지 않았습니다. 파일 올리기 버튼의 ref인지 확인해 주세요.')), 5000);
    });
    chooser.catch(() => {});
    try {
      await dbg.sendCommand('Page.enable');
      await dbg.sendCommand('Page.setInterceptFileChooserDialog', { enabled: true });
      await api.click({ ref, tabId: tab.id });
      const { backendNodeId } = await chooser;
      await dbg.sendCommand('DOM.setFileInputFiles', { files, backendNodeId });
    } finally {
      clearTimeout(timer);
      dbg.removeListener('message', onMessage);
      await dbg.sendCommand('Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => {});
    }
  }

  return {
    api,
    ensureTab,
    show,
    setBounds,
    setLayout,
    setVisible,
    openTab: (url) => { const tab = createTab(normalizeBrowserUrl(url || START_URL)); activeId = tab.id; attachActive(); notifyState(); return snapshotState(); },
    selectTab,
    closeTab,
    suspendTab,
    resumeTab,
    suspendInactiveTabs,
    gotoUrl: (url, tabId) => { const tab = getTab(tabId, { autoResume: true }); tab.view.webContents.loadURL(normalizeBrowserUrl(url)).catch(() => {}); return snapshotState(); },
    navigateAction: (action, tabId) => {
      const tab = getTab(tabId, { autoResume: true });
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
  handle('magicrabbit-browser-layout', (slots) => { controller.setLayout(slots); return true; });
  handle('magicrabbit-browser-visible', (visible) => { controller.setVisible(visible); return controller.getState(); });
  handle('magicrabbit-browser-nav', (payload) => {
    if (typeof payload === 'string') return controller.navigateAction(payload);
    return controller.navigateAction(payload?.action, payload?.tabId);
  });
  handle('magicrabbit-browser-goto', (payload) => {
    if (typeof payload === 'string') return controller.gotoUrl(payload);
    return controller.gotoUrl(payload?.url, payload?.tabId);
  });
  handle('magicrabbit-browser-new-tab', (url) => controller.openTab(url));
  handle('magicrabbit-browser-select-tab', (id) => controller.selectTab(id));
  handle('magicrabbit-browser-close-tab', (id) => controller.closeTab(id));
  handle('magicrabbit-browser-suspend-tab', (id) => controller.suspendTab(id));
  handle('magicrabbit-browser-resume-tab', (id) => controller.resumeTab(id));
  handle('magicrabbit-browser-suspend-inactive', () => controller.suspendInactiveTabs());
  handle('magicrabbit-browser-state', () => controller.getState());
  handle('magicrabbit-browser-agent-exec', async (payload) => {
    const action = String(payload?.action || '').trim();
    const args = payload?.args && typeof payload.args === 'object' ? payload.args : {};
    switch (action) {
      case 'listTabs': return controller.api.listTabs();
      case 'openTab': return controller.api.openTab(args.url);
      case 'selectTab': return controller.api.selectTab(Number(args.tabId));
      case 'closeTab': return controller.api.closeTab(Number(args.tabId));
      case 'suspendTab': return controller.api.suspendTab(args.tabId != null ? Number(args.tabId) : undefined);
      case 'resumeTab': return controller.api.resumeTab(args.tabId != null ? Number(args.tabId) : undefined);
      case 'navigate': return controller.api.navigate(args);
      case 'snapshot': return controller.api.snapshot(args);
      case 'click': return controller.api.click(args);
      case 'type': return controller.api.type(args);
      case 'pressKey': return controller.api.pressKey(args);
      case 'scroll': return controller.api.scroll(args);
      case 'waitForText': return controller.api.waitForText(args);
      case 'listFiles': return controller.api.listFiles(args);
      case 'authorizeNotionWrite': return controller.api.authorizeNotionWrite(args);
      case 'readFile': return controller.api.readFile(args);
      case 'uploadFile': return controller.api.uploadFile(args, { foldersOnly: true });
      default: throw new Error(`지원하지 않는 브라우저 명령입니다: ${action}`);
    }
  });

  return { controller, handle, destroy: () => controller.destroyAll() };
}

module.exports = { createDesktopBrowser, createBrowserController, PARTITION, START_URL };
