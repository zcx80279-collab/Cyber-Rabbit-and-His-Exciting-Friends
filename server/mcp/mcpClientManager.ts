import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import type { AIServiceId } from '../../src/modules/controlCenter/types/controlCenter.ts';
import type {
  McpConnectionState,
  McpServerConfig,
  McpServerRuntimeStatus,
  McpServerView,
  McpToolInfo,
} from '../../src/modules/controlCenter/types/mcp.ts';
import { sanitizeSecretPayload } from '../controlCenter/security/secretSanitizer.ts';
import { defaultMcpMetricsService, type McpMetricsService } from './mcpMetricsService.ts';
import { defaultMcpRegistryStore, type McpRegistryStore } from './mcpRegistryStore.ts';
import {
  defaultMcpToolCache,
  isLikelyMutationTool,
  type McpToolResponseCache,
} from './mcpToolCache.ts';

const MAX_TOOL_OUTPUT_CHARS = 30_000;

export function buildMcpToolFullName(serverId: string, toolName: string): string {
  const safeServer = serverId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeTool = toolName.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `mcp__${safeServer}__${safeTool}`.slice(0, 63);
}

interface ActiveServerSession {
  serverId: string;
  client: Client;
  transport: StdioClientTransport | StreamableHTTPClientTransport | SSEClientTransport;
  state: McpConnectionState;
  connectedAt: string | null;
  lastUsedAt: string | null;
  lastError: string | null;
  pid: number | null;
  tools: McpToolInfo[];
  idleTimer: ReturnType<typeof setTimeout> | null;
}

function serializeToolResult(rawResult: unknown): string {
  if (!rawResult || typeof rawResult !== 'object') {
    return String(rawResult ?? '');
  }
  const res = rawResult as {
    content?: Array<{ type?: string; text?: string; data?: string; mimeType?: string; resource?: { text?: string; uri?: string } }>;
    structuredContent?: unknown;
    isError?: boolean;
  };
  const parts: string[] = [];
  if (Array.isArray(res.content)) {
    for (const item of res.content) {
      if (!item || typeof item !== 'object') continue;
      if (item.type === 'text' && typeof item.text === 'string') {
        parts.push(item.text);
      } else if (item.type === 'resource' && item.resource?.text) {
        parts.push(item.resource.text);
      } else if (item.type === 'image') {
        parts.push(`[image: ${item.mimeType || 'unknown'}]`);
      } else {
        parts.push(JSON.stringify(item));
      }
    }
  }
  if (parts.length === 0 && res.structuredContent !== undefined) {
    parts.push(JSON.stringify(res.structuredContent));
  }
  if (parts.length === 0) {
    parts.push(JSON.stringify(rawResult));
  }
  let joined = parts.join('\n');
  if (res.isError) {
    joined = `[MCP 도구 오류] ${joined}`;
  }
  if (joined.length > MAX_TOOL_OUTPUT_CHARS) {
    joined = `${joined.slice(0, MAX_TOOL_OUTPUT_CHARS)}\n...(출력 ${joined.length - MAX_TOOL_OUTPUT_CHARS}자 생략됨)`;
  }
  return joined;
}

export class McpClientManager {
  private readonly registry: McpRegistryStore;
  private readonly cache: McpToolResponseCache;
  private readonly metrics: McpMetricsService;
  private readonly sessions = new Map<string, ActiveServerSession>();
  private readonly connectingPromises = new Map<string, Promise<McpServerRuntimeStatus>>();
  private readonly lastErrors = new Map<string, string>();

  constructor(options?: {
    registry?: McpRegistryStore;
    cache?: McpToolResponseCache;
    metrics?: McpMetricsService;
  }) {
    this.registry = options?.registry || defaultMcpRegistryStore;
    this.cache = options?.cache || defaultMcpToolCache;
    this.metrics = options?.metrics || defaultMcpMetricsService;
  }

  getRegistry(): McpRegistryStore {
    return this.registry;
  }

  getCache(): McpToolResponseCache {
    return this.cache;
  }

