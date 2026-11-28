import type {
  ConnectorProbeResult,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
} from '../../../src/modules/controlCenter/types/controlCenter.ts';

/**
 * ============================================================================
 * [후속 담당자 연동 가이드 — 미구현 항목: Gemini Work 커넥터 상태 점검(Probe)]
 * ============================================================================
 * 현재 `gemini_work`는 통합팀(`shared_support`, `multi` 직군) 신입사원 슬롯으로
 * UI·조직도·업무배정 데이터 구조에만 편입된 미연동 상태입니다.
 *
 * 후속 연동 시 아래 항목을 실제 점검 로직으로 교체하세요:
 * 1. 설치형(Electron) CLI 또는 Google Workspace OAuth 토큰 유효성 확인
 * 2. 연결 성공 시 `connectionStatus: '연결됨'`, `activeChannel` 설정
 * 3. `quota` (`remainingQuotaLabel`, `resetTimeLabel`, `isExhausted`, `isApproachingLimit`, `source`) 갱신
 * 4. `modelCatalog.models`에 사용 가능 모델 목록을 채우면 중앙통제실 유료/런타임 모델 선택기가 자동 노출됩니다.
 * ============================================================================
 */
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

/**
 * ============================================================================
 * [후속 담당자 연동 가이드 — 미구현 항목: Gemini Work 실제 명령 실행]
 * ============================================================================
 * 1. `req.userApprovedExecution` 검증 후 Google Workspace / Gemini Work SDK 또는 CLI 실행
 * 2. `req.systemInstruction`, `req.prompt`, `req.contextMessages`, `req.model` 전달
 * 3. 실행 결과 텍스트(`text`), 사용 채널(`channelUsed`), 모델명(`modelUsed`),
 *    응답 헤더 기반 실시간 한도(`quotaUpdate`)를 반환하면 `CentralControlEngine`이
 *    자동으로 메시지 기록·한도 상태(`근무 중`/`한도 임박`/`퇴근`)를 갱신합니다.
 * ============================================================================
 */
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
