const {execFile, spawn} = require('node:child_process');
const {promisify} = require('node:util');
const fs = require('node:fs');
const path = require('node:path');
const runFile = promisify(execFile);

const MAX_ZIP_FILE_BYTES = 50 * 1024 * 1024;

// 설치본에서는 __dirname 이 app.asar 안이므로 asarUnpack 으로 풀린 실제 파일을 가리켜야 한다.
const inputScriptPath = (directory = __dirname) =>
  path.join(directory, 'streamDeckInput.ps1').replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');

function createDesktopStreamDeck({ipcMain, shell, dialog, desktopCapturer, WebContentsView, getWindow, isAuthorized, platform = process.platform}) {
  const HIDDEN_BOUNDS = { x: -20000, y: 0, width: 1280, height: 800 };
  const streamWebViews = { main: null, left: null };
  const storedBounds = { main: null, left: null };
  const getSlot = (slot) => (slot === 'left' ? 'left' : 'main');
  // 영상(HTML) 전체화면 중에는 렌더러가 보낸 위치를 보관만 하고, 끝나면 되돌린다.
  let htmlFullScreen = false;
  let fullScreenSlot = 'main';
  let fullScreenTimer = null;
  let windowWasFullScreen = false;
  let viewVisible = true;

  const applyViewBounds = (win, bounds, slot = 'main') => {
    const s = getSlot(slot);
    storedBounds[s] = bounds;
    if (htmlFullScreen) {
      if (s === fullScreenSlot) windowWasFullScreen = Boolean(win?.isFullScreen?.());
      return;
    }
    if (s === 'main') {
      windowWasFullScreen = Boolean(win?.isFullScreen?.());
    }
    const view = streamWebViews[s];
    if (view) view.setBounds(viewVisible ? bounds : HIDDEN_BOUNDS);
  };

  const fillWindow = () => {
    const win = typeof getWindow === 'function' ? getWindow() : null;
    const view = streamWebViews[fullScreenSlot];
    if (!htmlFullScreen || !view || !win || win.isDestroyed()) return;
    const {width, height} = win.getContentBounds();
    if (width > 0 && height > 0) {
      view.setBounds({x:0, y:0, width, height});
    }
  };

  const handleWindowLeaveFullScreen = () => {
    if (!htmlFullScreen) return;
    const view = streamWebViews[fullScreenSlot];
    if (view?.webContents && !view.webContents.isDestroyed()) {
      void view.webContents.executeJavaScript('if (document.fullscreenElement) document.exitFullscreen().catch(() => {});').catch(() => {});
    }
    leaveHtmlFullScreen();
  };

  const enterHtmlFullScreen = (slot = 'main') => {
    const win = typeof getWindow === 'function' ? getWindow() : null;
    if (htmlFullScreen || !win || win.isDestroyed()) return;
    const s = getSlot(slot);
    const activeView = streamWebViews[s];
    if (!activeView) return;
    htmlFullScreen = true;
    fullScreenSlot = s;
    windowWasFullScreen = Boolean(win.isFullScreen?.());
    const otherSlot = s === 'main' ? 'left' : 'main';
    if (streamWebViews[otherSlot]) {
      try { streamWebViews[otherSlot].setBounds(HIDDEN_BOUNDS); } catch {}
    }
    try {
      if (typeof activeView.setBorderRadius === 'function') activeView.setBorderRadius(0);
      win.contentView.addChildView(activeView);
    } catch {}
    win.on('resize', fillWindow);
    win.on('enter-full-screen', fillWindow);
    win.on('leave-full-screen', handleWindowLeaveFullScreen);
    if (!win.isFullScreen()) win.setFullScreen(true);
    fillWindow();
    if (fullScreenTimer) clearTimeout(fullScreenTimer);
    fullScreenTimer = setTimeout(fillWindow, 60);
  };

  const leaveHtmlFullScreen = () => {
    if (!htmlFullScreen) return;
    htmlFullScreen = false;
    if (fullScreenTimer) {
      clearTimeout(fullScreenTimer);
      fullScreenTimer = null;
    }
    const win = typeof getWindow === 'function' ? getWindow() : null;
    if (win && !win.isDestroyed()) {
      win.removeListener('resize', fillWindow);
      win.removeListener('enter-full-screen', fillWindow);
      win.removeListener('leave-full-screen', handleWindowLeaveFullScreen);
      if (!windowWasFullScreen && win.isFullScreen()) win.setFullScreen(false);
    }
    for (const s of ['main', 'left']) {
      const view = streamWebViews[s];
      if (!view) continue;
      try {
        if (typeof view.setBorderRadius === 'function') view.setBorderRadius(14);
        if (storedBounds[s]) {
          view.setBounds(viewVisible ? storedBounds[s] : HIDDEN_BOUNDS);
        }
      } catch {}
    }
  };

  const sanitizeBounds = (raw) => {
    const x = Math.max(0, Math.round(Number(raw?.x) || 0));
    const y = Math.max(0, Math.round(Number(raw?.y) || 0));
    const width = Math.max(1, Math.round(Number(raw?.width) || 1));
    const height = Math.max(1, Math.round(Number(raw?.height) || 1));
    return { x, y, width, height };
  };

  const normalizeWebUrl = (raw) => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return 'https://www.youtube.com';
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProto);
    if (!['https:', 'http:'].includes(parsed.protocol)) {
      throw new Error('http 또는 https 주소만 열 수 있습니다.');
    }
    return parsed.href;
  };

  const destroyStreamWebView = (slot) => {
    const slots = slot ? [getSlot(slot)] : ['main', 'left'];
    for (const s of slots) {
      const view = streamWebViews[s];
      if (!view) continue;
      try {
        if (htmlFullScreen && s === fullScreenSlot) leaveHtmlFullScreen();
        const win = typeof getWindow === 'function' ? getWindow() : null;
        if (win && !win.isDestroyed() && win.contentView) {
          win.contentView.removeChildView(view);
        }
        if (view.webContents && !view.webContents.isDestroyed()) {
          view.webContents.close();
        }
      } catch {
        // ignore cleanup errors
      } finally {
        streamWebViews[s] = null;
        storedBounds[s] = null;
      }
    }
  };

  ipcMain.handle('magicrabbit-stream-webview-open', async (event, payload) => {
    if (!isAuthorized(event)) return {ok:false,error:'요청한 창을 확인할 수 없어요.'};
    if (!WebContentsView) return {ok:false,error:'웹 뷰어 기능을 사용할 수 없습니다.'};
    const win = typeof getWindow === 'function' ? getWindow() : null;
    if (!win || win.isDestroyed()) return {ok:false,error:'메인 창을 찾을 수 없습니다.'};
    try {
      const slot = getSlot(payload?.slot);
      const targetUrl = normalizeWebUrl(payload?.url);
      const bounds = sanitizeBounds(payload?.bounds);
      if (!streamWebViews[slot]) {
        const view = new WebContentsView({
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            webSecurity: true,
          },
        });
        view.setBackgroundColor('#070b18');
        try {
          if (typeof view.setBorderRadius === 'function') {
            view.setBorderRadius(14);
          }
        } catch {}
        view.webContents.setWindowOpenHandler(({ url }) => {
          try {
            const parsed = new URL(url);
            if (['https:', 'http:'].includes(parsed.protocol)) {
              void view.webContents.loadURL(parsed.href);
            }
          } catch {}
          return { action: 'deny' };
        });
        view.webContents.on('enter-html-full-screen', () => enterHtmlFullScreen(slot));
        view.webContents.on('leave-html-full-screen', leaveHtmlFullScreen);
        streamWebViews[slot] = view;
        win.contentView.addChildView(view);
        win.once('closed', () => destroyStreamWebView(slot));
      }
      applyViewBounds(win, bounds, slot);
      await streamWebViews[slot].webContents.loadURL(targetUrl);
      return {ok:true,value:{url:targetUrl}};
    } catch (error) {
      return {ok:false,error:error?.message || '웹 페이지를 열지 못했습니다.'};
    }
  });

  ipcMain.handle('magicrabbit-stream-webview-bounds', async (event, payload) => {
    if (!isAuthorized(event)) return {ok:false,error:'요청한 창을 확인할 수 없어요.'};
    const slot = getSlot(payload?.slot);
    const bounds = payload?.bounds || payload;
    if (!streamWebViews[slot]) return {ok:true,value:false};
    try {
      applyViewBounds(getWindow(), sanitizeBounds(bounds), slot);
      return {ok:true,value:true};
    } catch (error) {
      return {ok:false,error:error?.message || String(error)};
    }
  });

  ipcMain.handle('magicrabbit-stream-webview-nav', async (event, payload) => {
    if (!isAuthorized(event)) return {ok:false,error:'요청한 창을 확인할 수 없어요.'};
    const action = typeof payload === 'string' ? payload : payload?.action;
    const slot = getSlot(typeof payload === 'object' ? payload?.slot : 'main');
    const view = streamWebViews[slot];
    if (!view || view.webContents.isDestroyed()) return {ok:true,value:false};
    try {
      if (action === 'back' && view.webContents.canGoBack()) {
        view.webContents.goBack();
      } else if (action === 'reload') {
        view.webContents.reload();
      }
      return {ok:true,value:true};
    } catch (error) {
      return {ok:false,error:error?.message || String(error)};
    }
  });

  ipcMain.handle('magicrabbit-stream-webview-close', async (event, slot) => {
    if (!isAuthorized(event)) return {ok:false,error:'요청한 창을 확인할 수 없어요.'};
    destroyStreamWebView(slot);
    return {ok:true,value:true};
  });

  ipcMain.handle('magicrabbit-stream-webview-visible', async (event, visible) => {
    if (!isAuthorized(event)) return {ok:false,error:'요청한 창을 확인할 수 없어요.'};
    viewVisible = Boolean(visible);
    if (htmlFullScreen && viewVisible) {
      fillWindow();
      return {ok:true,value:true};
    }
    for (const s of ['main', 'left']) {
      const view = streamWebViews[s];
      if (!view) continue;
      try {
        view.setBounds(viewVisible ? (storedBounds[s] || HIDDEN_BOUNDS) : HIDDEN_BOUNDS);
      } catch {
        // ignore bounds errors
      }
    }
    return {ok:true,value:true};
  });
  ipcMain.handle('magicrabbit-deck-list-windows', async (event) => {
    if (!isAuthorized(event)) return {ok:false,error:'요청한 창을 확인할 수 없어요.'};
    if (!desktopCapturer) return {ok:false,error:'화면 캡처 기능을 사용할 수 없습니다.'};
    try {
      const sources = await desktopCapturer.getSources({
        types: ['window'],
        thumbnailSize: { width: 160, height: 90 },
        fetchWindowIcons: true,
      });
      const currentWin = typeof getWindow === 'function' ? getWindow() : null;
      const selfTitle = currentWin && !currentWin.isDestroyed() ? String(currentWin.getTitle() || '').trim() : '';
      const list = sources
        .filter((source) => {
          const name = String(source?.name || '').trim();
          if (!name) return false;
          if (selfTitle && name === selfTitle) return false;
          return true;
        })
        .map((source) => ({
          id: source.id,
          name: source.name,
          thumbnailDataUrl: source.thumbnail && !source.thumbnail.isEmpty() ? source.thumbnail.toDataURL() : '',
          appIconDataUrl: source.appIcon && !source.appIcon.isEmpty() ? source.appIcon.toDataURL() : '',
        }));
      return {ok:true,value:list};
    } catch (error) {
      return {ok:false,error:error?.message || '열려 있는 창 목록을 불러오지 못했습니다.'};
    }
  });
  ipcMain.handle('magicrabbit-deck-pick', async (event, kind) => {
    if (!isAuthorized(event)) return {ok:false,error:'요청한 창을 확인할 수 없어요.'};
    if (kind !== 'program' && kind !== 'file') return {ok:false,error:'지원하지 않는 선택 종류입니다.'};
    const result = await dialog.showOpenDialog(getWindow(), {properties:kind === 'file' ? ['openFile','openDirectory'] : ['openFile'], filters:kind === 'program' ? [{name:'실행 파일',extensions:['exe']}] : undefined});
    return {ok:true,value:result.canceled ? null : result.filePaths[0]};
  });
  ipcMain.handle('magicrabbit-deck-pick-zip', async (event) => {
    if (!isAuthorized(event)) return {ok:false,error:'요청한 창을 확인할 수 없어요.'};
    const result = await dialog.showOpenDialog(getWindow(), {
      title: '아이콘 패키지 ZIP 선택',
      properties: ['openFile'],
      filters: [{ name: 'ZIP 아이콘 패키지', extensions: ['zip'] }],
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { ok: true, value: null };
    }
    try {
      const filePath = result.filePaths[0];
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) {
        return { ok: false, error: '유효한 ZIP 파일이 아닙니다.' };
      }
      if (stat.size > MAX_ZIP_FILE_BYTES) {
        return { ok: false, error: 'ZIP 파일 크기는 50MB 이하만 지원합니다.' };
      }
      const data = fs.readFileSync(filePath);
      return {
        ok: true,
        value: {
          fileName: path.basename(filePath),
          base64: data.toString('base64'),
        },
      };
    } catch (error) {
      return { ok: false, error: error?.message || String(error) };
    }
  });
  ipcMain.handle('magicrabbit-deck-execute', async (event, action) => {
    if (!isAuthorized(event)) return {ok:false,error:'요청한 창을 확인할 수 없어요.'};
    if (platform !== 'win32') return {ok:false,error:'Windows에서만 실행할 수 있습니다.'};
    try {
      if (!action || !['keyboard','mouse','program','file','website','text','system'].includes(action.type) || !action.config || typeof action.config !== 'object') throw Error('잘못된 동작입니다.');
      const c = action.config;
      if (action.type === 'program') {
        const target = path.resolve(String(c.path || ''));
        if (!/\.exe$/i.test(target) || !fs.existsSync(target) || !fs.statSync(target).isFile()) throw Error('실행 파일(.exe)을 찾을 수 없습니다.');
        const cwd = c.cwd ? path.resolve(String(c.cwd)) : path.dirname(target);
        if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) throw Error('실행 경로를 찾을 수 없습니다.');
        const child = spawn(target, [], {cwd, detached:true, stdio:'ignore', windowsHide:false});
        await new Promise((resolve,reject) => {child.once('spawn',resolve); child.once('error',reject)});
        child.unref();
      } else if (action.type === 'file') {
        const target = path.resolve(String(c.target || ''));
        if (!fs.existsSync(target)) throw Error('파일 또는 폴더를 찾을 수 없습니다.');
        const error = await shell.openPath(target);
        if (error) throw Error(error);
      } else if (action.type === 'website') {
        const url = new URL(String(c.url || ''));
        if (!['https:','http:'].includes(url.protocol)) throw Error('http 또는 https 주소만 열 수 있습니다.');
        await shell.openExternal(url.href);
      } else {
        if (action.type === 'keyboard' && (!/^(press|down|up)$/.test(c.mode || 'press') || !/^[A-Za-z0-9+ ]{1,80}$/.test(c.keys || ''))) throw Error('키 입력값을 확인하세요.');
        if (action.type === 'mouse' && (!/^(left|right|double|scroll)$/.test(c.action) || (c.action === 'scroll' && (!/^(up|down)$/.test(c.direction) || !Number.isInteger(Number(c.amount)) || Number(c.amount)<1 || Number(c.amount)>100)))) throw Error('마우스 설정을 확인하세요.');
        if (action.type === 'text' && (typeof c.text !== 'string' || !c.text || c.text.length > 10000)) throw Error('텍스트를 1~10000자로 입력하세요.');
        if (action.type === 'system' && (!/^(volume-up|volume-down|set-volume|mute|unmute|play-pause|previous|next)$/.test(c.command) || (c.command === 'set-volume' && (!Number.isInteger(Number(c.volume)) || Number(c.volume) < 0 || Number(c.volume) > 100)))) throw Error('시스템 명령과 음량을 확인하세요.');
        const payload = Buffer.from(JSON.stringify({type:action.type,config:c})).toString('base64');
        await runFile('powershell.exe',['-NoProfile','-NonInteractive','-STA','-ExecutionPolicy','Bypass','-File',inputScriptPath(),'-Payload',payload],{windowsHide:true,timeout:15000,maxBuffer:1024*1024});
      }
      return {ok:true,value:true};
    } catch (error) {return {ok:false,error:error?.message || String(error)};}
  });
}
module.exports = {createDesktopStreamDeck, inputScriptPath};
