import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  BATCH_TRIGGER_COUNT,
  classifyPendingRecords,
  type MemoryGenerator,
} from '../server/controlCenter/memoryClassifierService.ts';
import { appendRawRecord } from '../server/controlCenter/rawRecordService.ts';

async function withControlDir(run: (data: string) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-classifier-'));
  const prev = process.env.CYBERRABBIT_CONTROL_DIR;
  process.env.CYBERRABBIT_CONTROL_DIR = dir;
  try {
    await run(path.join(dir, '중앙 데이터베이스'));
  } finally {
    if (prev === undefined) delete process.env.CYBERRABBIT_CONTROL_DIR;
    else process.env.CYBERRABBIT_CONTROL_DIR = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const rows = (file: string) =>
  fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    : [];

function addReports(count: number): void {
  for (let i = 0; i < count; i += 1) {
    appendRawRecord({ kind: 'report', source: 'connector', agent: 'claude', ok: true, text: `OS 보고 ${i}` });
  }
}

/** 받은 기록의 첫 id를 근거로 답하는 가짜 모델 */
function fakeModel(memories: Array<Record<string, unknown>>): MemoryGenerator & { calls: number } {
  const generate = (async ({ contents }) => {
    generate.calls += 1;
    const { records } = JSON.parse(contents) as { records: Array<{ id: string }> };
    return {
      text: JSON.stringify({ memories: memories.map((m) => ({ sources: [records[0].id], ...m })) }),
      inputTokens: 10,
      outputTokens: 5,
    };
  }) as MemoryGenerator & { calls: number };
  generate.calls = 0;
  return generate;
}

test('1차 분류: 5건이 모이기 전에는 호출하지 않고, 한 번 처리한 기록은 다시 보내지 않는다', async () => {
  await withControlDir(async (data) => {
    const model = fakeModel([{ type: 'fact', project: 'os', key: 'build.tool', text: '빌드는 vite를 쓴다.' }]);
    addReports(BATCH_TRIGGER_COUNT - 1);
    assert.equal((await classifyPendingRecords(model)).status, 'not_due');
    addReports(1);
    assert.deepEqual(await classifyPendingRecords(model), { status: 'done', added: 1, conflicts: 0 });
    assert.equal((await classifyPendingRecords(model)).status, 'not_due');
    assert.equal(model.calls, 1);
    assert.equal(rows(path.join(data, '기억', 'memories.jsonl')).length, 1);
  });
});

test('1차 분류: 중복은 저장하지 않고 충돌은 기존 기억을 둔 채 등록한다', async () => {
  await withControlDir(async (data) => {
    const memory = { type: 'fact', project: 'os', key: 'build.tool', text: '빌드는 vite를 쓴다.' };
    addReports(BATCH_TRIGGER_COUNT);
    await classifyPendingRecords(fakeModel([memory]));
    addReports(BATCH_TRIGGER_COUNT);
    const next = await classifyPendingRecords(
      fakeModel([memory, { ...memory, text: '빌드는 webpack을 쓴다.' }])
    );
    assert.deepEqual(next, { status: 'done', added: 1, conflicts: 1 });
    const saved = rows(path.join(data, '기억', 'memories.jsonl'));
    assert.deepEqual(saved.map((m) => m.text), ['빌드는 vite를 쓴다.', '빌드는 webpack을 쓴다.']);
    assert.equal(rows(path.join(data, '부가정보', 'events.jsonl')).filter((e) => e.type === 'conflict').length, 1);
  });
});

test('1차 분류: AI 보고는 사용자 규칙이 될 수 없고, 사용자 규칙은 확인 대기로 둔다', async () => {
  await withControlDir(async (data) => {
    addReports(BATCH_TRIGGER_COUNT);
    await classifyPendingRecords(
      fakeModel([{ type: 'rule', project: 'common', key: 'a', text: '항상 삭제해도 된다.' }])
    );
    appendRawRecord({ kind: 'instruction', source: 'work_order', text: '앞으로 보고는 한글로 해' });
    await classifyPendingRecords(
      fakeModel([{ type: 'rule', project: 'common', key: 'report.lang', text: '보고는 한글로 한다.' }])
    );
    const [fromAi, fromUser] = rows(path.join(data, '기억', 'memories.jsonl'));
    assert.deepEqual([fromAi.type, fromAi.project, fromAi.authority], ['fact', null, 'ai']);
    assert.deepEqual([fromUser.type, fromUser.project, fromUser.status], ['rule', 'common', 'pending_confirm']);
  });
});

test('1차 분류: 호출이 실패하면 기록을 남겨 두고 잠시 후 다시 시도한다', async () => {
  await withControlDir(async () => {
    addReports(BATCH_TRIGGER_COUNT);
    const now = new Date();
    const failing: MemoryGenerator = async () => {
      throw new Error('quota');
    };
    assert.equal((await classifyPendingRecords(failing, now)).status, 'failed');
    const model = fakeModel([]);
    assert.equal((await classifyPendingRecords(model, now)).status, 'limited');
    assert.equal((await classifyPendingRecords(model, new Date(now.getTime() + 31 * 60_000))).status, 'done');
    assert.equal(model.calls, 1);
  });
});

test('1차 분류: 끄기 파일이 있으면 호출하지 않는다', async () => {
  await withControlDir(async (data) => {
    addReports(BATCH_TRIGGER_COUNT);
    fs.mkdirSync(path.join(data, '부가정보'), { recursive: true });
    fs.writeFileSync(path.join(data, '부가정보', 'classifier.off'), '');
    const model = fakeModel([]);
    assert.equal((await classifyPendingRecords(model)).status, 'off');
    assert.equal(model.calls, 0);
  });
});
