import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createInitialAgents } from '../src/modules/controlCenter/storage/sharedRepository.ts';
import { listBoardSkills } from '../server/controlCenter/adapters/gptSkills.ts';
import { buildSkillCommand, EMPLOYEE_PROFILES } from '../src/modules/controlCenter/components/employeeProfiles.ts';
import { evaluateAgentTaskPermission } from '../src/modules/controlCenter/engine/aiRolePermissions.ts';
import { parseAgentMentions } from '../src/modules/controlCenter/engine/callRoutingPolicy.ts';
import { findDuplicateWorkOrderTask } from '../src/modules/controlCenter/engine/chatModePolicy.ts';
import type { AIAgentConfig, TaskRecord } from '../src/modules/controlCenter/types/controlCenter.ts';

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

test('프로필 직원을 @이름으로 부르면 그 직원에게만 가고 스킬도 본인이 실행한다', () => {
  const agents = createInitialAgents();
  const expected = {
    gpt: ['memory-first-pass-manual'],
    gemini_work: [],
    tosuni: ['수정 결과 검수 체크리스트'],
    antigravity: ['os-dev-journal', 'obsidian-result-logger', '스킬 문서 정리·분류', 'memory-first-pass-manual'],
    claude: ['memory-first-pass-manual', 'obsidian-result-logger'],
  } as const;
  for (const id of Object.keys(expected) as (keyof typeof expected)[]) {
    const agent = agents.find((a) => a.id === id)!;
    const { skills } = EMPLOYEE_PROFILES[id]!;
    assert.deepEqual(skills.map((s) => s.skill), [...expected[id]]);
    assert.deepEqual(parseAgentMentions(`@${agent.name} 상태 알려 줘`, agents).mentionedAgentIds, [id]);
    for (const skill of skills) {
      const text = `@${agent.name} ${buildSkillCommand(skill)}`;
      assert.equal(skill.executor, id);
      assert.deepEqual(parseAgentMentions(text, agents).mentionedAgentIds, [id], skill.name);
      assert.doesNotMatch(text, /수정해/);
      assert.equal(evaluateAgentTaskPermission({ serviceId: id, prompt: text }).allowed, true, skill.name);
    }
  }
});

test('프로필 그림 파일이 모두 있다', () => {
  for (const profile of Object.values(EMPLOYEE_PROFILES)) {
    for (const url of [profile!.image, profile!.blankImage]) {
      assert.ok(fs.existsSync(path.join('public', url)), url);
    }
  }
});

test('완료된 스킬 실행은 다시 사용할 수 있고, 진행 중인 동일 스킬만 중복 차단한다', () => {
  const cmd = `@Gemini ${buildSkillCommand(EMPLOYEE_PROFILES.gemini!.skills[0])}`;
  const completedTask = {
    id: 'task-1',
    commandText: cmd,
    targetMode: 'individual',
    targetAiId: 'gemini',
    status: 'COMPLETED',
  } as TaskRecord;
  assert.equal(findDuplicateWorkOrderTask([completedTask], cmd, 'individual', 'gemini'), null);

  const runningTask = { ...completedTask, id: 'task-2', status: 'IN_PROGRESS' } as TaskRecord;
  assert.equal(findDuplicateWorkOrderTask([completedTask, runningTask], cmd, 'individual', 'gemini')?.id, 'task-2');
});
