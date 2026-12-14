import { resolveAgentVaultDirs } from '../vaultService.ts';
import { readLocalStore } from '../storage/localFileStore.ts';
import os from 'node:os';
import path from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import { resolveControlDir } from '../rawRecordService.ts';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  AIModelOption,
  ConnectorProbeResult,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
  QuotaInfo,
} from '../../../src/modules/controlCenter/types/controlCenter.ts';
import { safeServerLog, sanitizeUserError } from '../security/errorSanitizer.ts';
import { findCliBinary, resolveSpawnTarget } from './cliRunner.ts';
import {
  recordClaudeRateLimitsFromStream,
  recordClaudeUsageError,
} from '../claudeUsageStore.ts';
import { resolveSafeWorkspaceDirSync } from '../pipelineWorkspaceService.ts';
import type { CodingWorkspacePolicy } from '../../../src/modules/controlCenter/types/controlCenter.ts';

const execFileAsync = promisify(execFile);

let sessionCallCount = 0;
let lastExhausted = false;
let lastUpdatedAt: string | null = null;

const CLAUDE_MODELS: AIModelOption[] = [
  { id: 'sonnet', label: 'Claude Sonnet (기본 추천)' },
  { id: 'opus', label: 'Claude Opus (고난도 설계·코딩)' },
  { id: 'haiku', label: 'Claude Haiku (빠른 응답)' },
];

function buildClaudeQuota(): QuotaInfo {
  return {
    remainingQuotaLabel: lastExhausted
      ? '한도 도달 (잠시 후 재시도 필요)'
      : 'Claude 구독 계정 한도 사용 중',
    resetTimeLabel: 'Claude 사용량 페이지에서 확인',
    isExhausted: lastExhausted,
    isApproachingLimit: false,
    source: lastExhausted ? 'error_429' : 'cli_status',
    sessionCallCount,
    lastUpdatedAt,
    officialQuotaPageUrl: 'https://claude.ai/settings/usage',
  };
}

export async function findClaudeCli(): Promise<string | null> {
  const appData = process.env.APPDATA || '';
  const envPath = (process.env.CLAUDE_CLI_PATH || '').trim();
  return findCliBinary('claude', [
    envPath,
    appData ? path.join(appData, 'npm', 'claude.cmd') : '',
    'claude',
  ]);
}

interface ClaudeAuthStatus {
  loggedIn: boolean;
  authMethod?: string;
}

async function checkClaudeAuthStatus(cli: string): Promise<ClaudeAuthStatus> {
  try {
    const target = resolveSpawnTarget(cli, ['auth', 'status']);
    const { stdout } = await execFileAsync(target.command, target.args, {
      timeout: 5000,
      windowsHide: true,
    });
    const parsed = JSON.parse(stdout.trim()) as Partial<ClaudeAuthStatus>;
    return {
      loggedIn: parsed.loggedIn === true,
      authMethod: typeof parsed.authMethod === 'string' ? parsed.authMethod : undefined,
    };
  } catch (err: unknown) {
    // `claude auth status` exits with code 1 when loggedOut, while still writing JSON to stdout
    const stdout = (err as { stdout?: string })?.stdout;
    if (typeof stdout === 'string' && stdout.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(stdout.trim()) as Partial<ClaudeAuthStatus>;
        return {
          loggedIn: parsed.loggedIn === true,
          authMethod: typeof parsed.authMethod === 'string' ? parsed.authMethod : undefined,
        };
      } catch {
        // fall through
      }
    }
    return { loggedIn: false };
  }
}

interface ClaudeStreamResult {
  text: string;
  isError: boolean;
}

/**
 * Reads the final `{"type":"result"}` line of `--output-format stream-json` output.
 * Every other line (init, assistant deltas, rate_limit_event, ...) is ignored here;
 * `recordClaudeRateLimitsFromStream()` picks up the rate-limit line separately.
 */
export function extractClaudeStreamResult(output: string): ClaudeStreamResult | null {
  const lines = output.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i].trim();
    if (!line.startsWith('{') || !line.includes('"result"')) continue;
    try {
      const parsed = JSON.parse(line) as {
        type?: unknown;
        result?: unknown;
        is_error?: unknown;
      };
      if (parsed.type !== 'result') continue;
      return {
        text: typeof parsed.result === 'string' ? parsed.result : '',
        isError: parsed.is_error === true,
      };
    } catch {
      // not a JSON line we understand; keep scanning
    }
  }
  return null;
}

