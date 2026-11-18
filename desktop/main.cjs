const { app, BrowserWindow, Menu, dialog, shell, session, ipcMain, safeStorage, net } = require('electron');
const { NsisUpdater } = require('electron-updater');
const { createDesktopUpdater } = require('./updater.cjs');
const {createBackupService, registerBackupIPC} = require('./backup.cjs');
const {createGoogleAuthService, registerGoogleAuthIPC} = require('./google-auth.cjs');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { randomBytes } = require('node:crypto');

const PORT = process.argv.some(arg => arg.startsWith('--smoke-test=')) ? 47832 : 47831;
const ORIGIN = `http://localhost:${PORT}`;
const smokeArg = process.argv.find(arg => arg.startsWith('--smoke-test='));
const smokeDir = smokeArg ? path.resolve(smokeArg.slice('--smoke-test='.length)) : null;
app.setName('Magic Rabbit');
app.setPath('userData', smokeDir || path.join(app.getPath('appData'), 'MagicRabbitOS'));
app.setAppUserModelId('com.chacha.magicrabbit');
let mainWindow;
let server;
let quitting = false;
let desktopUpdater;
let googleAuth;
let smokeDownloads = 0;

function isLocal(url) {
  try { return new URL(url).origin === ORIGIN; } catch { return false; }
}

function openExternal(url) {
  try {
    const protocol = new URL(url).protocol;
    if (['https:', 'http:', 'mailto:'].includes(protocol)) {
      void shell.openExternal(url).catch(() => {});
    }
  } catch {}
}

function installWindowRules(win) {
  win.webContents.on('will-navigate', (event, url) => {
    if (!isLocal(url)) { event.preventDefault(); openExternal(url); }
  });
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });
}

function makeMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: '앱', submenu: [
      { label: '다시 불러오기', accelerator: 'CmdOrCtrl+R', click: () => mainWindow?.reload() },
      { label: '전체 화면', accelerator: 'F11', click: () => mainWindow?.setFullScreen(!mainWindow.isFullScreen()) },
      { type: 'separator' },
      { label: '종료', accelerator: 'Alt+F4', click: () => app.quit() },
    ] },
    { label: '편집', submenu: [
      { role: 'undo', label: '실행 취소' }, { role: 'redo', label: '다시 실행' },
      { type: 'separator' }, { role: 'cut', label: '잘라내기' },
      { role: 'copy', label: '복사' }, { role: 'paste', label: '붙여넣기' },
      { role: 'selectAll', label: '전체 선택' },
    ] },
    { label: '보기', submenu: [
      { role: 'resetZoom', label: '기본 배율' }, { role: 'zoomIn', label: '확대' },
      { role: 'zoomOut', label: '축소' }, { role: 'toggleDevTools', label: '문제 확인 도구' },
    ] },
    { label: '업데이트', submenu: [
      { label: '새 버전 확인', click: () => void desktopUpdater.check(true) },
      { label: '업데이트 연결 설정…', click: () => desktopUpdater.openSettings() },
    ] },
    { label: '도움말', submenu: [
      { label: '앱 데이터 폴더', click: () => shell.openPath(app.getPath('userData')) },
      { label: 'Magic Rabbit 정보', click: () => dialog.showMessageBox(mainWindow, {
        type: 'info', title: 'Magic Rabbit', message: `사이버토끼OS PC앱 ${app.getVersion()}`,
        detail: 'F11: 전체 화면\nAlt: 메뉴 표시\n기존 웹 버전 자료는 환경설정의 백업/복원 기능으로 가져올 수 있어요.',
      }) },
    ] },
  ]));
}

