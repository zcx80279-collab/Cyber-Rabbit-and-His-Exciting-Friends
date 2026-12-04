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
export async function probeGeminiWorkConnector(
  resolvedApiKey?: string
): Promise<ConnectorProbeResult> {
  const base = await probeGeminiConnector(resolvedApiKey);
  return {
    ...base,
    serviceId: 'gemini_work',
    subscriptionSupportNote:
      'Gemini Work는 통합팀 공용 지원 에이전트로, Gemini API 키를 통해 협업 및 업무 지시를 수행합니다.',
  };
}

/**
 * [후속 담당자 연동 가이드 — 미구현 항목: Gemini Work 실제 명령 실행]
 * Gemini Work 실제 명령 실행.
 */
export async function executeGeminiWorkConnector(
  req: ExecuteConnectorRequest,
  resolvedApiKey?: string
): Promise<ExecuteConnectorResponse> {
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
