import { memo, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRightLeft,
  BookMarked,
  ExternalLink,
  FileText,
  FolderOpen,
  Gauge,
  HardDrive,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Shield,
  SlidersHorizontal,
  Trash2,
  Unlock,
  UserCog,
  X,
} from 'lucide-react';
import { isAgentPaidConnected } from '../engine/chatModePolicy.ts';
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
  createDefaultUnifiedGuidelines,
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
  Rank,
  ReferenceDocumentFormat,
  ReferenceProject,
  RuntimeInfo,
  TeamPromptDoc,
  TeamPromptId,
  UnifiedGuidelinesDoc,
} from '../types/controlCenter.ts';
import type { EmployeeUsageLimitsMap } from '../types/usageLimits.ts';
import { ConnectorDiagnosticsPanel } from './ConnectorDiagnosticsPanel.tsx';
import {
  AGENT_ICONS,
  DEPARTMENT_DISPLAY_NAMES,
} from './controlCenterAssets.ts';
import { formatDateTimeCompact } from './WorkDetailModals.tsx';

export type ControlCenterSettingsTab =
  | 'connections'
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
  referenceLibrary: ReferenceProject[];
  referenceStorageDir?: string | null;
  referenceReportFormat?: ReferenceDocumentFormat;
  defaultReportProjectId?: string | null;
  isDesktopStorageAvailable?: boolean;
  agentSettingsById?: Partial<Record<AIServiceId, AgentDetailedSettings>>;
  personalGuidelinesById?: Partial<Record<AIServiceId, AgentPersonalGuideline>>;
  generalTeamPolicy?: GeneralTeamPolicy;
  codingTeamLock?: CodingTeamLockState;
  usageLimits?: EmployeeUsageLimitsMap;
  usageActionPendingById?: Partial<Record<AIServiceId, boolean>>;
  usageActionErrorById?: Partial<Record<AIServiceId, string | null>>;
  onRefreshUsageLimits?: () => void;
  onStartUsageAutoRefresh?: (agentId: AIServiceId, intervalMinutes: number) => void;
  onStopUsageAutoRefresh?: (agentId: AIServiceId) => void;
  onClose: () => void;
  onRefreshProbe: () => void;
  onOpenHandoffVerifyModal: () => void;
  onSaveUnifiedGuidelines: (content: string) => void;
  onSaveTeamPrompt?: (teamId: TeamPromptId, content: string) => void;
  onPickReferenceStorageDir?: () => Promise<{
    ok: boolean;
    path?: string;
    canceled?: boolean;
    error?: string;
  }>;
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
  { id: 'quota', label: '직원 한도 관리', icon: Gauge },
  { id: 'guidelines', label: '프롬프트 관리', icon: BookMarked },
  { id: 'library', label: '통합 자료실', icon: FolderOpen },
  { id: 'agent_settings', label: '직원 설정 · 개인 지침', icon: UserCog },
  { id: 'organization', label: '조직 · 팀 운영 규칙', icon: Layers },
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
    title: '일반팀 프롬프트',
    badge: '일반팀',
    badgeClassName: 'border-sky-400/40 bg-sky-500/12 text-sky-200',
    description: '일반팀 전용 프롬프트를 독립적으로 입력·편집·저장합니다.',
    placeholder: '일반팀 프롬프트 내용을 입력하세요...',
  },
  {
    id: 'coding',
    title: '코딩팀 프롬프트',
    badge: '코딩팀',
    badgeClassName: 'border-emerald-400/40 bg-emerald-500/12 text-emerald-200',
    description: '코딩팀 전용 프롬프트를 독립적으로 입력·편집·저장합니다.',
    placeholder: '코딩팀 프롬프트 내용을 입력하세요...',
  },
  {
    id: 'unified',
    title: '통합팀 프롬프트',
    badge: '통합팀',
    badgeClassName: 'border-fuchsia-400/40 bg-fuchsia-500/12 text-fuchsia-200',
    description: '통합팀 전용 프롬프트를 독립적으로 입력·편집·저장합니다.',
    placeholder: '통합팀 프롬프트 내용을 입력하세요...',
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
    onClose,
    onRefreshProbe,
    onOpenHandoffVerifyModal,
    onSaveUnifiedGuidelines,
    onSaveTeamPrompt,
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
    onUpdateAgentDetailedConfig,
    onSetCentralLead,
    onUpdateGeneralTeamPolicy,
    onAcquireCodingLock,
    onReleaseCodingLock,
  }: ControlCenterSettingsModalProps) {
    const [activeTab, setActiveTab] =
      useState<ControlCenterSettingsTab>(initialTab);
    const [feedback, setFeedback] = useState<string | null>(null);

    // Central prompt (existing unifiedGuidelines) & Team prompts local drafts
    const currentGuidelines =
      unifiedGuidelines ?? createDefaultUnifiedGuidelines();
    const [guidelineDraft, setGuidelineDraft] = useState(
      currentGuidelines.content
    );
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

    // Reference Library local state
    const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
      null
    );
    const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
    const [projectNameDraft, setProjectNameDraft] = useState('');
    const [projectSummaryDraft, setProjectSummaryDraft] = useState('');
    const [editingProjectId, setEditingProjectId] = useState<string | null>(
      null
    );
    const [docTitleDraft, setDocTitleDraft] = useState('');
    const [docFormatDraft, setDocFormatDraft] =
      useState<ReferenceDocumentFormat>('md');
    const [docContentDraft, setDocContentDraft] = useState('');
    const [editingDocId, setEditingDocId] = useState<string | null>(null);
    const [loadedDiskContents, setLoadedDiskContents] = useState<
      Record<string, string>
    >({});
    const [loadingDiskDocId, setLoadingDiskDocId] = useState<string | null>(
      null
    );
    const [storageBusy, setStorageBusy] = useState(false);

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

    // Sync initial tab when modal opens
    useEffect(() => {
      if (isOpen) {
        setActiveTab(initialTab);
        setFeedback(null);
      }
    }, [isOpen, initialTab]);

    // Sync central prompt draft when opening or saved externally
    useEffect(() => {
      if (isOpen) {
        setGuidelineDraft(currentGuidelines.content);
      }
    }, [isOpen, currentGuidelines.content]);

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

    // Ensure selectedProjectId stays valid
    useEffect(() => {
      if (!selectedProjectId && referenceLibrary.length > 0) {
        setSelectedProjectId(referenceLibrary[0].id);
      } else if (
        selectedProjectId &&
        !referenceLibrary.some((p) => p.id === selectedProjectId)
      ) {
        setSelectedProjectId(referenceLibrary[0]?.id ?? null);
        setSelectedDocId(null);
      }
    }, [referenceLibrary, selectedProjectId]);

    useEffect(() => {
      if (!isOpen) return;
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    const paidAgents = useMemo(
      () =>
        agents.filter(
          (a) => isAgentPaidConnected(a) || a.probe?.accountTier === 'paid'
        ),
      [agents]
    );

    const usageLimitsList = useMemo(
      () =>
        Object.values(usageLimits ?? {}).filter(
          (item): item is NonNullable<typeof item> => Boolean(item)
        ),
      [usageLimits]
    );

    const referenceIndex = useMemo(
      () => buildReferenceIndexCatalog(referenceLibrary),
      [referenceLibrary]
    );

    const selectedProject = useMemo(
      () => referenceLibrary.find((p) => p.id === selectedProjectId) ?? null,
      [referenceLibrary, selectedProjectId]
    );

    const selectedDoc = useMemo(
      () =>
        selectedProject?.documents.find((d) => d.id === selectedDocId) ?? null,
      [selectedProject, selectedDocId]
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

    if (!isOpen) return null;

    const handleSaveGuidelinesClick = () => {
      onSaveUnifiedGuidelines(guidelineDraft);
      setFeedback('중앙 프롬프트가 저장되었습니다. (관리자 전용)');
    };

    const handleSaveTeamPromptClick = (teamId: TeamPromptId) => {
      const label =
        TEAM_PROMPT_EDITORS.find((item) => item.id === teamId)?.title ??
        teamId;
      onSaveTeamPrompt?.(teamId, teamPromptDrafts[teamId]);
      setFeedback(`${label}가 저장되었습니다.`);
    };

    const handlePickStorageFolder = async () => {
      if (!onPickReferenceStorageDir) return;
      setStorageBusy(true);
      try {
        const res = await onPickReferenceStorageDir();
        if (res.canceled) return;
        if (res.ok && res.path) {
          setFeedback(`통합 자료실 저장 폴더를 지정했습니다: ${res.path}`);
        } else {
          setFeedback(res.error || '저장 폴더를 지정할 수 없습니다.');
        }
      } finally {
        setStorageBusy(false);
      }
    };

    const handleRefreshStorageFolders = async () => {
      if (!onRefreshProjectDiskFiles) return;
      setStorageBusy(true);
      try {
        await onRefreshProjectDiskFiles();
        setFeedback('프로젝트 저장 폴더의 자료 목록을 새로고침했습니다.');
      } finally {
        setStorageBusy(false);
      }
    };

    const handleToggleViewDocument = async (
      projectId: string,
      doc: ReferenceProject['documents'][number]
    ) => {
      if (selectedDocId === doc.id) {
        setSelectedDocId(null);
        return;
      }
      setSelectedDocId(doc.id);
      if (
        !doc.content &&
        doc.fileName &&
        loadedDiskContents[doc.id] === undefined &&
        onReadProjectDiskFile
      ) {
        setLoadingDiskDocId(doc.id);
        try {
          const res = await onReadProjectDiskFile(projectId, doc.fileName);
          if (res.ok && typeof res.content === 'string') {
            setLoadedDiskContents((prev) => ({
              ...prev,
              [doc.id]: res.content!,
            }));
          } else {
            setFeedback(res.error || '자료 파일을 열람할 수 없습니다.');
          }
        } finally {
          setLoadingDiskDocId((curr) => (curr === doc.id ? null : curr));
        }
      }
    };

    const handleEditDocument = async (
      projectId: string,
      doc: ReferenceProject['documents'][number]
    ) => {
      let body = doc.content || loadedDiskContents[doc.id] || '';
      if (!body && doc.fileName && onReadProjectDiskFile) {
        setLoadingDiskDocId(doc.id);
        try {
          const res = await onReadProjectDiskFile(projectId, doc.fileName);
          if (res.ok && typeof res.content === 'string') {
            body = res.content;
            setLoadedDiskContents((prev) => ({ ...prev, [doc.id]: body }));
          }
        } finally {
          setLoadingDiskDocId((curr) => (curr === doc.id ? null : curr));
        }
      }
      setEditingDocId(doc.id);
      setDocTitleDraft(doc.title);
      setDocFormatDraft(doc.format);
      setDocContentDraft(body);
    };

    const handleSaveProject = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!projectNameDraft.trim()) return;
      const created = await onUpsertReferenceProject({
        id: editingProjectId ?? undefined,
        name: projectNameDraft.trim(),
        summary: projectSummaryDraft.trim(),
      });
      if (created && created.id) {
        setSelectedProjectId(created.id);
      }
      setEditingProjectId(null);
      setProjectNameDraft('');
      setProjectSummaryDraft('');
      setFeedback(
        referenceStorageDir
          ? '프로젝트를 등록하고 지정된 저장소에 하위 폴더를 준비했습니다.'
          : '프로젝트 자료실 항목을 저장했습니다.'
      );
    };

    const handleSaveDocument = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!selectedProject || !docTitleDraft.trim()) return;
      await onUpsertReferenceDocument({
        projectId: selectedProject.id,
        docId: editingDocId ?? undefined,
        title: docTitleDraft.trim(),
        format: docFormatDraft,
        content: docContentDraft,
      });
      if (editingDocId) {
        setLoadedDiskContents((prev) => ({
          ...prev,
          [editingDocId]: docContentDraft,
        }));
      }
      setEditingDocId(null);
      setDocTitleDraft('');
      setDocContentDraft('');
      setFeedback('프로젝트 자료 문서를 저장했습니다.');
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
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#06040e]/80 p-3 backdrop-blur-sm sm:p-4"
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
                  <ConnectorDiagnosticsPanel
                    agents={agents}
                    runtimeInfo={runtimeInfo}
                    probing={probing}
                    onRefreshProbe={onRefreshProbe}
                  />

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

              {/* 4-2. 직원 한도 관리 (자동 갱신 + 유료 사원) */}
              {activeTab === 'quota' && (
                <section className="space-y-4">
                  <div className="border-b border-purple-400/20 pb-2.5 flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-purple-100">
                        직원 한도 관리
                      </h3>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                        실시간 한도 자동 갱신 상태와 잔여 한도·초기화 일정을 관리합니다.
                      </p>
                    </div>
                    {onRefreshUsageLimits && (
                      <button
                        type="button"
                        onClick={onRefreshUsageLimits}
                        className="shrink-0 rounded-lg border border-purple-400/35 bg-[#1b1535] px-2.5 py-1 text-[11px] font-medium text-purple-200 hover:border-purple-400 hover:bg-purple-600/25 cursor-pointer"
                      >
                        상태 새로고침
                      </button>
                    )}
                  </div>

                  {usageLimitsList.length > 0 && (
                    <div className="space-y-3">
                      {usageLimitsList.map((limit) => {
                          const isRunning = limit.schedulerStatus === 'running';
                          const isPending = Boolean(usageActionPendingById?.[limit.employeeId]);
                          const actionError = usageActionErrorById?.[limit.employeeId];
                          const shortTerm = limit.data?.shortTerm;
                          const weekly = limit.data?.weekly;
                          const hasQueryError = limit.data?.success === false;
                          const intervalInputId = `usage-interval-${limit.employeeId}`;

                          return (
                            <article
                              key={limit.employeeId}
                              className="rounded-xl border border-cyan-400/30 bg-[#161129] p-3.5 space-y-3 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-400/20 pb-2.5">
                                <div className="flex items-center gap-2">
                                  <img
                                    src={AGENT_ICONS[limit.employeeId]}
                                    alt={`${limit.employeeName} 아이콘`}
                                    className="h-8 w-8 shrink-0 object-contain"
                                    draggable={false}
                                  />
                                  <div>
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-bold text-white">
                                        {limit.employeeName}
                                      </span>
                                      <span
                                        className={`rounded border px-1.5 py-0.2 text-[10px] font-semibold ${
                                          isRunning
                                            ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                                            : limit.schedulerStatus === 'error'
                                              ? 'border-rose-400/45 bg-rose-500/15 text-rose-200'
                                              : 'border-slate-500/45 bg-slate-700/30 text-slate-300'
                                        }`}
                                      >
                                        {isRunning
                                          ? '자동 갱신 작동 중'
                                          : limit.schedulerStatus === 'error'
                                            ? '스케줄러 오류'
                                            : '자동 갱신 중지됨'}
                                      </span>
                                      {limit.isStale && (
                                        <span className="rounded border border-amber-400/45 bg-amber-500/15 px-1.5 py-0.2 text-[10px] font-semibold text-amber-200">
                                          갱신 지연 (10분 초과)
                                        </span>
                                      )}
                                      {hasQueryError && (
                                        <span className="rounded border border-rose-400/45 bg-rose-500/15 px-1.5 py-0.2 text-[10px] font-semibold text-rose-200">
                                          조회 오류
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[10.5px] text-slate-400">
                                      작업 스케줄러: CodexUsageAutoUpdater · 주기 {limit.intervalMinutes}분
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2">
                                  <label
                                    htmlFor={intervalInputId}
                                    className="text-[11px] text-slate-300"
                                  >
                                    주기(분)
                                  </label>
                                  <input
                                    id={intervalInputId}
                                    type="number"
                                    min={1}
                                    max={1440}
                                    defaultValue={limit.intervalMinutes || 5}
                                    className="w-16 rounded-lg border border-purple-400/35 bg-[#100c20] px-2 py-1 text-center font-mono text-[11px] text-white"
                                  />
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() => {
                                      const inputEl = document.getElementById(
                                        intervalInputId
                                      ) as HTMLInputElement | null;
                                      const mins = Math.max(
                                        1,
                                        Math.min(1440, Number(inputEl?.value ?? 5) || 5)
                                      );
                                      onStartUsageAutoRefresh?.(limit.employeeId, mins);
                                    }}
                                    className="rounded-lg border border-emerald-400/45 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50 cursor-pointer"
                                  >
                                    {isPending ? '처리 중...' : '자동 갱신 시작'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() => onStopUsageAutoRefresh?.(limit.employeeId)}
                                    className="rounded-lg border border-rose-400/45 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50 cursor-pointer"
                                  >
                                    자동 갱신 중지
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                                <div className="rounded-lg border border-purple-400/20 bg-[#100c20] p-2.5 space-y-1.5">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[11px] text-slate-300">
                                      5시간 잔여 한도
                                    </span>
                                    <span className="font-mono font-bold text-white">
                                      {shortTerm ? `${shortTerm.remainingPercent}%` : '조회 대기'}
                                    </span>
                                  </div>
                                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                                    <div
                                      className="h-full rounded-full bg-cyan-400 transition-all"
                                      style={{
                                        width: `${Math.min(100, Math.max(0, shortTerm?.remainingPercent ?? 0))}%`,
                                      }}
                                    />
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    초기화: {shortTerm?.resetsAtKST ?? '-'}
                                  </div>
                                </div>

                                <div className="rounded-lg border border-purple-400/20 bg-[#100c20] p-2.5 space-y-1.5">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[11px] text-slate-300">
                                      주간 잔여 한도
                                    </span>
                                    <span className="font-mono font-bold text-white">
                                      {weekly ? `${weekly.remainingPercent}%` : '조회 대기'}
                                    </span>
                                  </div>
                                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                                    <div
                                      className="h-full rounded-full bg-purple-400 transition-all"
                                      style={{
                                        width: `${Math.min(100, Math.max(0, weekly?.remainingPercent ?? 0))}%`,
                                      }}
                                    />
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    초기화: {weekly?.resetsAtKST ?? '-'}
                                  </div>
                                </div>
                              </div>

                              <dl className="grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-2">
                                <div className="rounded-lg border border-purple-400/15 bg-[#100c20] p-2">
                                  <dt className="text-[10px] text-slate-400">
                                    마지막 조회 시도 시간 (KST)
                                  </dt>
                                  <dd className="mt-0.5 font-mono text-slate-200">
                                    {limit.data?.lastAttemptAtKST ?? '-'}
                                  </dd>
                                </div>
                                <div className="rounded-lg border border-purple-400/15 bg-[#100c20] p-2">
                                  <dt className="text-[10px] text-slate-400">
                                    마지막 조회 성공 시간 (KST)
                                  </dt>
                                  <dd className="mt-0.5 font-mono text-emerald-300">
                                    {limit.data?.lastSuccessAtKST ?? '-'}
                                  </dd>
                                </div>
                              </dl>

                              {(hasQueryError || actionError) && (
                                <div className="rounded-lg border border-rose-400/35 bg-rose-500/10 p-2 text-[11px] text-rose-200">
                                  <strong>오류 원인:</strong>{' '}
                                  {actionError ?? limit.data?.lastError ?? '알 수 없는 오류'}
                                </div>
                              )}
                            </article>
                          );
                        })}
                    </div>
                  )}

                  {paidAgents.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-purple-400/25 bg-[#120d24] p-6 text-center text-xs text-slate-400">
                      현재 유료 계정으로 확인된 AI 직원이 없습니다. AI 연동 관리에서
                      연결 상태를 먼저 확인하세요.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {paidAgents.map((agent) => {
                        const quota = agent.probe?.quota;
                        const isLiveExposed =
                          quota && quota.source !== 'not_exposed';
                        const officialUrl = quota?.officialQuotaPageUrl;

                        return (
                          <article
                            key={agent.id}
                            className="rounded-xl border border-amber-400/30 bg-[#161129] p-3.5 space-y-2.5 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2 border-b border-purple-400/20 pb-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <img
                                  src={AGENT_ICONS[agent.id]}
                                  alt={`${agent.name} 아이콘`}
                                  className="h-8 w-8 shrink-0 object-contain"
                                  draggable={false}
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate font-bold text-white">
                                      {agent.name}
                                    </span>
                                    <span className="text-[11px] text-purple-300">
                                      {normalizeRank(agent.rank)}
                                    </span>
                                    <span className="rounded border border-amber-400/50 bg-amber-500/15 px-1.5 py-0.2 text-[9.5px] font-semibold text-amber-200">
                                      유료
                                    </span>
                                  </div>
                                  <div className="text-[10.5px] text-slate-400">
                                    {agent.probe?.accountTierLabel ?? '유료 계정'}
                                  </div>
                                </div>
                              </div>
                            </div>

                            <dl className="grid grid-cols-2 gap-2 text-[11px]">
                              <div className="rounded-lg border border-purple-400/15 bg-[#100c20] p-2">
                                <dt className="text-[10px] text-slate-400">
                                  현재 세션 호출 수
                                </dt>
                                <dd className="mt-0.5 font-mono font-semibold text-purple-100">
                                  {quota?.sessionCallCount ?? 0}회
                                </dd>
                              </div>
                              <div className="rounded-lg border border-purple-400/15 bg-[#100c20] p-2">
                                <dt className="text-[10px] text-slate-400">
                                  남은 한도
                                </dt>
                                <dd className="mt-0.5 font-mono text-slate-300">
                                  {isLiveExposed
                                    ? quota.remainingQuotaLabel
                                    : '미연동 (조회 불가)'}
                                </dd>
                              </div>
                              <div className="rounded-lg border border-purple-400/15 bg-[#100c20] p-2">
                                <dt className="text-[10px] text-slate-400">
                                  초기화 시간
                                </dt>
                                <dd className="mt-0.5 font-mono text-slate-300">
                                  {isLiveExposed
                                    ? quota.resetTimeLabel
                                    : '미연동 (조회 불가)'}
                                </dd>
                              </div>
                              <div className="rounded-lg border border-purple-400/15 bg-[#100c20] p-2">
                                <dt className="text-[10px] text-slate-400">
                                  공식 한도 확인 페이지
                                </dt>
                                <dd className="mt-0.5">
                                  {officialUrl ? (
                                    <a
                                      href={officialUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
                                    >
                                      <span>공식 페이지 열기</span>
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  ) : (
                                    <span className="text-slate-400">
                                      미연동 (후속 연동)
                                    </span>
                                  )}
                                </dd>
                              </div>
                            </dl>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* 4-3. 프롬프트 관리 (중앙 + 일반팀 + 코딩팀 + 통합팀) */}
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

                  {/* 1. 중앙 프롬프트 (기존 unifiedGuidelines 유지) */}
                  <div className="rounded-xl border border-purple-400/30 bg-[#120d24] p-3.5 space-y-2.5 min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-purple-400/15 pb-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-xs font-semibold text-purple-100">
                            중앙 프롬프트
                          </h4>
                          <span className="rounded border border-purple-400/40 bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-medium text-purple-200">
                            기존 공통 지침 유지
                          </span>
                          <span className="inline-flex items-center gap-1 rounded border border-amber-400/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-200">
                            <Lock className="h-2.5 w-2.5" />
                            <span>AI 수정 불가</span>
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-400">
                          기존 중앙 프롬프트(전 직원 공통 지침) 내용을 유지하며
                          독립적으로 편집·저장합니다.
                        </p>
                      </div>
                      <div className="shrink-0 text-right font-mono text-[10.5px] text-slate-400">
                        <div>버전 v{currentGuidelines.version}</div>
                        <div>
                          수정: {formatDateTimeCompact(currentGuidelines.updatedAt)}
                        </div>
                      </div>
                    </div>

                    <textarea
                      aria-label="중앙 프롬프트 입력"
                      rows={6}
                      value={guidelineDraft}
                      onChange={(e) => setGuidelineDraft(e.target.value)}
                      placeholder="중앙 프롬프트 내용을 입력하세요..."
                      className="cc-scroll w-full min-h-[132px] max-h-[420px] resize-y overflow-y-auto rounded-lg border border-purple-400/30 bg-[#0e0a1c] p-3 text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`text-[11px] ${
                          guidelineDraft === currentGuidelines.content
                            ? 'text-slate-400'
                            : 'text-amber-200'
                        }`}
                      >
                        {guidelineDraft.length.toLocaleString()}자 ·{' '}
                        {guidelineDraft === currentGuidelines.content
                          ? '저장된 최신 내용과 동일합니다.'
                          : '변경 사항이 있습니다. 저장 버튼을 눌러 반영하세요.'}
                      </span>
                      <button
                        type="button"
                        disabled={guidelineDraft === currentGuidelines.content}
                        onClick={handleSaveGuidelinesClick}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400 bg-purple-600/85 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-40 cursor-pointer shrink-0"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>중앙 프롬프트 저장</span>
                      </button>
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
                            disabled={!isDirty || !onSaveTeamPrompt}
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

              {/* 4-4. 통합 자료실 */}
              {activeTab === 'library' && (
                <section className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-purple-400/20 pb-2.5">
                    <div>
                      <h3 className="text-sm font-semibold text-purple-100">
                        프로젝트별 통합 자료실 (Markdown · TXT)
                      </h3>
                      <p className="mt-1 text-[11px] text-slate-300">
                        모든 직원은 <strong>프로젝트명과 자료 목록(인덱스)</strong>만
                        인지하며, 업무에 필요한 자료만 선택적으로 열람합니다.
                      </p>
                    </div>
                    <span className="rounded border border-cyan-400/40 bg-cyan-500/12 px-2 py-0.5 font-mono text-[10px] text-cyan-200">
                      인덱스 프로젝트 {referenceIndex.length}개
                    </span>
                  </div>

                  {/* Storage Folder Configuration Bar */}
                  <div className="rounded-xl border border-purple-400/30 bg-[#120e26] p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-purple-100">
                        <HardDrive className="h-3.5 w-3.5 text-cyan-300" />
                        <span>저장 폴더 지정 (로컬 저장소 연동)</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={storageBusy || !onPickReferenceStorageDir}
                          onClick={() => void handlePickStorageFolder()}
                          className="inline-flex items-center gap-1 rounded-md border border-cyan-400/55 bg-cyan-600/25 px-2.5 py-1 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-500/35 disabled:opacity-45 cursor-pointer"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                          <span>
                            {referenceStorageDir
                              ? '저장 폴더 변경'
                              : '저장 폴더 지정'}
                          </span>
                        </button>
                        {referenceStorageDir && onRefreshProjectDiskFiles && (
                          <button
                            type="button"
                            disabled={storageBusy}
                            onClick={() => void handleRefreshStorageFolders()}
                            className="inline-flex items-center gap-1 rounded-md border border-purple-400/35 bg-[#1b1535] px-2 py-1 text-[11px] font-medium text-purple-100 hover:border-purple-400/65 disabled:opacity-45 cursor-pointer"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>목록 새로고침</span>
                          </button>
                        )}
                        {referenceStorageDir && onClearReferenceStorageDir && (
                          <button
                            type="button"
                            disabled={storageBusy}
                            onClick={() => {
                              onClearReferenceStorageDir();
                              setFeedback(
                                '통합 자료실 저장 폴더 지정을 해제했습니다.'
                              );
                            }}
                            className="rounded-md border border-rose-400/35 bg-rose-500/12 px-2 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                          >
                            지정 해제
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="rounded-lg border border-purple-400/20 bg-[#0c0918] px-2.5 py-2 font-mono text-[11px] break-all">
                      {referenceStorageDir ? (
                        <span className="text-emerald-200">
                          {referenceStorageDir}
                        </span>
                      ) : (
                        <span className="text-amber-200/90">
                          저장 폴더 미지정 — 관리자가 직접 폴더를 지정하기 전에는 임의 경로에 보고서를 저장하지 않습니다.
                        </span>
                      )}
                    </div>

                    {!isDesktopStorageAvailable && (
                      <p className="text-[10.5px] text-slate-400">
                        Windows 파일 탐색기를 통한 로컬 폴더 지정 및 파일 저장은 Windows 설치형(Electron) 환경에서 활성화됩니다.
                      </p>
                    )}

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label className="flex items-center justify-between gap-2 rounded-lg border border-purple-400/20 bg-[#0e0a1d] px-2.5 py-1.5 text-[11px]">
                        <span className="text-slate-300">
                          서명 보고서 저장 형식
                        </span>
                        <select
                          aria-label="서명 보고서 기본 저장 형식"
                          value={referenceReportFormat}
                          onChange={(e) =>
                            onChangeReferenceReportFormat?.(
                              e.target.value as ReferenceDocumentFormat
                            )
                          }
                          className="rounded border border-purple-400/30 bg-[#17122e] px-2 py-0.5 font-mono text-[11px] text-purple-100"
                        >
                          <option value="md">.md (Markdown)</option>
                          <option value="txt">.txt (TXT)</option>
                        </select>
                      </label>

                      <label className="flex items-center justify-between gap-2 rounded-lg border border-purple-400/20 bg-[#0e0a1d] px-2.5 py-1.5 text-[11px]">
                        <span className="shrink-0 text-slate-300">
                          기본 보고서 프로젝트
                        </span>
                        <select
                          aria-label="기본 서명 보고서 저장 프로젝트"
                          value={defaultReportProjectId ?? ''}
                          onChange={(e) =>
                            onChangeDefaultReportProject?.(
                              e.target.value || null
                            )
                          }
                          disabled={referenceLibrary.length === 0}
                          className="min-w-0 max-w-[180px] rounded border border-purple-400/30 bg-[#17122e] px-2 py-0.5 text-[11px] text-purple-100 disabled:opacity-45"
                        >
                          {referenceLibrary.length === 0 ? (
                            <option value="">등록된 프로젝트 없음</option>
                          ) : (
                            referenceLibrary.map((proj) => (
                              <option key={proj.id} value={proj.id}>
                                {proj.name}
                              </option>
                            ))
                          )}
                        </select>
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                    {/* Left: Project list + add/edit form */}
                    <div className="space-y-2.5 lg:col-span-5">
                      <form
                        onSubmit={(e) => void handleSaveProject(e)}
                        className="space-y-2 rounded-xl border border-purple-400/25 bg-[#110d22] p-3"
                      >
                        <div className="flex items-center justify-between text-[11px] font-semibold text-purple-200">
                          <span>
                            {editingProjectId ? '프로젝트 수정' : '새 프로젝트 등록'}
                          </span>
                          {editingProjectId && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProjectId(null);
                                setProjectNameDraft('');
                                setProjectSummaryDraft('');
                              }}
                              className="text-[10px] text-slate-400 hover:text-white cursor-pointer"
                            >
                              취소
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          required
                          value={projectNameDraft}
                          onChange={(e) => setProjectNameDraft(e.target.value)}
                          placeholder="프로젝트명"
                          className="w-full rounded-md border border-purple-400/30 bg-[#0c0918] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                        />
                        <textarea
                          rows={2}
                          value={projectSummaryDraft}
                          onChange={(e) =>
                            setProjectSummaryDraft(e.target.value)
                          }
                          placeholder="한두 문장 분량의 간략한 설명"
                          className="w-full rounded-md border border-purple-400/30 bg-[#0c0918] p-2 text-xs text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={!projectNameDraft.trim()}
                          className="inline-flex w-full items-center justify-center gap-1 rounded-md border border-purple-400/60 bg-purple-600/80 py-1.5 text-[11px] font-semibold text-white hover:bg-purple-500 disabled:opacity-40 cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>
                            {editingProjectId ? '프로젝트 수정 저장' : '프로젝트 추가'}
                          </span>
                        </button>
                      </form>

                      <div className="space-y-1.5">
                        {referenceLibrary.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-purple-400/20 bg-[#100c20] p-4 text-center text-[11px] text-slate-400">
                            등록된 프로젝트가 없습니다.
                          </div>
                        ) : (
                          referenceLibrary.map((proj) => {
                            const active = proj.id === selectedProjectId;
                            return (
                              <div
                                key={proj.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => {
                                  setSelectedProjectId(proj.id);
                                  setSelectedDocId(null);
                                  setEditingDocId(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setSelectedProjectId(proj.id);
                                    setSelectedDocId(null);
                                  }
                                }}
                                className={`rounded-lg border p-2.5 text-xs cursor-pointer transition-colors ${
                                  active
                                    ? 'border-purple-400 bg-purple-500/20'
                                    : 'border-purple-400/20 bg-[#120d24] hover:border-purple-400/45'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    <span className="truncate font-semibold text-white">
                                      {proj.name}
                                    </span>
                                    {proj.id === defaultReportProjectId && (
                                      <span className="shrink-0 rounded border border-emerald-400/40 bg-emerald-500/15 px-1 py-0.2 text-[9px] text-emerald-200">
                                        기본 보고서
                                      </span>
                                    )}
                                  </div>
                                  <span className="shrink-0 font-mono text-[10px] text-purple-300">
                                    자료 {proj.documents.length}건
                                  </span>
                                </div>
                                {referenceStorageDir && proj.folderName && (
                                  <div className="mt-0.5 truncate font-mono text-[10px] text-cyan-300/85">
                                    /{proj.folderName}
                                  </div>
                                )}
                                {proj.summary && (
                                  <p className="mt-1 line-clamp-2 text-[11px] text-slate-300">
                                    {proj.summary}
                                  </p>
                                )}
                                <div className="mt-1.5 flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setEditingProjectId(proj.id);
                                      setProjectNameDraft(proj.name);
                                      setProjectSummaryDraft(proj.summary);
                                    }}
                                    className="rounded border border-purple-400/30 px-1.5 py-0.5 text-[10px] text-purple-200 hover:bg-purple-500/20 cursor-pointer"
                                  >
                                    수정
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onDeleteReferenceProject(proj.id);
                                      setFeedback('프로젝트를 삭제했습니다.');
                                    }}
                                    className="rounded border border-rose-500/35 px-1.5 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/20 cursor-pointer"
                                  >
                                    삭제
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* Right: Documents inside selected project */}
                    <div className="space-y-2.5 lg:col-span-7">
                      {!selectedProject ? (
                        <div className="rounded-xl border border-dashed border-purple-400/20 bg-[#100c20] p-6 text-center text-xs text-slate-400">
                          왼쪽에서 프로젝트를 선택하거나 새 프로젝트를 추가하세요.
                        </div>
                      ) : (
                        <>
                          <form
                            onSubmit={(e) => void handleSaveDocument(e)}
                            className="space-y-2 rounded-xl border border-purple-400/25 bg-[#110d22] p-3"
                          >
                            <div className="flex items-center justify-between text-[11px] font-semibold text-purple-200">
                              <span>
                                [{selectedProject.name}]{' '}
                                {editingDocId ? '자료 수정' : '새 자료 등록'}
                              </span>
                              {editingDocId && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingDocId(null);
                                    setDocTitleDraft('');
                                    setDocContentDraft('');
                                  }}
                                  className="text-[10px] text-slate-400 hover:text-white cursor-pointer"
                                >
                                  취소
                                </button>
                              )}
                            </div>

                            <div className="flex gap-2">
                              <input
                                type="text"
                                required
                                value={docTitleDraft}
                                onChange={(e) => setDocTitleDraft(e.target.value)}
                                placeholder="자료 제목 (예: 아키텍처 개요)"
                                className="flex-1 rounded-md border border-purple-400/30 bg-[#0c0918] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                              />
                              <select
                                aria-label="문서 형식 선택"
                                value={docFormatDraft}
                                onChange={(e) =>
                                  setDocFormatDraft(
                                    e.target.value as ReferenceDocumentFormat
                                  )
                                }
                                className="rounded-md border border-purple-400/30 bg-[#0c0918] px-2 py-1.5 font-mono text-xs text-purple-100"
                              >
                                <option value="md">.md (Markdown)</option>
                                <option value="txt">.txt (텍스트)</option>
                              </select>
                            </div>

                            <textarea
                              rows={5}
                              value={docContentDraft}
                              onChange={(e) => setDocContentDraft(e.target.value)}
                              placeholder="자료 본문 (Markdown 또는 일반 텍스트)"
                              className="w-full rounded-md border border-purple-400/30 bg-[#0c0918] p-2.5 font-mono text-[11.5px] leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                            />

                            <div className="flex justify-end">
                              <button
                                type="submit"
                                disabled={!docTitleDraft.trim()}
                                className="inline-flex items-center gap-1 rounded-md border border-purple-400/60 bg-purple-600/80 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-purple-500 disabled:opacity-40 cursor-pointer"
                              >
                                <Save className="h-3.5 w-3.5" />
                                <span>
                                  {editingDocId ? '자료 수정 저장' : '자료 등록'}
                                </span>
                              </button>
                            </div>
                          </form>

                          {/* Document List & Selective On-Demand Reader */}
                          <div className="space-y-1.5">
                            {selectedProject.documents.length === 0 ? (
                              <div className="rounded-lg border border-dashed border-purple-400/20 bg-[#100c20] p-4 text-center text-[11px] text-slate-400">
                                이 프로젝트에 등록된 자료가 없습니다.
                              </div>
                            ) : (
                              selectedProject.documents.map((doc) => {
                                const isViewing = doc.id === selectedDoc?.id;
                                const isLoadingBody = loadingDiskDocId === doc.id;
                                const displayBody =
                                  doc.content || loadedDiskContents[doc.id] || '';
                                return (
                                  <div
                                    key={doc.id}
                                    className="rounded-lg border border-purple-400/20 bg-[#120d24] p-2.5 text-xs"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleToggleViewDocument(
                                            selectedProject.id,
                                            doc
                                          )
                                        }
                                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                                      >
                                        <FileText className="h-3.5 w-3.5 shrink-0 text-purple-300" />
                                        <span className="truncate font-semibold text-purple-100">
                                          {doc.title}
                                        </span>
                                        <span className="shrink-0 rounded border border-purple-400/30 bg-purple-500/15 px-1 py-0.2 font-mono text-[9.5px] text-purple-200">
                                          .{doc.format}
                                        </span>
                                        {doc.storageKind === 'filesystem' && (
                                          <span className="shrink-0 rounded border border-cyan-400/35 bg-cyan-500/12 px-1 py-0.2 text-[9px] text-cyan-200">
                                            로컬 파일
                                          </span>
                                        )}
                                        {doc.sourceTaskId && (
                                          <span className="shrink-0 rounded border border-emerald-400/35 bg-emerald-500/12 px-1 py-0.2 text-[9px] text-emerald-200">
                                            서명 보고서
                                          </span>
                                        )}
                                      </button>
                                      <div className="flex shrink-0 items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void handleEditDocument(
                                              selectedProject.id,
                                              doc
                                            )
                                          }
                                          className="rounded border border-purple-400/30 px-1.5 py-0.5 text-[10px] text-purple-200 hover:bg-purple-500/20 cursor-pointer"
                                        >
                                          편집
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            onDeleteReferenceDocument(
                                              selectedProject.id,
                                              doc.id
                                            );
                                            if (selectedDocId === doc.id) {
                                              setSelectedDocId(null);
                                            }
                                            setFeedback('자료를 삭제했습니다.');
                                          }}
                                          aria-label="자료 삭제"
                                          className="rounded border border-rose-500/35 p-1 text-rose-200 hover:bg-rose-500/20 cursor-pointer"
                                        >
                                          <Trash2 className="h-3 w-3" />
                                        </button>
                                      </div>
                                    </div>

                                    {doc.fileName && (
                                      <div className="mt-0.5 truncate pl-5 font-mono text-[10px] text-slate-400">
                                        {doc.fileName}
                                      </div>
                                    )}

                                    {isViewing && (
                                      <pre className="mt-2 max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-purple-400/20 bg-[#0b0816] p-2.5 font-mono text-[11px] leading-relaxed text-slate-200">
                                        {isLoadingBody
                                          ? '로컬 파일 내용을 불러오는 중...'
                                          : displayBody || '(내용 없음)'}
                                      </pre>
                                    )}
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </section>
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
                          <option value="shared_support">공용 지원 (멀티)</option>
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
                                    <option value="shared_support">공용 지원 (멀티)</option>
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
