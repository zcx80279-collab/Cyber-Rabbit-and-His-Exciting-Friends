// 중앙통제실 스킬 폴더를 OS의 GPT가 쓰게 해주는 연결부.
// GPT는 ```skill 블록으로 요청하고, 여기서 허용된 동작만 실행해 결과를 돌려줍니다.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface SkillContext {
  prompt: string;
  permissionGranted?: boolean;
  /** 기억 기록에 남길 작성자 이름. 기본은 gpt. */
  by?: string;
}

interface Skill {
  name: string;
  description: string;
  file: string;
}

const MAX_RESULT = 30000;
const baseDir = () =>
  path.join(process.env.CYBERRABBIT_CONTROL_DIR || 'D:\\OS 중앙통제실', '스킬');

/** 스킬 폴더 자체와 바로 아래 폴더의 SKILL.md를 읽습니다. 폴더가 없으면 빈 목록입니다. */
export function listSkills(): Skill[] {
  const base = baseDir();
  if (!fs.existsSync(base)) return [];
  const dirs = [
    base,
    ...fs.readdirSync(base, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join(base, d.name)),
  ];
  return dirs.flatMap((dir) => {
    const file = path.join(dir, 'SKILL.md');
    if (!fs.existsSync(file)) return [];
    const head = fs.readFileSync(file, 'utf8').match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
    const name = head.match(/^name:\s*(.+)$/m)?.[1].trim();
    const description = head.match(/^description:\s*(.+)$/m)?.[1].trim() ?? '';
    return name ? [{ name, description, file }] : [];
  });
}

const boardDir = () =>
  path.join(process.env.CYBERRABBIT_CONTROL_DIR || 'D:\\OS 중앙통제실', '스킬게시판');

/** 옵시디언 스킬 게시판에 있는 설명 파일 이름. 폴더가 없으면 빈 목록입니다. */
function boardNames(): string[] {
  const dir = boardDir();
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3));
}

