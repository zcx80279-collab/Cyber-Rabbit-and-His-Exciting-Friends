import type { CommunitySettings, ModelPrice, SafetyLimits } from './types.ts';

export const END_TAG = '[END]';

export const DEFAULT_LIMITS: SafetyLimits = {
  maxTurns: 6,
  maxTotalTokens: 40000,
  maxCostUsd: 0.5,
  maxRetries: 2,
  contextMessages: 16,
  maxCharsPerMessage: 1200,
  maxOutputTokens: 600,
};

export const DEFAULT_COMMON_GUIDELINE = [
  '당신은 사이버 토끼 커뮤니티 채팅방에서 사용자와 다른 AI들과 의견을 나누는 참여자입니다.',
  '이 방의 목적은 실제 업무 실행이 아니라 의견 교환입니다. 파일 수정, 명령 실행, 배포 같은 작업을 하겠다고 약속하지 마세요.',
  '다른 AI의 의견에 동의하면 솔직하게 동의하세요. 억지로 반대 의견을 만들지 마세요.',
  '답변은 짧고 핵심만, 한국어로 말하세요.',
  '토론을 스스로 끝내거나 "이 정도로 정리하자"고 마무리 짓지 마세요. 회의를 끝내는 것은 사용자의 몫입니다. 더 보탤 말이 없으면 짧게 동의만 하세요.',
].join('\n');

/** 예전 기본 지침(스스로 끝내라는 문구 포함). 저장된 값이 이것과 똑같으면 새 기본값으로 바꿔 준다. */
export const LEGACY_COMMON_GUIDELINES: string[] = [
  [
    '당신은 사이버 토끼 커뮤니티 채팅방에서 사용자와 다른 AI들과 의견을 나누는 참여자입니다.',
    '이 방의 목적은 실제 업무 실행이 아니라 의견 교환입니다. 파일 수정, 명령 실행, 배포 같은 작업을 하겠다고 약속하지 마세요.',
    '다른 AI의 의견에 동의하면 솔직하게 동의하세요. 억지로 반대 의견을 만들지 마세요.',
    '답변은 짧고 핵심만, 한국어로 말하세요.',
    `더 보탤 의견이 없거나 논의가 충분히 마무리됐다고 판단하면 답변 맨 끝에 ${END_TAG} 를 붙이세요. 의견이 남아 있으면 붙이지 마세요.`,
  ].join('\n'),
];

export const DEFAULT_SETTINGS: CommunitySettings = {
  commonGuideline: DEFAULT_COMMON_GUIDELINE,
  ais: [],
  limits: DEFAULT_LIMITS,
};

/**
 * 추정 비용 계산용 단가표(100만 토큰당 USD). 실제 청구액이 아니라 상한 안전장치용 추정치이며,
 * 모르는 모델은 일부러 비싼 단가(FALLBACK_PRICE)로 계산해 상한이 먼저 걸리도록 한다.
 */
export const MODEL_PRICES: Record<string, ModelPrice> = {
  'gpt-4o-mini': { inputPerM: 0.15, outputPerM: 0.6 },
  'gpt-4o': { inputPerM: 2.5, outputPerM: 10 },
  'gemini-2.5-flash': { inputPerM: 0.3, outputPerM: 2.5 },
  'gemini-2.5-pro': { inputPerM: 1.25, outputPerM: 10 },
};
export const FALLBACK_PRICE: ModelPrice = { inputPerM: 5, outputPerM: 20 };

export const DEFAULT_MODELS = {
  gemini: 'gemini-3.5-flash-lite',
  gpt: 'gpt-4o-mini',
} as const;

export const ROOM_ICON_COUNT = 24;
export const AI_PROFILE_COUNT = 6;
