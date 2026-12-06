import { memo, useEffect, useMemo, useState } from 'react';
import { X, SlidersHorizontal, Shield, Save, Lock, Unlock, Gauge, FolderOpen, BookMarked, Bell, ArrowRightLeft, Activity } from 'lucide-react';
import { emitSystemStateNotification } from '../../../utils/trayQuickBackup';
import {
  AI_ASSIGNABLE_RANKS,
  EXTERNAL_ACCESS_DESCRIPTORS,
  FULL_RANK_HIERARCHY,
  HANDOFF_PROCEDURE_STEPS,
  WORK_PERMISSION_DESCRIPTORS,
  buildReferenceIndexCatalog,
  canRankHoldCommandAuthority,
  createDefaultAgentDetailedSettings,
  createDefaultCodingTeamLock,
  createDefaultGeneralTeamPolicy,
  createDefaultPersonalGuideline,
  hydrateTeamPromptsMap,
  normalizeRank,
  resolveCommandAuthority,
} from '../engine/governancePolicy.ts';
import type {
  AIAgentConfig,
  AIServiceId,
  AgentDetailedSettings,
  AgentExternalAccessPermissions,
  AgentPersonalGuideline,
  AgentWorkPermissions,
  CodingTeamLockState,
  DepartmentId,
  GeneralTeamPolicy,
  ProjectStoragePaths,
  Rank,
  ReferenceDocumentFormat,
  ReferenceProject,
  RuntimeInfo,
  StorageDriveKey,
  StorageVaultEntry,
  StorageVaultKind,
  TeamPromptDoc,
  TeamPromptId,
  UnifiedGuidelinesDoc,
  WorkPlanRecord,
} from '../types/controlCenter.ts';
import type { EmployeeUsageLimitsMap } from '../types/usageLimits.ts';
import {
  getOfficialQuotaPageInfo,
  readAgentCallBudgets,
  writeAgentCallBudget,
  type AgentCallBudgetMap,
} from '../engine/autoClockOutPolicy.ts';
import { ConnectorDiagnosticsPanel } from './ConnectorDiagnosticsPanel.tsx';
import { AiKeyManagementCard } from './AiKeyManagementCard.tsx';
import {
  AGENT_ICONS,
  DEPARTMENT_DISPLAY_NAMES,
} from './controlCenterAssets.ts';
import {
  ReferenceLibrarySection,
  type PickLocalFolderResult,
} from './ReferenceLibrarySection.tsx';
import { formatDateTimeCompact } from './WorkDetailModals.tsx';

export type ControlCenterSettingsTab =
  | 'connections'
  | 'notifications'
  | 'quota'
  | 'guidelines'
  | 'library'
  | 'agent_settings'
  | 'organization';

export interface ControlCenterSettingsModalProps {
  isOpen: boolean;
  initialTab?: ControlCenterSettingsTab;
  agents: AIAgentConfig[];
  runtimeInfo: RuntimeInfo | null;
  probing: boolean;
  unifiedGuidelines?: UnifiedGuidelinesDoc;
  teamPrompts?: Partial<Record<TeamPromptId, TeamPromptDoc>>;
  storageVaults?: Partial<Record<StorageVaultKind, Partial<StorageVaultEntry>>>;
  workPlans?: WorkPlanRecord[];
  referenceLibrary: ReferenceProject[];
  referenceStorageDir?: string | null;
  referenceReportFormat?: ReferenceDocumentFormat;
  defaultReportProjectId?: string | null;
  isDesktopStorageAvailable?: boolean;
  agentSettingsById?: Partial<Record<AIServiceId, AgentDetailedSettings>>;
  personalGuidelinesById?: Partial<Record<AIServiceId, AgentPersonalGuideline>>;
  generalTeamPolicy?: GeneralTeamPolicy;
  codingTeamLock?: CodingTeamLockState;
  workspaceRepoLinks?: {
    diaryPrivateUrl: string;
    loveyDoveyTalkPublicUrl: string;
    cyberFriendsPublicUrl: string;
  };
  onSaveWorkspaceRepoLinks?: (links: {
    diaryPrivateUrl: string;
    loveyDoveyTalkPublicUrl: string;
    cyberFriendsPublicUrl: string;
  }) => Promise<void> | void;
  usageLimits?: EmployeeUsageLimitsMap;
  usageActionPendingById?: Partial<Record<AIServiceId, boolean>>;
  usageActionErrorById?: Partial<Record<AIServiceId, string | null>>;
  onRefreshUsageLimits?: () => void;
  onStartUsageAutoRefresh?: (agentId: AIServiceId, intervalMinutes: number) => void;
  onStopUsageAutoRefresh?: (agentId: AIServiceId) => void;
  onCheckUsageNow?: (agentId: AIServiceId) => void;
  onTabChange?: (tab: ControlCenterSettingsTab) => void;
  onClose: () => void;
  onRefreshProbe: () => void;
  selectedModelsByAgent?: Partial<Record<AIServiceId, string>>;
  onSelectAgentModel?: (agentId: AIServiceId, modelId: string) => void;
  onOpenHandoffVerifyModal: () => void;
  onSaveUnifiedGuidelines: (content: string) => Promise<void>;
  onSaveTeamPrompt?: (teamId: TeamPromptId, content: string) => Promise<void>;
  onPickLocalFolder?: (title: string) => Promise<PickLocalFolderResult>;
  onSaveStorageVaults?: (
    updates: Array<{
      kind: StorageVaultKind;
      drive: StorageDriveKey;
      path: string | null;
    }>
  ) => Promise<void> | void;
  onPickReferenceStorageDir?: () => Promise<PickLocalFolderResult>;
  onClearReferenceStorageDir?: () => void;
  onChangeReferenceReportFormat?: (format: ReferenceDocumentFormat) => void;
  onChangeDefaultReportProject?: (projectId: string | null) => void;
  onRefreshProjectDiskFiles?: (projectId?: string) => Promise<void>;
  onReadProjectDiskFile?: (
    projectId: string,
    fileName: string
  ) => Promise<{ ok: boolean; content?: string; error?: string }>;
  onUpsertReferenceProject: (params: {
    id?: string;
    name: string;
    summary: string;
    storagePaths?: Partial<ProjectStoragePaths>;
    linkedWorkPlanIds?: string[];
  }) => Promise<ReferenceProject | null> | void;
  onDeleteReferenceProject: (projectId: string) => void;
  onUpsertReferenceDocument: (params: {
    projectId: string;
    docId?: string;
    title: string;
    format: ReferenceDocumentFormat;
    content: string;
  }) => Promise<void> | void;
  onDeleteReferenceDocument: (projectId: string, docId: string) => void;
  onLinkWorkPlanToProject?: (
    projectId: string,
    planId: string
  ) => Promise<void> | void;
  onUnlinkWorkPlanFromProject?: (
    projectId: string,
    planId: string
  ) => Promise<void> | void;
  onCreateAndLinkWorkPlan?: (params: {
    projectId: string;
    title: string;
    content: string;
  }) => Promise<WorkPlanRecord | null>;
  onOpenWorkPlanModal?: (planId: string) => void;
  onUpdateAgentDetailedConfig: (params: {
    agentId: AIServiceId;
    name?: string;
    department?: DepartmentId;
    rank?: Rank;
    responsibilities?: string[];
    hasCommandAuthority?: boolean;
    settings?: Partial<AgentDetailedSettings>;
    personalGuideline?: Partial<AgentPersonalGuideline>;
  }) => void;
  onSetCentralLead: (agentId: AIServiceId) => void;
  onUpdateGeneralTeamPolicy: (partial: Partial<GeneralTeamPolicy>) => void;
  onAcquireCodingLock: (
    agentId: AIServiceId
  ) => Promise<{ ok: boolean; reason?: string }>;
  onReleaseCodingLock: () => void;
}

const SETTINGS_TABS: ReadonlyArray<{
  id: ControlCenterSettingsTab;
  label: string;
  icon: typeof Activity;
}> = [
  { id: 'connections', label: 'AI 연동 관리', icon: Activity },
  { id: 'notifications', label: '알림 관리 (모바일/PC)', icon: Bell },
  { id: 'quota', label: '직원 한도 관리', icon: Gauge },
  { id: 'guidelines', label: '프롬프트 관리', icon: BookMarked },
  { id: 'library', label: '통합 자료실', icon: FolderOpen },
];

