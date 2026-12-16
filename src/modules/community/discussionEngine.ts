import { END_TAG, FALLBACK_PRICE, MODEL_PRICES } from './defaults.ts';
import type { CommunityAi, CommunityMessage, ModelPrice, SafetyLimits } from './types.ts';

/** 이 모듈은 화면·네트워크를 모른다. API 호출은 callTurn으로 주입받아, 가짜 함수로 안전장치를 테스트할 수 있다. */

export interface TurnSpeaker {
  id: string;
  name: string;
  provider: CommunityAi['provider'];
  model: string;
  /** 커뮤니티 공통 지침 + 개별 프롬프트 + 방별 역할이 합쳐진 시스템 프롬프트 */
  systemPrompt: string;
}

export interface TurnRequest {
  speaker: TurnSpeaker;
  /** 현재 방 대화에서 잘라낸 필요한 문맥만 들어 있다. */
  transcript: string;
  maxOutputTokens: number;
  signal: AbortSignal;
}

export interface TurnResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

export type CallTurn = (req: TurnRequest) => Promise<TurnResult>;

export class TurnApiError extends Error {
  constructor(message: string, public retryable: boolean) {
    super(message);
    this.name = 'TurnApiError';
  }
}

export type StopReason =
  | 'ended' // AI가 마무리를 알림
  | 'max_turns'
  | 'user_stop' // 중지 버튼
  | 'user_interrupt' // 사용자가 끼어들어 자동 토론 중단
  | 'token_limit'
  | 'cost_limit'
  | 'error'
  | 'no_speakers';

export interface DiscussionResult {
  reason: StopReason;
  turns: number;
  totalTokens: number;
  costUsd: number;
  error?: string;
  /** 오류가 난 AI의 이름 */
  errorSpeaker?: string;
  /** 논의를 마무리한 AI의 이름 */
  endedBy?: string;
}

export function priceFor(model: string): ModelPrice {
  return MODEL_PRICES[model] ?? FALLBACK_PRICE;
}

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const p = priceFor(model);
  return (inputTokens * p.inputPerM + outputTokens * p.outputPerM) / 1_000_000;
}

/** 한국어는 글자당 토큰이 많아 보수적으로 글자수/2로 센다(상한을 먼저 걸리게 하려는 의도). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 2);
}

export function buildSystemPrompt(common: string, persona: string, role: string, name: string): string {
  const parts = [common.trim(), `당신의 이름은 "${name}" 입니다.`];
  if (persona.trim()) parts.push(`[개성]\n${persona.trim()}`);
  if (role.trim()) parts.push(`[이 방에서의 역할]\n${role.trim()}`);
  return parts.join('\n\n');
}

/** 현재 방의 최근 메시지만, 길이를 잘라서 한 덩어리 대화록으로 만든다. 다른 방 정보는 받을 수 없는 구조다. */
export function buildTranscript(
  roomMessages: CommunityMessage[],
  nameOf: (author: string) => string,
  limits: Pick<SafetyLimits, 'contextMessages' | 'maxCharsPerMessage'>,
  speakerName: string,
): string {
  const recent = roomMessages.filter((m) => m.author !== 'system').slice(-limits.contextMessages);
  const lines = recent.map((m) => {
    const t = m.text.length > limits.maxCharsPerMessage ? `${m.text.slice(0, limits.maxCharsPerMessage)}…` : m.text;
    return `[${nameOf(m.author)}] ${t}`;
  });
  return `${lines.join('\n')}\n\n이제 ${speakerName}님 차례입니다. 위 대화에 이어서 ${speakerName}으로서 발언하세요.`;
}

/** 답변 끝의 종료 태그를 떼어 내고 종료 여부를 알려 준다. */
export function parseEnd(raw: string): { text: string; ended: boolean } {
  const trimmed = raw.trim();
  if (trimmed.includes(END_TAG)) {
    return { text: trimmed.split(END_TAG).join('').trim(), ended: true };
  }
  return { text: trimmed, ended: false };
}

export interface RunOptions {
  speakers: TurnSpeaker[];
  /** 현재 방의 대화(호출 시점 기준). 엔진이 발언을 추가해 가며 문맥을 갱신한다. */
  history: CommunityMessage[];
  nameOf: (author: string) => string;
  limits: SafetyLimits;
  callTurn: CallTurn;
  /** 새 발언이 생길 때마다 호출. 화면 표시·저장은 여기서 한다. */
  onMessage: (msg: CommunityMessage) => void;
  /** 재시도 대기. 테스트에서 즉시 반환하도록 바꿀 수 있다. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  now?: () => number;
  /** 마지막으로 발언한 AI의 id (다음 순서 계산용) */
  lastSpeakerId?: string;
}

const defaultSleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });

