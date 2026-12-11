// PC 업무 지시 목록 위에 붙는 토순이 단계. 검수·커밋·워크·빌드 확인 모두 서버가 합니다. 작업자 AI는 커밋하지 않습니다.
import { getTosuniApiKey } from '../../../utils/tosuniApiKeyStorage.ts';
import type { AIServiceId, TaskProject } from '../types/controlCenter.ts';

export const COMMIT_HOLD_RULE =
  '[커밋·워크 금지] 파일 수정과 검증까지만 하세요. 커밋, push, 워크플로 실행은 토순이가 검수 후 명령할 때만 합니다.';

export interface TosuniRelease {
  project: TaskProject;
  version: string | null;
  command: string;
  issuedAt: string;
  headBefore: string | null;
  verdict: string;
  id?: string;
}

export interface TosuniStage {
  review(input: { project: TaskProject; assignee: AIServiceId; instruction: string; report: string }): Promise<
    { release: TosuniRelease } | { hold: string }
  >;
  execute(release: TosuniRelease): Promise<string>;
  forceExecute?(project: Exclude<TaskProject, 'etc'>): Promise<{ release: TosuniRelease; result: string }>;
  verify(release: TosuniRelease, signal: AbortSignal): Promise<string>;
}

async function post(url: string, body: unknown) {
  const key = getTosuniApiKey();
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key ? { 'x-tosuni-api-key': key } : {}) },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error || `토순이 요청 실패 (${res.status})`);
  return data;
}

export const defaultTosuniStage: TosuniStage = {
  review: (input) => post('/api/control-center/tosuni/review', input),
  execute: async (release) => (await post('/api/control-center/tosuni/execute', { id: release.id })).result,
  forceExecute: (project) => post('/api/control-center/tosuni/force', { project }),
  async verify(release, signal) {
    let result = '빌드 확인 안 됨';
    // 1분 간격, 최대 40번. 워크플로가 아예 안 보이면 3번 만에 끝냅니다.
    for (let attempt = 0; attempt < 40 && !signal.aborted; attempt += 1) {
      const checked = await post('/api/control-center/tosuni/verify', release);
      result = checked.result;
      if (checked.done || (attempt >= 2 && result.includes('워크 확인 안 됨'))) break;
      await new Promise((resolve) => setTimeout(resolve, 60_000));
    }
    return result;
  },
};
