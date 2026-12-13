import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { listBoardSkills } from '../server/controlCenter/adapters/gptSkills.ts';
import { buildSkillCommand, EMPLOYEE_PROFILES } from '../src/modules/controlCenter/components/employeeProfiles.ts';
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

test('스킬 지시는 지정한 실행 직원 한 명에게만 간다', () => {
  const agents = ['gpt', 'gemini', 'gemini_work', 'claude', 'antigravity', 'tosuni'].map((id) => ({ id })) as AIAgentConfig[];
  const names = { gemini_work: '제미나이 워크', antigravity: 'Antigravity' } as Record<string, string>;
  const body = '@Claude 와 @GPT 에게도 알리세요';
  for (const skill of EMPLOYEE_PROFILES.gemini!.skills) {
    // DevVillageView → 업무 지시 경로가 앞에 @이름을 붙입니다.
    const text = `@${names[skill.executor]} ${buildSkillCommand({ name: skill.name, summary: '', status: '', body })}`;
    assert.deepEqual(parseAgentMentions(text, agents).mentionedAgentIds, [skill.executor]);
  }
});
