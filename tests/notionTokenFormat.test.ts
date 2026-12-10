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

test('MCP 노션 서버의 NOTION_TOKEN에 페이지 ID 같은 잘못된 값을 넣으면 거부한다', async () => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { McpSecretStore } = await import('../server/mcp/mcpSecretStore.ts');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-secret-'));
  try {
    const store = new McpSecretStore({
      privateDir: dir,
      backend: { protect: async (t: string) => Buffer.from(t).toString('base64'), unprotect: async (t: string) => Buffer.from(t, 'base64').toString() },
    });
    await assert.rejects(
      () => store.updateServerSecrets('notion', { env: { NOTION_TOKEN: '432d1111-2222-3333-4444-555566667777' } }),
      /NOTION_TOKEN/
    );
    await store.updateServerSecrets('notion', { env: { NOTION_TOKEN: ' "Bearer ntn_abcdefghijk" ' } });
    assert.equal((await store.getServerSecrets('notion')).env.NOTION_TOKEN, 'ntn_abcdefghijk');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
