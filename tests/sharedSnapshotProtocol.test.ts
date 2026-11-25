import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {latestSharedSnapshot, sharedCandidates, sharedChecksum, sharedFileProperties, sharedTime, SHARED_FORMAT, verifySharedSnapshot, type SharedSnapshot} from '../src/utils/sharedSnapshotProtocol';

async function snapshot(savedAt: string, data: unknown): Promise<SharedSnapshot> {
  const schema = 'protocol-fixture';
  return {format: SHARED_FORMAT, program: 'diary', id: randomUUID(), deviceId: randomUUID(), parentId: null,
    savedAt, schema, data, checksum: await sharedChecksum(schema, data)};
}

test('snapshot checksum is stable across object key order and rejects tampering', async () => {
  const value = await snapshot('2026-01-01T00:00:00.000Z', {z: 0, a: [{y: 2, x: 1}]});
  assert.equal(value.checksum, await sharedChecksum(value.schema, {a: [{x: 1, y: 2}], z: 0}));
  assert.deepEqual(await verifySharedSnapshot(JSON.stringify(value), 'diary', sharedFileProperties(value)), value);
  await assert.rejects(verifySharedSnapshot(JSON.stringify({...value, data: {different: true}}), 'diary'), /검증/);
  await assert.rejects(verifySharedSnapshot(JSON.stringify(value), 'talk'), /공통 규격/);
  assert.equal(sharedTime('2026-01-01T09:00:00+09:00'), null);
});

test('Drive listing compares UTC metadata across pages and surfaces a corrupt latest snapshot', async t => {
  const earlier = await snapshot('2026-01-01T00:00:00.000Z', ['old']);
  const later = await snapshot('2026-02-01T00:00:00.000Z', []);
  const reads: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string | URL) => {
    const url = new URL(input);
    if (url.pathname.endsWith('/files')) {
      return url.searchParams.has('pageToken')
        ? Response.json({files: [{id: 'later', name: 'a.json', properties: sharedFileProperties(later)}]})
        : Response.json({nextPageToken: 'more', files: [{id: 'earlier', name: 'z.json', properties: sharedFileProperties(earlier)}]});
    }
    const id = url.pathname.split('/').at(-1)!;
    reads.push(id);
    return Response.json(id === 'later' ? {...later, data: ['corrupt']} : earlier);
  });
  const candidates = await sharedCandidates('fixture', 'folder', 'diary');
  assert.deepEqual(candidates.map(candidate => candidate.file.id), ['later', 'earlier']);
  await assert.rejects(latestSharedSnapshot('fixture', 'diary', candidates), /검증/);
  assert.deepEqual(reads, ['later']);
});

test('same UTC time with different data is a conflict', async () => {
  const savedAt = '2026-01-01T00:00:00.000Z';
  const values = await Promise.all([snapshot(savedAt, []), snapshot(savedAt, [1])]);
  const candidates = values.map(value => ({
    file: {id: value.id, name: 'fixture.json', properties: sharedFileProperties(value)},
    time: Date.parse(savedAt), id: value.id, checksum: value.checksum, deviceId: value.deviceId, parentId: '',
  }));
  await assert.rejects(latestSharedSnapshot('fixture', 'diary', candidates), /충돌/);
});
