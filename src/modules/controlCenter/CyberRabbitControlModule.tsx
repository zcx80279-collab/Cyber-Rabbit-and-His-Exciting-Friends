import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Settings,
} from 'lucide-react';
import {
  ApprovalModal,
  type PendingApprovalAction,
} from './components/ApprovalModal.tsx';
import {
  CentralCommandPanel,
  HandoffVerifyModal,
} from './components/CentralCommandPanel.tsx';
import {
  ControlCenterSettingsModal,
  type ControlCenterSettingsTab,
} from './components/ControlCenterSettingsModal.tsx';
import { DepartmentRosterPanel } from './components/DepartmentRosterPanel.tsx';
import { useEmployeeUsageLimits } from './hooks/useEmployeeUsageLimits.ts';
import type { EmployeeUsageLimitsMap } from './types/usageLimits.ts';
import { PLAN_APPROVAL_REASON } from './engine/chatModePolicy.ts';
import type { AiCollaborationRecord } from './types/controlCenter.ts';
import { CollaborationFlowBar } from './components/CollaborationFlowBar.tsx';
import { collectCollaborationRows } from './components/collaborationBar.ts';
import { DevVillageView } from './components/DevVillageView.tsx';
import { MessageFlowLogPanel } from './components/MessageFlowLogPanel.tsx';
import { RightOperationsPanel } from './components/RightOperationsPanel.tsx';
import { WorkPlanModal } from './components/WorkPlanModal.tsx';
import { WorkPlanPanel } from './components/WorkPlanPanel.tsx';
import {
  getTaskDisplayGroup,
  type ControlCenterSelection,
} from './components/controlCenterAssets.ts';
import {
  excludeConversationParticipant,
  getChiefAgent,
  mergeConversationParticipants,
  resolveConversationDispatchPlan,
  resolvePrimaryConversationAgent,
} from './engine/callRoutingPolicy.ts';
import {
  buildControlCenterDataReference,
  type ControlCenterDataReferenceSnapshot,
} from './engine/controlCenterDataReference.ts';
import { CentralControlEngine, normalizeTaskProject } from './engine/centralEngine.ts';
import {
  deriveTaskTitle,
  getChatModeMeta,
  isOpenWorkOrderStatus,
} from './engine/chatModePolicy.ts';
import {
  formatPipelinePreview,
  hydratePipelineConfigs,
  resolvePipelineTrackForTask,
  toTaskPipelineExecution,
} from './engine/pipelineEngine.ts';
import {
  DEFAULT_LAYOUT_PREFERENCES,
  LAYOUT_BOUNDS,
  clampLayoutPreferences,
} from './engine/governancePolicy.ts';
import {
  defaultRuntimeBridge,
  getRemotePcBaseUrl,
  isAndroidRuntime,
  setRemotePcBaseUrl,
  type RuntimeBridge,
} from './runtime/runtimeBridge.ts';
import {
  createInitialStore,
  createSharedRepository,
  type SharedStorageProvider,
} from './storage/sharedRepository.ts';
import {
  createDesktopReferenceLibraryFsAdapter,
  ensureProjectSubfolder,
  listProjectDiskDocuments,
  readProjectDiskDocument,
  sanitizeWindowsEntryName,
  saveSignedReportToProjectFolder,
  writeManualDocumentToProjectFolder,
} from './storage/referenceLibraryStorage.ts';
import type {
  AIAgentConfig,
  AIServiceId,
  AgentDetailedSettings,
  AgentPersonalGuideline,
  ChatAttachment,
  ChatMode,
  CodingWorkspacePolicy,
  ControlCenterLayoutPreferences,
  DepartmentId,
  GeneralTeamPolicy,
  HandoffRecord,
  PipelineConfigMap,
  ProjectStoragePaths,
  Rank,
  ReferenceDocumentFormat,
  ReferenceProject,
  RuntimeInfo,
  SavedDeliverable,
  SharedControlStore,
  StorageDriveKey,
  StorageVaultKind,
  TaskStatus,
  TeamPromptId,
  WorkLogEntry,
  WorkPlanRecord,
} from './types/controlCenter.ts';
import { detectLocalBackupDriver } from '../../utils/localBackupPlatform.ts';
import './controlCenter.css';

export interface CyberRabbitControlModuleProps {
  runtimeBridge?: RuntimeBridge;
  storageProvider?: SharedStorageProvider;
  windowTitle?: string;
  /**
   * [후속 담당자 연동 콜백]
   * ControlCenterWindow로부터 전달받아 직원별 한도 조회(`quotaByAgentId`) 및
   * 업무 배정 가능 여부(`assignmentByAgentId`) 정규화 스냅샷을 외부로 전달합니다.
   */
  onDataReferenceChange?: (snapshot: ControlCenterDataReferenceSnapshot) => void;
}

type ActiveModal = 'none' | 'settings' | 'handoff' | 'work_plan';

const EMPTY_DELIVERABLES: SavedDeliverable[] = [];
const EMPTY_WORK_LOGS: WorkLogEntry[] = [];
const EMPTY_HANDOFFS: HandoffRecord[] = [];
const EMPTY_REFERENCE_LIBRARY: ReferenceProject[] = [];
const EMPTY_WORK_PLANS: WorkPlanRecord[] = [];
// Live usage limits feed only the settings "한도" tab; the engine data reference stays on
// the local 90% / 429 policy, so routing and auto clock-out behave as before.
const ENGINE_USAGE_LIMITS: EmployeeUsageLimitsMap = {};
const CHAT_AUTO_CLEANUP_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/** 사용자가 직접 입력한 지시를 공용 기억의 원본 기록에 남깁니다. 실패해도 업무는 진행합니다. */
function recordUserInstruction(text: string | undefined, taskId?: string): void {
  if (!text?.trim()) return;
  void fetch('/api/control-center/records/instruction', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ text, taskId }),
  }).catch(() => {});
}

async function postMailboxLetter(letter: {
  from: AIServiceId | 'admin';
  to: AIServiceId | 'admin';
  kind: 'task_assign' | 'result';
  subject: string;
  body: string;
  dedupeKey?: string;
}): Promise<void> {
  try {
    await fetch('/api/control-center/mailbox/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(letter),
    });
  } catch {
    // offline / preview
  } finally {
    window.dispatchEvent(new Event('cc-mailbox-updated'));
  }
}

type TaskProject = NonNullable<import('./types/controlCenter.ts').TaskRecord['project']>;

const PROJECT_DIRECTIVES: Record<string, string> = {
  os: '[작업 대상] 사이버 토끼 OS\n작업 저장소: https://github.com/zcx80279-collab/Magic-Rabbit\n이 저장소에서만 작업하세요.',
  diary: '[작업 대상] 사이버 다이어리\n작업 저장소: https://github.com/zcx80279-collab/Magic-Rabbit--K2\n이 저장소에서만 작업하세요.',
  lovey: '[작업 대상] 러비러비톡\n작업 저장소: https://github.com/zcx80279-collab/LuvyLuvyTaik\n이 저장소에서만 작업하세요.',
  etc: '[작업 대상] 기타. 커밋, push, 워크플로 실행을 하지 마세요.',
};

