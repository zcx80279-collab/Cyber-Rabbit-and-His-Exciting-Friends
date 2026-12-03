import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  ConnectorProbeResult,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
} from '../../../src/modules/controlCenter/types/controlCenter.ts';

const execFileAsync = promisify(execFile);

const DEFAULT_REPO_URL = 'https://github.com/zcx80279-collab/Magic-Rabbit.git';
const DEFAULT_LOCAL_REPO = 'D:\\tools\\repos\\Magic-Rabbit';

async function resolveWorkingDirectory(): Promise<string> {
  if (fs.existsSync(path.join(DEFAULT_LOCAL_REPO, '.git'))) {
    return DEFAULT_LOCAL_REPO;
  }
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, '.git'))) {
    return cwd;
  }
  try {
    fs.mkdirSync(path.dirname(DEFAULT_LOCAL_REPO), { recursive: true });
    await execFileAsync('git', ['clone', DEFAULT_REPO_URL, DEFAULT_LOCAL_REPO], {
      timeout: 60_000,
      windowsHide: true,
    });
    return DEFAULT_LOCAL_REPO;
  } catch {
    return cwd;
  }
}

async function resolveAiderBinary(): Promise<string | null> {
  const candidates = [
    'D:\\tools\\uv\\bin\\aider.exe',
    'aider',
  ];
  for (const candidate of candidates) {
    if (candidate.includes('\\') && !fs.existsSync(candidate)) {
      continue;
    }
    try {
      await execFileAsync(candidate, ['--version'], {
        timeout: 5000,
        windowsHide: true,
        encoding: 'utf8',
        env: {
          ...process.env,
          PYTHONUTF8: '1',
          PYTHONIOENCODING: 'utf-8',
        },
      });
      return candidate;
    } catch {
      // try next
    }
  }
  return null;
}

export async function probeAiderConnector(): Promise<ConnectorProbeResult> {
  const aiderBinary = await resolveAiderBinary();
  const hasAiderCli = Boolean(aiderBinary);
  const now = new Date().toISOString();

  return {
    serviceId: 'aider',
    connectionStatus: hasAiderCli ? '연결됨' : '미연결',
    activeChannel: hasAiderCli ? 'Aider CLI (aider --message)' : null,
    accountTier: 'unknown',
    modelCatalog: {
      source: 'unavailable',
      models: [{ id: 'default', label: 'Aider 기본 모델 설정' }],
      defaultModelId: 'default',
      supportsRuntimeSelection: false,
      note: 'Aider CLI 환경설정(.aider.conf.yml 또는 환경변수)의 기본 모델을 사용합니다.',
    },
    officialMethods: [
      {
        method: 'Aider CLI (aider --message)',
        type: 'CLI',
        authMode: '로컬 CLI 및 API 키 환경변수',
        supportedInCurrentRuntime: true,
        availableNow: hasAiderCli,
        note: hasAiderCli
          ? `로컬 시스템에 aider CLI 감지됨 (${aiderBinary})`
          : '현재 실행 환경에 aider CLI가 설치되어 있지 않음',
      },
    ],
    subscriptionSupportNote:
      'Aider는 로컬 CLI(aider --message)를 통해 비대화형 코드 작성 및 수정 작업을 수행합니다.',
    requiresPaidApproval: false,
    reason: hasAiderCli
      ? 'Aider CLI 감지됨 (비대화형 --message 실행 가능)'
      : 'aider CLI 미감지로 미연결 상태',
    quota: {
      remainingQuotaLabel: '연결된 API 키/로컬 모델 한도에 따름',
      resetTimeLabel: '확인 불가',
      isExhausted: false,
      isApproachingLimit: false,
      source: 'cli_status',
      sessionCallCount: 0,
      lastUpdatedAt: now,
    },
    probedAt: now,
  };
}

export async function executeAiderConnector(
  req: ExecuteConnectorRequest,
  signal?: AbortSignal
): Promise<ExecuteConnectorResponse> {
  const now = new Date().toISOString();
  const aiderBinary = await resolveAiderBinary();

  if (!aiderBinary) {
    return {
      ok: false,
      serviceId: 'aider',
      channelUsed: null,
      text: '',
      errorCode: 'NOT_CONNECTED',
      errorMessage: 'Aider CLI가 설치되어 있지 않아 실행할 수 없습니다.',
      executedAt: now,
    };
  }

  const promptParts = [
    req.systemInstruction ? `[시스템 지침]\n${req.systemInstruction}` : '',
    req.prompt,
  ].filter(Boolean);
  const fullPrompt = promptParts.join('\n\n');
  const cwd = await resolveWorkingDirectory();

  try {
    const { stdout, stderr } = await execFileAsync(
      aiderBinary,
      [
        '--message',
        fullPrompt,
        '--yes',
        '--no-auto-commits',
        '--no-pretty',
        '--no-stream',
      ],
      {
        cwd,
        timeout: 120_000,
        maxBuffer: 1024 * 1024 * 4,
        windowsHide: true,
        encoding: 'utf8',
        env: {
          ...process.env,
          PYTHONUTF8: '1',
          PYTHONIOENCODING: 'utf-8',
        },
        signal,
      }
    );

    const output = (stdout || stderr || '').trim();
    return {
      ok: true,
      serviceId: 'aider',
      channelUsed: 'Aider CLI (aider --message)',
      text: output || 'Aider 작업이 완료되었습니다.',
      executedAt: new Date().toISOString(),
    };
  } catch (error: unknown) {
    const errObj = error as {
      message?: string;
      code?: number | string;
      stdout?: string;
      stderr?: string;
    };
    const details = [
      errObj.code !== undefined ? `exit code: ${errObj.code}` : '',
      errObj.stdout?.trim() ? `[stdout]\n${errObj.stdout.trim()}` : '',
      errObj.stderr?.trim() ? `[stderr]\n${errObj.stderr.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    return {
      ok: false,
      serviceId: 'aider',
      channelUsed: 'Aider CLI (aider --message)',
      text: '',
      errorCode: 'EXECUTION_FAILED',
      errorMessage: `Aider 실행 실패: ${errObj.message ?? String(error)}${details ? `\n\n${details}` : ''}`,
      executedAt: new Date().toISOString(),
    };
  }
}
