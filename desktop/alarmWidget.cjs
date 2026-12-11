// 진짜 윈도우 바탕화면에 항상 떠 있는 알람 위젯 (OS 창 밖의 별도 Electron 창).
// 알람 판단은 앱 안 알람 창과 같은 로직(alarmCore.cjs = src/utils/alarmStorage.ts 번들)을 씁니다.
const path = require('node:path');
const fs = require('node:fs');

const TICK_MS = 5000;
const MAX_RING_MS = 2 * 60_000;
const WIDGET_WIDTH = 250;
const WIDGET_MIN_HEIGHT = 96;
const WIDGET_MAX_HEIGHT = 420;

function createDesktopAlarmWidget({ app, BrowserWindow, ipcMain, screen, getMainWindow, isAuthorized, disabled = false }) {
  const core = require('./alarmCore.cjs');
  const alarmsFile = path.join(app.getPath('userData'), 'alarms.json');
  const boundsFile = path.join(app.getPath('userData'), 'alarm-widget-bounds.json');

  let alarms = [];
  let fileExists = false;
  let ringingIds = [];
  let ringStartedAt = null;
  let widget = null;
  let timer = null;

  function loadFile() {
    try {
      alarms = core.sanitizeAlarms(JSON.parse(fs.readFileSync(alarmsFile, 'utf8')));
      fileExists = true;
    } catch {
      alarms = [];
      fileExists = false;
    }
  }

  function persist() {
    try {
      fs.mkdirSync(path.dirname(alarmsFile), { recursive: true });
      fs.writeFileSync(alarmsFile, JSON.stringify(alarms, null, 2));
      fileExists = true;
    } catch {}
  }

  function buildState() {
    const now = new Date();
    const next = core.getNextAlarm(alarms, now);
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return {
      clock: `${hh}:${mm}`,
      ringing: alarms.filter((a) => ringingIds.includes(a.id)).map((a) => ({ id: a.id, label: a.label || '알람' })),
      next: next ? { label: next.alarm.label || '알람', remaining: core.formatRemaining(next.at.getTime() - now.getTime()) } : null,
      items: alarms.map((a) => ({ id: a.id, time: a.time, label: a.label, repeat: core.describeRepeat(a), enabled: a.enabled })),
    };
  }

  function pushWidget() {
    if (widget && !widget.isDestroyed()) widget.webContents.send('magicrabbit-alarm-widget-state', buildState());
  }

  function notifyMainWindow() {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) win.webContents.send('magicrabbit-alarms-changed', alarms);
  }

  /** 위젯/타이머에서 알람이 바뀐 경우: 저장하고 OS 화면과 위젯에 알린다 */
  function commitFromDesktop(next) {
    alarms = core.sanitizeAlarms(next);
    persist();
    notifyMainWindow();
    pushWidget();
  }

  function tick() {
    const now = new Date();
    const due = core.getDueAlarms(alarms, now);
    if (due.length > 0) {
      const ids = due.map((a) => a.id);
      ringingIds = Array.from(new Set([...ringingIds, ...ids]));
      if (ringStartedAt === null) ringStartedAt = Date.now();
      commitFromDesktop(core.markFired(alarms, ids, now));
      if (widget && !widget.isDestroyed()) {
        widget.showInactive();
        widget.moveTop();
      }
    }
    if (ringingIds.length > 0 && ringStartedAt !== null && Date.now() - ringStartedAt > MAX_RING_MS) {
      ringingIds = [];
      ringStartedAt = null;
    }
    pushWidget();
  }

  function readBounds() {
    const area = screen.getPrimaryDisplay().workArea;
    // 오른쪽 위에는 기존 바탕화면 위젯(widgetWindow.cjs, 높이 140)이 있어서 그 바로 아래에 둔다.
    const fallback = { x: area.x + area.width - WIDGET_WIDTH - 16, y: area.y + 24 + 140 + 12 };
    try {
      const saved = JSON.parse(fs.readFileSync(boundsFile, 'utf8'));
      if (!Number.isFinite(saved.x) || !Number.isFinite(saved.y)) return fallback;
      // 저장된 위치가 지금 어떤 모니터 안에도 없으면 기본 위치 사용
      const visible = screen.getAllDisplays().some((d) => {
        const b = d.workArea;
        return saved.x >= b.x - 20 && saved.x < b.x + b.width - 40 && saved.y >= b.y - 20 && saved.y < b.y + b.height - 40;
      });
      return visible ? { x: Math.round(saved.x), y: Math.round(saved.y) } : fallback;
    } catch {
      return fallback;
    }
  }

  function createWidget() {
    const pos = readBounds();
    widget = new BrowserWindow({
      x: pos.x,
      y: pos.y,
      width: WIDGET_WIDTH,
      height: WIDGET_MIN_HEIGHT,
      frame: false,
      transparent: true,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      show: false,
      title: '알람 위젯',
      webPreferences: {
        preload: path.join(__dirname, 'alarmWidgetPreload.cjs'),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        autoplayPolicy: 'no-user-gesture-required',
      },
    });
    widget.setAlwaysOnTop(true, 'floating');
    widget.setMenuBarVisibility(false);
    widget.webContents.on('will-navigate', (event) => event.preventDefault());
    widget.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    widget.once('ready-to-show', () => {
      widget.showInactive();
      pushWidget();
    });
    widget.on('moved', () => {
      if (widget.isDestroyed()) return;
      const [x, y] = widget.getPosition();
      try { fs.writeFileSync(boundsFile, JSON.stringify({ x, y })); } catch {}
    });
    widget.on('closed', () => { widget = null; });
    void widget.loadFile(path.join(__dirname, 'alarmWidget.html'));
  }

  const isWidgetSender = (event) => !!widget && !widget.isDestroyed() && event.sender === widget.webContents;

  function registerIpc() {
    ipcMain.handle('magicrabbit-alarms-get', (event) => {
      if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
      return { ok: true, value: { exists: fileExists, alarms } };
    });
    ipcMain.handle('magicrabbit-alarms-sync', (event, payload) => {
      if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
      alarms = core.sanitizeAlarms(payload);
      ringingIds = ringingIds.filter((id) => alarms.some((a) => a.id === id));
      persist(); // OS 화면에서 보낸 변경은 되돌려 알리지 않는다 (무한 반복 방지)
      pushWidget();
      return { ok: true, value: true };
    });
    ipcMain.handle('magicrabbit-alarm-widget-ready', (event) => {
      if (!isWidgetSender(event)) return { ok: false };
      return { ok: true, value: buildState() };
    });
    ipcMain.on('magicrabbit-alarm-widget-action', (event, action) => {
      if (!isWidgetSender(event) || !action || typeof action.id !== 'string') return;
      if (action.type === 'dismiss') {
        ringingIds = ringingIds.filter((id) => id !== action.id);
        if (ringingIds.length === 0) ringStartedAt = null;
        pushWidget();
      } else if (action.type === 'snooze') {
        ringingIds = ringingIds.filter((id) => id !== action.id);
        if (ringingIds.length === 0) ringStartedAt = null;
        commitFromDesktop(core.snoozeAlarm(alarms, action.id, new Date()));
      } else if (action.type === 'toggle') {
        commitFromDesktop(alarms.map((a) => (a.id === action.id ? { ...a, enabled: !a.enabled, snoozedUntil: undefined } : a)));
      } else if (action.type === 'open') {
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
          win.webContents.send('magicrabbit-alarms-open-window');
        }
      }
    });
    ipcMain.on('magicrabbit-alarm-widget-height', (event, height) => {
      if (!isWidgetSender(event) || !Number.isFinite(height)) return;
      const h = Math.min(WIDGET_MAX_HEIGHT, Math.max(WIDGET_MIN_HEIGHT, Math.ceil(height)));
      const [w] = widget.getSize();
      widget.setSize(w, h);
    });
  }

  return {
    start() {
      loadFile();
      registerIpc();
      if (disabled) return;
      createWidget();
      timer = setInterval(tick, TICK_MS);
      tick();
    },
    dispose() {
      if (timer) clearInterval(timer);
      timer = null;
      if (widget && !widget.isDestroyed()) widget.destroy();
      widget = null;
    },
  };
}

module.exports = { createDesktopAlarmWidget };
