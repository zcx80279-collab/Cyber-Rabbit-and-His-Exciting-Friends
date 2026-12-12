// 내장 브라우저를 에이전트에게 도구로 열어 주는 작은 MCP 서버 (localhost 전용, 토큰 필요, 기본 꺼짐).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { normalizePolicy, applyPolicyPatch } = require('./browserCore.cjs');

const DEFAULT_PORT = 47833;
const DEFAULT_IDLE_MS = 30 * 60 * 1000;
const MAX_BODY_BYTES = 1024 * 1024;

function loadConfig(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      enabled: raw.enabled === true,
      port: Number.isInteger(raw.port) ? raw.port : DEFAULT_PORT,
      token: typeof raw.token === 'string' && raw.token.length >= 32 ? raw.token : randomBytes(24).toString('hex'),
      policy: normalizePolicy(raw.policy),
    };
  } catch {
    return { enabled: false, port: DEFAULT_PORT, token: randomBytes(24).toString('hex'), policy: normalizePolicy(null) };
  }
}

function saveConfig(file, config) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(config, null, 2), { mode: 0o600 });
}

function tokenMatches(header, token) {
  const match = /^Bearer\s+(.+)$/i.exec(String(header || ''));
  if (!match) return false;
  const a = Buffer.from(match[1].trim());
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

function isLocalHostHeader(host, port) {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

const text = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] });

async function buildMcpServer(api) {
  const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js');
  const { z } = await import('zod');
  const server = new McpServer({ name: 'cyber-rabbit-browser', version: '1.0.0' });
  const tabId = z.number().int().positive().optional().describe('대상 탭 번호. 생략하면 현재 탭');
  const guarded = (fn) => async (args) => {
    try { return await fn(args || {}); }
    catch (error) { return { isError: true, content: [{ type: 'text', text: `오류: ${error?.message || String(error)}` }] }; }
  };

  server.registerTool('browser_tabs', { description: '열려 있는 탭 목록과 현재 탭을 돌려준다.', inputSchema: {} },
    guarded(() => text(api.listTabs())));
  server.registerTool('browser_open_tab', { description: '새 탭을 열고 주소로 이동한다. 주소를 생략하면 노션 홈.', inputSchema: { url: z.string().optional() } },
    guarded(async ({ url }) => text(await api.openTab(url))));
  server.registerTool('browser_select_tab', { description: '탭을 현재 탭으로 바꾼다.', inputSchema: { tabId: z.number().int().positive() } },
    guarded(({ tabId: id }) => text(api.selectTab(id))));
  server.registerTool('browser_close_tab', { description: '탭을 닫는다.', inputSchema: { tabId: z.number().int().positive() } },
    guarded(({ tabId: id }) => text(api.closeTab(id))));
  server.registerTool('browser_navigate', {
    description: '주소로 이동하거나 뒤로/앞으로/새로고침 한다. url 또는 action 중 하나가 필요하다.',
    inputSchema: { url: z.string().optional(), action: z.enum(['back', 'forward', 'reload']).optional(), tabId },
  }, guarded(async (args) => text(await api.navigate(args))));
  server.registerTool('browser_snapshot', {
    description: '현재 화면의 조작 가능한 요소(번호 ref)와 화면 텍스트를 읽는다. click/type/upload 전에 먼저 실행한다.',
    inputSchema: { tabId },
  }, guarded(async ({ tabId: id }) => text((await api.snapshot({ tabId: id })).text)));
  server.registerTool('browser_click', {
    description: 'snapshot의 ref 번호 요소를 실제 마우스 클릭으로 누른다.',
    inputSchema: { ref: z.number().int().positive(), tabId },
  }, guarded(async (args) => text(await api.click(args))));
  server.registerTool('browser_type', {
    description: 'snapshot의 ref 요소에 글자를 입력한다. clear=true면 기존 내용을 지우고, submit=true면 Enter를 누른다.',
    inputSchema: { ref: z.number().int().positive(), text: z.string(), clear: z.boolean().optional(), submit: z.boolean().optional(), tabId },
  }, guarded(async (args) => text(await api.type(args))));
  server.registerTool('browser_press_key', {
    description: '키를 누른다. 예: Enter, Escape, Tab, Control+a, Shift+Tab, PageDown.',
    inputSchema: { key: z.string(), tabId },
  }, guarded(async (args) => text(await api.pressKey(args))));
  server.registerTool('browser_scroll', {
    description: '화면을 위/아래로 스크롤한다.',
    inputSchema: { direction: z.enum(['up', 'down']).optional(), amount: z.number().int().positive().optional(), tabId },
  }, guarded(async (args) => text(await api.scroll(args))));
  server.registerTool('browser_wait_for', {
    description: '화면에 글자가 나타날 때까지 기다린다(최대 60초).',
    inputSchema: { text: z.string(), timeoutMs: z.number().int().positive().optional(), tabId },
  }, guarded(async (args) => text(await api.waitForText(args))));
  server.registerTool('browser_screenshot', {
    description: '현재 탭 화면을 PNG로 캡처한다.',
    inputSchema: { tabId },
  }, guarded(async ({ tabId: id }) => {
    const shot = await api.screenshot({ tabId: id });
    return { content: [{ type: 'image', data: shot.base64, mimeType: shot.mimeType }] };
  }));
  server.registerTool('browser_upload_file', {
    description: '파일 입력창(input type=file)에 로컬 파일을 넣는다. ref를 생략하면 페이지의 첫 파일 입력창. 절대 경로만, 허용된 폴더(앱 저장 폴더, 사진, 문서, 다운로드, 바탕화면) 안의 파일만 가능.',
    inputSchema: { paths: z.array(z.string()).min(1).max(20), ref: z.number().int().positive().optional(), tabId },
  }, guarded(async (args) => text(await api.uploadFile(args))));
  return server;
}