const TEAM_PROMPT_EDITORS: ReadonlyArray<{
  id: TeamPromptId;
  title: string;
  badge: string;
  badgeClassName: string;
  description: string;
  placeholder: string;
}> = [
  {
    id: 'general',
    title: '일반 프롬프트',
    badge: '일반 · 성격부여',
    badgeClassName: 'border-sky-400/40 bg-sky-500/12 text-sky-200',
    description:
      '1번 일반 에이전트 채팅방 공통 프롬프트입니다. (허용 권한 고정: 이미지 생성 · 검색 · D드라이브 · Google Drive / 코딩·터미널 불가)',
    placeholder: '일반팀 공통 프롬프트 내용을 입력하세요...',
  },
  {
    id: 'coding',
    title: '개발 프롬프트',
    badge: '개발 · 전체허용',
    badgeClassName: 'border-emerald-400/40 bg-emerald-500/12 text-emerald-200',
    description:
      '2번 개발 · 작업방 공통 프롬프트입니다. (허용 권한 고정: 파일 수정 · 터미널/CLI · GitHub 워크플로우 등 전체 허용)',
    placeholder: '개발팀 공통 프롬프트 내용을 입력하세요...',
  },
];

export const ControlCenterSettingsModal = memo(
  function ControlCenterSettingsModal({
    isOpen,
    initialTab = 'connections',
    agents,
    runtimeInfo,
    probing,
    unifiedGuidelines,
    teamPrompts,
    storageVaults,
    workPlans = [],
    referenceLibrary,
    referenceStorageDir = null,
    referenceReportFormat = 'md',
    defaultReportProjectId = null,
    isDesktopStorageAvailable = false,
    agentSettingsById,
    personalGuidelinesById,
    generalTeamPolicy,
    codingTeamLock,
    usageLimits,
    usageActionPendingById,
    usageActionErrorById,
    onRefreshUsageLimits,
    onStartUsageAutoRefresh,
    onStopUsageAutoRefresh,
    onCheckUsageNow,
    onTabChange,
    onClose,
    onRefreshProbe,
    selectedModelsByAgent,
    onSelectAgentModel,
    onOpenHandoffVerifyModal,
    onSaveUnifiedGuidelines,
    onSaveTeamPrompt,
    onPickLocalFolder,
    onSaveStorageVaults,
    onPickReferenceStorageDir,
    onClearReferenceStorageDir,
    onChangeReferenceReportFormat,
    onChangeDefaultReportProject,
    onRefreshProjectDiskFiles,
    onReadProjectDiskFile,
    onUpsertReferenceProject,
    onDeleteReferenceProject,
    onUpsertReferenceDocument,
    onDeleteReferenceDocument,
    onLinkWorkPlanToProject,
    onUnlinkWorkPlanFromProject,
    onCreateAndLinkWorkPlan,
    onOpenWorkPlanModal,
    onUpdateAgentDetailedConfig,
    onSetCentralLead,
    onUpdateGeneralTeamPolicy,
    onAcquireCodingLock,
    onReleaseCodingLock,
    workspaceRepoLinks,
    onSaveWorkspaceRepoLinks,
  }: ControlCenterSettingsModalProps) {
    const [activeTab, setActiveTab] =
      useState<ControlCenterSettingsTab>(initialTab);
    const [repoLinksDraft, setRepoLinksDraft] = useState({
      diaryPrivateUrl: workspaceRepoLinks?.diaryPrivateUrl ?? '',
      loveyDoveyTalkPublicUrl: workspaceRepoLinks?.loveyDoveyTalkPublicUrl ?? '',
      cyberFriendsPublicUrl: workspaceRepoLinks?.cyberFriendsPublicUrl ?? '',
    });
    const [repoLinksSaved, setRepoLinksSaved] = useState(false);

    useEffect(() => {
      setRepoLinksDraft({
        diaryPrivateUrl: workspaceRepoLinks?.diaryPrivateUrl ?? '',
        loveyDoveyTalkPublicUrl: workspaceRepoLinks?.loveyDoveyTalkPublicUrl ?? '',
        cyberFriendsPublicUrl: workspaceRepoLinks?.cyberFriendsPublicUrl ?? '',
      });
    }, [workspaceRepoLinks]);
    const [feedback, setFeedback] = useState<string | null>(null);
    const [savingPrompt, setSavingPrompt] = useState(false);

    // Team prompts local drafts
    const currentTeamPrompts = useMemo(
      () => hydrateTeamPromptsMap(teamPrompts),
      [teamPrompts]
    );
    const [teamPromptDrafts, setTeamPromptDrafts] = useState<
      Record<TeamPromptId, string>
    >(() => ({
      general: currentTeamPrompts.general.content,
      coding: currentTeamPrompts.coding.content,
      unified: currentTeamPrompts.unified.content,
    }));

    // Per-Agent Detailed Settings & Personal Guideline draft
    const [selectedAgentId, setSelectedAgentId] = useState<AIServiceId>(
      agents[0]?.id ?? 'gpt'
    );
    const selectedAgent = useMemo(
      () => agents.find((a) => a.id === selectedAgentId) ?? agents[0],
      [agents, selectedAgentId]
    );
    const [agentNameDraft, setAgentNameDraft] = useState('');
    const [agentDeptDraft, setAgentDeptDraft] =
      useState<DepartmentId>('general_chat');
    const [agentRankDraft, setAgentRankDraft] =
      useState<Exclude<Rank, '신입'>>('팀장');
    const [agentCommandAuthDraft, setAgentCommandAuthDraft] = useState(false);
    const [agentRespDraft, setAgentRespDraft] = useState('');
    const [workPermDraft, setWorkPermDraft] = useState<AgentWorkPermissions>(() =>
      createDefaultAgentDetailedSettings({ id: 'gpt', department: 'general_chat' })
        .workPermissions
    );
    const [extAccessDraft, setExtAccessDraft] =
      useState<AgentExternalAccessPermissions>(() =>
        createDefaultAgentDetailedSettings({
          id: 'gpt',
          department: 'general_chat',
        }).externalAccess
      );
    const [personalAssignedDraft, setPersonalAssignedDraft] = useState('');
    const [personalRoleDraft, setPersonalRoleDraft] = useState('');
    const [personalRulesDraft, setPersonalRulesDraft] = useState('');

    const renderLiveUsage = (agentId: AIServiceId) => {
      const limit = usageLimits?.[agentId];
      if (!limit?.supported) return null;
      const pending = Boolean(usageActionPendingById?.[agentId]);
      const actionError = usageActionErrorById?.[agentId];
      const isRunning = limit.schedulerStatus === 'running';
      const canCheckNow = agentId === 'claude' || agentId === 'antigravity';
      const windows = [
        { key: 'short', label: '5시간', value: limit.data?.shortTerm ?? null },
        { key: 'weekly', label: '주간', value: limit.data?.weekly ?? null },
      ].filter((w) => w.value !== null);
      const lastSuccess = limit.data?.lastSuccessAtKST;
      const gaugeTone = (remaining: number) =>
        remaining <= 15 ? 'bg-rose-400' : remaining <= 35 ? 'bg-amber-400' : 'bg-cyan-400';

      return (
        <div className="rounded-lg border border-cyan-400/25 bg-[#0e0a1d] p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-cyan-100">남은 한도</span>
            <div className="flex items-center gap-1.5">
              {canCheckNow && (
                <button
                  type="button"
                  onClick={() => onCheckUsageNow?.(agentId)}
                  disabled={pending}
                  title={
                    agentId === 'antigravity'
                      ? 'Antigravity CLI(agy usage)로 토큰 소모 없이 현재 한도를 확인합니다'
                      : 'Haiku로 짧게 1회 호출해 현재 한도를 확인합니다 (약 1천 토큰)'
                  }
                  className="rounded-md border border-cyan-400/40 bg-cyan-500/15 px-2 py-1 text-[10.5px] font-semibold text-cyan-200 hover:bg-cyan-500/25 cursor-pointer disabled:opacity-40"
                >
                  {pending ? '확인 중…' : '지금 확인'}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  isRunning
                    ? onStopUsageAutoRefresh?.(agentId)
                    : onStartUsageAutoRefresh?.(agentId, limit.intervalMinutes)
                }
                disabled={pending}
                className={`rounded-md border px-2 py-1 text-[10.5px] font-semibold cursor-pointer disabled:opacity-40 ${
                  isRunning
                    ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                    : 'border-slate-500/45 bg-slate-700/30 text-slate-200 hover:bg-slate-700/50'
                }`}
              >
                {isRunning
                  ? `자동 확인 끄기 (${limit.intervalMinutes}분)`
                  : `자동 확인 켜기 (${limit.intervalMinutes}분)`}
              </button>
            </div>
          </div>

          {windows.length > 0 ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {windows.map((w) => {
                const remaining = Math.min(100, Math.max(0, w.value!.remainingPercent));
                return (
                  <div key={w.key} className="space-y-1">
                    <div className="flex items-center justify-between text-[10.5px] text-slate-300">
                      <span>{w.label} 잔여</span>
                      <span className="font-mono tabular-nums text-white">{remaining}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all ${gaugeTone(remaining)}`}
                        style={{ width: `${remaining}%` }}
                      />
                    </div>
                    {w.value!.resetsAtKST && (
                      <div className="text-[10px] text-slate-500">
                        초기화 {w.value!.resetsAtKST.slice(5, 16)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[10.5px] text-slate-400">
              {canCheckNow
                ? '아직 기록이 없어요. Claude가 작업하거나 "지금 확인"을 누르면 표시돼요.'
                : '한도 데이터 대기 중'}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
            {lastSuccess && <span>마지막 확인 {lastSuccess.slice(5, 16)}</span>}
            {limit.isStale && (
              <span className="rounded border border-amber-400/45 bg-amber-500/15 px-1 font-semibold text-amber-200">
                오래된 값
              </span>
            )}
            {limit.data?.success === false && (
              <span className="text-rose-300">{limit.data.lastError ?? '한도 조회 오류'}</span>
            )}
            {actionError && <span className="text-rose-300">{actionError}</span>}
          </div>
        </div>
      );
    };

    // Sync initial tab when modal opens
    useEffect(() => {
      if (isOpen) {
        setActiveTab(initialTab);
        setFeedback(null);
      }
    }, [isOpen, initialTab]);



    // Sync each team prompt draft independently so saving one preserves unsaved edits in others
    useEffect(() => {
      if (!isOpen) return;
      setTeamPromptDrafts((prev) => ({
        ...prev,
        general: currentTeamPrompts.general.content,
      }));
    }, [isOpen, currentTeamPrompts.general.content]);

    useEffect(() => {
      if (!isOpen) return;
      setTeamPromptDrafts((prev) => ({
        ...prev,
        coding: currentTeamPrompts.coding.content,
      }));
    }, [isOpen, currentTeamPrompts.coding.content]);

    useEffect(() => {
      if (!isOpen) return;
      setTeamPromptDrafts((prev) => ({
        ...prev,
        unified: currentTeamPrompts.unified.content,
      }));
    }, [isOpen, currentTeamPrompts.unified.content]);

    // Sync selected agent form drafts whenever selected agent changes
    useEffect(() => {
      if (!isOpen || !selectedAgent) return;
      const savedSettings =
        agentSettingsById?.[selectedAgent.id] ??
        createDefaultAgentDetailedSettings(selectedAgent);
      const savedPersonal =
        personalGuidelinesById?.[selectedAgent.id] ??
        createDefaultPersonalGuideline(selectedAgent);
      const normalizedRank = normalizeRank(selectedAgent.rank);

      setAgentNameDraft(selectedAgent.name);
      setAgentDeptDraft(selectedAgent.department);
      setAgentRankDraft(normalizedRank);
      setAgentCommandAuthDraft(
        resolveCommandAuthority({
          rank: normalizedRank,
          hasCommandAuthority: selectedAgent.hasCommandAuthority,
        })
      );
      setAgentRespDraft(selectedAgent.responsibilities.join(', '));
      setWorkPermDraft({ ...savedSettings.workPermissions });
      setExtAccessDraft({ ...savedSettings.externalAccess });
      setPersonalAssignedDraft(savedPersonal.assignedWork);
      setPersonalRoleDraft(savedPersonal.personalRole);
      setPersonalRulesDraft(savedPersonal.workRules);
    }, [isOpen, selectedAgent, agentSettingsById, personalGuidelinesById]);

    useEffect(() => {
      if (!isOpen) return;
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    const [agentCallBudgets, setAgentCallBudgets] = useState<AgentCallBudgetMap>(
      () => readAgentCallBudgets()
    );

    const referenceIndex = useMemo(
      () => buildReferenceIndexCatalog(referenceLibrary),
      [referenceLibrary]
    );

    const codingAgents = useMemo(
      () =>
        agents.filter(
          (a) =>
            a.department === 'development' ||
            a.department === 'shared_support' ||
            a.jobTrack === 'multi'
        ),
      [agents]
    );

    const currentGeneralPolicy =
      generalTeamPolicy ?? createDefaultGeneralTeamPolicy();
    const currentCodingLock = codingTeamLock ?? createDefaultCodingTeamLock();

    const [notifLoading, setNotifLoading] = useState(false);
    const [notifSaving, setNotifSaving] = useState(false);
    const [notifTesting, setNotifTesting] = useState<'windows' | 'telegram' | 'gotify' | null>(null);
    const [winEnabled, setWinEnabled] = useState(true);
    const [winSound, setWinSound] = useState(true);
    const [tgEnabled, setTgEnabled] = useState(false);
    const [tgToken, setTgToken] = useState('');
    const [tgChatId, setTgChatId] = useState('');
    const [gotifyEnabled, setGotifyEnabled] = useState(false);
    const [gotifyUrl, setGotifyUrl] = useState('');
    const [gotifyToken, setGotifyToken] = useState('');
    const [notifLogs, setNotifLogs] = useState<Array<{ id: string; channel: string; title: string; ok: boolean; sentAt: string; errorMessage?: string }>>([]);

    useEffect(() => {
      if (isOpen && activeTab === 'notifications') {
        setNotifLoading(true);
        fetch('/api/control-center/notifications/settings')
          .then((r) => r.json())
          .then((data) => {
            if (data?.settings) {
              const s = data.settings;
              setWinEnabled(Boolean(s.windows?.enabled));
              setWinSound(Boolean(s.windows?.soundEnabled));
              setTgEnabled(Boolean(s.telegram?.enabled));
              setTgToken(s.telegram?.botToken || '');
              setTgChatId(s.telegram?.chatId || '');
              setGotifyEnabled(Boolean(s.gotify?.enabled));
              setGotifyUrl(s.gotify?.serverUrl || '');
              setGotifyToken(s.gotify?.appToken || '');
            }
            if (Array.isArray(data?.logs)) {
              setNotifLogs(data.logs);
            }
          })
          .catch(() => {})
          .finally(() => setNotifLoading(false));
      }
    }, [isOpen, activeTab]);

    if (!isOpen) return null;

    const handleSaveTeamPromptClick = async (teamId: TeamPromptId) => {
      if (!onSaveTeamPrompt) return;
      const label =
        TEAM_PROMPT_EDITORS.find((item) => item.id === teamId)?.title ??
        teamId;
      setSavingPrompt(true);
      try {
        await onSaveTeamPrompt(teamId, teamPromptDrafts[teamId]);
        setFeedback(`${label}가 저장되었습니다.`);
      } catch (error) {
        setFeedback('저장 실패: ' + (error instanceof Error ? error.message : String(error)));
      } finally {
        setSavingPrompt(false);
      }
    };
    const handleSaveAgentSettings = (e: React.FormEvent) => {
      e.preventDefault();
      if (!selectedAgent) return;
      const canAuth = canRankHoldCommandAuthority(agentRankDraft);
      onUpdateAgentDetailedConfig({
        agentId: selectedAgent.id,
        name: agentNameDraft.trim() || selectedAgent.name,
        department: agentDeptDraft,
        rank: agentRankDraft,
        hasCommandAuthority: canAuth ? agentCommandAuthDraft : false,
        responsibilities: agentRespDraft
          .split(/[\n,]/)
          .map((s) => s.trim())
          .filter(Boolean),
        settings: {
          workPermissions: workPermDraft,
          externalAccess: extAccessDraft,
        },
        personalGuideline: {
          assignedWork: personalAssignedDraft,
          personalRole: personalRoleDraft,
          workRules: personalRulesDraft,
        },
      });
      setFeedback(
        `${agentNameDraft.trim() || selectedAgent.name} 직원 세부 설정 및 개인 지침서를 저장했습니다.`
      );
    };

    const handleSaveNotificationSettings = async () => {
      setNotifSaving(true);
      try {
        const res = await fetch('/api/control-center/notifications/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            windows: { enabled: winEnabled, soundEnabled: winSound },
            telegram: { enabled: tgEnabled, botToken: tgToken, chatId: tgChatId },
            gotify: { enabled: gotifyEnabled, serverUrl: gotifyUrl, appToken: gotifyToken },
          }),
        });
        const json = await res.json();
        if (json.ok) {
          setFeedback('알림 환경설정(Windows, Telegram, Gotify)이 안전하게 저장되었습니다.');
        } else {
          setFeedback(json.error || '알림 설정 저장 실패');
        }
      } catch (err: unknown) {
        setFeedback(err instanceof Error ? err.message : '알림 설정 저장 중 오류가 발생했습니다.');
      } finally {
        setNotifSaving(false);
      }
    };

    const handleTestNotification = async (channel: 'windows' | 'telegram' | 'gotify') => {
      setNotifTesting(channel);
      try {
        const res = await fetch('/api/control-center/notifications/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ channel }),
        });
        const json = await res.json();
        if (json.ok) {
          setFeedback(`${channel.toUpperCase()} 테스트 알림 발송 성공! 기기를 확인해 주세요.`);
        } else {
          const detail = json.results?.find((r: { errorMessage?: string }) => r.errorMessage)?.errorMessage;
          setFeedback(`${channel.toUpperCase()} 발송 실패: ${detail || json.error || '오류'}`);
        }
        // Refresh logs
        fetch('/api/control-center/notifications/settings')
          .then((r) => r.json())
          .then((data) => {
            if (Array.isArray(data?.logs)) setNotifLogs(data.logs);
          })
          .catch(() => {});
      } catch (err: unknown) {
        setFeedback(err instanceof Error ? err.message : '테스트 발송 오류');
      } finally {
        setNotifTesting(null);
      }
    };

    const handleAcquireLockClick = async (agentId: AIServiceId) => {
      const result = await onAcquireCodingLock(agentId);
      if (!result.ok) {
        setFeedback(result.reason ?? '코딩팀 작업 잠금을 획득할 수 없습니다.');
      } else {
        const agent = agents.find((a) => a.id === agentId);
        setFeedback(
          `코딩팀 현재 작업 담당자를 [${agent?.name ?? agentId}]로 설정했습니다.`
        );
      }
    };

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#06040e]/85 p-3 sm:p-4"
        role="presentation"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="중앙통제실 독립 환경설정"
          className="flex h-[88vh] max-h-[780px] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-purple-400/45 bg-[#130e24] text-[#ede9fe] shadow-[0_16px_48px_rgba(0,0,0,0.72)]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Top Modal Header */}
          <div className="flex items-center justify-between gap-3 border-b border-purple-400/25 bg-[#1b1433] px-4 py-2.5 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <SlidersHorizontal className="h-4 w-4 shrink-0 text-purple-300" />
              <h2 className="truncate text-sm font-bold text-purple-50">
                중앙통제실 환경설정
              </h2>
              <span className="hidden sm:inline-block rounded border border-purple-400/30 bg-purple-500/15 px-1.5 py-0.5 text-[10px] text-purple-200">
                중앙통제실 전용 · 메인 OS 설정 분리
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="중앙통제실 환경설정 닫기"
              className="rounded-md border border-purple-400/30 p-1 text-slate-300 hover:border-purple-400/60 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Responsive Body: Left Navigation Tabs + Right Content */}
          <div className="flex flex-1 min-h-0 flex-col md:flex-row overflow-hidden">
            {/* Tab Navigation */}
            <nav
              aria-label="중앙통제실 설정 메뉴"
              className="flex shrink-0 gap-1 overflow-x-auto border-b border-purple-400/20 bg-[#16102b] p-2 md:w-52 md:flex-col md:overflow-y-auto md:border-b-0 md:border-r"
            >
              {SETTINGS_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id);
                      setFeedback(null);
                      onTabChange?.(tab.id);
                    }}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[11.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'border-purple-400/75 bg-purple-600/30 text-white'
                        : 'border-transparent bg-transparent text-slate-300 hover:border-purple-400/25 hover:bg-[#1f173b] hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 text-purple-300" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Tab Content Area */}
            <div className="cc-scroll flex-1 min-w-0 min-h-0 p-4 space-y-4">
              {feedback && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-400/40 bg-emerald-500/12 px-3 py-2 text-xs text-emerald-200">
                  <span>{feedback}</span>
                  <button
                    type="button"
                    onClick={() => setFeedback(null)}
                    className="text-[11px] text-emerald-200/80 hover:text-white cursor-pointer"
                  >
                    닫기
                  </button>
                </div>
              )}

              {/* 4-1. AI 연동 관리 */}
              {activeTab === 'connections' && (
                <div className="space-y-4">
                  <AiKeyManagementCard onChanged={onRefreshProbe} />

                  <ConnectorDiagnosticsPanel
                    agents={agents}
                    runtimeInfo={runtimeInfo}
                    probing={probing}
                    onRefreshProbe={onRefreshProbe}
                    selectedModelsByAgent={selectedModelsByAgent}
                    onSelectAgentModel={onSelectAgentModel}
                  />

                  <div className="rounded-xl border border-purple-400/25 bg-[#17122d] p-3.5 text-xs space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-purple-100">
                          작업 저장소 링크 설정
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          업무 지시 시 작업 대상을 모를 때 AI가 아래 저장소 링크를 참고합니다.
                        </p>
                      </div>
                      {onSaveWorkspaceRepoLinks && (
                        <button
                          type="button"
                          onClick={async () => {
                            await onSaveWorkspaceRepoLinks({
                              diaryPrivateUrl: repoLinksDraft.diaryPrivateUrl.trim(),
                              loveyDoveyTalkPublicUrl: repoLinksDraft.loveyDoveyTalkPublicUrl.trim(),
                              cyberFriendsPublicUrl: repoLinksDraft.cyberFriendsPublicUrl.trim(),
                            });
                            setRepoLinksSaved(true);
                            setTimeout(() => setRepoLinksSaved(false), 2000);
                          }}
                          className="rounded-md border border-emerald-400/50 bg-emerald-600/75 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer shrink-0"
                        >
                          {repoLinksSaved ? '저장됨 ✓' : '저장소 링크 저장'}
                        </button>
                      )}
                    </div>

                    <div className="grid gap-2.5">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-medium text-purple-200">
                          다이어리 (비공개)
                        </span>
                        <input
                          type="url"
                          value={repoLinksDraft.diaryPrivateUrl}
                          onChange={(e) =>
                            setRepoLinksDraft((prev) => ({
                              ...prev,
                              diaryPrivateUrl: e.target.value,
                            }))
                          }
                          placeholder="https://github.com/..."
                          className="w-full rounded-md border border-purple-400/30 bg-[#0c091a] px-2.5 py-1.5 text-[11.5px] text-slate-100 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[11px] font-medium text-purple-200">
                          러비러비톡 (공개)
                        </span>
                        <input
                          type="url"
                          value={repoLinksDraft.loveyDoveyTalkPublicUrl}
                          onChange={(e) =>
                            setRepoLinksDraft((prev) => ({
                              ...prev,
                              loveyDoveyTalkPublicUrl: e.target.value,
                            }))
                          }
                          placeholder="https://github.com/..."
                          className="w-full rounded-md border border-purple-400/30 bg-[#0c091a] px-2.5 py-1.5 text-[11.5px] text-slate-100 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[11px] font-medium text-purple-200">
                          사이버친구들 (공개)
                        </span>
                        <input
                          type="url"
                          value={repoLinksDraft.cyberFriendsPublicUrl}
                          onChange={(e) =>
                            setRepoLinksDraft((prev) => ({
                              ...prev,
                              cyberFriendsPublicUrl: e.target.value,
                            }))
                          }
                          placeholder="https://github.com/zcx80279-collab/Cyber-Rabbit-and-His-Exciting-Friends"
                          className="w-full rounded-md border border-purple-400/30 bg-[#0c091a] px-2.5 py-1.5 text-[11.5px] text-slate-100 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-400/25 bg-[#17122d] p-3 text-xs">
                    <div>
                      <div className="font-semibold text-purple-100">
                        AI 간 메시지 전달 진단 (기존 검증 도구)
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        기존 왼쪽 하단 도구에서 이동된 AI 간 공통 메시지 규격 전달 검증 기능입니다.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenHandoffVerifyModal();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/45 bg-purple-600/25 px-3 py-1.5 text-xs font-semibold text-purple-100 hover:bg-purple-600/40 cursor-pointer"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                      <span>AI 간 전달 검증 열기</span>
                    </button>
                  </div>
                </div>
              )}

              {/* 4-1-2. 알림 관리 (모바일/PC) */}
              {activeTab === 'notifications' && (
                <section className="space-y-4">
                  <div className="border-b border-purple-400/20 pb-2.5">
                    <h3 className="text-sm font-semibold text-purple-100 flex items-center gap-2">
                      <Bell className="h-4 w-4 text-purple-300" />
                      <span>알림 관리 환경설정 (Windows · Telegram · Gotify)</span>
                    </h3>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                      작업계획서 승인 요청, 업무 인계, 전체 업무 완료 등 주요 이벤트를 Windows 알림 및 휴대폰(Telegram / Gotify)으로 수신합니다.
                    </p>
                  </div>

                  {notifLoading ? (
                    <div className="py-8 text-center text-xs text-purple-300">알림 설정을 불러오는 중...</div>
                  ) : (
                    <div className="space-y-4">
                      {/* 3단계 중요도 시스템 상태 알림 테스트 카드 */}
                      <div className="rounded-xl border border-cyan-400/30 bg-[#0c1624] p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="font-bold text-xs text-cyan-200">전역 시스템 상태 3단계 중요도 알림 UI</div>
                            <div className="text-[10px] text-slate-300">OS 업데이트 진행, 동기화 대기 등 3단계 상태를 테스트하세요.</div>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => emitSystemStateNotification('1단계: 일반 시스템 상태 및 데이터 동기화 완료', 1)}
                            className="rounded border border-cyan-400/40 bg-cyan-500/20 px-2.5 py-2 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-500/30 transition-colors"
                          >
                            1단계 일반 (안내)
                          </button>
                          <button
                            type="button"
                            onClick={() => emitSystemStateNotification('2단계: 네트워크 동기화 대기 중 (재시도 대기)', 2)}
                            className="rounded border border-amber-400/40 bg-amber-500/20 px-2.5 py-2 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/30 transition-colors"
                          >
                            2단계 경고 (동기화 대기)
                          </button>
                          <button
                            type="button"
                            onClick={() => emitSystemStateNotification('3단계: 사이버토끼 OS 핵심 업데이트 패치 진행 중 (v4.2.0)', 3)}
                            className="rounded border border-rose-400/40 bg-rose-500/20 px-2.5 py-2 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/30 transition-colors animate-pulse"
                          >
                            3단계 중요 (OS 업데이트)
                          </button>
                        </div>
                      </div>

                      {/* Windows Notification Card */}
                      <div className="rounded-xl border border-purple-400/25 bg-[#120d24] p-3.5 space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="font-semibold text-xs text-purple-100">Windows PC 알림</div>
                          <button
                            type="button"
                            onClick={() => handleTestNotification('windows')}
                            disabled={notifTesting === 'windows' || !winEnabled}
                            className="rounded border border-purple-400/40 bg-purple-500/20 px-2.5 py-1 text-[10.5px] font-medium text-purple-200 hover:bg-purple-500/30 disabled:opacity-40"
                          >
                            {notifTesting === 'windows' ? '발송 중...' : 'PC 테스트 알림'}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-4 text-xs">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={winEnabled}
                              onChange={(e) => setWinEnabled(e.target.checked)}
                              className="accent-purple-500"
                            />
                            <span>Windows 알림 활성화</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={winSound}
                              onChange={(e) => setWinSound(e.target.checked)}
                              className="accent-purple-500"
                            />
                            <span>알림 소리 재생</span>
                          </label>
                        </div>
                      </div>

                      {/* Telegram Notification Card */}
                      <div className="rounded-xl border border-purple-400/25 bg-[#120d24] p-3.5 space-y-3">
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="font-semibold text-xs text-purple-100">Telegram 모바일 알림 (휴대폰 전용)</div>
                            <div className="text-[10px] text-slate-400">승인 요청, 업무 인계, 최종 검수 알림 수신</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleTestNotification('telegram')}
                            disabled={notifTesting === 'telegram' || !tgEnabled}
                            className="rounded border border-cyan-400/40 bg-cyan-500/20 px-2.5 py-1 text-[10.5px] font-medium text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-40"
                          >
                            {notifTesting === 'telegram' ? '전송 중...' : '휴대폰 텔레그램 테스트'}
                          </button>
                        </div>
                        <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={tgEnabled}
                            onChange={(e) => setTgEnabled(e.target.checked)}
                            className="accent-purple-500"
                          />
                          <span>Telegram 알림 활성화</span>
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                          <label className="space-y-1 block">
                            <span className="text-[10.5px] text-slate-400">Bot Token (예: 123456789:ABC...)</span>
                            <input
                              type="password"
                              value={tgToken}
                              onChange={(e) => setTgToken(e.target.value)}
                              placeholder="기존 토큰 보존됨 (변경 시 입력)"
                              className="w-full rounded border border-purple-400/30 bg-[#0c0819] px-2 py-1.5 text-xs text-white"
                            />
                          </label>
                          <label className="space-y-1 block">
                            <span className="text-[10.5px] text-slate-400">Chat ID (숫자)</span>
                            <input
                              type="text"
                              value={tgChatId}
                              onChange={(e) => setTgChatId(e.target.value)}
                              placeholder="예: 123456789"
                              className="w-full rounded border border-purple-400/30 bg-[#0c0819] px-2 py-1.5 text-xs text-white"
                            />
                          </label>
                        </div>
                      </div>

                      {/* Gotify Notification Card */}
                      <div className="rounded-xl border border-purple-400/25 bg-[#120d24] p-3.5 space-y-3">
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="font-semibold text-xs text-purple-100">Gotify 내부 시스템 알림</div>
                            <div className="text-[10px] text-slate-400">완료, 백업 실패, 시스템 오류 알림 수신</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleTestNotification('gotify')}
                            disabled={notifTesting === 'gotify' || !gotifyEnabled}
                            className="rounded border border-indigo-400/40 bg-indigo-500/20 px-2.5 py-1 text-[10.5px] font-medium text-indigo-200 hover:bg-indigo-500/30 disabled:opacity-40"
                          >
                            {notifTesting === 'gotify' ? '전송 중...' : 'Gotify 테스트'}
                          </button>
                        </div>
                        <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={gotifyEnabled}
                            onChange={(e) => setGotifyEnabled(e.target.checked)}
                            className="accent-purple-500"
                          />
                          <span>Gotify 알림 활성화</span>
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                          <label className="space-y-1 block">
                            <span className="text-[10.5px] text-slate-400">Gotify Server URL</span>
                            <input
                              type="text"
                              value={gotifyUrl}
                              onChange={(e) => setGotifyUrl(e.target.value)}
                              placeholder="https://gotify.example.com"
                              className="w-full rounded border border-purple-400/30 bg-[#0c0819] px-2 py-1.5 text-xs text-white"
                            />
                          </label>
                          <label className="space-y-1 block">
                            <span className="text-[10.5px] text-slate-400">App Token</span>
                            <input
                              type="password"
                              value={gotifyToken}
                              onChange={(e) => setGotifyToken(e.target.value)}
                              placeholder="기존 토큰 보존됨 (변경 시 입력)"
                              className="w-full rounded border border-purple-400/30 bg-[#0c0819] px-2 py-1.5 text-xs text-white"
                            />
                          </label>
                        </div>
                      </div>

                      {/* Save Button */}
                      <div className="flex justify-end pt-2">
                        <button
                          type="button"
                          onClick={handleSaveNotificationSettings}
                          disabled={notifSaving}
                          className="flex items-center gap-1.5 rounded-lg border border-purple-400/50 bg-purple-600/30 px-4 py-2 text-xs font-semibold text-purple-100 hover:bg-purple-600/45 cursor-pointer disabled:opacity-40"
                        >
                          <Save className="h-3.5 w-3.5" />
                          <span>{notifSaving ? '저장 중...' : '알림 환경설정 저장'}</span>
                        </button>
                      </div>

                      {/* Notification History Log */}
                      {notifLogs.length > 0 && (
                        <div className="rounded-xl border border-purple-400/20 bg-[#100b20] p-3 text-xs space-y-2">
                          <div className="font-semibold text-[11px] text-slate-300">최근 알림 발송 기록 (최대 10건)</div>
                          <div className="space-y-1 max-h-36 overflow-y-auto font-mono text-[10px]">
                            {notifLogs.slice(0, 10).map((l) => (
                              <div key={l.id} className="flex items-center justify-between border-b border-purple-400/10 py-0.5">
                                <span className={l.ok ? 'text-emerald-300' : 'text-rose-300'}>
                                  [{l.channel.toUpperCase()}] {l.title} {l.ok ? '✓' : `✗ (${l.errorMessage})`}
                                </span>
                                <span className="text-slate-500">{l.sentAt.slice(11, 19)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* 4-2. 직원 한도 관리 (자동 갱신 + 유료 사원) */}

              {activeTab === 'quota' && (
                <section className="space-y-4">
                  <div className="border-b border-purple-400/20 pb-2.5">
                    <h3 className="text-sm font-semibold text-purple-100">
                      AI별 한도 페이지 바로가기 · 자동 퇴근 설정
                    </h3>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                      각 AI 공식 한도 확인 페이지로 바로 이동합니다. Claude와 Antigravity(Gemini 계열)는 남은 한도(5시간·주간)를 이 탭에서 바로 볼 수 있으며, 이 탭이 열려 있을 때만 갱신합니다.
                      직원별 세션 호출 한도를 입력해 두면 90% 도달(10% 여유) 또는 실제 한도 초과(429) 시 자동으로 작업보고서를 작성하고 퇴근 처리합니다.
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    {agents.map((agent) => {
                      const quotaPage = getOfficialQuotaPageInfo(
                        agent.id,
                        agent.probe?.quota.officialQuotaPageUrl
                      );
                      const callCount = agent.probe?.quota.sessionCallCount ?? 0;
                      const maxCalls = agentCallBudgets[agent.id] ?? 0;
                      const threshold90 =
                        maxCalls > 0 ? Math.max(1, Math.ceil(maxCalls * 0.9)) : 0;

                      return (
                        <article
                          key={agent.id}
                          className="rounded-xl border border-purple-400/25 bg-[#161129] p-3.5 text-xs space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <img
                                src={AGENT_ICONS[agent.id]}
                                alt={`${agent.name} 아이콘`}
                                className="h-8 w-8 shrink-0 object-contain"
                                draggable={false}
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-white">{agent.name}</span>
                                  <span className="text-[10.5px] text-purple-300">{agent.rank}</span>
                                  <span className="rounded border border-slate-500/40 bg-slate-800/60 px-1.5 py-0.5 text-[10px] text-slate-200">
                                    {agent.workStatus}
                                  </span>
                                </div>
                                <p className="text-[10.5px] text-slate-400">
                                  현재 세션 호출: {callCount}회
                                  {maxCalls > 0
                                    ? ` · 90% 자동 보고서/퇴근 기준: ${threshold90}/${maxCalls}회`
                                    : ' · 자동 퇴근 한도 미설정 (429 에러 시에만 자동 보고서/퇴근)'}
                                </p>
                              </div>
                            </div>

                            <a
                              href={quotaPage.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 text-[11px] font-semibold text-cyan-200 hover:border-cyan-300 hover:bg-cyan-500/25 transition-colors"
                            >
                              {quotaPage.label} ↗
                            </a>
                          </div>

                          {renderLiveUsage(agent.id)}

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-purple-400/15 pt-2">
                            <label
                              htmlFor={`budget-${agent.id}`}
                              className="text-[11px] text-slate-300"
                            >
                              세션 호출 한도 (0 = 무제한, 90% 도달 시 자동 보고서 작성 후 퇴근)
                            </label>
                            <input
                              id={`budget-${agent.id}`}
                              type="number"
                              min={0}
                              max={9999}
                              step={5}
                              value={maxCalls}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                setAgentCallBudgets(writeAgentCallBudget(agent.id, val));
                              }}
                              className="w-24 rounded-lg border border-purple-400/35 bg-[#0f0b1f] px-2.5 py-1 text-right text-xs font-mono text-white focus:border-cyan-400 focus:outline-none"
                            />
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}

              {activeTab === 'guidelines' && (
                <section className="space-y-4 min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-purple-400/20 pb-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-purple-100">
                          프롬프트 관리
                        </h3>
                        <span className="inline-flex items-center gap-1 rounded border border-amber-400/40 bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
                          <Lock className="h-3 w-3" />
                          <span>관리자 전용 · 독립 편집 및 저장</span>
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-300">
                        중앙 프롬프트(기존 유지)와 일반팀·코딩팀·통합팀 프롬프트를
                        각각 독립적으로 입력·편집·저장합니다.
                      </p>
                    </div>
                  </div>

                  {/* 2~4. 일반팀 / 코딩팀 / 통합팀 프롬프트 (독립 입력·편집·저장) */}
                  {TEAM_PROMPT_EDITORS.map((editor) => {
                    const savedDoc = currentTeamPrompts[editor.id];
                    const draft = teamPromptDrafts[editor.id];
                    const isDirty = draft !== savedDoc.content;

                    return (
                      <div
                        key={editor.id}
                        className="rounded-xl border border-purple-400/25 bg-[#110d22] p-3.5 space-y-2.5 min-w-0"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-purple-400/15 pb-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-xs font-semibold text-purple-100">
                                {editor.title}
                              </h4>
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${editor.badgeClassName}`}
                              >
                                {editor.badge}
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] text-slate-400">
                              {editor.description}
                            </p>
                          </div>
                          <div className="shrink-0 text-right font-mono text-[10.5px] text-slate-400">
                            <div>버전 v{savedDoc.version}</div>
                            <div>
                              수정:{' '}
                              {savedDoc.version > 0
                                ? formatDateTimeCompact(savedDoc.updatedAt)
                                : '미저장'}
                            </div>
                          </div>
                        </div>

                        <textarea
                          aria-label={`${editor.title} 입력`}
                          rows={6}
                          value={draft}
                          onChange={(e) => {
                            const nextValue = e.target.value;
                            setTeamPromptDrafts((prev) => ({
                              ...prev,
                              [editor.id]: nextValue,
                            }));
                          }}
                          placeholder={editor.placeholder}
                          className="cc-scroll w-full min-h-[132px] max-h-[420px] resize-y overflow-y-auto rounded-lg border border-purple-400/30 bg-[#0e0a1c] p-3 text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                        />

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`text-[11px] ${
                              isDirty ? 'text-amber-200' : 'text-slate-400'
                            }`}
                          >
                            {draft.length.toLocaleString()}자 ·{' '}
                            {isDirty
                              ? '변경 사항이 있습니다. 저장 버튼을 눌러 반영하세요.'
                              : '저장된 최신 내용과 동일합니다.'}
                          </span>
                          <button
                            type="button"
                            disabled={!isDirty || !onSaveTeamPrompt || savingPrompt}
                            onClick={() => handleSaveTeamPromptClick(editor.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400 bg-purple-600/85 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-40 cursor-pointer shrink-0"
                          >
                            <Save className="h-3.5 w-3.5" />
                            <span>{editor.title} 저장</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </section>
              )}

              {/* 4-4. 통합 자료실 (보관소 관리 · 프로젝트 관리) */}
              {activeTab === 'library' && (
                <ReferenceLibrarySection
                  storageVaults={storageVaults}
                  referenceLibrary={referenceLibrary}
                  referenceIndex={referenceIndex}
                  workPlans={workPlans}
                  referenceStorageDir={referenceStorageDir}
                  referenceReportFormat={referenceReportFormat}
                  defaultReportProjectId={defaultReportProjectId}
                  isDesktopStorageAvailable={isDesktopStorageAvailable}
                  onFeedback={setFeedback}
                  onPickLocalFolder={onPickLocalFolder}
                  onSaveStorageVaults={onSaveStorageVaults}
                  onPickReferenceStorageDir={onPickReferenceStorageDir}
                  onClearReferenceStorageDir={onClearReferenceStorageDir}
                  onChangeReferenceReportFormat={onChangeReferenceReportFormat}
                  onChangeDefaultReportProject={onChangeDefaultReportProject}
                  onRefreshProjectDiskFiles={onRefreshProjectDiskFiles}
                  onReadProjectDiskFile={onReadProjectDiskFile}
                  onUpsertReferenceProject={onUpsertReferenceProject}
                  onDeleteReferenceProject={onDeleteReferenceProject}
                  onUpsertReferenceDocument={onUpsertReferenceDocument}
                  onDeleteReferenceDocument={onDeleteReferenceDocument}
                  onLinkWorkPlanToProject={onLinkWorkPlanToProject}
                  onUnlinkWorkPlanFromProject={onUnlinkWorkPlanFromProject}
                  onCreateAndLinkWorkPlan={onCreateAndLinkWorkPlan}
                  onOpenWorkPlanModal={onOpenWorkPlanModal}
                />
              )}

              {/* 4-5 & 4-6. 직원별 세부 설정 & 개인별 지침서 */}
              {activeTab === 'agent_settings' && selectedAgent && (
                <form onSubmit={handleSaveAgentSettings} className="space-y-4">
                  {/* Employee Selector Strip */}
                  <div className="flex flex-wrap items-center gap-1.5 border-b border-purple-400/20 pb-2.5">
                    {agents.map((agent) => {
                      const active = agent.id === selectedAgent.id;
                      return (
                        <button
                          key={agent.id}
                          type="button"
                          onClick={() => {
                            setSelectedAgentId(agent.id);
                            setFeedback(null);
                          }}
                          className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                            active
                              ? 'border-purple-400 bg-purple-600/30 text-white'
                              : 'border-purple-400/20 bg-[#141028] text-slate-300 hover:border-purple-400/45'
                          }`}
                        >
                          <img
                            src={AGENT_ICONS[agent.id]}
                            alt={`${agent.name} 아이콘`}
                            className="h-5 w-5 object-contain"
                            draggable={false}
                          />
                          <span>{agent.name}</span>
                          <span className="text-[10px] text-purple-300">
                            {normalizeRank(agent.rank)}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Basic Info */}
                  <div className="rounded-xl border border-purple-400/25 bg-[#110d22] p-3.5 space-y-3">
                    <div className="text-xs font-semibold text-purple-100">
                      기본 정보 및 명령권 (명령권은 일반 협업 권한과 별도 관리)
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                      <label className="block space-y-1">
                        <span className="text-[10.5px] text-slate-400">직원명</span>
                        <input
                          type="text"
                          value={agentNameDraft}
                          onChange={(e) => setAgentNameDraft(e.target.value)}
                          className="w-full rounded-md border border-purple-400/30 bg-[#0c0918] px-2.5 py-1.5 text-xs text-white focus:border-purple-400 focus:outline-none"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[10.5px] text-slate-400">
                          소속 팀
                        </span>
                        <select
                          value={agentDeptDraft}
                          onChange={(e) =>
                            setAgentDeptDraft(e.target.value as DepartmentId)
                          }
                          className="w-full rounded-md border border-purple-400/30 bg-[#0c0918] px-2 py-1.5 text-xs text-purple-100"
                        >
                          <option value="general_chat">일반팀</option>
                          <option value="development">코딩팀</option>
                          <option value="shared_support">통합팀 (멀티)</option>
                        </select>
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[10.5px] text-slate-400">직급</span>
                        <select
                          value={agentRankDraft}
                          onChange={(e) => {
                            const nextRank = e.target.value as Exclude<
                              Rank,
                              '신입'
                            >;
                            setAgentRankDraft(nextRank);
                            setAgentCommandAuthDraft(
                              canRankHoldCommandAuthority(nextRank)
                            );
                          }}
                          className="w-full rounded-md border border-purple-400/30 bg-[#0c0918] px-2 py-1.5 text-xs text-purple-100"
                        >
                          {AI_ASSIGNABLE_RANKS.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="space-y-1">
                        <span className="text-[10.5px] text-slate-400">
                          명령권 (부장 전용)
                        </span>
                        <label className="flex items-center gap-2 rounded-md border border-purple-400/20 bg-[#0c0918] px-2.5 py-1.5 text-xs">
                          <input
                            type="checkbox"
                            disabled={!canRankHoldCommandAuthority(agentRankDraft)}
                            checked={
                              canRankHoldCommandAuthority(agentRankDraft) &&
                              agentCommandAuthDraft
                            }
                            onChange={(e) =>
                              setAgentCommandAuthDraft(e.target.checked)
                            }
                            className="h-3.5 w-3.5 accent-purple-500"
                          />
                          <span className="text-[11px] text-slate-200">
                            {canRankHoldCommandAuthority(agentRankDraft)
                              ? '업무 배정·인수인계 명령권'
                              : '명령권 없음 (의견 제시 가능)'}
                          </span>
                        </label>
                      </div>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-[10.5px] text-slate-400">
                        담당 업무 (쉼표로 구분)
                      </span>
                      <input
                        type="text"
                        value={agentRespDraft}
                        onChange={(e) => setAgentRespDraft(e.target.value)}
                        className="w-full rounded-md border border-purple-400/30 bg-[#0c0918] px-2.5 py-1.5 text-xs text-white focus:border-purple-400 focus:outline-none"
                      />
                    </label>
                  </div>

                  {/* Work Capabilities & Permissions */}
                  <div className="rounded-xl border border-purple-400/25 bg-[#110d22] p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-purple-100">
                        업무 기능 및 권한 (실제 지원 여부와 관리자 허용 권한 분리)
                      </span>
                      <span className="text-[10px] text-amber-200/90">
                        허용을 켜도 미연동 기능은 실제 실행되지 않습니다.
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {WORK_PERMISSION_DESCRIPTORS.map((desc) => {
                        const checked = workPermDraft[desc.key];
                        return (
                          <div
                            key={desc.key}
                            className="flex items-center justify-between gap-2 rounded-lg border border-purple-400/15 bg-[#0c0918] px-2.5 py-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11.5px] font-medium text-slate-100">
                                  {desc.label}
                                </span>
                                <span
                                  className={`rounded border px-1 py-0.2 text-[9px] whitespace-nowrap ${
                                    desc.actualSupport === 'policy_only'
                                      ? 'border-cyan-400/35 bg-cyan-500/12 text-cyan-200'
                                      : 'border-slate-500/40 bg-slate-600/20 text-slate-300'
                                  }`}
                                >
                                  {desc.actualSupportLabel}
                                </span>
                              </div>
                              <div className="truncate text-[10px] text-slate-400">
                                {desc.description}
                              </div>
                            </div>
                            <label className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-[10.5px] text-purple-200">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setWorkPermDraft((prev) => ({
                                    ...prev,
                                    [desc.key]: e.target.checked,
                                  }))
                                }
                                className="h-3.5 w-3.5 accent-purple-500"
                              />
                              <span>허용</span>
                            </label>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* External Service & Storage Access Permissions */}
                  <div className="rounded-xl border border-purple-400/25 bg-[#110d22] p-3.5 space-y-2.5">
                    <div className="text-xs font-semibold text-purple-100">
                      외부 서비스 및 저장소 접근 권한
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {EXTERNAL_ACCESS_DESCRIPTORS.map((desc) => {
                        const checked = extAccessDraft[desc.key];
                        return (
                          <div
                            key={desc.key}
                            className="flex items-center justify-between gap-2 rounded-lg border border-purple-400/15 bg-[#0c0918] px-2.5 py-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11.5px] font-medium text-slate-100">
                                  {desc.label}
                                </span>
                                <span className="rounded border border-slate-500/40 bg-slate-600/20 px-1 py-0.2 text-[9px] text-slate-300 whitespace-nowrap">
                                  {desc.actualSupportLabel}
                                </span>
                              </div>
                              <div className="truncate text-[10px] text-slate-400">
                                {desc.description}
                              </div>
                            </div>
                            <label className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-[10.5px] text-purple-200">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setExtAccessDraft((prev) => ({
                                    ...prev,
                                    [desc.key]: e.target.checked,
                                  }))
                                }
                                className="h-3.5 w-3.5 accent-purple-500"
                              />
                              <span>허용</span>
                            </label>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* 4-6. 개인별 지침서 */}
                  <div className="rounded-xl border border-purple-400/25 bg-[#110d22] p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-purple-100">
                        {selectedAgent.name} 개인별 지침서
                      </span>
                      <span className="text-[10px] text-slate-400">
                        통합 지침서와 중복되지 않는 개인 역할·규칙만 간결히 기록하세요.
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <label className="block space-y-1">
                        <span className="text-[10.5px] text-slate-300">
                          담당 업무
                        </span>
                        <textarea
                          rows={2}
                          value={personalAssignedDraft}
                          onChange={(e) =>
                            setPersonalAssignedDraft(e.target.value)
                          }
                          placeholder="이 직원의 핵심 담당 업무"
                          className="w-full rounded-md border border-purple-400/30 bg-[#0c0918] p-2 text-xs text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[10.5px] text-slate-300">
                          개인별 역할
                        </span>
                        <textarea
                          rows={2}
                          value={personalRoleDraft}
                          onChange={(e) => setPersonalRoleDraft(e.target.value)}
                          placeholder="팀 내에서의 구체적 역할"
                          className="w-full rounded-md border border-purple-400/30 bg-[#0c0918] p-2 text-xs text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                        />
                      </label>
                    </div>
                    <label className="block space-y-1">
                      <span className="text-[10.5px] text-slate-300">
                        업무 수행 규칙
                      </span>
                      <textarea
                        rows={3}
                        value={personalRulesDraft}
                        onChange={(e) => setPersonalRulesDraft(e.target.value)}
                        placeholder="이 직원에게만 적용할 개별 수행 규칙"
                        className="w-full rounded-md border border-purple-400/30 bg-[#0c0918] p-2 text-xs text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                      />
                    </label>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400 bg-purple-600/85 px-4 py-1.5 text-xs font-semibold text-white hover:bg-purple-500 cursor-pointer"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>직원 설정 및 개인 지침서 저장</span>
                    </button>
                  </div>
                </form>
              )}

              {/* 5, 6, 7. 조직 · 직급 · 명령권 · 팀별 업무 관리 */}
              {activeTab === 'organization' && (
                <div className="space-y-4">
                  {/* Rank Hierarchy & Command Authority Matrix */}
                  <section className="rounded-xl border border-purple-400/25 bg-[#110d22] p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 text-xs font-bold text-purple-100">
                        <Shield className="h-3.5 w-3.5 text-purple-300" />
                        <span>직급 체계 및 명령권 관리</span>
                      </h3>
                      <div className="flex flex-wrap items-center gap-1 text-[10px]">
                        {FULL_RANK_HIERARCHY.map((rank, i) => (
                          <span key={rank} className="inline-flex items-center gap-1">
                            <span
                              className={`rounded border px-1.5 py-0.5 font-semibold ${
                                rank === '관리자' || rank === '부장'
                                  ? 'border-purple-400/55 bg-purple-500/20 text-purple-100'
                                  : 'border-purple-400/20 bg-[#17122b] text-slate-300'
                              }`}
                            >
                              {rank}
                            </span>
                            {i < FULL_RANK_HIERARCHY.length - 1 && (
                              <span className="text-slate-500">&gt;</span>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      관리자(사용자) 명령이 최우선이며, <strong>관리자와 부장만 명령권</strong>을
                      가집니다. 팀장·일반사원·신입사원은 명령권 없이 의견·개선 사항 제시만
                      가능하며 다른 직원에게 임의로 업무를 배정하거나 담당자를 변경할 수
                      없습니다.
                    </p>

                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-purple-400/20 text-[10.5px] text-slate-400">
                            <th className="px-2 py-1.5">직원</th>
                            <th className="px-2 py-1.5">소속 팀</th>
                            <th className="px-2 py-1.5">직급</th>
                            <th className="px-2 py-1.5">명령권 (별도 관리)</th>
                            <th className="px-2 py-1.5">중앙 통제 담당</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-purple-400/15">
                          {agents.map((agent) => {
                            const normalizedRank = normalizeRank(agent.rank);
                            const hasCmdAuth = resolveCommandAuthority(agent);
                            return (
                              <tr key={agent.id}>
                                <td className="px-2 py-2">
                                  <div className="flex items-center gap-2">
                                    <img
                                      src={AGENT_ICONS[agent.id]}
                                      alt={`${agent.name} 아이콘`}
                                      className="h-6 w-6 shrink-0 object-contain"
                                      draggable={false}
                                    />
                                    <span className="font-semibold text-white">
                                      {agent.name}
                                    </span>
                                  </div>
                                </td>
                                <td className="px-2 py-2">
                                  <select
                                    value={agent.department}
                                    onChange={(e) =>
                                      onUpdateAgentDetailedConfig({
                                        agentId: agent.id,
                                        department: e.target
                                          .value as DepartmentId,
                                      })
                                    }
                                    className="rounded border border-purple-400/30 bg-[#0c0918] px-2 py-1 text-[11px] text-purple-100"
                                  >
                                    <option value="general_chat">일반팀</option>
                                    <option value="development">코딩팀</option>
                                    <option value="shared_support">통합팀 (멀티)</option>
                                  </select>
                                </td>
                                <td className="px-2 py-2">
                                  <select
                                    value={normalizedRank}
                                    onChange={(e) => {
                                      const nextRank = e.target.value as Exclude<
                                        Rank,
                                        '신입'
                                      >;
                                      onUpdateAgentDetailedConfig({
                                        agentId: agent.id,
                                        rank: nextRank,
                                        hasCommandAuthority:
                                          canRankHoldCommandAuthority(nextRank),
                                      });
                                    }}
                                    className="rounded border border-purple-400/30 bg-[#0c0918] px-2 py-1 text-[11px] text-purple-100"
                                  >
                                    {AI_ASSIGNABLE_RANKS.map((r) => (
                                      <option key={r} value={r}>
                                        {r}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td className="px-2 py-2">
                                  <span
                                    className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                      hasCmdAuth
                                        ? 'border-purple-400/55 bg-purple-500/20 text-purple-100'
                                        : 'border-slate-500/35 bg-slate-700/20 text-slate-400'
                                    }`}
                                  >
                                    {hasCmdAuth
                                      ? '명령권 보유 (배정·인수인계 가능)'
                                      : '명령권 없음 (의견 제시 가능)'}
                                  </span>
                                </td>
                                <td className="px-2 py-2">
                                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-200">
                                    <input
                                      type="radio"
                                      name="settingsCentralLead"
                                      checked={agent.isCentralLead}
                                      onChange={() => onSetCentralLead(agent.id)}
                                      className="accent-purple-500"
                                    />
                                    <span>
                                      {agent.isCentralLead ? '현재 담당' : '지정'}
                                    </span>
                                  </label>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  {/* Team Policies: General Team vs Coding Team */}
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {/* 6-1. 일반팀 */}
                    <section className="rounded-xl border border-purple-400/25 bg-[#110d22] p-3.5 space-y-2.5">
                      <h3 className="text-xs font-bold text-purple-100">
                        {DEPARTMENT_DISPLAY_NAMES.general_chat} 운영 정책 (대화 · 회의 ·
                        조사 · 기획)
                      </h3>
                      <label className="flex items-center justify-between gap-2 rounded-lg border border-purple-400/15 bg-[#0c0918] px-2.5 py-2 text-[11px] cursor-pointer">
                        <div>
                          <div className="font-medium text-slate-100">
                            복수 직원 동시 대화 및 협업 허용
                          </div>
                          <div className="text-[10px] text-slate-400">
                            회의·조사 시 일반팀 직원들의 병렬 의견 교환을 허용합니다.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={
                            currentGeneralPolicy.allowConcurrentCollaboration
                          }
                          onChange={(e) =>
                            onUpdateGeneralTeamPolicy({
                              allowConcurrentCollaboration: e.target.checked,
                            })
                          }
                          className="h-3.5 w-3.5 accent-purple-500"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-2 rounded-lg border border-purple-400/15 bg-[#0c0918] px-2.5 py-2 text-[11px] cursor-pointer">
                        <div>
                          <div className="font-medium text-slate-100">
                            공동 조사 교차 검증 구조 활성화
                          </div>
                          <div className="text-[10px] text-slate-400">
                            후속 AI 협업 연동 시 교차 검증 단계를 사용합니다. (실제 자동
                            교차 검증은 후속 연동)
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={currentGeneralPolicy.crossCheckEnabled}
                          onChange={(e) =>
                            onUpdateGeneralTeamPolicy({
                              crossCheckEnabled: e.target.checked,
                            })
                          }
                          className="h-3.5 w-3.5 accent-purple-500"
                        />
                      </label>
                    </section>

                    {/* 6-2. 코딩팀 순차 작업 · 잠금 관리 */}
                    <section className="rounded-xl border border-cyan-400/30 bg-[#101528] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-bold text-cyan-100">
                          {DEPARTMENT_DISPLAY_NAMES.development} 순차 작업 · 잠금
                          관리
                        </h3>
                        <span className="rounded border border-cyan-400/40 bg-cyan-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-cyan-200">
                          동시 작업 금지
                        </span>
                      </div>

                      <div className="rounded-lg border border-cyan-400/20 bg-[#0b1020] p-2.5 text-[11px] space-y-1">
                        <div>
                          <span className="text-slate-400">현재 작업 담당자: </span>
                          <strong className="text-cyan-200">
                            {currentCodingLock.activeAgentId
                              ? agents.find(
                                  (a) => a.id === currentCodingLock.activeAgentId
                                )?.name ?? currentCodingLock.activeAgentId
                              : '없음 (대기 상태)'}
                          </strong>
                        </div>
                        <div className="text-[10.5px] text-slate-400">
                          다른 코딩팀 직원은 현재 담당자의 작업 완료 및 작업일지 작성 후
                          인수인계까지 대기합니다. (외부 코딩 도구 동시 실행 차단은 후속
                          연동)
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {codingAgents.map((agent) => {
                          const isHolder =
                            currentCodingLock.activeAgentId === agent.id;
                          return (
                            <button
                              key={agent.id}
                              type="button"
                              onClick={() =>
                                void handleAcquireLockClick(agent.id)
                              }
                              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                                isHolder
                                  ? 'border-cyan-400 bg-cyan-500/25 text-cyan-100'
                                  : 'border-purple-400/30 bg-[#16122c] text-slate-200 hover:border-cyan-400/50'
                              }`}
                            >
                              <Lock className="h-3 w-3" />
                              <span>
                                {agent.name}{' '}
                                {isHolder ? '(현재 담당)' : '담당 지정'}
                              </span>
                            </button>
                          );
                        })}

                        {currentCodingLock.activeAgentId && (
                          <button
                            type="button"
                            onClick={() => {
                              onReleaseCodingLock();
                              setFeedback('코딩팀 작업 잠금을 해제했습니다.');
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-amber-400/45 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25 cursor-pointer"
                          >
                            <Unlock className="h-3 w-3" />
                            <span>잠금 해제</span>
                          </button>
                        )}
                      </div>
                    </section>
                  </div>

                  {/* 7. 7-Step Handoff Procedure Reference */}
                  <section className="rounded-xl border border-purple-400/20 bg-[#110d22] p-3.5 space-y-2">
                    <h3 className="text-xs font-bold text-purple-100">
                      업무 배정 및 인수인계 7단계 절차
                    </h3>
                    <ol className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                      {HANDOFF_PROCEDURE_STEPS.map((item) => (
                        <li
                          key={item.step}
                          className="rounded-lg border border-purple-400/15 bg-[#0c0918] p-2 text-[10.5px]"
                        >
                          <div className="font-semibold text-purple-200">
                            {item.step}. {item.title}
                          </div>
                          <p className="mt-0.5 leading-relaxed text-slate-400">
                            {item.detail}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </section>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }
);
