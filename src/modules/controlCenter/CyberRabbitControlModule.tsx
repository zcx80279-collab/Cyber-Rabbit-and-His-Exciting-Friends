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
  Activity,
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
import { useEmployeeUsageLimits } from './hooks/useEmployeeUsageLimits.ts';
import { DepartmentRosterPanel } from './components/DepartmentRosterPanel.tsx';
import { MessageFlowLogPanel } from './components/MessageFlowLogPanel.tsx';
import { RightOperationsPanel } from './components/RightOperationsPanel.tsx';
import {
  getTaskDisplayGroup,
  type ControlCenterSelection,
} from './components/controlCenterAssets.ts';
import { CentralControlEngine } from './engine/centralEngine.ts';
import {
  deriveTaskTitle,
  getChatModeMeta,
  isOpenWorkOrderStatus,
} from './engine/chatModePolicy.ts';
import {
  DEFAULT_LAYOUT_PREFERENCES,
  LAYOUT_BOUNDS,
  clampLayoutPreferences,
} from './engine/governancePolicy.ts';
import {
  defaultRuntimeBridge,
  type RuntimeBridge,
} from './runtime/runtimeBridge.ts';
import {
  createInitialStore,
  createSharedRepository,
  type SharedStorageProvider,
} from './storage/sharedRepository.ts';
import type {
  AIServiceId,
  AgentDetailedSettings,
  AgentPersonalGuideline,
  ChatMode,
  CommandTargetMode,
  ControlCenterLayoutPreferences,
  DepartmentId,
  GeneralTeamPolicy,
  HandoffRecord,
  Rank,
  ReferenceDocumentFormat,
  ReferenceProject,
  RuntimeInfo,
  SavedDeliverable,
  SharedControlStore,
  TaskStatus,
  WorkLogEntry,
} from './types/controlCenter.ts';
import { detectLocalBackupDriver } from '../../utils/localBackupPlatform.ts';
import './controlCenter.css';

export interface CyberRabbitControlModuleProps {
  runtimeBridge?: RuntimeBridge;
  storageProvider?: SharedStorageProvider;
  windowTitle?: string;
}

type ActiveModal = 'none' | 'settings' | 'handoff';

const EMPTY_DELIVERABLES: SavedDeliverable[] = [];
const EMPTY_WORK_LOGS: WorkLogEntry[] = [];
const EMPTY_HANDOFFS: HandoffRecord[] = [];
const EMPTY_REFERENCE_LIBRARY: ReferenceProject[] = [];
const CHAT_AUTO_CLEANUP_CHECK_INTERVAL_MS = 60 * 60 * 1000;