  getMetrics(): McpMetricsService {
    return this.metrics;
  }

  getActiveChildPids(): number[] {
    const pids: number[] = [];
    for (const session of this.sessions.values()) {
      if (session.state === 'connected' && typeof session.pid === 'number' && session.pid > 0) {
        pids.push(session.pid);
      }
    }
    return pids;
  }

  private scheduleIdleDisconnect(serverId: string, idleTimeoutMs: number): void {
    const session = this.sessions.get(serverId);
    if (!session) return;
    if (session.idleTimer) {
      clearTimeout(session.idleTimer);
      session.idleTimer = null;
    }
    if (idleTimeoutMs > 0) {
      session.idleTimer = setTimeout(() => {
        void this.disconnectServer(serverId);
      }, idleTimeoutMs);
      session.idleTimer.unref?.();
    }
  }

  private buildRuntimeStatus(
    serverId: string,
    cachedTools: McpToolInfo[] = []
  ): McpServerRuntimeStatus {
    const session = this.sessions.get(serverId);
    if (session) {
      return {
        serverId,
        state: session.state,
        lastError: session.lastError,
        connectedAt: session.connectedAt,
        lastUsedAt: session.lastUsedAt,
        pid: session.pid,
        toolsCount: session.tools.length,
        tools: session.tools,
        fromCatalogCache: false,
      };
    }
    return {
      serverId,
      state: this.lastErrors.has(serverId) ? 'error' : 'disconnected',
      lastError: this.lastErrors.get(serverId) ?? null,
      connectedAt: null,
      lastUsedAt: null,
      pid: null,
      toolsCount: cachedTools.length,
      tools: cachedTools,
      fromCatalogCache: cachedTools.length > 0,
    };
  }

  async listServerViews(): Promise<McpServerView[]> {
    const [servers, catalog] = await Promise.all([
      this.registry.listServers(),
      this.registry.readCatalogCache(),
    ]);
    const secretStore = this.registry.getSecretStore();
    return Promise.all(
      servers.map(async (server) => {
        const masked = await secretStore.getMaskedSecrets(server.id);
        const cachedTools = catalog.servers[server.id]?.tools ?? [];
        return {
          ...server,
          maskedEnv: masked.maskedEnv,
          maskedHeaders: masked.maskedHeaders,
          runtime: this.buildRuntimeStatus(server.id, cachedTools),
        };
      })
    );
  }

  async connectServer(serverId: string): Promise<McpServerRuntimeStatus> {
    const inFlight = this.connectingPromises.get(serverId);
    if (inFlight) return inFlight;

    const promise = this.doConnectServer(serverId).finally(() => {
      this.connectingPromises.delete(serverId);
    });
    this.connectingPromises.set(serverId, promise);
    return promise;
  }

