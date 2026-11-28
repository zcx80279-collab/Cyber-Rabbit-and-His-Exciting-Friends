import { memo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Lock,
  PanelLeftClose,
  Users,
} from 'lucide-react';
import { isAgentPaidConnected } from '../engine/chatModePolicy.ts';
import {
  normalizeRank,
  resolveCommandAuthority,
} from '../engine/governancePolicy.ts';
import type {
  AIAgentConfig,
  AIServiceId,
  CodingTeamLockState,
  DepartmentId,
} from '../types/controlCenter.ts';
import type {
  EmployeeUsageLimitStatus,
  EmployeeUsageLimitsMap,
} from '../types/usageLimits.ts';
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
  codingTeamLock?: CodingTeamLockState;
  usageLimits?: EmployeeUsageLimitsMap;
  onSelect: (next: ControlCenterSelection) => void;
  onToggleManualWorkStatus: (
    agentId: AIServiceId,
    nextStatus: '근무 중' | '퇴근'
  ) => void;
  onCollapseLeft?: () => void;
}

function getGaugeBarTone(remainingPercent: number): string {
  if (remainingPercent <= 15) return 'bg-rose-400';
  if (remainingPercent <= 35) return 'bg-amber-400';
  return 'bg-cyan-400';
}

export function formatCompactUsageSummary(
  limit: EmployeeUsageLimitStatus
): string {
  const shortTerm = limit.data?.shortTerm;
  const weekly = limit.data?.weekly;
  if (shortTerm && weekly) {
    return `한도 5시간 ${shortTerm.remainingPercent}% · 주간 ${weekly.remainingPercent}%`;
  }
  if (shortTerm) {
    return `한도 5시간 ${shortTerm.remainingPercent}%`;
  }
  if (weekly) {
    return `한도 주간 ${weekly.remainingPercent}%`;
  }
  if (limit.data?.success === false) {
    return '한도 조회 오류';
  }
  return '한도 데이터 대기 중';
}

