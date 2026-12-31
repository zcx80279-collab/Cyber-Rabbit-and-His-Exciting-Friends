import { useState, type ChangeEvent } from 'react';
import { CheckCircle2, Paperclip, RotateCcw, SearchCheck, Send, ShieldCheck, X } from 'lucide-react';
import { readFileAsAttachment } from '../engine/attachmentHelper.ts';
import { detectPlanApprovalRequest, PLAN_APPROVAL_REASON } from '../engine/chatModePolicy.ts';
import type { AIAgentConfig, AIServiceId, ChatAttachment, TaskRecord } from '../types/controlCenter.ts';
import { IndependentReviewPanel, type ReviewDecisionHandler } from './IndependentReviewPanel.tsx';

type ActionResult = Promise<{ ok: boolean; error?: string }>;

export interface MailReportActionHandlers {
  onRestartTask: (params: {
    taskId: string;
    nextAgentId?: AIServiceId;
    additionalInstruction?: string;
    attachments?: ChatAttachment[];
  }) => ActionResult;
  onAttachFiles: (params: { taskId: string; attachments: ChatAttachment[]; note?: string }) => ActionResult;
  onSubmitWorkConfirmation: (params: {
    taskId: string;
    note?: string;
    attachments?: ChatAttachment[];
    permissionGranted?: boolean;
    resumeAfter?: boolean;
    nextAgentId?: AIServiceId;
  }) => ActionResult;
  onRunIndependentReview: (taskId: string) => ActionResult;
  onResolveReviewDecision: ReviewDecisionHandler;
  onForwardToTosuni?: (taskId: string) => ActionResult;
  /** 업무 완료(서명): 보드에서 내리고 기록에 보관합니다. */
  onCompleteTask?: (taskId: string) => void;
}

/** 우체통 보고서의 dedupeKey(`report_{taskId}_{시각}`)로 원본 업무를 찾는다. */
export function findReportTask(
  mail: { dedupeKey?: string } | null,
  tasks: ReadonlyArray<TaskRecord>
): TaskRecord | null {
  const taskId = mail?.dedupeKey?.match(/^report_(.+)_\d+$/)?.[1];
  return taskId ? tasks.find((t) => t.id === taskId) ?? null : null;
}

/** 계획서 승인만 요청된 상태 (예전 데이터의 '완료 보고·승인 대기'도 포함) */
export function isAwaitingPlanApproval(task: TaskRecord): boolean {
  if (task.status === 'WORK_CONFIRMATION_REQUESTED') {
    return task.confirmationRequest?.reason === PLAN_APPROVAL_REASON;
  }
  return (
    task.status === 'NEEDS_USER_CONFIRMATION' &&
    detectPlanApprovalRequest(task.finalReport ?? task.latestOutput ?? '')
  );
}

const PERMISSION_PENDING_TEXT_PATTERN =
  /(?:권한을\s*얻지\s*못해|권한\s*(?:허락|승인|부족|필요|거부)|permissions\.allow|\[추가\s*권한\s*필요\]|\[PERMISSION_REQUIRED\]|승인\s*규칙)/i;

/** 권한 요청으로 중단되어 사용자의 '권한 수락'이 필요한 상태 (기존 오류 보고 포함) */
export function isAwaitingPermissionApproval(task: TaskRecord): boolean {
  if (isAwaitingPlanApproval(task)) return false;
  if (task.status === 'WORK_CONFIRMATION_REQUESTED') {
    if (task.confirmationRequest?.kind === 'permission') return true;
    return PERMISSION_PENDING_TEXT_PATTERN.test(
      `${task.confirmationRequest?.reason ?? ''}\n${task.lastErrorMessage ?? ''}`
    );
  }
  if (task.status === 'ERROR') {
    if (task.lastErrorCode === 'PERMISSION_DENIED' || task.lastErrorCode === 'APPROVAL_REQUIRED') {
      return true;
    }
    return PERMISSION_PENDING_TEXT_PATTERN.test(
      `${task.lastErrorMessage ?? ''}\n${task.finalReport ?? ''}\n${task.latestOutput ?? ''}`
    );
  }
  return false;
}