async function smokeTest() {
  await new Promise(resolve => setTimeout(resolve, 6500));
  const report = await mainWindow.webContents.executeJavaScript(`(async () => {
    const video = document.querySelector('video');
    const bootVideo = video ? {error:video.error?.code || null, readyState:video.readyState, time:video.currentTime} : null;
    [...document.querySelectorAll('button')].find(button => button.textContent === '건너뛰기')?.click();
    await new Promise(resolve => setTimeout(resolve, 400));
    if (!document.querySelector('.cyber-settings-window')) {
      document.querySelector('[data-desktop-icon="desktop-icon-settings"]')?.click();
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    const saveControlsRestored = !!document.querySelector('.cyber-settings-window')
      && document.body.innerText.includes('즉시 저장') && document.body.innerText.includes('EXPORT')
      && document.body.innerText.includes('RESTORE_DATA');
    let nativeFolderSaved = false;
    let nativeDirectoryPreviouslyConnected = false;
    let nativeSaveError = null;
    try {
      nativeDirectoryPreviouslyConnected = !!(await window.cyberRabbitBackup.current());
      if (!nativeDirectoryPreviouslyConnected) {
        [...document.querySelectorAll('.cyber-settings-window button')].find(button => button.textContent.trim() === '저장 폴더 지정')?.click();
        for (let i = 0; i < 100 && !(await window.cyberRabbitBackup.current()); i++) await new Promise(resolve => setTimeout(resolve, 100));
      }
      const save = [...document.querySelectorAll('.cyber-settings-window button')].find(button => button.textContent.trim() === '즉시 저장');
      for (let i = 0; i < 50 && save?.disabled; i++) await new Promise(resolve => setTimeout(resolve, 100));
      save?.click();
      for (let i = 0; i < 150; i++) {
        const status = document.querySelector('.cyber-settings-notice')?.textContent || '';
        if (status.includes('수동 저장 완료') || status.includes('저장 실패')) break;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      const directory = await window.cyberRabbitBackup.current();
      const file = await window.cyberRabbitBackup.read(directory.id, 'siriana_main.json');
      const data = JSON.parse(file.content);
      nativeFolderSaved = Array.isArray(data.folders) && 'imageAssets' in data && 'zoneImages' in data;
    } catch (error) { nativeSaveError = error.message; }
    const previous = localStorage.getItem('magic-rabbit-desktop-smoke');
    localStorage.setItem('magic-rabbit-desktop-smoke', 'persisted');
    const previousSettings = await fetch('/api/gemini/settings').then(r => r.json());
    await fetch('/api/gemini/settings', {method:'DELETE'});
    const asset = await fetch('/assets/boot-poster.jpg');
    const review = await fetch('/api/gemini/review', {method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    const settingsSave = await fetch('/api/gemini/settings', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({apiKey:'desktop-smoke-test-not-a-real-key'})});
    const idbPrevious = await new Promise((resolve, reject) => {
      const request = indexedDB.open('magic-rabbit-desktop-smoke', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('checks');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result, tx = db.transaction('checks', 'readwrite'), store = tx.objectStore('checks');
        const read = store.get('persistence'); let oldValue = null;
        read.onsuccess = () => { oldValue = read.result || null; store.put('persisted', 'persistence'); };
        tx.oncomplete = () => { db.close(); resolve(oldValue); };
        tx.onerror = () => reject(tx.error);
      };
    });
    return {title:document.title, rootChildren:document.getElementById('root').childElementCount,
      text:document.body.innerText.slice(0,3000), assetStatus:asset.status, apiStatus:review.status,
      apiResponse:await review.json(), previous, idbPrevious, bootVideo, saveControlsRestored,
      nativeFolderSaved, nativeDirectoryPreviouslyConnected, nativeSaveError,
      settingsPreviouslyConfigured:previousSettings.configured, settingsSaveStatus:settingsSave.status,
      filePicker:typeof showSaveFilePicker,
      directoryPicker:typeof showDirectoryPicker, nodeAccess:typeof window.require,
      systemBrowserAuth:typeof window.cyberRabbitGoogle?.signIn === 'function' && typeof window.cyberRabbitGoogle?.cancel === 'function',
      isolated:!('process' in window), origin:location.origin};
  })()`);
  const blocked = await fetch(`${ORIGIN}/api/gemini/key/status`);
  report.unauthorizedStatus = blocked.status;
  report.updaterMenu = !!Menu.getApplicationMenu().items.find(item => item.label === '업데이트');
  report.credentialEncryptionAvailable = safeStorage.isEncryptionAvailable();
  report.downloadRequests = smokeDownloads;
  await session.defaultSession.cookies.flushStore();
  session.defaultSession.flushStorageData();
  fs.mkdirSync(smokeDir, { recursive: true });
  fs.writeFileSync(path.join(smokeDir, 'smoke-report.json'), JSON.stringify(report, null, 2));
  const image = await mainWindow.webContents.capturePage();
  fs.writeFileSync(path.join(smokeDir, 'desktop.png'), image.toPNG());
  const ok = report.rootChildren > 0 && report.assetStatus === 200 && report.apiStatus === 400
    && report.unauthorizedStatus === 403 && report.nodeAccess === 'undefined' && report.isolated
    && report.settingsSaveStatus === 200 && (!report.bootVideo || !report.bootVideo.error)
    && report.saveControlsRestored && report.updaterMenu && report.nativeFolderSaved && report.downloadRequests === 0 && report.systemBrowserAuth;
  app.exit(ok ? 0 : 1);
}

