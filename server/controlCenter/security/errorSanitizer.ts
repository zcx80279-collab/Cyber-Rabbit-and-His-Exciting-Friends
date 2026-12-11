const SENSITIVE_PATTERNS: Array<{ regex: RegExp; replacement: string }> = [
  { regex: /sk-[A-Za-z0-9_-]{12,}/g, replacement: '[REDACTED_OPENAI_KEY]' },
  { regex: /AIza[0-9A-Za-z_-]{20,}/g, replacement: '[REDACTED_GOOGLE_KEY]' },
  { regex: /gh[pousr]_[A-Za-z0-9]{20,}/g, replacement: '[REDACTED_GITHUB_TOKEN]' },
  { regex: /Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, replacement: 'Bearer [REDACTED_TOKEN]' },
  {
    regex: /(api[_-]?key|token|secret|password|authorization|cookie)\s*[:=]\s*["']?[^\s"',;}{]+["']?/gi,
    replacement: '$1=[REDACTED]',
  },
  { regex: /[A-Za-z]:\\(?:Users|Program Files|Windows)[^\s"']*/gi, replacement: '[REDACTED_PATH]' },
  { regex: /\/(?:Users|home|var|etc|tmp)\/[^\s"']*/g, replacement: '[REDACTED_PATH]' },
];

export type DesktopFeedItem = {
  level?: 'info' | 'success' | 'warn' | 'error';
  source?: string;
  title: string;
  body?: string;
};

/**
 * 데스크톱 앱(Electron)이면 바탕화면 알림창에 알림을 올린다. 일반 서버/브라우저에서는 아무 일도 하지 않는다.
 * 본문은 호출하는 쪽에서 민감한 값을 가린 뒤 넘겨야 한다.
 */
export function postToDesktopFeed(item: DesktopFeedItem): void {
  try {
    const post = (globalThis as Record<string, unknown>).__cyberRabbitFeedPost as ((i: DesktopFeedItem) => void) | undefined;
    if (typeof post === 'function') post(item);
  } catch {
    /* 알림창 문제로 원래 작업이 멈추면 안 된다 */
  }
}

export function maskSensitiveText(input: string): string {
  let masked = input;
  for (const { regex, replacement } of SENSITIVE_PATTERNS) {
    masked = masked.replace(regex, replacement);
  }
  return masked;
}

export function safeServerLog(scope: string, err: unknown): void {
  const raw = err instanceof Error ? err.message : String(err);
  const masked = maskSensitiveText(raw);
  console.error(`[AI-Control-Center][${scope}] ${masked}`);
  // 데스크톱 앱이면 바탕화면 알림창에도 오류를 올린다. (이미 마스킹한 글만 보낸다)
  postToDesktopFeed({ level: 'error', source: '오류', title: `${scope} 오류`, body: masked });
}

export function sanitizeUserError(fallbackMessage: string, statusCode?: number): string {
  if (typeof statusCode === 'number') {
    return `${fallbackMessage} (HTTP ${statusCode})`;
  }
  return fallbackMessage;
}
