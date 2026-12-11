// OS 화면에서 처리되지 않은 오류가 나면 데스크톱 앱의 바탕화면 알림창에도 올린다.
// 브라우저/모바일처럼 알림창이 없는 환경에서는 아무 일도 하지 않는다.

const IGNORED_MESSAGES: RegExp[] = [
  /ResizeObserver loop/i, // 화면 크기 조절 중 나는 무해한 경고
  /^Script error\.?$/i, // 출처를 알 수 없는 외부 스크립트 오류
  /AbortError|The user aborted a request|signal is aborted/i, // 사용자가 취소한 요청
  /^\s*$/,
];

/** 알림창에 올릴 만한 오류 메시지인지 */
export function shouldReportError(message: string): boolean {
  return !IGNORED_MESSAGES.some((pattern) => pattern.test(message));
}

/** 같은 시간 안에 너무 많이 올라가지 않게 막는다 (오류가 반복돼도 알림창이 가득 차지 않도록) */
export function createRateLimiter(max: number, windowMs: number, now: () => number = Date.now) {
  let windowStart = now();
  let count = 0;
  return (): boolean => {
    const t = now();
    if (t - windowStart >= windowMs) {
      windowStart = t;
      count = 0;
    }
    if (count >= max) return false;
    count += 1;
    return true;
  };
}

function describe(value: unknown): string {
  if (value instanceof Error) return value.message;
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

export function installDesktopFeedReporter(): () => void {
  const post = typeof window !== 'undefined' ? window.cyberRabbitDesktop?.feed?.post : undefined;
  if (!post) return () => {};
  const allow = createRateLimiter(5, 60_000);

  const report = (title: string, message: string) => {
    if (!shouldReportError(message) || !allow()) return;
    void post({ level: 'error', source: '화면', title, body: message.slice(0, 300) }).catch(() => {});
  };
  const onError = (event: ErrorEvent) => report('화면 오류', event.message || describe(event.error));
  const onRejection = (event: PromiseRejectionEvent) => report('처리되지 않은 오류', describe(event.reason));

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}
