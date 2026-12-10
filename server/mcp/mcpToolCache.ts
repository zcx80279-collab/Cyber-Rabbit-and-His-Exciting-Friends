import { createHash } from 'node:crypto';

/**
 * In-memory LRU + TTL response cache inspired by mcp-shark/lazy-tool (MIT).
 * Keys are SHA-256 hashes of (serverId + toolName + canonical JSON args).
 * State-mutating tools are automatically excluded to prevent stale or unsafe replays.
 */

const MUTATION_NAME_REGEX =
  /(?:^|[_-])(write|create|update|delete|remove|rm|edit|patch|post|put|send|exec|execute|run|commit|push|merge|rebase|approve|reject|cancel|drop|insert|upsert|modify|set|add|append|move|rename|copy|upload|publish|deploy|trigger|kill|stop|start|restart|clear|reset)(?:$|[_-])/i;

export function isLikelyMutationTool(toolName: string, description = ''): boolean {
  if (MUTATION_NAME_REGEX.test(toolName)) return true;
  if (/\b(delete|remove|overwrite|mutate|send email|post message|execute shell|run command)\b/i.test(description)) {
    return true;
  }
  return false;
}

export function canonicalStableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStableStringify(item)).join(',')}]`;
  }
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalStableStringify((value as Record<string, unknown>)[k])}`)
    .join(',')}}`;
}

export function buildMcpCacheKey(
  serverId: string,
  toolName: string,
  args: Record<string, unknown>
): string {
  const canonical = canonicalStableStringify(args || {});
  return createHash('sha256')
    .update(`${serverId}::${toolName}::${canonical}`, 'utf8')
    .digest('hex');
}

interface CacheEntry {
  key: string;
  serverId: string;
  toolName: string;
  value: string;
  expiresAt: number;
  storedAt: number;
}

export class McpToolResponseCache {
  private readonly maxEntries: number;
  private readonly entries = new Map<string, CacheEntry>();
  private hits = 0;
  private misses = 0;

  constructor(maxEntries = 200) {
    this.maxEntries = Math.max(10, maxEntries);
  }

  get(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    now = Date.now()
  ): string | null {
    const key = buildMcpCacheKey(serverId, toolName, args);
    const entry = this.entries.get(key);
    if (!entry) {
      this.misses += 1;
      return null;
    }
    if (entry.expiresAt <= now) {
      this.entries.delete(key);
      this.misses += 1;
      return null;
    }
    // Refresh LRU order
    this.entries.delete(key);
    this.entries.set(key, entry);
    this.hits += 1;
    return entry.value;
  }

  set(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    value: string,
    ttlMs: number,
    now = Date.now()
  ): void {
    const key = buildMcpCacheKey(serverId, toolName, args);
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    this.entries.set(key, {
      key,
      serverId,
      toolName,
      value,
      storedAt: now,
      expiresAt: now + Math.max(1_000, ttlMs),
    });
  }

  invalidateServer(serverId: string): number {
    let removed = 0;
    for (const [key, entry] of this.entries.entries()) {
      if (entry.serverId === serverId) {
        this.entries.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  clear(): void {
    this.entries.clear();
  }

  getStats() {
    const total = this.hits + this.misses;
    return {
      size: this.entries.size,
      maxEntries: this.maxEntries,
      hits: this.hits,
      misses: this.misses,
      hitRate: total > 0 ? Number((this.hits / total).toFixed(4)) : 0,
    };
  }

  resetStats(): void {
    this.hits = 0;
    this.misses = 0;
  }
}

export const defaultMcpToolCache = new McpToolResponseCache(200);
