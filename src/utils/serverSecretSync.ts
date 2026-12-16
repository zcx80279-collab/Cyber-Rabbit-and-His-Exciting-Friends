// API 키를 서버의 암호화 저장소(앱 데이터 폴더)에도 보관합니다.
// 브라우저 저장소만 쓰면 업데이트 때 키가 사라질 수 있어서, 저장·삭제를 서버에 함께 알립니다.

export type ServerSecretName = 'gemini' | 'tosuni' | 'community_gemini' | 'community_gpt';

export function syncServerSecret(name: ServerSecretName, key: string): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  const request = key
    ? fetch(`/api/secrets/${name}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: key }),
      })
    : fetch(`/api/secrets/${name}`, { method: 'DELETE' });
  request.catch(() => {});
}

/** 서버에 어떤 키가 저장돼 있는지(값은 받지 않음). 서버에 닿지 않으면 null. */
export async function fetchServerSecretStatus(): Promise<Record<ServerSecretName, boolean> | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  try {
    const res = await fetch('/api/secrets/status');
    if (!res.ok) return null;
    return (await res.json()) as Record<ServerSecretName, boolean>;
  } catch {
    return null;
  }
}