/**
 * CLI 결과의 `permission_denials`에 파일 쓰기 거부가 있으면 앱의 '업무 확인 요청'이 뜨도록
 * 고정 문구를 덧붙입니다. AI의 말투에 의존하지 않기 위한 장치입니다.
 */
export function appendWriteDenialNotice(text: string, output: string): string {
  const denied = output.split(/\r?\n/).some((line) => {
    if (!line.includes('"permission_denials"')) return false;
    try {
      const parsed = JSON.parse(line) as {
        type?: unknown;
        permission_denials?: Array<{ tool_name?: unknown }>;
      };
      return (
        parsed.type === 'result' &&
        Boolean(
          parsed.permission_denials?.some((d) =>
            ['Write', 'Edit', 'NotebookEdit'].includes(String(d.tool_name))
          )
        )
      );
    } catch {
      return false;
    }
  });
  return denied ? `${text}\n\n[추가 권한 필요] 파일 쓰기가 거부되었습니다.` : text;
}

/** 설치 폴더나 C 드라이브 홈이 아닌 전용/임시 작업 폴더에서 작업합니다. */
export function resolveClaudeWorkspaceDir(
  policy?: Partial<CodingWorkspacePolicy> | null,
  vaults?: Parameters<typeof resolveSafeWorkspaceDirSync>[2]
): string {
  return resolveSafeWorkspaceDirSync(policy, process.env, vaults);
}

// Windows의 Claude Code는 PowerShell 도구도 쓰므로 두 도구 모두 허용합니다.
const CLAUDE_GRANTED_TOOLS = ['Bash', 'PowerShell']
  .flatMap((tool) => ['git', 'gh', 'npm'].map((cmd) => `${tool}(${cmd}:*)`))
  .join(',');

/** 권한 규칙에 쓰는 절대 경로 표기. D:\a → //d/a */
const rulePath = (dir: string) =>
  '/' + path.resolve(dir).replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);

/**
 * 직원 프로필의 Claude 스킬에 필요한 것만 엽니다.
 * 스킬 폴더 읽기는 항상, 기억 도구 실행과 개발일지 쓰기는 [허락]된 업무에서만.
 */
export function claudeSkillRules(permissionGranted: boolean, controlDir = resolveControlDir()): string[] {
  const skills = path.join(controlDir, '스킬');
  if (!existsSync(skills)) return [];
  const rules = [`Read(${rulePath(skills)}/**)`];
  if (!permissionGranted) return rules;
  const journal = rulePath(path.join(controlDir, '작업완료보고서', '개발일지'));
  const tool = path.join(skills, '공용도구', 'memory-tool.mjs');
  for (const shell of ['Bash', 'PowerShell']) {
    for (const file of new Set([tool, tool.replace(/\\/g, '/')])) {
      rules.push(`${shell}(node "${file}":*)`);
    }
  }
  rules.push(`Read(${journal}/**)`, `Edit(${journal}/**)`);
  return rules;
}

/** [허락]된 업무에 적용하는 CLI 권한: 파일 수정과 git · gh · npm 명령 */
export const CLAUDE_GRANTED_ARGS = [
  '--permission-mode',
  'acceptEdits',
  '--allowedTools',
  CLAUDE_GRANTED_TOOLS,
];

function claudePermissionArgs(permissionGranted: boolean): string[] {
  const rules = claudeSkillRules(permissionGranted);
  if (permissionGranted) {
    return [...CLAUDE_GRANTED_ARGS.slice(0, -1), [CLAUDE_GRANTED_TOOLS, ...rules].join(',')];
  }
  return rules.length ? ['--allowedTools', rules.join(',')] : [];
}

/**
 * CYBERRABBIT_CLAUDE_REPO_DIRS(여러 개는 `;`로 구분)에 적은 저장소 폴더를 Claude가 읽을 수 있게 합니다.
 * 이 설정이 없으면 전용 작업 폴더 밖의 저장소는 읽기 권한이 거부됩니다.
 */
export function resolveClaudeRepoDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.CYBERRABBIT_CLAUDE_REPO_DIRS || '')
    .split(';')
    .map((dir) => dir.trim())
    .filter(Boolean);
}

export function buildClaudeExecutionOptions(
  model: string,
  permissionGranted: boolean,
  extraDirs: string[] = []
) {
  const repoDirArgs = [...resolveClaudeRepoDirs(), ...extraDirs].flatMap((dir) => ['--add-dir', dir]);
  return {
    args: [
      '--model',
      model,
      ...repoDirArgs,
      ...claudePermissionArgs(permissionGranted),
    ],
    timeoutMs: permissionGranted ? 1_800_000 : 180_000,
  };
}