function createBrowserMcp({ configFile, api, smoke = false, log = () => {}, idleMs = DEFAULT_IDLE_MS }) {
  let config = loadConfig(configFile);
  let httpServer = null;
  let lastError = '';
  let idleTimer = null;

  // 에이전트가 오래 안 쓰면 스스로 꺼서, 끄는 걸 잊어도 안전하게 한다.
  function resetIdle() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    if (!httpServer || !(idleMs > 0)) return;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      log('browser mcp: 사용이 없어 자동으로 껐습니다.');
      setEnabled(false).catch(() => {});
    }, idleMs);
    idleTimer.unref?.();
  }

  const info = () => ({
    enabled: config.enabled,
    running: Boolean(httpServer),
    url: `http://127.0.0.1:${config.port}/mcp`,
    token: config.token,
    error: lastError,
    idleMinutes: idleMs > 0 ? Math.round(idleMs / 60000) : 0,
    policy: config.policy,
  });

  async function handleRequest(req, res) {
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (!isLocalHostHeader(req.headers.host, config.port) || req.headers.origin) return send(403, { error: 'forbidden' });
    if (!tokenMatches(req.headers.authorization, config.token)) return send(401, { error: 'unauthorized' });
    resetIdle();
    if (new URL(req.url, 'http://localhost').pathname !== '/mcp') return send(404, { error: 'not found' });
    if (req.method !== 'POST') return send(405, { error: 'method not allowed' });
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) return send(413, { error: 'too large' });
      chunks.push(chunk);
    }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(400, { error: 'invalid json' }); }
    const { StreamableHTTPServerTransport } = await import('@modelcontextprotocol/sdk/server/streamableHttp.js');
    const server = await buildMcpServer(api);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => { transport.close().catch(() => {}); server.close().catch(() => {}); });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  }

  async function start() {
    if (smoke || httpServer) return info();
    lastError = '';
    await new Promise((resolve) => {
      const candidate = http.createServer((req, res) => {
        handleRequest(req, res).catch((error) => {
          log(`browser mcp request failed: ${error?.message || error}`);
          if (!res.headersSent) { res.writeHead(500); res.end(); }
        });
      });
      candidate.once('error', (error) => {
        lastError = error?.code === 'EADDRINUSE' ? `포트 ${config.port}이(가) 이미 사용 중입니다.` : String(error?.message || error);
        resolve();
      });
      candidate.listen(config.port, '127.0.0.1', () => { httpServer = candidate; resetIdle(); resolve(); });
    });
    return info();
  }

  async function stop() {
    const current = httpServer;
    httpServer = null;
    resetIdle();
    if (current) await new Promise((resolve) => { current.close(() => resolve()); current.closeAllConnections?.(); });
    return info();
  }

  async function setEnabled(enabled) {
    config = { ...config, enabled: Boolean(enabled) };
    saveConfig(configFile, config);
    if (config.enabled) await start(); else await stop();
    return info();
  }

  async function rotateToken() {
    config = { ...config, token: randomBytes(24).toString('hex') };
    saveConfig(configFile, config);
    return info();
  }

  const getPolicy = () => config.policy;

  function setPolicy(patch) {
    config = { ...config, policy: applyPolicyPatch(config.policy, patch) };
    saveConfig(configFile, config);
    return info();
  }

  return { info, start, stop, setEnabled, rotateToken, getPolicy, setPolicy, buildMcpServer: () => buildMcpServer(api) };
}

module.exports = { createBrowserMcp, tokenMatches, isLocalHostHeader, DEFAULT_PORT };
