import { useState } from 'react';
import { Send, X } from 'lucide-react';
import type { CompanionEmployee } from '../types/companion';

interface NewWorkOrderModalProps {
  open: boolean;
  employees: CompanionEmployee[];
  isConnected: boolean;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: { title: string; instruction: string; assignee: string }) => Promise<void>;
}

export function NewWorkOrderModal({
  open,
  employees,
  isConnected,
  busy,
  onClose,
  onSubmit,
}: NewWorkOrderModalProps) {
  const [title, setTitle] = useState('');
  const [instruction, setInstruction] = useState('');
  const [targetAi, setTargetAi] = useState('');

  if (!open) return null;

  const selectedAi = targetAi || employees[0]?.id || 'claude';
  const disabled = !isConnected || busy || !title.trim() || !instruction.trim();

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#140e24] p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">신규 작업 지시서 작성</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed">
          작성된 지시서는 기존 중앙통제실의 우체통, 권한 승인, 동시 코딩 1명 잠금 규칙을 그대로 따릅니다.
        </p>

        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">담당 AI</label>
            <select
              value={selectedAi}
              onChange={(e) => setTargetAi(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:border-fuchsia-400 focus:outline-none"
            >
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id} className="bg-[#140e24]">
                  {emp.displayName} ({emp.rank})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">업무 제목</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="예: 중앙통제실 로그 필터 개선"
              className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:border-fuchsia-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">작업 지시 내용</label>
            <textarea
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              rows={4}
              placeholder="수행할 작업과 완료 기준을 입력해 주세요."
              className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white focus:border-fuchsia-400 focus:outline-none"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={async () => {
            await onSubmit({
              title: title.trim(),
              instruction: instruction.trim(),
              assignee: selectedAi,
            });
            setTitle('');
            setInstruction('');
            onClose();
          }}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-fuchsia-600 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          작업 지시서 전송
        </button>
      </div>
    </div>
  );
}
