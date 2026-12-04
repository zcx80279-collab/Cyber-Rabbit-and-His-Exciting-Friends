import type { WorkPlanRecord } from '../types/controlCenter.ts';

const MAX_PLAN_CONTENT_CHARS = 14_000;
const MAX_REVISION_REQUEST_CHARS = 4_000;

export interface WorkPlanRevisionPrompts {
  systemInstruction: string;
  prompt: string;
}

export type ParsedWorkPlanRevision =
  | {
      ok: true;
      title: string;
      content: string;
    }
  | {
      ok: false;
      error: string;
    };

export function buildWorkPlanRevisionPrompts(params: {
  plan: Pick<WorkPlanRecord, 'title' | 'content'>;
  revisionRequest: string;
}): WorkPlanRevisionPrompts {
  const cleanTitle = params.plan.title.trim() || '제목 없는 작업 계획서';
  const boundedContent = params.plan.content.slice(0, MAX_PLAN_CONTENT_CHARS);
  const boundedRequest = params.revisionRequest
    .trim()
    .slice(0, MAX_REVISION_REQUEST_CHARS);

  const systemInstruction = [
    '당신은 중앙통제실 작업 계획서를 검토하고 수정하는 담당 AI(GPT)입니다.',
    '기존 작업 계획서의 구조와 맥락을 최대한 유지하면서, 사용자가 요청한 수정사항을 빠짐없이 정확하게 반영하세요.',
    '수정된 결과는 대화용 설명이나 일부 발췌(diff)가 아니라, 바로 저장 가능한 완성된 작업 계획서 전체여야 합니다.',
    '반드시 아래 JSON 형식만 단독으로 출력하세요. 추가 설명, 인사말, 코드펜스 밖 텍스트를 넣지 마세요.',
    '{"title": "수정된 작업 계획서 제목", "content": "수정사항이 반영된 전체 작업 계획서 본문"}',
    '제목 수정 요청이 없으면 기존 제목을 그대로 유지하세요.',
  ].join('\n');

  const prompt = [
    '[작업 계획서 수정 요청]',
    '아래 기존 작업 계획서를 검토하고 사용자 수정 요청사항을 반영한 전체 작업 계획서를 JSON으로 반환하세요.',
    '',
    '[기존 작업 계획서 제목]',
    cleanTitle,
    '',
    '[기존 작업 계획서 본문]',
    boundedContent || '(본문 없음)',
    '',
    '[사용자 수정 요청사항]',
    boundedRequest,
    '',
    '[출력 형식]',
    '{"title": "...", "content": "..."}',
  ].join('\n');

  return { systemInstruction, prompt };
}

function tryParseJsonCandidate(
  candidate: string
): { title?: unknown; content?: unknown } | null {
  try {
    const parsed = JSON.parse(candidate) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as { title?: unknown; content?: unknown };
    }
  } catch {
    return null;
  }
  return null;
}

function extractBalancedJsonObject(raw: string): string | null {
  const start = raw.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return raw.slice(start, i + 1);
      }
    }
  }
  return null;
}

export function parseWorkPlanRevisionResponse(
  rawText: string,
  fallbackTitle: string
): ParsedWorkPlanRevision {
  const trimmed = rawText.trim();
  const safeFallbackTitle = fallbackTitle.trim() || '제목 없는 작업 계획서';

  if (!trimmed) {
    return {
      ok: false,
      error: 'GPT 응답이 비어 있어 작업 계획서를 수정할 수 없습니다.',
    };
  }

  // 1. Try fenced JSON block first
  const jsonFenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonCandidates: string[] = [];
  if (jsonFenceMatch?.[1]) {
    jsonCandidates.push(jsonFenceMatch[1].trim());
  }
  jsonCandidates.push(trimmed);
  const balanced = extractBalancedJsonObject(trimmed);
  if (balanced && balanced !== trimmed) {
    jsonCandidates.push(balanced);
  }

  for (const candidate of jsonCandidates) {
    const obj = tryParseJsonCandidate(candidate);
    if (!obj) continue;
    if (typeof obj.content === 'string') {
      const nextContent = obj.content.trim();
      if (!nextContent) {
        return {
          ok: false,
          error: 'GPT 응답에 수정된 작업 계획서 본문이 비어 있습니다.',
        };
      }
      const nextTitle =
        typeof obj.title === 'string' && obj.title.trim().length > 0
          ? obj.title.trim()
          : safeFallbackTitle;
      return {
        ok: true,
        title: nextTitle,
        content: nextContent,
      };
    }
  }

  // 2. Fallback: unwrap outer markdown fence if GPT returned plain revised text
  let plain = trimmed;
  const fullFenceMatch = trimmed.match(/^```(?:markdown|md|txt)?\s*([\s\S]*?)```$/i);
  if (fullFenceMatch?.[1]) {
    plain = fullFenceMatch[1].trim();
  }

  if (!plain) {
    return {
      ok: false,
      error: 'GPT 응답에서 유효한 작업 계획서 본문을 추출하지 못했습니다.',
    };
  }

  // If plain text starts with explicit "제목: ..." line followed by body, extract title cleanly
  const explicitTitleMatch = plain.match(/^제목\s*[:：]\s*(.+)\r?\n+([\s\S]+)$/);
  if (explicitTitleMatch) {
    const extractedTitle = explicitTitleMatch[1].trim();
    const extractedBody = explicitTitleMatch[2]
      .replace(/^본문\s*[:：]\s*\r?\n?/, '')
      .trim();
    if (extractedBody) {
      return {
        ok: true,
        title: extractedTitle || safeFallbackTitle,
        content: extractedBody,
      };
    }
  }

  return {
    ok: true,
    title: safeFallbackTitle,
    content: plain,
  };
}
