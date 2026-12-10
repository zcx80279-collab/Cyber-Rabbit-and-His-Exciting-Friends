/**
 * 일반 제미나이: API 키가 아니라 Google AI Pro 구독으로 실행합니다.
 * 통로는 Antigravity CLI(`agy`)이고 Gemini 모델만 씁니다.
 * 조사 담당이라 `--mode plan`과 빈 전용 폴더에서 실행해 파일을 고치지 않게 합니다.
 * (구독 한도는 Antigravity와 함께 씁니다.)
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  ConnectorProbeResult,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
  QuotaInfo,
} from '../../../src/modules/controlCenter/types/controlCenter.ts';
import { safeServerLog, sanitizeUserError } from '../security/errorSanitizer.ts';
import { getAgyModels, resolveAgyBinary } from './antigravityAdapter.ts';

const execFileAsync = promisify(execFile);
const DEFAULT_MODEL = 'gemini-4-carbon-medium';
const TIMEOUT_MS = 5 * 60 * 1000;

let sessionCallCount = 0;
let lastExhausted = false;
let lastUpdatedAt: string | null = null;

function buildGeminiQuota(): QuotaInfo {
  return {
    remainingQuotaLabel: lastExhausted
      ? '0 (한도 초과 · 자동 차단됨)'
      : '확인 불가 (구독 한도 · Antigravity와 공유)',
    resetTimeLabel: '확인 불가 (공식 초기화 시간 조회 미제공)',
    isExhausted: lastExhausted,
    isApproachingLimit: false,
    source: lastExhausted ? 'error_429' : 'not_exposed',
    sessionCallCount,
    lastUpdatedAt,
  };
}

export function resumeGeminiAfterLimit(): void {
  lastExhausted = false;
  lastUpdatedAt = new Date().toISOString();
}

export function buildGeminiArgs(prompt: string, model?: string): string[] {
  const selected = model && /^gemini-[a-z0-9.-]+$/i.test(model) ? model : DEFAULT_MODEL;
  return [
    '-p',
    prompt,
    '--mode',
    'plan',
    '--output-format',
    'json',
    '--model',
    selected,
    '--print-timeout',
    `${TIMEOUT_MS / 1000 - 10}s`,
  ];
}

export function parseGeminiOutput(stdout: string): string {
  const parsed = JSON.parse(stdout.trim()) as { status?: unknown; response?: unknown };
  if (parsed.status !== 'SUCCESS' || typeof parsed.response !== 'string') {
    throw new Error(`Gemini 실행 실패 (${String(parsed.status)})`);
  }
  return parsed.response.trim();
}

export async function probeGeminiConnector(): Promise<ConnectorProbeResult> {
  const binary = await resolveAgyBinary();
  const models = binary
    ? (await getAgyModels(binary)).filter((m) => m.id.startsWith('gemini-'))
    : [];
  const reason = binary
    ? '일반 제미나이 연결됨 (Google 구독 · agy)'
    : 'Antigravity CLI(agy)가 없어 연결할 수 없습니다.';
  return {
    serviceId: 'gemini',
    connectionStatus: binary ? '연결됨' : '미연결',
    activeChannel: binary ? 'Google 구독 (agy · Gemini 모델)' : null,
    accountTier: 'unknown',
    modelCatalog: {
      source: models.length ? 'live' : 'unavailable',
      models,
      defaultModelId: models.length ? DEFAULT_MODEL : null,
      supportsRuntimeSelection: models.length > 0,
      note: 'agy models 목록 중 Gemini 모델입니다.',
    },
    officialMethods: [],
    subscriptionSupportNote: 'Google AI Pro 구독을 사용하며 API 키가 필요 없습니다.',
    requiresPaidApproval: false,
    reason,
    quota: buildGeminiQuota(),
    probedAt: new Date().toISOString(),
  };
}

export async function executeGeminiConnector(
  req: ExecuteConnectorRequest
): Promise<ExecuteConnectorResponse> {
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
    return fail('QUOTA_EXHAUSTED', 'Gemini 구독 한도에 도달해 호출이 자동 차단되었습니다.');
  }
  const binary = await resolveAgyBinary();
  if (!binary) {
    return fail('NOT_CONNECTED', 'Antigravity CLI(agy)가 없어 실행할 수 없습니다.');
  }

  const context = req.contextMessages?.length
    ? `[이전 AI 전달 기록]\n${req.contextMessages.map((m) => `- ${m.from}: ${m.content}`).join('\n')}`
    : '';
  const prompt = [
    req.systemInstruction ? `[시스템 지시]\n${req.systemInstruction}` : '',
    '조사·답변 업무입니다. 계획서를 만들거나 승인을 묻지 말고, 모드 설명 없이 최종 답만 쓰세요.',
    context,
    req.prompt,
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const cwd = path.join(os.tmpdir(), 'cyberrabbit-gemini');
    fs.mkdirSync(cwd, { recursive: true });
    const args = buildGeminiArgs(prompt, req.model?.trim());
    const runOnce = async (): Promise<string> => {
      const running = execFileAsync(binary, args, {
        cwd,
        timeout: TIMEOUT_MS,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
      });
      running.child.stdin?.end();
      return parseGeminiOutput((await running).stdout);
    };
    let text = await runOnce();
    if (!text) {
      // 간헐적 빈 응답 시 1회 자동 재시도
      await new Promise((resolve) => setTimeout(resolve, 400));
      text = await runOnce();
    }
    if (!text) return fail('EXECUTION_FAILED', 'Gemini가 빈 응답을 반환했습니다.');
    sessionCallCount += 1;
    lastUpdatedAt = new Date().toISOString();
    return {
      ok: true,
      serviceId: 'gemini',
      channelUsed: 'Google 구독 (agy)',
      modelUsed: args[args.indexOf('--model') + 1],
      text,
      quotaUpdate: buildGeminiQuota(),
      executedAt: now,
    };
  } catch (err: unknown) {
    safeServerLog('geminiAdapter', err);
    const message = err instanceof Error ? err.message : String(err);
    if (/429|resource_exhausted|quota|rate limit/i.test(message)) {
      lastExhausted = true;
      return fail('QUOTA_EXHAUSTED', 'Gemini 구독 한도(429)에 도달했습니다.');
    }
    // 실행 오류 메시지에는 지시문 전체가 들어갈 수 있어 사용자에게 그대로 보여 주지 않습니다.
    return fail('EXECUTION_FAILED', sanitizeUserError('Gemini 실행에 실패했습니다.'));
  }
}

export async function checkGeminiQuota(): Promise<{
  ok: boolean;
  exhausted: boolean;
  message: string;
  quota: QuotaInfo;
}> {
  const res = await executeGeminiConnector({
    serviceId: 'gemini',
    prompt: '연결 확인용입니다. "확인" 한 단어만 답하세요.',
    userApprovedExecution: true,
  });
  return {
    ok: res.ok,
    exhausted: lastExhausted,
    message: res.ok ? `한도 정상 — 응답: ${res.text.slice(0, 40)}` : res.errorMessage || '한도 확인 실패',
    quota: buildGeminiQuota(),
  };
}
