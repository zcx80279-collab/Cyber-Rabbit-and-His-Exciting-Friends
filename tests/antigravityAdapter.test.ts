import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAgyArgs,
  interpretAgyOutput,
  resolveAgyWorkspace,
} from '../server/controlCenter/adapters/antigravityAdapter.ts';

const DENIED = 'a tool required the "command" permission that headless mode cannot prompt for, so it was auto-denied.';

test('empty agy output is a failure, with the permission reason when denied', () => {
  const denied = interpretAgyOutput('', DENIED);
  assert.equal(denied.ok, false);
  assert.match(denied.errorMessage ?? '', /permissions\.allow/);
  assert.equal(interpretAgyOutput('  \n', '').ok, false);
});

test('partial output keeps the text and flags the denial', () => {
  const result = interpretAgyOutput('done', DENIED);
  assert.match(result.text, /^done[\s\S]*\[주의\]/);
  assert.deepEqual(interpretAgyOutput('done\n', ''), { ok: true, text: 'done' });
});

test('agy args accept edits without skipping permissions', () => {
  const args = buildAgyArgs('hi', 'default', 'C:\\work');
  assert.ok(args.includes('accept-edits'));
  assert.equal(args[args.indexOf('--add-dir') + 1], 'C:\\work');
  assert.ok(!args.includes('--model'));
  assert.ok(!args.includes('--dangerously-skip-permissions'));
});

test('workspace is used only when the folder exists', () => {
  assert.equal(resolveAgyWorkspace({ MAGIC_RABBIT_AGY_WORKSPACE: process.cwd() }), process.cwd());
  assert.equal(resolveAgyWorkspace({ MAGIC_RABBIT_AGY_WORKSPACE: 'Z:\\missing-folder' }), undefined);
  assert.equal(resolveAgyWorkspace({}), undefined);
});

test('permissionDenied flag and granted mode args enable permission acceptance and resume', () => {
  const deniedEmpty = interpretAgyOutput('', DENIED);
  assert.equal(deniedEmpty.permissionDenied, true);

  const deniedPartial = interpretAgyOutput('partial', DENIED);
  assert.equal(deniedPartial.permissionDenied, true);
  assert.match(deniedPartial.text, /\[추가 권한 필요\]/);

  const grantedArgs = buildAgyArgs('continue', 'default', 'C:\\work', [], true);
  assert.equal(grantedArgs[grantedArgs.indexOf('--mode') + 1], 'auto');
  assert.ok(grantedArgs.includes('--dangerously-skip-permissions'));
});
