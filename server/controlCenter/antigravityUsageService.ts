import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  EmployeeUsageData,
  EmployeeUsageLimitStatus,
  EmployeeUsageWindow,
} from '../../src/modules/controlCenter/types/usageLimits.ts';
import { resolveAgyBinary } from './adapters/antigravityAdapter.ts';
import { sanitizeUserError } from './security/errorSanitizer.ts';

const execFileAsync = promisify(execFile);

const STALE_THRESHOLD_MS = 60 * 60 * 1000;
const DEFAULT_INTERVAL_MINUTES = 30;
const PROBE_TIMEOUT_MS = 15_000;

interface AgyUsageBucketRaw {
  id?: unknown;
  name?: unknown;
  window?: unknown;
  remaining_fraction?: unknown;
  reset_time?: unknown;
}

interface AgyUsageGroupRaw {
  name?: unknown;
  buckets?: unknown;
}

interface AgyUsageSnapshot {
  observedAtMs: number;
  fiveHour: { remainingPercent: number; usedPercent: number; resetsAtMs: number | null } | null;
  weekly: { remainingPercent: number; usedPercent: number; resetsAtMs: number | null } | null;
}

let latestSnapshot: AgyUsageSnapshot | null = null;
let lastAttemptAtMs: number | null = null;
let lastError: string | null = null;
let autoRefreshTimer: ReturnType<typeof setInterval> | null = null;
let autoRefreshIntervalMinutes = DEFAULT_INTERVAL_MINUTES;
let inFlightProbe: Promise<void> | null = null;

function formatKst(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '';
  return new Date(ms + 9 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

function parseResetTimeMs(raw: unknown): number | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const ms = Date.parse(raw);
  // Antigravity returns 1970-01-01T00:00:00Z when a window is untouched.
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return ms;
}

function parseBucket(bucket: AgyUsageBucketRaw): {
  remainingPercent: number;
  usedPercent: number;
  resetsAtMs: number | null;
} | null {
  const frac = Number(bucket.remaining_fraction);
  if (!Number.isFinite(frac)) return null;
  const clamped = Math.max(0, Math.min(1, frac));
  const remainingPercent = Math.round(clamped * 1000) / 10;
  const usedPercent = Math.round((100 - remainingPercent) * 10) / 10;
  return {
    remainingPercent,
    usedPercent,
    resetsAtMs: parseResetTimeMs(bucket.reset_time),
  };
}

/** Parses `agy usage --json` stdout and extracts the Gemini Models 5h & weekly buckets. */
export function parseAgyUsageJson(stdout: string): AgyUsageSnapshot | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return null;
  }

  const command = parsed.command as Record<string, unknown> | undefined;
  const data = command?.data as Record<string, unknown> | undefined;
  const groups = Array.isArray(data?.groups) ? (data.groups as AgyUsageGroupRaw[]) : [];
  if (groups.length === 0) return null;

  const geminiGroup =
    groups.find((g) => typeof g.name === 'string' && /gemini/i.test(g.name)) ?? groups[0];
  const buckets = Array.isArray(geminiGroup?.buckets)
    ? (geminiGroup.buckets as AgyUsageBucketRaw[])
    : [];

  let fiveHour: AgyUsageSnapshot['fiveHour'] = null;
  let weekly: AgyUsageSnapshot['weekly'] = null;

  for (const b of buckets) {
    const w = typeof b.window === 'string' ? b.window.toLowerCase() : '';
    const parsedBucket = parseBucket(b);
    if (!parsedBucket) continue;
    if (w === '5h') fiveHour = parsedBucket;
    else if (w === 'weekly') weekly = parsedBucket;
  }

  if (!fiveHour && !weekly) return null;
  return {
    observedAtMs: Date.now(),
    fiveHour,
    weekly,
  };
}

