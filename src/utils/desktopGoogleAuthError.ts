export interface DesktopGoogleAuthErrorClassification {
  code: string;
  userMessage: string;
  detail: string;
  retryable: boolean;
}

function sanitizeDetail(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 220);
}

/**
 * Classifies PC system-browser Firebase Auth errors using actual Firebase error codes
 * and timing metadata instead of assuming third-party cookie blocking.
 */
export function classifyDesktopGoogleAuthError(
  error: unknown,
  options: { elapsedMs?: number } = {}
): DesktopGoogleAuthErrorClassification {
  const errObj = error as { code?: unknown; message?: unknown } | null | undefined;
  const code = typeof errObj?.code === 'string' && errObj.code.trim()
    ? errObj.code.trim()
    : 'unknown';
  const rawMessage = sanitizeDetail(errObj?.message);
  const elapsedMs = typeof options.elapsedMs === 'number' && Number.isFinite(options.elapsedMs)
    ? options.elapsedMs
    : undefined;

  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      userMessage:
        'Firebase에서 PC앱 로그인 주소(localhost)가 허용되지 않았습니다.\nFirebase Authentication → Settings → Authorized domains에 localhost를 추가한 뒤 앱에서 다시 연결해 주세요. [auth/unauthorized-domain]',
      detail: rawMessage || 'Unauthorized domain (localhost)',
      retryable: false,
    };
  }

  if (code === 'auth/popup-blocked') {
    return {
      code,
      userMessage:
        '브라우저에서 Google 로그인 팝업이 차단되었습니다. 주소창의 팝업 차단을 해제한 뒤 "Google로 로그인" 버튼을 다시 눌러 주세요. [auth/popup-blocked]',
      detail: rawMessage || 'Popup blocked by browser',
      retryable: true,
    };
  }

  if (code === 'auth/cancelled-popup-request') {
    return {
      code,
      userMessage:
        '이전 Google 로그인 팝업 요청과 충돌했습니다. 열려 있는 인증 창을 닫은 뒤 "Google로 로그인" 버튼을 다시 눌러 주세요. [auth/cancelled-popup-request]',
      detail: rawMessage || 'Conflicting popup request',
      retryable: true,
    };
  }

  if (code === 'auth/popup-closed-by-user') {
    const closedImmediately = elapsedMs !== undefined && elapsedMs < 1200;
    return {
      code,
      userMessage: closedImmediately
        ? 'Google 로그인 팝업이 열리자마자 닫혔습니다. 브라우저 팝업 차단 설정이나 확장 프로그램을 확인한 뒤 "Google로 로그인" 버튼을 다시 눌러 주세요. [auth/popup-closed-by-user]'
        : 'Google 로그인 팝업이 닫혔습니다. 다시 시도하려면 "Google로 로그인" 버튼을 누르거나 "취소"를 눌러 주세요. [auth/popup-closed-by-user]',
      detail: rawMessage || (closedImmediately ? 'Popup closed immediately' : 'Popup closed by user'),
      retryable: true,
    };
  }

  if (code === 'auth/network-request-failed') {
    return {
      code,
      userMessage:
        'Google 인증 서버에 연결하지 못했습니다. 인터넷 연결 또는 방화벽/프록시 설정을 확인한 뒤 다시 시도해 주세요. [auth/network-request-failed]',
      detail: rawMessage || 'Network request failed',
      retryable: true,
    };
  }

  if (code === 'auth/operation-not-allowed') {
    return {
      code,
      userMessage:
        'Firebase 프로젝트에서 Google 로그인이 비활성화되어 있습니다. Firebase Authentication 설정을 확인해 주세요. [auth/operation-not-allowed]',
      detail: rawMessage || 'Google provider disabled',
      retryable: false,
    };
  }

  if (code === 'auth/invalid-api-key' || code === 'auth/app-not-authorized') {
    return {
      code,
      userMessage:
        `Firebase 인증 설정(API 키 또는 앱 구성)이 유효하지 않습니다. [${code}]`,
      detail: rawMessage || code,
      retryable: false,
    };
  }

  if (code === 'auth/missing-access-token') {
    return {
      code,
      userMessage:
        'Google 인증은 완료되었지만 Google Drive 액세스 토큰을 받지 못했습니다. 권한 동의 화면에서 Google Drive 접근 권한을 허용한 뒤 다시 시도해 주세요. [auth/missing-access-token]',
      detail: rawMessage || 'Missing OAuth access token',
      retryable: true,
    };
  }

  if (code === 'auth/internal-error') {
    return {
      code,
      userMessage:
        'Google 인증 처리 중 내부 오류가 발생했습니다. 브라우저 확장 프로그램이나 네트워크 차단 여부를 확인한 뒤 다시 시도해 주세요. [auth/internal-error]',
      detail: rawMessage || 'Firebase Auth internal error',
      retryable: true,
    };
  }

  if (code === 'auth/web-storage-unsupported' || code === 'auth/operation-not-supported-in-this-environment') {
    return {
      code,
      userMessage:
        `현재 브라우저 환경에서 Firebase 인증 실행이 제한되었습니다. 일반 Chrome 창에서 다시 시도해 주세요. [${code}]`,
      detail: rawMessage || code,
      retryable: false,
    };
  }

  const suffix = code !== 'unknown' ? ` [${code}]` : '';
  return {
    code,
    userMessage: rawMessage
      ? `Google 로그인에 실패했습니다: ${rawMessage}${suffix}`
      : `Google 로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.${suffix}`,
    detail: rawMessage || code,
    retryable: false,
  };
}
