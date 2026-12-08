import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('저장 파일이 깨지거나 사라져도 설정을 기본값으로 보지 않는다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-store-'));
  process.env.CYBERRABBIT_PRIVATE_DIR = dir;
  const { readLocalStore, writeLocalStore, clearLocalStore } = await import(
    '../server/controlCenter/storage/localFileStore.ts'
  );
  const file = path.join(dir, 'control-center-store.json');
  const store = { version: '1', agents: [], marker: 'keep' } as never;

  assert.equal(await readLocalStore(), null);
  await writeLocalStore(store);
  await writeLocalStore(store);

  fs.writeFileSync(file, '{"agents":');
  assert.equal(((await readLocalStore()) as unknown as { marker: string }).marker, 'keep');
  fs.rmSync(file);
  assert.equal(((await readLocalStore()) as unknown as { marker: string }).marker, 'keep');

  fs.writeFileSync(file, 'x');
  fs.rmSync(`${file}.bak`);
  await assert.rejects(readLocalStore());

  await clearLocalStore();
  assert.equal(await readLocalStore(), null);
  fs.rmSync(dir, { recursive: true, force: true });
});