function toUsageWindow(
  w: { remainingPercent: number; usedPercent: number; resetsAtMs: number | null } | null
): EmployeeUsageWindow | null {
  if (!w) return null;
  const hasReset = w.resetsAtMs !== null && w.resetsAtMs <= Date.now();
  const remainingPercent = hasReset ? 100 : w.remainingPercent;
  const usedPercent = hasReset ? 0 : w.usedPercent;
  return {
    usedPercent,
    remainingPercent,
    resetsAtKST: hasReset ? '' : formatKst(w.resetsAtMs),
  };
}

export function getAntigravityUsageLimitStatus(): EmployeeUsageLimitStatus {
  const lastSuccessMs = latestSnapshot?.observedAtMs ?? null;
  const data: EmployeeUsageData | null =
    latestSnapshot || lastError
      ? {
          employeeName: 'Antigravity',
          queriedBy: 'Antigravity CLI (agy usage)',
          queriedAtKST: formatKst(lastAttemptAtMs),
          lastAttemptAtKST: lastAttemptAtMs !== null ? formatKst(lastAttemptAtMs) : null,
          lastSuccessAtKST: lastSuccessMs !== null ? formatKst(lastSuccessMs) : null,
          shortTerm: toUsageWindow(latestSnapshot?.fiveHour ?? null),
          weekly: toUsageWindow(latestSnapshot?.weekly ?? null),
          success: lastError === null,
          ...(lastError ? { lastError } : {}),
        }
      : null;

  return {
    employeeId: 'antigravity',
    employeeName: 'Antigravity',
    supported: true,
    schedulerStatus: autoRefreshTimer ? 'running' : 'stopped',
    intervalMinutes: autoRefreshIntervalMinutes,
    isStale: lastSuccessMs !== null && Date.now() - lastSuccessMs > STALE_THRESHOLD_MS,
    data,
    checkedAt: new Date().toISOString(),
  };
}

/** Runs `agy usage --json` once (0 tokens); concurrent callers share the same run. */
export async function refreshAntigravityUsageNow(): Promise<EmployeeUsageLimitStatus> {
  if (!inFlightProbe) {
    inFlightProbe = (async () => {
      lastAttemptAtMs = Date.now();
      const binary = await resolveAgyBinary();
      if (!binary) {
        lastError = 'Antigravity CLI(agy)가 설치되어 있지 않습니다.';
        return;
      }
      try {
        const { stdout } = await execFileAsync(binary, ['usage', '--json'], {
          timeout: PROBE_TIMEOUT_MS,
          windowsHide: true,
          maxBuffer: 256 * 1024,
        });
        const snap = parseAgyUsageJson(stdout);
        if (!snap) {
          lastError = 'Antigravity 한도 응답을 해석하지 못했습니다.';
          return;
        }
        latestSnapshot = snap;
        lastError = null;
      } catch (err: unknown) {
        const raw = err instanceof Error ? err.message : String(err);
        const msg = raw.replace(/\u001b\[[0-9;]*m/g, '').trim();
        lastError = sanitizeUserError(`Antigravity 한도 확인 실패: ${msg}`);
      }
    })().finally(() => {
      inFlightProbe = null;
    });
  }
  await inFlightProbe;
  return getAntigravityUsageLimitStatus();
}

export async function startAntigravityUsageAutoRefresh(
  intervalMinutes = DEFAULT_INTERVAL_MINUTES
): Promise<EmployeeUsageLimitStatus> {
  const safeInterval = Math.max(
    5,
    Math.min(1440, Math.round(Number(intervalMinutes) || DEFAULT_INTERVAL_MINUTES))
  );
  if (autoRefreshTimer) clearInterval(autoRefreshTimer);
  autoRefreshIntervalMinutes = safeInterval;
  autoRefreshTimer = setInterval(() => {
    void refreshAntigravityUsageNow();
  }, safeInterval * 60 * 1000);
  autoRefreshTimer.unref?.();
  return refreshAntigravityUsageNow();
}

export function stopAntigravityUsageAutoRefresh(): EmployeeUsageLimitStatus {
  if (autoRefreshTimer) {
    clearInterval(autoRefreshTimer);
    autoRefreshTimer = null;
  }
  return getAntigravityUsageLimitStatus();
}
