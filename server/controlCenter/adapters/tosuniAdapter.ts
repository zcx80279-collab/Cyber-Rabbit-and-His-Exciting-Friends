import { GoogleGenAI } from '@google/genai';
import type {
  ConnectorProbeResult,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
  QuotaInfo,
} from '../../../src/modules/controlCenter/types/controlCenter.ts';
import { safeServerLog, sanitizeUserError } from '../security/errorSanitizer.ts';
import { boardInstructions, parseSkillCall, runSkillCall } from './gptSkills.ts';

const DEFAULT_MODEL = 'gemini-3.5-flash';
const TOSUNI_MODELS = [
  { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash (기본 추천)' },
  { id: 'gemini-3.5-pro', label: 'Gemini 3.5 Pro (고난도 검수)' },
];

export function resolveTosuniModel(requestedModel?: string | null): string {
  const trimmed = requestedModel?.trim();
  if (!trimmed || /^gemini-2\.5/i.test(trimmed)) {
    return DEFAULT_MODEL;
  }
  return trimmed;
}

let sessionCallCount = 0;
let lastUpdatedAt: string | null = null;

/**
 * 토순이는 우체통(무료 키)과 키를 섞지 않는다.
 * 우체통 키(`GEMINI_API_KEY`)로 대신 실행하는 폴백을 일부러 두지 않는다.
 */
function resolveTosuniKey(resolvedApiKey?: string): string {
  const candidate = (resolvedApiKey || process.env.TOSUNI_API_KEY || '').trim();
  if (!candidate || candidate === 'MY_GEMINI_API_KEY') return '';
  return candidate;
}

function buildQuota(): QuotaInfo {
  return {
    remainingQuotaLabel: '확인 불가 (유료 키 · 사용량은 Google AI Studio에서 확인)',
    resetTimeLabel: '확인 불가 (공식 초기화 시간 조회 미제공)',
    isExhausted: false,
    isApproachingLimit: false,
    source: 'not_exposed',
    sessionCallCount,
    lastUpdatedAt,
  };
}

/** 토순이 커넥터 상태 점검. 토순이 전용 키가 있으면 '연결됨'으로 본다. */
export async function probeTosuniConnector(
  resolvedApiKey?: string
): Promise<ConnectorProbeResult> {
  const hasApiKey = Boolean(resolveTosuniKey(resolvedApiKey));
  return {
    serviceId: 'tosuni',
    connectionStatus: hasApiKey ? '연결됨' : '미연결',
    activeChannel: hasApiKey ? '@google/genai SDK (토순이 유료 키)' : null,
    accountTier: 'unknown',
    modelCatalog: hasApiKey
      ? {
          source: 'configured',
          models: TOSUNI_MODELS,
          defaultModelId: DEFAULT_MODEL,
          supportsRuntimeSelection: true,
          note: '토순이 검수 모델을 선택할 수 있습니다. (기본: gemini-3.5-flash)',
        }
      : {
          source: 'unavailable',
          models: [],
          defaultModelId: null,
          supportsRuntimeSelection: false,
          note: '토순이 전용 키가 없어 모델 목록을 불러오지 못했습니다.',
        },
    officialMethods: [],
    subscriptionSupportNote:
      '토순이는 유료 Google API 키로 동작합니다. 연동 관리에서 토순이 전용 키를 입력해 주세요.',
    requiresPaidApproval: false,
    reason: hasApiKey
      ? '토순이 연결됨 (토순이 전용 유료 키)'
      : '토순이 전용 키가 설정되지 않아 대기 중입니다. (우체통 키로는 대신 연결하지 않습니다)',
    quota: buildQuota(),
    probedAt: new Date().toISOString(),
  };
}

const MAX_BOARD_READS = 3;

/** 토순이는 스킬 게시판 설명만 읽습니다. 파일 수정·명령 실행 동작은 받지 않습니다. */
export async function answerWithBoard(
  generate: (contents: string) => Promise<string>,
  prompt: string
): Promise<string> {
  const guide = boardInstructions();
  let contents = guide ? `${guide}\n\n${prompt}` : prompt;
  for (let reads = 0; ; reads += 1) {
    const text = await generate(contents);
    const call = guide ? parseSkillCall(text) : null;
    if (call?.action !== 'board' || reads > MAX_BOARD_READS) return text;
    const result = reads < MAX_BOARD_READS
      ? await runSkillCall(call, { prompt })
      : '더 읽을 수 없습니다. 지금까지 읽은 내용으로 답하세요.';
    contents += `\n\n[스킬 게시판 결과: ${String(call.name)}]\n${result}`;
  }
}

/** 토순이 실제 명령 실행. 토순이 전용 키로만 @google/genai SDK를 호출한다. */
export async function executeTosuniConnector(
  req: ExecuteConnectorRequest,
  resolvedApiKey?: string
): Promise<ExecuteConnectorResponse> {
  const now = new Date().toISOString();
  const fail = (
    errorCode: NonNullable<ExecuteConnectorResponse['errorCode']>,
    errorMessage: string
  ): ExecuteConnectorResponse => ({
    ok: false,
    serviceId: 'tosuni',
    channelUsed: null,
    text: '',
    errorCode,
    errorMessage,
    quotaUpdate: buildQuota(),
    executedAt: now,
  });

  if (!req.userApprovedExecution) {
    return fail('APPROVAL_REQUIRED', '토순이 실행 전 사용자 승인이 필요합니다.');
  }

  const apiKey = resolveTosuniKey(resolvedApiKey);
  if (!apiKey) {
    return fail(
      'NOT_CONNECTED',
      '토순이 전용 키가 없어 실행할 수 없습니다. 연동 관리에서 토순이 키를 입력해 주세요.'
    );
  }

  const contextHeader =
    req.contextMessages && req.contextMessages.length > 0
      ? `[이전 AI 전달 기록]\n${req.contextMessages
          .map((m) => `- ${m.from}: ${m.content}`)
          .join('\n')}\n\n`
      : '';
  const promptText = req.systemInstruction
    ? `[시스템 지시]\n${req.systemInstruction}\n\n${contextHeader}${req.prompt}`
    : `${contextHeader}${req.prompt}`;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const model = resolveTosuniModel(req.model);
    const text = await answerWithBoard(async (contents) => {
      const response = await ai.models.generateContent({ model, contents });
      sessionCallCount += 1;
      lastUpdatedAt = new Date().toISOString();
      return response.text ?? '';
    }, promptText);
    return {
      ok: true,
      serviceId: 'tosuni',
      channelUsed: '@google/genai SDK (토순이 유료 키)',
      modelUsed: model,
      text,
      quotaUpdate: buildQuota(),
      executedAt: new Date().toISOString(),
    };
  } catch (err: unknown) {
    safeServerLog('tosuniAdapter', err);
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (/429|resource_exhausted|quota|rate limit/i.test(rawMsg)) {
      return fail('QUOTA_EXHAUSTED', '토순이 키의 API 한도(429)에 도달했습니다.');
    }
    return fail('EXECUTION_FAILED', sanitizeUserError(`토순이 실행 실패: ${rawMsg}`));
  }
}
