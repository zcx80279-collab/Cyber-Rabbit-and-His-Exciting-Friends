const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const {randomBytes} = require('node:crypto');

const AUTH_ERRORS = {
  'auth/unauthorized-domain': 'PC앱 로그인 주소(localhost)가 Firebase 허용 도메인에 없습니다. Firebase Authentication → Settings → Authorized domains에 localhost를 추가해야 합니다.',
  'auth/popup-blocked': '브라우저에서 로그인 팝업을 차단했습니다. 팝업을 허용한 뒤 다시 연결해 주세요.',
  'auth/popup-closed-by-user': 'Google 로그인 창이 닫혔습니다. 다시 연결해 주세요.',
  'auth/cancelled-popup-request': '이전 Google 로그인 팝업 요청과 충돌했습니다. 기존 인증 창을 닫은 뒤 다시 연결해 주세요.',
  'auth/network-request-failed': 'Google 로그인 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.',
  'auth/operation-not-allowed': 'Firebase 프로젝트에서 Google 로그인이 비활성화되어 있습니다. Firebase Authentication 설정을 확인해 주세요.',
  'auth/invalid-api-key': 'Firebase API 키 설정이 유효하지 않습니다. 앱 설정을 확인해 주세요.',
  'auth/missing-access-token': 'Google Drive 액세스 토큰을 받지 못했습니다. 권한 동의 화면에서 Google Drive 접근을 허용해 주세요.',
  'auth/internal-error': 'Google 인증 처리 중 내부 오류가 발생했습니다. 브라우저 확장 프로그램이나 네트워크 차단 여부를 확인한 뒤 다시 시도해 주세요.',
  'auth/web-storage-unsupported': '현재 브라우저 환경에서 Firebase 인증 실행이 제한되었습니다. 일반 Chrome 창에서 다시 시도해 주세요.',
  'auth/operation-not-supported-in-this-environment': '현재 브라우저 환경에서 Firebase 인증 실행이 제한되었습니다. 일반 Chrome 창에서 다시 시도해 주세요.',
};

function formatFailMessage(data) {
  const code = typeof data?.code === 'string' ? data.code.replace(/[\x00-\x1f\x7f]+/g, '').trim().slice(0, 80) : '';
  if (code && AUTH_ERRORS[code]) return AUTH_ERRORS[code];
  const detail = typeof data?.detail === 'string' ? data.detail.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 220) : '';
  const suffix = code && code !== 'unknown' ? ` [${code}]` : '';
  if (detail && detail !== code) {
    return `Google 로그인에 실패했습니다: ${detail}${suffix}`;
  }
  return `Google 로그인에 실패했습니다. 브라우저에 표시된 오류를 확인해 주세요.${suffix}`;
}

