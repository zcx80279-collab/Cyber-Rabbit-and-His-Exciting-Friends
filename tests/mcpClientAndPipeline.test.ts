import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { McpClientManager } from '../server/mcp/mcpClientManager.ts';
import { McpMetricsService } from '../server/mcp/mcpMetricsService.ts';
import { runMcpToolChain } from '../server/mcp/mcpPipelineRunner.ts';
import { McpRegistryStore } from '../server/mcp/mcpRegistryStore.ts';
import { McpSecretStore, type McpDpapiBackend } from '../server/mcp/mcpSecretStore.ts';
import { McpToolResponseCache } from '../server/mcp/mcpToolCache.ts';

const MOCK_DPAPI: McpDpapiBackend = {
  protect: async (s) => Buffer.from(s, 'utf8').toString('base64'),
  unprotect: async (b) => Buffer.from(b, 'base64').toString('utf8'),
};

const sdkRoot = path.resolve(process.cwd(), 'node_modules/@modelcontextprotocol/sdk/dist/esm');
const serverImport = pathToFileURL(path.join(sdkRoot, 'server/index.js')).href;
const stdioImport = pathToFileURL(path.join(sdkRoot, 'server/stdio.js')).href;
const typesImport = pathToFileURL(path.join(sdkRoot, 'types.js')).href;

const MOCK_STDIO_SERVER_JS = `
import { Server } from '${serverImport}';
import { StdioServerTransport } from '${stdioImport}';
import { CallToolRequestSchema, ListToolsRequestSchema } from '${typesImport}';

let readCount = 0;
const server = new Server({ name: 'mock-mcp', version: '1.0.0' }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'read_log',
      description: 'Read a large log file',
      inputSchema: { type: 'object', properties: { name: { type: 'string' } } },
    },
    {
      name: 'count_lines',
      description: 'Count lines in input text',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  if (req.params.name === 'read_log') {
    readCount += 1;
    const filler = Array.from({ length: 40 }, (_, i) => 'INFO line ' + i + ' payload=abcdef0123456789').join('\\n');
    const text = filler + '\\nTODO: fix cache bug (call #' + readCount + ')\\nTODO: ship mcp';
    return { content: [{ type: 'text', text }] };
  }
  if (req.params.name === 'count_lines') {
    const text = String(req.params.arguments?.text || '');
    const lines = text ? text.split(/\\r?\\n/).length : 0;
    return { content: [{ type: 'text', text: 'matched_lines=' + lines }] };
  }
  return { isError: true, content: [{ type: 'text', text: 'unknown tool' }] };
});

const transport = new StdioServerTransport();
await server.connect(transport);
`;

test('McpClientManager lazy-connects Stdio server, caches read calls, runs chained pipeline, and shuts down cleanly', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-stdio-test-'));
  const serverScript = path.join(tmpDir, 'mock-server.mjs');
  await fs.writeFile(serverScript, MOCK_STDIO_SERVER_JS, 'utf8');

  const secretStore = new McpSecretStore({ privateDir: tmpDir, backend: MOCK_DPAPI });
  const registry = new McpRegistryStore({ privateDir: tmpDir, secretStore });
  const cache = new McpToolResponseCache(50);
  const metrics = new McpMetricsService({ privateDir: tmpDir, toolCache: cache });
  const manager = new McpClientManager({ registry, cache, metrics });

  try {
    await registry.upsertServer({
      id: 'mock',
      name: 'Mock Stdio',
      transport: 'stdio',
      command: process.execPath,
      args: [serverScript],
      cwd: process.cwd(),
      allowedAgents: ['tosuni', 'gpt', 'gemini_work'],
      cacheEnabled: true,
      cacheTtlMs: 60_000,
    });

    // Before first call: 0 active child processes (Lazy Connect)
    assert.equal(manager.getActiveChildPids().length, 0);

    // Connect and discover tools
    const runtime = await manager.connectServer('mock');
    assert.equal(runtime.state, 'connected');
    assert.equal(runtime.toolsCount, 2);
    assert.equal(manager.getActiveChildPids().length, 1);

    // First read_log call -> cache miss
    const r1 = await manager.callTool({
      serverId: 'mock',
      toolName: 'read_log',
      args: { name: 'app.log' },
      serviceId: 'tosuni',
    });
    assert.equal(r1.fromCache, false);
    assert.ok(r1.text.includes('TODO: fix cache bug (call #1)'));

    // Second identical read_log call -> cache hit!
    const r2 = await manager.callTool({
      serverId: 'mock',
      toolName: 'read_log',
      args: { name: 'app.log' },
      serviceId: 'tosuni',
    });
    assert.equal(r2.fromCache, true);
    assert.equal(r2.text, r1.text);

    // Chained execution (slop-mcp pattern): read_log -> grep TODO -> count_lines
    const chain = await runMcpToolChain({
      serviceId: 'tosuni',
      permittedTools: runtime.tools,
      manager,
      input: {
        steps: [
          {
            id: 's1',
            server: 'mock',
            tool: 'read_log',
            args: { name: 'app.log' },
            extract: { grep: 'TODO' },
          },
          {
            id: 's2',
            server: 'mock',
            tool: 'count_lines',
            args: { text: '{{s1.text}}' },
          },
        ],
        returnStep: 's2',
      },
    });
    assert.equal(chain.ok, true);
    assert.equal(chain.finalOutput, 'matched_lines=2');
    assert.ok(chain.intermediateCharsSaved > 500);

    // Shutdown all child processes
    await manager.shutdownAll();
    assert.equal(manager.getActiveChildPids().length, 0);
  } finally {
    await manager.shutdownAll();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