/** 직원 프로필 화면에 보여 줄 게시판 설명. 요약과 지금 상태는 해당 제목 아래 글입니다. */
export function listBoardSkills(): Array<{ name: string; summary: string; status: string; body: string }> {
  return boardNames().map((name) => {
    const body = fs.readFileSync(path.join(boardDir(), `${name}.md`), 'utf8');
    const section = (title: string) =>
      (body.split(/^## /m).find((part) => part.startsWith(title))?.slice(title.length) ?? '')
        .replace(/^\s*- /gm, '')
        .replace(/[`*]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    return { name, summary: section('무슨 스킬인가요'), status: section('지금 상태'), body };
  });
}

export function boardInstructions(): string {
  const names = boardNames();
  if (!names.length) return '';
  return [
    '[스킬 게시판]',
    `설명이 있는 스킬: ${names.join(', ')}`,
    '업무에 맞는 설명이 있으면 답변 전체를 아래 블록 하나로만 써서 먼저 읽는다. 결과를 받은 뒤 이어서 답한다.',
    '```skill',
    '{"action":"board","name":"스킬 이름"}',
    '```',
    '"지금 상태"에 준비되지 않았거나 확인하지 못했다고 적힌 기능은 있다고 가정하지 않는다.',
  ].join('\n');
}

export function skillInstructions(): string {
  const skills = listSkills();
  if (!skills.length) return '';
  return [
    '[공용 스킬]',
    ...skills.map((s) => `- ${s.name}: ${s.description}`),
    '',
    '요청에 맞는 스킬이 있으면 먼저 본문을 읽고 따른다. 필요할 때는 답변 전체를 아래 블록 하나로만 쓴다. 결과를 받은 뒤 이어서 답한다.',
    '```skill',
    '{"action":"read","name":"스킬이름"}',
    '```',
    '가능한 action: read(name), reference(path: 스킬 폴더 기준 .md), memory_list, memory_records(count), memory_pending,',
    'memory_add(memories, upto), memory_note(id, text), memory_apply(id, text, type, project, status).',
    '스킬에 적힌 node memory-tool.mjs 명령은 직접 실행할 수 없으니 위 memory_* action으로 대신한다. 그 밖의 명령 실행, 커밋, 배포는 할 수 없으며 했다고 말하지 않는다.',
    '기억 쓰기는 관리자 권한 허락이 있는 업무에서만 된다.',
    boardInstructions(),
  ].join('\n');
}

/**
 * 답변에서 ```<tag> 블록 하나를 찾아 안쪽 글을 돌려줍니다.
 * 블록 바깥 글이 짧으면(깨진 문자 등) 도구 요청으로 인정하고, 길면 일반 답변으로 봅니다.
 */
export function extractToolBlock(text: string, tag: string): string | null {
  const match = text.match(new RegExp('```' + tag + '\\s*\\n([\\s\\S]*?)\\n```'));
  if (!match || match.index === undefined) return null;
  const outside = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim();
  return outside.length <= 200 ? match[1] : null;
}

export function parseSkillCall(text: string): Record<string, unknown> | null {
  const body = extractToolBlock(text, 'skill');
  if (body === null) return null;
  try {
    const value = JSON.parse(body);
    return value && typeof value.action === 'string' ? value : null;
  } catch {
    return null;
  }
}

function runMemoryTool(args: string[]): Promise<string> {
  const tool = path.join(baseDir(), '공용도구', 'memory-tool.mjs');
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [tool, ...args],
      { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 30000, maxBuffer: 20e6, windowsHide: true },
      (error, stdout, stderr) => resolve(error ? `실패: ${stderr || error.message}` : stdout),
    );
  });
}

async function withTempFile(content: string, run: (file: string) => Promise<string>): Promise<string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gpt-skill-'));
  try {
    const file = path.join(dir, 'input');
    fs.writeFileSync(file, content, 'utf8');
    return await run(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// 쓰기는 관리자 허락 + 사용자가 그 일을 시킨 말이 모두 있어야 합니다.
const WRITE_TRIGGERS: Record<string, RegExp> = {
  memory_add: /(기억\s*분류|1차\s*분류)/,
  memory_note: /기억\s*검토/,
  memory_apply: /수정해/,
};

export async function runSkillCall(call: Record<string, unknown>, ctx: SkillContext): Promise<string> {
  const action = String(call.action);
  const trigger = WRITE_TRIGGERS[action];
  if (trigger && !(ctx.permissionGranted && trigger.test(ctx.prompt))) {
    return '거부: 관리자 권한 허락과 사용자의 해당 지시가 있어야 기억을 쓸 수 있습니다.';
  }
  const by = ctx.by || 'gpt';
  let result: string;
  if (action === 'read') {
    const skill = listSkills().find((s) => s.name === call.name);
    result = skill ? fs.readFileSync(skill.file, 'utf8') : '없는 스킬입니다.';
  } else if (action === 'reference') {
    const root = path.resolve(baseDir(), 'references');
    const file = path.resolve(baseDir(), String(call.path));
    result = file.startsWith(root + path.sep) && file.endsWith('.md') && fs.existsSync(file)
      ? fs.readFileSync(file, 'utf8')
      : '읽을 수 없는 경로입니다.';
  } else if (action === 'board') {
    const name = String(call.name);
    result = boardNames().includes(name)
      ? fs.readFileSync(path.join(boardDir(), `${name}.md`), 'utf8')
      : '없는 스킬 설명입니다.';
  } else if (action === 'memory_list') {
    result = await runMemoryTool(['list']);
  } else if (action === 'memory_records') {
    result = await runMemoryTool(['records', String(Math.min(Number(call.count) || 30, 100))]);
  } else if (action === 'memory_pending') {
    result = await runMemoryTool(['pending']);
  } else if (action === 'memory_add') {
    const input = { by, memories: call.memories, upto: call.upto };
    result = await withTempFile(JSON.stringify(input), (f) => runMemoryTool(['add', f]));
  } else if (action === 'memory_note') {
    result = await withTempFile(String(call.text ?? ''), (f) => runMemoryTool(['note', String(call.id), by, f]));
  } else if (action === 'memory_apply') {
    const { id, text, type, project, status } = call;
    const input = { id, text, type, project, status, by, userSaid: ctx.prompt.slice(0, 500) };
    result = await withTempFile(JSON.stringify(input), (f) => runMemoryTool(['apply', f]));
  } else {
    result = '지원하지 않는 action입니다.';
  }
  // 최근 항목이 뒤에 있으므로 길면 뒤쪽을 남깁니다.
  return result.length > MAX_RESULT ? `(앞부분 생략)\n${result.slice(-MAX_RESULT)}` : result;
}
