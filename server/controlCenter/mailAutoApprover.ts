// 우체통 AI(담당자 배정)가 쓰는 Gemini 키를 기억합니다. 자동 승인 기능은 제거했습니다.
import { readSecret } from '../secretStore.ts';

let lastKnownGeminiKey = '';

export function rememberMailboxGeminiKey(key: string | undefined): void {
  const trimmed = (key ?? '').trim();
  if (trimmed && trimmed !== 'MY_GEMINI_API_KEY') {
    lastKnownGeminiKey = trimmed;
  }
}

export function resolveMailboxGeminiKey(explicitKey?: string): string {
  const candidate = (
    explicitKey || lastKnownGeminiKey || readSecret('gemini') || process.env.GEMINI_API_KEY || ''
  ).trim();
  if (!candidate || candidate === 'MY_GEMINI_API_KEY') return '';
  return candidate;
}
