const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const OWNER = 'zcx80279-collab';
const REPO = 'Cyber-Rabbit-and-His-Exciting-Friends';
const RELEASES = `https://github.com/${OWNER}/${REPO}/releases`;
const UPDATE_FEED = `https://raw.githubusercontent.com/${OWNER}/${REPO}/update-feeds/cyberrabbit-os/windows`;

function createCredentialStore(safeStorage, directory) {
  const filename = path.join(directory, 'private', 'github-update-connection.bin');
  return {
    read() {
      try {
        if (!safeStorage.isEncryptionAvailable()) return null;
        return safeStorage.decryptString(fs.readFileSync(filename)) || null;
      } catch { return null; }
    },
    write(token) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('암호화 저장을 사용할 수 없어요.');
      const encrypted = safeStorage.encryptString(token);
      fs.mkdirSync(path.dirname(filename), {recursive: true});
      const temp = filename + '.tmp';
      fs.writeFileSync(temp, encrypted, {mode: 0o600});
      fs.renameSync(temp, filename);
    },
    clear() { fs.rmSync(filename, {force: true}); },
  };
}

/** 바탕화면 알림창에 업데이트 소식을 올린다. (알림창이 없으면 아무 일도 하지 않는다) */
function postFeed(level, title, body) {
  try { globalThis.__cyberRabbitFeedPost?.({ level, source: '업데이트', title, body: body || '' }); } catch {}
}

