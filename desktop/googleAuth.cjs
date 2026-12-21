const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_DRIVE_ABOUT_ENDPOINT =
  'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink),storageQuota(limit,usage)';
const GOOGLE_DRIVE_FILES_CHECK_ENDPOINT =
  'https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id)';
const GOOGLE_USERINFO_ENDPOINT = 'https://www.googleapis.com/oauth2/v3/userinfo';

const GOOGLE_DRIVE_SCOPES = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.readonly',
];

const SCOPE_SUMMARY = 'drive.file (앱 전용 백업 파일), calendar.readonly (일정 보기)';
const CALLBACK_DRAIN_MS = 650;

const GOOGLE_DESKTOP_CLIENT_ID_PATTERN = /^\d+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i;

function normalizeConfigValue(raw) {
  return String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

function validateDesktopClientId(raw) {
  const normalized = normalizeConfigValue(raw);
  if (!normalized) {
    return {
      ok: false,
      error: 'Google OAuth 클라이언트 ID를 입력해 주세요.',
    };
  }
  if (/^GOCSPX-/i.test(normalized)) {
    return {
      ok: false,
      error:
        '클라이언트 보안 비밀번호(Client Secret)가 아니라 Google OAuth 클라이언트 ID(*.apps.googleusercontent.com)를 입력해 주세요.',
    };
  }
  if (/^MY_/i.test(normalized)) {
    return {
      ok: false,
      error: '예시 값이 아닌 실제 Google Cloud Console 데스크톱 OAuth 클라이언트 ID를 입력해 주세요.',
    };
  }
  if (!GOOGLE_DESKTOP_CLIENT_ID_PATTERN.test(normalized)) {
    return {
      ok: false,
      error:
        '올바른 Google OAuth 클라이언트 ID 형식이 아니에요. Google Cloud Console에서 발급된 "숫자-문자열.apps.googleusercontent.com" 값을 입력해 주세요.',
    };
  }
  return {
    ok: true,
    clientId: normalized,
  };
}

function getUserOAuthConfigPath(userDataDir) {
  if (!userDataDir) return '';
  return path.join(userDataDir, 'google-oauth-config.json');
}

function readClientIdFromJsonFile(configPath) {
  try {
    if (!configPath || !fs.existsSync(configPath)) return '';
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return normalizeConfigValue(
      parsed?.desktopClientId ||
        parsed?.GOOGLE_DESKTOP_OAUTH_CLIENT_ID ||
        parsed?.clientId ||
        ''
    );
  } catch {
    return '';
  }
}

function saveDesktopClientId(userDataDir, rawClientId) {
  if (!userDataDir) {
    return {
      ok: false,
      error: '앱 설정 저장 경로(userData)를 확인할 수 없어요.',
    };
  }
  const validated = validateDesktopClientId(rawClientId);
  if (!validated.ok) {
    return validated;
  }
  const configPath = getUserOAuthConfigPath(userDataDir);
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  const tempPath = `${configPath}.tmp`;
  // Store ONLY the public OAuth Client ID — never write Client Secret or tokens to this file.
  const payload = {
    desktopClientId: validated.clientId,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(tempPath, `${JSON.stringify(payload, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tempPath, configPath);
  return {
    ok: true,
    clientId: validated.clientId,
    configFilePath: configPath,
  };
}

function clearDesktopClientId(userDataDir) {
  const configPath = getUserOAuthConfigPath(userDataDir);
  if (!configPath) {
    return { ok: true, removed: false, configFilePath: '' };
  }
  const existed = fs.existsSync(configPath);
  try {
    fs.rmSync(configPath, { force: true });
  } catch (err) {
    return {
      ok: false,
      error: err?.message || '저장된 OAuth 클라이언트 ID 설정 파일을 삭제하지 못했어요.',
      configFilePath: configPath,
    };
  }
  return {
    ok: true,
    removed: existed,
    configFilePath: configPath,
  };
}

function readBundledOnlyDesktopClientId() {
  const candidates = [path.join(__dirname, 'google-oauth-config.json')];
  if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'google-oauth-config.json'));
  }
  for (const candidate of candidates) {
    const found = readClientIdFromJsonFile(candidate);
    if (found && !found.startsWith('MY_')) {
      return found;
    }
  }
  return '';
}

function readUserDesktopClientId(userDataDir) {
  const configPath = getUserOAuthConfigPath(userDataDir);
  const found = readClientIdFromJsonFile(configPath);
  if (found && !found.startsWith('MY_')) {
    return found;
  }
  return '';
}

function resolveDesktopOAuthConfig(userDataDir) {
  const envClientIdRaw = normalizeConfigValue(
    process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID ||
      process.env.GOOGLE_DRIVE_CLIENT_ID ||
      process.env.VITE_GOOGLE_DRIVE_CLIENT_ID ||
      process.env.GOOGLE_OAUTH_CLIENT_ID ||
      ''
  );
  const envClientId = envClientIdRaw && !envClientIdRaw.startsWith('MY_') ? envClientIdRaw : '';
  const userSavedClientId = readUserDesktopClientId(userDataDir);
  const bundledClientId = readBundledOnlyDesktopClientId();

  const clientId = envClientId || userSavedClientId || bundledClientId || '';
  const source = envClientId
    ? 'env'
    : userSavedClientId
    ? 'user-file'
    : bundledClientId
    ? 'bundled'
    : 'none';

  const clientSecret = normalizeConfigValue(
    process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_SECRET ||
      process.env.GOOGLE_OAUTH_CLIENT_SECRET ||
      ''
  );
  return {
    clientId,
    clientSecret,
    configured: clientId.length > 0 && !clientId.startsWith('MY_'),
    source,
    userSavedClientId,
    hasEnvClientIdOverride: Boolean(envClientId && userSavedClientId && envClientId !== userSavedClientId),
    configFilePath: getUserOAuthConfigPath(userDataDir),
  };
}

function isLikelyNetworkError(err) {
  if (!err) return false;
  const name = String(err?.name || '');
  const code = String(err?.code || err?.cause?.code || '');
  const message = String(err?.message || '');
  if (name === 'AbortError' || name === 'TimeoutError') return true;
  if (
    /^(ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_TIMED_OUT|ERR_CONNECTION_REFUSED)$/i.test(
      code
    )
  ) {
    return true;
  }
  return /fetch failed|network|timeout|timed out|socket hang up|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN/i.test(
    message
  );
}

function hasGrantedDriveFileScope(rawScope) {
  if (typeof rawScope !== 'string' || !rawScope.trim()) {
    return true;
  }
  const scopes = rawScope.trim().split(/\s+/);
  return (
    scopes.includes('https://www.googleapis.com/auth/drive.file') ||
    scopes.includes('https://www.googleapis.com/auth/drive')
  );
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderCallbackHtml({ title, subtitle, success, autoClose = true }) {
  const accent = success ? '#00ff9d' : '#f87171';
  const hint = success
    ? 'CyberRabbit OS 창으로 자동 전환되었습니다. 브라우저 정책으로 이 탭이 자동 종료되지 않은 경우 그대로 두거나 아래 버튼으로 닫아 주세요.'
    : 'CyberRabbit OS 창에서 자세한 안내를 확인해 주세요.';
  const closeScript = autoClose
    ? `<script>
  (function () {
    function tryClose() {
      try { window.open('', '_self'); } catch (e) {}
      try { window.close(); } catch (e) {}
    }
    setTimeout(tryClose, 220);
    setTimeout(tryClose, 900);
    var btn = document.getElementById('close-tab-btn');
    if (btn) btn.addEventListener('click', tryClose);
  })();
</script>`
    : '';

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>CyberRabbit OS - Google 연동</title>
<style>
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
    background:#0d0718; color:#f4e9ff; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; padding:24px; }
  .card { max-width:460px; width:100%; border:1px solid ${accent}; border-radius:12px;
    background:#170d29; padding:28px 24px; box-shadow:0 0 28px rgba(168,78,245,0.28); text-align:center; }
  .tag { font:11px/1.2 monospace; letter-spacing:.12em; color:${accent}; margin-bottom:10px; }
  h1 { margin:0 0 10px; font-size:18px; color:#fff; }
  p { margin:0 0 10px; font-size:13px; line-height:1.65; color:#cbb6e0; }
  .hint { font-size:11.5px; color:#9d83ba; margin-bottom:16px; }
  button { border:1px solid ${accent}; background:transparent; color:${accent}; border-radius:8px;
    padding:8px 18px; font-size:12px; font-weight:600; cursor:pointer; }
  button:hover { background:rgba(255,255,255,0.06); }
</style>
</head>
<body>
  <div class="card">
    <div class="tag">CYBERRABBIT OS // GOOGLE OAUTH</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(subtitle)}</p>
    <p class="hint">${escapeHtml(hint)}</p>
    <button id="close-tab-btn" type="button">이 탭 닫기</button>
  </div>
  ${closeScript}
</body>
</html>`;
}

function sendCallbackHtml(res, statusCode, htmlOptions) {
  const html = renderCallbackHtml(htmlOptions);
  return new Promise((resolve) => {
    try {
      res.writeHead(statusCode, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'Content-Security-Policy':
          "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
        Connection: 'close',
      });
      res.end(html, () => resolve());
    } catch {
      resolve();
    }
  });
}

function constantTimeEquals(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function createEncryptedSessionStore(safeStorage, userDataDir) {
  const filePath = path.join(userDataDir, 'private', 'google-auth-session.bin');
  return {
    read() {
      try {
        if (!safeStorage.isEncryptionAvailable()) return null;
        if (!fs.existsSync(filePath)) return null;
        const decrypted = safeStorage.decryptString(fs.readFileSync(filePath));
        const parsed = JSON.parse(decrypted);
        return parsed && typeof parsed === 'object' ? parsed : null;
      } catch {
        return null;
      }
    },
    write(record) {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('Windows OS 암호화 저장 기능(DPAPI)을 사용할 수 없어 인증 토큰을 저장하지 않았어요.');
      }
      const encrypted = safeStorage.encryptString(JSON.stringify(record));
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tempPath = filePath + '.tmp';
      fs.writeFileSync(tempPath, encrypted, { mode: 0o600 });
      fs.renameSync(tempPath, filePath);
    },
    clear() {
      try {
        fs.rmSync(filePath, { force: true });
      } catch {}
    },
  };
}

function parseTokenExchangeError(status, tokenJson) {
  const errCode = String(tokenJson?.error || '').trim();
  const errDesc = String(tokenJson?.error_description || '').trim();
  const combined = `${errCode} ${errDesc}`;

  if (/client_secret is missing/i.test(combined)) {
    return {
      errorCode: 'CLIENT_SECRET_REQUIRED',
      message:
        'Google 데스크톱 OAuth 토큰 교환에 클라이언트 보안 비밀번호가 필요합니다. 실행 환경 변수 GOOGLE_DESKTOP_OAUTH_CLIENT_SECRET 설정을 확인해 주세요.',
    };
  }
  if (errCode === 'invalid_client' || /unauthorized_client/i.test(combined)) {
    return {
      errorCode: 'AUTH_FAILED',
      message:
        'Google OAuth 클라이언트 설정이 일치하지 않습니다. GOOGLE_DESKTOP_OAUTH_CLIENT_ID(데스크톱 앱 유형) 및 보안 설정을 확인해 주세요.',
    };
  }
  if (errCode === 'redirect_uri_mismatch') {
    return {
      errorCode: 'AUTH_FAILED',
      message:
        '리디렉션 URI가 허용되지 않았습니다. Google Cloud Console에서 "데스크톱 앱" 유형 OAuth 클라이언트 ID를 사용하고 있는지 확인해 주세요.',
    };
  }
  if (errCode === 'invalid_grant') {
    return {
      errorCode: 'TOKEN_EXPIRED',
      message: '인증 코드가 만료되었거나 이미 사용되었습니다. 다시 로그인해 주세요.',
    };
  }
  return {
    errorCode: 'AUTH_FAILED',
    message: `Google 인증 토큰 발급 실패: ${errDesc || errCode || `HTTP ${status}`}`,
  };
}

function parseDriveApiError(status, bodyJson, fallbackText) {
  const reason = bodyJson?.error?.errors?.[0]?.reason || '';
  const apiMessage = bodyJson?.error?.message || fallbackText || '';
  if (status === 401) {
    return {
      tokenExpired: true,
      errorCode: 'TOKEN_EXPIRED',
      message: 'Google 인증 토큰이 만료되었거나 취소되었어요. 다시 연결해 주세요.',
    };
  }
  if (status === 403 && /accessNotConfigured|API has not been used/i.test(`${reason} ${apiMessage}`)) {
    return {
      tokenExpired: false,
      errorCode: 'AUTH_FAILED',
      message: 'Google Cloud Console에서 Google Drive API가 활성화되어 있지 않아요.',
    };
  }
  if (status === 403) {
    return {
      tokenExpired: true,
      errorCode: 'TOKEN_EXPIRED',
      message: 'Google Drive 접근 권한(drive.file)이 부여되지 않았어요. 다시 로그인해 권한을 허용해 주세요.',
    };
  }
  return {
    tokenExpired: false,
    errorCode: 'AUTH_FAILED',
    message: apiMessage || `Google Drive API 확인 중 오류가 발생했어요. (HTTP ${status})`,
  };
}

async function verifyGoogleDriveWithAccessToken(fetchFn, accessToken) {
  const aboutRes = await fetchFn(GOOGLE_DRIVE_ABOUT_ENDPOINT, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(15000),
  });
  if (!aboutRes.ok) {
    let errJson = null;
    try { errJson = await aboutRes.json(); } catch {}
    const parsed = parseDriveApiError(aboutRes.status, errJson, aboutRes.statusText);
    return { ok: false, ...parsed };
  }
  const about = await aboutRes.json();

  const filesRes = await fetchFn(GOOGLE_DRIVE_FILES_CHECK_ENDPOINT, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(15000),
  });
  if (!filesRes.ok) {
    let errJson = null;
    try { errJson = await filesRes.json(); } catch {}
    const parsed = parseDriveApiError(filesRes.status, errJson, filesRes.statusText);
    return { ok: false, ...parsed };
  }

  let userInfo = {};
  try {
    const uRes = await fetchFn(GOOGLE_USERINFO_ENDPOINT, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10000),
    });
    if (uRes.ok) userInfo = await uRes.json();
  } catch {}

  const email = String(userInfo?.email || about?.user?.emailAddress || '').trim();
  const displayName = String(
    userInfo?.name || about?.user?.displayName || email.split('@')[0] || 'Google 사용자'
  ).trim();
  const photoUrl = String(userInfo?.picture || about?.user?.photoLink || '').trim() || undefined;
  const limitNum = Number(about?.storageQuota?.limit);
  const usageNum = Number(about?.storageQuota?.usage);

  return {
    ok: true,
    account: {
      email,
      displayName,
      photoUrl,
    },
    driveAccess: {
      verified: true,
      verifiedAt: new Date().toISOString(),
      driveUserEmail: about?.user?.emailAddress || email || undefined,
      driveDisplayName: about?.user?.displayName || displayName || undefined,
      storageLimitBytes: Number.isFinite(limitNum) && limitNum > 0 ? limitNum : undefined,
      storageUsageBytes: Number.isFinite(usageNum) && usageNum >= 0 ? usageNum : undefined,
      scopeSummary: SCOPE_SUMMARY,
    },
  };
}

