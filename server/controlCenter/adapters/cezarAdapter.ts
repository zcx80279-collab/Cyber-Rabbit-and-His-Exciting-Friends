import path from 'node:path';
import { spawn } from 'node:child_process';
import type {
  AIModelOption,
  ConnectorProbeResult,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
  QuotaInfo,
} from '../../../src/modules/controlCenter/types/controlCenter.ts';
import { safeServerLog, sanitizeUserError } from '../security/errorSanitizer.ts';
import { findCliBinary, resolveSpawnTarget } from './cliRunner.ts';

const DEFAULT_CEZAR_COCKPIT_URL = 'http://127.0.0.1:4321';

let sessionCallCount = 0;
let lastUpdatedAt: string | null = null;

const CEZAR_WORKFLOWS: AIModelOption[] = [
  { id: 'quick-task', label: 'Cezar Quick Task (기본 자동 실행)' },
];

function getCezarCockpitUrl(): string {
  return (process.env.CEZAR_API_URL || DEFAULT_CEZAR_COCKPIT_URL).trim().replace(/\/+$/, '');
}

async function findCezarCli(): Promise<string | null> {
  const appData = process.env.APPDATA || '';
  const envPath = (process.env.CEZAR_CLI_PATH || '').trim();
  return findCliBinary('cezar', [
    envPath,
    appData ? path.join(appData, 'npm', 'cezar.cmd') : '',
    'cezar',
  ]);
}

async function isCezarCockpitRunning(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(baseUrl, {
      signal: AbortSignal.timeout(1500),
    });
    return res.ok || res.status < 500;
  } catch {
    return false;
  }
}

function buildCezarQuota(): QuotaInfo {
  const cockpitUrl = getCezarCockpitUrl();
  return {
    remainingQuotaLabel: '연결된 AI(Claude/Gemini) 한도 사용',
    resetTimeLabel: 'Cezar 대시보드에서 실시간 확인',
    isExhausted: false,
    isApproachingLimit: false,
    source: 'cli_status',
    sessionCallCount,
    lastUpdatedAt,
    officialQuotaPageUrl: cockpitUrl,
  };
}

export async function probeCezarConnector(): Promise<ConnectorProbeResult> {
  const now = new Date().toISOString();
  const cli = await findCezarCli();
  const cockpitUrl = getCezarCockpitUrl();
  const cockpitRunning = await isCezarCockpitRunning(cockpitUrl);

  if (!cli) {
    return {
      serviceId: 'cezar',
      connectionStatus: '미연결',
      activeChannel: null,
      accountTier: 'free',
      modelCatalog: {
        source: 'unavailable',
        models: CEZAR_WORKFLOWS,
        defaultModelId: 'quick-task',
        supportsRuntimeSelection: false,
        note: 'Cezar CLI가 설치되어 있지 않습니다. (npm install -g @open-mercato/cezar)',
      },
      officialMethods: [
        {
          method: 'Cezar Orchestrator CLI (cezar run)',
          type: 'CLI',
          authMode: '로컬 로그인된 Claude/Gemini CLI 자동 연동',
          supportedInCurrentRuntime: true,
          availableNow: false,
          note: 'cezar CLI 미감지',
        },
      ],
      subscriptionSupportNote:
        'Cezar는 무료 오픈소스 오케스트레이터로, 로컬에 로그인된 Claude/Gemini CLI를 묶어 격리된 Git Worktree에서 작업을 실행합니다.',
      requiresPaidApproval: false,
      reason: 'Cezar CLI 미설치',
      quota: buildCezarQuota(),
      probedAt: now,
    };
  }

  return {
    serviceId: 'cezar',
    connectionStatus: '연결됨',
    activeChannel: cockpitRunning
      ? `Cezar Cockpit (${cockpitUrl}) + CLI`
      : 'Cezar CLI (cezar run)',
    accountTier: 'free',
    accountTierLabel: cockpitRunning ? 'Cezar 실행 중 (대시보드 활성)' : 'Cezar CLI 준비 완료',
    modelCatalog: {
      source: 'configured',
      models: CEZAR_WORKFLOWS,
      defaultModelId: 'quick-task',
      supportsRuntimeSelection: true,
      note: cockpitRunning
        ? `Cezar 대시보드(${cockpitUrl})가 실행 중이며 중앙통제실에서 직접 작업을 지시할 수 있습니다.`
        : '중앙통제실에서 바로 `cezar run`으로 멀티 에이전트 작업을 실행할 수 있습니다.',
    },
    officialMethods: [
      {
        method: 'Cezar Orchestrator CLI (cezar run)',
        type: 'CLI',
        authMode: '로컬 로그인된 Claude/Gemini CLI 자동 연동',
        supportedInCurrentRuntime: true,
        availableNow: true,
        note: `Cezar CLI 연결됨 (${cli})`,
      },
    ],
    subscriptionSupportNote:
      'Cezar는 로그인된 Claude/Gemini CLI를 자동 관리하고 독립된 Git Worktree에서 안전하게 작업을 수행합니다.',
    requiresPaidApproval: false,
    reason: cockpitRunning
      ? `Cezar CLI 및 Cockpit 대시보드(${cockpitUrl}) 연결됨`
      : 'Cezar CLI 연결됨 (cezar run 실행 가능)',
    quota: buildCezarQuota(),
    probedAt: now,
  };
}