function createDesktopUpdater({app, BrowserWindow, dialog, shell, ipcMain, safeStorage, net, session, NsisUpdater, getWindow}) {
  const credentials = createCredentialStore(safeStorage, app.getPath('userData'));
  let settingsWindow = null;
  let busy = false;
  let updater = null;
  let downloaded = false;
  const settingsUrl = pathToFileURL(path.join(__dirname, 'updater-settings.html')).href;
  const isSettingsSender = event => !!settingsWindow && event.sender === settingsWindow.webContents
    && event.senderFrame?.url === settingsUrl;
  const message = options => dialog.showMessageBox(getWindow(), options);

  function openSettings() {
    if (busy) return;
    if (settingsWindow && !settingsWindow.isDestroyed()) { settingsWindow.focus(); return; }
    settingsWindow = new BrowserWindow({
      parent: getWindow(), modal: true, width: 600, height: 650, resizable: false,
      title: '앱 업데이트 연결', backgroundColor: '#120c1c', autoHideMenuBar: true,
      webPreferences: {preload: path.join(__dirname, 'updater-preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true},
    });
    settingsWindow.setMenu(null);
    settingsWindow.webContents.on('will-navigate', event => event.preventDefault());
    settingsWindow.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
    settingsWindow.on('closed', () => { settingsWindow = null; });
    void settingsWindow.loadURL(settingsUrl);
  }

  ipcMain.handle('magicrabbit-update-save', async (event, token) => {
    if (!isSettingsSender(event)) throw new Error('요청한 창을 확인할 수 없어요.');
    if (busy) return {ok: false, error: '업데이트 작업이 끝난 뒤 다시 시도해 주세요.'};
    if (typeof token !== 'string' || !/^(github_pat_|ghp_)[A-Za-z0-9_]{10,480}$/.test(token)) {
      return {ok: false, error: 'GitHub에서 발급한 접근 토큰을 확인해 주세요.'};
    }
    try {
      const response = await net.fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases?per_page=1`, {
        headers: {Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json'},
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) return {ok: false, error: '저장소에 연결하지 못했어요. Magic-Rabbit의 Contents 읽기 권한과 토큰 만료일을 확인해 주세요.'};
      if (!settingsWindow || settingsWindow.isDestroyed()) return {ok: false, error: '연결 창이 닫혔어요. 다시 열어 주세요.'};
      credentials.write(token);
      updater = null;
      downloaded = false;
      setTimeout(() => { settingsWindow?.close(); void check(true); }, 200);
      return {ok: true};
    } catch { return {ok: false, error: '연결 정보를 저장하지 못했어요. 인터넷 연결과 Windows 암호화 저장 기능을 확인해 주세요.'}; }
  });
  ipcMain.handle('magicrabbit-update-disconnect', event => {
    if (!isSettingsSender(event)) throw new Error('요청한 창을 확인할 수 없어요.');
    if (busy) return {ok: false};
    credentials.clear(); updater = null; downloaded = false;
    return {ok: true};
  });
  ipcMain.handle('magicrabbit-update-open-guide', event => {
    if (!isSettingsSender(event)) throw new Error('요청한 창을 확인할 수 없어요.');
    return shell.openExternal('https://github.com/settings/personal-access-tokens/new');
  });

  async function installPrompt() {
    const result = await message({type: 'info', title: '업데이트 준비 완료', message: '새 버전을 설치할 준비가 됐어요.',
      detail: '작업 중인 내용을 저장한 뒤 설치해 주세요. 앱을 종료하고 업데이트합니다.',
      buttons: ['지금 설치', '나중에'], defaultId: 1, cancelId: 1});
    if (result.response === 0) {
      await session.defaultSession.cookies.flushStore();
      session.defaultSession.flushStorageData();
      updater.quitAndInstall(false, true);
    }
  }

  async function check(manual = false) {
    if (busy || !app.isPackaged) return;
    busy = true;
    try {
      if (downloaded) { if (manual) await installPrompt(); return; }
      if (!updater) {
        updater = new NsisUpdater({provider: 'generic', url: UPDATE_FEED});
        updater.autoDownload = false;
        updater.autoInstallOnAppQuit = false;
        updater.allowDowngrade = false;
        updater.allowPrerelease = true;
        updater.logger = null;
        // GitHub redirects downloads to signed asset URLs. Never forward credentials to another origin.
        updater.crossOriginHeaders = [];
        updater.on('error', () => {});
        updater.on('download-progress', progress => getWindow()?.setProgressBar(progress.percent / 100));
      }
      let available = false;
      const onAvailable = () => { available = true; };
      updater.once('update-available', onAvailable);
      let result;
      try { result = await updater.checkForUpdates(); }
      finally { updater.removeListener('update-available', onAvailable); }
      if (!available) {
        if (manual) {
          postFeed('info', '현재 최신 버전이에요', `버전 ${app.getVersion()}`);
          await message({type: 'info', message: `현재 최신 버전이에요. (${app.getVersion()})`});
        }
        return;
      }
      postFeed('info', `새 버전 ${result.updateInfo.version}이 있어요`, '업데이트 파일을 내려받을 수 있어요.');
      const answer = await message({type: 'info', title: '사이버토끼OS 업데이트', message: `새 버전 ${result.updateInfo.version}이 있어요.`,
        detail: '업데이트 파일을 내려받을까요? 작업 자료는 앱 전용 저장 공간에 유지됩니다.',
        buttons: ['업데이트 받기', '나중에'], defaultId: 1, cancelId: 1});
      if (answer.response !== 0) return;
      await updater.downloadUpdate();
      downloaded = true;
      postFeed('success', '업데이트를 내려받았어요', '설치할 준비가 됐어요. 작업을 저장한 뒤 설치해 주세요.');
      await installPrompt();
    } catch {
      // 오류 내용에는 주소나 인증 정보가 섞일 수 있어 알림창에는 일반 안내만 올린다.
      postFeed('error', '업데이트를 확인하거나 내려받지 못했어요', '인터넷 연결과 업데이트 연결 설정을 확인해 주세요.');
      if (manual) await message({type: 'warning', title: '업데이트 확인', message: '업데이트를 확인하거나 내려받지 못했어요.',
        detail: '인터넷 연결과 업데이트 연결 설정을 확인해 주세요. 아직 첫 자동 빌드가 끝나지 않았다면 잠시 후 다시 시도해 주세요.',
        buttons: ['확인', '배포 페이지 열기'], defaultId: 0, cancelId: 0}).then(answer => {
          if (answer.response === 1) return shell.openExternal(RELEASES);
        });
    } finally { busy = false; getWindow()?.setProgressBar(-1); }
  }

  return {check, openSettings, readToken: () => credentials.read(), start() { const timer = setTimeout(() => void check(false), 30000); timer.unref(); }};
}

module.exports = {createDesktopUpdater, createCredentialStore};