function buildPublicSnapshot({
  clientConfigured,
  status,
  account,
  driveAccess,
  lastError,
  needsReauth,
  errorCode,
  returnFailed,
  vaultToken,
  configuredClientId,
  clientIdSource,
  configFilePath,
  hasEnvClientIdOverride,
}) {
  return {
    platform: 'windows-electron',
    clientConfigured,
    status,
    account: account || null,
    driveAccess: driveAccess || null,
    lastError: lastError || null,
    needsReauth: Boolean(needsReauth),
    ...(configuredClientId ? { configuredClientId } : { configuredClientId: '' }),
    ...(clientIdSource ? { clientIdSource } : {}),
    ...(configFilePath ? { configFilePath } : {}),
    ...(hasEnvClientIdOverride ? { hasEnvClientIdOverride: true } : {}),
    ...(errorCode ? { errorCode } : {}),
    ...(returnFailed ? { returnFailed: true } : {}),
    ...(vaultToken && vaultToken.accessToken && Number.isFinite(vaultToken.expiresAt)
      ? {
          vaultToken: {
            accessToken: vaultToken.accessToken,
            expiresAt: vaultToken.expiresAt,
          },
        }
      : {}),
    setupGuideHint: clientConfigured
      ? undefined
      : 'Windows 데스크톱 앱용 Google OAuth 클라이언트 ID(GOOGLE_DESKTOP_OAUTH_CLIENT_ID)가 설정되지 않았습니다. 아래 입력란에 Google Cloud Console의 기존 "데스크톱 앱" OAuth 클라이언트 ID를 등록하면 앱 재시작·업데이트 후에도 유지됩니다.',
  };
}

