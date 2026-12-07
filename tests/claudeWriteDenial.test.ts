import assert from 'node:assert/strict';
import test from 'node:test';
import { appendWriteDenialNotice } from '../server/controlCenter/adapters/claudeAdapter.ts';

const result = (tool: string) =>
  JSON.stringify({ type: 'result', result: 'x', permission_denials: [{ tool_name: tool }] });

test('a denied file write adds the permission request marker', () => {
  assert.match(appendWriteDenialNotice('본문', result('Write')), /추가 권한 필요/);
});

test('denied shell commands or no denial leave the reply unchanged', () => {
  assert.equal(appendWriteDenialNotice('본문', result('Bash')), '본문');
  assert.equal(appendWriteDenialNotice('본문', '{"type":"result","permission_denials":[]}'), '본문');
});
