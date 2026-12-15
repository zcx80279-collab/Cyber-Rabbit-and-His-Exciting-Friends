import { useState } from 'react';
import { Send, X } from 'lucide-react';
import type { CompanionEmployee } from '../types/companion';
import type { CompanionAttachment } from '../utils/attachments';
import { AttachmentPicker } from './AttachmentPicker';

export type ComposeKind = 'task' | 'qa' | 'share';

export interface ComposePayload {
  kind: ComposeKind;
  /** 업무 지시에서 빈 값이면 담당 AI를 자동 배정한다 */
  to: string;
  subject: string;
  body: string;
  /** 업무 지시의 작업 대상 */
  project: string;
  /** true면 예약: 같은 AI의 앞 업무가 끝나면(없으면 바로) 시작 */
  queue: boolean;
  attachments: CompanionAttachment[];
}

interface ComposeModalProps {
  open: boolean;
  employees: CompanionEmployee[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: ComposePayload) => Promise<boolean>;
}

const KINDS: Array<{ id: ComposeKind; label: string; hint: string }> = [
  { id: 'task', label: '업무 지시', hint: '우체통에 접수되어 PC의 AI가 작업합니다. 권한·승인 규칙은 PC와 같습니다.' },
  { id: 'qa', label: '질문', hint: 'AI에게 질문을 보냅니다.' },
  { id: 'share', label: '공유', hint: 'AI에게 정보를 알려 줍니다.' },
];

export function ComposeModal({ open, employees, busy, onClose, onSubmit }: ComposeModalProps) {
  const [kind, setKind] = useState<ComposeKind>('task');
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [project, setProject] = useState('');
  const [queue, setQueue] = useState(false);
  const [attachments, setAttachments] = useState<CompanionAttachment[]>([]);

  if (!open) return null;

  const needsTarget = kind !== 'task';
  const target = needsTarget ? to || employees[0]?.id || '' : to;
  const disabled = busy || !body.trim() || (needsTarget && !target) || (kind === 'task' && !project);
  const hint = KINDS.find((k) => k.id === kind)?.hint;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 backdrop-blur-sm sm:items-center">
      <div className="w-full max-w-md space-y-4 rounded-2xl border border-white/15 bg-[#140e24] p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">편지 쓰기</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              onClick={() => setKind(k.id)}
              className={`rounded-xl border py-2 text-xs font-medium ${
                kind === k.id
                  ? 'border-fuchsia-400 bg-fuchsia-500/25 text-white'
                  : 'border-white/10 bg-white/5 text-slate-300'
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>
        <p className="text-[11px] leading-relaxed text-slate-400">{hint}</p>

        <div className="space-y-3">
          {kind === 'task' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">작업 대상 (필수)</label>
              <select
                value={project}
                onChange={(e) => setProject(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:border-fuchsia-400 focus:outline-none"
              >
                {[['', '선택하세요'], ['os', 'OS'], ['diary', '다이어리'], ['lovey', '러비러비톡'], ['etc', '기타']].map(([id, label]) => (
                  <option key={id} value={id} className="bg-[#140e24]">
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">받는 AI</label>
            <select
              value={needsTarget ? target : to}
              onChange={(e) => setTo(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:border-fuchsia-400 focus:outline-none"
            >
              {kind === 'task' && (
                <option value="" className="bg-[#140e24]">
                  자동 배정 (우체통 AI가 선택)
                </option>
              )}
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id} className="bg-[#140e24]">
                  {emp.displayName} ({emp.rank})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">제목 (선택)</label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:border-fuchsia-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">내용</label>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={5}
              className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:border-fuchsia-400 focus:outline-none"
            />
          </div>

          {kind === 'task' && (
            <>
              <AttachmentPicker attachments={attachments} onChange={setAttachments} disabled={busy} />
              <label className="flex items-start gap-2 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={queue}
                  onChange={(e) => setQueue(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  다음 업무로 예약
                  <span className="block text-[11px] text-slate-400">
                    같은 AI의 앞 업무가 끝나면 자동으로 시작합니다. 앞 업무가 없으면 바로 시작합니다.
                  </span>
                </span>
              </label>
            </>
          )}
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={async () => {
            const sent = await onSubmit({
              kind,
              to: needsTarget ? target : to,
              subject: subject.trim(),
              body: body.trim(),
              project,
              queue: kind === 'task' && queue,
              attachments: kind === 'task' ? attachments : [],
            });
            if (sent) {
              setSubject('');
              setBody('');
              setProject('');
              setQueue(false);
              setAttachments([]);
              onClose();
            }
          }}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-fuchsia-600 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          {kind === 'task' && queue ? '예약하기' : '보내기'}
        </button>
      </div>
    </div>
  );
}
