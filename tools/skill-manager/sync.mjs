import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SKILLS_DIR = path.join(ROOT, 'skills');
export const NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const START = '<!-- SKILLS:START -->';
const END = '<!-- SKILLS:END -->';

export const TARGETS = {
  claude: { label: 'Claude', dir: path.join(os.homedir(), '.claude', 'skills') },
  antigravity: { label: 'Antigravity', dir: path.join(ROOT, '.agent', 'skills') },
  codex: { label: 'Codex/GPT', file: path.join(ROOT, 'AGENTS.md') },
  gemini: { label: 'Gemini/Tosuni', file: path.join(ROOT, 'GEMINI.md') },
};

export function parse(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const meta = {};
  let body = text;
  if (m) {
    body = m[2];
    for (const line of m[1].split(/\r?\n/)) {
      const i = line.indexOf(':');
      if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return { description: meta.description || '', body };
}

export function serialize(name, description, body) {
  const desc = String(description).replace(/\r?\n/g, ' ').trim();
  return `---\nname: ${name}\ndescription: ${desc}\n---\n\n${body.replace(/^\s+/, '')}`;
}

export function listSkills() {
  if (!fs.existsSync(SKILLS_DIR)) return [];
  return fs.readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && NAME_RE.test(d.name) && fs.existsSync(path.join(SKILLS_DIR, d.name, 'SKILL.md')))
    .map((d) => getSkill(d.name));
}

export function getSkill(name) {
  const raw = fs.readFileSync(path.join(SKILLS_DIR, name, 'SKILL.md'), 'utf8');
  return { name, ...parse(raw) };
}

export function saveSkill(name, description, body) {
  if (!NAME_RE.test(name)) throw new Error('이름은 영문 소문자/숫자/하이픈만 가능합니다');
  const dir = path.join(SKILLS_DIR, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), serialize(name, description, body), 'utf8');
}

export function deleteSkill(name) {
  if (!NAME_RE.test(name)) throw new Error('잘못된 이름');
  fs.rmSync(path.join(SKILLS_DIR, name), { recursive: true, force: true });
}

function isLink(p) {
  try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; }
}

function listBlock(skills) {
  const lines = skills.map((s) => `- **${s.name}**: ${s.description} (skills/${s.name}/SKILL.md)`);
  return `${START}\n## 공유 스킬\n작업 전 관련 스킬의 SKILL.md를 읽고 따른다.\n\n${lines.join('\n')}\n${END}`;
}

function status(skills) {
  const out = {};
  for (const [id, t] of Object.entries(TARGETS)) {
    if (t.dir) {
      out[id] = skills.map((s) => {
        const dest = path.join(t.dir, s.name, 'SKILL.md');
        const src = fs.readFileSync(path.join(SKILLS_DIR, s.name, 'SKILL.md'), 'utf8');
        if (isLink(path.join(t.dir, s.name))) return { name: s.name, state: 'linked' };
        if (!fs.existsSync(dest)) return { name: s.name, state: 'missing' };
        return { name: s.name, state: fs.readFileSync(dest, 'utf8') === src ? 'synced' : 'differs' };
      });
    } else {
      const cur = fs.existsSync(t.file) ? fs.readFileSync(t.file, 'utf8') : '';
      const m = cur.match(new RegExp(`${START}[\\s\\S]*?${END}`));
      out[id] = [{ name: path.basename(t.file), state: m && m[0] === listBlock(skills) ? 'synced' : m ? 'differs' : 'missing' }];
    }
  }
  return out;
}

export function syncStatus() { return status(listSkills()); }

export function syncAll() {
  const skills = listSkills();
  const log = [];
  for (const [id, t] of Object.entries(TARGETS)) {
    if (t.dir) {
      for (const s of skills) {
        const dd = path.join(t.dir, s.name);
        if (isLink(dd)) { log.push(`${t.label}/${s.name}: 링크라 건너뜀`); continue; }
        const dest = path.join(dd, 'SKILL.md');
        const src = fs.readFileSync(path.join(SKILLS_DIR, s.name, 'SKILL.md'), 'utf8');
        fs.mkdirSync(dd, { recursive: true });
        if (fs.existsSync(dest)) {
          const cur = fs.readFileSync(dest, 'utf8');
          if (cur === src) continue;
          fs.writeFileSync(dest + '.bak', cur, 'utf8');
        }
        fs.writeFileSync(dest, src, 'utf8');
        log.push(`${t.label}/${s.name}: 동기화`);
      }
    } else {
      const cur = fs.existsSync(t.file) ? fs.readFileSync(t.file, 'utf8') : '';
      const block = listBlock(skills);
      const re = new RegExp(`${START}[\\s\\S]*?${END}`);
      const next = re.test(cur) ? cur.replace(re, () => block) : `${cur.replace(/\s*$/, '')}\n\n${block}\n`;
      if (next !== cur) { fs.writeFileSync(t.file, next, 'utf8'); log.push(`${t.label}: ${path.basename(t.file)} 갱신`); }
    }
  }
  return log;
}

export function importFromClaude(name) {
  if (!NAME_RE.test(name)) throw new Error('잘못된 이름');
  const src = path.join(TARGETS.claude.dir, name);
  if (!fs.existsSync(path.join(src, 'SKILL.md'))) throw new Error('원본 없음');
  fs.cpSync(src, path.join(SKILLS_DIR, name), { recursive: true, dereference: true });
}

export function claudeCandidates() {
  const d = TARGETS.claude.dir;
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter((n) => NAME_RE.test(n) && fs.existsSync(path.join(d, n, 'SKILL.md')) && !fs.existsSync(path.join(SKILLS_DIR, n)));
}
