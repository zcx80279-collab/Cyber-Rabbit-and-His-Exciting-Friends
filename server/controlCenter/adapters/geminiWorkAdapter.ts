import type {
  ConnectorProbeResult,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
} from '../../../src/modules/controlCenter/types/controlCenter.ts';

export async function probeGeminiWorkConnector(): Promise<ConnectorProbeResult> {
  return {
    serviceId: 'gemini_work',
    connectionStatus: '미연결',
    activeChannel: null,
    officialMethods: [
      {
        method: 'Google Workspace / Gemini Work CLI (연동 준비 중)',
        type: 'CLI',
        authMode: 'Google Account OAuth / CLI Login',
        supportedInCurrentRuntime: process.env.CYBERRABBIT_DESKTOP === '1',
        availableNow: false,
        note: '설치형 프로그램에서 Gemini Work 연결 설정을 완료한 뒤 활성화됩니다.',
      },
    ],
    subscriptionSupportNote:
      'Gemini Work는 공용 지원(멀티 직군) 신입사원으로 편입되었으며, 실제 연결 및 실행 권한은 설치형 프로그램에서 사용자 확인 후 활성화됩니다.',
    requiresPaidApproval: false,
    reason: 'Gemini Work 연동 준비 완료 (미연결 상태 · 설치형 프로그램에서 연결 필요)',
    quota: {
      remainingQuotaLabel: '미연결',
      resetTimeLabel: '-',
      isExhausted: false,
      isApproachingLimit: false,
      source: 'not_exposed',
      sessionCallCount: 0,
      lastUpdatedAt: new Date().toISOString(),
      officialQuotaPageUrl: null,
    },
    probedAt: new Date().toISOString(),
    accountTier: 'unknown',
    accountTierLabel: '미연결 (연동 준비)',
    modelCatalog: {
      source: 'unavailable',
      models: [],
      defaultModelId: null,
      supportsRuntimeSelection: false,
      note: '연결 완료 후 사용 가능한 모델 목록이 표시됩니다.',
    },
  };
}

export async function executeGeminiWorkConnector(
  _req: ExecuteConnectorRequest
): Promise<ExecuteConnectorResponse> {
  return {
    ok: false,
    serviceId: 'gemini_work',
    channelUsed: null,
    text: '',
    errorCode: 'NOT_CONNECTED',
    errorMessage:
      'Gemini Work가 아직 연결되지 않았습니다. 설치형 프로그램에서 연결 설정을 완료한 뒤 실행하세요.',
    executedAt: new Date().toISOString(),
  };
}
