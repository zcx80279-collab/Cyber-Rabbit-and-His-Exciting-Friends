/**
 * 공용 기억의 원본 기록: 사용자 지시와 AI 보고를 월별 JSONL에 덧붙입니다.
 *
 * - 중앙통제실 폴더가 이미 있는 PC에서만 동작합니다. 폴더를 새로 만들지 않습니다.
 * - 저장에 실패해도 업무는 그대로 진행합니다.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeSecretsForReport } from '../../src/modules/controlCenter/engine/taskWorkflowEngine.ts';
import { safeServerLog } from './security/errorSanitizer.ts';

export const DEFAULT_CONTROL_DIR = 'D:\\OS 중앙통제실';
export const MAX_RECORD_TEXT = 20_000;

/**
 * instruction: 사용자가 직접 입력한 지시
 * decision: 사용자의 승인·거부
 * request: 프로그램이 조립해 AI에게 보낸 요청 (사용자 지시로 취급하지 않음)
 * report: AI의 응답·보고 (검증 전)
 */
export type RawRecordKind = 'instruction' | 'decision' | 'request' | 'report';

export type RawRecordProject = 'os' | 'diary' | 'luvy' | null;

export interface RawRecordInput {
  kind: RawRecordKind;
  source: 'work_order' | 'connector';
  text: string;
  taskId?: string;
  title?: string;
  agent?: string;
  ok?: boolean;
  errorCode?: string;
}

// 기존 보고서용 패턴에 없는 형식을 원본 기록에서 추가로 가립니다.
const EXTRA_SECRET_PATTERNS: ReadonlyArray<RegExp> = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /(?:비밀번호|패스워드|암호)\s*[:=]\s*\S+/g,
];

const REPORT_MARKER_RE = /\[업무 보고\]|- 담당 AI:/;

export function redactSecrets(text: string): string {
  return EXTRA_SECRET_PATTERNS.reduce(
    (acc, pattern) => acc.replace(pattern, '[REDACTED_CREDENTIAL]'),
    sanitizeSecretsForReport(text)
  );
}

export function detectRecordProject(text: string): RawRecordProject {
  if (/다이어리|diary/i.test(text)) return 'diary';
  if (/러비|luvy/i.test(text)) return 'luvy';
  if (/사이버\s*토끼|중앙통제실|magic-rabbit|\bOS\b/i.test(text)) return 'os';
  return null;
}

export function resolveControlDir(): string {
  return (process.env.CYBERRABBIT_CONTROL_DIR || '').trim() || DEFAULT_CONTROL_DIR;
}

/** 저장했으면 파일 경로, 저장하지 않았으면 null */
export function appendRawRecord(input: RawRecordInput, now: Date = new Date()): string | null {
  try {
    const base = resolveControlDir();
    if (!input.text.trim() || !fs.existsSync(base)) return null;

    // 가린 뒤에 잘라야 경계에 걸린 비밀값이 남지 않습니다.
    const text = redactSecrets(input.text);
    const title = input.title ? redactSecrets(input.title).slice(0, 200) : undefined;
    const record = {
      id: `ev_${crypto.randomBytes(8).toString('hex')}`,
      at: now.toISOString(),
      kind: input.kind,
      source: input.source,
      taskId: input.taskId,
      title,
      agent: input.agent,
      project: detectRecordProject(`${title ?? ''}\n${text}`),
      ok: input.ok,
      errorCode: input.errorCode,
      // 요구한 양식의 보고가 실제로 들어왔는지 표시합니다.
      reported: input.kind === 'report' ? REPORT_MARKER_RE.test(text) : undefined,
      truncated: text.length > MAX_RECORD_TEXT || undefined,
      text: text.slice(0, MAX_RECORD_TEXT),
    };

    const dir = path.join(base, '중앙 데이터베이스', '원본기록');
    fs.mkdirSync(dir, { recursive: true });
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const file = path.join(dir, `${month}.jsonl`);
    fs.appendFileSync(file, `${JSON.stringify(record)}\n`, 'utf8');
    return file;
  } catch (err: unknown) {
    safeServerLog('control-center/raw-record', err);
    return null;
  }
}
