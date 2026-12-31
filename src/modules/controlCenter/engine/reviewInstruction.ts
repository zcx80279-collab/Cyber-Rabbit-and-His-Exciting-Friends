import type { TaskRecord } from '../types/controlCenter.ts';

/**
 * 토순이에게 보내는 업무 지시. 사용자의 승인·답변은 지시문이 아니라 후속 기록에 쌓이므로
 * 함께 보내지 않으면 "승인받은 적 없음"으로 반려해 재작업이 되풀이됩니다.
 */
export function reviewInstruction(task: Pick<TaskRecord, 'title' | 'commandText' | 'followUpNotes'>): string {
  const base = `${task.title ?? ''}\n${task.commandText}`;
  const notes = (task.followUpNotes ?? []).slice(-10);
  if (notes.length === 0) return base;
  return [
    base,
    '',
    '[사용자 답변·승인 기록 — 앱이 저장한 것, 시간순]',
    '여기에 업무 계획서 승인이 있으면 사전 기획 승인을 받은 것입니다.',
    ...notes.map((n) => `- ${n.createdAt} ${n.content}`),
  ].join('\n');
}
