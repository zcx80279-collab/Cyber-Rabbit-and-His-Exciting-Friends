// 윈도우 바탕화면에 떠 있는 알림창. OS 안에서 생기는 알림(백업, 중앙통제실, 오류 등)이 여기에 쌓인다.
// 소리도 색 강조도 없고, 사용자가 직접 지우기 전까지 남는다. 다른 창 위를 덮지 않고 바탕화면에 붙어 있다.
const path = require('node:path');
const fs = require('node:fs');

const WIDTH = 320;
const MIN_HEIGHT = 96;
const MAX_HEIGHT = 460;

function createDesktopFeedWindow({ app, BrowserWindow, ipcMain, screen, store, isAuthorized, disabled = false }) {
  const boundsFile = path.join(app.getPath('userData'), 'feed-window-bounds.json');
  const settingsFile = path.join(app.getPath('userData'), 'feed-window-settings.json');
  let win = null;
  let visible = true;
  let unsubscribe = null;

  try { visible = JSON.parse(fs.readFileSync(settingsFile, 'utf8')).visible !== false; } catch {}

  function writeJson(file, data) {
    try { fs.writeFileSync(file, JSON.stringify(data)); } catch {}
  }

  function defaultPosition() {
    const area = screen.getPrimaryDisplay().workArea;
    // 오른쪽 위에는 기존 바탕화면 위젯(widgetWindow.cjs, 높이 140)이 있어서 그 바로 아래에 둔다.
    return { x: area.x + area.width - WIDTH - 20, y: area.y + 24 + 140 + 12 };
  }

  function readPosition() {
    const fallback = defaultPosition();
    try {
      const saved = JSON.parse(fs.readFileSync(boundsFile, 'utf8'));
      if (!Number.isFinite(saved.x) || !Number.isFinite(saved.y)) return fallback;
      const onScreen = screen.getAllDisplays().some((d) => {
        const b = d.workArea;
        return saved.x >= b.x - 20 && saved.x < b.x + b.width - 40 && saved.y >= b.y - 20 && saved.y < b.y + b.height - 40;
      });
      return onScreen ? { x: Math.round(saved.x), y: Math.round(saved.y) } : fallback;
    } catch {
      return fallback;
    }
  }

  function push() {
    if (win && !win.isDestroyed()) win.webContents.send('magicrabbit-feed-state', store.list());
  }

  function create() {
    if (disabled || (win && !win.isDestroyed())) return win;
    const pos = readPosition();
    win = new BrowserWindow({
      x: pos.x,
      y: pos.y,
      width: WIDTH,
      height: MIN_HEIGHT,
      frame: false,
      transparent: true,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: false,
      hasShadow: false,
      show: false,
      title: '알림창',
      webPreferences: {
        preload: path.join(__dirname, 'feedWindowPreload.cjs'),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
      },
    });
    win.setMenuBarVisibility(false);
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.once('ready-to-show', () => {
      if (visible && win && !win.isDestroyed()) win.showInactive();
      push();
    });
    win.on('moved', () => {
      if (!win || win.isDestroyed()) return;
      const [x, y] = win.getPosition();
      writeJson(boundsFile, { x, y });
    });
    win.on('closed', () => { win = null; });
    unsubscribe = store.subscribe(push);
    void win.loadFile(path.join(__dirname, 'feedWindow.html'));
    return win;
  }

  const isOurWindow = (event) => !!win && !win.isDestroyed() && event.sender === win.webContents;

  ipcMain.handle('magicrabbit-feed-ready', (event) => (isOurWindow(event) ? store.list() : []));
  ipcMain.on('magicrabbit-feed-action', (event, action) => {
    if (!isOurWindow(event) || !action) return;
    if (action.type === 'remove' && typeof action.id === 'string') store.remove(action.id);
    else if (action.type === 'clear') store.clear();
  });
  ipcMain.on('magicrabbit-feed-height', (event, height) => {
    if (!isOurWindow(event) || !Number.isFinite(height)) return;
    const h = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(height)));
    const b = win.getBounds();
    if (Math.abs(b.height - h) >= 2) win.setBounds({ x: b.x, y: b.y, width: WIDTH, height: h });
  });
  // OS 화면(렌더러)에서 알림을 직접 올리는 통로
  ipcMain.handle('magicrabbit-feed-post', (event, payload) => {
    if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    return { ok: true, value: !!store.add(payload) };
  });

  return {
    create,
    isVisible: () => visible,
    setVisible(next) {
      visible = !!next;
      writeJson(settingsFile, { visible });
      if (!win || win.isDestroyed()) {
        if (visible) create();
        return;
      }
      if (visible) win.showInactive();
      else win.hide();
    },
    dispose() {
      if (unsubscribe) unsubscribe();
      unsubscribe = null;
      if (win && !win.isDestroyed()) win.destroy();
      win = null;
    },
  };
}

module.exports = { createDesktopFeedWindow };
