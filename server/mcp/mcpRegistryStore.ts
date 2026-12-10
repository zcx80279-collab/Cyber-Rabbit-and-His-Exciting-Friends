import fs from 'node:fs/promises';
import path from 'node:path';
import type { AIServiceId } from '../../src/modules/controlCenter/types/controlCenter.ts';
import {
  MCP_PHASE1_AGENTS,
  type McpServerConfig,
  type McpServerUpsertInput,
  type McpToolInfo,
  type McpTransportType,
} from '../../src/modules/controlCenter/types/mcp.ts';
import {
  McpSecretStore,
  defaultMcpSecretStore,
  resolveMcpPrivateDir,
} from './mcpSecretStore.ts';

const SERVERS_FILENAME = 'mcp-servers.json';
const CATALOG_CACHE_FILENAME = 'mcp-tool-catalog-cache.json';

const VALID_TRANSPORTS = new Set<McpTransportType>(['stdio', 'streamable-http', 'sse']);
const VALID_AGENTS = new Set<AIServiceId>(['tosuni', 'gpt', 'gemini_work', 'gemini', 'claude', 'antigravity']);

export interface McpCatalogCacheFile {
  servers: Record<
    string,
    {
      updatedAt: string;
      tools: McpToolInfo[];
    }
  >;
}

interface McpServersFile {
  version: 1;
  servers: McpServerConfig[];
  updatedAt: string;
}

export function sanitizeServerId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return cleaned;
}

