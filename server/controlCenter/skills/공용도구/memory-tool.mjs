// 공용 기억 도구: 모든 AI가 같은 방식으로 읽고 쓰기 위한 명령줄 스크립트 (Node만 필요)
// 기존 줄은 고치거나 지우지 않고 덧붙이기만 합니다.
//
//   node memory-tool.mjs pending                         처리 안 한 원본 기록
//   node memory-tool.mjs records [개수]                  최근 원본 기록 (처리 여부 무관)
//   node memory-tool.mjs list                            저장된 기억 (교체된 것은 제외)
//   node memory-tool.mjs add <입력.json>                 새 기억 추가, upto가 있으면 처리 위치 갱신
//   node memory-tool.mjs note <기억id> <AI이름> <파일>   검토 주석 남기기
//   node memory-tool.mjs apply <입력.json>               사용자가 "수정해"라고 한 수정만 반영
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.CYBERRABBIT_CONTROL_DIR || 'D:\\OS 중앙통제실';
const DATA = path.join(BASE, '중앙 데이터베이스');
const RAW = path.join(DATA, '원본기록');
const MEMORY = path.join(DATA, '기억', 'memories.jsonl');
const META = path.join(DATA, '부가정보');
const EVENTS = path.join(META, 'events.jsonl');
const STATE = path.join(META, 'classifier-state.json');
const NOTES = path.join(DATA, '검토', '주석');
const TYPES = ['rule', 'fact', 'decision', 'lesson', 'failure', 'solution', 'state'];
const PROJECTS = ['os', 'diary', 'luvy', 'common', null];
const SECRETS = [
  /(?:api[_-]?key|token|secret|password|passwd|bot[_-]?token|app[_-]?token)\s*[:=]\s*["']?[A-Za-z0-9_\-:.]{8,}["']?/gi,
  /\b(?:sk|pk|ghp|gho|ghu|ghs|ghr|AIza)[A-Za-z0-9_\-]{12,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /Bearer\s+[A-Za-z0-9._\-]{12,}/gi,
  /\b\d{8,12}:[A-Za-z0-9_\-]{25,}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /(?:비밀번호|패스워드|암호)\s*[:=]\s*\S+/g,
];

const redact = (s) => SECRETS.reduce((acc, p) => acc.replace(p, '[REDACTED_CREDENTIAL]'), String(s));
const newId = (prefix) => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
const normalize = (s) => s.replace(/[\s.,!?'"]+/g, '').toLowerCase();
const now = () => new Date().toISOString();

function lines(file) {
  if (!fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, 'utf8').replace(/\n$/, '');
  if (!text) return [];
  return text.split('\n').map((l) => {
    try { return JSON.parse(l); } catch { return null; }
  });
}

function append(file, rows) {
  if (!rows.length) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, rows.map((r) => `${JSON.stringify(r)}\n`).join(''), 'utf8');
}

const readState = () =>
  fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : { processed: {} };
const rawFiles = () =>
  fs.existsSync(RAW) ? fs.readdirSync(RAW).filter((f) => f.endsWith('.jsonl')).sort() : [];
const allRecords = () => rawFiles().flatMap((f) => lines(path.join(RAW, f)).filter(Boolean));
const memories = () => lines(MEMORY).filter(Boolean);

function current() {
  const all = memories();
  const replaced = new Set(all.map((m) => m.replaces).filter(Boolean));
  return all.filter((m) => !replaced.has(m.id));
}

function fail(message) {
  console.error(`중단: ${message}`);
  process.exit(1);
}

function readInput(file) {
  if (!file) fail('입력 JSON 파일 경로가 필요합니다.');
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

function pending() {
  const state = readState();
  const records = [];
  const upto = {};
  let chars = 0;
  for (const file of rawFiles()) {
    const rows = lines(path.join(RAW, file));
    for (let i = state.processed[file] ?? 0; i < rows.length; i += 1) {
      if (records.length >= 20 || chars > 30000) break;
      upto[file] = i + 1;
      if (!rows[i]) continue;
      const text = rows[i].text.slice(0, 3000);
      chars += text.length;
      records.push({ ...rows[i], text });
    }
  }
  console.log(JSON.stringify({ upto, existingKeys: [...new Set(current().map((m) => m.key))], records }, null, 1));
}

function add(file) {
  const input = readInput(file);
  const byId = new Map(allRecords().map((r) => [r.id, r]));
  const existing = current();
  const added = [];
  const events = [];
  const skipped = [];
  for (const item of input.memories ?? []) {
    const text = redact(item.text ?? '').trim().slice(0, 500);
    const sources = (item.sources ?? []).filter((s) => byId.has(s));
    if (!text || !sources.length || !TYPES.includes(item.type)) {
      skipped.push(`형식·근거 부족: ${text.slice(0, 40)}`);
      continue;
    }
    const fromUser = sources.every((s) => ['instruction', 'decision'].includes(byId.get(s).kind));
    const type = item.type === 'rule' && !fromUser ? 'fact' : item.type;
    let project = PROJECTS.includes(item.project) ? item.project : null;
    if (project === 'common' && !fromUser) project = null;
    const all = [...existing, ...added];
    // 같은 문장이 같은 범위나 공통 기억에 이미 있으면 저장하지 않습니다.
    const sameScope = (m) => m.project === project || m.project === 'common' || project === null;
    if (all.some((m) => sameScope(m) && normalize(m.text) === normalize(text))) {
      skipped.push(`중복: ${text.slice(0, 40)}`);
      continue;
    }
    const entry = {
      id: newId('m'), at: now(), type, project,
      key: String(item.key ?? '').trim().slice(0, 80), text,
      authority: fromUser ? 'user' : 'ai',
      status: type === 'rule' ? 'pending_confirm' : 'unverified',
      sources, by: String(input.by ?? 'unknown'),
    };
    const clashes = entry.key && type !== 'state'
      ? all.filter((m) => m.project === project && m.key === entry.key && m.type !== 'state')
      : [];
    if (clashes.length) {
      events.push({ id: newId('x'), at: now(), type: 'conflict', memoryId: entry.id, with: clashes.map((m) => m.id) });
    }
    added.push(entry);
  }
  append(MEMORY, added);
  append(EVENTS, events);
  if (input.upto) {
    const state = readState();
    for (const [name, line] of Object.entries(input.upto)) {
      state.processed[name] = Math.max(state.processed[name] ?? 0, Number(line) || 0);
    }
    fs.mkdirSync(META, { recursive: true });
    fs.writeFileSync(STATE, JSON.stringify(state), 'utf8');
  }
  console.log(JSON.stringify({ added: added.length, conflicts: events.length, skipped }));
}

function note(memoryId, ai, file) {
  if (!memoryId || !ai || !file) fail('사용법: note <기억id> <AI이름> <내용파일>');
  if (!memories().some((m) => m.id === memoryId)) fail(`없는 기억 id: ${memoryId}`);
  fs.mkdirSync(NOTES, { recursive: true });
  const safe = ai.replace(/[^A-Za-z0-9가-힣_-]/g, '_').slice(0, 30);
  const stamp = now().replace(/[:.]/g, '-');
  const target = path.join(NOTES, `${memoryId}_${stamp}_${safe}.md`);
  const body = redact(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(target, `# ${memoryId} 주석\n- 작성: ${ai}\n- 시각: ${now()}\n\n${body}`, { encoding: 'utf8', flag: 'wx' });
  console.log(target);
}

function apply(file) {
  const input = readInput(file);
  if (!String(input.userSaid ?? '').trim()) fail('userSaid(사용자가 수정을 지시한 말)가 없으면 수정하지 않습니다.');
  const old = current().find((m) => m.id === input.id);
  if (!old) fail(`없거나 이미 교체된 기억 id: ${input.id}`);
  if (input.type && !TYPES.includes(input.type)) fail('알 수 없는 type');
  if (input.project !== undefined && !PROJECTS.includes(input.project)) fail('알 수 없는 project');
  const next = {
    ...old,
    id: newId('m'), at: now(), replaces: old.id,
    type: input.type ?? old.type,
    project: input.project !== undefined ? input.project : old.project,
    text: input.text ? redact(input.text).trim().slice(0, 500) : old.text,
    status: input.status ?? 'confirmed',
    by: String(input.by ?? 'unknown'),
  };
  append(MEMORY, [next]);
  append(EVENTS, [{
    id: newId('x'), at: now(), type: 'user_approved_change',
    memoryId: next.id, replaces: old.id, by: next.by, userSaid: redact(input.userSaid).slice(0, 500),
  }]);
  console.log(JSON.stringify({ id: next.id, replaces: old.id, status: next.status }));
}

const [command, ...args] = process.argv.slice(2);
if (!fs.existsSync(BASE)) fail(`중앙통제실 폴더가 없습니다: ${BASE}`);
if (command === 'pending') pending();
else if (command === 'records') console.log(JSON.stringify(allRecords().slice(-(Number(args[0]) || 30)), null, 1));
else if (command === 'list') console.log(JSON.stringify(current(), null, 1));
else if (command === 'add') add(args[0]);
else if (command === 'note') note(args[0], args[1], args[2]);
else if (command === 'apply') apply(args[0]);
else fail('명령: pending | records | list | add | note | apply');
