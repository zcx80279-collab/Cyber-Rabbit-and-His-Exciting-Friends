import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { listSkills, parseSkillCall, runSkillCall } from '../server/controlCenter/adapters/gptSkills.ts';

test('GPT skills: list, read, and write gating', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-'));
  const previous = process.env.CYBERRABBIT_CONTROL_DIR;
  process.env.CYBERRABBIT_CONTROL_DIR = base;
  try {
    fs.mkdirSync(path.join(base, '스킬', 'sub'), { recursive: true });
    fs.writeFileSync(path.join(base, '스킬', 'sub', 'SKILL.md'), '---\nname: demo\ndescription: d\n---\nbody');
    assert.deepEqual(listSkills().map((s) => s.name), ['demo']);
    const call = parseSkillCall('```skill\n{"action":"read","name":"demo"}\n```');
    assert.ok(call);
    assert.match(await runSkillCall(call, { prompt: '' }), /body/);
    assert.match(await runSkillCall({ action: 'memory_add' }, { prompt: '기억 분류해' }), /^거부/);
    assert.match(await runSkillCall({ action: 'reference', path: '../x.md' }, { prompt: '' }), /읽을 수 없는/);
  } finally {
    if (previous === undefined) delete process.env.CYBERRABBIT_CONTROL_DIR;
    else process.env.CYBERRABBIT_CONTROL_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('도구 블록 뒤에 짧은 깨진 문자가 붙어도 요청으로 인식하고, 긴 설명 속 블록은 무시한다', async () => {
  const { parseGptMcpCall } = await import('../server/mcp/mcpToolBridge.ts');
  const call = parseGptMcpCall('```mcp\n{"action":"call","server":"github","tool":"get_file_contents","arguments":{}}\n```】【：】【“】【user');
  assert.equal(call?.tool, 'get_file_contents');
  assert.ok(parseSkillCall('먼저 읽겠습니다.\n```skill\n{"action":"memory_list"}\n```'));
  const long = '설명 '.repeat(120) + '\n```skill\n{"action":"memory_list"}\n```';
  assert.equal(parseSkillCall(long), null);
});
