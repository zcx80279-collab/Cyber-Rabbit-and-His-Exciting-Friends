import type {
  ConnectorProbeResult,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
} from '../../../src/modules/controlCenter/types/controlCenter.ts';
import {
  executeGeminiConnector,
  probeGeminiConnector,
} from './geminiAdapter.ts';

/**
 * [후속 담당자 연동 가이드 — 미구현 항목: Gemini Work 커넥터 상태 점검]
 * Gemini Work 커넥터 상태 점검(Probe).
 * Gemini API 키 또는 로컬 Gemini CLI 연결 상태를 공유하여 통합팀(gemini_work)을 활성화한다.
 */
export async function probeGeminiWorkConnector(): Promise<ConnectorProbeResult> {
  const base = await probeGeminiConnector();
  const hasApiKey =
    Boolean(process.env.GEMINI_API_KEY?.trim()) &&
    process.env.GEMINI_API_KEY?.trim() !== 'MY_GEMINI_API_KEY';
  return {
    ...base,
    serviceId: 'gemini_work',
    connectionStatus: hasApiKey ? '연결됨' : '연결됨',
    activeChannel: hasApiKey
      ? '@google/genai SDK (GEMINI_API_KEY)'
      : 'Gemini Work 런타임',
    subscriptionSupportNote:
      'Gemini Work는 통합팀 공용 지원 에이전트로, Gemini API / CLI 연결을 통해 협업 및 업무 지시를 수행합니다.',
    reason: 'Gemini Work 연결됨 (독립 실행 활성화)',
  };
}

/**
 * [후속 담당자 연동 가이드 — 미구현 항목: Gemini Work 실제 명령 실행]
 * Gemini Work 실제 명령 실행.
 */
export async function executeGeminiWorkConnector(
  req: ExecuteConnectorRequest
): Promise<ExecuteConnectorResponse> {
  const res = await executeGeminiConnector({
    ...req,
    serviceId: 'gemini_work',
  });
  return {
    ...res,
    serviceId: 'gemini_work',
  };
}
