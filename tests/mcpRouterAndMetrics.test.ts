import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { McpClientManager } from '../server/mcp/mcpClientManager.ts';
import { McpMetricsService } from '../server/mcp/mcpMetricsService.ts';
import { McpRegistryStore } from '../server/mcp/mcpRegistryStore.ts';
import { installMcpRoutes } from '../server/mcp/mcpRouter.ts';
import { McpSecretStore, type McpDpapiBackend } from '../server/mcp/mcpSecretStore.ts';
import { McpToolResponseCache } from '../server/mcp/mcpToolCache.ts';
import { parseGptMcpCall, sanitizeSchemaForGemini } from '../server/mcp/mcpToolBridge.ts';

const MOCK_DPAPI: McpDpapiBackend = {
  protect: async (s) => Buffer.from(s, 'utf8').toString('base64'),
  unprotect: async (b) => Buffer.from(b, 'base64').toString('utf8'),
};

test('installMcpRoutes supports CRUD, masks secrets in responses, and exposes metrics', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-router-test-'));
  const secretStore = new McpSecretStore({ privateDir: tmpDir, backend: MOCK_DPAPI });
  const registry = new McpRegistryStore({ privateDir: tmpDir, secretStore });
  const cache = new McpToolResponseCache(50);
  const metrics = new McpMetricsService({ privateDir: tmpDir, toolCache: cache });
  const manager = new McpClientManager({ registry, cache, metrics });
  await metrics.captureBaseline();

  const app = express();
  app.use(express.json());
  installMcpRoutes(app, manager);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // Create server with secret env
    const createRes = await fetch(`${baseUrl}/api/control-center/mcp/servers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'test-http',
        name: 'Test HTTP',
        transport: 'streamable-http',
        url: 'https://example.com/mcp',
        headers: { Authorization: 'Bearer very-secret-api-key-9999' },
        allowedAgents: ['tosuni', 'gpt', 'gemini_work'],
      }),
    });
    assert.equal(createRes.status, 201);
    const createdText = await createRes.text();
    assert.ok(!createdText.includes('very-secret-api-key-9999'));
    const createdJson = JSON.parse(createdText);
    assert.equal(createdJson.ok, true);
    assert.equal(createdJson.server.maskedHeaders.Authorization, 'Bea****999');

    // Toggle disabled
    const toggleRes = await fetch(`${baseUrl}/api/control-center/mcp/servers/test-http/toggle`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    });
    const toggleJson = await toggleRes.json();
    assert.equal(toggleJson.server.enabled, false);

    // Metrics endpoint returns baseline + current + phase1 agents
    const metRes = await fetch(`${baseUrl}/api/control-center/mcp/metrics`);
    const metJson = await metRes.json();
    assert.equal(metJson.ok, true);
    assert.ok(metJson.report.baseline);
    assert.ok(metJson.report.agents.tosuni);
    assert.ok(metJson.report.agents.gpt);
    assert.ok(metJson.report.agents.gemini_work);

    // Delete server
    const delRes = await fetch(`${baseUrl}/api/control-center/mcp/servers/test-http`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 200);
  } finally {
    await manager.shutdownAll();
    server.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('GPT mcp block parser, Gemini schema sanitizer, and releaseFlow Tosuni isolation guard work properly', async () => {
  const parsedCall = parseGptMcpCall('```mcp\n{"action":"call","server":"fs","tool":"read_file","arguments":{"path":"a.md"}}\n```');
  assert.deepEqual(parsedCall, {
    action: 'call',
    server: 'fs',
    tool: 'read_file',
    arguments: { path: 'a.md' },
  });

  // Tolerates stray trailing tokens or brief prefix text from GPT stream responses
  const parsedWithTrailing = parseGptMcpCall(
    '```mcp\n{"action":"call","server":"github","tool":"get_file_contents","arguments":{"owner":"zcx80279-collab","repo":"Magic-Rabbit","path":""}}\n```】〔:〕〔“〕〔user'
  );
  assert.equal(parsedWithTrailing?.action, 'call');
  assert.equal(parsedWithTrailing?.server, 'github');
  assert.equal(parsedWithTrailing?.tool, 'get_file_contents');

  const parsedChain = parseGptMcpCall('```mcp\n{"action":"chain","steps":[{"id":"s1","server":"fs","tool":"read_file"}],"returnStep":"s1"}\n```');
  assert.equal(parsedChain?.action, 'chain');
  assert.equal(parsedChain?.steps?.length, 1);

  const sanitized = sanitizeSchemaForGemini({
    $schema: 'http://json-schema.org/draft-07/schema#',
    type: 'object',
    additionalProperties: false,
    properties: { path: { type: 'string', description: 'File path' } },
    required: ['path'],
  });
  assert.equal('$schema' in sanitized, false);
  assert.equal('additionalProperties' in sanitized, false);
  assert.equal(sanitized.type, 'object');

  // Verify releaseFlow.ts keeps disableMcpTools: true for Tosuni review
  const releaseFlowSource = await fs.readFile(
    path.resolve(process.cwd(), 'server/controlCenter/releaseFlow.ts'),
    'utf8'
  );
  assert.ok(releaseFlowSource.includes('disableMcpTools: true'));
});