  private async doConnectServer(serverId: string): Promise<McpServerRuntimeStatus> {
    const config = await this.registry.getServer(serverId);
    if (!config) {
      throw new Error(`등록되지 않은 MCP 서버입니다: ${serverId}`);
    }

    // Close existing session if reconnecting
    if (this.sessions.has(serverId)) {
      await this.disconnectServer(serverId);
    }

    const secrets = await this.registry.getSecretStore().getServerSecrets(serverId);
    const client = new Client(
      { name: 'cyber-rabbit-os', version: '1.0.0' },
      { capabilities: {} }
    );

    let transport: StdioClientTransport | StreamableHTTPClientTransport | SSEClientTransport;
    let stderrBuffer = '';

    try {
      if (config.transport === 'stdio') {
        if (!config.command) {
          throw new Error('Stdio 서버의 실행 명령어가 비어 있습니다.');
        }
        const mergedEnv: Record<string, string> = {};
        for (const [k, v] of Object.entries(process.env)) {
          if (typeof v === 'string') mergedEnv[k] = v;
        }
        for (const [k, v] of Object.entries(secrets.env)) {
          mergedEnv[k] = v;
        }

        const stdioTransport = new StdioClientTransport({
          command: config.command,
          args: config.args || [],
          cwd: config.cwd || undefined,
          env: mergedEnv,
          stderr: 'pipe',
        });

        stdioTransport.stderr?.on('data', (chunk: Buffer | string) => {
          stderrBuffer = `${stderrBuffer}${String(chunk)}`.slice(-1200);
        });
        transport = stdioTransport;
      } else if (config.transport === 'streamable-http') {
        if (!config.url) {
          throw new Error('Streamable HTTP 서버 URL이 비어 있습니다.');
        }
        transport = new StreamableHTTPClientTransport(new URL(config.url), {
          requestInit:
            Object.keys(secrets.headers).length > 0 ? { headers: secrets.headers } : undefined,
        });
      } else {
        if (!config.url) {
          throw new Error('SSE 서버 URL이 비어 있습니다.');
        }
        transport = new SSEClientTransport(new URL(config.url), {
          requestInit:
            Object.keys(secrets.headers).length > 0 ? { headers: secrets.headers } : undefined,
        });
      }

      const connectTimeout = Math.min(config.timeoutMs || 30_000, 30_000);
      await Promise.race([
        client.connect(transport),
        new Promise<never>((_, reject) => {
          const timer = setTimeout(
            () => reject(new Error(`MCP 서버 연결 시간 초과 (${connectTimeout}ms)`)),
            connectTimeout
          );
          timer.unref?.();
        }),
      ]);

      const listed = await client.listTools();
      const nonCacheableSet = new Set(config.nonCacheableTools || []);
      const tools: McpToolInfo[] = (listed.tools || []).map((t) => ({
        serverId: config.id,
        serverName: config.name,
        name: t.name,
        fullName: buildMcpToolFullName(config.id, t.name),
        description: String(t.description || '').trim(),
        inputSchema: (t.inputSchema && typeof t.inputSchema === 'object'
          ? t.inputSchema
          : { type: 'object', properties: {} }) as Record<string, unknown>,
        isMutation:
          nonCacheableSet.has(t.name) || isLikelyMutationTool(t.name, String(t.description || '')),
      }));

      const now = new Date().toISOString();
      const pid = transport instanceof StdioClientTransport ? (transport.pid ?? null) : null;
      const session: ActiveServerSession = {
        serverId: config.id,
        client,
        transport,
        state: 'connected',
        connectedAt: now,
        lastUsedAt: now,
        lastError: null,
        pid,
        tools,
        idleTimer: null,
      };
      this.sessions.set(config.id, session);
      this.lastErrors.delete(config.id);
      this.scheduleIdleDisconnect(config.id, config.idleTimeoutMs);

      await this.registry.writeCachedCatalog(config.id, tools);
      return this.buildRuntimeStatus(config.id, tools);
    } catch (error) {
      try {
        await client.close();
      } catch {
        // Ignore cleanup failure
      }
      const rawMsg = error instanceof Error ? error.message : String(error);
      const detail = stderrBuffer.trim() ? `${rawMsg} (${stderrBuffer.trim().slice(-240)})` : rawMsg;
      const sanitized = String(sanitizeSecretPayload(detail, Object.values(secrets.env)));
      this.lastErrors.set(serverId, sanitized);
      throw new Error(sanitized);
    }
  }

  async disconnectServer(serverId: string): Promise<void> {
    const session = this.sessions.get(serverId);
    if (!session) return;
    if (session.idleTimer) {
      clearTimeout(session.idleTimer);
      session.idleTimer = null;
    }
    this.sessions.delete(serverId);
    try {
      await session.client.close();
    } catch {
      // Ignore close error
    }
  }

