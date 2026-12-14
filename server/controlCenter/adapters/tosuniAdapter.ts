import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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

const DEFAULT_TOSUNI_IMAGE_MODELS = [
  'imagen-4.0-generate-001',
  'imagen-3.0-generate-002',
] as const;

const ALLOWED_ASPECT_RATIOS = new Set(['1:1', '3:4', '4:3', '9:16', '16:9']);

export interface TosuniImageGenerateRequest {
  prompt: string;
  outputPath?: string;
  aspectRatio?: string;
  model?: string;
  requestedBy?: string;
}

export interface TosuniImageGenerateResponse {
  ok: boolean;
  serviceId: 'tosuni';
  filePath?: string;
  mimeType?: 'image/png';
  sizeBytes?: number;
  modelUsed?: string;
  requestedBy?: string;
  generatedAt: string;
  quotaUpdate: QuotaInfo;
  errorCode?: 'INVALID_REQUEST' | 'NOT_CONNECTED' | 'QUOTA_EXHAUSTED' | 'EXECUTION_FAILED';
  errorMessage?: string;
}

interface ImageGenClientLike {
  models: {
    generateImages: (params: {
      model: string;
      prompt: string;
      config?: {
        numberOfImages?: number;
        outputMimeType?: string;
        aspectRatio?: string;
      };
    }) => Promise<{
      generatedImages?: Array<{
        image?: {
          imageBytes?: string;
        };
      }>;
    }>;
  };
}

function buildDefaultImageOutputPath(): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const suffix = Math.random().toString(36).slice(2, 6);
  const fileName = `tosuni-${stamp}-${suffix}.png`;
  const baseDir =
    process.platform === 'win32'
      ? path.join('D:\\OS 중앙통제실', '생성이미지')
      : path.join(os.tmpdir(), 'cyber-rabbit-images');
  return path.join(baseDir, fileName);
}

/**
 * 개발팀 요청 시 토순이 전용 유료 Google API 키로 이미지를 생성해 파일로 저장한다.
 * 우체통 무료 키(`GEMINI_API_KEY`)는 절대 사용하지 않는다.
 */
export async function generateImageWithTosuni(
  req: TosuniImageGenerateRequest,
  resolvedApiKey?: string,
  clientFactory?: (apiKey: string) => ImageGenClientLike
): Promise<TosuniImageGenerateResponse> {
  const now = new Date().toISOString();
  const requestedBy = (req.requestedBy || 'dev_team').trim() || 'dev_team';
  const fail = (
    errorCode: NonNullable<TosuniImageGenerateResponse['errorCode']>,
    errorMessage: string
  ): TosuniImageGenerateResponse => ({
    ok: false,
    serviceId: 'tosuni',
    requestedBy,
    generatedAt: now,
    quotaUpdate: buildQuota(),
    errorCode,
    errorMessage,
  });

  const prompt = (req.prompt || '').trim();
  if (!prompt) {
    return fail('INVALID_REQUEST', '이미지 생성 프롬프트를 입력해 주세요.');
  }
  if (prompt.length > 4000) {
    return fail('INVALID_REQUEST', '이미지 생성 프롬프트는 4000자 이하로 입력해 주세요.');
  }

  const apiKey = resolveTosuniKey(resolvedApiKey);
  if (!apiKey) {
    return fail(
      'NOT_CONNECTED',
      '토순이 전용 키가 없어 이미지를 생성할 수 없습니다. 연동 관리에서 토순이 키를 입력해 주세요.'
    );
  }

  const aspectRatio =
    req.aspectRatio && ALLOWED_ASPECT_RATIOS.has(req.aspectRatio.trim())
      ? req.aspectRatio.trim()
      : '1:1';

  const candidateModels = req.model?.trim()
    ? [req.model.trim(), ...DEFAULT_TOSUNI_IMAGE_MODELS.filter((m) => m !== req.model?.trim())]
    : [...DEFAULT_TOSUNI_IMAGE_MODELS];

  const ai: ImageGenClientLike = clientFactory ? clientFactory(apiKey) : new GoogleGenAI({ apiKey });

  let imageBytesBase64 = '';
  let modelUsed = candidateModels[0];
  let lastError: unknown = null;

  for (let i = 0; i < candidateModels.length; i += 1) {
    const model = candidateModels[i];
    try {
      const response = await ai.models.generateImages({
        model,
        prompt,
        config: {
          numberOfImages: 1,
          outputMimeType: 'image/png',
          aspectRatio,
        },
      });
      sessionCallCount += 1;
      lastUpdatedAt = new Date().toISOString();
      const bytes = response?.generatedImages?.[0]?.image?.imageBytes;
      if (typeof bytes === 'string' && bytes.length > 0) {
        imageBytesBase64 = bytes;
        modelUsed = model;
        lastError = null;
        break;
      }
      lastError = new Error('이미지 생성 응답에 이미지 데이터가 비어 있습니다.');
    } catch (err: unknown) {
      lastError = err;
      const rawMsg = err instanceof Error ? err.message : String(err);
      const isModelNotFound = /404|not[_ ]found|unsupported|invalid model/i.test(rawMsg);
      if (isModelNotFound && i < candidateModels.length - 1) {
        continue;
      }
      break;
    }
  }

  if (!imageBytesBase64) {
    if (lastError) {
      safeServerLog('tosuniAdapter:generateImage', lastError);
    }
    const rawMsg = lastError instanceof Error ? lastError.message : String(lastError || '알 수 없는 오류');
    if (/429|resource_exhausted|quota|rate limit/i.test(rawMsg)) {
      return fail('QUOTA_EXHAUSTED', '토순이 키의 이미지 생성 API 한도(429)에 도달했습니다.');
    }
    return fail('EXECUTION_FAILED', sanitizeUserError(`토순이 이미지 생성 실패: ${rawMsg}`));
  }

  try {
    const targetPath = req.outputPath?.trim()
      ? path.resolve(req.outputPath.trim())
      : buildDefaultImageOutputPath();
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    const buffer = Buffer.from(imageBytesBase64, 'base64');
    await fs.writeFile(targetPath, buffer);
    return {
      ok: true,
      serviceId: 'tosuni',
      filePath: targetPath,
      mimeType: 'image/png',
      sizeBytes: buffer.byteLength,
      modelUsed,
      requestedBy,
      generatedAt: new Date().toISOString(),
      quotaUpdate: buildQuota(),
    };
  } catch (err: unknown) {
    safeServerLog('tosuniAdapter:saveImage', err);
    const rawMsg = err instanceof Error ? err.message : String(err);
    return fail('EXECUTION_FAILED', sanitizeUserError(`생성된 이미지 저장 실패: ${rawMsg}`));
  }
}
