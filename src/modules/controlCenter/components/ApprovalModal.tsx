import { useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import type { AIAgentConfig } from '../types/controlCenter.ts';
import { AGENT_ICONS, getConnectionTone } from './controlCenterAssets.ts';

export interface PendingApprovalAction {
  title: string;
  description: string;
  targetAgents: AIAgentConfig[];
  promptPreview: string;
  onConfirm: (rememberForSession: boolean) => void;
}

interface ApprovalModalProps {
  pending: PendingApprovalAction | null;
  onCancel: () => void;
}

export function ApprovalModal({ pending, onCancel }: ApprovalModalProps) {
  const [remember, setRemember] = useState(false);

  if (!pending) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06040e]/75 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="외부 AI 실행 사전 승인 확인"
        className="w-full max-w-xl overflow-hidden rounded-xl border border-amber-400/55 bg-[#161129] text-[#ede9fe] shadow-[0_12px_40px_rgba(0,0,0,0.6)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-purple-400/25 bg-[#1d1636] px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-200">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
            <span>외부 AI 실행 / 비용 발생 사전 승인 확인</span>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="승인 창 닫기"
            className="rounded-md p-1 text-slate-300 hover:bg-purple-500/20 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs">
          <div>
            <div className="font-semibold text-purple-100">{pending.title}</div>
            <p className="mt-1 text-slate-300">{pending.description}</p>
          </div>

          <div className="rounded-lg border border-purple-400/25 bg-[#110d21] p-2.5">
            <div className="mb-1.5 text-[11px] font-semibold text-purple-200">
              대상 AI 및 연결 경로
            </div>
            <ul className="space-y-1.5">
              {pending.targetAgents.map((agent) => {
                const connTone = getConnectionTone(agent.connectionStatus);
                return (
                  <li
                    key={agent.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-purple-400/15 bg-[#17122b] px-2 py-1.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src={AGENT_ICONS[agent.id]}
                        alt={`${agent.name} 아이콘`}
                        className="h-6 w-6 shrink-0 object-contain"
                        draggable={false}
                      />
                      <span className="font-semibold text-white">
                        {agent.name}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {agent.rank}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="truncate font-mono text-[11px] text-slate-300">
                        {agent.probe?.activeChannel ?? '미연결 (호출 차단 예정)'}
                      </span>
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${connTone.badge}`}
                      >
                        {agent.connectionStatus}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="rounded-lg border border-purple-400/25 bg-[#110d21] p-2.5">
            <div className="mb-1 text-[11px] font-semibold text-purple-200">
              전송 예정 내용 미리보기
            </div>
            <div className="max-h-24 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[11px] text-slate-200">
              {pending.promptPreview}
            </div>
          </div>

          <div className="rounded-lg border border-amber-400/40 bg-amber-500/10 p-2.5 text-[11px] leading-relaxed text-amber-200">
            유료 API 키 또는 로컬 CLI가 연결된 서비스는 실제 호출 시 토큰 비용 또는
            구독 한도가 차감될 수 있습니다. 연결되지 않은 서비스에는 가짜 응답을
            생성하지 않고 미연결 기록만 남깁니다.
          </div>

          <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-xs text-slate-200">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="h-3.5 w-3.5 accent-purple-500"
            />
            <span>이번 세션 동안 추가 확인 없이 실행 승인 유지</span>
          </label>
        </div>

        <div className="flex justify-end gap-2 border-t border-purple-400/20 bg-[#120e22] px-4 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-purple-400/30 bg-[#1b1533] px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#251d44] whitespace-nowrap cursor-pointer"
          >
            거절 (취소)
          </button>
          <button
            type="button"
            onClick={() => pending.onConfirm(remember)}
            className="rounded-lg border border-purple-400 bg-purple-600/90 px-4 py-1.5 text-xs font-semibold text-white hover:bg-purple-500 whitespace-nowrap cursor-pointer"
          >
            승인 후 실행
          </button>
        </div>
      </div>
    </div>
  );
}