export function CyberRabbitControlModule({
  runtimeBridge = defaultRuntimeBridge,
  storageProvider,
  windowTitle = 'AI 중앙통제실',
  onDataReferenceChange,
}: CyberRabbitControlModuleProps) {
  const [store, setStore] = useState<SharedControlStore>(() =>
    createInitialStore()
  );
  const [runtimeInfo, setRuntimeInfo] = useState<RuntimeInfo | null>(null);
  const [probing, setProbing] = useState<boolean>(true);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [sessionApproved, setSessionApproved] = useState<boolean>(false);
  const [pendingApproval, setPendingApproval] =
    useState<PendingApprovalAction | null>(null);
  const [uiNotice, setUiNotice] = useState<string | null>(null);
  const [personalityAgentId, setPersonalityAgentId] = useState<AIServiceId | null>(null);
  const [personalityDraft, setPersonalityDraft] = useState<string>('');
  const [personalitySaving, setPersonalitySaving] = useState(false);
  const [selection, setSelection] = useState<ControlCenterSelection>({
    scope: 'all',
  });
  const [overrideSpeakerId, setOverrideSpeakerId] =
    useState<AIServiceId | null>(null);
  const [invitedAgentIds, setInvitedAgentIds] = useState<AIServiceId[]>([]);
  const [activeModal, setActiveModal] = useState<ActiveModal>('none');
  const [settingsTab, setSettingsTab] =
    useState<ControlCenterSettingsTab>('connections');
  const [activeWorkPlanId, setActiveWorkPlanId] = useState<string | null>(null);
  const [workPlanSessionKey, setWorkPlanSessionKey] = useState<number>(0);
  // 남은 한도 조회: 설정 > 한도 탭이 열려 있을 때만 30초 주기로 폴링합니다 (백그라운드 폴링 없음).
  const isQuotaTabOpen = activeModal === 'settings' && settingsTab === 'quota';
  const {
    usageLimits,
    actionPendingById: usageActionPendingById,
    actionErrorById: usageActionErrorById,
    refreshUsageLimits,
    startAutoRefresh: handleStartUsageAutoRefresh,
    stopAutoRefresh: handleStopUsageAutoRefresh,
    checkNow: handleCheckUsageNow,
  } = useEmployeeUsageLimits({ enabled: isQuotaTabOpen });
  const [linkedTaskId, setLinkedTaskId] = useState<string | null>(null);

  // Live drag-resize preview state (only persists to SharedControlStore once on pointerup)
  const [dragWidths, setDragWidths] = useState<{
    left?: number;
    right?: number;
  } | null>(null);
  const dragWidthsRef = useRef<{ left?: number; right?: number } | null>(null);
  const resizeCleanupRef = useRef<(() => void) | null>(null);

  const fsAdapter = useMemo(
    () => createDesktopReferenceLibraryFsAdapter(),
    []
  );
  const engineRef = useRef<CentralControlEngine | null>(null);
  const storeRef = useRef<SharedControlStore>(store);
  storeRef.current = store;

  useEffect(() => {
    if (!onDataReferenceChange) return;
    onDataReferenceChange(
      buildControlCenterDataReference(
        store,
        ENGINE_USAGE_LIMITS,
        linkedTaskId ?? undefined
      )
    );
  }, [onDataReferenceChange, store, linkedTaskId]);

  useEffect(() => {
    let mounted = true;
    const repo = storageProvider ?? createSharedRepository(runtimeBridge);

    async function bootstrap() {
      setProbing(true);
      try {
        const [rt, loadedStore] = await Promise.all([
          runtimeBridge.getRuntimeInfo(),
          repo.load(),
        ]);
        if (!mounted) return;
        setRuntimeInfo(rt);

        const engine = new CentralControlEngine({
          initialStore: loadedStore,
          storage: repo,
          bridge: runtimeBridge,
          onStoreChange: (next) => {
            if (mounted) {
              setStore(next);
            }
          },
          readDiskReferenceDocument: async (project, doc) => {
            const rootDir = engineRef.current?.getStore().referenceStorageDir;
            if (!rootDir || !doc.fileName || !fsAdapter.isAvailable()) {
              return null;
            }
            const folderName =
              project.folderName ||
              sanitizeWindowsEntryName(project.name, 'project');
            try {
              return await readProjectDiskDocument(
                fsAdapter,
                rootDir,
                folderName,
                doc.fileName
              );
            } catch {
              return null;
            }
          },
        });
        engineRef.current = engine;
        // 업무 완료/오류 시 보고서를 우체통에 등록
        engine.onManualTaskFinished = (info) => {
          void postMailboxLetter({
            from: info.agentIds[0] ?? 'admin',
            to: 'admin',
            kind: 'result',
            subject: `[${info.status === 'NEEDS_USER_CONFIRMATION' ? '완료 보고' : info.status === 'WORK_CONFIRMATION_REQUESTED' ? (info.summary.includes(PLAN_APPROVAL_REASON) ? '계획 승인 요청' : '업무 확인 요청') : info.status === 'STOPPED' ? '중지 보고' : '오류 보고'}] ${info.title}`,
            body: `${info.summary}\n\n${info.report}`,
            dedupeKey: `report_${info.taskId}_${Date.now()}`,
          });
        };
        await engine.runScheduledChatCleanup();
        setStore(engine.getStore());
        await engine.refreshConnectorProbes();

        // Sync disk index metadata for existing projects if storage folder is already set
        const currentStore = engine.getStore();
        if (
          mounted &&
          currentStore.referenceStorageDir &&
          fsAdapter.isAvailable()
        ) {
          for (const proj of currentStore.referenceLibrary ?? []) {
            const folderName =
              proj.folderName || sanitizeWindowsEntryName(proj.name, 'project');
            const diskFiles = await listProjectDiskDocuments(
              fsAdapter,
              currentStore.referenceStorageDir,
              folderName
            );
            if (mounted) {
              await engine.syncProjectDiskDocuments(proj.id, diskFiles);
            }
          }
        }
      } catch (err: unknown) {
        if (mounted) {
          setUiNotice(
            err instanceof Error
              ? err.message
              : '초기화 중 오류가 발생했습니다.'
          );
        }
      } finally {
        if (mounted) setProbing(false);
      }
    }

    void bootstrap();
    const cleanupTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void engineRef.current?.runScheduledChatCleanup();
    }, CHAT_AUTO_CLEANUP_CHECK_INTERVAL_MS);

    return () => {
      mounted = false;
      window.clearInterval(cleanupTimer);
      resizeCleanupRef.current?.();
      engineRef.current?.abortCurrentExecution();
    };
  }, [runtimeBridge, storageProvider, fsAdapter]);

  // ControlCenterSettingsModal('settings') and WorkPlanModal('work_plan') manage their own Escape listeners.
  // Here we handle Escape for pendingApproval (highest priority overlay) and HandoffVerifyModal('handoff') without duplicate listeners.
  useEffect(() => {
    const hasPendingApproval = pendingApproval !== null;
    if (!hasPendingApproval && activeModal !== 'handoff') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (hasPendingApproval) {
        e.stopImmediatePropagation();
        setPendingApproval(null);
        return;
      }
      setActiveModal('none');
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [activeModal, pendingApproval]);

  const layoutPrefs: ControlCenterLayoutPreferences = useMemo(
    () =>
      clampLayoutPreferences(
        store.layoutPreferences ?? DEFAULT_LAYOUT_PREFERENCES
      ),
    [store.layoutPreferences]
  );

  const effectiveLeftWidth = dragWidths?.left ?? layoutPrefs.leftWidth;
  const effectiveRightWidth = dragWidths?.right ?? layoutPrefs.rightWidth;

  const startResize = useCallback(
    (side: 'left' | 'right', event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      resizeCleanupRef.current?.();

      const startX = event.clientX;
      const startWidth =
        side === 'left' ? layoutPrefs.leftWidth : layoutPrefs.rightWidth;

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const delta = moveEvent.clientX - startX;
        const raw = side === 'left' ? startWidth + delta : startWidth - delta;
        const clamped =
          side === 'left'
            ? Math.max(
                LAYOUT_BOUNDS.minLeftWidth,
                Math.min(LAYOUT_BOUNDS.maxLeftWidth, Math.round(raw))
              )
            : Math.max(
                LAYOUT_BOUNDS.minRightWidth,
                Math.min(LAYOUT_BOUNDS.maxRightWidth, Math.round(raw))
              );
        const nextPreview =
          side === 'left' ? { left: clamped } : { right: clamped };
        dragWidthsRef.current = nextPreview;
        setDragWidths(nextPreview);
      };

      const finishResize = () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', finishResize);
        window.removeEventListener('pointercancel', finishResize);
        resizeCleanupRef.current = null;

        const finalPreview = dragWidthsRef.current;
        dragWidthsRef.current = null;
        setDragWidths(null);

        if (finalPreview) {
          const patch: Partial<ControlCenterLayoutPreferences> = {};
          if (typeof finalPreview.left === 'number') {
            patch.leftWidth = finalPreview.left;
          }
          if (typeof finalPreview.right === 'number') {
            patch.rightWidth = finalPreview.right;
          }
          void engineRef.current?.updateLayoutPreferences(patch);
        }
      };

      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', finishResize);
      window.addEventListener('pointercancel', finishResize);
      resizeCleanupRef.current = () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', finishResize);
        window.removeEventListener('pointercancel', finishResize);
      };
    },
    [layoutPrefs.leftWidth, layoutPrefs.rightWidth]
  );

  const handleToggleLeftPanel = useCallback(() => {
    const next = !layoutPrefs.leftCollapsed;
    void engineRef.current?.updateLayoutPreferences({
      leftCollapsed: next,
    });
  }, [layoutPrefs.leftCollapsed]);

  const handleToggleRightPanel = useCallback(() => {
    const next = !layoutPrefs.rightCollapsed;
    void engineRef.current?.updateLayoutPreferences({
      rightCollapsed: next,
    });
  }, [layoutPrefs.rightCollapsed]);

  const handleRefreshProbe = useCallback(async () => {
    if (!engineRef.current) return;
    setProbing(true);
    try {
      await engineRef.current.refreshConnectorProbes();
    } finally {
      setProbing(false);
    }
  }, []);

  const handleCloseModal = useCallback(() => {
    setActiveModal('none');
  }, []);

  const handleCancelApproval = useCallback(() => {
    setPendingApproval(null);
  }, []);

  const handleRefreshProbeAction = useCallback(() => {
    void handleRefreshProbe();
  }, [handleRefreshProbe]);

  const handleRefreshUsageLimitsAction = useCallback(() => {
    void refreshUsageLimits();
  }, [refreshUsageLimits]);

  const handleStartUsageAutoRefreshAction = useCallback(
    (agentId: AIServiceId, intervalMinutes?: number) => {
      void handleStartUsageAutoRefresh(agentId, intervalMinutes);
    },
    [handleStartUsageAutoRefresh]
  );

  const handleStopUsageAutoRefreshAction = useCallback(
    (agentId: AIServiceId) => {
      void handleStopUsageAutoRefresh(agentId);
    },
    [handleStopUsageAutoRefresh]
  );

  const handleCheckUsageNowAction = useCallback(
    (agentId: AIServiceId) => {
      void handleCheckUsageNow(agentId);
    },
    [handleCheckUsageNow]
  );

  const chiefAgent = useMemo(() => getChiefAgent(store.agents), [store.agents]);
  // 서버 업무 지시서(우편함) 흐름의 협업 기록도 막대에 함께 보여 줍니다.
  const [workOrderCollabSources, setWorkOrderCollabSources] = useState<
    Array<{ collaborations?: AiCollaborationRecord[] }>
  >([]);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const res = await fetch('/api/control-center/work-orders', { credentials: 'same-origin' });
        if (!res.ok) return;
        const data = (await res.json()) as { orders?: Array<{ collaborations?: AiCollaborationRecord[] }> };
        if (!cancelled) {
          setWorkOrderCollabSources(
            (data.orders ?? []).filter((o) => (o.collaborations?.length ?? 0) > 0)
          );
        }
      } catch {
        /* 서버가 없으면 화면 흐름 기록만 보여 줍니다. */
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);
  const collaborationRows = useMemo(
    () => collectCollaborationRows([...store.tasks, ...workOrderCollabSources]),
    [store.tasks, workOrderCollabSources]
  );

  const primaryTargetAgent = useMemo(
    () =>
      resolvePrimaryConversationAgent(
        store.agents,
        selection,
        overrideSpeakerId
      ),
    [store.agents, selection, overrideSpeakerId]
  );

  const participantAgentIds = useMemo(
    () => mergeConversationParticipants(primaryTargetAgent?.id, invitedAgentIds),
    [primaryTargetAgent?.id, invitedAgentIds]
  );

  const handleRosterSelect = useCallback((next: ControlCenterSelection) => {
    setSelection(next);
    setOverrideSpeakerId(null);
    if (next.scope === 'agent') {
      // Clicking an employee profile on the left starts a solo conversation without deleting existing history
      setInvitedAgentIds([]);
    }
  }, []);

  const handleMessageFilterSelect = useCallback(
    (next: ControlCenterSelection) => {
      setSelection(next);
      if (next.scope === 'agent') {
        setOverrideSpeakerId(null);
      }
    },
    []
  );

  const handleCallChief = useCallback(() => {
    setSelection({ scope: 'all' });
    setOverrideSpeakerId(null);
    setInvitedAgentIds([]);
  }, []);

  const handleInviteParticipant = useCallback(
    (agentId: AIServiceId) => {
      const currentPrimaryId = primaryTargetAgent?.id ?? chiefAgent?.id;
      setInvitedAgentIds((prev) => {
        const merged = mergeConversationParticipants(currentPrimaryId, prev, [
          agentId,
        ]);
        return currentPrimaryId
          ? merged.filter((id) => id !== currentPrimaryId)
          : merged;
      });
    },
    [chiefAgent?.id, primaryTargetAgent?.id]
  );

  const handleFocusParticipant = useCallback(
    (agentId: AIServiceId) => {
      const prevPrimaryId = primaryTargetAgent?.id;
      setOverrideSpeakerId(agentId);
      setInvitedAgentIds((prev) => {
        const merged = mergeConversationParticipants(prevPrimaryId, prev, [
          agentId,
        ]);
        return merged.filter((id) => id !== agentId);
      });
    },
    [primaryTargetAgent?.id]
  );

  const handleExcludeParticipant = useCallback(
    (agentId: AIServiceId) => {
      const currentPrimaryId = primaryTargetAgent?.id;
      const result = excludeConversationParticipant({
        targetToExclude: agentId,
        primaryId: currentPrimaryId,
        invitedIds: invitedAgentIds,
        chiefId: chiefAgent?.id,
      });
      setInvitedAgentIds(result.nextInvitedIds);
      if (currentPrimaryId === agentId) {
        if (selection.scope === 'agent' && selection.agentId === agentId) {
          if (result.nextPrimaryId && result.nextPrimaryId !== chiefAgent?.id) {
            setSelection({ scope: 'agent', agentId: result.nextPrimaryId });
          } else {
            setSelection({ scope: 'all' });
          }
          setOverrideSpeakerId(null);
        } else {
          setOverrideSpeakerId(result.nextPrimaryId ?? null);
        }
      }
    },
    [chiefAgent?.id, invitedAgentIds, primaryTargetAgent?.id, selection]
  );

  const executeDispatch = useCallback(
    async (
      params: {
        commandText: string;
        chatMode: ChatMode;
        linkedTaskId?: string | null;
        maxHops: number;
      },
      approved: boolean
    ) => {
      if (!engineRef.current) return;
      setUiNotice(null);
      setIsRunning(true);
      try {
        const currentAgents = storeRef.current.agents;
        const currentPrimaryId = primaryTargetAgent?.id ?? chiefAgent?.id;
        const plan = resolveConversationDispatchPlan({
          agents: currentAgents,
          chatMode: params.chatMode,
          primaryTargetId: currentPrimaryId,
          invitedAgentIds,
          commandText: params.commandText,
        });

        // Add `@직원명` targets into active participants while preserving existing ones
        if (plan.mentionedAgentIds.length > 0) {
          setInvitedAgentIds((prev) => {
            const merged = mergeConversationParticipants(
              currentPrimaryId,
              prev,
              plan.mentionedAgentIds
            );
            return currentPrimaryId
              ? merged.filter((id) => id !== currentPrimaryId)
              : merged;
          });
        }

        recordUserInstruction(params.commandText, params.linkedTaskId ?? undefined);
        const result = await engineRef.current.dispatchCommand({
          commandText: params.commandText,
          targetMode: plan.targetMode,
          targetAiId: plan.targetAiId,
          chatMode: params.chatMode,
          linkedTaskId: params.linkedTaskId,
          maxHops: params.maxHops,
          userApprovedExecution: approved,
          explicitTargetAgentIds: plan.explicitTargetAgentIds,
          participantAgentIds: plan.nextParticipantIds,
          conversationOwnerId:
            selection.scope === 'agent' ? selection.agentId : undefined,
          mentionedAgentIds: plan.mentionedAgentIds,
        });
        if (result?.skippedDuplicate) {
          setUiNotice(
            '동일한 업무 지시가 이미 등록되어 있어 중복 등록을 방지했습니다.'
          );
        } else if (result?.attachedToExistingTask) {
          setUiNotice(
            '기존 업무에 추가 설명·수정 요청을 연결해 진행했습니다. (중복 업무 생성 안 함)'
          );
        }
      } catch (err: unknown) {
        setUiNotice(err instanceof Error ? err.message : '요청 실행 오류');
      } finally {
        setIsRunning(false);
      }
    },
    [chiefAgent?.id, invitedAgentIds, primaryTargetAgent?.id, selection]
  );

  const handleDispatchRequest = useCallback(
    (params: {
      commandText: string;
      chatMode: ChatMode;
      linkedTaskId?: string | null;
      maxHops: number;
    }) => {
      if (sessionApproved) {
        void executeDispatch(params, true);
        return;
      }

      const plan = resolveConversationDispatchPlan({
        agents: storeRef.current.agents,
        chatMode: params.chatMode,
        primaryTargetId: primaryTargetAgent?.id ?? chiefAgent?.id,
        invitedAgentIds,
        commandText: params.commandText,
      });
      const modeLabel = getChatModeMeta(params.chatMode).label;
      const targetNames = plan.previewTargetAgents
        .map((a) => `${a.name} ${a.rank}`)
        .join(', ');
      setPendingApproval({
        title: `${modeLabel} 실행 승인 (${targetNames || plan.targetMode})`,
        description:
          params.chatMode === 'work_order'
            ? params.linkedTaskId
              ? '연결된 기존 업무에 추가 설명/수정 요청을 전달합니다. (새 업무 중복 생성 안 함)'
              : '선택한 대상 AI 서비스에 확정된 업무 지시를 전달하고 우측 업무 지시 패널에 등록합니다.'
            : `지정된 대상 AI(${targetNames || 'GPT 부장'})에게 [${modeLabel}] 메시지를 전달합니다. (업무 목록에 등록되지 않음)`,
        targetAgents: plan.previewTargetAgents,
        promptPreview: params.commandText,
        onConfirm: (rememberForSession) => {
          if (rememberForSession) {
            setSessionApproved(true);
          }
          setPendingApproval(null);
          void executeDispatch(params, true);
        },
      });
    },
    [
      chiefAgent?.id,
      executeDispatch,
      invitedAgentIds,
      primaryTargetAgent?.id,
      sessionApproved,
    ]
  );

  const executeHandoff = useCallback(
    async (
      params: {
        fromAiId: AIServiceId;
        toAiId: AIServiceId;
        messageText: string;
      },
      approved: boolean
    ) => {
      if (!engineRef.current) return;
      setUiNotice(null);
      setIsRunning(true);
      try {
        await engineRef.current.verifyInterAiHandoff({
          ...params,
          userApprovedExecution: approved,
        });
      } catch (err: unknown) {
        setUiNotice(err instanceof Error ? err.message : '메시지 전달 오류');
      } finally {
        setIsRunning(false);
      }
    },
    []
  );

  const handleVerifyHandoffRequest = useCallback(
    (params: {
      fromAiId: AIServiceId;
      toAiId: AIServiceId;
      messageText: string;
    }) => {
      if (sessionApproved) {
        void executeHandoff(params, true);
        return;
      }

      const targets = storeRef.current.agents.filter(
        (a) => a.id === params.fromAiId || a.id === params.toAiId
      );
      setPendingApproval({
        title: 'AI 간 메시지 전달 검증 승인',
        description:
          '송신 AI에서 수신 AI로 공통 메시지(CommonAIMessage) 규격을 통해 전달 검증을 실행합니다.',
        targetAgents: targets,
        promptPreview: params.messageText,
        onConfirm: (rememberForSession) => {
          if (rememberForSession) {
            setSessionApproved(true);
          }
          setPendingApproval(null);
          void executeHandoff(params, true);
        },
      });
    },
    [executeHandoff, sessionApproved]
  );

  // Control Center independent Settings Modal (NEVER triggers main OS settings)
  const handleOpenControlCenterSettings = useCallback(
    (tab?: ControlCenterSettingsTab) => {
      if (tab) {
        setSettingsTab(tab);
      }
      setActiveModal('settings');
    },
    []
  );

  const handleOpenHandoffModal = useCallback(() => {
    setActiveModal('handoff');
  }, []);

  const handleToggleManualWorkStatus = useCallback(
    (id: AIServiceId, next: '근무 중' | '퇴근') => {
      void engineRef.current?.setManualWorkStatus(id, next);
    },
    []
  );

  const handleSelectAgentModel = useCallback(
    (agentId: AIServiceId, modelId: string) => {
      void engineRef.current?.setSelectedModelForAgent(agentId, modelId);
    },
    []
  );

  const handleResetRecords = useCallback(() => {
    void engineRef.current?.resetAllRecords();
  }, []);

  const handleDeleteTask = useCallback((taskId: string) => {
    void engineRef.current?.deleteTask(taskId);
    setLinkedTaskId((prev) => (prev === taskId ? null : prev));
    void fetch('/api/control-center/connectors/reset-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
      credentials: 'same-origin',
    })
      .then(() => {
        setUiNotice('업무를 삭제하고 오류 상태를 초기화했습니다.');
      })
      .catch(() => {});
  }, []);

  const handleDeleteSavedDeliverable = useCallback((deliverableId: string) => {
    void engineRef.current?.deleteSavedDeliverable(deliverableId);
  }, []);

  const handleClearAllSavedDeliverables = useCallback(() => {
    void engineRef.current?.clearAllSavedDeliverables().then(() => {
      setUiNotice('업무 저장 목록을 전체 삭제했습니다.');
    });
  }, []);

  const handleClearErrors = useCallback(() => {
    void engineRef.current?.clearErrors().then(() => {
      setUiNotice('최근 오류 기록을 삭제했습니다.');
    });
  }, []);

  const handleBackupWorkArchive = useCallback(async () => {
    const current = storeRef.current;
    const tasks = current.tasks ?? [];
    const savedDeliverables = current.savedDeliverables ?? [];
    const workLogs = current.workLogs ?? [];
    const handoffRecords = current.handoffRecords ?? [];

    const payload = {
      type: 'CYBER_RABBIT_CONTROL_CENTER_WORK_BACKUP',
      version: 1,
      exportedAt: new Date().toISOString(),
      summary: {
        tasksCount: tasks.length,
        savedDeliverablesCount: savedDeliverables.length,
        workLogsCount: workLogs.length,
        handoffRecordsCount: handoffRecords.length,
      },
      tasks,
      savedDeliverables,
      workLogs,
      handoffRecords,
    };

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const defaultFileName = `cyberrabbit-control-center-backup-${stamp}.json`;

    try {
      const adapter = detectLocalBackupDriver();
      const result = await adapter.manualBackupSave({
        content: JSON.stringify(payload, null, 2),
        defaultFileName,
      });
      if (result.canceled) return;
      if (result.ok) {
        const locationLabel = result.filePath || result.fileName || defaultFileName;
        setUiNotice(
          `업무 백업이 완료되었습니다: ${locationLabel} (업무 ${tasks.length}건, 저장 ${savedDeliverables.length}건, 작업일지 ${workLogs.length}건, 인수인계 ${handoffRecords.length}건)`
        );
      } else {
        setUiNotice(result.error || '업무 백업 저장에 실패했습니다.');
      }
    } catch (err: unknown) {
      setUiNotice(
        err instanceof Error ? err.message : '업무 백업 저장 중 오류가 발생했습니다.'
      );
    }
  }, []);

  const handleAbort = useCallback(() => {
    engineRef.current?.abortCurrentExecution();
  }, []);

  const handleApprovePending = useCallback(() => {
    pendingApproval?.onConfirm(false);
  }, [pendingApproval]);

  const handleRejectPending = useCallback(() => {
    setPendingApproval(null);
  }, []);

  const handleLinkTaskForFollowUp = useCallback((taskId: string) => {
    setLinkedTaskId((prev) => (prev === taskId ? null : taskId));
  }, []);

  const handleClearLinkedTask = useCallback(() => {
    setLinkedTaskId(null);
  }, []);

  const handleUpdateTaskStatus = useCallback(
    (taskId: string, nextStatus: TaskStatus) => {
      void engineRef.current?.updateTaskStatus(taskId, nextStatus);
      if (!isOpenWorkOrderStatus(nextStatus)) {
        setLinkedTaskId((prev) => (prev === taskId ? null : prev));
      }
    },
    []
  );

  const handleAddWorkLog = useCallback(
    (params: {
      taskId: string;
      agentIds?: AIServiceId[];
      receivedInstruction?: string;
      workSummary: string;
      modifiedFiles: string[];
      testVerificationResult: string;
      unresolvedErrors: string;
      handoffNoteForNextAgent: string;
      artifactPath: string;
      sourceVersion?: string;
    }) => {
      void engineRef.current?.addWorkLog(params);
    },
    []
  );

  const handleAddHandoffRecord = useCallback(
    (params: {
      taskId: string;
      fromAgentId: AIServiceId | 'USER';
      toAgentId?: AIServiceId;
      orderedBy?: AIServiceId | 'USER';
      reason?: string;
      workLogId?: string;
      acknowledgedByNextAgent?: boolean;
      summary: string;
      nextAction: string;
      artifactPath?: string;
      markHandoffWaiting?: boolean;
    }) => {
      void engineRef.current?.addHandoffRecord(params).catch((err: unknown) => {
        setUiNotice(
          err instanceof Error
            ? err.message
            : '인수인계 기록 저장 중 오류가 발생했습니다.'
        );
      });
    },
    []
  );

  const handleCompleteAndArchiveTask = useCallback(
    (params: {
      taskId: string;
      finalReport?: string;
      artifactReferences?: string[];
    }) => {
      void engineRef.current?.completeAndArchiveTask(params);
      setLinkedTaskId((prev) => (prev === params.taskId ? null : prev));
    },
    []
  );

  const handleSignAndArchiveTask = useCallback(
    (params: {
      taskId: string;
      finalReport?: string;
      artifactReferences?: string[];
      projectId?: string;
      format?: ReferenceDocumentFormat;
    }) => {
      const engine = engineRef.current;
      if (!engine) return;
      const currentBeforeSign = storeRef.current;
      const resolvedProjectId =
        params.projectId ??
        currentBeforeSign.defaultReportProjectId ??
        currentBeforeSign.referenceLibrary?.[0]?.id;

      void engine
        .signAndArchiveTask({
          ...params,
          projectId: resolvedProjectId,
          actorId: 'USER',
        })
        .then(async (saved) => {
          if (!saved) return;
          setLinkedTaskId((prev) => (prev === params.taskId ? null : prev));

          const latestStore = engine.getStore();
          const rootDir = latestStore.referenceStorageDir;
          const targetProject = resolvedProjectId
            ? (latestStore.referenceLibrary ?? []).find(
                (p) => p.id === resolvedProjectId
              )
            : undefined;

          // Only save to filesystem when administrator explicitly configured a storage folder
          if (rootDir && targetProject && fsAdapter.isAvailable()) {
            const reportFormat =
              params.format ?? latestStore.referenceReportFormat ?? 'md';
            const agentLabels: Partial<Record<AIServiceId, string>> = {};
            for (const a of latestStore.agents) {
              agentLabels[a.id] = `${a.name} ${a.rank}`;
            }
            try {
              const exportRes = await saveSignedReportToProjectFolder({
                adapter: fsAdapter,
                rootDir,
                project: targetProject,
                deliverable: saved,
                format: reportFormat,
                agentLabels,
              });
              if (exportRes.saved && exportRes.fileName && exportRes.filePath) {
                await engine.recordSignedReportExport({
                  taskId: saved.taskId,
                  projectId: targetProject.id,
                  title: saved.title,
                  fileName: exportRes.fileName,
                  filePath: exportRes.filePath,
                  format: reportFormat,
                });
                setUiNotice(
                  `관리자 서명 완료 및 프로젝트 보고서 저장: ${exportRes.filePath}`
                );
                return;
              }
              if (exportRes.skippedDuplicate) {
                setUiNotice(
                  `관리자 서명 완료 (기존 보고서 파일 유지${exportRes.filePath ? `: ${exportRes.filePath}` : ''})`
                );
                return;
              }
            } catch (exportErr: unknown) {
              setUiNotice(
                `관리자 서명 및 업무 저장은 완료되었으나 로컬 보고서 저장에 실패했습니다: ${
                  exportErr instanceof Error
                    ? exportErr.message
                    : String(exportErr)
                }`
              );
              return;
            }
          }

          setUiNotice('관리자 서명을 완료하여 업무 저장에 등록했습니다.');
        })
        .catch((err: unknown) => {
          setUiNotice(
            err instanceof Error
              ? err.message
              : '업무 서명 처리 중 오류가 발생했습니다.'
          );
        });
    },
    [fsAdapter]
  );

  const handleSignTaskFromChat = useCallback(
    (taskId: string) => {
      handleSignAndArchiveTask({ taskId });
    },
    [handleSignAndArchiveTask]
  );

  const handleDiscardTask = useCallback((taskId: string) => {
    void engineRef.current
      ?.discardTask({ taskId, actorId: 'USER' })
      .then((discarded) => {
        if (discarded) {
          setLinkedTaskId((prev) => (prev === taskId ? null : prev));
          void fetch('/api/control-center/connectors/reset-error', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
            credentials: 'same-origin',
          })
            .catch(() => {})
            .finally(() => {
              setUiNotice('업무를 폐기하여 목록에서 제외했습니다.');
            });
        }
      })
      .catch((err: unknown) => {
        setUiNotice(
          err instanceof Error
            ? err.message
            : '업무 폐기 처리 중 오류가 발생했습니다.'
        );
      });
  }, []);

  // Settings modal governance & reference library storage handlers
  const handleSaveUnifiedGuidelines = useCallback((content: string) => {
    return engineRef.current?.saveUnifiedGuidelines(content) ?? Promise.reject(new Error('Control center unavailable'));
  }, []);

  const handleSaveTeamPrompt = useCallback(
    (teamId: TeamPromptId, content: string) => {
      return engineRef.current?.saveTeamPrompt(teamId, content) ?? Promise.reject(new Error('Control center unavailable'));
    },
    []
  );

  // Work Plan CRUD handlers (independent from task assignment/execution)
  const handleCreateWorkPlan = useCallback(() => {
    setActiveWorkPlanId(null);
    setWorkPlanSessionKey((prev) => prev + 1);
    setActiveModal('work_plan');
  }, []);

  const handleOpenWorkPlan = useCallback((planId: string) => {
    setActiveWorkPlanId(planId);
    setWorkPlanSessionKey((prev) => prev + 1);
    setActiveModal('work_plan');
  }, []);

  const handleSaveWorkPlan = useCallback(
    async (params: {
      id?: string;
      title: string;
      content: string;
      assigneeIds?: AIServiceId[];
    }) => {
      const engine = engineRef.current;
      if (!engine) {
        throw new Error('엔진이 초기화되지 않았습니다.');
      }
      const saved = await engine.upsertWorkPlan({
        id: params.id,
        title: params.title,
        content: params.content,
        assigneeIds: params.assigneeIds,
        status: 'SAVED',
      });
      setActiveWorkPlanId(saved.id);
      return saved;
    },
    []
  );

  const handleApproveWorkPlan = useCallback(
    async (params: {
      id?: string;
      title: string;
      content: string;
      assigneeIds?: AIServiceId[];
    }) => {
      const engine = engineRef.current;
      if (!engine) return null;
      const saved = await engine.upsertWorkPlan({
        id: params.id,
        title: params.title,
        content: params.content,
        assigneeIds: params.assigneeIds,
        status: 'APPROVED',
      });
      setActiveWorkPlanId(saved.id);
      return saved;
    },
    []
  );

  const handleRequestWorkPlanRevision = useCallback(
    async (params: { planId: string; revisionRequest: string }) => {
      const engine = engineRef.current;
      if (!engine) {
        return {
          ok: false,
          plan: null,
          error: '엔진이 초기화되지 않았습니다.',
        };
      }
      return engine.requestWorkPlanRevision(params);
    },
    []
  );

  const handleRequestWorkPlanReview = useCallback(
    (params: {
      reviewerId: 'gpt' | 'gemini';
      title: string;
      content: string;
      assigneeIds: AIServiceId[];
    }) => {
      const engine = engineRef.current;
      if (!engine) return;
      const assigneeNames = params.assigneeIds
        .map((id) => storeRef.current.agents.find((a) => a.id === id)?.name ?? id)
        .join(', ');
      const reviewPrompt = `[작업 계획서 검수 요청]\n제목: ${params.title}${
        assigneeNames ? `\n지정 담당자: ${assigneeNames}` : ''
      }\n\n[계획서 초안]\n${params.content}\n\n위 계획서를 검수해서 부족한 단계나 잘못된 부분을 바로잡고, 더 세세하게 보완된 계획서 초안을 작성해 주세요.`;
      setSelection({ scope: 'agent', agentId: params.reviewerId });
      setIsRunning(true);
      void engine
        .dispatchCommand({
          commandText: reviewPrompt,
          targetMode: 'individual',
          targetAiId: params.reviewerId,
          chatMode: 'chat',
          maxHops: 2,
          userApprovedExecution: true,
          explicitTargetAgentIds: [params.reviewerId],
          participantAgentIds: [params.reviewerId],
          conversationOwnerId: params.reviewerId,
        })
        .catch((err: unknown) => {
          setUiNotice(err instanceof Error ? err.message : '검수 요청 오류');
        })
        .finally(() => {
          setIsRunning(false);
        });
    },
    []
  );

  const handleCreateManualTask = useCallback(
    async (params: {
      title: string;
      project: string;
      workerItems: Array<{ agentId: AIServiceId; instruction: string; model?: string }>;
      autoDispatchInstruction?: string;
      priority?: 'urgent' | 'normal' | 'low';
      attachments?: ChatAttachment[];
    }) => {
      const engine = engineRef.current;
      if (!engine) return;

      // 업무 지시서에서 고른 대상의 저장소를 지시문에 못 박는다
      const project = normalizeTaskProject(
        params.project,
        [params.title, params.autoDispatchInstruction, ...params.workerItems.map((w) => w.instruction)].join('\n')
      );
      const target = PROJECT_DIRECTIVES[project ?? ''] ?? '';
      const direct = (instruction: string) => (target ? `${target}

${instruction}` : instruction);

      // 작업자 미지정: 우체통 접수 → 조립된 파이프라인(우선) 또는 자동 배정 → 바로 실행
      if (params.autoDispatchInstruction) {
        const instruction = params.autoDispatchInstruction;
        const title = params.title || instruction.slice(0, 40);
        const currentStore = engine.getStore();
        const pipelines = hydratePipelineConfigs(currentStore.pipelineConfigs);
        // 개발 버튼은 내용과 상관없이 개발팀, 일반 버튼은 일반팀입니다.
        const trackId = resolvePipelineTrackForTask({ project, title, instruction });
        const activePipeline = pipelines[trackId];

        if (activePipeline.enabled && activePipeline.stages.length > 0) {
          const execution = toTaskPipelineExecution(activePipeline);
          const firstAgentId = execution.stages[0]?.blocks[0]?.agentId ?? 'antigravity';
          const previewLabel = formatPipelinePreview(activePipeline, currentStore.agents);
          const task = await engine.createManualTask({
            title,
            workerItems: [{ agentId: firstAgentId, instruction: direct(instruction) }],
            project,
            priority: params.priority,
            attachments: params.attachments,
            pipelineExecution: execution,
          });
          await postMailboxLetter({
            from: 'admin',
            to: firstAgentId,
            kind: 'task_assign',
            subject: `[업무 지시 · 파이프라인] ${title}`,
            body: `${direct(instruction)}\n\n— 적용 파이프라인: ${previewLabel}`,
          });
          const { queued } = await engine.enqueueAndExecuteTask(task.id, true);
          setUiNotice(
            `[${activePipeline.name}] ${previewLabel} 흐름으로 접수했습니다.${queued ? ' 이전 업무 완료 후 자동 실행됩니다.' : ' 작업을 시작합니다.'}`
          );
          return;
        }

        setUiNotice('업무 지시서를 우체통에 접수했습니다. 담당 AI를 배정합니다...');
        try {
          const res = await fetch('/api/control-center/work-orders/assign', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ title, instruction, track: trackId }),
          });
          const data = (await res.json().catch(() => null)) as
            | { ok?: boolean; assignee?: AIServiceId | null; reason?: string; error?: string; priority?: 'urgent' | 'normal' | 'low' }
            | null;
          window.dispatchEvent(new Event('cc-mailbox-updated'));
          if (!data?.ok || !data.assignee) {
            setUiNotice(`배정 불가:${data?.reason || data?.error || '담당 AI를 찾지 못했습니다.'}`);
            return;
          }
          const task = await engine.createManualTask({
            title,
            workerItems: [{ agentId: data.assignee, instruction: direct(instruction) }],
            project,
            priority: params.priority ?? data.priority,
            attachments: params.attachments,
          });
          const { queued } = await engine.enqueueAndExecuteTask(task.id, true);
          setUiNotice(
            `${data.assignee}에게 배달했습니다 (${data.reason}).${queued ? ' 이전 업무 완료 후 자동 실행됩니다.' : ' 작업을 시작합니다.'}`
          );
        } catch {
          setUiNotice('업무 지시서 접수 중 서버 통신 오류가 발생했습니다.');
        }
        return;
      }

      // 작업자 수동 지정: 예약 등록 + 각 작업자에게 보낸 지시서를 우체통에 기록
      await engine.createManualTask({
        ...params,
        project,
        workerItems: params.workerItems.map((w) => ({ ...w, instruction: direct(w.instruction) })),
      });
      for (const w of params.workerItems) {
        await postMailboxLetter({
          from: 'admin',
          to: w.agentId,
          kind: 'task_assign',
          subject: `[업무 지시 · 수동 지정] ${params.title || '업무 지시서'}`,
          body: w.instruction,
        });
      }
      setUiNotice('업무 지시서가 예약(대기) 상태로 등록되었습니다. [실행] 버튼을 누르면 시작됩니다.');
    },
    []
  );

  const handleExecuteManualTask = useCallback((taskId: string) => {
    const engine = engineRef.current;
    if (!engine) return;
    void engine
      .enqueueAndExecuteTask(taskId, true)
      .then((res) => {
        if (res.queued) {
          setUiNotice('이전 업무 지시서가 진행 중이므로 대기열에 등록되었습니다. 완료 후 자동 실행됩니다.');
        }
      })
      .catch((err: unknown) => {
        setUiNotice(err instanceof Error ? err.message : '업무 실행 오류');
      });
  }, []);

  const handleRestartTask = useCallback(
    async (params: {
      taskId: string;
      nextAgentId?: AIServiceId;
      additionalInstruction?: string;
      attachments?: ChatAttachment[];
    }) => {
      const engine = engineRef.current;
      if (!engine) return { ok: false, error: '중앙통제실 엔진이 초기화되지 않았습니다.' };
      recordUserInstruction(params.additionalInstruction, params.taskId);
      const res = await engine.restartTask(params);
      if (res.ok) {
        setUiNotice(
          res.queued
            ? '업무가 재시작 대기열에 등록되었습니다.'
            : '기존 지시·첨부파일·진행 상황을 유지한 채 업무를 다시 시작했습니다.'
        );
      } else if (res.error) {
        setUiNotice(res.error);
      }
      return res;
    },
    []
  );

  const handleAttachFilesToTask = useCallback(
    async (params: {
      taskId: string;
      attachments: ChatAttachment[];
      note?: string;
    }) => {
      const engine = engineRef.current;
      if (!engine) return { ok: false, error: '중앙통제실 엔진이 초기화되지 않았습니다.' };
      recordUserInstruction(params.note, params.taskId);
      const res = await engine.attachFilesToTask(params);
      if (res.ok) {
        setUiNotice('첨부파일이 업무에 연결되었습니다.');
      } else if (res.error) {
        setUiNotice(res.error);
      }
      return res;
    },
    []
  );

  const handleSubmitWorkConfirmation = useCallback(
    async (params: {
      taskId: string;
      note?: string;
      attachments?: ChatAttachment[];
      permissionGranted?: boolean;
      resumeAfter?: boolean;
      nextAgentId?: AIServiceId;
    }) => {
      const engine = engineRef.current;
      if (!engine) return { ok: false, error: '중앙통제실 엔진이 초기화되지 않았습니다.' };
      recordUserInstruction(params.note, params.taskId);
      const res = await engine.submitWorkConfirmationResponse(params);
      if (res.ok) {
        setUiNotice(
          params.resumeAfter
            ? '업무 확인 응답을 전달하고 업무를 재시작했습니다.'
            : '업무 확인 응답이 저장되었습니다.'
        );
      } else if (res.error) {
        setUiNotice(res.error);
      }
      return res;
    },
    []
  );

  const handleRunIndependentReview = useCallback(async (taskId: string) => {
    const engine = engineRef.current;
    if (!engine) return { ok: false, error: '중앙통제실 엔진이 초기화되지 않았습니다.' };
    const res = await engine.runIndependentReview({ taskId, userApprovedExecution: true });
    if (res.ok && res.review) {
      setUiNotice(
        res.review.reviewerChangedFromDefault
          ? `독립 검수 완료: ${res.review.reviewerSelectionReason}`
          : `독립 검수 완료 (담당: ${res.review.reviewerId})`
      );
    } else if (res.error) {
      setUiNotice(res.error);
    }
    return res;
  }, []);

  const handleForwardToTosuni = useCallback(async (taskId: string) => {
    const engine = engineRef.current;
    if (!engine) return { ok: false, error: '중앙통제실 엔진이 초기화되지 않았습니다.' };
    const res = await engine.forceCommitAndWorkflow(taskId);
    if (res.ok) {
      setUiNotice('토순이에게 강제 커밋·워크를 명령했습니다.');
    } else if (res.error) {
      setUiNotice(res.error);
    }
    return res;
  }, []);

  const handleResolveReviewDecision = useCallback(
    async (params: {
      taskId: string;
      reviewId: string;
      decision: 'PROCEED_FOLLOWUP' | 'MODIFY_REVISION' | 'CLOSE_WITHOUT_FOLLOWUP';
      modifiedInstruction?: string;
    }) => {
      const engine = engineRef.current;
      if (!engine) return { ok: false, error: '중앙통제실 엔진이 초기화되지 않았습니다.' };
      const res = await engine.resolveIndependentReviewDecision(params);
      if (res.ok) {
        setUiNotice(
          params.decision === 'CLOSE_WITHOUT_FOLLOWUP'
            ? '추가 작업 없이 검수를 종료했습니다.'
            : '검수 결과를 반영한 추가 작업을 기존 업무에 연결해 시작했습니다.'
        );
      } else if (res.error) {
        setUiNotice(res.error);
      }
      return res;
    },
    []
  );
  const handleDiscardWorkPlan = useCallback(async (planId: string) => {
    await engineRef.current?.discardWorkPlan(planId);
  }, []);

  const handleDeleteWorkPlan = useCallback(async (planId: string) => {
    await engineRef.current?.deleteWorkPlan(planId);
    setActiveWorkPlanId((prev) => (prev === planId ? null : prev));
  }, []);

  const handleRefreshProjectDiskFiles = useCallback(
    async (projectId?: string) => {
      const engine = engineRef.current;
      if (!engine || !fsAdapter.isAvailable()) return;
      const current = engine.getStore();
      const rootDir = current.referenceStorageDir;
      if (!rootDir) return;
      const targets = projectId
        ? (current.referenceLibrary ?? []).filter((p) => p.id === projectId)
        : current.referenceLibrary ?? [];
      for (const proj of targets) {
        const folderName =
          proj.folderName || sanitizeWindowsEntryName(proj.name, 'project');
        const diskFiles = await listProjectDiskDocuments(
          fsAdapter,
          rootDir,
          folderName
        );
        await engine.syncProjectDiskDocuments(proj.id, diskFiles);
      }
    },
    [fsAdapter]
  );

  const handlePickLocalFolder = useCallback(
    async (title: string) => {
      if (!fsAdapter.isAvailable()) {
        return {
          ok: false,
          error:
            '웹 미리보기 환경에서는 로컬 폴더에 접근할 수 없습니다. Windows 설치형(Electron) 환경에서 폴더를 지정해 주세요.',
        };
      }
      try {
        const picked = await fsAdapter.pickDirectory(title);
        if (picked.canceled || !picked.dirPath) {
          return { ok: false, canceled: true };
        }
        return { ok: true, path: picked.dirPath };
      } catch (err: unknown) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : '폴더 경로 선택에 실패했습니다.',
        };
      }
    },
    [fsAdapter]
  );

  const handleSaveStorageVaults = useCallback(
    async (
      updates: Array<{
        kind: StorageVaultKind;
        drive: StorageDriveKey;
        path: string | null;
      }>
    ) => {
      await engineRef.current?.saveStorageVaultPaths(updates);
    },
    []
  );

  const handleLinkWorkPlanToProject = useCallback(
    async (projectId: string, planId: string) => {
      await engineRef.current?.linkWorkPlanToProject(projectId, planId);
    },
    []
  );

  const handleUnlinkWorkPlanFromProject = useCallback(
    async (projectId: string, planId: string) => {
      await engineRef.current?.unlinkWorkPlanFromProject(projectId, planId);
    },
    []
  );

  const handleCreateAndLinkWorkPlan = useCallback(
    async (params: { projectId: string; title: string; content: string }) => {
      const engine = engineRef.current;
      if (!engine) return null;
      const created = await engine.upsertWorkPlan({
        title: params.title,
        content: params.content,
        status: 'SAVED',
      });
      await engine.linkWorkPlanToProject(params.projectId, created.id);
      return created;
    },
    []
  );

  const handlePickReferenceStorageDir = useCallback(async () => {
    if (!fsAdapter.isAvailable()) {
      return {
        ok: false,
        error:
          'Windows 설치형(Electron) 환경에서만 파일 탐색기로 저장 폴더를 지정할 수 있습니다.',
      };
    }
    try {
      const picked = await fsAdapter.pickDirectory('통합 자료실 저장 폴더 선택');
      if (picked.canceled || !picked.dirPath) {
        return { ok: false, canceled: true };
      }
      const engine = engineRef.current;
      if (!engine) {
        return { ok: false, error: '엔진이 초기화되지 않았습니다.' };
      }
      await engine.setReferenceStorageConfig({
        referenceStorageDir: picked.dirPath,
      });
      // Ensure subfolders exist for already-registered projects and sync disk index
      const projects = engine.getStore().referenceLibrary ?? [];
      for (const proj of projects) {
        const folderName =
          proj.folderName || sanitizeWindowsEntryName(proj.name, 'project');
        const ensured = await ensureProjectSubfolder(
          fsAdapter,
          picked.dirPath,
          folderName
        );
        if (ensured.ok) {
          const diskFiles = await listProjectDiskDocuments(
            fsAdapter,
            picked.dirPath,
            ensured.folderName
          );
          await engine.syncProjectDiskDocuments(proj.id, diskFiles);
        }
      }
      return { ok: true, path: picked.dirPath };
    } catch (err: unknown) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : '저장 폴더 선택에 실패했습니다.',
      };
    }
  }, [fsAdapter]);

  const handleClearReferenceStorageDir = useCallback(() => {
    void engineRef.current?.setReferenceStorageConfig({
      referenceStorageDir: null,
    });
  }, []);

  const handleChangeReferenceReportFormat = useCallback(
    (format: ReferenceDocumentFormat) => {
      void engineRef.current?.setReferenceStorageConfig({
        referenceReportFormat: format,
      });
    },
    []
  );

  const handleChangeDefaultReportProject = useCallback(
    (projectId: string | null) => {
      void engineRef.current?.setReferenceStorageConfig({
        defaultReportProjectId: projectId,
      });
    },
    []
  );

  const handleReadProjectDiskFile = useCallback(
    async (projectId: string, fileName: string) => {
      const current = engineRef.current?.getStore();
      const rootDir = current?.referenceStorageDir;
      if (!rootDir) {
        return { ok: false, error: '저장 폴더가 지정되어 있지 않습니다.' };
      }
      if (!fsAdapter.isAvailable()) {
        return {
          ok: false,
          error: '로컬 파일 열람은 Windows 설치형 환경에서 지원됩니다.',
        };
      }
      const proj = (current?.referenceLibrary ?? []).find(
        (p) => p.id === projectId
      );
      if (!proj) {
        return { ok: false, error: '프로젝트를 찾을 수 없습니다.' };
      }
      const folderName =
        proj.folderName || sanitizeWindowsEntryName(proj.name, 'project');
      try {
        const content = await readProjectDiskDocument(
          fsAdapter,
          rootDir,
          folderName,
          fileName
        );
        return { ok: true, content };
      } catch (err: unknown) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : '자료 파일을 열람할 수 없습니다.',
        };
      }
    },
    [fsAdapter]
  );

  const handleUpsertReferenceProject = useCallback(
    async (params: {
      id?: string;
      name: string;
      summary: string;
      storagePaths?: Partial<ProjectStoragePaths>;
      linkedWorkPlanIds?: string[];
    }) => {
      const engine = engineRef.current;
      if (!engine) return null;
      const saved = await engine.upsertReferenceProject(params);
      if (!saved) return null;

      const rootDir = engine.getStore().referenceStorageDir;
      if (rootDir && fsAdapter.isAvailable()) {
        try {
          const folderName =
            saved.folderName || sanitizeWindowsEntryName(saved.name, 'project');
          const ensured = await ensureProjectSubfolder(
            fsAdapter,
            rootDir,
            folderName
          );
          if (ensured.ok) {
            const diskFiles = await listProjectDiskDocuments(
              fsAdapter,
              rootDir,
              ensured.folderName
            );
            await engine.syncProjectDiskDocuments(saved.id, diskFiles);
          }
        } catch (err: unknown) {
          setUiNotice(
            `프로젝트는 등록되었으나 저장 폴더 생성에 실패했습니다: ${
              err instanceof Error ? err.message : String(err)
            }`
          );
        }
      }
      return saved;
    },
    [fsAdapter]
  );

  const handleDeleteReferenceProject = useCallback((projectId: string) => {
    void engineRef.current?.deleteReferenceProject(projectId);
  }, []);

  const handleUpsertReferenceDocument = useCallback(
    async (params: {
      projectId: string;
      docId?: string;
      title: string;
      format: ReferenceDocumentFormat;
      content: string;
    }) => {
      const engine = engineRef.current;
      if (!engine) return;
      const current = engine.getStore();
      const rootDir = current.referenceStorageDir;
      const proj = (current.referenceLibrary ?? []).find(
        (p) => p.id === params.projectId
      );

      if (rootDir && proj && fsAdapter.isAvailable()) {
        try {
          const existingDoc = params.docId
            ? proj.documents.find((d) => d.id === params.docId)
            : undefined;
          const written = await writeManualDocumentToProjectFolder({
            adapter: fsAdapter,
            rootDir,
            project: proj,
            title: params.title,
            format: params.format,
            content: params.content,
            existingFileName: existingDoc?.fileName,
          });
          if (written.saved && written.fileName && written.filePath) {
            await engine.upsertReferenceDocument({
              ...params,
              fileName: written.fileName,
              filePath: written.filePath,
              storageKind: 'filesystem',
            });
            return;
          }
        } catch (err: unknown) {
          setUiNotice(
            `로컬 파일 저장에 실패하여 앱 자료실에만 보관했습니다: ${
              err instanceof Error ? err.message : String(err)
            }`
          );
        }
      }

      await engine.upsertReferenceDocument(params);
    },
    [fsAdapter]
  );

  const handleDeleteReferenceDocument = useCallback(
    (projectId: string, docId: string) => {
      void engineRef.current?.deleteReferenceDocument(projectId, docId);
    },
    []
  );

  const handleUpdateAgentDetailedConfig = useCallback(
    (params: {
      agentId: AIServiceId;
      name?: string;
      department?: DepartmentId;
      rank?: Rank;
      responsibilities?: string[];
      hasCommandAuthority?: boolean;
      settings?: Partial<AgentDetailedSettings>;
      personalGuideline?: Partial<AgentPersonalGuideline>;
    }) => {
      return engineRef.current?.updateAgentDetailedConfig(params) ??
        Promise.reject(new Error('중앙통제실 저장소를 사용할 수 없습니다.'));
    },
    []
  );

  const handleSetCentralLead = useCallback((agentId: AIServiceId) => {
    void engineRef.current?.setCentralLead(agentId);
  }, []);

  const handleUpdateGeneralTeamPolicy = useCallback(
    (partial: Partial<GeneralTeamPolicy>) => {
      void engineRef.current?.updateGeneralTeamPolicy(partial);
    },
    []
  );

  const handleAcquireCodingLock = useCallback(async (agentId: AIServiceId) => {
    if (!engineRef.current) {
      return { ok: false, reason: '엔진이 초기화되지 않았습니다.' };
    }
    return engineRef.current.acquireCodingTeamLock({ agentId });
  }, []);

  const handleReleaseCodingLock = useCallback(() => {
    void engineRef.current?.releaseCodingTeamLock();
  }, []);

  // Real system metrics derived strictly from store
  const { totalAgents, workingCount, displayActiveTasks } = useMemo(() => {
    const total = store.agents.length;
    const working = store.agents.filter(
      (a) => a.workStatus === '근무 중' || a.workStatus === '업무 진행 중'
    ).length;
    const activeTasks = store.tasks.filter((t) =>
      isOpenWorkOrderStatus(t.status)
    ).length;

    return {
      totalAgents: total,
      workingCount: working,
      displayActiveTasks: activeTasks,
    };
  }, [store.agents, store.tasks]);

  const savedDeliverables = store.savedDeliverables ?? EMPTY_DELIVERABLES;
  const workLogs = store.workLogs ?? EMPTY_WORK_LOGS;
  const handoffRecords = store.handoffRecords ?? EMPTY_HANDOFFS;
  const referenceLibrary = store.referenceLibrary ?? EMPTY_REFERENCE_LIBRARY;

  const signedTaskIds = useMemo(
    () => new Set(savedDeliverables.map((d) => d.taskId)),
    [savedDeliverables]
  );

  const reviewPendingTaskIds = useMemo(
    () =>
      new Set(
        store.tasks
          .filter(
            (t) =>
              !t.signedAt &&
              !signedTaskIds.has(t.id) &&
              getTaskDisplayGroup(t.status) === 'review'
          )
          .map((t) => t.id)
      ),
    [store.tasks, signedTaskIds]
  );

  const linkedTask = useMemo(() => {
    if (!linkedTaskId) return null;
    const found = store.tasks.find(
      (t) => t.id === linkedTaskId && isOpenWorkOrderStatus(t.status)
    );
    if (!found) return null;
    return {
      id: found.id,
      title: found.title ?? deriveTaskTitle(found.commandText),
    };
  }, [linkedTaskId, store.tasks]);

  const workspaceStyle = useMemo(
    () =>
      ({
        '--cc-left-width': `${effectiveLeftWidth}px`,
        '--cc-right-width': `${effectiveRightWidth}px`,
      }) as CSSProperties,
    [effectiveLeftWidth, effectiveRightWidth]
  );

  const isAndroid = isAndroidRuntime();
  const [remotePcUrlInput, setRemotePcUrlInput] = useState<string>(() =>
    getRemotePcBaseUrl()
  );
  const [remotePcStatus, setRemotePcStatus] = useState<
    'checking' | 'connected' | 'offline'
  >(isAndroid ? 'checking' : 'connected');
  const [remotePcError, setRemotePcError] = useState<string | null>(null);

  const checkRemotePcConnection = useCallback(async (overrideUrl?: string) => {
    if (!isAndroidRuntime()) {
      setRemotePcStatus('connected');
      return;
    }
    const targetUrl =
      overrideUrl !== undefined
        ? setRemotePcBaseUrl(overrideUrl)
        : getRemotePcBaseUrl();
    if (!targetUrl) {
      setRemotePcStatus('offline');
      setRemotePcError('PC 사이버토끼 OS 서버 주소를 입력해 주세요. (예: http://192.168.0.10:3000)');
      return;
    }
    setRemotePcStatus('checking');
    setRemotePcError(null);
    try {
      await defaultRuntimeBridge.getRuntimeInfo();
      setRemotePcStatus('connected');
    } catch (err: unknown) {
      setRemotePcStatus('offline');
      setRemotePcError(
        err instanceof Error
          ? `PC에 연결할 수 없습니다: ${err.message}`
          : 'PC 사이버토끼 OS가 꺼져 있거나 연결할 수 없습니다.'
      );
    }
  }, []);

  useEffect(() => {
    if (isAndroid) {
      void checkRemotePcConnection();
    }
  }, [isAndroid, checkRemotePcConnection]);

  if (isAndroid && remotePcStatus !== 'connected') {
    return (
      <div className="cc-root flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-purple-400/35 bg-[#151029] p-5 text-slate-100 shadow-2xl space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-purple-100">
              PC 중앙통제실 원격 연결
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              안드로이드 중앙통제실은 독자 실행되지 않고, <strong>컴퓨터가 켜져 있을 때만 PC 사이버토끼 OS를 원격 조정</strong>하는 방식으로 동작합니다.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-purple-200">
              PC 서버 주소
            </label>
            <input
              type="url"
              value={remotePcUrlInput}
              onChange={(e) => setRemotePcUrlInput(e.target.value)}
              placeholder="http://192.168.0.10:3000"
              className="w-full rounded-lg border border-purple-400/35 bg-[#0e0a1c] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
            />
          </div>

          {remotePcError && (
            <div className="rounded-lg border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-[11px] text-rose-200">
              {remotePcError}
            </div>
          )}

          <button
            type="button"
            disabled={remotePcStatus === 'checking'}
            onClick={() => void checkRemotePcConnection(remotePcUrlInput)}
            className="w-full rounded-lg border border-purple-400 bg-purple-600/80 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50 cursor-pointer"
          >
            {remotePcStatus === 'checking' ? 'PC 연결 확인 중...' : 'PC 원격 연결'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`cc-root${dragWidths ? ' cc-resizing' : ''}`}>
      {/* Compact Multi-Monitor Header */}
      <header className="cc-header">
        <div className="flex items-center gap-2 min-w-0">
          <div className="cc-slashes" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="truncate text-sm font-bold tracking-wide text-purple-50">
                {windowTitle}
              </h1>
              <span className="hidden md:inline-block rounded border border-purple-400/30 bg-purple-500/15 px-1.5 py-0.5 font-mono text-[10px] text-purple-200 whitespace-nowrap">
                {runtimeInfo?.runtimeKind === 'electron-desktop'
                  ? 'DESKTOP'
                  : 'WEB PREVIEW'}
              </span>
            </div>
          </div>
        </div>

        {/* Real System Metrics + Control Center Controls */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <div className="inline-flex items-center gap-1 rounded-md border border-purple-400/25 bg-[#18132e] px-2 py-1 text-purple-100 whitespace-nowrap">
            <span className="text-slate-400">근무</span>
            <span className="font-mono font-semibold text-white">
              {workingCount}/{totalAgents}
            </span>
          </div>

          <div
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 whitespace-nowrap ${
              displayActiveTasks > 0
                ? 'border-cyan-400/45 bg-cyan-500/12 text-cyan-200'
                : 'border-purple-400/25 bg-[#18132e] text-purple-100'
            }`}
          >
            <span
              className={
                displayActiveTasks > 0 ? 'text-cyan-300' : 'text-slate-400'
              }
            >
              진행 업무
            </span>
            <span className="font-mono font-semibold">
              {displayActiveTasks}건
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleOpenControlCenterSettings()}
            title="중앙통제실 전용 환경설정 열기"
            className="inline-flex items-center gap-1 rounded-md border border-purple-400/45 bg-purple-600/25 px-2 py-1 text-[11px] font-semibold text-purple-50 hover:border-purple-300/75 hover:bg-purple-600/40 whitespace-nowrap cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5 text-purple-200" />
            <span>환경설정</span>
          </button>

          <button
            type="button"
            onClick={handleToggleRightPanel}
            title={
              layoutPrefs.rightCollapsed
                ? '우측 업무 패널 펼치기'
                : '우측 업무 패널 접기'
            }
            aria-label={
              layoutPrefs.rightCollapsed
                ? '우측 업무 패널 펼치기'
                : '우측 업무 패널 접기'
            }
            className="inline-flex items-center justify-center rounded-md border border-purple-400/30 bg-[#18132e] p-1 text-purple-200 hover:border-purple-400/60 hover:text-white cursor-pointer"
          >
            {layoutPrefs.rightCollapsed ? (
              <PanelRightOpen className="h-3.5 w-3.5" />
            ) : (
              <PanelRightClose className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </header>

      {/* Notice / Error Banner */}
      {uiNotice && (
        <div className="mx-2 mt-1.5 flex shrink-0 items-center justify-between gap-2 rounded-lg border border-amber-400/45 bg-amber-500/15 px-3 py-1.5 text-xs text-amber-100">
          <span className="min-w-0 break-words">{uiNotice}</span>
          <button
            type="button"
            onClick={() => setUiNotice(null)}
            className="shrink-0 rounded border border-amber-400/45 bg-amber-950/60 px-2 py-0.5 text-[11px] text-amber-100 hover:bg-amber-900/70 cursor-pointer"
          >
            닫기
          </button>
        </div>
      )}

      <CollaborationFlowBar rows={collaborationRows} />

      {/* Resizable, Collapsible Workspace (Dev / Work Room Only) */}
      <main
        className="cc-workspace cc-left-is-collapsed"
        style={workspaceStyle}
      >
        {/* Center Chat + Composer Column */}
        <div className="cc-center-column">
          <div className="flex items-center gap-2 border-b border-purple-400/20 bg-[#120e24] px-3 py-2">
            <span className="rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white shadow">
              개발 · 작업방
            </span>
            <span className="ml-auto flex items-center gap-2 text-[11px] text-slate-400">
              <span>실제 코딩 · 워크플로우 작업 전용</span>
              <span className="inline-flex overflow-hidden rounded-md border border-cyan-500/35 bg-[#121024]">
                <button
                  type="button"
                  className="px-2 py-0.5 text-[11px] font-medium bg-cyan-500 text-slate-950"
                >
                  그림 개발실
                </button>
              </span>
            </span>
          </div>
          <div className="flex-1 overflow-hidden p-2">
            <DevVillageView
              agents={store.agents.filter(
                (a: AIAgentConfig) =>
                  a.department === 'development' ||
                  ['gpt', 'claude', 'antigravity', 'gemini_work', 'tosuni', 'gemini'].includes(a.id)
              )}
              messages={store.messages}
              isRunning={isRunning}
              uiNotice={uiNotice}
              tasks={store.tasks}
              onRestartTask={handleRestartTask}
              onAttachFiles={handleAttachFilesToTask}
              onSubmitWorkConfirmation={handleSubmitWorkConfirmation}
              onRunIndependentReview={handleRunIndependentReview}
              onResolveReviewDecision={handleResolveReviewDecision}
              onForwardToTosuni={handleForwardToTosuni}
              onDispatchToAgent={(agentId: AIServiceId, text: string) => {
                const target = store.agents.find((a: AIAgentConfig) => a.id === agentId);
                const mention = target ? `@${target.name} ` : '';
                handleDispatchRequest({
                  commandText: `${mention}${text}`,
                  chatMode: 'work_order',
                  maxHops: 2,
                });
              }}
            />
          </div>
        </div>

        {/* Center-Right Resize Handle */}
        {!layoutPrefs.rightCollapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="우측 업무 패널 너비 조절"
            tabIndex={0}
            onPointerDown={(e) => startResize('right', e)}
            onDoubleClick={() => {
              void engineRef.current?.updateLayoutPreferences({
                rightWidth: DEFAULT_LAYOUT_PREFERENCES.rightWidth,
              });
            }}
            className="cc-resizer"
            title="드래그하여 우측 패널 크기 조절 (더블클릭 시 기본값)"
          />
        )}

        {/* Right Operations Pane (Work Orders + Work Archive) */}
        <div
          className={`cc-right-pane${
            layoutPrefs.rightCollapsed ? ' cc-pane-collapsed' : ''
          }`}
        >
          <RightOperationsPanel
            agents={store.agents}
            tasks={store.tasks}
            savedDeliverables={savedDeliverables}
            workLogs={workLogs}
            handoffRecords={handoffRecords}
            errors={store.errors}
            lastSavedAt={store.lastSavedAt}
            linkedTaskId={linkedTask?.id ?? null}
            pendingApproval={pendingApproval}
            sessionApproved={sessionApproved}
            onToggleSessionApproved={setSessionApproved}
            onApprovePending={handleApprovePending}
            onRejectPending={handleRejectPending}
            onLinkTaskForFollowUp={handleLinkTaskForFollowUp}
            onUpdateTaskStatus={handleUpdateTaskStatus}
            onAddWorkLog={handleAddWorkLog}
            onAddHandoffRecord={handleAddHandoffRecord}
            onCompleteAndArchiveTask={handleCompleteAndArchiveTask}
            onSignAndArchiveTask={handleSignAndArchiveTask}
            onDiscardTask={handleDiscardTask}
            onDeleteTask={handleDeleteTask}
            onDeleteSavedDeliverable={handleDeleteSavedDeliverable}
            onClearAllSavedDeliverables={handleClearAllSavedDeliverables}
            onClearErrors={handleClearErrors}
            onBackupWorkArchive={handleBackupWorkArchive}
            onCreateManualTask={handleCreateManualTask}
            onExecuteManualTask={handleExecuteManualTask}
            onRestartTask={handleRestartTask}
            onAttachFilesToTask={handleAttachFilesToTask}
            onSubmitWorkConfirmation={handleSubmitWorkConfirmation}
            onRunIndependentReview={handleRunIndependentReview}
            onResolveReviewDecision={handleResolveReviewDecision}
            onForwardToTosuni={handleForwardToTosuni}
            onCollapseRight={handleToggleRightPanel}
            referenceProjects={referenceLibrary}
            defaultReportProjectId={store.defaultReportProjectId ?? null}
            referenceStorageDir={store.referenceStorageDir ?? null}
            referenceReportFormat={store.referenceReportFormat ?? 'md'}
            pipelineConfigs={store.pipelineConfigs}
          />
        </div>
      </main>

      {personalityAgentId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setPersonalityAgentId(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-purple-400/40 bg-[#120e24] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-purple-100">
                개별 성격 프롬프트 —{' '}
                {store.agents.find((a) => a.id === personalityAgentId)?.name ??
                  personalityAgentId}
              </h3>
              <button
                type="button"
                onClick={() => setPersonalityAgentId(null)}
                className="rounded-lg border border-purple-400/30 px-2.5 py-1 text-xs text-slate-300 hover:bg-purple-500/20"
              >
                닫기
              </button>
            </div>
            <textarea
              rows={8}
              lang="ko"
              autoFocus
              value={personalityDraft}
              onChange={(e) => setPersonalityDraft(e.target.value)}
              placeholder="이 AI만의 말투, 성격, 역할, 응대 스타일을 개별 프롬프트로 입력하세요..."
              className="w-full resize-y rounded-xl border border-purple-400/30 bg-[#0b0817] p-3 text-xs leading-relaxed text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
            />
            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPersonalityAgentId(null)}
                className="rounded-lg border border-purple-400/30 bg-[#1b1533] px-3.5 py-1.5 text-xs text-slate-200 hover:bg-[#241c44]"
              >
                취소
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetId = personalityAgentId;
                  if (!targetId || personalitySaving) return;
                  setPersonalitySaving(true);
                  try {
                    await handleUpdateAgentDetailedConfig({
                      agentId: targetId,
                      personalGuideline: { content: personalityDraft },
                    });
                    setPersonalityAgentId(null);
                    setUiNotice('개별 성격 프롬프트가 저장되었습니다.');
                  } catch (error) {
                    setUiNotice(error instanceof Error ? error.message : '개별 성격 프롬프트 저장에 실패했습니다.');
                  } finally {
                    setPersonalitySaving(false);
                  }
                }}
                disabled={personalitySaving}
                className="rounded-lg border border-purple-400 bg-purple-600/90 px-4 py-1.5 text-xs font-semibold text-white hover:bg-purple-500"
              >
                {personalitySaving ? '저장 중...' : '저장'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Independent Control Center Settings Modal (6 Tabs) */}
      <ControlCenterSettingsModal
        isOpen={activeModal === 'settings'}
        initialTab={settingsTab}
        agents={store.agents}
        runtimeInfo={runtimeInfo}
        probing={probing}
        unifiedGuidelines={store.unifiedGuidelines}
        teamPrompts={store.teamPrompts}
        storageVaults={store.storageVaults}
        workPlans={store.workPlans ?? EMPTY_WORK_PLANS}
        referenceLibrary={referenceLibrary}
        referenceStorageDir={store.referenceStorageDir ?? null}
        referenceReportFormat={store.referenceReportFormat ?? 'md'}
        defaultReportProjectId={store.defaultReportProjectId ?? null}
        isDesktopStorageAvailable={fsAdapter.isAvailable()}
        agentSettingsById={store.agentSettingsById}
        personalGuidelinesById={store.personalGuidelinesById}
        generalTeamPolicy={store.generalTeamPolicy}
        codingTeamLock={store.codingTeamLock}
        usageLimits={usageLimits}
        usageActionPendingById={usageActionPendingById}
        usageActionErrorById={usageActionErrorById}
        onRefreshUsageLimits={handleRefreshUsageLimitsAction}
        onStartUsageAutoRefresh={handleStartUsageAutoRefreshAction}
        onStopUsageAutoRefresh={handleStopUsageAutoRefreshAction}
        onCheckUsageNow={handleCheckUsageNowAction}
        onTabChange={setSettingsTab}
        onClose={handleCloseModal}
        onRefreshProbe={handleRefreshProbeAction}
        selectedModelsByAgent={store.selectedModelsByAgent}
        onSelectAgentModel={handleSelectAgentModel}
        onOpenHandoffVerifyModal={handleOpenHandoffModal}
        onSaveUnifiedGuidelines={handleSaveUnifiedGuidelines}
        onSaveTeamPrompt={handleSaveTeamPrompt}
        onPickLocalFolder={handlePickLocalFolder}
        onSaveStorageVaults={handleSaveStorageVaults}
        onPickReferenceStorageDir={handlePickReferenceStorageDir}
        onClearReferenceStorageDir={handleClearReferenceStorageDir}
        onChangeReferenceReportFormat={handleChangeReferenceReportFormat}
        onChangeDefaultReportProject={handleChangeDefaultReportProject}
        onRefreshProjectDiskFiles={handleRefreshProjectDiskFiles}
        onReadProjectDiskFile={handleReadProjectDiskFile}
        onUpsertReferenceProject={handleUpsertReferenceProject}
        onDeleteReferenceProject={handleDeleteReferenceProject}
        onUpsertReferenceDocument={handleUpsertReferenceDocument}
        onDeleteReferenceDocument={handleDeleteReferenceDocument}
        onLinkWorkPlanToProject={handleLinkWorkPlanToProject}
        onUnlinkWorkPlanFromProject={handleUnlinkWorkPlanFromProject}
        onCreateAndLinkWorkPlan={handleCreateAndLinkWorkPlan}
        onOpenWorkPlanModal={handleOpenWorkPlan}
        onUpdateAgentDetailedConfig={handleUpdateAgentDetailedConfig}
        onSetCentralLead={handleSetCentralLead}
        onUpdateGeneralTeamPolicy={handleUpdateGeneralTeamPolicy}
        onAcquireCodingLock={handleAcquireCodingLock}
        onReleaseCodingLock={handleReleaseCodingLock}
        pipelineConfigs={store.pipelineConfigs}
        codingWorkspacePolicy={store.codingWorkspacePolicy}
        onSavePipelineConfigs={async (next: PipelineConfigMap) => {
          await engineRef.current?.updatePipelineConfigs(next);
          setUiNotice('파이프라인 제어 설정이 저장되었습니다.');
        }}
        onSaveCodingWorkspacePolicy={async (next: CodingWorkspacePolicy) => {
          await engineRef.current?.updateCodingWorkspacePolicy(next);
          setUiNotice('코딩 작업 저장소 정책이 저장되었습니다.');
        }}
      />

      {/* Inter-AI Handoff Verification Modal */}
      <HandoffVerifyModal
        isOpen={activeModal === 'handoff'}
        agents={store.agents}
        isRunning={isRunning}
        onClose={handleCloseModal}
        onVerifyHandoff={handleVerifyHandoffRequest}
      />

      {/* Work Plan Detail / Editor Modal */}
      <WorkPlanModal
        isOpen={activeModal === 'work_plan'}
        agents={store.agents}
        plan={
          activeWorkPlanId
            ? (store.workPlans ?? EMPTY_WORK_PLANS).find(
                (item) => item.id === activeWorkPlanId
              ) ?? null
            : null
        }
        sessionKey={workPlanSessionKey}
        onClose={handleCloseModal}
        onStartNewPlan={handleCreateWorkPlan}
        onSavePlan={handleSaveWorkPlan}
        onApprovePlan={handleApproveWorkPlan}
        onRequestRevision={handleRequestWorkPlanRevision}
        onDiscardPlan={handleDiscardWorkPlan}
        onDeletePlan={handleDeleteWorkPlan}
        onRequestReview={handleRequestWorkPlanReview}
      />

      {/* Execution Approval Modal */}
      <ApprovalModal
        pending={pendingApproval}
        onCancel={handleCancelApproval}
      />
    </div>
  );
}
