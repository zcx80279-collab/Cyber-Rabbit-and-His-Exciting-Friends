import { GoogleGenAI } from '@google/genai';
import type {
  ConnectorProbeResult,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
} from '../../../src/modules/controlCenter/types/controlCenter.ts';
import {
  executeGeminiConnector,
  probeGeminiConnector,
} from './geminiAdapter.ts';

const DEFAULT_MODEL = 'gemini-2.5-flash';

function resolveEffectiveGeminiKey(resolvedApiKey?: string): string {
  const candidate = (resolvedApiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!candidate || candidate === 'MY_GEMINI_API_KEY') return '';
  return candidate;
}

/**
 * [후속 담당자 연동 가이드 — 미구현 항목: Gemini Work 커넥터 상태 점검]
 * Gemini Work 커넥터 상태 점검(Probe).
 * 유효한 GEMINI_API_KEY가 있으면 즉시 '연결됨'(출근) 상태로 활성화한다.
 */
export async function probeGeminiWorkConnector(
  resolvedApiKey?: string
): Promise<ConnectorProbeResult> {
  const base = await probeGeminiConnector(resolvedApiKey);
  const apiKey = resolveEffectiveGeminiKey(resolvedApiKey);
  const hasApiKey = Boolean(apiKey);
  return {
    ...base,
    serviceId: 'gemini_work',
    modelCatalog: hasApiKey
      ? {
          source: 'configured',
          models: [{ id: DEFAULT_MODEL, label: DEFAULT_MODEL }],
          defaultModelId: DEFAULT_MODEL,
          supportsRuntimeSelection: false,
          note: 'Gemini Work는 현재 이 모델로 고정되어 있습니다.',
        }
      : base.modelCatalog,
    connectionStatus: hasApiKey ? '연결됨' : base.connectionStatus,
    activeChannel: hasApiKey ? '@google/genai SDK (GEMINI_API_KEY)' : base.activeChannel,
    reason: hasApiKey
      ? 'Gemini Work 연결됨 (GEMINI_API_KEY SDK)'
      : 'GEMINI_API_KEY가 설정되지 않아 대기 중입니다.',
    subscriptionSupportNote:
      'Gemini Work는 통합팀 공용 지원 에이전트로, Gemini API 키를 통해 협업 및 업무 지시를 수행합니다.',
  };
}

/**
 * [후속 담당자 연동 가이드 — 미구현 항목: Gemini Work 실제 명령 실행]
 * Gemini Work 실제 명령 실행.
 * 유효한 GEMINI_API_KEY가 있으면 종료된 개인 CLI를 거치지 않고 @google/genai SDK로 직접 실행한다.
 */
export async function executeGeminiWorkConnector(
  req: ExecuteConnectorRequest,
  resolvedApiKey?: string
): Promise<ExecuteConnectorResponse> {
  const apiKey = resolveEffectiveGeminiKey(resolvedApiKey);
  if (apiKey) {
    const now = new Date().toISOString();
    if (!req.userApprovedExecution) {
      return {
        ok: false,
        serviceId: 'gemini_work',
        channelUsed: null,
        text: '',
        errorCode: 'APPROVAL_REQUIRED',
        errorMessage: 'Gemini Work 실행 전 사용자 승인이 필요합니다.',
        executedAt: now,
      };
    }
    try {
      const ai = new GoogleGenAI({ apiKey });
      const model = req.model?.trim() || DEFAULT_MODEL;
      const promptText = req.systemInstruction
        ? `[시스템 지시]\n${req.systemInstruction}\n\n${req.prompt}`
        : req.prompt;
      const response = await ai.models.generateContent({
        model,
        contents: promptText,
      });
      return {
        ok: true,
        serviceId: 'gemini_work',
        channelUsed: '@google/genai SDK (GEMINI_API_KEY)',
        modelUsed: model,
        text: (response.text ?? '').trim(),
        executedAt: new Date().toISOString(),
      };
    } catch (err: unknown) {
      return {
        ok: false,
        serviceId: 'gemini_work',
        channelUsed: '@google/genai SDK',
        text: '',
        errorCode: 'EXECUTION_FAILED',
        errorMessage:
          err instanceof Error ? err.message : 'Gemini Work SDK 실행 중 오류가 발생했습니다.',
        executedAt: new Date().toISOString(),
      };
    }
  }

  const res = await executeGeminiConnector(
    {
      ...req,
      serviceId: 'gemini_work',
    },
    resolvedApiKey
  );
  return {
    ...res,
    serviceId: 'gemini_work',
  };
}
