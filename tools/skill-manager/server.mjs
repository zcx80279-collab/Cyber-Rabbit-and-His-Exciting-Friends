import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from './sync.mjs';

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PORT = Number(process.env.SKILLS_PORT || 3100);

const send = (res, code, data) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
};
const readBody = (req) => new Promise((ok) => {
  let b = '';
  req.on('data', (c) => { b += c; if (b.length > 1e6) req.destroy(); });
  req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch { ok({}); } });
});

http.createServer(async (req, res) => {
  try {
    const host = req.headers.host || '';
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return send(res, 403, { error: 'forbidden' });
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    if (p === '/' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(PUB, 'index.html')));
    }
    if (p === '/api/skills' && req.method === 'GET') return send(res, 200, { skills: S.listSkills(), candidates: S.claudeCandidates() });
    if (p === '/api/skills' && req.method === 'POST') {
      const b = await readBody(req);
      S.saveSkill(b.name, b.description || '', b.body || '');
      return send(res, 200, { ok: true });
    }
    const m = p.match(/^\/api\/skills\/([^/]+)$/);
    if (m && req.method === 'DELETE') { S.deleteSkill(m[1]); return send(res, 200, { ok: true }); }
    if (p === '/api/import' && req.method === 'POST') { const b = await readBody(req); S.importFromClaude(b.name); return send(res, 200, { ok: true }); }
    if (p === '/api/sync/status') return send(res, 200, S.syncStatus());
    if (p === '/api/sync' && req.method === 'POST') return send(res, 200, { log: S.syncAll() });
    send(res, 404, { error: 'not found' });
  } catch (e) { send(res, 400, { error: String(e.message || e) }); }
}).listen(PORT, '127.0.0.1', () => console.log(`스킬 관리자: http://localhost:${PORT}`));