export function CyberRabbitControlModule({
  runtimeBridge = defaultRuntimeBridge,
  storageProvider,
  windowTitle = 'AI 중앙통제실',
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
  const [selection, setSelection] = useState<ControlCenterSelection>({
    scope: 'all',
  });
  const [activeModal, setActiveModal] = useState<ActiveModal>('none');
  const [settingsTab, setSettingsTab] =
    useState<ControlCenterSettingsTab>('connections');
  const {
    usageLimits,
    actionPendingById: usageActionPendingById,
    actionErrorById: usageActionErrorById,
    refreshUsageLimits,
    startAutoRefresh: handleStartUsageAutoRefresh,
    stopAutoRefresh: handleStopUsageAutoRefresh,
  } = useEmployeeUsageLimits();
  const [linkedTaskId, setLinkedTaskId] = useState<string | null>(null);

  // Live drag-resize preview state (only persists to SharedControlStore once on pointerup)
  const [dragWidths, setDragWidths] = useState<{
    left?: number;
    right?: number;
  } | null>(null);
  const dragWidthsRef = useRef<{ left?: number; right?: number } | null>(null);
  const resizeCleanupRef = useRef<(() => void) | null>(null);

  const engineRef = useRef<CentralControlEngine | null>(null);
  const storeRef = useRef<SharedControlStore>(store);
  storeRef.current = store;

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
        });
        engineRef.current = engine;
        await engine.runScheduledChatCleanup();
        setStore(engine.getStore());
        await engine.refreshConnectorProbes();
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
      void engineRef.current?.runScheduledChatCleanup();
    }, CHAT_AUTO_CLEANUP_CHECK_INTERVAL_MS);

    return () => {
      mounted = false;
      window.clearInterval(cleanupTimer);
      resizeCleanupRef.current?.();
      engineRef.current?.abortCurrentExecution();
    };
  }, [runtimeBridge, storageProvider]);

  useEffect(() => {
    if (activeModal === 'none') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveModal('none');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeModal]);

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

  const resolveTargetsForPreview = useCallback(
    (
      targetMode: CommandTargetMode,
      targetAiId: AIServiceId | undefined,
      chatMode: ChatMode
    ) => {
      const agents = storeRef.current.agents;
      switch (targetMode) {
        case 'central_lead_auto': {
          const lead = agents.find((a) => a.isCentralLead);
          if (chatMode !== 'work_order') {
            return lead ? [lead] : agents.slice(0, 1);
          }
          return lead
            ? [lead, ...agents.filter((a) => a.id !== lead.id)]
            : agents;
        }
        case 'broadcast_all':
          return agents;
        case 'department_general':
          return agents.filter((a) => a.department === 'general_chat');
        case 'department_dev':
          return agents.filter((a) => a.department === 'development');
        case 'individual':
          return targetAiId ? agents.filter((a) => a.id === targetAiId) : [];
      }
    },
    []
  );

  const executeDispatch = useCallback(
    async (
      params: {
        commandText: string;
        targetMode: CommandTargetMode;
        targetAiId?: AIServiceId;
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
        const result = await engineRef.current.dispatchCommand({
          ...params,
          userApprovedExecution: approved,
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
    []
  );

  const handleDispatchRequest = useCallback(
    (params: {
      commandText: string;
      targetMode: CommandTargetMode;
      targetAiId?: AIServiceId;
      chatMode: ChatMode;
      linkedTaskId?: string | null;
      maxHops: number;
    }) => {
      if (sessionApproved) {
        void executeDispatch(params, true);
        return;
      }

      const targets = resolveTargetsForPreview(
        params.targetMode,
        params.targetAiId,
        params.chatMode
      );
      const modeLabel = getChatModeMeta(params.chatMode).label;
      setPendingApproval({
        title: `${modeLabel} 실행 승인 (${params.targetMode})`,
        description:
          params.chatMode === 'work_order'
            ? params.linkedTaskId
              ? '연결된 기존 업무에 추가 설명/수정 요청을 전달합니다. (새 업무 중복 생성 안 함)'
              : '선택한 대상 AI 서비스에 확정된 업무 지시를 전달하고 우측 업무 지시 패널에 등록합니다.'
            : `선택한 대상 AI 서비스에 [${modeLabel}] 메시지를 전달합니다. (업무 목록에 등록되지 않음)`,
        targetAgents: targets,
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
    [executeDispatch, resolveTargetsForPreview, sessionApproved]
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

  const handleOpenDiagnosticsTab = useCallback(() => {
    setSettingsTab('connections');
    setActiveModal('settings');
  }, []);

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
  }, []);

  const handleDeleteSavedDeliverable = useCallback((deliverableId: string) => {
    void engineRef.current?.deleteSavedDeliverable(deliverableId);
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
    }) => {
      void engineRef.current
        ?.signAndArchiveTask({ ...params, actorId: 'USER' })
        .then((saved) => {
          if (saved) {
            setLinkedTaskId((prev) => (prev === params.taskId ? null : prev));
            setUiNotice('관리자 서명을 완료하여 업무 저장에 등록했습니다.');
          }
        })
        .catch((err: unknown) => {
          setUiNotice(
            err instanceof Error
              ? err.message
              : '업무 서명 처리 중 오류가 발생했습니다.'
          );
        });
    },
    []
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
          setUiNotice('업무를 폐기하여 목록에서 제외했습니다.');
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

  // Settings modal governance handlers
  const handleSaveUnifiedGuidelines = useCallback((content: string) => {
    void engineRef.current?.saveUnifiedGuidelines(content);
  }, []);

  const handleUpsertReferenceProject = useCallback(
    async (params: { id?: string; name: string; summary: string }) => {
      if (!engineRef.current) return null;
      return engineRef.current.upsertReferenceProject(params);
    },
    []
  );

  const handleDeleteReferenceProject = useCallback((projectId: string) => {
    void engineRef.current?.deleteReferenceProject(projectId);
  }, []);

  const handleUpsertReferenceDocument = useCallback(
    (params: {
      projectId: string;
      docId?: string;
      title: string;
      format: ReferenceDocumentFormat;
      content: string;
    }) => {
      void engineRef.current?.upsertReferenceDocument(params);
    },
    []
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
      void engineRef.current?.updateAgentDetailedConfig(params);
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
  const {
    totalAgents,
    workingCount,
    displayActiveTasks,
    systemConnectionMeta,
  } = useMemo(() => {
    const total = store.agents.length;
    const connected = store.agents.filter(
      (a) => a.connectionStatus === '연결됨'
    ).length;
    const hasError = store.agents.some((a) => a.connectionStatus === '오류');
    const working = store.agents.filter(
      (a) => a.workStatus === '근무 중' || a.workStatus === '업무 진행 중'
    ).length;
    const activeTasks = store.tasks.filter((t) =>
      isOpenWorkOrderStatus(t.status)
    ).length;

    let meta;
    if (probing) {
      meta = {
        label: '연결 진단 중',
        dot: 'bg-amber-400',
        text: 'text-amber-200',
        border: 'border-amber-400/35 bg-amber-500/10',
      };
    } else if (total > 0 && connected === total) {
      meta = {
        label: `연결 정상 (${connected}/${total})`,
        dot: 'bg-emerald-400',
        text: 'text-emerald-200',
        border: 'border-emerald-400/40 bg-emerald-500/10',
      };
    } else if (connected > 0) {
      meta = {
        label: `부분 연결 (${connected}/${total})`,
        dot: 'bg-amber-400',
        text: 'text-amber-200',
        border: 'border-amber-400/40 bg-amber-500/10',
      };
    } else if (hasError) {
      meta = {
        label: `연결 오류 (0/${total})`,
        dot: 'bg-rose-400',
        text: 'text-rose-200',
        border: 'border-rose-400/40 bg-rose-500/10',
      };
    } else {
      meta = {
        label: `연결 끊김 (0/${total})`,
        dot: 'bg-slate-400',
        text: 'text-slate-300',
        border: 'border-slate-500/35 bg-slate-800/60',
      };
    }

    return {
      totalAgents: total,
      workingCount: working,
      displayActiveTasks: activeTasks,
      systemConnectionMeta: meta,
    };
  }, [probing, store.agents, store.tasks]);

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

  return (
    <div className={`cc-root${dragWidths ? ' cc-resizing' : ''}`}>
      {/* Compact Multi-Monitor Header */}
      <header className="cc-header">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleToggleLeftPanel}
            title={
              layoutPrefs.leftCollapsed
                ? '좌측 직원 패널 펼치기'
                : '좌측 직원 패널 접기'
            }
            aria-label={
              layoutPrefs.leftCollapsed
                ? '좌측 직원 패널 펼치기'
                : '좌측 직원 패널 접기'
            }
            className="inline-flex items-center justify-center rounded-md border border-purple-400/30 bg-[#18132e] p-1 text-purple-200 hover:border-purple-400/60 hover:text-white cursor-pointer"
          >
            {layoutPrefs.leftCollapsed ? (
              <PanelLeftOpen className="h-3.5 w-3.5" />
            ) : (
              <PanelLeftClose className="h-3.5 w-3.5" />
            )}
          </button>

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
          <div
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-medium whitespace-nowrap ${systemConnectionMeta.border} ${systemConnectionMeta.text}`}
          >
            <span
              className={`h-2 w-2 rounded-full ${systemConnectionMeta.dot}`}
            />
            <span>{systemConnectionMeta.label}</span>
          </div>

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
            onClick={handleOpenDiagnosticsTab}
            title="AI 연동 상태 및 진단 열기"
            className="inline-flex items-center gap-1 rounded-md border border-purple-400/35 bg-[#1d1638] px-2 py-1 text-[11px] font-medium text-purple-100 hover:border-purple-400/65 hover:bg-[#271e49] whitespace-nowrap cursor-pointer"
          >
            <Activity className="h-3.5 w-3.5 text-purple-300" />
            <span>{probing ? '진단 중...' : '연결 진단'}</span>
          </button>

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

      {/* Resizable, Collapsible 3-Column Workspace */}
      <main
        className={`cc-workspace${
          layoutPrefs.leftCollapsed ? ' cc-left-is-collapsed' : ''
        }`}
        style={workspaceStyle}
      >
        {/* Left Staff Roster Pane */}
        <div
          className={`cc-left-pane${
            layoutPrefs.leftCollapsed ? ' cc-pane-collapsed' : ''
          }`}
        >
          <DepartmentRosterPanel
            agents={store.agents}
            selection={selection}
            codingTeamLock={store.codingTeamLock}
            usageLimits={usageLimits}
            onSelect={setSelection}
            onToggleManualWorkStatus={handleToggleManualWorkStatus}
            onCollapseLeft={handleToggleLeftPanel}
          />
        </div>

        {/* Left-Center Resize Handle */}
        {!layoutPrefs.leftCollapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="좌측 직원 패널 너비 조절"
            tabIndex={0}
            onPointerDown={(e) => startResize('left', e)}
            onDoubleClick={() => {
              void engineRef.current?.updateLayoutPreferences({
                leftWidth: DEFAULT_LAYOUT_PREFERENCES.leftWidth,
              });
            }}
            className="cc-resizer"
            title="드래그하여 좌측 패널 크기 조절 (더블클릭 시 기본값)"
          />
        )}

        {/* Center Chat + Composer Column (always mounted & centered for stability) */}
        <div className="cc-center-column">
          <MessageFlowLogPanel
            agents={store.agents}
            messages={store.messages}
            selection={selection}
            reviewPendingTaskIds={reviewPendingTaskIds}
            signedTaskIds={signedTaskIds}
            onSelect={setSelection}
            onResetRecords={handleResetRecords}
            onSignTask={handleSignTaskFromChat}
            onDiscardTask={handleDiscardTask}
          />

          <CentralCommandPanel
            agents={store.agents}
            selection={selection}
            isRunning={isRunning}
            sessionApproved={sessionApproved}
            selectedModelsByAgent={store.selectedModelsByAgent}
            linkedTask={linkedTask}
            onClearLinkedTask={handleClearLinkedTask}
            onSelectAgentModel={handleSelectAgentModel}
            onToggleSessionApproved={setSessionApproved}
            onDispatch={handleDispatchRequest}
            onAbort={handleAbort}
          />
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
            onBackupWorkArchive={handleBackupWorkArchive}
            onCollapseRight={handleToggleRightPanel}
          />
        </div>
      </main>

      {/* Independent Control Center Settings Modal (6 Tabs) */}
      <ControlCenterSettingsModal
        isOpen={activeModal === 'settings'}
        initialTab={settingsTab}
        agents={store.agents}
        runtimeInfo={runtimeInfo}
        probing={probing}
        unifiedGuidelines={store.unifiedGuidelines}
        referenceLibrary={referenceLibrary}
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
        onClose={handleCloseModal}
        onRefreshProbe={handleRefreshProbeAction}
        onOpenHandoffVerifyModal={handleOpenHandoffModal}
        onSaveUnifiedGuidelines={handleSaveUnifiedGuidelines}
        onUpsertReferenceProject={handleUpsertReferenceProject}
        onDeleteReferenceProject={handleDeleteReferenceProject}
        onUpsertReferenceDocument={handleUpsertReferenceDocument}
        onDeleteReferenceDocument={handleDeleteReferenceDocument}
        onUpdateAgentDetailedConfig={handleUpdateAgentDetailedConfig}
        onSetCentralLead={handleSetCentralLead}
        onUpdateGeneralTeamPolicy={handleUpdateGeneralTeamPolicy}
        onAcquireCodingLock={handleAcquireCodingLock}
        onReleaseCodingLock={handleReleaseCodingLock}
      />

      {/* Inter-AI Handoff Verification Modal */}
      <HandoffVerifyModal
        isOpen={activeModal === 'handoff'}
        agents={store.agents}
        isRunning={isRunning}
        onClose={handleCloseModal}
        onVerifyHandoff={handleVerifyHandoffRequest}
      />

      {/* Execution Approval Modal */}
      <ApprovalModal
        pending={pendingApproval}
        onCancel={handleCancelApproval}
      />
    </div>
  );
}
