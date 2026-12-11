const path = require('node:path');
const fs = require('node:fs');

function createDesktopWidget({ app, BrowserWindow, ipcMain, screen, origin, token, getMainWindow }) {
  let widgetWindow = null;
  const settingsPath = path.join(app.getPath('userData'), 'widget-settings.json');
  const boundsPath = path.join(app.getPath('userData'), 'widget-bounds.json');

  function readJson(filePath, fallback) {
    try {
      return { ...fallback, ...JSON.parse(fs.readFileSync(filePath, 'utf8')) };
    } catch {
      return { ...fallback };
    }
  }

  function writeJson(filePath, data) {
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    } catch {}
  }

  let settings = readJson(settingsPath, { visible: true, soundEnabled: true });

  function getSafeBounds() {
    const workArea = screen.getPrimaryDisplay().workArea;
    const defaultBounds = {
      x: workArea.x + workArea.width - 360,
      y: workArea.y + 24,
      width: 340,
      height: 140,
    };
    const saved = readJson(boundsPath, defaultBounds);
    const display = screen.getDisplayMatching({
      x: Number(saved.x) || defaultBounds.x,
      y: Number(saved.y) || defaultBounds.y,
      width: 340,
      height: 140,
    });
    const area = display.workArea;
    const x = Math.min(Math.max(Number(saved.x) || defaultBounds.x, area.x), area.x + area.width - 340);
    const y = Math.min(Math.max(Number(saved.y) || defaultBounds.y, area.y), area.y + area.height - 100);
    return { x, y, width: 340, height: 140 };
  }

  function create() {
    if (widgetWindow && !widgetWindow.isDestroyed()) return widgetWindow;
    const bounds = getSafeBounds();
    widgetWindow = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      focusable: false,
      maximizable: false,
      minimizable: false,
      skipTaskbar: true,
      alwaysOnTop: false,
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'widget-preload.cjs'),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
      },
    });

    widgetWindow.on('moved', () => {
      if (!widgetWindow || widgetWindow.isDestroyed()) return;
      const b = widgetWindow.getBounds();
      writeJson(boundsPath, { x: b.x, y: b.y });
    });

    widgetWindow.on('closed', () => {
      widgetWindow = null;
    });

    widgetWindow.once('ready-to-show', () => {
      if (settings.visible && widgetWindow && !widgetWindow.isDestroyed()) {
        widgetWindow.showInactive();
        const mainWin = getMainWindow();
        if (mainWin && !mainWin.isDestroyed() && mainWin.isVisible()) {
          mainWin.focus();
        }
      }
    });

    void widgetWindow.loadFile(path.join(__dirname, 'widget.html'), {
      query: { origin, token: token || '' },
    });

    return widgetWindow;
  }

  function setVisible(visible) {
    settings.visible = Boolean(visible);
    writeJson(settingsPath, settings);
    if (!widgetWindow || widgetWindow.isDestroyed()) {
      if (settings.visible) create();
      return;
    }
    if (settings.visible) widgetWindow.showInactive();
    else widgetWindow.hide();
  }

  function isVisible() {
    return Boolean(settings.visible);
  }

  function dispose() {
    if (widgetWindow && !widgetWindow.isDestroyed()) {
      widgetWindow.destroy();
      widgetWindow = null;
    }
  }

  ipcMain.on('magicrabbit-widget-save-bounds', (_event, bounds) => {
    if (bounds && typeof bounds.x === 'number' && typeof bounds.y === 'number') {
      writeJson(boundsPath, { x: bounds.x, y: bounds.y });
    }
  });

  ipcMain.on('magicrabbit-widget-resize-height', (_event, height) => {
    if (!widgetWindow || widgetWindow.isDestroyed()) return;
    const clamped = Math.max(88, Math.min(520, Math.ceil(Number(height) || 140)));
    const b = widgetWindow.getBounds();
    if (Math.abs(b.height - clamped) >= 2) {
      widgetWindow.setBounds({ x: b.x, y: b.y, width: 340, height: clamped });
    }
  });

  ipcMain.on('magicrabbit-widget-focus-main', () => {
    const mainWin = getMainWindow();
    if (mainWin && !mainWin.isDestroyed()) {
      if (mainWin.isMinimized()) mainWin.restore();
      mainWin.show();
      mainWin.focus();
    }
  });

  ipcMain.on('magicrabbit-widget-hide', () => {
    setVisible(false);
  });

  ipcMain.handle('magicrabbit-widget-get-settings', () => settings);

  ipcMain.handle('magicrabbit-widget-save-settings', (_event, patch) => {
    if (patch && typeof patch.soundEnabled === 'boolean') {
      settings.soundEnabled = patch.soundEnabled;
    }
    if (patch && typeof patch.visible === 'boolean') {
      settings.visible = patch.visible;
    }
    writeJson(settingsPath, settings);
    if (widgetWindow && !widgetWindow.isDestroyed()) {
      widgetWindow.webContents.send('magicrabbit-widget-settings-updated', settings);
    }
    return settings;
  });

  return { create, setVisible, isVisible, dispose };
}

module.exports = { createDesktopWidget };
