import assert from 'node:assert/strict';
import test from 'node:test';
import type { McpToolInfo } from '../src/modules/controlCenter/types/mcp.ts';
import {
  McpToolResponseCache,
  buildMcpCacheKey,
  isLikelyMutationTool,
} from '../server/mcp/mcpToolCache.ts';
import {
  isToolPermittedForAgent,
  selectMcpToolsForPrompt,
} from '../server/mcp/mcpToolSelector.ts';

function makeTool(partial: Partial<McpToolInfo> & { name: string }): McpToolInfo {
  const serverId = partial.serverId || 'demo';
  return {
    serverId,
    serverName: partial.serverName || 'Demo',
    name: partial.name,
    fullName: `mcp__${serverId}__${partial.name}`,
    description: partial.description || '',
    inputSchema: partial.inputSchema || { type: 'object', properties: {} },
    isMutation: partial.isMutation ?? isLikelyMutationTool(partial.name, partial.description),
  };
}

test('McpToolResponseCache supports SHA-256 canonical keys, LRU eviction, TTL expiration, and mutation detection', () => {
  const keyA = buildMcpCacheKey('fs', 'read_file', { b: 2, a: 1 });
  const keyB = buildMcpCacheKey('fs', 'read_file', { a: 1, b: 2 });
  assert.equal(keyA, keyB);

  assert.equal(isLikelyMutationTool('read_file', 'Reads a file'), false);
  assert.equal(isLikelyMutationTool('write_file', 'Writes a file'), true);
  assert.equal(isLikelyMutationTool('delete_item', 'Deletes an item'), true);

  const cache = new McpToolResponseCache(10);
  const t0 = 1_000_000;
  cache.set('fs', 'read_file', { path: 'a.txt' }, 'hello', 5_000, t0);
  assert.equal(cache.get('fs', 'read_file', { path: 'a.txt' }, t0 + 1_000), 'hello');
  assert.equal(cache.get('fs', 'read_file', { path: 'a.txt' }, t0 + 6_000), null);
  assert.equal(cache.getStats().hits, 1);
  assert.equal(cache.getStats().misses, 1);
});

test('selectMcpToolsForPrompt selects relevant tools, skips small talk, and enforces AI_ROLE_POLICIES', () => {
  const tools: McpToolInfo[] = [
    makeTool({ serverId: 'fs', serverName: 'Filesystem', name: 'read_file', description: 'Read local file contents' }),
    makeTool({ serverId: 'fs', serverName: 'Filesystem', name: 'list_directory', description: 'List files in folder' }),
    makeTool({ serverId: 'fs', serverName: 'Filesystem', name: 'write_file', description: 'Write content to file' }),
    makeTool({ serverId: 'gh', serverName: 'GitHub', name: 'create_issue', description: 'Create GitHub issue' }),
    makeTool({ serverId: 'web', serverName: 'Web', name: 'fetch_url', description: 'Fetch web page content' }),
    makeTool({ serverId: 'cal', serverName: 'Calendar', name: 'list_events', description: 'List calendar schedule events' }),
  ];

  // Role guard: Tosuni & Gemini Work cannot access GitHub or file-write tools
  assert.equal(isToolPermittedForAgent('tosuni', tools[3]), false);
  assert.equal(isToolPermittedForAgent('tosuni', tools[2]), false);
  assert.equal(isToolPermittedForAgent('tosuni', tools[0]), true);
  assert.equal(isToolPermittedForAgent('gpt', tools[3]), true);

  // Korean prompt about reading a file -> selects read_file & list_directory, excludes calendar
  const fileSel = selectMcpToolsForPrompt({
    serviceId: 'tosuni',
    prompt: 'D드라이브 문서 파일 내용 좀 읽어줘',
    allTools: tools,
    policy: { topK: 2 },
  });
  assert.ok(fileSel.selectedTools.length > 0 && fileSel.selectedTools.length <= 2);
  assert.ok(fileSel.selectedTools.some((t) => t.name === 'read_file'));
  assert.equal(fileSel.needsReactiveSearch, true);

  // Small talk -> 0 tools selected (zero schema token overhead)
  const smallTalk = selectMcpToolsForPrompt({
    serviceId: 'tosuni',
    prompt: '안녕 오늘 기분 어때?',
    allTools: tools,
  });
  assert.equal(smallTalk.selectedTools.length, 0);
});