export const DepartmentRosterPanel = memo(function DepartmentRosterPanel({
  agents,
  selection,
  codingTeamLock,
  usageLimits,
  onSelect,
  onToggleManualWorkStatus,
  onCollapseLeft,
}: DepartmentRosterPanelProps) {
  const [expandedLimitByAgent, setExpandedLimitByAgent] = useState<
    Partial<Record<AIServiceId, boolean>>
  >({});

  const toggleLimitExpanded = (agentId: AIServiceId) => {
    setExpandedLimitByAgent((prev) => ({
      ...prev,
      [agentId]: !prev[agentId],
    }));
  };

  const departments: DepartmentId[] = ['general_chat', 'development', 'shared_support'];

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
          className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
            isDeptSelected
              ? 'border-purple-400 bg-purple-500/20 text-white'
              : 'border-purple-400/20 bg-[#191430]/80 text-purple-100 hover:border-purple-400/45 hover:bg-[#221a40]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <img
              src={DEPARTMENT_ICONS[deptId]}
              alt={`${DEPARTMENT_DISPLAY_NAMES[deptId]} 아이콘`}
              className="h-6 w-6 shrink-0 object-contain select-none"
              draggable={false}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs font-semibold">
                  {DEPARTMENT_DISPLAY_NAMES[deptId]}
                </span>
                {deptId === 'development' && (
                  <span className="shrink-0 rounded border border-cyan-400/35 bg-cyan-500/10 px-1 py-0.2 text-[9px] text-cyan-200">
                    순차 작업
                  </span>
                )}
                {deptId === 'shared_support' && (
                  <span className="shrink-0 rounded border border-fuchsia-400/35 bg-fuchsia-500/10 px-1 py-0.2 text-[9px] text-fuchsia-200">
                    멀티 직군
                  </span>
                )}
              </div>
              <div className="text-[10px] text-slate-400">
                {deptId === 'general_chat'
                  ? `대화·회의·조사 · ${deptAgents.length}명`
                  : deptId === 'development'
                    ? `코드·검증 · ${deptAgents.length}명`
                    : `일반·개발 지원 · ${deptAgents.length}명`}
              </div>
            </div>
          </div>
          <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-300">
            {connectedCount}/{deptAgents.length}
          </span>
        </button>

        {/* Department Employees */}
        <div className="space-y-1.5 pl-0.5">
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
              const displayRank = normalizeRank(agent.rank);
              const hasCmdAuth = resolveCommandAuthority(agent);
              const isActiveCoder =
                agent.department === 'development' &&
                codingTeamLock?.activeAgentId === agent.id;
              const isWaitingCoder =
                agent.department === 'development' &&
                Boolean(codingTeamLock?.activeAgentId) &&
                codingTeamLock?.activeAgentId !== agent.id;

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
                  className={`rounded-xl border p-2 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-purple-400 ${
                    isSelected
                      ? 'border-purple-400 bg-purple-500/20'
                      : 'border-purple-400/20 bg-[#141028]/90 hover:border-purple-400/45 hover:bg-[#1c1636]'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {/* Character Profile with Green (connected) / Black (disconnected) indicator */}
                    <div
                      className="relative shrink-0"
                      title={`연결 상태: ${agent.connectionStatus}`}
                    >
                      <img
                        src={AGENT_ICONS[agent.id]}
                        alt={`${agent.name} ${displayRank} 아이콘`}
                        className="h-9 w-9 object-contain select-none"
                        draggable={false}
                      />
                      <span
                        aria-label={`연결 상태 ${agent.connectionStatus}`}
                        className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ${connTone.profileDot}`}
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="truncate text-xs font-bold text-white">
                            {agent.name}
                          </span>
                          <span className="shrink-0 text-[10.5px] font-medium text-purple-300">
                            {displayRank}
                          </span>
                          {(agent.jobTrack === 'multi' || agent.department === 'shared_support') && (
                            <span
                              title="일반 업무(일반팀 규칙) 및 개발 업무(코딩팀 순차·인수인계 규칙) 모두 지원"
                              className="shrink-0 rounded border border-fuchsia-400/45 bg-fuchsia-500/15 px-1 py-0.2 text-[9px] font-semibold text-fuchsia-200 whitespace-nowrap"
                            >
                              멀티
                            </span>
                          )}
                          {isAgentPaidConnected(agent) && (
                            <span
                              title={
                                agent.probe?.accountTierLabel ??
                                '유료 계정으로 연결됨'
                              }
                              className="shrink-0 rounded border border-amber-400/50 bg-amber-500/15 px-1 py-0.2 text-[9px] font-semibold text-amber-200 whitespace-nowrap"
                            >
                              유료
                            </span>
                          )}
                        </div>
                        {hasCmdAuth && (
                          <span
                            title="업무 배정 및 인수인계 명령권 보유"
                            className="shrink-0 rounded border border-purple-400/45 bg-purple-500/20 px-1 py-0.2 text-[9px] font-semibold text-purple-200 whitespace-nowrap"
                          >
                            명령권
                          </span>
                        )}
                      </div>

                      {/* Work Status & Coding Team Sequential Lock State (no duplicate connection label) */}
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px]">
                        <span className="inline-flex items-center gap-1 whitespace-nowrap">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${workTone.dot}`}
                          />
                          <span className={`font-medium ${workTone.text}`}>
                            {agent.workStatus}
                          </span>
                        </span>

                        {isActiveCoder && (
                          <span className="inline-flex items-center gap-0.5 rounded border border-cyan-400/50 bg-cyan-500/15 px-1 py-0.2 text-[9px] font-semibold text-cyan-200 whitespace-nowrap">
                            <Lock className="h-2.5 w-2.5" />
                            <span>현재 담당</span>
                          </span>
                        )}
                        {isWaitingCoder && (
                          <span className="rounded border border-slate-500/40 bg-slate-700/25 px-1 py-0.2 text-[9px] text-slate-300 whitespace-nowrap">
                            인수인계 대기
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-slate-400">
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
                            className="rounded border border-purple-400/35 bg-[#1e173a] px-1.5 py-0.5 text-[9.5px] font-medium text-purple-200 hover:border-purple-400 hover:bg-purple-600/30 whitespace-nowrap cursor-pointer"
                          >
                            {agent.workStatus === '퇴근' ? '복귀' : '퇴근'}
                          </button>
                        )}
                      </div>

                      {usageLimits?.[agent.id]?.supported && (() => {
                        const limit = usageLimits[agent.id]!;
                        const shortTerm = limit.data?.shortTerm;
                        const weekly = limit.data?.weekly;
                        const hasQueryError = limit.data?.success === false;
                        const isExpanded = Boolean(expandedLimitByAgent[agent.id]);
                        const compactSummary = formatCompactUsageSummary(limit);
                        const summaryDotTone =
                          hasQueryError || limit.schedulerStatus === 'error'
                            ? 'bg-rose-400'
                            : limit.isStale
                              ? 'bg-amber-400'
                              : limit.schedulerStatus === 'running'
                                ? 'bg-emerald-400'
                                : 'bg-slate-400';

                        return (
                          <div className="mt-1.5 rounded-lg border border-purple-400/20 bg-[#100c20]/90 text-[9.5px]">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              aria-label={`${agent.name} 한도 정보 ${isExpanded ? '접기' : '펼치기'}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLimitExpanded(agent.id);
                              }}
                              className="flex w-full items-center justify-between gap-1.5 px-1.5 py-1 text-left text-slate-200 hover:text-white cursor-pointer"
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                <span
                                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${summaryDotTone}`}
                                />
                                <span className="truncate font-mono tabular-nums text-[9.5px]">
                                  {compactSummary}
                                </span>
                              </span>
                              {isExpanded ? (
                                <ChevronUp className="h-3 w-3 shrink-0 text-slate-400" />
                              ) : (
                                <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
                              )}
                            </button>

                            {isExpanded && (
                              <div className="space-y-1 border-t border-purple-400/15 p-1.5">
                                <div className="flex items-center justify-between gap-1">
                                  <span
                                    className={`inline-flex items-center gap-1 rounded px-1 py-0.2 font-semibold ${
                                      limit.schedulerStatus === 'running'
                                        ? 'bg-emerald-500/15 text-emerald-300'
                                        : limit.schedulerStatus === 'error'
                                          ? 'bg-rose-500/15 text-rose-300'
                                          : 'bg-slate-600/30 text-slate-300'
                                    }`}
                                  >
                                    <span
                                      className={`h-1.5 w-1.5 rounded-full ${
                                        limit.schedulerStatus === 'running'
                                          ? 'bg-emerald-400'
                                          : limit.schedulerStatus === 'error'
                                            ? 'bg-rose-400'
                                            : 'bg-slate-400'
                                      }`}
                                    />
                                    {limit.schedulerStatus === 'running'
                                      ? '자동갱신 중'
                                      : limit.schedulerStatus === 'error'
                                        ? '스케줄러 오류'
                                        : '갱신 중지'}
                                  </span>
                                  <div className="flex items-center gap-1">
                                    {limit.isStale && (
                                      <span
                                        title="마지막 정상 조회 이후 10분이 경과했습니다."
                                        className="rounded border border-amber-400/45 bg-amber-500/15 px-1 py-0.2 font-semibold text-amber-200"
                                      >
                                        갱신 지연
                                      </span>
                                    )}
                                    {hasQueryError && (
                                      <span
                                        title={limit.data?.lastError ?? '한도 조회 오류'}
                                        className="rounded border border-rose-400/45 bg-rose-500/15 px-1 py-0.2 font-semibold text-rose-200"
                                      >
                                        조회 오류
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {shortTerm && (
                                  <div className="space-y-0.5">
                                    <div className="flex items-center justify-between text-slate-300">
                                      <span>5시간 잔여</span>
                                      <span className="font-mono tabular-nums text-white">
                                        {shortTerm.remainingPercent}%
                                      </span>
                                    </div>
                                    <div className="h-1 w-full overflow-hidden rounded-full bg-slate-800">
                                      <div
                                        className={`h-full rounded-full transition-all ${getGaugeBarTone(shortTerm.remainingPercent)}`}
                                        style={{
                                          width: `${Math.min(100, Math.max(0, shortTerm.remainingPercent))}%`,
                                        }}
                                      />
                                    </div>
                                  </div>
                                )}

                                {weekly && (
                                  <div className="space-y-0.5">
                                    <div className="flex items-center justify-between text-slate-300">
                                      <span>주간 잔여</span>
                                      <span className="font-mono tabular-nums text-white">
                                        {weekly.remainingPercent}%
                                      </span>
                                    </div>
                                    <div className="h-1 w-full overflow-hidden rounded-full bg-slate-800">
                                      <div
                                        className={`h-full rounded-full transition-all ${getGaugeBarTone(weekly.remainingPercent)}`}
                                        style={{
                                          width: `${Math.min(100, Math.max(0, weekly.remainingPercent))}%`,
                                        }}
                                      />
                                    </div>
                                  </div>
                                )}

                                {!shortTerm && !weekly && (
                                  <div className="text-[9px] text-slate-400">
                                    한도 데이터 대기 중
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}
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
      <div className="flex items-center justify-between gap-1.5 border-b border-purple-400/20 px-2.5 py-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Users className="h-3.5 w-3.5 shrink-0 text-purple-300" />
          <h2 className="truncate text-xs font-bold tracking-wide text-purple-100">
            조직도 · 직원
          </h2>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onSelect({ scope: 'all' })}
            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              selection.scope === 'all'
                ? 'border-purple-400 bg-purple-500/25 text-white'
                : 'border-purple-400/25 bg-[#17122b] text-slate-300 hover:border-purple-400/50'
            }`}
          >
            전체
          </button>
          {onCollapseLeft && (
            <button
              type="button"
              onClick={onCollapseLeft}
              title="좌측 패널 접기"
              aria-label="좌측 패널 접기"
              className="rounded-md border border-purple-400/25 bg-[#17122b] p-1 text-slate-300 hover:border-purple-400/55 hover:text-white cursor-pointer"
            >
              <PanelLeftClose className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Independent Scroll Staff List (old left-bottom AI connection panel moved to Control Center Settings) */}
      <div className="cc-scroll flex-1 min-h-0 space-y-2.5 p-2">
        {departments.map(renderDepartmentGroup)}
      </div>
    </aside>
  );
});
