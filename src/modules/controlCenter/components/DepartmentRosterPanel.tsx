import { memo } from 'react';
import { Activity, ArrowRightLeft, Layers, SlidersHorizontal, Users } from 'lucide-react';
import { isAgentPaidConnected } from '../engine/chatModePolicy.ts';
import type {
  AIAgentConfig,
  AIServiceId,
  DepartmentId,
  Rank,
} from '../types/controlCenter.ts';
import {
  AGENT_ICONS,
  DEPARTMENT_DISPLAY_NAMES,
  DEPARTMENT_ICONS,
  getConnectionTone,
  getWorkStatusTone,
  type ControlCenterSelection,
} from './controlCenterAssets.ts';

interface DepartmentRosterPanelProps {
  agents: AIAgentConfig[];
  selection: ControlCenterSelection;
  onSelect: (next: ControlCenterSelection) => void;
  onToggleManualWorkStatus: (
    agentId: AIServiceId,
    nextStatus: '근무 중' | '퇴근'
  ) => void;
  onOpenDiagnostics: () => void;
  onOpenOrganizationModal: () => void;
  onOpenHandoffModal: () => void;
}

export const DepartmentRosterPanel = memo(function DepartmentRosterPanel({
  agents,
  selection,
  onSelect,
  onToggleManualWorkStatus,
  onOpenDiagnostics,
  onOpenOrganizationModal,
  onOpenHandoffModal,
}: DepartmentRosterPanelProps) {
  const departments: DepartmentId[] = ['general_chat', 'development'];

  const renderDepartmentGroup = (deptId: DepartmentId) => {
    const deptAgents = agents.filter((a) => a.department === deptId);
    const connectedCount = deptAgents.filter(
      (a) => a.connectionStatus === '연결됨'
    ).length;
    const isDeptSelected =
      selection.scope === 'department' && selection.department === deptId;

    return (
      <div key={deptId} className="space-y-1.5">
        {/* Department Header Button */}
        <button
          type="button"
          onClick={() => onSelect({ scope: 'department', department: deptId })}
          className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
            isDeptSelected
              ? 'border-purple-400 bg-purple-500/20 text-white'
              : 'border-purple-400/20 bg-[#191430]/80 text-purple-100 hover:border-purple-400/45 hover:bg-[#221a40]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <img
              src={DEPARTMENT_ICONS[deptId]}
              alt={`${DEPARTMENT_DISPLAY_NAMES[deptId]} 아이콘`}
              className="h-7 w-7 shrink-0 object-contain select-none"
              draggable={false}
            />
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold">
                {DEPARTMENT_DISPLAY_NAMES[deptId]}
              </div>
              <div className="text-[10px] text-slate-400">
                부서 · {deptAgents.length}명
              </div>
            </div>
          </div>
          <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-slate-300">
            연결 {connectedCount}/{deptAgents.length}
          </span>
        </button>

        {/* Department Employees */}
        <div className="space-y-1.5 pl-1">
          {deptAgents.length === 0 ? (
            <div className="rounded-lg border border-dashed border-purple-400/20 px-2.5 py-2 text-[11px] text-slate-400">
              배치된 AI 직원이 없습니다.
            </div>
          ) : (
            deptAgents.map((agent) => {
              const isSelected =
                selection.scope === 'agent' && selection.agentId === agent.id;
              const connTone = getConnectionTone(agent.connectionStatus);
              const workTone = getWorkStatusTone(agent.workStatus);
              const callCount = agent.probe?.quota.sessionCallCount ?? 0;

              return (
                <div
                  key={agent.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelect({ scope: 'agent', agentId: agent.id })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelect({ scope: 'agent', agentId: agent.id });
                    }
                  }}
                  className={`rounded-xl border p-2.5 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-purple-400 ${
                    isSelected
                      ? 'border-purple-400 bg-purple-500/20'
                      : 'border-purple-400/20 bg-[#141028]/90 hover:border-purple-400/45 hover:bg-[#1c1636]'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <img
                      src={AGENT_ICONS[agent.id]}
                      alt={`${agent.name} ${agent.rank} 아이콘`}
                      className="h-10 w-10 shrink-0 object-contain select-none"
                      draggable={false}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate text-xs font-bold text-white">
                            {agent.name}
                          </span>
                          <span className="shrink-0 text-[11px] font-medium text-purple-300">
                            {agent.rank}
                          </span>
                          {isAgentPaidConnected(agent) && (
                            <span
                              title={
                                agent.probe?.accountTierLabel ??
                                '유료 계정으로 연결됨'
                              }
                              className="shrink-0 rounded border border-amber-400/50 bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-200 whitespace-nowrap"
                            >
                              유료
                            </span>
                          )}
                        </div>
                        {agent.isCentralLead && (
                          <span className="shrink-0 rounded border border-purple-400/45 bg-purple-500/20 px-1.5 py-0.5 text-[9.5px] font-semibold text-purple-200 whitespace-nowrap">
                            통제 담당
                          </span>
                        )}
                      </div>

                      {/* Connection Status vs Work Status (explicitly separated per Section 7) */}
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px]">
                        <span className="inline-flex items-center gap-1 whitespace-nowrap">
                          <span className={`h-1.5 w-1.5 rounded-full ${connTone.dot}`} />
                          <span className="text-slate-400">연결:</span>
                          <span className={`font-medium ${connTone.text}`}>
                            {agent.connectionStatus}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1 whitespace-nowrap">
                          <span className={`h-1.5 w-1.5 rounded-full ${workTone.dot}`} />
                          <span className="text-slate-400">근무:</span>
                          <span className={`font-medium ${workTone.text}`}>
                            {agent.workStatus}
                          </span>
                        </span>
                      </div>

                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[10.5px] text-slate-400">
                        <span className="font-mono tabular-nums">
                          호출 {callCount}회
                        </span>
                        {agent.connectionStatus === '연결됨' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleManualWorkStatus(
                                agent.id,
                                agent.workStatus === '퇴근' ? '근무 중' : '퇴근'
                              );
                            }}
                            className="rounded border border-purple-400/35 bg-[#1e173a] px-1.5 py-0.5 text-[10px] font-medium text-purple-200 hover:border-purple-400 hover:bg-purple-600/30 whitespace-nowrap cursor-pointer"
                          >
                            {agent.workStatus === '퇴근' ? '근무 복귀' : '퇴근 처리'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  };

  return (
    <aside className="cc-panel cc-left-col" aria-label="조직도 및 직원 관리">
      <div className="flex items-center justify-between gap-2 border-b border-purple-400/20 px-3 py-2.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Users className="h-3.5 w-3.5 shrink-0 text-purple-300" />
          <h2 className="truncate text-xs font-bold tracking-wide text-purple-100">
            조직도 및 직원 관리
          </h2>
        </div>
        <button
          type="button"
          onClick={() => onSelect({ scope: 'all' })}
          className={`shrink-0 rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
            selection.scope === 'all'
              ? 'border-purple-400 bg-purple-500/25 text-white'
              : 'border-purple-400/25 bg-[#17122b] text-slate-300 hover:border-purple-400/50'
          }`}
        >
          전체 보기
        </button>
      </div>

      <div className="cc-scroll flex-1 min-h-0 space-y-3 p-2.5">
        {departments.map(renderDepartmentGroup)}
      </div>

      {/* Bottom Utility Actions (matching reference left-bottom stack) */}
      <div className="shrink-0 space-y-1.5 border-t border-purple-400/20 bg-[#130f26]/90 p-2.5">
        <button
          type="button"
          onClick={onOpenDiagnostics}
          className="flex w-full items-center justify-between rounded-lg border border-purple-400/25 bg-[#1b1533] px-2.5 py-1.5 text-[11px] font-medium text-purple-100 hover:border-purple-400/55 hover:bg-[#241c44] cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Activity className="h-3.5 w-3.5 shrink-0 text-purple-300" />
            <span>연결 상태 및 진단</span>
          </span>
          <span className="text-slate-400">›</span>
        </button>

        <button
          type="button"
          onClick={onOpenOrganizationModal}
          className="flex w-full items-center justify-between rounded-lg border border-purple-400/25 bg-[#1b1533] px-2.5 py-1.5 text-[11px] font-medium text-purple-100 hover:border-purple-400/55 hover:bg-[#241c44] cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-purple-300" />
            <span>직급 · 부서 · 통제 담당</span>
          </span>
          <span className="text-slate-400">›</span>
        </button>

        <button
          type="button"
          onClick={onOpenHandoffModal}
          className="flex w-full items-center justify-between rounded-lg border border-purple-400/25 bg-[#1b1533] px-2.5 py-1.5 text-[11px] font-medium text-purple-100 hover:border-purple-400/55 hover:bg-[#241c44] cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <ArrowRightLeft className="h-3.5 w-3.5 shrink-0 text-purple-300" />
            <span>AI 간 전달 검증</span>
          </span>
          <span className="text-slate-400">›</span>
        </button>
      </div>
    </aside>
  );
});

interface OrganizationSettingsModalProps {
  isOpen: boolean;
  agents: AIAgentConfig[];
  onClose: () => void;
  onChangeOrganization: (params: {
    agentId: AIServiceId;
    rank?: Rank;
    department?: DepartmentId;
  }) => void;
  onSetCentralLead: (agentId: AIServiceId) => void;
}

const RANKS: Rank[] = ['부장', '팀장', '신입'];

export function OrganizationSettingsModal({
  isOpen,
  agents,
  onClose,
  onChangeOrganization,
  onSetCentralLead,
}: OrganizationSettingsModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06040e]/75 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="직급 및 부서 배치 관리"
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-purple-400/45 bg-[#151028] text-[#ede9fe] shadow-[0_12px_40px_rgba(0,0,0,0.6)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-purple-400/25 bg-[#1c1535] px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-purple-100">
            <Layers className="h-4 w-4 text-purple-300" />
            <span>조직 · 직급 · 중앙 통제 담당 설정</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-purple-400/30 bg-[#141026] px-2.5 py-1 text-xs text-slate-200 hover:bg-purple-500/20 cursor-pointer"
          >
            닫기
          </button>
        </div>

        <div className="overflow-x-auto p-4">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-purple-400/25 text-[11px] text-slate-400">
                <th className="px-2 py-2 font-medium">직원</th>
                <th className="px-2 py-2 font-medium">소속 부서</th>
                <th className="px-2 py-2 font-medium">직급</th>
                <th className="px-2 py-2 font-medium">중앙 통제 담당</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-purple-400/15">
              {agents.map((agent) => (
                <tr key={agent.id}>
                  <td className="px-2 py-2.5">
                    <div className="flex items-center gap-2">
                      <img
                        src={AGENT_ICONS[agent.id]}
                        alt={`${agent.name} 아이콘`}
                        className="h-7 w-7 shrink-0 object-contain"
                        draggable={false}
                      />
                      <span className="font-semibold text-white">{agent.name}</span>
                    </div>
                  </td>
                  <td className="px-2 py-2.5">
                    <select
                      value={agent.department}
                      onChange={(e) =>
                        onChangeOrganization({
                          agentId: agent.id,
                          department: e.target.value as DepartmentId,
                        })
                      }
                      className="rounded-md border border-purple-400/30 bg-[#100c20] px-2 py-1 text-xs text-purple-100 focus:border-purple-400 focus:outline-none"
                    >
                      <option value="general_chat">일반 업무팀</option>
                      <option value="development">개발팀</option>
                    </select>
                  </td>
                  <td className="px-2 py-2.5">
                    <select
                      value={agent.rank}
                      onChange={(e) =>
                        onChangeOrganization({
                          agentId: agent.id,
                          rank: e.target.value as Rank,
                        })
                      }
                      className="rounded-md border border-purple-400/30 bg-[#100c20] px-2 py-1 text-xs text-purple-100 focus:border-purple-400 focus:outline-none"
                    >
                      {RANKS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2.5">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-200">
                      <input
                        type="radio"
                        name="centralLeadModal"
                        checked={agent.isCentralLead}
                        onChange={() => onSetCentralLead(agent.id)}
                        className="accent-purple-500"
                      />
                      <span>{agent.isCentralLead ? '현재 담당자' : '지정'}</span>
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
