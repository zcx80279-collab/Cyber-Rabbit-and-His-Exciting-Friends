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
];

const SCOPE_SUMMARY = 'drive.file (앱 전용 백업 파일 접근)';

function resolveDesktopOAuthConfig() {
  const clientId = String(
    process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID ||
      process.env.GOOGLE_DRIVE_CLIENT_ID ||
      process.env.VITE_GOOGLE_DRIVE_CLIENT_ID ||
      process.env.GOOGLE_OAUTH_CLIENT_ID ||
      ''
  ).trim();
  const clientSecret = String(
    process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_SECRET ||
      process.env.GOOGLE_OAUTH_CLIENT_SECRET ||
      ''
  ).trim();
  return {
    clientId,
    clientSecret,
    configured: clientId.length > 0 && !clientId.startsWith('MY_'),
  };
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderCallbackHtml({ title, subtitle, success }) {
  const accent = success ? '#00ff9d' : '#f87171';
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>CyberRabbit OS - Google 연동</title>
<style>
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
    background:#0d0718; color:#f4e9ff; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; padding:24px; }
  .card { max-width:440px; width:100%; border:1px solid ${accent}; border-radius:12px;
    background:#170d29; padding:28px 24px; box-shadow:0 0 28px rgba(168,78,245,0.28); text-align:center; }
  .tag { font:11px/1.2 monospace; letter-spacing:.12em; color:${accent}; margin-bottom:10px; }
  h1 { margin:0 0 10px; font-size:18px; color:#fff; }
  p { margin:0; font-size:13px; line-height:1.65; color:#cbb6e0; }
</style>
</head>
<body>
  <div class="card">
    <div class="tag">CYBERRABBIT OS // GOOGLE OAUTH</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(subtitle)}</p>
  </div>
</body>
</html>`;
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

function parseDriveApiError(status, bodyJson, fallbackText) {
  const reason = bodyJson?.error?.errors?.[0]?.reason || '';
  const apiMessage = bodyJson?.error?.message || fallbackText || '';
  if (status === 401) {
    return {
      tokenExpired: true,
      message: 'Google 인증 토큰이 만료되었거나 취소되었어요. 다시 연결해 주세요.',
    };
  }
  if (status === 403 && /accessNotConfigured|API has not been used/i.test(`${reason} ${apiMessage}`)) {
    return {
      tokenExpired: false,
      message: 'Google Cloud Console에서 Google Drive API가 활성화되어 있지 않아요.',
    };
  }
  if (status === 403) {
    return {
      tokenExpired: true,
      message: 'Google Drive 접근 권한(drive.file)이 부여되지 않았어요. 다시 로그인해 권한을 허용해 주세요.',
    };
  }
  return {
    tokenExpired: false,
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

function buildPublicSnapshot({ clientConfigured, status, account, driveAccess, lastError, needsReauth }) {
  return {
    platform: 'windows-electron',
    clientConfigured,
    status,
    account: account || null,
    driveAccess: driveAccess || null,
    lastError: lastError || null,
    needsReauth: Boolean(needsReauth),
    setupGuideHint: clientConfigured
      ? undefined
      : 'Windows 데스크톱 앱용 Google OAuth 클라이언트 ID(GOOGLE_DESKTOP_OAUTH_CLIENT_ID)가 설정되지 않았습니다.',
  };
}

function createDesktopGoogleAuth({ app, shell, ipcMain, safeStorage, net, getWindow, isAuthorized }) {
  const store = createEncryptedSessionStore(safeStorage, app.getPath('userData'));
  const fetchFn = (...args) => net.fetch(...args);

  let activeFlow = null;

  function focusMainWindow() {
    const win = getWindow?.();
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  }

  function cleanupActiveFlow() {
    if (!activeFlow) return;
    const flow = activeFlow;
    activeFlow = null;
    if (flow.timeoutId) clearTimeout(flow.timeoutId);
    try {
      flow.server.close();
      flow.server.closeAllConnections?.();
    } catch {}
  }

  async function refreshAccessTokenIfNeeded(sessionRecord) {
    const cfg = resolveDesktopOAuthConfig();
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

  async function getStatus({ verifyDrive = false } = {}) {
    const cfg = resolveDesktopOAuthConfig();
    if (!cfg.configured) {
      return buildPublicSnapshot({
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
        clientConfigured: true,
        status: 'connected',
        account: record.account,
        driveAccess: record.driveAccess || null,
        lastError: null,
        needsReauth: false,
      });
    }

    try {
      const refreshed = await refreshAccessTokenIfNeeded(record);
      if (refreshed.reauthRequired || !refreshed.accessToken) {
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
          clientConfigured: true,
          status: 'reauth-required',
          account: record.account,
          driveAccess: downgraded.driveAccess,
          lastError: msg,
          needsReauth: true,
        });
      }

      if (!verifyDrive) {
        return buildPublicSnapshot({
          clientConfigured: true,
          status: 'connected',
          account: refreshed.record.account,
          driveAccess: refreshed.record.driveAccess || null,
          lastError: null,
          needsReauth: false,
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
          clientConfigured: true,
          status: nextStatus,
          account: refreshed.record.account,
          driveAccess: nextDrive,
          lastError: verified.message,
          needsReauth: Boolean(verified.tokenExpired),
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
        clientConfigured: true,
        status: 'connected',
        account: nextRecord.account,
        driveAccess: nextRecord.driveAccess,
        lastError: null,
        needsReauth: false,
      });
    } catch (err) {
      return buildPublicSnapshot({
        clientConfigured: true,
        status: record.needsReauth ? 'reauth-required' : 'connected',
        account: record.account,
        driveAccess: record.driveAccess || null,
        lastError: err?.message || 'Google 연결 상태를 확인하지 못했어요.',
        needsReauth: Boolean(record.needsReauth),
      });
    }
  }

  async function signIn() {
    const cfg = resolveDesktopOAuthConfig();
    if (!cfg.configured) {
      return {
        ok: false,
        ...buildPublicSnapshot({
          clientConfigured: false,
          status: 'not-configured',
          account: null,
          driveAccess: null,
          lastError:
            'Windows 앱용 Google OAuth 클라이언트 ID(GOOGLE_DESKTOP_OAUTH_CLIENT_ID)가 설정되지 않았어요. Google Cloud Console 안내를 확인해 주세요.',
          needsReauth: false,
        }),
      };
    }

    if (!safeStorage.isEncryptionAvailable()) {
      const msg = 'Windows 암호화 저장소(DPAPI)를 사용할 수 없어 안전하게 Google 로그인을 유지할 수 없어요.';
      return {
        ok: false,
        ...buildPublicSnapshot({
          clientConfigured: true,
          status: 'error',
          account: null,
          driveAccess: null,
          lastError: msg,
          needsReauth: false,
        }),
      };
    }

    if (activeFlow) {
      activeFlow.finish({
        ok: false,
        canceled: true,
        ...buildPublicSnapshot({
          clientConfigured: true,
          status: 'disconnected',
          account: null,
          driveAccess: null,
          lastError: '이전 Google 로그인 요청이 취소되었어요.',
          needsReauth: false,
        }),
      });
    }

    const state = crypto.randomBytes(24).toString('base64url');
    const codeVerifier = crypto.randomBytes(48).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

    return new Promise((resolve) => {
      let settled = false;
      const finish = (payload) => {
        if (settled) return;
        settled = true;
        cleanupActiveFlow();
        focusMainWindow();
        resolve(payload);
      };

      const server = http.createServer(async (req, res) => {
        try {
          const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
          if (reqUrl.pathname !== '/oauth2/callback') {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Not found');
            return;
          }

          const returnedState = reqUrl.searchParams.get('state') || '';
          const errorParam = reqUrl.searchParams.get('error');
          const code = reqUrl.searchParams.get('code');

          if (!constantTimeEquals(returnedState, state)) {
            res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(
              renderCallbackHtml({
                title: '인증 상태 검증 실패',
                subtitle: '보안 상태 값이 일치하지 않아 로그인을 중단했습니다. 앱에서 다시 시도해 주세요.',
                success: false,
              })
            );
            finish({
              ok: false,
              ...(await getStatus({ verifyDrive: false })),
              lastError: '보안 상태(state) 검증에 실패해 로그인을 중단했어요.',
              status: 'error',
            });
            return;
          }

          if (errorParam) {
            const isCanceled = errorParam === 'access_denied';
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(
              renderCallbackHtml({
                title: isCanceled ? 'Google 로그인 취소됨' : 'Google 로그인 오류',
                subtitle: isCanceled
                  ? '사용자가 로그인 또는 권한 동의를 취소했습니다. 이 탭을 닫고 CyberRabbit OS로 돌아가세요.'
                  : `인증 중 오류가 발생했습니다 (${errorParam}). 이 탭을 닫고 앱에서 다시 시도해 주세요.`,
                success: false,
              })
            );
            const current = await getStatus({ verifyDrive: false });
            finish({
              ok: false,
              canceled: isCanceled,
              ...current,
              lastError: isCanceled
                ? 'Google 로그인이 취소되었어요.'
                : `Google 로그인 오류: ${errorParam}`,
            });
            return;
          }

          if (!code) {
            res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(
              renderCallbackHtml({
                title: '인증 코드 누락',
                subtitle: 'Google에서 인증 코드를 받지 못했습니다. 앱에서 다시 시도해 주세요.',
                success: false,
              })
            );
            const current = await getStatus({ verifyDrive: false });
            finish({
              ok: false,
              ...current,
              lastError: 'Google 인증 코드를 받지 못했어요.',
              status: 'error',
            });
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
            const errMsg =
              tokenJson?.error_description ||
              tokenJson?.error ||
              `토큰 교환 실패 (HTTP ${tokenRes.status})`;
            res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(
              renderCallbackHtml({
                title: 'Google 인증 완료 실패',
                subtitle: '토큰을 발급받지 못했습니다. 앱에서 오류 안내를 확인해 주세요.',
                success: false,
              })
            );
            const current = await getStatus({ verifyDrive: false });
            finish({
              ok: false,
              ...current,
              status: 'error',
              lastError: `Google 인증 토큰 발급 실패: ${errMsg}`,
            });
            return;
          }

          const verified = await verifyGoogleDriveWithAccessToken(fetchFn, tokenJson.access_token);
          if (!verified.ok) {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(
              renderCallbackHtml({
                title: 'Google Drive 권한 확인 필요',
                subtitle: '로그인은 완료되었지만 Drive 권한 확인에 실패했습니다. 앱에서 상세 안내를 확인해 주세요.',
                success: false,
              })
            );
            finish({
              ok: false,
              ...buildPublicSnapshot({
                clientConfigured: true,
                status: 'error',
                account: null,
                driveAccess: {
                  verified: false,
                  scopeSummary: SCOPE_SUMMARY,
                  error: verified.message,
                },
                lastError: verified.message,
                needsReauth: Boolean(verified.tokenExpired),
              }),
            });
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

          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            renderCallbackHtml({
              title: 'Google 계정 연결 완료',
              subtitle: `${verified.account.email || verified.account.displayName} 계정이 연결되었어요. 이 창을 닫고 CyberRabbit OS로 돌아가세요.`,
              success: true,
            })
          );

          finish({
            ok: true,
            ...buildPublicSnapshot({
              clientConfigured: true,
              status: 'connected',
              account: verified.account,
              driveAccess: verified.driveAccess,
              lastError: null,
              needsReauth: false,
            }),
          });
        } catch (err) {
          try {
            res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(
              renderCallbackHtml({
                title: '연결 처리 중 오류',
                subtitle: '창을 닫고 CyberRabbit OS에서 다시 시도해 주세요.',
                success: false,
              })
            );
          } catch {}
          finish({
            ok: false,
            ...buildPublicSnapshot({
              clientConfigured: true,
              status: 'error',
              account: null,
              driveAccess: null,
              lastError: err?.message || 'Google 로그인 처리 중 오류가 발생했어요.',
              needsReauth: false,
            }),
          });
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
          }),
        });
      });

      server.listen(0, '127.0.0.1', async () => {
        const addr = server.address();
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

        const timeoutId = setTimeout(async () => {
          const current = await getStatus({ verifyDrive: false });
          finish({
            ok: false,
            canceled: true,
            ...current,
            lastError: '로그인 대기 시간이 만료되어 취소되었어요. 다시 시도해 주세요.',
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

    const cfg = resolveDesktopOAuthConfig();
    return {
      ok: true,
      ...buildPublicSnapshot({
        clientConfigured: cfg.configured,
        status: cfg.configured ? 'disconnected' : 'not-configured',
        account: null,
        driveAccess: null,
        lastError: null,
        needsReauth: false,
      }),
    };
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

  ipcMain.handle('magicrabbit-google-auth-cancel', async (event) => {
    if (!isAuthorized(event)) return { ok: false, error: '요청한 창을 확인할 수 없어요.' };
    if (activeFlow) {
      const current = await getStatus({ verifyDrive: false });
      activeFlow.finish({
        ok: false,
        canceled: true,
        ...current,
        lastError: 'Google 로그인이 취소되었어요.',
      });
    }
    return { ok: true, value: { canceled: true } };
  });

  return {
    getStatus,
    signIn,
    disconnect,
    dispose: cleanupActiveFlow,
  };
}

module.exports = {
  createDesktopGoogleAuth,
  verifyGoogleDriveWithAccessToken,
  constantTimeEquals,
  resolveDesktopOAuthConfig,
};
