import test from 'node:test';
import assert from 'node:assert/strict';
import { createNotionEntry } from '../src/utils/diaryNotion.ts';

function fakeFetch(sent: Array<{ url: string; body?: any }>, entry: { status: number; json: unknown }) {
  return (async (url: string, init?: RequestInit) => {
    sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const r = url === '/api/notion/targets'
      ? { status: 200, json: { ok: true, targets: [{ id: 'target-memories', label: '추억 한조각' }] } }
      : entry;
    return new Response(JSON.stringify(r.json), { status: r.status });
  }) as unknown as typeof fetch;
}

test('노션 바로 작성은 등록된 대상에 글과 사진을 보낸다', async () => {
  const sent: Array<{ url: string; body?: any }> = [];
  const made = await createNotionEntry(
    { database: '추억한조각', title: '오늘', body: '본문' },
    ['G:\\폴더\\photo.png'],
    fakeFetch(sent, { status: 200, json: { ok: true, result: { url: 'https://notion.so/x' } } })
  );
  assert.equal(made.url, 'https://notion.so/x');
  assert.equal(sent[1].body.targetId, 'target-memories');
  assert.equal(sent[1].body.previewImages[0].fileName, 'photo.png');

  await assert.rejects(() => createNotionEntry({ database: '없는 곳', title: 'a' }, [], fakeFetch([], { status: 200, json: {} })), /등록되지 않은/);
  await assert.rejects(
    () => createNotionEntry({ database: '추억 한조각', title: 'a' }, [], fakeFetch([], { status: 400, json: { ok: false, error: '404 object_not_found' } })),
    /연동을 추가/
  );
});
