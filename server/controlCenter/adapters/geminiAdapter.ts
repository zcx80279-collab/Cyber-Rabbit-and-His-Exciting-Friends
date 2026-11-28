import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GoogleGenAI } from '@google/genai';
import type {
  ConnectorProbeResult,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
  QuotaInfo,
} from '../../../src/modules/controlCenter/types/controlCenter.ts';
import { safeServerLog, sanitizeUserError } from '../security/errorSanitizer.ts';

const execFileAsync = promisify(execFile);

let sessionCallCount = 0;
let lastExhausted = false;
let lastUpdatedAt: string | null = null;
let quotaStatePath: string | null = null;
let quotaInitialized = false;

function ensureGeminiQuotaStateInitialized(): void {
  if (quotaInitialized) return;
  quotaInitialized = true;
  const bridge = (
    globalThis as unknown as {
      __cyberRabbitGeminiBridge?: { quotaStatePath?: string };
    }
  ).__cyberRabbitGeminiBridge;
  if (!bridge?.quotaStatePath) return;
  quotaStatePath = bridge.quotaStatePath;
  try {
    const parsed = JSON.parse(fs.readFileSync(quotaStatePath, 'utf8')) as {
      blocked?: boolean;
      updatedAt?: string;
    };
    lastExhausted = parsed.blocked === true;
    if (typeof parsed.updatedAt === 'string') lastUpdatedAt = parsed.updatedAt;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      safeServerLog('gemini/quota-state-read', error);
    }
  }
}

function persistGeminiQuotaBlocked(blocked: boolean): void {
  ensureGeminiQuotaStateInitialized();
  lastExhausted = blocked;
  lastUpdatedAt = new Date().toISOString();
  if (!quotaStatePath) return;
  try {
    fs.mkdirSync(path.dirname(quotaStatePath), { recursive: true });
    fs.writeFileSync(
      quotaStatePath,
      JSON.stringify({ blocked, updatedAt: lastUpdatedAt }),
      'utf8'
    );
  } catch {
    // Keep in-memory block even if disk write fails
  }
}

function buildGeminiQuota(): QuotaInfo {
  ensureGeminiQuotaStateInitialized();
  return {
    remainingQuotaLabel: lastExhausted
      ? '0 (한도 초과 · 자동 차단됨)'
      : '확인 불가 (공식 사전 잔여량 조회 미제공 · 한도 확인 버튼으로 점검)',
    resetTimeLabel: '확인 불가 (공식 초기화 시간 조회 미제공)',
    isExhausted: lastExhausted,
    isApproachingLimit: false,
    source: lastExhausted ? 'error_429' : 'not_exposed',
    sessionCallCount,
    lastUpdatedAt,
  };
}