function bringWindowToForeground(win, platform = process.platform) {
  if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return;
  try {
    if (typeof win.isMinimized === 'function' && win.isMinimized()) {
      win.restore?.();
    }
    if (typeof win.isVisible !== 'function' || !win.isVisible()) {
      win.show?.();
    }
    // Windows 10/11 LockSetForegroundWindow prevents plain focus() from raising Electron above Chrome/Edge.
    // A brief alwaysOnTop pulse reliably returns CyberRabbit OS to the front automatically.
    if (platform === 'win32' && typeof win.setAlwaysOnTop === 'function') {
      const wasAlwaysOnTop =
        typeof win.isAlwaysOnTop === 'function' ? Boolean(win.isAlwaysOnTop()) : false;
      win.setAlwaysOnTop(true, 'screen-saver');
      win.moveTop?.();
      win.focus?.();
      const timer = setTimeout(() => {
        try {
          if (typeof win.isDestroyed !== 'function' || !win.isDestroyed()) {
            win.setAlwaysOnTop(wasAlwaysOnTop);
            win.focus?.();
          }
        } catch {}
      }, 180);
      timer.unref?.();
    } else {
      win.moveTop?.();
      win.focus?.();
    }
  } catch {}
}

function createDesktopGoogleAuth({
  app,
  shell,
  ipcMain,
  safeStorage,
  net,
  getWindow,
  isAuthorized,
  platform = process.platform,
}) {
  const userDataDir = app.getPath('userData');
  const store = createEncryptedSessionStore(safeStorage, userDataDir);
  const fetchFn = (...args) => net.fetch(...args);

  let activeFlow = null;

  function focusMainWindow() {
    bringWindowToForeground(getWindow?.(), platform);
  }

  function broadcastPublicState(snapshot) {
    try {
      const win = getWindow?.();
      if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return;
      if (typeof win.webContents?.send !== 'function') return;
      const { vaultToken: _omit, ok: _omitOk, canceled: _omitCanceled, ...publicState } = snapshot || {};
      win.webContents.send('magicrabbit-google-auth-state-changed', publicState);
    } catch {}
  }

  function cleanupActiveFlow({ gracefulDrain = false } = {}) {
    if (!activeFlow) return;
    const flow = activeFlow;
    activeFlow = null;
    if (flow.timeoutId) clearTimeout(flow.timeoutId);
    try {
      flow.server.close();
      if (gracefulDrain) {
        const drainTimer = setTimeout(() => {
          try {
            flow.server.closeAllConnections?.();
          } catch {}
        }, CALLBACK_DRAIN_MS);
        drainTimer.unref?.();
      } else {
        flow.server.closeAllConnections?.();
      }
    } catch {}
  }

  async function refreshAccessTokenIfNeeded(sessionRecord) {
    const cfg = resolveDesktopOAuthConfig(userDataDir);
    if (!cfg.configured) {
      throw new Error('Windows Google OAuth 클라이언트 ID가 설정되어 있지 않아요.');
    }
    const now = Date.now();
    if (sessionRecord.accessToken && sessionRecord.expiresAt && sessionRecord.expiresAt - 60000 > now) {
      return {
        accessToken: sessionRecord.accessToken,
        record: sessionRecord,
      };
    }
    if (!sessionRecord.refreshToken) {
      return { accessToken: null, record: sessionRecord, reauthRequired: true };
    }

    const params = new URLSearchParams({
      client_id: cfg.clientId,
      grant_type: 'refresh_token',
      refresh_token: sessionRecord.refreshToken,
    });
    if (cfg.clientSecret) {
      params.set('client_secret', cfg.clientSecret);
    }

    const res = await fetchFn(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      signal: AbortSignal.timeout(15000),
    });

    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.access_token) {
      const isRevoked = body?.error === 'invalid_grant' || res.status === 400 || res.status === 401;
      return {
        accessToken: null,
        record: sessionRecord,
        reauthRequired: isRevoked,
        error: body?.error_description || body?.error || 'Google 액세스 토큰을 갱신하지 못했어요.',
      };
    }

    const updatedRecord = {
      ...sessionRecord,
      accessToken: body.access_token,
      refreshToken: body.refresh_token || sessionRecord.refreshToken,
      expiresAt: Date.now() + (Number(body.expires_in) || 3600) * 1000,
    };
    store.write(updatedRecord);
    return {
      accessToken: updatedRecord.accessToken,
      record: updatedRecord,
    };
  }

  function getConfigMetadata(cfg) {
    return {
      configuredClientId: cfg.configured ? cfg.clientId : '',
      clientIdSource: cfg.source,
      configFilePath: cfg.configFilePath || undefined,
      hasEnvClientIdOverride: Boolean(cfg.hasEnvClientIdOverride),
    };
  }

  async function getStatus({ verifyDrive = false } = {}) {
    const cfg = resolveDesktopOAuthConfig(userDataDir);
    const configMeta = getConfigMetadata(cfg);
    if (!cfg.configured) {
      return buildPublicSnapshot({
        ...configMeta,
        clientConfigured: false,
        status: 'not-configured',
        account: null,
        driveAccess: null,
        lastError: null,
        needsReauth: false,
      });
    }

    const record = store.read();
    if (!record || !record.account?.email) {
      return buildPublicSnapshot({
        ...configMeta,
        clientConfigured: true,
        status: 'disconnected',
        account: null,
        driveAccess: null,
        lastError: null,
        needsReauth: false,
      });
    }

    if (!verifyDrive && record.accessToken && record.expiresAt && record.expiresAt - 60000 > Date.now()) {
      return buildPublicSnapshot({
        ...configMeta,
        clientConfigured: true,
        status: 'connected',
        account: record.account,
        driveAccess: record.driveAccess || null,
        lastError: null,
        needsReauth: false,
        vaultToken: {
          accessToken: record.accessToken,
          expiresAt: record.expiresAt,
        },
      });
    }

    try {
      const refreshed = await refreshAccessTokenIfNeeded(record);
      if (refreshed.reauthRequired) {
        const msg = refreshed.error || 'Google 인증이 만료되었어요. 다시 로그인해 주세요.';
        const downgraded = {
          account: record.account,
          driveAccess: {
            verified: false,
            scopeSummary: SCOPE_SUMMARY,
            error: msg,
          },
          needsReauth: true,
        };
        store.write(downgraded);
        return buildPublicSnapshot({
          ...configMeta,
          clientConfigured: true,
          status: 'reauth-required',
          account: record.account,
          driveAccess: downgraded.driveAccess,
          lastError: msg,
          needsReauth: true,
          errorCode: 'TOKEN_EXPIRED',
        });
      }

      if (!refreshed.accessToken) {
        // Transient server/network failure during token refresh: preserve persisted refreshToken!
        const transientMsg =
          refreshed.error ||
          '일시적인 네트워크 또는 Google 인증 서버 오류로 액세스 토큰을 갱신하지 못했어요. 잠시 후 다시 시도해 주세요.';
        return buildPublicSnapshot({
          ...configMeta,
          clientConfigured: true,
          status: 'error',
          account: record.account,
          driveAccess: record.driveAccess || null,
          lastError: transientMsg,
          needsReauth: false,
          errorCode: 'NETWORK_ERROR',
        });
      }

      if (!verifyDrive) {
        return buildPublicSnapshot({
          ...configMeta,
          clientConfigured: true,
          status: 'connected',
          account: refreshed.record.account,
          driveAccess: refreshed.record.driveAccess || null,
          lastError: null,
          needsReauth: false,
          vaultToken: {
            accessToken: refreshed.accessToken,
            expiresAt: refreshed.record.expiresAt,
          },
        });
      }

      const verified = await verifyGoogleDriveWithAccessToken(fetchFn, refreshed.accessToken);
      if (!verified.ok) {
        const nextStatus = verified.tokenExpired ? 'reauth-required' : 'error';
        const nextDrive = {
          verified: false,
          scopeSummary: SCOPE_SUMMARY,
          error: verified.message,
        };
        if (verified.tokenExpired) {
          store.write({
            account: refreshed.record.account,
            driveAccess: nextDrive,
            needsReauth: true,
          });
        }
        return buildPublicSnapshot({
          ...configMeta,
          clientConfigured: true,
          status: nextStatus,
          account: refreshed.record.account,
          driveAccess: nextDrive,
          lastError: verified.message,
          needsReauth: Boolean(verified.tokenExpired),
          errorCode: verified.errorCode,
        });
      }

      const nextRecord = {
        ...refreshed.record,
        account: verified.account.email ? verified.account : refreshed.record.account,
        driveAccess: verified.driveAccess,
        needsReauth: false,
      };
      store.write(nextRecord);
      return buildPublicSnapshot({
        ...configMeta,
        clientConfigured: true,
        status: 'connected',
        account: nextRecord.account,
        driveAccess: nextRecord.driveAccess,
        lastError: null,
        needsReauth: false,
        vaultToken: {
          accessToken: nextRecord.accessToken,
          expiresAt: nextRecord.expiresAt,
        },
      });
    } catch (err) {
      return buildPublicSnapshot({
        ...configMeta,
        clientConfigured: true,
        status: record.needsReauth ? 'reauth-required' : 'connected',
        account: record.account,
        driveAccess: record.driveAccess || null,
        lastError: isLikelyNetworkError(err)
          ? '네트워크 연결을 확인하지 못해 Google 인증 상태를 갱신하지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.'
          : err?.message || 'Google 연결 상태를 확인하지 못했어요.',
        needsReauth: Boolean(record.needsReauth),
        errorCode: 'NETWORK_ERROR',
      });
    }
  }

  async function signIn() {
    const cfg = resolveDesktopOAuthConfig(userDataDir);
    const configMeta = getConfigMetadata(cfg);
    if (!cfg.configured) {
      return {
        ok: false,
        ...buildPublicSnapshot({
          ...configMeta,
          clientConfigured: false,
          status: 'not-configured',
          account: null,
          driveAccess: null,
          lastError:
            'Windows 앱용 Google OAuth 클라이언트 ID(GOOGLE_DESKTOP_OAUTH_CLIENT_ID)가 설정되지 않았어요. 아래 입력란에 기존 데스크톱 OAuth 클라이언트 ID를 등록해 주세요.',
          needsReauth: false,
          errorCode: 'AUTH_FAILED',
        }),
      };
    }

    if (!safeStorage.isEncryptionAvailable()) {
      const msg = 'Windows 암호화 저장소(DPAPI)를 사용할 수 없어 안전하게 Google 로그인을 유지할 수 없어요.';
      return {
        ok: false,
        ...buildPublicSnapshot({
          ...configMeta,
          clientConfigured: true,
          status: 'error',
          account: null,
          driveAccess: null,
          lastError: msg,
          needsReauth: false,
          errorCode: 'AUTH_FAILED',
        }),
      };
    }

    if (activeFlow) {
      activeFlow.finish(
        {
          ok: false,
          canceled: true,
          ...buildPublicSnapshot({
            clientConfigured: true,
            status: 'disconnected',
            account: null,
            driveAccess: null,
            lastError: '이전 Google 로그인 요청이 취소되었어요.',
            needsReauth: false,
            errorCode: 'CANCELED',
          }),
        },
        { gracefulDrain: false }
      );
    }

    const state = crypto.randomBytes(24).toString('base64url');
    const codeVerifier = crypto.randomBytes(48).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

    return new Promise((resolve) => {
      let settled = false;
      const finish = (payload, opts = {}) => {
        if (settled) return;
        settled = true;
        cleanupActiveFlow({ gracefulDrain: Boolean(opts.gracefulDrain) });
        focusMainWindow();
        resolve(payload);
      };

      const server = http.createServer(async (req, res) => {
        try {
          const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
          if (reqUrl.pathname !== '/oauth2/callback') {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' });
            res.end('Not found');
            return;
          }

          if (req.method !== 'GET') {
            res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' });
            res.end('Method not allowed');
            return;
          }

          const returnedState = reqUrl.searchParams.get('state') || '';
          const errorParam = reqUrl.searchParams.get('error');
          const code = reqUrl.searchParams.get('code');

          if (!constantTimeEquals(returnedState, state)) {
            await sendCallbackHtml(res, 400, {
              title: '인증 상태 검증 실패',
              subtitle: '보안 상태 값이 일치하지 않아 로그인을 중단했습니다. 앱에서 다시 시도해 주세요.',
              success: false,
            });
            finish(
              {
                ok: false,
                ...(await getStatus({ verifyDrive: false })),
                lastError: '보안 상태(state) 검증에 실패해 로그인을 중단했어요.',
                status: 'error',
                errorCode: 'AUTH_FAILED',
              },
              { gracefulDrain: true }
            );
            return;
          }

          // Immediately pull CyberRabbit OS back to the foreground as soon as valid OAuth callback arrives.
          focusMainWindow();

          if (errorParam) {
            const isCanceled = errorParam === 'access_denied';
            await sendCallbackHtml(res, 200, {
              title: isCanceled ? 'Google 로그인 취소됨' : 'Google 로그인 오류',
              subtitle: isCanceled
                ? '사용자가 로그인 또는 권한 동의를 취소했습니다.'
                : `인증 중 오류가 발생했습니다 (${errorParam}).`,
              success: false,
            });
            const current = await getStatus({ verifyDrive: false });
            finish(
              {
                ok: false,
                canceled: isCanceled,
                ...current,
                errorCode: isCanceled ? 'CANCELED' : 'AUTH_FAILED',
                lastError: isCanceled
                  ? 'Google 로그인이 취소되었어요.'
                  : `Google 로그인 오류: ${errorParam}`,
              },
              { gracefulDrain: true }
            );
            return;
          }

          if (!code) {
            await sendCallbackHtml(res, 400, {
              title: '인증 코드 누락',
              subtitle: 'Google에서 인증 코드를 받지 못했습니다. 앱에서 다시 시도해 주세요.',
              success: false,
            });
            const current = await getStatus({ verifyDrive: false });
            finish(
              {
                ok: false,
                ...current,
                lastError: 'Google 인증 코드를 받지 못했어요.',
                status: 'error',
                errorCode: 'AUTH_FAILED',
              },
              { gracefulDrain: true }
            );
            return;
          }

          const addr = server.address();
          const redirectUri = `http://127.0.0.1:${addr.port}/oauth2/callback`;
          const tokenParams = new URLSearchParams({
            code,
            client_id: cfg.clientId,
            redirect_uri: redirectUri,
            grant_type: 'authorization_code',
            code_verifier: codeVerifier,
          });
          if (cfg.clientSecret) {
            tokenParams.set('client_secret', cfg.clientSecret);
          }

          const tokenRes = await fetchFn(GOOGLE_TOKEN_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: tokenParams.toString(),
            signal: AbortSignal.timeout(15000),
          });
          const tokenJson = await tokenRes.json().catch(() => ({}));

          if (!tokenRes.ok || !tokenJson.access_token) {
            const parsedTokenErr = parseTokenExchangeError(tokenRes.status, tokenJson);
            await sendCallbackHtml(res, 400, {
              title: 'Google 인증 완료 실패',
              subtitle: '토큰을 발급받지 못했습니다. CyberRabbit OS 창에서 상세 안내를 확인해 주세요.',
              success: false,
            });
            const current = await getStatus({ verifyDrive: false });
            finish(
              {
                ok: false,
                ...current,
                status: 'error',
                errorCode: parsedTokenErr.errorCode,
                lastError: parsedTokenErr.message,
              },
              { gracefulDrain: true }
            );
            return;
          }

          if (!hasGrantedDriveFileScope(tokenJson.scope)) {
            const scopeMsg =
              'Google Drive 백업에 필요한 접근 권한(drive.file)이 허용되지 않았어요. 다시 로그인해 Google Drive 권한을 체크해 주세요.';
            await sendCallbackHtml(res, 200, {
              title: 'Google Drive 권한 허용 필요',
              subtitle: '백업 기능을 사용하려면 Google Drive 파일 접근 권한 동의가 필요합니다.',
              success: false,
            });
            finish(
              {
                ok: false,
                ...buildPublicSnapshot({
                  ...configMeta,
                  clientConfigured: true,
                  status: 'reauth-required',
                  account: null,
                  driveAccess: {
                    verified: false,
                    scopeSummary: SCOPE_SUMMARY,
                    error: scopeMsg,
                  },
                  lastError: scopeMsg,
                  needsReauth: true,
                  errorCode: 'AUTH_FAILED',
                }),
              },
              { gracefulDrain: true }
            );
            return;
          }

          const verified = await verifyGoogleDriveWithAccessToken(fetchFn, tokenJson.access_token);
          if (!verified.ok) {
            await sendCallbackHtml(res, 200, {
              title: 'Google Drive 권한 확인 필요',
              subtitle: '로그인은 완료되었지만 Drive 권한 확인에 실패했습니다. CyberRabbit OS에서 안내를 확인해 주세요.',
              success: false,
            });
            finish(
              {
                ok: false,
                ...buildPublicSnapshot({
                  ...configMeta,
                  clientConfigured: true,
                  status: verified.tokenExpired ? 'reauth-required' : 'error',
                  account: null,
                  driveAccess: {
                    verified: false,
                    scopeSummary: SCOPE_SUMMARY,
                    error: verified.message,
                  },
                  lastError: verified.message,
                  needsReauth: Boolean(verified.tokenExpired),
                  errorCode: verified.errorCode,
                }),
              },
              { gracefulDrain: true }
            );
            return;
          }

          const existing = store.read();
          const record = {
            accessToken: tokenJson.access_token,
            refreshToken: tokenJson.refresh_token || existing?.refreshToken || null,
            expiresAt: Date.now() + (Number(tokenJson.expires_in) || 3600) * 1000,
            scope: tokenJson.scope || GOOGLE_DRIVE_SCOPES.join(' '),
            account: verified.account,
            driveAccess: verified.driveAccess,
            needsReauth: false,
          };
          store.write(record);

          await sendCallbackHtml(res, 200, {
            title: 'Google 계정 연결 완료',
            subtitle: `${verified.account.email || verified.account.displayName} 계정이 연결되었습니다.`,
            success: true,
          });

          const successPayload = {
            ok: true,
            ...buildPublicSnapshot({
              ...configMeta,
              clientConfigured: true,
              status: 'connected',
              account: verified.account,
              driveAccess: verified.driveAccess,
              lastError: null,
              needsReauth: false,
              vaultToken: {
                accessToken: record.accessToken,
                expiresAt: record.expiresAt,
              },
            }),
          };
          broadcastPublicState(successPayload);
          finish(successPayload, { gracefulDrain: true });
        } catch (err) {
          const isNetErr = isLikelyNetworkError(err);
          const errorMessage = isNetErr
            ? '네트워크 오류로 Google 인증 서버에 연결하지 못했어요. 인터넷 연결과 방화벽 설정을 확인한 뒤 다시 시도해 주세요.'
            : err?.message || 'Google 로그인 처리 중 오류가 발생했어요.';
          await sendCallbackHtml(res, 500, {
            title: isNetErr ? '네트워크 연결 오류' : '연결 처리 중 오류',
            subtitle: isNetErr
              ? 'Google 인증 서버와 통신하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.'
              : 'CyberRabbit OS에서 다시 시도해 주세요.',
            success: false,
          });
          finish(
            {
              ok: false,
              ...buildPublicSnapshot({
                ...configMeta,
                clientConfigured: true,
                status: 'error',
                account: null,
                driveAccess: null,
                lastError: errorMessage,
                needsReauth: false,
                errorCode: isNetErr ? 'NETWORK_ERROR' : 'AUTH_FAILED',
              }),
            },
            { gracefulDrain: true }
          );
        }
      });

      server.on('error', (err) => {
        finish({
          ok: false,
          ...buildPublicSnapshot({
            clientConfigured: true,
            status: 'error',
            account: null,
            driveAccess: null,
            lastError: `로컬 OAuth 수신 포트를 열지 못했어요: ${err.message}`,
            needsReauth: false,
            errorCode: 'AUTH_FAILED',
          }),
        });
      });

      server.listen(0, '127.0.0.1', async () => {
        const addr = server.address();
        if (!addr || typeof addr === 'string' || !addr.port) {
          finish({
            ok: false,
            ...buildPublicSnapshot({
              clientConfigured: true,
              status: 'error',
              account: null,
              driveAccess: null,
              lastError: '로컬 OAuth 수신 포트를 확인하지 못했어요.',
              needsReauth: false,
              errorCode: 'AUTH_FAILED',
            }),
          });
          return;
        }
        const redirectUri = `http://127.0.0.1:${addr.port}/oauth2/callback`;
        const authUrl = new URL(GOOGLE_AUTH_ENDPOINT);
        authUrl.searchParams.set('client_id', cfg.clientId);
        authUrl.searchParams.set('redirect_uri', redirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', GOOGLE_DRIVE_SCOPES.join(' '));
        authUrl.searchParams.set('state', state);
        authUrl.searchParams.set('code_challenge', codeChallenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        authUrl.searchParams.set('access_type', 'offline');
        authUrl.searchParams.set('prompt', 'consent select_account');
        authUrl.searchParams.set('include_granted_scopes', 'true');

        if (authUrl.protocol !== 'https:' || authUrl.hostname !== 'accounts.google.com') {
          finish({
            ok: false,
            ...buildPublicSnapshot({
              clientConfigured: true,
              status: 'error',
              account: null,
              driveAccess: null,
              lastError: '유효하지 않은 Google 인증 URL이 생성되어 로그인을 중단했어요.',
              needsReauth: false,
              errorCode: 'AUTH_FAILED',
            }),
          });
          return;
        }

        const timeoutId = setTimeout(async () => {
          const current = await getStatus({ verifyDrive: false });
          finish({
            ok: false,
            canceled: true,
            returnFailed: true,
            ...current,
            errorCode: 'APP_RETURN_FAILED',
            lastError:
              '브라우저 인증 응답이 시간 내에 앱으로 돌아오지 않아 대기 상태를 종료했어요. 브라우저를 닫았거나 방화벽이 로컬 콜백을 차단했을 수 있어요.',
          });
        }, 3 * 60 * 1000);
        timeoutId.unref?.();

        activeFlow = { server, timeoutId, finish };

        try {
          await shell.openExternal(authUrl.toString());
        } catch (err) {
          finish({
            ok: false,
            ...buildPublicSnapshot({
              clientConfigured: true,
              status: 'error',
              account: null,
              driveAccess: null,
              lastError: `기본 브라우저를 열지 못했어요: ${err?.message || String(err)}`,
              needsReauth: false,
              errorCode: 'AUTH_FAILED',
            }),
          });
        }
      });
    });
  }

  async function disconnect() {
    cleanupActiveFlow();
    const record = store.read();
    const tokenToRevoke = record?.refreshToken || record?.accessToken;
    store.clear();

    if (tokenToRevoke) {
      try {
        await fetchFn(GOOGLE_REVOKE_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: tokenToRevoke }).toString(),
          signal: AbortSignal.timeout(8000),
        });
      } catch {
        // Best-effort token revocation; local session is already wiped
      }
    }

    const cfg = resolveDesktopOAuthConfig(userDataDir);
    const disconnectedPayload = {
      ok: true,
      ...buildPublicSnapshot({
        ...getConfigMetadata(cfg),
        clientConfigured: cfg.configured,
        status: cfg.configured ? 'disconnected' : 'not-configured',
        account: null,
        driveAccess: null,
        lastError: null,
        needsReauth: false,
      }),
    };
    broadcastPublicState(disconnectedPayload);
    return disconnectedPayload;
  }

  async function saveClientId(rawClientId) {
    const beforeCfg = resolveDesktopOAuthConfig(userDataDir);
    const saved = saveDesktopClientId(userDataDir, rawClientId);
    if (!saved.ok) {
      const current = await getStatus({ verifyDrive: false });
      return {
        ok: false,
        ...current,
        lastError: saved.error,
        errorCode: 'AUTH_FAILED',
      };
    }

    const afterCfg = resolveDesktopOAuthConfig(userDataDir);
    if (beforeCfg.clientId !== afterCfg.clientId) {
      cleanupActiveFlow({ gracefulDrain: false });
      store.clear();
    }

    const nextStatus = await getStatus({ verifyDrive: false });
    const payload = {
      ok: true,
      ...nextStatus,
    };
    broadcastPublicState(payload);
    return payload;
  }

  async function clearClientId() {
    const beforeCfg = resolveDesktopOAuthConfig(userDataDir);
    const cleared = clearDesktopClientId(userDataDir);
    if (!cleared.ok) {
      const current = await getStatus({ verifyDrive: false });
      return {
        ok: false,
        ...current,
        lastError: cleared.error,
        errorCode: 'AUTH_FAILED',
      };
    }

    const afterCfg = resolveDesktopOAuthConfig(userDataDir);
    if (beforeCfg.clientId !== afterCfg.clientId || !afterCfg.configured) {
      cleanupActiveFlow({ gracefulDrain: false });
      store.clear();
    }

    const nextStatus = await getStatus({ verifyDrive: false });
    const payload = {
      ok: true,
      ...nextStatus,
    };
    broadcastPublicState(payload);
    return payload;
  }

  ipcMain.handle('magicrabbit-google-auth-status', async (event, payload) => {
    if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    try {
      const value = await getStatus({ verifyDrive: Boolean(payload?.verifyDrive) });
      return { ok: true, value };
    } catch (err) {
      return { ok: false, error: err?.message || 'Google 연결 상태 확인에 실패했어요.' };
    }
  });

  ipcMain.handle('magicrabbit-google-auth-signin', async (event) => {
    if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    try {
      const value = await signIn();
      return { ok: true, value };
    } catch (err) {
      return { ok: false, error: err?.message || 'Google 로그인 중 오류가 발생했어요.' };
    }
  });

  ipcMain.handle('magicrabbit-google-auth-verify-drive', async (event) => {
    if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    try {
      const value = await getStatus({ verifyDrive: true });
      return {
        ok: true,
        value: {
          ok: value.status === 'connected' && Boolean(value.driveAccess?.verified),
          ...value,
        },
      };
    } catch (err) {
      return { ok: false, error: err?.message || 'Google Drive 권한 확인에 실패했어요.' };
    }
  });

  ipcMain.handle('magicrabbit-google-auth-disconnect', async (event) => {
    if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    try {
      const value = await disconnect();
      return { ok: true, value };
    } catch (err) {
      return { ok: false, error: err?.message || 'Google 연결 해제 중 오류가 발생했어요.' };
    }
  });

  ipcMain.handle('magicrabbit-google-auth-save-config', async (event, payload) => {
    if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    try {
      const value = await saveClientId(payload?.clientId);
      return { ok: true, value };
    } catch (err) {
      return { ok: false, error: err?.message || 'OAuth 클라이언트 ID 저장에 실패했어요.' };
    }
  });

  ipcMain.handle('magicrabbit-google-auth-clear-config', async (event) => {
    if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    try {
      const value = await clearClientId();
      return { ok: true, value };
    } catch (err) {
      return { ok: false, error: err?.message || 'OAuth 클라이언트 ID 초기화에 실패했어요.' };
    }
  });

  ipcMain.handle('magicrabbit-google-auth-cancel', async (event) => {
    if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    if (activeFlow) {
      const current = await getStatus({ verifyDrive: false });
      activeFlow.finish({
        ok: false,
        canceled: true,
        ...current,
        errorCode: 'CANCELED',
        lastError: 'Google 로그인이 취소되었어요.',
      });
    }
    return { ok: true, value: { canceled: true } };
  });

  return {
    getStatus,
    signIn,
    disconnect,
    saveClientId,
    clearClientId,
    dispose: () => cleanupActiveFlow({ gracefulDrain: false }),
  };
}

module.exports = {
  createDesktopGoogleAuth,
  verifyGoogleDriveWithAccessToken,
  constantTimeEquals,
  resolveDesktopOAuthConfig,
  validateDesktopClientId,
  saveDesktopClientId,
  clearDesktopClientId,
  bringWindowToForeground,
  renderCallbackHtml,
  parseTokenExchangeError,
};
