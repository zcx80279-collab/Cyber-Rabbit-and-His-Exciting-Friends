import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClaudeExecutionOptions } from '../server/controlCenter/adapters/claudeAdapter.ts';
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