export function MailReportActions({
  task,
  agents,
  onRestartTask,
  onAttachFiles,
  onSubmitWorkConfirmation,
  onRunIndependentReview,
  onResolveReviewDecision,
  onForwardToTosuni,
  onCompleteTask,
}: MailReportActionHandlers & { task: TaskRecord; agents: AIAgentConfig[] }) {
  const [instruction, setInstruction] = useState('');
  const [nextAgentId, setNextAgentId] = useState<AIServiceId | ''>('');
  const [files, setFiles] = useState<ChatAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const running = task.status === 'IN_PROGRESS' || task.status === 'QUEUED';
  const planPending = isAwaitingPlanApproval(task);
  const permissionPending = isAwaitingPermissionApproval(task);
  const disabled = busy || running;

  const run = async (action: () => ActionResult, success: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await action();
      if (res.ok) {
        setFeedback({ ok: true, text: success });
        setInstruction('');
        setFiles([]);
      } else {
        setFeedback({ ok: false, text: res.error ?? '요청 처리에 실패했습니다.' });
      }
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : '요청 처리에 실패했습니다.' });
    } finally {
      setBusy(false);
    }
  };

  const handlePickFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const picked: File[] = Array.from(e.target.files ?? []);
    e.target.value = '';
    try {
      const read = await Promise.all(picked.map(readFileAsAttachment));
      setFiles((prev) => [...prev, ...read]);
      setFeedback(null);
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : '파일을 읽을 수 없습니다.' });
    }
  };

  const buttonClass =
    'inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <div className="max-h-[45%] shrink-0 space-y-2 overflow-y-auto border-t border-slate-800 px-4 py-2.5">
      {planPending && (
        <div className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-xs text-amber-100">
          <span className="font-semibold">계획서 승인 요청입니다.</span> 작업은 아직 완료되지 않았습니다.
        </div>
      )}
      {permissionPending && (
        <div className="rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-3 py-1.5 text-xs text-emerald-100">
          <span className="font-semibold">권한 요청이 있습니다.</span> 권한 수락을 누르면 하던 작업을 이어서 진행합니다.
        </div>
      )}
      {feedback && (
        <div className={`text-xs ${feedback.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{feedback.text}</div>
      )}

      <textarea
        value={instruction}
        onChange={(e) => setInstruction(e.target.value)}
        rows={2}
        aria-label="추가 지시 입력"
        placeholder="추가 지시 입력..."
        className="w-full resize-y rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
      />

      {files.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {files.map((f) => (
            <span key={f.id} className="inline-flex items-center gap-1 rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-cyan-200">
              {f.name}
              <button
                type="button"
                aria-label={`${f.name} 첨부 제거`}
                onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))}
                className="cursor-pointer text-slate-400 hover:text-rose-300"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className={`${buttonClass} bg-slate-700/40 text-slate-200 ring-slate-500/40`}>
          <Paperclip className="h-3.5 w-3.5" />
          <span>파일 선택</span>
          <input type="file" multiple onChange={(e) => void handlePickFiles(e)} className="hidden" />
        </label>
        <button
          type="button"
          disabled={busy || files.length === 0}
          onClick={() =>
            void run(
              () => onAttachFiles({ taskId: task.id, attachments: files, note: instruction.trim() || undefined }),
              '첨부파일을 업무에 전달했습니다.'
            )
          }
          className={`${buttonClass} bg-sky-500/20 text-sky-200 ring-sky-400/40`}
        >
          <Paperclip className="h-3.5 w-3.5" />
          <span>첨부파일 전달</span>
        </button>
        <select
          value={nextAgentId}
          onChange={(e) => setNextAgentId(e.target.value as AIServiceId | '')}
          aria-label="다시 시작 담당 AI"
          className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200"
        >
          <option value="">기존 담당 AI</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            void run(
              () =>
                onRestartTask({
                  taskId: task.id,
                  nextAgentId: nextAgentId || undefined,
                  additionalInstruction: instruction.trim() || undefined,
                  attachments: files.length > 0 ? files : undefined,
                }),
              '업무를 다시 시작했습니다.'
            )
          }
          className={`${buttonClass} bg-amber-500/20 text-amber-200 ring-amber-400/40`}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>다시 시작</span>
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => void run(() => onRunIndependentReview(task.id), '독립 검수가 완료되었습니다.')}
          className={`${buttonClass} bg-indigo-500/25 text-indigo-100 ring-indigo-400/50`}
        >
          <SearchCheck className="h-3.5 w-3.5" />
          <span>검수</span>
        </button>
        {onForwardToTosuni && task.project !== 'etc' && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => void run(() => onForwardToTosuni(task.id), '강제 커밋·워크 명령을 완료했습니다.')}
            title="토순이 검수를 건너뛰고 강제로 커밋 및 워크플로 실행"
            aria-label="토순이 검수를 건너뛰고 강제로 커밋 및 워크플로 실행"
            className={`${buttonClass} bg-fuchsia-500/25 text-fuchsia-100 ring-fuchsia-400/50`}
          >
            <Send className="h-3.5 w-3.5" />
            <span>강제 커밋·워크</span>
          </button>
        )}
        {onCompleteTask && !task.signedAt && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              if (window.confirm('이 업무를 완료 처리할까요? 보드에서 내려가며, 커밋·워크는 하지 않습니다.')) onCompleteTask(task.id);
            }}
            className={`${buttonClass} bg-emerald-600/30 text-emerald-100 ring-emerald-400/55`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>업무 완료</span>
          </button>
        )}
        {permissionPending && (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              void run(
                () =>
                  onSubmitWorkConfirmation({
                    taskId: task.id,
                    note: [
                      '관리자가 권한 요청을 수락했습니다. 중단된 작업을 이어서 진행하세요.',
                      instruction.trim(),
                    ]
                      .filter(Boolean)
                      .join('\n'),
                    attachments: files.length > 0 ? files : undefined,
                    permissionGranted: true,
                    resumeAfter: true,
                    nextAgentId: nextAgentId || undefined,
                  }),
                '권한을 수락하고 하던 작업을 이어서 시작했습니다.'
              )
            }
            className={`${buttonClass} bg-emerald-500/25 text-emerald-100 ring-emerald-400/55`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>권한 수락</span>
          </button>
        )}
        {planPending && (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              void run(
                () =>
                  onSubmitWorkConfirmation({
                    taskId: task.id,
                    note: ['업무 계획서를 승인합니다. 계획대로 작업을 진행하세요.', instruction.trim()]
                      .filter(Boolean)
                      .join('\n'),
                    attachments: files.length > 0 ? files : undefined,
                    permissionGranted: true,
                    resumeAfter: true,
                    nextAgentId: nextAgentId || undefined,
                  }),
                '계획을 승인하고 작업을 시작했습니다.'
              )
            }
            className={`${buttonClass} bg-emerald-500/25 text-emerald-100 ring-emerald-400/50`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>계획 승인 후 진행</span>
          </button>
        )}
      </div>

      <IndependentReviewPanel task={task} onResolveReviewDecision={onResolveReviewDecision} />
    </div>
  );
}
