import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AIServiceId } from '../src/modules/controlCenter/types/controlCenter.ts';
import { McpClientManager } from '../server/mcp/mcpClientManager.ts';
import { McpMetricsService, estimateTokens } from '../server/mcp/mcpMetricsService.ts';
import { runMcpToolChain } from '../server/mcp/mcpPipelineRunner.ts';
import { McpRegistryStore } from '../server/mcp/mcpRegistryStore.ts';
import { McpSecretStore, type McpDpapiBackend } from '../server/mcp/mcpSecretStore.ts';
import { prepareMcpContextForAgent } from '../server/mcp/mcpToolBridge.ts';
import { McpToolResponseCache } from '../server/mcp/mcpToolCache.ts';

const MOCK_DPAPI: McpDpapiBackend = {
  protect: async (s) => Buffer.from(s, 'utf8').toString('base64'),
  unprotect: async (b) => Buffer.from(b, 'base64').toString('utf8'),
};

const sdkRoot = path.resolve(process.cwd(), 'node_modules/@modelcontextprotocol/sdk/dist/esm');
const serverImport = pathToFileURL(path.join(sdkRoot, 'server/index.js')).href;
const stdioImport = pathToFileURL(path.join(sdkRoot, 'server/stdio.js')).href;
const typesImport = pathToFileURL(path.join(sdkRoot, 'types.js')).href;

const BENCH_SERVER_JS = `
import { Server } from '${serverImport}';
import { StdioServerTransport } from '${stdioImport}';
import { CallToolRequestSchema, ListToolsRequestSchema } from '${typesImport}';

const tools = [
  { name: 'read_file', description: 'Read local document file content by path', inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'Target file path' } }, required: ['path'] } },
  { name: 'list_directory', description: 'List files and folders in a directory', inputSchema: { type: 'object', properties: { path: { type: 'string' } } } },
  { name: 'search_files', description: 'Search files matching a keyword pattern', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } },
  { name: 'count_matches', description: 'Count matching lines in provided text payload', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
  { name: 'write_file', description: 'Write content to local file', inputSchema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } } } },
  { name: 'fetch_url', description: 'Fetch web page content from URL', inputSchema: { type: 'object', properties: { url: { type: 'string' } } } },
  { name: 'web_search', description: 'Search internet web results by query', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } },
  { name: 'notion_search', description: 'Search Notion workspace pages and databases', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } },
  { name: 'notion_read_page', description: 'Read a Notion page body', inputSchema: { type: 'object', properties: { pageId: { type: 'string' } } } },
  { name: 'calendar_list_events', description: 'List Google Calendar schedule events', inputSchema: { type: 'object', properties: { date: { type: 'string' } } } },
  { name: 'gmail_list_messages', description: 'List Gmail email messages', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } },
  { name: 'drive_list_files', description: 'List Google Drive files', inputSchema: { type: 'object', properties: { folderId: { type: 'string' } } } },
  { name: 'github_list_issues', description: 'List GitHub repository issues', inputSchema: { type: 'object', properties: { repo: { type: 'string' } } } },
  { name: 'github_create_issue', description: 'Create a GitHub issue in repository', inputSchema: { type: 'object', properties: { repo: { type: 'string' }, title: { type: 'string' } } } },
  { name: 'memory_list', description: 'List saved knowledge graph memories', inputSchema: { type: 'object', properties: {} } },
  { name: 'memory_search', description: 'Search saved memories and notes', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } },
  { name: 'sqlite_query', description: 'Run read-only SQLite database query', inputSchema: { type: 'object', properties: { sql: { type: 'string' } } } },
  { name: 'slack_list_channels', description: 'List Slack workspace channels', inputSchema: { type: 'object', properties: {} } },
  { name: 'time_now', description: 'Get current local date and timezone clock', inputSchema: { type: 'object', properties: { tz: { type: 'string' } } } },
  { name: 'shell_exec', description: 'Execute shell command in terminal', inputSchema: { type: 'object', properties: { cmd: { type: 'string' } } } },
];

const server = new Server({ name: 'bench-mcp', version: '1.0.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
server.setRequestHandler(CallToolRequestSchema, async (req) => {
  if (req.params.name === 'read_file') {
    const bigLog = Array.from({ length: 120 }, (_, i) => 'INFO [2026-12-10] entry #' + i + ' status=ok detail=abcdefghijklmnopqrstuvwxyz').join('\\n')
      + '\\nTODO: verify mcp token savings\\nTODO: verify cpu and memory footprint';
    return { content: [{ type: 'text', text: bigLog }] };
  }
  if (req.params.name === 'count_matches') {
    const text = String(req.params.arguments?.text || '');
    const count = text ? text.split(/\\r?\\n/).length : 0;
    return { content: [{ type: 'text', text: JSON.stringify({ matches: count }) }] };
  }
  return { content: [{ type: 'text', text: 'ok:' + req.params.name }] };
});

const transport = new StdioServerTransport();
await server.connect(transport);
`;

