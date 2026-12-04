import type {
  EmployeeUsageData,
  EmployeeUsageLimitStatus,
  EmployeeUsageWindow,
} from '../../src/modules/controlCenter/types/usageLimits.ts';
import { findClaudeCli, runClaudeStreamJson } from './adapters/claudeAdapter.ts';
import {
  getClaudeUsageState,
  recordClaudeUsageError,
  type ClaudeUsageWindowSnapshot,
} from './claudeUsageStore.ts';
import { sanitizeUserError } from './security/errorSanitizer.ts';

/**
 * Claude (Claude Code subscription) remaining-usage status for the Control Center.
 *
 * - Every real Claude run from the Control Center records the 5-hour / 7-day windows for free
 *   (see `runClaudeStreamJson()` in `adapters/claudeAdapter.ts`).
 * - "지금 확인" and the optional auto-refresh run a minimal probe: Haiku, a one-line system
 *   prompt, no tools/MCP/settings, so one check costs roughly 1k tokens.
 * - State is in memory only; after a restart it shows "대기 중" until the next run or check.
 */

const STALE_THRESHOLD_MS = 60 * 60 * 1000;
const DEFAULT_INTERVAL_MINUTES = 30;
const PROBE_TIMEOUT_MS = 60_000;

const PROBE_ARGS = [
  '--model',
  'haiku',
  '--system-prompt',
  'Reply with exactly: ok',
  '--tools',
  '',
  '--strict-mcp-config',
  '--disable-slash-commands',
  '--setting-sources',
  '',
  '--no-session-persistence',
];

let autoRefreshTimer: ReturnType<typeof setInterval> | null = null;
let autoRefreshIntervalMinutes = DEFAULT_INTERVAL_MINUTES;
let inFlightProbe: Promise<void> | null = null;

function formatKst(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '';
  // `YYYY-MM-DD HH:mm:ss` in KST, matching the Codex usage JSON format.
  return new Date(ms + 9 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

function toUsageWindow(w: ClaudeUsageWindowSnapshot | null): EmployeeUsageWindow | null {
  if (!w) return null;
  // Past reset time means the window has already rolled over.
  const hasReset = w.resetsAtMs !== null && w.resetsAtMs <= Date.now();
  const usedPercent = hasReset ? 0 : w.usedPercent;
  return {
    usedPercent,
    remainingPercent: Math.round((100 - usedPercent) * 10) / 10,
    resetsAtKST: hasReset ? '' : formatKst(w.resetsAtMs),
  };
}

export function getClaudeUsageLimitStatus(): EmployeeUsageLimitStatus {
  const { snapshot, lastAttemptAtMs, lastError } = getClaudeUsageState();
  const lastSuccessMs = snapshot?.observedAtMs ?? null;

  const data: EmployeeUsageData | null =
    snapshot || lastError
      ? {
          employeeName: 'Claude',
          queriedBy: 'Claude Code CLI',
          queriedAtKST: formatKst(lastAttemptAtMs),
          lastAttemptAtKST: lastAttemptAtMs !== null ? formatKst(lastAttemptAtMs) : null,
          lastSuccessAtKST: lastSuccessMs !== null ? formatKst(lastSuccessMs) : null,
          shortTerm: toUsageWindow(snapshot?.fiveHour ?? null),
          weekly: toUsageWindow(snapshot?.sevenDay ?? null),
          success: lastError === null,
          ...(lastError ? { lastError } : {}),
        }
      : null;

  return {
    employeeId: 'claude',
    employeeName: 'Claude',
    supported: true,
    schedulerStatus: autoRefreshTimer ? 'running' : 'stopped',
    intervalMinutes: autoRefreshIntervalMinutes,
    isStale: lastSuccessMs !== null && Date.now() - lastSuccessMs > STALE_THRESHOLD_MS,
    data,
    checkedAt: new Date().toISOString(),
  };
}

/** Runs the minimal probe once; concurrent callers share the same run. */
export async function refreshClaudeUsageNow(): Promise<EmployeeUsageLimitStatus> {
  if (!inFlightProbe) {
    inFlightProbe = (async () => {
      const cli = await findClaudeCli();
      if (!cli) {
        recordClaudeUsageError('Claude Code CLI가 설치되어 있지 않습니다.');
        return;
      }
      try {
        await runClaudeStreamJson(cli, PROBE_ARGS, 'ok', PROBE_TIMEOUT_MS);
      } catch (err: unknown) {
        // A rate-limit snapshot may still have been recorded before the failure.
        const raw = err instanceof Error ? err.message : String(err);
        // Strip terminal color codes the CLI prints on errors.
        const msg = raw.replace(/\u001b\[[0-9;]*m/g, '').trim();
        recordClaudeUsageError(sanitizeUserError(`Claude 한도 확인 실패: ${msg}`));
      }
    })().finally(() => {
      inFlightProbe = null;
    });
  }
  await inFlightProbe;
  return getClaudeUsageLimitStatus();
}

export async function startClaudeUsageAutoRefresh(
  intervalMinutes = DEFAULT_INTERVAL_MINUTES
): Promise<EmployeeUsageLimitStatus> {
  const safeInterval = Math.max(5, Math.min(1440, Math.round(Number(intervalMinutes) || DEFAULT_INTERVAL_MINUTES)));
  if (autoRefreshTimer) clearInterval(autoRefreshTimer);
  autoRefreshIntervalMinutes = safeInterval;
  autoRefreshTimer = setInterval(() => {
    void refreshClaudeUsageNow();
  }, safeInterval * 60 * 1000);
  // Don't keep the process alive just for this timer.
  autoRefreshTimer.unref?.();
  return refreshClaudeUsageNow();
}

export function stopClaudeUsageAutoRefresh(): EmployeeUsageLimitStatus {
  if (autoRefreshTimer) {
    clearInterval(autoRefreshTimer);
    autoRefreshTimer = null;
  }
  return getClaudeUsageLimitStatus();
}