function normalizeAllowedAgents(agents?: AIServiceId[]): AIServiceId[] {
  if (!Array.isArray(agents)) {
    return [...MCP_PHASE1_AGENTS];
  }
  const filtered = Array.from(new Set(agents.filter((a): a is AIServiceId => VALID_AGENTS.has(a))));
  return filtered;
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export class McpRegistryStore {
  private readonly privateDir: string;
  private readonly serversPath: string;
  private readonly backupPath: string;
  private readonly catalogPath: string;
  private readonly secretStore: McpSecretStore;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(options?: { privateDir?: string | null; secretStore?: McpSecretStore }) {
    this.privateDir = resolveMcpPrivateDir(options?.privateDir);
    this.serversPath = path.join(this.privateDir, SERVERS_FILENAME);
    this.backupPath = `${this.serversPath}.bak`;
    this.catalogPath = path.join(this.privateDir, CATALOG_CACHE_FILENAME);
    this.secretStore = options?.secretStore || defaultMcpSecretStore;
  }

  getSecretStore(): McpSecretStore {
    return this.secretStore;
  }

  private async readServersFile(filePath: string): Promise<McpServersFile | null> {
    let raw: string;
    try {
      raw = await fs.readFile(filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    const parsed = JSON.parse(raw) as McpServersFile;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.servers)) {
      throw new Error('MCP 서버 설정 파일이 손상되었습니다.');
    }
    return parsed;
  }

  private async loadServersFile(): Promise<McpServersFile> {
    try {
      const primary = await this.readServersFile(this.serversPath);
      if (primary) return primary;
      const backup = await this.readServersFile(this.backupPath);
      if (backup) return backup;
      return { version: 1, servers: [], updatedAt: new Date().toISOString() };
    } catch (error) {
      const backup = await this.readServersFile(this.backupPath).catch(() => null);
      if (backup) return backup;
      throw error;
    }
  }

  private async saveServersFile(servers: McpServerConfig[]): Promise<void> {
    const job = this.writeQueue.then(async () => {
      await fs.mkdir(this.privateDir, { recursive: true });
      const payload: McpServersFile = {
        version: 1,
        servers,
        updatedAt: new Date().toISOString(),
      };
      if (await this.readServersFile(this.serversPath).catch(() => null)) {
        await fs.copyFile(this.serversPath, this.backupPath);
      }
      const tmp = `${this.serversPath}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(payload, null, 2), 'utf8');
      await fs.rename(tmp, this.serversPath);
    });
    this.writeQueue = job.catch(() => {});
    return job;
  }

  async listServers(): Promise<McpServerConfig[]> {
    const file = await this.loadServersFile();
    return file.servers;
  }

  async getServer(serverId: string): Promise<McpServerConfig | null> {
    const servers = await this.listServers();
    return servers.find((s) => s.id === serverId) ?? null;
  }

  async upsertServer(input: McpServerUpsertInput): Promise<McpServerConfig> {
    const name = String(input.name || '').trim();
    if (!name) {
      throw new Error('MCP 서버 이름을 입력해 주세요.');
    }
    const transport = input.transport;
    if (!VALID_TRANSPORTS.has(transport)) {
      throw new Error(`지원하지 않는 MCP 전송 방식입니다: ${String(transport)}`);
    }

    const id = sanitizeServerId(input.id || name);
    if (!id) {
      throw new Error('유효한 MCP 서버 ID를 생성할 수 없습니다. 영문/숫자 ID를 입력해 주세요.');
    }

    let command: string | undefined;
    let args: string[] | undefined;
    let cwd: string | undefined;
    let url: string | undefined;

    if (transport === 'stdio') {
      command = String(input.command || '').trim();
      if (!command) {
        throw new Error('Stdio 방식 MCP 서버는 실행 명령어(command)가 필수입니다.');
      }
      args = Array.isArray(input.args)
        ? input.args.map((a) => String(a)).filter((a) => a.length > 0)
        : [];
      const rawCwd = String(input.cwd || '').trim();
      cwd = rawCwd || undefined;
    } else {
      const rawUrl = String(input.url || '').trim();
      if (!rawUrl) {
        throw new Error('HTTP/SSE 방식 MCP 서버는 URL이 필수입니다.');
      }
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rawUrl);
      } catch {
        throw new Error('유효한 MCP 서버 URL 형식이 아닙니다.');
      }
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new Error('MCP 서버 URL은 http:// 또는 https://만 허용됩니다.');
      }
      url = parsedUrl.toString();
    }

    const servers = await this.listServers();
    const existingIdx = servers.findIndex((s) => s.id === id);
    const existing = existingIdx >= 0 ? servers[existingIdx] : null;

    const secretKeys = await this.secretStore.updateServerSecrets(id, {
      env: input.env,
      headers: input.headers,
    });

    const now = new Date().toISOString();
    const record: McpServerConfig = {
      id,
      name,
      description: String(input.description ?? existing?.description ?? '').trim(),
      enabled: input.enabled ?? existing?.enabled ?? true,
      transport,
      ...(transport === 'stdio' ? { command, args, cwd } : { url }),
      envKeys: secretKeys.envKeys,
      headerKeys: secretKeys.headerKeys,
      allowedAgents: normalizeAllowedAgents(input.allowedAgents ?? existing?.allowedAgents),
      timeoutMs: clampNumber(input.timeoutMs ?? existing?.timeoutMs, 30_000, 3_000, 120_000),
      idleTimeoutMs: clampNumber(
        input.idleTimeoutMs ?? existing?.idleTimeoutMs,
        15 * 60 * 1000,
        30_000,
        24 * 60 * 60 * 1000
      ),
      cacheEnabled: input.cacheEnabled ?? existing?.cacheEnabled ?? true,
      cacheTtlMs: clampNumber(input.cacheTtlMs ?? existing?.cacheTtlMs, 60_000, 5_000, 3_600_000),
      nonCacheableTools: Array.isArray(input.nonCacheableTools)
        ? Array.from(new Set(input.nonCacheableTools.map((t) => t.trim()).filter(Boolean)))
        : existing?.nonCacheableTools ?? [],
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const next = [...servers];
    if (existingIdx >= 0) {
      next[existingIdx] = record;
    } else {
      next.push(record);
    }

    await this.saveServersFile(next);
    return record;
  }

  async setServerEnabled(serverId: string, enabled: boolean): Promise<McpServerConfig> {
    const servers = await this.listServers();
    const idx = servers.findIndex((s) => s.id === serverId);
    if (idx < 0) {
      throw new Error(`MCP 서버를 찾을 수 없습니다: ${serverId}`);
    }
    const updated: McpServerConfig = {
      ...servers[idx],
      enabled: Boolean(enabled),
      updatedAt: new Date().toISOString(),
    };
    const next = [...servers];
    next[idx] = updated;
    await this.saveServersFile(next);
    return updated;
  }

  async deleteServer(serverId: string): Promise<boolean> {
    const servers = await this.listServers();
    const next = servers.filter((s) => s.id !== serverId);
    if (next.length === servers.length) return false;
    await this.saveServersFile(next);
    await this.secretStore.deleteServerSecrets(serverId);
    await this.deleteCachedCatalog(serverId);
    return true;
  }

  async readCatalogCache(): Promise<McpCatalogCacheFile> {
    try {
      const raw = await fs.readFile(this.catalogPath, 'utf8');
      const parsed = JSON.parse(raw) as McpCatalogCacheFile;
      if (parsed && typeof parsed === 'object' && parsed.servers && typeof parsed.servers === 'object') {
        return parsed;
      }
    } catch {
      // Ignore missing or corrupt cache — regenerated on next connect.
    }
    return { servers: {} };
  }

  async writeCachedCatalog(serverId: string, tools: McpToolInfo[]): Promise<void> {
    const cache = await this.readCatalogCache();
    cache.servers[serverId] = {
      updatedAt: new Date().toISOString(),
      tools,
    };
    await fs.mkdir(this.privateDir, { recursive: true });
    const tmp = `${this.catalogPath}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(cache, null, 2), 'utf8');
    await fs.rename(tmp, this.catalogPath);
  }

  async deleteCachedCatalog(serverId: string): Promise<void> {
    const cache = await this.readCatalogCache();
    if (!(serverId in cache.servers)) return;
    delete cache.servers[serverId];
    await fs.mkdir(this.privateDir, { recursive: true });
    const tmp = `${this.catalogPath}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(cache, null, 2), 'utf8');
    await fs.rename(tmp, this.catalogPath);
  }
}

export const defaultMcpRegistryStore = new McpRegistryStore();