async function resolveCliBinary(candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (candidate.includes('\\') || candidate.includes('/')) {
      if (fs.existsSync(candidate)) return candidate;
      continue;
    }
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    try {
      const { stdout } = await execFileAsync(cmd, [candidate], { timeout: 2000 });
      const firstLine = stdout.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim();
      if (firstLine) return firstLine;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

async function findGeminiCli(): Promise<{ kind: 'agy' | 'gemini'; bin: string } | null> {
  const localAppData = process.env.LOCALAPPDATA || '';
  const appData = process.env.APPDATA || '';
  const agyBin = await resolveCliBinary([
    process.env.AI_MANAGER_AGY_PATH || '',
    path.join(path.dirname(process.execPath), '..', 'agy', 'bin', 'agy.exe'),
    localAppData ? path.join(localAppData, 'agy', 'bin', 'agy.exe') : '',
    'agy',
  ]);
  if (agyBin) return { kind: 'agy', bin: agyBin };

  const geminiBin = await resolveCliBinary([
    appData ? path.join(appData, 'npm', 'gemini.cmd') : '',
    'gemini',
  ]);
  if (geminiBin) return { kind: 'gemini', bin: geminiBin };

  return null;
}

function isQuotaExceededError(message: string): boolean {
  return /429|resource_exhausted|quota|spending cap|rate limit|limit exceeded/i.test(message);
}

export function resumeGeminiAfterLimit(): void {
  persistGeminiQuotaBlocked(false);
}

export async function probeGeminiConnector(resolvedApiKey?: string): Promise<ConnectorProbeResult> {
  ensureGeminiQuotaStateInitialized();
  const effectiveKey = (resolvedApiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  const hasApiKey = effectiveKey.length > 0 && effectiveKey !== 'MY_GEMINI_API_KEY';
  const cli = await findGeminiCli();
  const now = new Date().toISOString();

  const connected = Boolean(cli) || hasApiKey;
  const activeChannel = cli
    ? cli.kind === 'agy'
      ? `Antigravity CLI (${cli.bin})`
      : `Gemini CLI (${cli.bin})`
    : hasApiKey
      ? '@google/genai SDK (GEMINI_API_KEY)'
      : null;

  const isPaidApiChannel = !cli && hasApiKey;

  return {
    serviceId: 'gemini',
    connectionStatus: lastExhausted ? '오류' : connected ? '연결됨' : '미연결',
    activeChannel,
    accountTier: isPaidApiChannel ? 'paid' : 'unknown',
    accountTierLabel: isPaidApiChannel
      ? 'Gemini API 유료/종량제 경로'
      : undefined,
    modelCatalog: isPaidApiChannel
      ? {
          source: 'configured',
          models: [
            {
              id: 'gemini-4-hydrogen',
              label: 'gemini-4-hydrogen (현재 연결 모델)',
            },
          ],
          defaultModelId: 'gemini-4-hydrogen',
          supportsRuntimeSelection: false,
          note: '현재 어댑터에 확인된 단일 모델만 표시됩니다. 실시간 전체 모델 목록 조회는 추후 연동 예정입니다.',
        }
      : {
          source: 'unavailable',
          models: [],
          defaultModelId: null,
          supportsRuntimeSelection: false,
          note: cli
            ? '로컬 공식 CLI(agy/gemini)의 실시간 모델 목록 조회는 추후 연동 예정입니다.'
            : 'Gemini 연결 후 지원 모델 정보를 확인합니다.',
        },
    officialMethods: [
      {
        method: '공식 CLI 구독 세션 (agy / gemini)',
        type: 'CLI',
        authMode: 'Google 구독 계정 세션 (API 키 미전달)',
        supportedInCurrentRuntime:
          process.platform === 'win32' || process.platform === 'darwin' || process.platform === 'linux',
        availableNow: Boolean(cli),
        note: cli
          ? `로컬 공식 CLI 감지됨 (${cli.bin}) — 구독 한도 우선 사용`
          : '로컬에 agy 또는 gemini CLI가 설치되어 있지 않음',
      },
      {
        method: '@google/genai TypeScript SDK',
        type: 'SDK',
        authMode: 'GEMINI_API_KEY (종량제/프로젝트 키)',
        supportedInCurrentRuntime: true,
        availableNow: hasApiKey,
        note: hasApiKey
          ? 'GEMINI_API_KEY 감지됨 (CLI 미설치 시 보조 경로)'
          : 'GEMINI_API_KEY 환경변수가 설정되지 않음',
      },
    ],
    subscriptionSupportNote:
      '설치된 공식 CLI(agy / gemini)가 감지되면 API 키를 전달하지 않고 Google 구독 세션을 우선 사용합니다. 한도(429) 도달 시 추가 호출을 자동 차단합니다.',
    requiresPaidApproval: !cli,
    reason: lastExhausted
      ? 'Gemini 사용량 한도 도달: 추가 호출 자동 차단됨 (사용량 확인 후 재시도 필요)'
      : connected
        ? `공식 경로 확인됨 (${activeChannel})`
        : '공식 CLI(agy/gemini) 미설치 및 GEMINI_API_KEY 미설정으로 연결 불가',
    quota: buildGeminiQuota(),
    probedAt: now,
  };
}

export async function checkGeminiQuota(resolvedApiKey?: string): Promise<{
  ok: boolean;
  exhausted: boolean;
  message: string;
  quota: QuotaInfo;
}> {
  const res = await executeGeminiConnector(
    {
      serviceId: 'gemini',
      prompt: '연결 및 한도 확인용 짧은 테스트입니다. "확인" 한 단어만 답하세요.',
      userApprovedExecution: true,
    },
    resolvedApiKey
  );
  if (res.ok) {
    return {
      ok: true,
      exhausted: false,
      message: `한도 정상 (${res.channelUsed ?? 'Gemini'}) — 응답: ${res.text.slice(0, 40)}`,
      quota: buildGeminiQuota(),
    };
  }
  return {
    ok: false,
    exhausted: lastExhausted,
    message: res.errorMessage || '한도 확인 실패',
    quota: buildGeminiQuota(),
  };
}

export async function executeGeminiConnector(
  req: ExecuteConnectorRequest,
  resolvedApiKey?: string
): Promise<ExecuteConnectorResponse> {
  ensureGeminiQuotaStateInitialized();
  const now = new Date().toISOString();
  const fail = (
    errorCode: NonNullable<ExecuteConnectorResponse['errorCode']>,
    errorMessage: string
  ): ExecuteConnectorResponse => ({
    ok: false,
    serviceId: 'gemini',
    channelUsed: null,
    text: '',
    errorCode,
    errorMessage,
    quotaUpdate: buildGeminiQuota(),
    executedAt: now,
  });

  if (!req.userApprovedExecution) {
    return fail('APPROVAL_REQUIRED', 'Gemini 실행 전 사용자 승인이 필요합니다.');
  }
  if (lastExhausted) {
    return fail(
      'QUOTA_EXHAUSTED',
      'Gemini 사용량 한도에 도달해 호출이 자동 차단되었습니다. 사용량 확인 후 재시도하세요.'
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

  // 1. Prefer existing local CLI (subscription quota first, no GEMINI_API_KEY passed)
  const cli = await findGeminiCli();
  if (cli) {
    const cleanEnv = { ...process.env };
    delete cleanEnv.GEMINI_API_KEY;
    delete cleanEnv.GOOGLE_API_KEY;
    try {
      const args = cli.kind === 'agy' ? ['-p', finalPrompt] : ['-p', finalPrompt];
      const { stdout } = await execFileAsync(cli.bin, args, {
        env: cleanEnv,
        timeout: 45000,
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
      });
      const text = stdout.trim();
      sessionCallCount += 1;
      lastUpdatedAt = new Date().toISOString();
      return {
        ok: true,
        serviceId: 'gemini',
        channelUsed: `${cli.kind === 'agy' ? 'Antigravity' : 'Gemini'} CLI (구독 세션)`,
        text: text || '(빈 응답)',
        quotaUpdate: buildGeminiQuota(),
        executedAt: now,
      };
    } catch (err: unknown) {
      safeServerLog('geminiAdapter/cli', err);
      const rawMsg = err instanceof Error ? err.message : String(err);
      if (isQuotaExceededError(rawMsg)) {
        persistGeminiQuotaBlocked(true);
        return fail(
          'QUOTA_EXHAUSTED',
          'Gemini 구독 한도(429)에 도달해 추가 호출을 자동 차단했습니다.'
        );
      }
      return fail('EXECUTION_FAILED', sanitizeUserError(`Gemini CLI 실행 실패: ${rawMsg}`));
    }
  }

  // 2. Fallback to @google/genai SDK if GEMINI_API_KEY is configured
  const apiKey = (resolvedApiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return fail(
      'NOT_CONNECTED',
      '설치된 공식 CLI(agy/gemini) 및 GEMINI_API_KEY가 없어 실행할 수 없습니다.'
    );
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: finalPrompt,
      config: req.systemInstruction ? { systemInstruction: req.systemInstruction } : undefined,
    });

    const text = response.text?.trim() || '';
    sessionCallCount += 1;
    lastUpdatedAt = new Date().toISOString();

    return {
      ok: true,
      serviceId: 'gemini',
      channelUsed: '@google/genai SDK (gemini-4-hydrogen)',
      modelUsed: 'gemini-4-hydrogen',
      text,
      quotaUpdate: buildGeminiQuota(),
      executedAt: now,
    };
  } catch (err: unknown) {
    safeServerLog('geminiAdapter', err);
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (isQuotaExceededError(rawMsg)) {
      persistGeminiQuotaBlocked(true);
      return fail(
        'QUOTA_EXHAUSTED',
        'Gemini API 한도(429 RESOURCE_EXHAUSTED)에 도달해 추가 호출을 자동 차단했습니다.'
      );
    }
    return fail('EXECUTION_FAILED', sanitizeUserError(`Gemini 실행 실패: ${rawMsg}`));
  }
}
