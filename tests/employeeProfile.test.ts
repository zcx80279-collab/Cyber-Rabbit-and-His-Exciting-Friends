import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { listBoardSkills } from '../server/controlCenter/adapters/gptSkills.ts';
import { buildSkillCommand, EMPLOYEE_PROFILES } from '../src/modules/controlCenter/components/employeeProfiles.ts';
import { evaluateAgentTaskPermission } from '../src/modules/controlCenter/engine/aiRolePermissions.ts';
import { parseAgentMentions } from '../src/modules/controlCenter/engine/callRoutingPolicy.ts';
import type { AIAgentConfig } from '../src/modules/controlCenter/types/controlCenter.ts';

test('게시판 설명에서 요약과 지금 상태를 읽는다', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'board-'));
  const previous = process.env.CYBERRABBIT_CONTROL_DIR;
  process.env.CYBERRABBIT_CONTROL_DIR = base;
  try {
    assert.deepEqual(listBoardSkills(), []);
    fs.mkdirSync(path.join(base, '스킬게시판'));
    fs.writeFileSync(path.join(base, '스킬게시판', '구글 연동.md'), '# 구글\r\n\r\n## 무슨 스킬인가요\r\n\r\n**드라이브**를 씁니다.\r\n\r\n## 지금 상태\r\n\r\n- 연결 필요\r\n');
    const [skill] = listBoardSkills();
    assert.equal(skill.name, '구글 연동');
    assert.equal(skill.summary, '드라이브를 씁니다.');
    assert.equal(skill.status, '연결 필요');
  } finally {
    if (previous === undefined) delete process.env.CYBERRABBIT_CONTROL_DIR;
    else process.env.CYBERRABBIT_CONTROL_DIR = previous;
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('제미나이 스킬 세 개는 제미나이에게만 가고 기억 수정 지시가 섞이지 않는다', () => {
  const agents = ['gpt', 'gemini', 'gemini_work', 'claude', 'antigravity', 'tosuni'].map((id) => ({ id })) as AIAgentConfig[];
  const skills = EMPLOYEE_PROFILES.gemini!.skills;
  assert.deepEqual(skills.map((s) => s.skill), ['memory-first-pass-manual', 'memory-classify', 'memory-review']);
  for (const skill of skills) {
    const text = `@Gemini ${buildSkillCommand(skill)}`;
    assert.equal(skill.executor, 'gemini');
    assert.deepEqual(parseAgentMentions(text, agents).mentionedAgentIds, ['gemini']);
    assert.doesNotMatch(text, /수정해/);
    assert.equal(evaluateAgentTaskPermission({ serviceId: 'gemini', prompt: text }).allowed, true);
  }
});