  /**
   * Returns all tools available for `serviceId` across enabled servers.
   * Lazy-tool optimization: uses cached tool catalog without spawning disconnected servers!
   * Only connects a server if it has no cached catalog yet.
   */
  async getAvailableToolsForAgent(serviceId: AIServiceId): Promise<McpToolInfo[]> {
    const [servers, catalog] = await Promise.all([
      this.registry.listServers(),
      this.registry.readCatalogCache(),
    ]);
    const eligible = servers.filter(
      (s) => s.enabled && s.allowedAgents.includes(serviceId)
    );
    const tools: McpToolInfo[] = [];

    for (const server of eligible) {
      const active = this.sessions.get(server.id);
      if (active && active.state === 'connected') {
        tools.push(...active.tools);
        continue;
      }
      const cached = catalog.servers[server.id]?.tools;
      if (Array.isArray(cached) && cached.length > 0) {
        tools.push(...cached);
        continue;
      }
      // First time this enabled server has ever been used: connect once to discover catalog.
      try {
        const status = await this.connectServer(server.id);
        tools.push(...status.tools);
      } catch {
        // Don't block AI execution if one MCP server is unreachable.
      }
    }

    return tools;
  }

  /**
   * Calls an MCP tool with Lazy Connect, LRU+TTL cache (for non-mutation tools), timeout, and secret sanitization.
   */
  async callTool(params: {
    serverId: string;
    toolName: string;
    args: Record<string, unknown>;
    serviceId?: AIServiceId;
    bypassCache?: boolean;
  }): Promise<{ text: string; fromCache: boolean; durationMs: number }> {
    const start = Date.now();
    const config = await this.registry.getServer(params.serverId);
    if (!config || !config.enabled) {
      throw new Error(`비활성화되었거나 존재하지 않는 MCP 서버입니다: ${params.serverId}`);
    }
    if (params.serviceId && !config.allowedAgents.includes(params.serviceId)) {
      throw new Error(`'${params.serviceId}' 에이전트는 '${config.name}' MCP 서버 접근 권한이 없습니다.`);
    }

    const args = params.args && typeof params.args === 'object' ? params.args : {};
    const nonCacheable =
      params.bypassCache ||
      !config.cacheEnabled ||
      (config.nonCacheableTools || []).includes(params.toolName) ||
      isLikelyMutationTool(params.toolName);

    if (!nonCacheable) {
      const cached = this.cache.get(params.serverId, params.toolName, args);
      if (cached !== null) {
        if (params.serviceId) {
          this.metrics.recordCacheEvent(params.serviceId, true, cached.length);
        }
        return { text: cached, fromCache: true, durationMs: Date.now() - start };
      }
      if (params.serviceId) {
        this.metrics.recordCacheEvent(params.serviceId, false, 0);
      }
    }

    // Lazy connect on demand
    let session = this.sessions.get(params.serverId);
    if (!session || session.state !== 'connected') {
      await this.connectServer(params.serverId);
      session = this.sessions.get(params.serverId);
    }
    if (!session || session.state !== 'connected') {
      throw new Error(`MCP 서버에 연결할 수 없습니다: ${config.name}`);
    }

    session.lastUsedAt = new Date().toISOString();
    this.scheduleIdleDisconnect(params.serverId, config.idleTimeoutMs);

    const timeoutMs = config.timeoutMs || 30_000;
    const rawResult = await Promise.race([
      session.client.callTool({
        name: params.toolName,
        arguments: args,
      }),
      new Promise<never>((_, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`MCP 도구 호출 시간 초과 (${params.toolName}, ${timeoutMs}ms)`)),
          timeoutMs
        );
        timer.unref?.();
      }),
    ]);

    const secrets = await this.registry.getSecretStore().getServerSecrets(params.serverId);
    const extraSecrets = [...Object.values(secrets.env), ...Object.values(secrets.headers)];
    const serialized = String(sanitizeSecretPayload(serializeToolResult(rawResult), extraSecrets));

    if (!nonCacheable && !serialized.startsWith('[MCP 도구 오류]')) {
      this.cache.set(params.serverId, params.toolName, args, serialized, config.cacheTtlMs || 60_000);
    }

    return {
      text: serialized,
      fromCache: false,
      durationMs: Date.now() - start,
    };
  }

  async shutdownAll(): Promise<void> {
    const ids = Array.from(this.sessions.keys());
    await Promise.allSettled(ids.map((id) => this.disconnectServer(id)));
  }
}

export const defaultMcpClientManager = new McpClientManager();
