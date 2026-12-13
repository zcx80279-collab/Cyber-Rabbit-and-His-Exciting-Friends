import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { answerWithBoard } from '../server/controlCenter/adapters/tosuniAdapter.ts';

const block = (body: object) => '```skill\n' + JSON.stringify(body) + '\n```';

async function withBoard(run: () => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'board-'));
  fs.mkdirSync(path.join(dir, '스킬게시판'));
  fs.writeFileSync(path.join(dir, '스킬게시판', '버전 관리.md'), '버전 설명 본문');
  fs.writeFileSync(path.join(dir, 'secret.md'), '비밀');
  const before = process.env.CYBERRABBIT_CONTROL_DIR;
  process.env.CYBERRABBIT_CONTROL_DIR = dir;
  try {
    await run();
  } finally {
    if (before === undefined) delete process.env.CYBERRABBIT_CONTROL_DIR;
    else process.env.CYBERRABBIT_CONTROL_DIR = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('토순이는 게시판 설명을 읽고 이어서 답한다', () => withBoard(async () => {
  const seen: string[] = [];
  const replies = [block({ action: 'board', name: '버전 관리' }), '보고 완료'];
  const answer = await answerWithBoard(async (c) => { seen.push(c); return replies.shift()!; }, '버전 확인');
  assert.equal(answer, '보고 완료');
  assert.match(seen[0], /설명이 있는 스킬: 버전 관리/);
  assert.match(seen[1], /버전 설명 본문/);
}));

test('게시판 밖 파일은 읽지 않고, 읽기는 횟수가 정해져 있다', () => withBoard(async () => {
  const seen: string[] = [];
  await answerWithBoard(async (c) => { seen.push(c); return block({ action: 'board', name: '../secret' }); }, '확인');
  assert.ok(seen.every((c) => !c.includes('비밀')));
  assert.equal(seen.length, 5);
}));
