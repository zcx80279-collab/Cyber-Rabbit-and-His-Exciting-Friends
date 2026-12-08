import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveSpawnTarget } from '../server/controlCenter/adapters/cliRunner.ts';

function makeShim(body: string): { dir: string; shim: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli shim '));
  const shim = path.join(dir, 'tool.cmd');
  fs.writeFileSync(shim, body);
  return { dir, shim };
}

test('node 래퍼: 특수문자와 줄바꿈이 있는 지시문이 그대로 한 인수로 전달된다', () => {
  const { dir, shim } = makeShim(
    'IF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n)\r\n"%_prog%"  "%dp0%\\echo.js" %*\r\n'
  );
  fs.writeFileSync(path.join(dir, 'echo.js'), 'console.log(JSON.stringify(process.argv.slice(2)))');
  const prompt = '첫 줄 & echo INJECTED | more\n"%PATH%" ^ (끝)';
  const target = resolveSpawnTarget(shim, ['run', prompt], 'win32');
  const result = spawnSync(target.command, target.args, { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(result.stdout), ['run', prompt]);
});

test('exe 래퍼는 실제 exe를 가리키고, 해석할 수 없는 래퍼는 실행하지 않는다', () => {
  const exe = makeShim('"%dp0%\\bin\\tool.exe"   %*\r\n');
  assert.deepEqual(resolveSpawnTarget(exe.shim, ['a'], 'win32'), {
    command: path.join(exe.dir, 'bin', 'tool.exe'),
    args: ['a'],
  });
  assert.throws(() => resolveSpawnTarget(makeShim('@echo off\r\n').shim, [], 'win32'));
});
