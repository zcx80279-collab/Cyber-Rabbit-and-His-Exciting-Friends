import { useState } from 'react';
import { Check, Edit3, MessageCircleQuestion, Play, RotateCcw, Send, ShieldAlert, X, XCircle } from 'lucide-react';
import { WORK_STATUS_LABELS, type WorkOrder } from '../types/companion';
import type { CompanionAttachment } from '../utils/attachments';
import { AttachmentPicker } from './AttachmentPicker';

interface WorkReportModalProps {
  order: WorkOrder | null;
  isConnected: boolean;
  busy: boolean;
  onClose: () => void;
  onApprove: (id: string) => Promise<void>;
  onRevise: (id: string, revisionRequest: string, attachments: CompanionAttachment[]) => Promise<void>;
  onAnswer: (id: string, answer: string, attachments: CompanionAttachment[]) => Promise<void>;
  onStart: (id: string) => Promise<void>;
  onGrantPermission: (id: string) => Promise<void>;
  onDenyPermission: (id: string, reason: string) => Promise<void>;
  onRestart: (id: string) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
}

export function WorkReportModal({
  order,
  isConnected,
  busy,
  onClose,
  onApprove,
  onRevise,
  onAnswer,
  onStart,
  onGrantPermission,
  onDenyPermission,
  onRestart,
  onCancel,
}: WorkReportModalProps) {
  const [showReviseInput, setShowReviseInput] = useState(false);
  const [revisionText, setRevisionText] = useState('');
  const [showDenyInput, setShowDenyInput] = useState(false);
  const [denyReason, setDenyReason] = useState('');
  const [reviseFiles, setReviseFiles] = useState<CompanionAttachment[]>([]);
  const [answerText, setAnswerText] = useState('');
  const [answerFiles, setAnswerFiles] = useState<CompanionAttachment[]>([]);

  if (!order) return null;

  const disabled = !isConnected || busy;
  const isQuestion = order.status === 'pending_permission' && order.pendingKind === 'question';
  const reportContent =
    order.finalReport || order.output || order.initialReport || '작성된 보고서가 아직 없습니다.';

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0b0814]/95 backdrop-blur-md">
      <header className="safe-top flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="min-w-0 pr-3">
          <div className="text-xs text-fuchsia-300">{WORK_STATUS_LABELS[order.status]}</div>
          <h3 className="truncate text-base font-bold text-white">{order.title}</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-300"
          aria-label="닫기"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-xs space-y-1">
          <div className="text-slate-400">
            담당 AI: <span className="text-white font-medium">{order.currentAssignee || '미배정'}</span>
          </div>
          <div className="text-slate-400">지시 내용:</div>
          <p className="whitespace-pre-wrap text-slate-200 leading-relaxed">{order.instruction}</p>
        </div>

        {order.permissionReason && !isQuestion && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold">
              <ShieldAlert className="h-4 w-4" /> 권한 요청 사유
            </div>
            <p className="whitespace-pre-wrap">{order.permissionReason}</p>
          </div>
        )}

        {isQuestion && (
          <div className="rounded-xl border border-sky-500/40 bg-sky-950/30 p-3 text-xs text-sky-100 space-y-2">
            <div className="flex items-center gap-1.5 font-semibold">
              <MessageCircleQuestion className="h-4 w-4" /> AI의 질문
            </div>
            <p className="whitespace-pre-wrap leading-relaxed">{order.permissionReason}</p>
            <textarea
              value={answerText}
              onChange={(e) => setAnswerText(e.target.value)}
              rows={4}
              placeholder="답변을 입력해 주세요."
              className="w-full rounded-lg border border-white/15 bg-black/40 p-2.5 text-xs text-white focus:border-sky-400 focus:outline-none"
            />
            <AttachmentPicker attachments={answerFiles} onChange={setAnswerFiles} disabled={disabled} />
          </div>
        )}

        {order.lastError && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200 space-y-1">
            <div className="font-semibold">오류 정보</div>
            <p className="whitespace-pre-wrap">{order.lastError}</p>
          </div>
        )}

        <div className="rounded-xl border border-white/10 bg-black/40 p-3.5 space-y-2">
          <div className="text-xs font-semibold text-fuchsia-300">작업 보고서 전문</div>
          <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-slate-100">
            {reportContent}
          </pre>
        </div>

        {Array.isArray(order.reviewSteps) && order.reviewSteps.length > 0 && (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2">
            <div className="text-xs font-semibold text-slate-200">교차 검증 기록</div>
            {order.reviewSteps.map((step) => (
              <div key={step.order} className="rounded-lg bg-black/30 p-2.5 text-xs space-y-1">
                <div className="font-medium text-indigo-300">
                  #{step.order} {step.replacedByAi || step.assignedAi} ({step.status})
                </div>
                {(step.report || step.output) && (
                  <p className="whitespace-pre-wrap text-slate-300">{step.report || step.output}</p>
                )}
              </div>
            ))}
          </div>
        )}

        {showReviseInput && (
          <div className="rounded-xl border border-fuchsia-500/40 bg-fuchsia-950/20 p-3 space-y-2">
            <label className="block text-xs font-semibold text-fuchsia-200">수정 지시 사항</label>
            <textarea
              value={revisionText}
              onChange={(e) => setRevisionText(e.target.value)}
              rows={3}
              placeholder="수정해야 할 내용을 구체적으로 입력해 주세요."
              className="w-full rounded-lg border border-white/15 bg-black/40 p-2.5 text-xs text-white focus:border-fuchsia-400 focus:outline-none"
            />
            <AttachmentPicker attachments={reviseFiles} onChange={setReviseFiles} disabled={disabled} />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={disabled || !revisionText.trim()}
                onClick={async () => {
                  await onRevise(order.id, revisionText.trim(), reviseFiles);
                  setRevisionText('');
                  setReviseFiles([]);
                  setShowReviseInput(false);
                }}
                className="flex-1 rounded-lg bg-fuchsia-600 py-2 text-xs font-semibold text-white disabled:opacity-40"
              >
                수정 요청 전송
              </button>
              <button
                type="button"
                onClick={() => setShowReviseInput(false)}
                className="rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-300"
              >
                취소
              </button>
            </div>
          </div>
        )}

        {showDenyInput && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/20 p-3 space-y-2">
            <label className="block text-xs font-semibold text-rose-200">권한 거부 사유 (선택)</label>
            <input
              type="text"
              value={denyReason}
              onChange={(e) => setDenyReason(e.target.value)}
              placeholder="거부 사유를 입력하세요"
              className="w-full rounded-lg border border-white/15 bg-black/40 p-2.5 text-xs text-white focus:border-rose-400 focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={disabled}
                onClick={async () => {
                  await onDenyPermission(order.id, denyReason.trim());
                  setDenyReason('');
                  setShowDenyInput(false);
                }}
                className="flex-1 rounded-lg bg-rose-600 py-2 text-xs font-semibold text-white disabled:opacity-40"
              >
                권한 거부 확정
              </button>
              <button
                type="button"
                onClick={() => setShowDenyInput(false)}
                className="rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-300"
              >
                취소
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 하단 원격 제어 바 (연결 끊김 시 모든 버튼 비활성화) */}
      <footer className="safe-bottom border-t border-white/10 bg-[#120d21] px-4 py-3">
        {!isConnected && (
          <div className="mb-2 text-center text-[11px] text-rose-300">
            PC 연결이 끊겨 원격 제어 버튼이 비활성화되었습니다.
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {order.status === 'pending_approval' && (
            <>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onApprove(order.id)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                <Check className="h-4 w-4" /> 최종 승인
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setShowReviseInput((v) => !v)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-fuchsia-600 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                <Edit3 className="h-4 w-4" /> 수정 요청
              </button>
            </>
          )}

          {isQuestion && (
            <>
              <button
                type="button"
                disabled={disabled || (!answerText.trim() && answerFiles.length === 0)}
                onClick={async () => {
                  await onAnswer(order.id, answerText.trim(), answerFiles);
                  setAnswerText('');
                  setAnswerFiles([]);
                }}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                <Send className="h-4 w-4" /> 답변 보내기
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onDenyPermission(order.id, '')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600/80 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                <XCircle className="h-4 w-4" /> 건너뛰기
              </button>
            </>
          )}

          {order.status === 'queued' && (
            <>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onStart(order.id)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                <Play className="h-4 w-4" /> 지금 시작
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onCancel(order.id)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600/80 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                <XCircle className="h-4 w-4" /> 예약 취소
              </button>
            </>
          )}

          {order.status === 'pending_permission' && !isQuestion && (
            <>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onGrantPermission(order.id)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                <Check className="h-4 w-4" /> 권한 승인
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setShowDenyInput((v) => !v)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                <XCircle className="h-4 w-4" /> 권한 거부
              </button>
            </>
          )}

          {(order.status === 'failed' || order.status === 'interrupted') && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onRestart(order.id)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              <RotateCcw className="h-4 w-4" /> 작업 재시작
            </button>
          )}

          {(order.status === 'in_progress' ||
            order.status === 'restarting' ||
            order.status === 'revising' ||
            order.status === 'pending_delivery') && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onCancel(order.id)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600/80 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              <XCircle className="h-4 w-4" /> 작업 취소
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