// This server exposes only a short-lived sign-in page, never the app or its data.
function createGoogleAuthService({openExternal, assetDirectory, timeoutMs = 180000}) {
  let active;
  function cancel() { active?.finish(new Error('Google 로그인을 취소했습니다.')); }

  async function signIn() {
    if (active) throw new Error('이미 브라우저에서 Google 로그인을 기다리고 있습니다.');
    const assets = new Map(await Promise.all([
      ['index.html', 'text/html; charset=utf-8'],
      ['client.js', 'text/javascript; charset=utf-8'],
      ['style.css', 'text/css; charset=utf-8'],
    ].map(async ([name, type]) => [name, {type, content: await fs.readFile(path.join(assetDirectory, name))}])));
    // Another request may have started while the static assets were loading.
    if (active) throw new Error('이미 브라우저에서 Google 로그인을 기다리고 있습니다.');
    const prefix = `/connect/${randomBytes(32).toString('hex')}/`;
    let resolveResult, rejectResult, timer, origin, finished = false;
    const result = new Promise((resolve, reject) => { resolveResult = resolve; rejectResult = reject; });
    // Attach immediately, including failures while opening the browser.
    result.catch(() => {});
    const server = http.createServer(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' https://apis.google.com; style-src 'self'; connect-src 'self' https://*.googleapis.com https://*.google.com https://*.firebaseapp.com; frame-src https://*.firebaseapp.com https://accounts.google.com; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
      function reply(status, body) { res.writeHead(status, {'Content-Type': 'text/plain; charset=utf-8'}); res.end(body); }
      if (finished || !origin || req.headers.host !== new URL(origin).host) return reply(404, 'Not found');
      let reqUrl;
      try { reqUrl = new URL(req.url, origin); } catch { return reply(404, 'Not found'); }
      if (!reqUrl.pathname.startsWith(prefix)) return reply(404, 'Not found');
      const name = reqUrl.pathname.slice(prefix.length);
      if (req.method === 'GET' && (name === '' || assets.has(name))) {
        const asset = assets.get(name || 'index.html');
        res.writeHead(200, {'Content-Type': asset.type});
        return res.end(asset.content);
      }
      if (req.method !== 'POST' || !['complete', 'cancel', 'fail'].includes(name)) return reply(404, 'Not found');
      if (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json') return reply(403, 'Forbidden');
      try {
        let body = '', size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 65536) { reply(413, 'Too large'); return; }
          body += chunk.toString('utf8');
        }
        if (finished) return reply(410, 'Expired');
        const data = JSON.parse(body);
        if (name === 'cancel') { reply(200, 'Canceled'); finish(new Error('Google 로그인을 취소했습니다.')); return; }
        if (name === 'fail') {
          reply(200, 'Received');
          finish(new Error(formatFailMessage(data)));
          return;
        }
        const validToken = value => typeof value === 'string' && value.length >= 20 && value.length <= 16384 && !/[\s\x00-\x1f\x7f]/.test(value);
        if (!validToken(data?.accessToken) || (data.idToken !== null && !validToken(data.idToken))) return reply(400, 'Invalid credential');
        reply(200, 'Connected');
        finish(null, {accessToken: data.accessToken, idToken: data.idToken});
      } catch { if (!res.headersSent) reply(400, 'Invalid request'); }
    });
    // Bound slow clients and keep the callback listener private to this computer.
    server.requestTimeout = 15000;
    server.headersTimeout = 10000;
    function finish(error, value) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (active?.server === server) active = null;
      server.close();
      server.closeIdleConnections();
      // Allow the small completion response to flush before tearing down sockets.
      const cleanup = setTimeout(() => server.closeAllConnections(), 250);
      cleanup.unref();
      if (error) rejectResult(error); else resolveResult(value);
    }
    active = {server, finish};
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      if (finished) { server.close(); return await result; }
      origin = `http://localhost:${server.address().port}`;
      timer = setTimeout(() => finish(new Error('Google 로그인 대기 시간이 지났습니다. 다시 연결해 주세요.')), timeoutMs);
      timer.unref();
      await openExternal(origin + prefix);
    } catch { finish(new Error('기본 브라우저를 열지 못했습니다. 다시 연결해 주세요.')); }
    return result;
  }
  return {signIn, cancel};
}

function registerGoogleAuthIPC({ipcMain, getWindow, origin, service}) {
  const trusted = event => {
    const win = getWindow();
    if (!win || win.isDestroyed() || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) return false;
    try { return new URL(event.senderFrame.url).origin === origin; } catch { return false; }
  };
  ipcMain.handle('magicrabbit-google-sign-in', async event => {
    if (!trusted(event)) return {ok: false, error: '허용되지 않은 로그인 요청입니다.'};
    try {
      const value = await service.signIn();
      const win = getWindow();
      if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
      return {ok: true, value};
    } catch (error) { return {ok: false, error: error.message}; }
  });
  ipcMain.handle('magicrabbit-google-cancel', event => {
    if (!trusted(event)) return false;
    service.cancel();
    return true;
  });
}

module.exports = {createGoogleAuthService, registerGoogleAuthIPC};
