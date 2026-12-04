import { memo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Lock,
  PanelLeftClose,
  Users,
  X,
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
  onOpenPersonality?: (agentId: AIServiceId) => void;
}

const AGENT_TILE_ACCENT: Record<
  AIServiceId,
  { idleBorder: string; selectedBorder: string; selectedBg: string }
> = {
  gpt: {
    idleBorder: 'border-emerald-400/30 hover:border-emerald-400/70',
    selectedBorder: 'border-emerald-400 ring-1 ring-emerald-400/50',
    selectedBg: 'bg-emerald-500/18',
  },
  gemini: {
    idleBorder: 'border-sky-400/30 hover:border-sky-400/70',
    selectedBorder: 'border-sky-400 ring-1 ring-sky-400/50',
    selectedBg: 'bg-sky-500/18',
  },
  gemini_work: {
    idleBorder: 'border-amber-400/30 hover:border-amber-400/70',
    selectedBorder: 'border-amber-400 ring-1 ring-amber-400/50',
    selectedBg: 'bg-amber-500/18',
  },
  codex: {
    idleBorder: 'border-cyan-400/30 hover:border-cyan-400/70',
    selectedBorder: 'border-cyan-400 ring-1 ring-cyan-400/50',
    selectedBg: 'bg-cyan-500/18',
  },
  antigravity: {
    idleBorder: 'border-fuchsia-400/30 hover:border-fuchsia-400/70',
    selectedBorder: 'border-fuchsia-400 ring-1 ring-fuchsia-400/50',
    selectedBg: 'bg-fuchsia-500/18',
  },
  aider: {
    idleBorder: 'border-sky-400/30 hover:border-sky-400/70',
    selectedBorder: 'border-sky-400 ring-1 ring-sky-400/50',
    selectedBg: 'bg-sky-500/18',
  },
  claude: {
    idleBorder: 'border-orange-400/30 hover:border-orange-400/70',
    selectedBorder: 'border-orange-400 ring-1 ring-orange-400/50',
    selectedBg: 'bg-orange-500/18',
  },
  cezar: {
    idleBorder: 'border-violet-400/30 hover:border-violet-400/70',
    selectedBorder: 'border-violet-400 ring-1 ring-violet-400/50',
    selectedBg: 'bg-violet-500/18',
  },
};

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
  onOpenPersonality,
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

  const renderSelectedAgentDetail = (agent: AIAgentConfig) => {
    const connTone = getConnectionTone(agent.connectionStatus);
    const workTone = getWorkStatusTone(agent.workStatus);
    const displayRank = normalizeRank(agent.rank);
    const hasCmdAuth = resolveCommandAuthority(agent);
    const isActiveCoder =
      agent.department === 'development' &&
      codingTeamLock?.activeAgentId === agent.id;
    const isWaitingCoder =
      agent.department === 'development' &&
      Boolean(codingTeamLock?.activeAgentId) &&
      codingTeamLock?.activeAgentId !== agent.id;
    const limit = usageLimits?.[agent.id];

    return (
      <div className="rounded-xl border border-purple-400/45 bg-[#191334]/95 p-2.5 text-[10.5px] shadow-[0_6px_18px_rgba(0,0,0,0.35)]">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="relative shrink-0">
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
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1">
                <span className="truncate text-xs font-bold text-white">
                  {agent.name}
                </span>
                <span className="shrink-0 text-[10.5px] font-medium text-purple-300">
                  {displayRank}
                </span>
                {(agent.jobTrack === 'multi' ||
                  agent.department === 'shared_support') && (
                  <span
                    title="일반 업무(일반팀 규칙) 및 개발 업무(코딩팀 순차·인수인계 규칙) 모두 지원"
                    className="shrink-0 rounded border border-fuchsia-400/45 bg-fuchsia-500/15 px-1 py-0.2 text-[9px] font-semibold text-fuchsia-200 whitespace-nowrap"
                  >
                    멀티
                  </span>
                )}
                {isAgentPaidConnected(agent) && (
                  <span
                    title={agent.probe?.accountTierLabel ?? '유료 계정으로 연결됨'}
                    className="shrink-0 rounded border border-amber-400/50 bg-amber-500/15 px-1 py-0.2 text-[9px] font-semibold text-amber-200 whitespace-nowrap"
                  >
                    유료
                  </span>
                )}
                {hasCmdAuth && (
                  <span
                    title="업무 배정 및 인수인계 명령권 보유"
                    className="shrink-0 rounded border border-purple-400/45 bg-purple-500/20 px-1 py-0.2 text-[9px] font-semibold text-purple-200 whitespace-nowrap"
                  >
                    명령권
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px]">
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <span className={`h-1.5 w-1.5 rounded-full ${workTone.dot}`} />
                  <span className={`font-medium ${workTone.text}`}>
                    {agent.workStatus}
                  </span>
                </span>
                <span className="text-slate-400">· {agent.connectionStatus}</span>
                {onOpenPersonality && (
                  <button
                    type="button"
                    onClick={() => onOpenPersonality(agent.id)}
                    className="rounded border border-purple-400/40 bg-purple-500/20 px-1.5 py-0.5 text-[9.5px] font-semibold text-purple-200 hover:bg-purple-500/35 cursor-pointer"
                    title="개인 성격 설정 (프롬프트 관리)"
                  >
                    성격 설정
                  </button>
                )}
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
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              onSelect({ scope: 'department', department: agent.department })
            }
            aria-label="직원 상세 정보 닫기"
            title="상세 닫기"
            className="shrink-0 rounded border border-purple-400/25 p-0.5 text-slate-400 hover:border-purple-400/55 hover:text-white cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </div>

        {limit?.supported && (() => {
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
            <div className="mt-2 rounded-lg border border-purple-400/20 bg-[#100c20]/90 text-[9.5px]">
              <button
                type="button"
                aria-expanded={isExpanded}
                aria-label={`${agent.name} 한도 정보 ${isExpanded ? '접기' : '펼치기'}`}
                onClick={() => toggleLimitExpanded(agent.id)}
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
    );
  };

  const renderDepartmentGroup = (deptId: DepartmentId) => {
    const deptAgents = agents.filter((a) => a.department === deptId);
    const connectedCount = deptAgents.filter(
      (a) => a.connectionStatus === '연결됨'
    ).length;
    const isDeptSelected =
      selection.scope === 'department' && selection.department === deptId;
    const selectedDeptAgent =
      selection.scope === 'agent'
        ? deptAgents.find((a) => a.id === selection.agentId) ?? null
        : null;

    return (
      <div key={deptId} className="space-y-1">
        {/* Department Header Button */}
        <button
          type="button"
          onClick={() => onSelect({ scope: 'department', department: deptId })}
          className={`flex w-full items-center justify-between gap-1.5 rounded-md border px-2 py-1 text-left transition-colors cursor-pointer ${
            isDeptSelected
              ? 'border-purple-400 bg-purple-500/20 text-white'
              : 'border-purple-400/20 bg-[#191430]/80 text-purple-100 hover:border-purple-400/45 hover:bg-[#221a40]'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <img
              src={DEPARTMENT_ICONS[deptId]}
              alt={`${DEPARTMENT_DISPLAY_NAMES[deptId]} 아이콘`}
              className="h-4 w-4 shrink-0 object-contain select-none"
              draggable={false}
            />
            <div className="flex items-center gap-1 min-w-0">
              <span className="truncate text-[11px] font-semibold">
                {DEPARTMENT_DISPLAY_NAMES[deptId]}
              </span>
              {deptId === 'development' && (
                <span className="shrink-0 rounded border border-cyan-400/35 bg-cyan-500/10 px-1 py-0.2 text-[9px] text-cyan-200">
                  순차
                </span>
              )}
              {deptId === 'shared_support' && (
                <span className="shrink-0 rounded border border-fuchsia-400/35 bg-fuchsia-500/10 px-1 py-0.2 text-[9px] text-fuchsia-200">
                  멀티
                </span>
              )}
            </div>
          </div>
          <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-300">
            {connectedCount}/{deptAgents.length}
          </span>
        </button>

        {/* Compact Icon Grid (Maintains existing h-14 w-14 icon size/design/colors; shrinks surrounding card & padding) */}
        {deptAgents.length === 0 ? (
          <div className="rounded-md border border-dashed border-purple-400/20 px-2 py-1.5 text-[10.5px] text-slate-400">
            배치된 AI 직원이 없습니다.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-1">
            {deptAgents.map((agent) => {
              const isSelected =
                selection.scope === 'agent' && selection.agentId === agent.id;
              const connTone = getConnectionTone(agent.connectionStatus);
              const workTone = getWorkStatusTone(agent.workStatus);
              const displayRank = normalizeRank(agent.rank);
              const isActiveCoder =
                agent.department === 'development' &&
                codingTeamLock?.activeAgentId === agent.id;
              const accent = AGENT_TILE_ACCENT[agent.id];

              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => onSelect({ scope: 'agent', agentId: agent.id })}
                  title={`${agent.name} ${displayRank} · ${agent.workStatus} (${agent.connectionStatus}) — 클릭하여 상세 확인`}
                  aria-label={`${agent.name} ${displayRank} (${agent.workStatus}, ${agent.connectionStatus})`}
                  aria-pressed={isSelected}
                  className={`group relative flex items-center justify-center rounded-lg border py-1 px-1 transition-all cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-purple-400 ${
                    isSelected
                      ? `${accent.selectedBorder} ${accent.selectedBg}`
                      : `${accent.idleBorder} bg-[#141028]/90 hover:bg-[#1c1636]`
                  }`}
                >
                  {/* Top-left active sequential coder lock indicator */}
                  {isActiveCoder && (
                    <span
                      title="현재 순차 코딩 담당"
                      className="absolute top-1 left-1 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border border-cyan-400/55 bg-cyan-500/20 text-cyan-200"
                    >
                      <Lock className="h-2 w-2" />
                    </span>
                  )}

                  {/* Top-right compact work status indicator */}
                  <span
                    aria-hidden="true"
                    title={`근무 상태: ${agent.workStatus}`}
                    className={`absolute top-1 right-1 h-2 w-2 rounded-full ${workTone.dot}`}
                  />

                  {/* Preserved Existing Rabbit Character Icon (size/design/color unchanged) */}
                  <div className="relative">
                    <img
                      src={AGENT_ICONS[agent.id]}
                      alt={`${agent.name} ${displayRank} 아이콘`}
                      className="h-14 w-14 object-contain select-none transition-transform duration-150 group-hover:scale-105"
                      draggable={false}
                    />
                    <span
                      aria-label={`연결 상태 ${agent.connectionStatus}`}
                      className={`absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full ${connTone.profileDot}`}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Click-to-view Detail Panel for Selected Employee in this Department */}
        {selectedDeptAgent && renderSelectedAgentDetail(selectedDeptAgent)}
      </div>
    );
  };

  return (
    <aside
      className="cc-panel cc-left-col cc-left-roster-panel"
      aria-label="조직도 및 직원 관리"
    >
      <div className="flex items-center justify-between gap-1.5 border-b border-purple-400/20 px-2 py-1.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Users className="h-3.5 w-3.5 shrink-0 text-purple-300" />
          <h2 className="truncate text-[11.5px] font-bold tracking-wide text-purple-100">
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

      {/* Independent Compact Scroll Staff List */}
      <div className="cc-scroll flex-1 min-h-0 space-y-1.5 p-1.5">
        {departments.map(renderDepartmentGroup)}
      </div>
    </aside>
  );
});