async function start() {
  process.env.NODE_ENV = 'production';
  process.env.CYBERRABBIT_DESKTOP = '1';
  process.env.CYBERRABBIT_PRIVATE_DIR = path.join(app.getPath('userData'), 'private');
  const token = randomBytes(32).toString('hex');
  const ses = session.defaultSession;
  if (smokeDir) ses.on('will-download', event => { smokeDownloads++; event.preventDefault(); });
  ses.webRequest.onBeforeSendHeaders({ urls: [`http://localhost:${PORT}/*`, `ws://localhost:${PORT}/*`] }, (details, callback) => {
    details.requestHeaders['X-Magic-Rabbit-Desktop'] = token;
    callback({ requestHeaders: details.requestHeaders });
  });
  const allowedPermissions = new Set(['fullscreen', 'clipboard-sanitized-write', 'fileSystem']);
  ses.setPermissionCheckHandler((contents, permission, origin) => !!contents && isLocal(origin) && allowedPermissions.has(permission));
  ses.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(isLocal(details.requestingUrl || contents.getURL()) && allowedPermissions.has(permission));
  });
  const { startServer } = await import(pathToFileURL(path.join(__dirname, '../desktop-build/server.mjs')).href);
  server = await startServer({ port: PORT, host: '127.0.0.1', distPath: path.join(__dirname, '../dist'), desktopToken: token });
  mainWindow = new BrowserWindow({
    title: '사이버토끼OS', width: 1440, height: 960, minWidth: 800, minHeight: 600,
    backgroundColor: '#050208', show: false, autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true,
      ...(smokeDir ? { offscreen: true, backgroundThrottling: false } : {}) },
  });
  installWindowRules(mainWindow);
  const backupService = createBackupService({userData: app.getPath('userData'), chooseDirectory: async () => {
    if (smokeDir) { const selected = path.join(smokeDir, 'selected-backups'); fs.mkdirSync(selected, {recursive: true}); return selected; }
    const result = await dialog.showOpenDialog(mainWindow, {title: '백업 저장 폴더 선택', properties: ['openDirectory', 'createDirectory']});
    return result.canceled ? null : result.filePaths[0] || null;
  }});
  registerBackupIPC({ipcMain, getWindow: () => mainWindow, origin: ORIGIN, service: backupService});
  googleAuth = createGoogleAuthService({openExternal: url => shell.openExternal(url), assetDirectory: path.join(__dirname, 'google-auth')});
  registerGoogleAuthIPC({ipcMain, getWindow: () => mainWindow, origin: ORIGIN, service: googleAuth});
  mainWindow.on('closed', () => googleAuth.cancel());
  mainWindow.webContents.on('did-start-navigation', (_event, _url, _inPlace, isMainFrame) => { if (isMainFrame) googleAuth.cancel(); });
  desktopUpdater = createDesktopUpdater({app, BrowserWindow, dialog, shell, ipcMain, safeStorage, net, session, NsisUpdater, getWindow: () => mainWindow});
  const isAuthorizedMainFrame = (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) {
      return false;
    }
    try { return new URL(event.senderFrame.url).origin === ORIGIN; } catch { return false; }
  };
  const isTrustedGitHubUrl = (raw) => {
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'https:' && (
        parsed.hostname === 'github.com' ||
        parsed.hostname === 'api.github.com' ||
        parsed.hostname.endsWith('.githubusercontent.com')
      );
    } catch { return false; }
  };
  ipcMain.on('magicrabbit-app-sync-info', (event) => {
    event.returnValue = isAuthorizedMainFrame(event)
      ? {platform: process.platform, version: app.getVersion()}
      : null;
  });
  ipcMain.handle('magicrabbit-app-check-release', async (event) => {
    if (!isAuthorizedMainFrame(event)) return {ok: false, error: '요청한 창을 확인할 수 없어요.'};
    try {
      const token = desktopUpdater?.readToken?.();
      const headers = {Accept: 'application/vnd.github+json', ...(token ? {Authorization: `Bearer ${token}`} : {})};
      let response = await net.fetch('https://api.github.com/repos/zcx80279-collab/Magic-Rabbit/releases/latest', {
        headers, signal: AbortSignal.timeout(12000),
      });
      let raw;
      if (response.status === 404) {
        const listRes = await net.fetch('https://api.github.com/repos/zcx80279-collab/Magic-Rabbit/releases?per_page=1', {
          headers, signal: AbortSignal.timeout(12000),
        });
        if (!listRes.ok) return {ok: false, error: `릴리스 정보를 불러오지 못했어요. (HTTP ${listRes.status})`};
        const list = await listRes.json();
        raw = Array.isArray(list) ? list.find(item => item && !item.draft) : null;
        if (!raw) return {ok: false, error: '아직 게시된 릴리스 버전이 없어요.'};
      } else if (!response.ok) {
        return {ok: false, error: `릴리스 정보를 불러오지 못했어요. (HTTP ${response.status})`};
      } else {
        raw = await response.json();
      }
      const tagName = String(raw?.tag_name || '').trim();
      const title = String(raw?.name || tagName || '').trim();
      const verMatch = (tagName.match(/(\d+)\.(\d+)(?:\.(\d+))?/) || title.match(/(\d+)\.(\d+)(?:\.(\d+))?/));
      const version = verMatch ? `${verMatch[1]}.${verMatch[2]}.${verMatch[3] || 0}` : tagName.replace(/^v/i, '').trim();
      const assets = Array.isArray(raw?.assets)
        ? raw.assets.filter(a => a && typeof a.name === 'string' && typeof a.browser_download_url === 'string').map(a => ({
            name: a.name, browserDownloadUrl: a.browser_download_url, apiUrl: String(a.url || ''),
            size: Number(a.size) || 0, contentType: String(a.content_type || ''),
          }))
        : [];
      return {
        ok: true,
        value: {
          version, tagName, title: title || `v${version}`, notes: String(raw?.body || '').trim(),
          htmlUrl: String(raw?.html_url || 'https://github.com/zcx80279-collab/Magic-Rabbit/releases'),
          publishedAt: String(raw?.published_at || ''), assets,
        },
      };
    } catch (err) {
      return {ok: false, error: err?.message || '릴리스 정보를 확인하지 못했어요.'};
    }
  });
  ipcMain.handle('magicrabbit-app-download-exe', async (event, payload) => {
    if (!isAuthorizedMainFrame(event)) return {ok: false, error: '요청한 창을 확인할 수 없어요.'};
    const safeName = path.basename(String(payload?.fileName || '')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    if (!/\.exe$/i.test(safeName)) return {ok: false, error: '유효한 .exe 설치 파일이 아니에요.'};
    const token = desktopUpdater?.readToken?.();
    const useApi = Boolean(token && payload?.apiAssetUrl && isTrustedGitHubUrl(payload.apiAssetUrl));
    const startUrl = useApi ? payload.apiAssetUrl : payload?.downloadUrl;
    if (!isTrustedGitHubUrl(startUrl)) return {ok: false, error: '신뢰할 수 있는 GitHub 릴리스 주소가 아니에요.'};
    try {
      let response;
      if (useApi) {
        response = await net.fetch(startUrl, {
          headers: {Authorization: `Bearer ${token}`, Accept: 'application/octet-stream'},
          redirect: 'manual',
          signal: AbortSignal.timeout(30000),
        });
        if (response.status >= 300 && response.status < 400) {
          const redirectedUrl = response.headers.get('location') || '';
          if (!isTrustedGitHubUrl(redirectedUrl)) return {ok: false, error: '리다이렉트 주소를 확인할 수 없어요.'};
          response = await net.fetch(redirectedUrl, {signal: AbortSignal.timeout(120000)});
        }
      } else {
        response = await net.fetch(startUrl, {signal: AbortSignal.timeout(120000)});
      }
      if (!response.ok || !response.body) return {ok: false, error: `설치 파일을 받지 못했어요. (HTTP ${response.status})`};
      const total = Number(response.headers.get('content-length')) || 0;
      const downloadsDir = app.getPath('downloads');
      const destPath = path.join(downloadsDir, safeName);
      const tempPath = destPath + '.tmp';
      const reader = response.body.getReader();
      const stream = fs.createWriteStream(tempPath);
      let received = 0;
      try {
        while (true) {
          const {done, value} = await reader.read();
          if (done) break;
          received += value.byteLength;
          if (!stream.write(value)) await new Promise(resolve => stream.once('drain', resolve));
          if (total > 0 && mainWindow && !mainWindow.isDestroyed()) {
            const percent = Math.min(100, Math.round((received / total) * 100));
            mainWindow.webContents.send('magicrabbit-desktop-update-progress', {percent});
          }
        }
        await new Promise((resolve, reject) => { stream.on('finish', resolve); stream.on('error', reject); stream.end(); });
        fs.renameSync(tempPath, destPath);
      } catch (err) {
        stream.destroy();
        fs.rmSync(tempPath, {force: true});
        throw err;
      }
      const openErr = await shell.openPath(destPath);
      return {ok: true, value: {filePath: destPath, launched: !openErr}};
    } catch (err) {
      return {ok: false, error: err?.message || '설치 파일 다운로드 중 오류가 발생했어요.'};
    }
  });
  makeMenu();
  mainWindow.once('ready-to-show', () => { if (!smokeDir) { mainWindow.maximize(); mainWindow.show(); } });
  mainWindow.webContents.on('render-process-gone', () => {
    if (!quitting) void dialog.showMessageBox({ type: 'error', message: '화면을 불러오는 중 문제가 생겼어요. 앱을 다시 실행해 주세요.' });
  });
  await mainWindow.loadURL(ORIGIN);
  if (smokeDir) await smokeTest();
  else desktopUpdater.start();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); }
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { quitting = true; googleAuth?.cancel(); server?.close(); server?.closeAllConnections(); });
  app.whenReady().then(start).catch(error => {
    if (smokeDir) {
      fs.mkdirSync(smokeDir, { recursive: true });
      fs.writeFileSync(path.join(smokeDir, 'startup-error.txt'), String(error.stack || error));
    } else {
      dialog.showErrorBox('사이버토끼OS 실행 오류', error.code === 'EADDRINUSE'
        ? '앱에서 사용하는 포트가 이미 사용 중이에요. 열려 있는 사이버토끼OS를 종료한 뒤 다시 실행해 주세요.'
        : `앱을 시작하지 못했어요.\n${error.message}`);
    }
    app.exit(1);
  });
}
