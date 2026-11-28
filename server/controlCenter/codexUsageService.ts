import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const CODEX_USAGE_JSON_PATH = 'G:\\내 드라이브\\사이버 토끼 OS\\실험\\codex_usage.json';
const UPDATER_DIR = 'D:\\CyberRabbitOS\\codex-auto-updater';
const START_SCRIPT_PATH = path.join(UPDATER_DIR, 'start-updater.ps1');
const STOP_SCRIPT_PATH = path.join(UPDATER_DIR, 'stop-updater.ps1');
const TASK_NAME = 'CodexUsageAutoUpdater';
const STALE_THRESHOLD_MS = 10 * 60 * 1000;

export interface CodexUsageWindow {
  usedPercent: number;
  remainingPercent: number;
  resetsAtKST: string;
}

export interface CodexUsageData {
  employeeName: string;
  queriedBy: string;
  queriedAtKST: string;
  lastAttemptAtKST: string | null;
  lastSuccessAtKST: string | null;
  shortTerm: CodexUsageWindow | null;
  weekly: CodexUsageWindow | null;
  success: boolean;
  lastError?: string;
}

export interface EmployeeUsageLimitStatus {
  employeeId: 'codex';
  employeeName: string;
  supported: boolean;
  schedulerStatus: 'running' | 'stopped' | 'error';
  intervalMinutes: number;
  isStale: boolean;
  data: CodexUsageData | null;
  checkedAt: string;
}

function parseKstTimestampMs(kstString: string | null | undefined): number | null {
  if (!kstString || typeof kstString !== 'string') return null;
  const normalized = kstString.trim().replace(' ', 'T');
  const ms = Date.parse(`${normalized}+09:00`);
  return Number.isFinite(ms) ? ms : null;
}

function parseIsoDurationMinutes(iso: string | null | undefined): number {
  if (!iso || typeof iso !== 'string') return 5;
  const hoursMatch = iso.match(/(\d+)H/i);
  const minsMatch = iso.match(/(\d+)M/i);
  const hours = hoursMatch ? Number(hoursMatch[1]) : 0;
  const mins = minsMatch ? Number(minsMatch[1]) : 0;
  const total = hours * 60 + mins;
  return total > 0 ? total : 5;
}

type SchedulerState = {
  schedulerStatus: 'running' | 'stopped' | 'error';
  intervalMinutes: number;
};

const SCHEDULER_CACHE_TTL_MS = 60_000;
let schedulerCache: { at: number; value: SchedulerState } | null = null;

async function querySchedulerState(): Promise<SchedulerState> {
  if (schedulerCache && Date.now() - schedulerCache.at < SCHEDULER_CACHE_TTL_MS) {
    return schedulerCache.value;
  }
  const value = await querySchedulerStateUncached();
  // Do not cache transient errors.
  if (value.schedulerStatus !== 'error') schedulerCache = { at: Date.now(), value };
  return value;
}

async function querySchedulerStateUncached(): Promise<SchedulerState> {
  if (process.platform !== 'win32') {
    return { schedulerStatus: 'stopped', intervalMinutes: 5 };
  }

  const psCommand = `
    $t = Get-ScheduledTask -TaskName '${TASK_NAME}' -ErrorAction SilentlyContinue
    if (-not $t) {
      @{ exists = $false; state = 'Stopped'; interval = 'PT5M' } | ConvertTo-Json -Compress
    } else {
      $rep = $t.Triggers | Select-Object -First 1 -ExpandProperty Repetition
      @{ exists = $true; state = [string]$t.State; interval = [string]$rep.Interval } | ConvertTo-Json -Compress
    }
  `;

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psCommand],
      { timeout: 8000, windowsHide: true }
    );
    const parsed = JSON.parse(stdout.trim() || '{}') as {
      exists?: boolean;
      state?: string;
      interval?: string;
    };
    const isRunning =
      Boolean(parsed.exists) &&
      (parsed.state === 'Ready' || parsed.state === 'Running');
    return {
      schedulerStatus: isRunning ? 'running' : 'stopped',
      intervalMinutes: parseIsoDurationMinutes(parsed.interval),
    };
  } catch {
    return { schedulerStatus: 'error', intervalMinutes: 5 };
  }
}

async function readCodexUsageJson(): Promise<CodexUsageData | null> {
  try {
    const raw = await fs.readFile(CODEX_USAGE_JSON_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<CodexUsageData>;
    const lastSuccessAtKST =
      parsed.lastSuccessAtKST ??
      (parsed.success ? parsed.queriedAtKST ?? null : null);
    const lastAttemptAtKST =
      parsed.lastAttemptAtKST ?? parsed.queriedAtKST ?? null;

    return {
      employeeName: parsed.employeeName ?? 'Codex',
      queriedBy: parsed.queriedBy ?? 'LocalAutoUpdater',
      queriedAtKST: parsed.queriedAtKST ?? '',
      lastAttemptAtKST,
      lastSuccessAtKST,
      shortTerm: parsed.shortTerm ?? null,
      weekly: parsed.weekly ?? null,
      success: Boolean(parsed.success),
      lastError: parsed.lastError,
    };
  } catch {
    return null;
  }
}

let inFlightStatusPromise: Promise<EmployeeUsageLimitStatus> | null = null;

export async function getCodexUsageLimitStatus(): Promise<EmployeeUsageLimitStatus> {
  if (inFlightStatusPromise) {
    return inFlightStatusPromise;
  }

  const task = (async (): Promise<EmployeeUsageLimitStatus> => {
    const [scheduler, data] = await Promise.all([
      querySchedulerState(),
      readCodexUsageJson(),
    ]);

    const lastSuccessMs = parseKstTimestampMs(data?.lastSuccessAtKST);
    const isStale =
      lastSuccessMs !== null ? Date.now() - lastSuccessMs > STALE_THRESHOLD_MS : false;

    return {
      employeeId: 'codex',
      employeeName: 'Codex',
      supported: true,
      schedulerStatus: scheduler.schedulerStatus,
      intervalMinutes: scheduler.intervalMinutes,
      isStale,
      data,
      checkedAt: new Date().toISOString(),
    };
  })();

  inFlightStatusPromise = task;
  try {
    return await task;
  } finally {
    if (inFlightStatusPromise === task) {
      inFlightStatusPromise = null;
    }
  }
}

export async function startCodexAutoUpdater(
  intervalMinutes = 5
): Promise<EmployeeUsageLimitStatus> {
  if (process.platform !== 'win32') {
    throw new Error('Windows 설치형 환경에서만 작업 스케줄러를 제어할 수 있습니다.');
  }
  const safeInterval = Math.max(1, Math.min(1440, Math.round(Number(intervalMinutes) || 5)));
  await execFileAsync(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      START_SCRIPT_PATH,
      '-IntervalMinutes',
      String(safeInterval),
    ],
    { timeout: 30000, windowsHide: true }
  );
  schedulerCache = null;
  return getCodexUsageLimitStatus();
}

export async function stopCodexAutoUpdater(): Promise<EmployeeUsageLimitStatus> {
  if (process.platform !== 'win32') {
    throw new Error('Windows 설치형 환경에서만 작업 스케줄러를 제어할 수 있습니다.');
  }
  await execFileAsync(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      STOP_SCRIPT_PATH,
    ],
    { timeout: 15000, windowsHide: true }
  );
  schedulerCache = null;
  return getCodexUsageLimitStatus();
}