let idCounter = 0;
export const newMessageId = () => `m_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;

/**
 * 한 번에 하나의 토론만 돌린다. stop()/interrupt()를 부르면
 *  - 진행 중인 API 요청을 AbortController로 끊고
 *  - 그 뒤 예약된 다음 발언은 시작하지 않으며
 *  - 끊긴 요청의 늦은 응답은 버린다.
 */
export class DiscussionRunner {
  private controller: AbortController | null = null;
  private stopReason: StopReason | null = null;
  running = false;

  stop(reason: Extract<StopReason, 'user_stop' | 'user_interrupt'> = 'user_stop'): void {
    if (!this.running) return;
    this.stopReason = this.stopReason ?? reason;
    this.controller?.abort();
  }

  async runAuto(opts: RunOptions): Promise<DiscussionResult> {
    if (this.running) throw new Error('이미 토론이 진행 중입니다.');
    this.running = true;
    this.stopReason = null;
    this.controller = new AbortController();
    try {
      return await this.loop(opts, this.controller.signal);
    } finally {
      this.running = false;
      this.controller = null;
    }
  }

  /** 지정한 AI 한 명만 답변한다(자동 토론 아님). 턴 상한은 1회로 고정. */
  async runSingle(opts: RunOptions, speakerId: string): Promise<DiscussionResult> {
    const speaker = opts.speakers.find((s) => s.id === speakerId);
    if (!speaker) return { reason: 'no_speakers', turns: 0, totalTokens: 0, costUsd: 0 };
    return this.runAuto({ ...opts, speakers: [speaker], limits: { ...opts.limits, maxTurns: 1 } });
  }

  private async loop(opts: RunOptions, signal: AbortSignal): Promise<DiscussionResult> {
    const { speakers, limits, callTurn, onMessage } = opts;
    const sleep = opts.sleep ?? defaultSleep;
    const now = opts.now ?? Date.now;
    const result: DiscussionResult = { reason: 'max_turns', turns: 0, totalTokens: 0, costUsd: 0 };
    if (speakers.length === 0) return { ...result, reason: 'no_speakers' };

    const history = [...opts.history];
    const spoken = new Set<string>();
    let idx = 0;
    if (opts.lastSpeakerId) {
      const last = speakers.findIndex((s) => s.id === opts.lastSpeakerId);
      if (last >= 0) idx = (last + 1) % speakers.length;
    }

    const stopped = (): StopReason | null => (signal.aborted ? this.stopReason ?? 'user_stop' : null);

    while (result.turns < limits.maxTurns) {
      let s = stopped();
      if (s) return { ...result, reason: s };

      const speaker = speakers[idx % speakers.length];
      idx++;
      const transcript = buildTranscript(history, opts.nameOf, limits, speaker.name);

      // 호출 전 한도 점검: 이번 호출이 최악의 경우 쓸 토큰·비용까지 더해서 넘으면 아예 호출하지 않는다.
      const estIn = estimateTokens(speaker.systemPrompt + transcript);
      const worstTokens = result.totalTokens + estIn + limits.maxOutputTokens;
      if (worstTokens > limits.maxTotalTokens) return { ...result, reason: 'token_limit' };
      const worstCost = result.costUsd + estimateCostUsd(speaker.model, estIn, limits.maxOutputTokens);
      if (worstCost > limits.maxCostUsd) return { ...result, reason: 'cost_limit' };

      let reply: TurnResult | null = null;
      let lastError = '';
      for (let attempt = 0; attempt <= limits.maxRetries; attempt++) {
        s = stopped();
        if (s) return { ...result, reason: s };
        try {
          reply = await callTurn({ speaker, transcript, maxOutputTokens: limits.maxOutputTokens, signal });
          break;
        } catch (e) {
          if (signal.aborted) return { ...result, reason: this.stopReason ?? 'user_stop' };
          lastError = e instanceof Error ? e.message : String(e);
          const retryable = e instanceof TurnApiError ? e.retryable : true;
          if (!retryable || attempt === limits.maxRetries) break; // 재시도 상한: 무한 재시도 금지
          await sleep(500 * 2 ** attempt, signal);
        }
      }
      if (!reply) return { ...result, reason: 'error', error: lastError || '알 수 없는 오류', errorSpeaker: speaker.name };

      // 응답이 도착했어도 그 사이 중단됐다면 버린다.
      s = stopped();
      if (s) return { ...result, reason: s };

      result.turns++;
      spoken.add(speaker.id);
      result.totalTokens += reply.inputTokens + reply.outputTokens;
      result.costUsd += estimateCostUsd(speaker.model, reply.inputTokens, reply.outputTokens);

      const parsed = parseEnd(reply.text);
      if (parsed.text) {
        const msg: CommunityMessage = {
          id: newMessageId(),
          author: speaker.id,
          text: parsed.text,
          at: now(),
          inputTokens: reply.inputTokens,
          outputTokens: reply.outputTokens,
        };
        history.push(msg);
        onMessage(msg);
      }
      // 마무리 신호는 참여한 AI가 모두 한 번씩 말한 뒤에만 인정한다(첫 AI가 혼자 끝내 버리는 것을 막는다).
      if (parsed.ended && spoken.size >= speakers.length) return { ...result, reason: 'ended', endedBy: speaker.name };
      if (result.totalTokens >= limits.maxTotalTokens) return { ...result, reason: 'token_limit' };
      if (result.costUsd >= limits.maxCostUsd) return { ...result, reason: 'cost_limit' };
    }
    return result;
  }
}