/**
 * Runs `claude -p` in stream-json mode, records the rate-limit snapshot it reports
 * (5-hour / 7-day windows) and returns the final reply text.
 */
export function runClaudeStreamJson(
  cli: string,
  args: string[],
  input: string,
  timeoutMs: number,
  cwd: string = process.cwd()
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const target = resolveSpawnTarget(cli, [
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      ...args,
    ]);
    const child = spawn(target.command, target.args, {
      cwd,
      env: { ...process.env },
      windowsHide: true,
    });

    let out = '';
    let errOut = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Claude CLI 실행 시간 초과 (${Math.round(timeoutMs / 1000)}초)`));
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer | string) => {
      out += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer | string) => {
      errOut += chunk.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      recordClaudeRateLimitsFromStream(out);
      const result = extractClaudeStreamResult(out);
      if (code === 0 && result && !result.isError) {
        // 이미 허락한 업무에는 붙이지 않아 확인 요청이 반복되지 않게 합니다.
        resolve(
          args.includes('--permission-mode') ? result.text : appendWriteDenialNotice(result.text, out)
        );
        return;
      }
      reject(
        new Error(
          (result?.text.trim() || errOut.trim() || `Claude CLI 종료 코드 ${code}`)
        )
      );
    });

    child.stdin.write(input);
    child.stdin.end();
  });
}

function isQuotaError(msg: string): boolean {
  return /429|rate limit|usage limit|quota|overloaded/i.test(msg);
}

function isAuthError(msg: string): boolean {
  return /not logged in|please run.*login|unauthorized|authentication|401/i.test(msg);
}

export async function probeClaudeConnector(): Promise<ConnectorProbeResult> {
  const now = new Date().toISOString();
  const cli = await findClaudeCli();

  if (!cli) {
    return {
      serviceId: 'claude',
      connectionStatus: '미연결',
      activeChannel: null,
      accountTier: 'unknown',
      modelCatalog: {
        source: 'unavailable',
        models: CLAUDE_MODELS,
        defaultModelId: 'sonnet',
        supportsRuntimeSelection: false,
        note: 'Claude Code CLI가 설치되어 있지 않습니다. (npm install -g @anthropic-ai/claude-code)',
      },
      officialMethods: [
        {
          method: 'Claude Code CLI (claude -p)',
          type: 'CLI',
          authMode: 'Claude 구독 계정 로그인',
          supportedInCurrentRuntime: true,
          availableNow: false,
          note: 'claude CLI 미감지',
        },
      ],
      subscriptionSupportNote:
        'Claude Pro/Max 구독 계정으로 로그인하면 API 키 없이 Claude Code CLI를 통해 바로 실행됩니다.',
      requiresPaidApproval: false,
      reason: 'Claude Code CLI 미설치',
      quota: buildClaudeQuota(),
      probedAt: now,
    };
  }

  const auth = await checkClaudeAuthStatus(cli);
  if (!auth.loggedIn) {
    return {
      serviceId: 'claude',
      connectionStatus: '미연결',
      activeChannel: null,
      accountTier: 'unknown',
      accountTierLabel: 'Claude CLI 설치됨 (로그인 대기)',
      modelCatalog: {
        source: 'configured',
        models: CLAUDE_MODELS,
        defaultModelId: 'sonnet',
        supportsRuntimeSelection: true,
        note: '터미널에서 `claude login`으로 로그인하면 바로 연결됩니다.',
      },
      officialMethods: [
        {
          method: 'Claude Code CLI (claude -p)',
          type: 'CLI',
          authMode: 'Claude 구독 계정 로그인',
          supportedInCurrentRuntime: true,
          availableNow: false,
          note: `CLI 감지됨 (${cli}) · 로그인 필요`,
        },
      ],
      subscriptionSupportNote:
        'Claude 구독 결제 후 터미널에서 `claude login`을 한 번 실행하면 자동으로 연결됩니다.',
      requiresPaidApproval: false,
      reason: 'Claude CLI 설치 완료 · 계정 로그인 필요 (`claude login`)',
      quota: buildClaudeQuota(),
      probedAt: now,
    };
  }

  return {
    serviceId: 'claude',
    connectionStatus: '연결됨',
    activeChannel: `Claude Code CLI (${auth.authMethod || '구독 세션'})`,
    accountTier: 'paid',
    accountTierLabel: 'Claude Code (로그인됨)',
    modelCatalog: {
      source: 'configured',
      models: CLAUDE_MODELS,
      defaultModelId: 'sonnet',
      supportsRuntimeSelection: true,
      note: 'Claude Code CLI 구독 세션을 통해 코드 작성, 분석, 설계를 수행합니다.',
    },
    officialMethods: [
      {
        method: 'Claude Code CLI (claude -p)',
        type: 'CLI',
        authMode: 'Claude 구독 계정 로그인',
        supportedInCurrentRuntime: true,
        availableNow: true,
        note: `Claude Code CLI 연결됨 (${cli})`,
      },
    ],
    subscriptionSupportNote:
      'Claude 구독 세션을 사용하며 별도 API 키 없이 중앙통제실에서 바로 호출됩니다.',
    requiresPaidApproval: false,
    reason: 'Claude Code CLI 로그인 및 연결 완료',
    quota: buildClaudeQuota(),
    probedAt: now,
  };
}

export async function executeClaudeConnector(
  req: ExecuteConnectorRequest
): Promise<ExecuteConnectorResponse> {
  const now = new Date().toISOString();
  const fail = (
    errorCode: NonNullable<ExecuteConnectorResponse['errorCode']>,
    errorMessage: string
  ): ExecuteConnectorResponse => ({
    ok: false,
    serviceId: 'claude',
    channelUsed: null,
    text: '',
    errorCode,
    errorMessage,
    quotaUpdate: buildClaudeQuota(),
    executedAt: now,
  });

  if (!req.userApprovedExecution) {
    return fail('APPROVAL_REQUIRED', 'Claude 실행 전 사용자 승인이 필요합니다.');
  }

  const cli = await findClaudeCli();
  if (!cli) {
    return fail(
      'CLI_NOT_AVAILABLE',
      'Claude Code CLI가 설치되어 있지 않습니다. (npm install -g @anthropic-ai/claude-code)'
    );
  }

  const contextHeader =
    req.contextMessages && req.contextMessages.length > 0
      ? `[이전 AI 전달 기록]\n${req.contextMessages
          .map((m) => `- ${m.from}: ${m.content}`)
          .join('\n')}\n\n`
      : '';
  const finalPrompt = req.systemInstruction
    ? `[시스템 지시]\n${req.systemInstruction}\n\n${contextHeader}${req.prompt}`
    : `${contextHeader}${req.prompt}`;

  const model = req.model?.trim() || 'sonnet';
  if (!/^[a-zA-Z0-9._-]+$/.test(model)) {
    return fail('EXECUTION_FAILED', '선택한 Claude 모델 ID 형식이 올바르지 않습니다.');
  }

  try {
    const localStore = await readLocalStore();
    const { args, timeoutMs } = buildClaudeExecutionOptions(
      model,
      req.permissionGranted === true,
      resolveAgentVaultDirs('claude', localStore?.storageVaults)
    );
    const workspaceDir = resolveClaudeWorkspaceDir(localStore?.codingWorkspacePolicy, localStore?.storageVaults);
    mkdirSync(workspaceDir, { recursive: true });
    const stdout = await runClaudeStreamJson(cli, args, finalPrompt, timeoutMs, workspaceDir);

    const text = stdout.trim();
    if (!text) {
      return fail('EXECUTION_FAILED', 'Claude CLI가 빈 응답을 반환했습니다.');
    }

    lastExhausted = false;
    sessionCallCount += 1;
    lastUpdatedAt = new Date().toISOString();

    return {
      ok: true,
      serviceId: 'claude',
      channelUsed: `Claude Code CLI (${model})`,
      modelUsed: model,
      text,
      quotaUpdate: buildClaudeQuota(),
      executedAt: now,
    };
  } catch (err: unknown) {
    safeServerLog('claudeAdapter', err);
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (isAuthError(rawMsg)) {
      return fail(
        'AUTH_ERROR',
        'Claude 계정이 로그인되어 있지 않습니다. 터미널에서 `claude login`을 실행해 로그인해 주세요.'
      );
    }
    if (isQuotaError(rawMsg)) {
      recordClaudeUsageError('Claude 사용량 한도에 도달했습니다.');
      lastExhausted = true;
      lastUpdatedAt = new Date().toISOString();
      return fail(
        'QUOTA_EXHAUSTED',
        'Claude 사용량 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.'
      );
    }
    return fail('EXECUTION_FAILED', sanitizeUserError(`Claude 실행 실패: ${rawMsg}`));
  }
}
