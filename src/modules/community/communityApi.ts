import { TurnApiError, type CallTurn } from './discussionEngine.ts';
import type { CommunityProvider } from './types.ts';

/** 서버(/api/community/turn)로 AI 발언 1회를 요청한다. 키는 서버에만 있고 여기엔 없다. */
export const callTurnViaServer: CallTurn = async (req) => {
  let res: Response;
  try {
    res = await fetch('/api/community/turn', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: req.signal,
      body: JSON.stringify({
        provider: req.speaker.provider,
        model: req.speaker.model,
        system: req.speaker.systemPrompt,
        transcript: req.transcript,
        maxOutputTokens: req.maxOutputTokens,
      }),
    });
  } catch (e) {
    if (req.signal.aborted) throw e;
    throw new TurnApiError('서버에 연결하지 못했어요.', true);
  }
  const data = (await res.json().catch(() => ({}))) as {
    text?: string; inputTokens?: number; outputTokens?: number; error?: string; retryable?: boolean;
  };
  if (!res.ok) throw new TurnApiError(data.error || `호출 실패 (${res.status})`, Boolean(data.retryable));
  return {
    text: String(data.text ?? ''),
    inputTokens: Number(data.inputTokens ?? 0),
    outputTokens: Number(data.outputTokens ?? 0),
  };
};

export async function saveMeetingNoteToVault(
  roomName: string,
  lines: Array<{ who: string; text: string; at: number }>,
): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch('/api/community/meeting-notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomName, lines }),
    });
    const d = (await res.json().catch(() => ({}))) as { fileName?: string; error?: string };
    if (res.ok) return { ok: true, message: `회의록을 저장했어요. (중앙통제실 > 회의록 > ${d.fileName ?? ''})` };
    return { ok: false, message: d.error || '회의록을 저장하지 못했어요.' };
  } catch {
    return { ok: false, message: '서버에 연결하지 못했어요.' };
  }
}

export type CommunitySecretName = 'community_gemini' | 'community_gpt';
export const secretNameOf = (p: CommunityProvider): CommunitySecretName =>
  p === 'gpt' ? 'community_gpt' : 'community_gemini';

export async function fetchCommunityKeyStatus(): Promise<Record<CommunityProvider, boolean> | null> {
  try {
    const res = await fetch('/api/secrets/status');
    if (!res.ok) return null;
    const d = (await res.json()) as Partial<Record<CommunitySecretName, boolean>>;
    return { gemini: Boolean(d.community_gemini), gpt: Boolean(d.community_gpt) };
  } catch {
    return null;
  }
}

/** 키 저장(값이 있으면) 또는 삭제(빈 값). 성공 여부와 메시지를 돌려준다. */
export async function saveCommunityKey(provider: CommunityProvider, key: string): Promise<{ ok: boolean; message: string }> {
  const name = secretNameOf(provider);
  try {
    const res = key
      ? await fetch(`/api/secrets/${name}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ apiKey: key }),
        })
      : await fetch(`/api/secrets/${name}`, { method: 'DELETE' });
    if (res.ok) return { ok: true, message: key ? '키를 저장했어요.' : '키를 지웠어요.' };
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, message: d.error || '저장에 실패했어요.' };
  } catch {
    return { ok: false, message: '서버에 연결하지 못했어요.' };
  }
}
