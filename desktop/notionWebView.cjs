function createDesktopNotionWebView({
  ipcMain,
  shell,
  WebContentsView,
  getWindow,
  isAuthorized,
}) {
  let notionView = null;
  let currentUrl = '';
  let lastBounds = { x: 0, y: 0, width: 1, height: 1 };
  let isVisible = false;

  const sanitizeBounds = (raw) => {
    const x = Math.max(0, Math.round(Number(raw?.x) || 0));
    const y = Math.max(0, Math.round(Number(raw?.y) || 0));
    const width = Math.max(1, Math.round(Number(raw?.width) || 1));
    const height = Math.max(1, Math.round(Number(raw?.height) || 1));
    return { x, y, width, height };
  };

  const toChromeDesktopUserAgent = (rawUa) => {
    const base = String(rawUa || '');
    return base
      .replace(/\s*Electron\/[^\s]+/gi, '')
      .replace(/\s*magic-rabbit\/[^\s]+/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const isAuthOrNotionPopupUrl = (url) => {
    if (!url || url === 'about:blank') return true;
    try {
      const parsed = new URL(url);
      if (!['https:', 'http:'].includes(parsed.protocol)) return false;
      const host = parsed.hostname.toLowerCase();
      return (
        host === 'app.notion.com' ||
        host === 'notion.so' ||
        host === 'www.notion.so' ||
        host.endsWith('.notion.so') ||
        host.endsWith('.notion.com') ||
        host.endsWith('.notion.site') ||
        host === 'accounts.google.com' ||
        host.endsWith('.google.com') ||
        host === 'appleid.apple.com' ||
        host === 'login.microsoftonline.com' ||
        host === 'login.live.com'
      );
    } catch {
      return false;
    }
  };

  const normalizeNotionUrl = (raw) => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) throw new Error('노션 URL이 비어 있습니다.');
    const parsed = new URL(trimmed);
    if (!['https:', 'http:'].includes(parsed.protocol)) {
      throw new Error('지원하지 않는 URL 형식입니다.');
    }
    const host = parsed.hostname.toLowerCase();
    const allowed =
      host === 'app.notion.com' ||
      host === 'notion.so' ||
      host === 'www.notion.so' ||
      host.endsWith('.notion.site') ||
      host.endsWith('.notion.so') ||
      host.endsWith('.notion.com');
    if (!allowed) {
      throw new Error('노션 도메인(app.notion.com, notion.so, *.notion.site)만 표시할 수 있습니다.');
    }
    return parsed.toString();
  };

  const detachView = () => {
    const win = typeof getWindow === 'function' ? getWindow() : null;
    if (notionView && win && !win.isDestroyed()) {
      try {
        win.contentView.removeChildView(notionView);
      } catch {}
    }
    isVisible = false;
  };

  const attachView = () => {
    const win = typeof getWindow === 'function' ? getWindow() : null;
    if (!notionView || !win || win.isDestroyed()) return;
    try {
      if (!win.contentView.children.includes(notionView)) {
        win.contentView.addChildView(notionView);
      }
      notionView.setBounds(lastBounds);
      isVisible = true;
    } catch {}
  };

  const destroyNotionView = () => {
    detachView();
    if (notionView) {
      try {
        if (!notionView.webContents.isDestroyed()) {
          notionView.webContents.destroy();
        }
      } catch {}
      notionView = null;
      currentUrl = '';
    }
  };

  ipcMain.handle('magicrabbit-notion-webview-open', async (event, payload) => {
    if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    if (!WebContentsView) return { ok: false, error: '내장 노션 웹 뷰어를 사용할 수 없습니다.' };
    const win = typeof getWindow === 'function' ? getWindow() : null;
    if (!win || win.isDestroyed()) return { ok: false, error: '메인 창을 찾을 수 없습니다.' };

    try {
      const targetUrl = normalizeNotionUrl(payload?.url);
      lastBounds = sanitizeBounds(payload?.bounds);

      if (!notionView || notionView.webContents.isDestroyed()) {
        notionView = new WebContentsView({
          webPreferences: {
            partition: 'persist:notion-workspace',
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            webSecurity: true,
          },
        });
        notionView.setBackgroundColor('#12082b');

        // Use standard Chrome desktop User-Agent so Google/Apple/Notion OAuth does not block Electron
        const cleanUa = toChromeDesktopUserAgent(notionView.webContents.getUserAgent());
        if (cleanUa) {
          notionView.webContents.setUserAgent(cleanUa);
        }

        // Allow Notion / OAuth login popups inside a shared-session Electron popup window
        notionView.webContents.setWindowOpenHandler(({ url }) => {
          if (isAuthOrNotionPopupUrl(url)) {
            return {
              action: 'allow',
              overrideBrowserWindowOptions: {
                width: 520,
                height: 680,
                autoHideMenuBar: true,
                backgroundColor: '#12082b',
                webPreferences: {
                  partition: 'persist:notion-workspace',
                  sandbox: true,
                  contextIsolation: true,
                  nodeIntegration: false,
                  webSecurity: true,
                },
              },
            };
          }
          try {
            const parsed = new URL(url);
            if (['https:', 'http:'].includes(parsed.protocol)) {
              shell.openExternal(url).catch(() => {});
            }
          } catch {}
          return { action: 'deny' };
        });

        notionView.webContents.on('did-create-window', (childWin) => {
          try {
            if (cleanUa) {
              childWin.webContents.setUserAgent(cleanUa);
            }
            childWin.setMenuBarVisibility(false);
          } catch {}
        });
      }

      attachView();
      if (currentUrl !== targetUrl) {
        currentUrl = targetUrl;
        await notionView.webContents.loadURL(targetUrl);
      }

      return { ok: true, value: { url: targetUrl } };
    } catch (error) {
      return { ok: false, error: error?.message || String(error) };
    }
  });

  ipcMain.handle('magicrabbit-notion-webview-bounds', async (event, bounds) => {
    if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    lastBounds = sanitizeBounds(bounds);
    if (!notionView || notionView.webContents.isDestroyed()) return { ok: true, value: false };
    try {
      if (isVisible) {
        notionView.setBounds(lastBounds);
      }
      return { ok: true, value: true };
    } catch (error) {
      return { ok: false, error: error?.message || String(error) };
    }
  });

  ipcMain.handle('magicrabbit-notion-webview-visible', async (event, visible) => {
    if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    if (!notionView || notionView.webContents.isDestroyed()) return { ok: true, value: false };
    try {
      if (visible) {
        attachView();
      } else {
        detachView();
      }
      return { ok: true, value: isVisible };
    } catch (error) {
      return { ok: false, error: error?.message || String(error) };
    }
  });

  ipcMain.handle('magicrabbit-notion-webview-nav', async (event, action) => {
    if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    if (!notionView || notionView.webContents.isDestroyed()) return { ok: true, value: false };
    try {
      if (action === 'back' && notionView.webContents.canGoBack()) {
        notionView.webContents.goBack();
      } else if (action === 'forward' && notionView.webContents.canGoForward()) {
        notionView.webContents.goForward();
      } else if (action === 'reload') {
        notionView.webContents.reload();
      }
      return { ok: true, value: true };
    } catch (error) {
      return { ok: false, error: error?.message || String(error) };
    }
  });

  ipcMain.handle('magicrabbit-notion-webview-close', async (event) => {
    if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    destroyNotionView();
    return { ok: true, value: true };
  });

  return { destroyNotionView };
}

module.exports = { createDesktopNotionWebView };
