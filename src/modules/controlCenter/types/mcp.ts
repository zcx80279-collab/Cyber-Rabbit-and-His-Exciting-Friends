import type { AIServiceId } from './controlCenter.ts';

export type McpTransportType = 'stdio' | 'streamable-http' | 'sse';

export type McpConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export const MCP_PHASE1_AGENTS: readonly AIServiceId[] = ['tosuni', 'gpt', 'gemini', 'gemini_work'] as const;

export interface McpServerConfig {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  transport: McpTransportType;
  /** Stdio command (e.g., npx, node, python, uvx). */
  command?: string;
  /** Stdio CLI arguments. */
  args?: string[];
  /** Optional working directory for stdio server. */
  cwd?: string;
  /** HTTP/SSE endpoint URL. */
  url?: string;
  /** Registered secret env variable names (values stored encrypted via Windows DPAPI). */
  envKeys: string[];
  /** Registered secret HTTP header names (values stored encrypted via Windows DPAPI). */
  headerKeys: string[];
  /** AI agents allowed to discover and invoke tools from this server. */
  allowedAgents: AIServiceId[];
  /** Per-tool-call timeout in milliseconds (default 30000). */
  timeoutMs: number;
  /** Auto-disconnect idle stdio/http server after this duration in ms (default 900000 = 15m). */
  idleTimeoutMs: number;
  /** Enable lazy-tool style SHA-256 LRU+TTL response caching for read-only tools. */
  cacheEnabled: boolean;
  /** Response cache TTL in milliseconds (default 60000). */
  cacheTtlMs: number;
  /** Tool names explicitly excluded from response caching. */
  nonCacheableTools: string[];
  createdAt: string;
  updatedAt: string;
}

export interface McpServerUpsertInput {
  id?: string;
  name: string;
  description?: string;
  enabled?: boolean;
  transport: McpTransportType;
  command?: string;
  args?: string[];
  cwd?: string;
  url?: string;
  /**
   * Secret env key-value pairs.
   * Empty string or undefined for an existing key preserves the previously stored encrypted secret.
   * Passing null deletes the secret key.
   */
  env?: Record<string, string | null>;
  /**
   * Secret HTTP header key-value pairs.
   * Empty string or undefined for an existing key preserves the previously stored encrypted secret.
   * Passing null deletes the secret key.
   */
  headers?: Record<string, string | null>;
  allowedAgents?: AIServiceId[];
  timeoutMs?: number;
  idleTimeoutMs?: number;
  cacheEnabled?: boolean;
  cacheTtlMs?: number;
  nonCacheableTools?: string[];
}

export interface McpToolInfo {
  serverId: string;
  serverName: string;
  name: string;
  /** Collision-safe sanitized full name: mcp__<serverId>__<toolName> */
  fullName: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** True if the tool is detected as state-mutating (excluded from response cache). */
  isMutation: boolean;
}

export interface McpServerRuntimeStatus {
  serverId: string;
  state: McpConnectionState;
  lastError: string | null;
  connectedAt: string | null;
  lastUsedAt: string | null;
  pid: number | null;
  toolsCount: number;
  tools: McpToolInfo[];
  fromCatalogCache: boolean;
}

export interface McpServerView extends McpServerConfig {
  maskedEnv: Record<string, string>;
  maskedHeaders: Record<string, string>;
  runtime: McpServerRuntimeStatus;
}

export interface McpSelectionPolicy {
  topK: number;
  minScore: number;
  enableChainTool: boolean;
  enableReactiveSearch: boolean;
}

export interface McpAgentTokenMetrics {
  serviceId: AIServiceId;
  callCount: number;
  mcpEnabledCallCount: number;
  /** Actual or estimated prompt tokens sent to the model. */
  promptTokens: number;
  /** Actual or estimated completion tokens returned by the model. */
  completionTokens: number;
  /** Total tokens (prompt + completion). */
  totalTokens: number;
  /** Whether prompt/completion counts are provider-reported ('exact') or char-estimated ('estimated'). */
  measurementMode: 'exact' | 'estimated';
  /** Estimated tokens if ALL registered tools had been injected naively on every MCP-enabled call. */
  naiveAllToolsSchemaTokens: number;
  /** Estimated tokens actually spent on auto-selected (Top-K) tool schemas. */
  selectedSchemaTokens: number;
  /** Estimated tokens saved by lazy-tool response caching. */
  cacheSavedTokens: number;
  /** Estimated intermediate tokens kept out of LLM context by slop-mcp style mcp_run_chain. */
  chainSavedTokens: number;
  cacheHits: number;
  cacheMisses: number;
  chainExecutions: number;
  lastUpdatedAt: string | null;
}

export interface McpResourceSnapshot {
  timestamp: string;
  phase: 'baseline' | 'idle' | 'active';
  nodeRssBytes: number;
  nodeHeapUsedBytes: number;
  nodeCpuUserMs: number;
  nodeCpuSystemMs: number;
  activeChildCount: number;
  childRssBytes: number;
  childCpuMs: number;
}

export interface McpMetricsReport {
  baseline: McpResourceSnapshot | null;
  current: McpResourceSnapshot;
  agents: Record<string, McpAgentTokenMetrics>;
  cacheStats: {
    size: number;
    maxEntries: number;
    hits: number;
    misses: number;
    hitRate: number;
  };
  updatedAt: string;
}
