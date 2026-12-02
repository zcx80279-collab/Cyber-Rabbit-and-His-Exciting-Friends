import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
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
      const { stdout } = await execFileAsync(cmd, [candidate], {
        timeout: 2000,
        windowsHide: true,
      });
      const firstLine = stdout.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim();
      if (firstLine) return firstLine;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

async function findGeminiCli(): Promise<string | null> {
  const appData = process.env.APPDATA || '';
  const envPath = (process.env.GEMINI_CLI_PATH || '').trim();
  return resolveCliBinary([
    envPath,
    appData ? path.join(appData, 'npm', 'gemini.cmd') : '',
    'gemini',
  ]);
}

const GEMINI_CLI_MODELS = [
  { id: 'auto', label: '자동 선택 (Gemini CLI)' },
  { id: 'gemini-3-pro-preview', label: 'Gemini 3 Pro' },
  { id: 'gemini-3-flash-preview', label: 'Gemini 3 Flash' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite' },
];

function isQuotaExceededError(message: string): boolean {
  return /429|resource_exhausted|quota|spending cap|rate limit|limit exceeded/i.test(message);
}

export function resumeGeminiAfterLimit(): void {
  persistGeminiQuotaBlocked(false);
}

export async function probeGeminiConnector(resolvedApiKey?: string): Promise<ConnectorProbeResult> {
  ensureGeminiQuotaStateInitialized();
  const now = new Date().toISOString();
  return {
    serviceId: 'gemini',
    connectionStatus: '미연결',
    activeChannel: null,
    accountTier: 'unknown',
    modelCatalog: {
      source: 'unavailable',
      models: [],
      defaultModelId: null,
      supportsRuntimeSelection: false,
      note: 'Gemini 연동은 현재 비활성화되어 있습니다.',
    },
    officialMethods: [],
    subscriptionSupportNote: '현재 비활성화됨 (필요 시 재활성화)',
    requiresPaidApproval: false,
    reason: '현재 비활성화됨 (필요 시 재활성화)',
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

  // 1. Use Gemini CLI for the Gemini agent (subscription quota first, no GEMINI_API_KEY passed)
  const cli = await findGeminiCli();
  if (cli) {
    const cleanEnv = { ...process.env };
    delete cleanEnv.GEMINI_API_KEY;
    delete cleanEnv.GOOGLE_API_KEY;
    cleanEnv.GEMINI_CLI_TRUST_WORKSPACE = 'true';
    try {
      const model = req.model?.trim();
      if (model && !/^(?:auto|gemini-[a-z0-9][a-z0-9.-]*)$/i.test(model)) {
        return fail('EXECUTION_FAILED', '선택한 Gemini 모델 ID가 올바르지 않습니다.');
      }
      const args = [
        '--skip-trust',
        ...(model && model !== 'auto' ? ['--model', model] : []),
        ...(req.userApprovedExecution ? ['--yolo'] : []),
      ];
      const stdout = await new Promise<string>((resolve, reject) => {
        const child = spawn(cli, args, {
          env: cleanEnv,
          shell: process.platform === 'win32',
          windowsHide: true,
        });
        let out = '';
        let errOut = '';
        const timer = setTimeout(() => {
          child.kill();
          reject(new Error('Gemini CLI 실행 시간 초과 (180초)'));
        }, 180000);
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
            resolve(out);
          } else {
            reject(new Error(errOut.trim() || `Gemini CLI 종료 코드 ${code}`));
          }
        });
        child.stdin.write(finalPrompt);
        child.stdin.end();
      });
      const text = stdout.trim();
      if (!text) {
        return fail('EXECUTION_FAILED', 'Gemini CLI가 빈 응답을 반환했습니다.');
      }
      sessionCallCount += 1;
      lastUpdatedAt = new Date().toISOString();
      return {
        ok: true,
        serviceId: 'gemini',
        channelUsed: 'Gemini CLI (Google 계정 세션)',
        text,
        modelUsed: model || undefined,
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
      // CLI 실행 실패(예: 개인용 Gemini CLI 지원 종료) 시 GEMINI_API_KEY가 있으면 SDK로 자동 폴백
      const fallbackKey = (resolvedApiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
      if (!fallbackKey || fallbackKey === 'MY_GEMINI_API_KEY') {
        const isDeprecatedClient = /no longer supported|migrate to the antigravity/i.test(rawMsg);
        return fail(
          'EXECUTION_FAILED',
          isDeprecatedClient
            ? 'Google이 개인용 Gemini CLI 세션을 종료했습니다. 설정에서 GEMINI_API_KEY를 입력하거나 Ollama를 사용해 주세요.'
            : sanitizeUserError(`Gemini CLI 실행 실패: ${rawMsg}`)
        );
      }
      // 아래 2번(@google/genai SDK) 경로로 자동 폴백 진행
    }
  }

  // 2. Fallback to @google/genai SDK if GEMINI_API_KEY is configured
  const apiKey = (resolvedApiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return fail(
      'NOT_CONNECTED',
      'Gemini CLI 및 GEMINI_API_KEY가 없어 실행할 수 없습니다.'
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
