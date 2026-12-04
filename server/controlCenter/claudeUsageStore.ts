/**
 * In-memory snapshot of the Claude subscription rate limits (5-hour / 7-day windows).
 *
 * Source: the `rate_limit_event` line that Claude Code prints in
 * `claude -p --output-format stream-json --verbose` mode, e.g.
 *   {"type":"rate_limit_event","rate_limit_info":{"status":"allowed",
 *     "unifiedWindows":{"five_hour":{"utilization":0.11,"resetsAt":1796413800,"status":"allowed"},
 *                       "seven_day":{"utilization":0.02,"resetsAt":1796958000,"status":"allowed"}}}}
 * `utilization` is a 0..1 fraction and `resetsAt` is a unix timestamp in seconds.
 *
 * Shared by the Claude connector (records every real run for free) and
 * `claudeUsageService.ts` (manual / scheduled probe + status for the UI).
 */

export interface ClaudeUsageWindowSnapshot {
  usedPercent: number;
  resetsAtMs: number | null;
  status: string | null;
}

export interface ClaudeUsageSnapshot {
  fiveHour: ClaudeUsageWindowSnapshot | null;
  sevenDay: ClaudeUsageWindowSnapshot | null;
  observedAtMs: number;
}

interface ClaudeUsageState {
  snapshot: ClaudeUsageSnapshot | null;
  lastAttemptAtMs: number | null;
  lastError: string | null;
}

const state: ClaudeUsageState = {
  snapshot: null,
  lastAttemptAtMs: null,
  lastError: null,
};

function parseWindow(raw: unknown): ClaudeUsageWindowSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const w = raw as { utilization?: unknown; resetsAt?: unknown; status?: unknown };
  const utilization = Number(w.utilization);
  if (!Number.isFinite(utilization)) return null;
  const resetsAtSec = Number(w.resetsAt);
  return {
    // Same conversion Claude Code uses for its statusline `used_percentage`.
    usedPercent: Math.min(100, Math.max(0, Math.round(utilization * 1000) / 10)),
    resetsAtMs: Number.isFinite(resetsAtSec) && resetsAtSec > 0 ? resetsAtSec * 1000 : null,
    status: typeof w.status === 'string' ? w.status : null,
  };
}

/** Parses one stream-json line; returns a snapshot only for `rate_limit_event` lines. */
export function parseClaudeRateLimitLine(line: string): ClaudeUsageSnapshot | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('{') || !trimmed.includes('"rate_limit_event"')) return null;
  try {
    const parsed = JSON.parse(trimmed) as {
      type?: unknown;
      rate_limit_info?: { unifiedWindows?: Record<string, unknown> };
    };
    if (parsed.type !== 'rate_limit_event') return null;
    const windows = parsed.rate_limit_info?.unifiedWindows;
    if (!windows || typeof windows !== 'object') return null;
    const fiveHour = parseWindow(windows.five_hour);
    const sevenDay = parseWindow(windows.seven_day);
    if (!fiveHour && !sevenDay) return null;
    return { fiveHour, sevenDay, observedAtMs: Date.now() };
  } catch {
    return null;
  }
}

/** Scans a whole stream-json output and records the latest rate-limit snapshot, if any. */
export function recordClaudeRateLimitsFromStream(output: string): boolean {
  let latest: ClaudeUsageSnapshot | null = null;
  for (const line of output.split(/\r?\n/)) {
    const snap = parseClaudeRateLimitLine(line);
    if (snap) latest = snap;
  }
  if (!latest) return false;
  recordClaudeUsageSnapshot(latest);
  return true;
}

export function recordClaudeUsageSnapshot(snapshot: ClaudeUsageSnapshot): void {
  state.snapshot = snapshot;
  state.lastAttemptAtMs = snapshot.observedAtMs;
  state.lastError = null;
}

export function recordClaudeUsageError(message: string): void {
  state.lastAttemptAtMs = Date.now();
  state.lastError = message;
}

export function getClaudeUsageState(): Readonly<ClaudeUsageState> {
  return state;
}
