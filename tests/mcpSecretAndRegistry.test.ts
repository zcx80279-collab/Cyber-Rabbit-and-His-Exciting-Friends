import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { McpRegistryStore } from '../server/mcp/mcpRegistryStore.ts';
import { McpSecretStore, type McpDpapiBackend } from '../server/mcp/mcpSecretStore.ts';

function createMockDpapi(): McpDpapiBackend {
  return {
    protect: async (plaintext) => Buffer.from(`ENC:${plaintext}`, 'utf8').toString('base64'),
    unprotect: async (b64) => {
      const decoded = Buffer.from(b64, 'base64').toString('utf8');
      assert.ok(decoded.startsWith('ENC:'));
      return decoded.slice(4);
    },
  };
}

test('McpSecretStore + McpRegistryStore encrypts secrets, preserves on edit, and never writes plaintext to JSON', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-reg-test-'));
  try {
    const secretStore = new McpSecretStore({ privateDir: tmpDir, backend: createMockDpapi() });
    const registry = new McpRegistryStore({ privateDir: tmpDir, secretStore });

    const created = await registry.upsertServer({
      id: 'demo-fs',
      name: 'Demo FS',
      transport: 'stdio',
      command: 'node',
      args: ['server.js'],
      env: { API_TOKEN: 'super-secret-token-12345' },
      allowedAgents: ['tosuni', 'gpt'],
    });

    assert.equal(created.id, 'demo-fs');
    assert.deepEqual(created.envKeys, ['API_TOKEN']);
    assert.deepEqual(created.allowedAgents, ['tosuni', 'gpt']);

    // Verify plaintext secret does NOT appear in mcp-servers.json
    const serversRaw = await fs.readFile(path.join(tmpDir, 'mcp-servers.json'), 'utf8');
    assert.ok(!serversRaw.includes('super-secret-token-12345'));

    // Verify encrypted DPAPI file starts with DPAPI-V1:
    const dpapiRaw = await fs.readFile(secretStore.getFilePath(), 'utf8');
    assert.ok(dpapiRaw.startsWith('DPAPI-V1:'));
    assert.ok(!dpapiRaw.includes('super-secret-token-12345'));

    // Verify editing with empty env string preserves the existing secret
    await registry.upsertServer({
      id: 'demo-fs',
      name: 'Demo FS Updated',
      transport: 'stdio',
      command: 'node',
      args: ['server.js'],
      env: { API_TOKEN: '' },
    });

    const secrets = await secretStore.getServerSecrets('demo-fs');
    assert.equal(secrets.env.API_TOKEN, 'super-secret-token-12345');

    const masked = await secretStore.getMaskedSecrets('demo-fs');
    assert.equal(masked.maskedEnv.API_TOKEN, 'sup****345');

    // Verify catalog cache roundtrip
    await registry.writeCachedCatalog('demo-fs', [
      {
        serverId: 'demo-fs',
        serverName: 'Demo FS Updated',
        name: 'read_file',
        fullName: 'mcp__demo-fs__read_file',
        description: 'Read a file',
        inputSchema: { type: 'object', properties: {} },
        isMutation: false,
      },
    ]);
    const catalog = await registry.readCatalogCache();
    assert.equal(catalog.servers['demo-fs'].tools.length, 1);

    // Verify delete removes server, secrets, and catalog cache
    assert.equal(await registry.deleteServer('demo-fs'), true);
    assert.equal(await registry.getServer('demo-fs'), null);
    assert.deepEqual((await secretStore.getServerSecrets('demo-fs')).env, {});
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
