import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  appendRawRecord,
  detectRecordProject,
  MAX_RECORD_TEXT,
} from '../server/controlCenter/rawRecordService.ts';

function withControlDir(dir: string, run: () => void): void {
  const prev = process.env.CYBERRABBIT_CONTROL_DIR;
  process.env.CYBERRABBIT_CONTROL_DIR = dir;
  try {
    run();
  } finally {
    if (prev === undefined) delete process.env.CYBERRABBIT_CONTROL_DIR;
    else process.env.CYBERRABBIT_CONTROL_DIR = prev;
  }
}

test('원본 기록: 월별 파일에 덧붙이고 비밀값을 가린다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raw-record-'));
  try {
    withControlDir(dir, () => {
      const now = new Date(2026, 11, 5, 12);
      const file = appendRawRecord(
        { kind: 'instruction', source: 'work_order', title: '다이어리 수정', text: '비밀번호: abcd1234 로 확인' },
        now
      );
      appendRawRecord(
        { kind: 'report', source: 'connector', agent: 'claude', ok: true, text: 'token=abcdefgh12345678 완료' },
        now
      );
      assert.ok(file?.endsWith('2026-12.jsonl'));
      const raw = fs.readFileSync(file!, 'utf8');
      assert.ok(!raw.includes('abcd1234'));
      assert.ok(!raw.includes('abcdefgh12345678'));
      const rows = raw.trim().split('\n').map((line) => JSON.parse(line));
      assert.equal(rows.length, 2);
      assert.equal(rows[0].kind, 'instruction');
      assert.equal(rows[0].project, 'diary');
      assert.equal(rows[1].agent, 'claude');
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('원본 기록: 긴 본문은 잘라서 표시한다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raw-record-'));
  try {
    withControlDir(dir, () => {
      const file = appendRawRecord({ kind: 'report', source: 'connector', text: '가'.repeat(MAX_RECORD_TEXT + 5) });
      const row = JSON.parse(fs.readFileSync(file!, 'utf8'));
      assert.equal(row.text.length, MAX_RECORD_TEXT);
      assert.equal(row.truncated, true);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('원본 기록: 중앙통제실 폴더가 없으면 만들지 않고 넘어간다', () => {
  const missing = path.join(os.tmpdir(), `raw-record-missing-${process.pid}`);
  withControlDir(missing, () => {
    assert.equal(appendRawRecord({ kind: 'report', source: 'connector', text: '내용' }), null);
    assert.equal(fs.existsSync(missing), false);
  });
});

test('원본 기록: 프로젝트를 알 수 없으면 null', () => {
  assert.equal(detectRecordProject('러비러비톡 알림'), 'luvy');
  assert.equal(detectRecordProject('사이버 토끼 OS 창 수정'), 'os');
  assert.equal(detectRecordProject('오늘 일정 정리'), null);
});

test('원본 기록: 보고에는 양식을 지켰는지 표시한다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raw-record-'));
  try {
    withControlDir(dir, () => {
      appendRawRecord({ kind: 'report', source: 'connector', text: '끝\n[업무 보고] 완료' });
      const file = appendRawRecord({ kind: 'report', source: 'connector', text: '네 알겠습니다' });
      const rows = fs.readFileSync(file!, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
      assert.deepEqual(rows.map((r) => r.reported), [true, false]);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