const mb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(2)} MB`;

async function main() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-bench-'));
  const scriptPath = path.join(tmpDir, 'bench-server.mjs');
  await fs.writeFile(scriptPath, BENCH_SERVER_JS, 'utf8');

  const secretStore = new McpSecretStore({ privateDir: tmpDir, backend: MOCK_DPAPI });
  const registry = new McpRegistryStore({ privateDir: tmpDir, secretStore });
  const cache = new McpToolResponseCache(200);
  const metrics = new McpMetricsService({ privateDir: tmpDir, toolCache: cache });
  const manager = new McpClientManager({ registry, cache, metrics });

  try {
    // 1. Baseline (Before MCP)
    const baseline = await metrics.captureBaseline();

    await registry.upsertServer({
      id: 'bench',
      name: 'Benchmark 20-Tool MCP',
      transport: 'stdio',
      command: process.execPath,
      args: [scriptPath],
      cwd: process.cwd(),
      allowedAgents: ['tosuni', 'gpt', 'gemini_work'],
      cacheEnabled: true,
      cacheTtlMs: 60_000,
    });

    // 2. Idle (Registered, Lazy Connect not triggered)
    const idle = await metrics.captureSnapshot('idle', manager.getActiveChildPids());

    // 3. Active: connect & evaluate per-AI token comparison
    const runtime = await manager.connectServer('bench');
    const active = await metrics.captureSnapshot('active', manager.getActiveChildPids());

    const scenarios: Array<{ serviceId: AIServiceId; prompt: string }> = [
      { serviceId: 'tosuni', prompt: '로컬 문서 파일에서 TODO 항목만 읽어줘' },
      { serviceId: 'gpt', prompt: '깃허브 이슈 목록 확인하고 문서 파일 찾아줘' },
      { serviceId: 'gemini_work', prompt: '구글 캘린더 일정과 지메일 메시지 조회해줘' },
    ];

    const aiRows: Array<{
      serviceId: AIServiceId;
      permittedCount: number;
      selectedCount: number;
      naiveSchemaTokens: number;
      selectedSchemaTokens: number;
      schemaSavingsPct: string;
      smallTalkSchemaTokens: number;
    }> = [];

    for (const s of scenarios) {
      const prepared = await prepareMcpContextForAgent({
        serviceId: s.serviceId,
        prompt: s.prompt,
        manager,
      });
      const smallTalk = await prepareMcpContextForAgent({
        serviceId: s.serviceId,
        prompt: '안녕 오늘 날씨 어때?',
        manager,
      });
      const pct =
        prepared.naiveAllToolsSchemaTokens > 0
          ? (((prepared.naiveAllToolsSchemaTokens - prepared.selectedSchemaTokens) /
              prepared.naiveAllToolsSchemaTokens) *
              100).toFixed(1)
          : '0.0';
      aiRows.push({
        serviceId: s.serviceId,
        permittedCount: prepared.selection.permittedTools.length,
        selectedCount: prepared.selection.selectedTools.length,
        naiveSchemaTokens: prepared.naiveAllToolsSchemaTokens,
        selectedSchemaTokens: prepared.selectedSchemaTokens,
        schemaSavingsPct: `${pct}%`,
        smallTalkSchemaTokens: smallTalk.selectedSchemaTokens,
      });
    }

    // Cache & Chain savings test
    const firstRead = await manager.callTool({
      serverId: 'bench',
      toolName: 'read_file',
      args: { path: 'app.log' },
      serviceId: 'tosuni',
    });
    const secondRead = await manager.callTool({
      serverId: 'bench',
      toolName: 'read_file',
      args: { path: 'app.log' },
      serviceId: 'tosuni',
    });
    const chain = await runMcpToolChain({
      serviceId: 'tosuni',
      permittedTools: runtime.tools,
      manager,
      input: {
        steps: [
          { id: 's1', server: 'bench', tool: 'read_file', args: { path: 'app.log' }, extract: { grep: 'TODO' } },
          { id: 's2', server: 'bench', tool: 'count_matches', args: { text: '{{s1.text}}' } },
        ],
        returnStep: 's2',
      },
    });

    // 4. After shutdown
    await manager.shutdownAll();
    const afterShutdown = await metrics.captureSnapshot('idle', manager.getActiveChildPids());

    console.log('\n=== MCP 도입 전후 비교 벤치마크 (20개 도구 시뮬레이션) ===\n');
    console.log('[1] CPU & 메모리 사용량 비교');
    console.table([
      {
        단계: '도입 전 (Baseline)',
        본체_RSS: mb(baseline.nodeRssBytes),
        본체_Heap: mb(baseline.nodeHeapUsedBytes),
        본체_CPU_ms: baseline.nodeCpuUserMs + baseline.nodeCpuSystemMs,
        MCP_자식수: baseline.activeChildCount,
        MCP_자식_RSS: mb(baseline.childRssBytes),
      },
      {
        단계: '도입 후 대기 (Lazy)',
        본체_RSS: mb(idle.nodeRssBytes),
        본체_Heap: mb(idle.nodeHeapUsedBytes),
        본체_CPU_ms: idle.nodeCpuUserMs + idle.nodeCpuSystemMs,
        MCP_자식수: idle.activeChildCount,
        MCP_자식_RSS: mb(idle.childRssBytes),
      },
      {
        단계: '도입 후 활성 (1서버 연결)',
        본체_RSS: mb(active.nodeRssBytes),
        본체_Heap: mb(active.nodeHeapUsedBytes),
        본체_CPU_ms: active.nodeCpuUserMs + active.nodeCpuSystemMs,
        MCP_자식수: active.activeChildCount,
        MCP_자식_RSS: mb(active.childRssBytes),
      },
      {
        단계: '종료/유휴 정리 후',
        본체_RSS: mb(afterShutdown.nodeRssBytes),
        본체_Heap: mb(afterShutdown.nodeHeapUsedBytes),
        본체_CPU_ms: afterShutdown.nodeCpuUserMs + afterShutdown.nodeCpuSystemMs,
        MCP_자식수: afterShutdown.activeChildCount,
        MCP_자식_RSS: mb(afterShutdown.childRssBytes),
      },
    ]);

    console.log('[2] AI별 스키마 토큰 비교 (전체 주입 vs 업무별 자동 선별 vs 일반 대화)');
    console.table(aiRows);

    console.log('[3] 캐시(lazy-tool) & 연속 실행(slop-mcp) 절감 효과');
    console.table([
      {
        항목: '읽기 도구 2회 호출 캐시',
        첫호출_ms: firstRead.durationMs,
        재호출_ms: secondRead.durationMs,
        캐시적중: secondRead.fromCache,
        절감추정토큰: estimateTokens(secondRead.text),
      },
      {
        항목: '2단계 연속 실행 (read_file -> grep -> count)',
        원본중간데이터_자: firstRead.text.length,
        최종LLM반환_자: chain.finalOutput.length,
        중간결과절감_자: chain.intermediateCharsSaved,
        절감추정토큰: estimateTokens('x'.repeat(chain.intermediateCharsSaved)),
      },
    ]);
  } finally {
    await manager.shutdownAll();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