export async function executeCezarConnector(
  req: ExecuteConnectorRequest
): Promise<ExecuteConnectorResponse> {
  const now = new Date().toISOString();
  const fail = (
    errorCode: NonNullable<ExecuteConnectorResponse['errorCode']>,
    errorMessage: string
  ): ExecuteConnectorResponse => ({
    ok: false,
    serviceId: 'cezar',
    channelUsed: null,
    text: '',
    errorCode,
    errorMessage,
    quotaUpdate: buildCezarQuota(),
    executedAt: now,
  });

  if (!req.userApprovedExecution) {
    return fail('APPROVAL_REQUIRED', 'Cezar 작업 실행 전 사용자 승인이 필요합니다.');
  }

  const cli = await findCezarCli();
  if (!cli) {
    return fail(
      'CLI_NOT_AVAILABLE',
      'Cezar CLI가 설치되어 있지 않습니다. (npm install -g @open-mercato/cezar)'
    );
  }

  const contextHeader =
    req.contextMessages && req.contextMessages.length > 0
      ? `[이전 AI 전달 기록]\n${req.contextMessages
          .map((m) => `- ${m.from}: ${m.content}`)
          .join('\n')}\n\n`
      : '';
  const taskPrompt = req.systemInstruction
    ? `[지침]\n${req.systemInstruction}\n\n${contextHeader}${req.prompt}`
    : `${contextHeader}${req.prompt}`;

  const workflow = req.model?.trim() || 'quick-task';
  if (!/^[a-zA-Z0-9._-]+$/.test(workflow)) {
    return fail('EXECUTION_FAILED', '선택한 Cezar 워크플로우 이름이 올바르지 않습니다.');
  }

  const repoDir = process.cwd();
  const args = ['run', taskPrompt, '--repo', repoDir, '--workflow', workflow];

  try {
    const stdout = await new Promise<string>((resolve, reject) => {
      const target = resolveSpawnTarget(cli, args);
      const child = spawn(target.command, target.args, {
        cwd: repoDir,
        env: { ...process.env },
        windowsHide: true,
      });

      let out = '';
      let errOut = '';
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('Cezar 작업 실행 시간 초과 (300초)'));
      }, 300_000);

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
        if (code === 0) {
          resolve(out || errOut);
        } else {
          reject(new Error(errOut.trim() || out.trim() || `Cezar CLI 종료 코드 ${code}`));
        }
      });
    });

    const text = stdout.trim();
    sessionCallCount += 1;
    lastUpdatedAt = new Date().toISOString();

    return {
      ok: true,
      serviceId: 'cezar',
      channelUsed: `Cezar Orchestrator (${workflow})`,
      modelUsed: workflow,
      text: text || 'Cezar 작업이 완료되었습니다.',
      quotaUpdate: buildCezarQuota(),
      executedAt: now,
    };
  } catch (err: unknown) {
    safeServerLog('cezarAdapter', err);
    const rawMsg = err instanceof Error ? err.message : String(err);
    return fail('EXECUTION_FAILED', sanitizeUserError(`Cezar 실행 실패: ${rawMsg}`));
  }
}
