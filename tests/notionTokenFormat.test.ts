import assert from 'node:assert/strict';
import test from 'node:test';
import { NotionDpapiTokenStore, normalizeNotionToken } from '../server/notion/dpapiSecretStore.ts';

test('노션 키 정리: 공백·따옴표·Bearer·보이지 않는 글자를 제거한다', () => {
  assert.equal(normalizeNotionToken('  "Bearer ntn_abc123​"\n'), 'ntn_abc123');
});

test('노션 키 형식이 아니면(구글/제미나이 키 등) 저장을 거부한다', async () => {
  const store = new NotionDpapiTokenStore({
    privateDir: 'unused',
    backend: { protect: async (t) => t, unprotect: async (t) => t },
  });
  await assert.rejects(() => store.saveToken('AQ.Ab8RN6exampleexampleexample'), /노션 키 형식/);
});
