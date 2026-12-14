import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildClaudeExecutionOptions, claudeSkillRules } from '../server/controlCenter/adapters/claudeAdapter.ts';

// 이 PC의 중앙통제실 폴더에 따라 결과가 달라지지 않게 합니다.
process.env.CYBERRABBIT_CONTROL_DIR = path.join(os.tmpdir(), 'no-control-dir');
import { validateExecuteConnectorRequest } from '../server/controlCenter/security/validators.ts';

test('허락 전에는 Claude에 권한 옵션을 넘기지 않는다', () => {
  assert.deepEqual(buildClaudeExecutionOptions('sonnet', false).args, ['--model', 'sonnet']);
});

test('허락 후에는 파일 수정과 git·gh·npm만 허용하고 전체 우회는 쓰지 않는다', () => {
  const { args, timeoutMs } = buildClaudeExecutionOptions('sonnet', true);
  assert.ok(args.includes('acceptEdits'));
  assert.ok(args.at(-1)?.includes('PowerShell(git:*)'));
  assert.ok(!args.join(' ').includes('dangerously'));
  assert.ok(timeoutMs > 180_000);
});

test('업무 화면의 허락 값은 서버까지 전달되고 true만 인정한다', () => {
  const run = (permissionGranted: unknown) =>
    validateExecuteConnectorRequest(
      { prompt: 'x', userApprovedExecution: true, permissionGranted },
      'claude'
    );
  const yes = run(true);
  const no = run('true');
  assert.ok(yes.ok && no.ok);
  assert.equal(yes.payload.permissionGranted, true);
  assert.equal(no.payload.permissionGranted, false);
});

test('스킬 폴더는 읽기만 열고, 실행과 쓰기는 허락된 업무에서만 연다', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-skill-'));
  try {
    assert.deepEqual(claudeSkillRules(true, base), []);
    fs.mkdirSync(path.join(base, '스킬'));
    const read = claudeSkillRules(false, base);
    assert.equal(read.length, 1);
    assert.match(read[0], /^Read\(\/\/.*\/스킬\/\*\*\)$/);
    const granted = claudeSkillRules(true, base);
    assert.ok(granted.filter((r) => r.includes('(node "')).every((r) => r.includes('memory-tool.mjs')));
    assert.deepEqual(granted.filter((r) => r.startsWith('Edit(')).map((r) => r.includes('/개발일지/**')), [true]);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
