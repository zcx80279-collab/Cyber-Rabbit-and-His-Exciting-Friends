import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { AIServiceId } from '../../src/modules/controlCenter/types/controlCenter.ts';
import {
  MCP_PHASE1_AGENTS,
  type McpAgentTokenMetrics,
  type McpMetricsReport,
  type McpResourceSnapshot,
} from '../../src/modules/controlCenter/types/mcp.ts';
import { resolveMcpPrivateDir } from './mcpSecretStore.ts';
import { defaultMcpToolCache, type McpToolResponseCache } from './mcpToolCache.ts';

const execFileAsync = promisify(execFile);
const METRICS_FILENAME = 'mcp-metrics.json';

/**
 * Standardized lightweight token estimator for Korean/English mixed text & JSON schemas.
 * Used for schema-overhead comparison and for providers (like GPT siwc-local) that do not expose raw token counts.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  // Hangul characters typically average ~1.5-2 chars/token; ASCII/JSON averages ~3.5-4 chars/token.
  let hangulCount = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      hangulCount += 1;
    }
  }
  const otherCount = text.length - hangulCount;
  return Math.max(1, Math.ceil(hangulCount / 1.8 + otherCount / 3.8));
}

function createEmptyAgentMetrics(
  serviceId: AIServiceId,
  mode: 'exact' | 'estimated' = serviceId === 'gpt' ? 'estimated' : 'exact'
): McpAgentTokenMetrics {
  return {
    serviceId,
    callCount: 0,
    mcpEnabledCallCount: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    measurementMode: mode,
    naiveAllToolsSchemaTokens: 0,
    selectedSchemaTokens: 0,
    cacheSavedTokens: 0,
    chainSavedTokens: 0,
    cacheHits: 0,
    cacheMisses: 0,
    chainExecutions: 0,
    lastUpdatedAt: null,
  };
}

async function sampleChildProcesses(pids: number[]): Promise<{ rssBytes: number; cpuMs: number }> {
  const validPids = pids.filter((p) => Number.isInteger(p) && p > 0);
  if (validPids.length === 0) {
    return { rssBytes: 0, cpuMs: 0 };
  }
  if (process.platform === 'win32') {
    try {
      const pidList = validPids.join(',');
      const script =
        `$procs = Get-Process -Id ${pidList} -ErrorAction SilentlyContinue; ` +
        `$rss = ($procs | Measure-Object -Property WorkingSet64 -Sum).Sum; ` +
        `$cpu = ($procs | Measure-Object -Property CPU -Sum).Sum; ` +
        `Write-Output "$($rss -as [long])|$([math]::Round(($cpu -as [double]) * 1000))"`;
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', script],
        { windowsHide: true, timeout: 3000 }
      );
      const [rssStr, cpuStr] = stdout.trim().split('|');
      return {
        rssBytes: Number(rssStr) || 0,
        cpuMs: Number(cpuStr) || 0,
      };
    } catch {
      return { rssBytes: 0, cpuMs: 0 };
    }
  }
  return { rssBytes: 0, cpuMs: 0 };
}

export class McpMetricsService {
  private readonly privateDir: string;
  private readonly metricsPath: string;
  private readonly toolCache: McpToolResponseCache;
  private baseline: McpResourceSnapshot | null = null;
  private agents: Record<string, McpAgentTokenMetrics> = {};
  private loaded = false;

  constructor(options?: { privateDir?: string | null; toolCache?: McpToolResponseCache }) {
    this.privateDir = resolveMcpPrivateDir(options?.privateDir);
    this.metricsPath = path.join(this.privateDir, METRICS_FILENAME);
    this.toolCache = options?.toolCache || defaultMcpToolCache;
    for (const id of MCP_PHASE1_AGENTS) {
      this.agents[id] = createEmptyAgentMetrics(id);
    }
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = await fs.readFile(this.metricsPath, 'utf8');
      const parsed = JSON.parse(raw) as {
        baseline?: McpResourceSnapshot | null;
        agents?: Record<string, McpAgentTokenMetrics>;
      };
      if (parsed.baseline && !this.baseline) {
        this.baseline = parsed.baseline;
      }
      if (parsed.agents && typeof parsed.agents === 'object') {
        for (const [id, metric] of Object.entries(parsed.agents)) {
          this.agents[id] = {
            ...createEmptyAgentMetrics(id as AIServiceId),
            ...metric,
          };
        }
      }
    } catch {
      // Missing or invalid metrics file is safely ignored.
    }
  }

  private async persist(): Promise<void> {
    try {
      await fs.mkdir(this.privateDir, { recursive: true });
      const tmp = `${this.metricsPath}.tmp`;
      await fs.writeFile(
        tmp,
        JSON.stringify(
          {
            baseline: this.baseline,
            agents: this.agents,
            updatedAt: new Date().toISOString(),
          },
          null,
          2
        ),
        'utf8'
      );
      await fs.rename(tmp, this.metricsPath);
    } catch {
      // Telemetry persistence must never crash business logic.
    }
  }

  private getOrInitAgent(serviceId: AIServiceId): McpAgentTokenMetrics {
    if (!this.agents[serviceId]) {
      this.agents[serviceId] = createEmptyAgentMetrics(serviceId);
    }
    return this.agents[serviceId];
  }

  async captureSnapshot(
    phase: 'baseline' | 'idle' | 'active',
    activeChildPids: number[] = []
  ): Promise<McpResourceSnapshot> {
    const mem = process.memoryUsage();
    const cpu = process.cpuUsage();
    const childStats = await sampleChildProcesses(activeChildPids);
    const snapshot: McpResourceSnapshot = {
      timestamp: new Date().toISOString(),
      phase,
      nodeRssBytes: mem.rss,
      nodeHeapUsedBytes: mem.heapUsed,
      nodeCpuUserMs: Math.round(cpu.user / 1000),
      nodeCpuSystemMs: Math.round(cpu.system / 1000),
      activeChildCount: activeChildPids.length,
      childRssBytes: childStats.rssBytes,
      childCpuMs: childStats.cpuMs,
    };
    if (phase === 'baseline' && !this.baseline) {
      this.baseline = snapshot;
      void this.persist();
    }
    return snapshot;
  }

  async captureBaseline(): Promise<McpResourceSnapshot> {
    await this.ensureLoaded();
    return this.captureSnapshot('baseline', []);
  }

  recordAgentCall(params: {
    serviceId: AIServiceId;
    mcpEnabled: boolean;
    promptTokens: number;
    completionTokens: number;
    measurementMode: 'exact' | 'estimated';
    naiveAllToolsSchemaTokens?: number;
    selectedSchemaTokens?: number;
  }): void {
    const entry = this.getOrInitAgent(params.serviceId);
    entry.callCount += 1;
    if (params.mcpEnabled) {
      entry.mcpEnabledCallCount += 1;
    }
    entry.promptTokens += Math.max(0, Math.round(params.promptTokens));
    entry.completionTokens += Math.max(0, Math.round(params.completionTokens));
    entry.totalTokens = entry.promptTokens + entry.completionTokens;
    entry.measurementMode = params.measurementMode;
    entry.naiveAllToolsSchemaTokens += Math.max(0, Math.round(params.naiveAllToolsSchemaTokens ?? 0));
    entry.selectedSchemaTokens += Math.max(0, Math.round(params.selectedSchemaTokens ?? 0));
    entry.lastUpdatedAt = new Date().toISOString();
    void this.persist();
  }

  recordCacheEvent(serviceId: AIServiceId, hit: boolean, savedOutputChars = 0): void {
    const entry = this.getOrInitAgent(serviceId);
    if (hit) {
      entry.cacheHits += 1;
      entry.cacheSavedTokens += estimateTokens('x'.repeat(Math.min(savedOutputChars, 50_000)));
    } else {
      entry.cacheMisses += 1;
    }
    entry.lastUpdatedAt = new Date().toISOString();
    void this.persist();
  }

  recordChainSavings(serviceId: AIServiceId, intermediateCharsSaved: number): void {
    const entry = this.getOrInitAgent(serviceId);
    entry.chainExecutions += 1;
    entry.chainSavedTokens += estimateTokens('x'.repeat(Math.max(0, Math.min(intermediateCharsSaved, 200_000))));
    entry.lastUpdatedAt = new Date().toISOString();
    void this.persist();
  }

  async getReport(activeChildPids: number[] = []): Promise<McpMetricsReport> {
    await this.ensureLoaded();
    const phase: 'idle' | 'active' = activeChildPids.length > 0 ? 'active' : 'idle';
    const current = await this.captureSnapshot(phase, activeChildPids);
    return {
      baseline: this.baseline,
      current,
      agents: { ...this.agents },
      cacheStats: this.toolCache.getStats(),
      updatedAt: new Date().toISOString(),
    };
  }

  async reset(): Promise<void> {
    this.agents = {};
    for (const id of MCP_PHASE1_AGENTS) {
      this.agents[id] = createEmptyAgentMetrics(id);
    }
    this.toolCache.resetStats();
    this.baseline = await this.captureSnapshot('baseline', []);
    await this.persist();
  }
}

export const defaultMcpMetricsService = new McpMetricsService();
