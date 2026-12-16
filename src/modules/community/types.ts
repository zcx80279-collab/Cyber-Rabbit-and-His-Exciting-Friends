/** AI 커뮤니티 공용 타입. 화면·저장소·토론 엔진·서버가 함께 쓴다. */

export type CommunityProvider = 'gemini' | 'gpt';

/** 설정창에서 사용자가 정하는 AI 한 명. 제공사별 API 키는 서버에 1개만 저장되고 같은 제공사 AI가 공유한다. */
export interface CommunityAi {
  id: string;
  name: string;
  provider: CommunityProvider;
  model: string;
  /** 0~5: public/community/ai-profiles/profile-0N.webp */
  profileIndex: number;
  /** 사용자가 넣는 개별 프롬프트(개성) */
  persona: string;
}

/** 방 안에서의 AI 참여 정보. 역할은 방별로 독립이다. */
export interface RoomMember {
  aiId: string;
  /** 이 방에서만 적용되는 역할 지침 */
  role: string;
}

export interface CommunityRoom {
  id: string;
  name: string;
  description: string;
  /** 0~23: public/community/room-icons/icon-NN.webp (방 생성 시 랜덤) */
  iconIndex: number;
  createdAt: number;
  favorite: boolean;
  members: RoomMember[];
  messageCount: number;
}

export type MessageAuthor = 'user' | 'system' | string; // string = AI id

export interface CommunityMessage {
  id: string;
  author: MessageAuthor;
  text: string;
  at: number;
  inputTokens?: number;
  outputTokens?: number;
}

export interface SafetyLimits {
  /** 자동 토론 한 번에 AI가 발언하는 최대 횟수 (기본 6) */
  maxTurns: number;
  /** 자동 토론 한 번에 쓸 수 있는 최대 토큰(입력+출력) */
  maxTotalTokens: number;
  /** 자동 토론 한 번에 쓸 수 있는 최대 추정 비용(USD) */
  maxCostUsd: number;
  /** 한 발언에서 API 오류 시 재시도 횟수(최초 시도 제외) */
  maxRetries: number;
  /** API에 보내는 최근 메시지 수 */
  contextMessages: number;
  /** 메시지 하나당 API에 보내는 최대 글자 수 */
  maxCharsPerMessage: number;
  /** AI 한 번 답변의 최대 출력 토큰 */
  maxOutputTokens: number;
}

export interface CommunitySettings {
  /** 모든 방에 적용되는 커뮤니티 공통 지침 */
  commonGuideline: string;
  ais: CommunityAi[];
  limits: SafetyLimits;
}

export interface ModelPrice {
  /** 100만 토큰당 USD */
  inputPerM: number;
  outputPerM: number;
}
