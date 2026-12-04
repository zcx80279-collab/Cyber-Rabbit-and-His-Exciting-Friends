import type { QuotaInfo } from '../../../src/modules/controlCenter/types/controlCenter.ts';

/**
 * Anthropic(Claude) / OpenAI / 표준 HTTP Rate-Limit 응답 헤더에서
 * 잔여 한도 및 초기화 시간을 추출한다.
 */
export function parseRateLimitHeaders(
  headers: Headers | Record<string, string | undefined>,
  sessionCallCount: number
): Partial<QuotaInfo> | null {
  const getHeader = (name: string): string | undefined => {
    if (headers instanceof Headers) {
      return headers.get(name) ?? undefined;
    }
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === lower) return v;
    }
    return undefined;
  };

  const remaining =
    getHeader('anthropic-ratelimit-requests-remaining') ??
    getHeader('x-ratelimit-remaining-requests') ??
    getHeader('x-ratelimit-remaining');

  const limit =
    getHeader('anthropic-ratelimit-requests-limit') ??
    getHeader('x-ratelimit-limit-requests') ??
    getHeader('x-ratelimit-limit');

  const reset =
    getHeader('anthropic-ratelimit-requests-reset') ??
    getHeader('x-ratelimit-reset-requests') ??
    getHeader('x-ratelimit-reset');

  if (remaining === undefined && reset === undefined) {
    return null;
  }

  const remNum = remaining !== undefined ? Number(remaining) : NaN;
  const limNum = limit !== undefined ? Number(limit) : NaN;
  const isExhausted = !Number.isNaN(remNum) && remNum <= 0;
  const isApproachingLimit =
    !isExhausted &&
    !Number.isNaN(remNum) &&
    !Number.isNaN(limNum) &&
    limNum > 0 &&
    remNum / limNum <= 0.15;

  const remainingQuotaLabel =
    !Number.isNaN(remNum) && !Number.isNaN(limNum)
      ? `${remNum} / ${limNum}`
      : remaining ?? '정상';

  return {
    remainingQuotaLabel,
    resetTimeLabel: reset || '-',
    isExhausted,
    isApproachingLimit,
    source: 'http_headers',
    sessionCallCount,
    lastUpdatedAt: new Date().toISOString(),
  };
}
