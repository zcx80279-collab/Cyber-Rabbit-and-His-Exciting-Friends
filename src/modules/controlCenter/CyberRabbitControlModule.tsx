import { useEffect, useRef, useState } from 'react';
import { Activity, Settings, X } from 'lucide-react';
import {
  ApprovalModal,
  type PendingApprovalAction,
} from './components/ApprovalModal.tsx';
import {
  CentralCommandPanel,
  HandoffVerifyModal,
} from './components/CentralCommandPanel.tsx';
import { ConnectorDiagnosticsPanel } from './components/ConnectorDiagnosticsPanel.tsx';
import {
  DepartmentRosterPanel,
  OrganizationSettingsModal,
} from './components/DepartmentRosterPanel.tsx';
import { MessageFlowLogPanel } from './components/MessageFlowLogPanel.tsx';
import { RightOperationsPanel } from './components/RightOperationsPanel.tsx';
import type { ControlCenterSelection } from './components/controlCenterAssets.ts';
import { CentralControlEngine } from './engine/centralEngine.ts';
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
  CommandTargetMode,
  DepartmentId,
  Rank,
  RuntimeInfo,
  SharedControlStore,
} from './types/controlCenter.ts';
import './controlCenter.css';

export interface CyberRabbitControlModuleProps {
  runtimeBridge?: RuntimeBridge;
  storageProvider?: SharedStorageProvider;
  windowTitle?: string;
}

type ActiveModal = 'none' | 'diagnostics' | 'organization' | 'handoff';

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

  const engineRef = useRef<CentralControlEngine | null>(null);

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
    return () => {
      mounted = false;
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

  const handleRefreshProbe = async () => {
    if (!engineRef.current) return;
    setProbing(true);
    try {
      await engineRef.current.refreshConnectorProbes();
    } finally {
      setProbing(false);
    }
  };

  const resolveTargetsForPreview = (
    targetMode: CommandTargetMode,
    targetAiId?: AIServiceId
  ) => {
    switch (targetMode) {
      case 'central_lead_auto': {
        const lead = store.agents.find((a) => a.isCentralLead);
        return lead
          ? [lead, ...store.agents.filter((a) => a.id !== lead.id)]
          : store.agents;
      }
      case 'broadcast_all':
        return store.agents;
      case 'department_general':
        return store.agents.filter((a) => a.department === 'general_chat');
      case 'department_dev':
        return store.agents.filter((a) => a.department === 'development');
      case 'individual':
        return targetAiId
          ? store.agents.filter((a) => a.id === targetAiId)
          : [];
    }
  };

  const executeDispatch = async (
    params: {
      commandText: string;
      targetMode: CommandTargetMode;
      targetAiId?: AIServiceId;
      maxHops: number;
    },
    approved: boolean
  ) => {
    if (!engineRef.current) return;
    setUiNotice(null);
    setIsRunning(true);
    try {
      await engineRef.current.dispatchCommand({
        ...params,
        userApprovedExecution: approved,
      });
    } catch (err: unknown) {
      setUiNotice(err instanceof Error ? err.message : '명령 실행 오류');
    } finally {
      setIsRunning(false);
    }
  };

  const handleDispatchRequest = (params: {
    commandText: string;
    targetMode: CommandTargetMode;
    targetAiId?: AIServiceId;
    maxHops: number;
  }) => {
    if (sessionApproved) {
      void executeDispatch(params, true);
      return;
    }

    const targets = resolveTargetsForPreview(
      params.targetMode,
      params.targetAiId
    );
    setPendingApproval({
      title: `명령 실행 승인 (${params.targetMode})`,
      description:
        '선택한 대상 AI 서비스의 공식 연결 채널을 통해 명령을 전달합니다.',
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
  };

  const executeHandoff = async (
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
  };

  const handleVerifyHandoffRequest = (params: {
    fromAiId: AIServiceId;
    toAiId: AIServiceId;
    messageText: string;
  }) => {
    if (sessionApproved) {
      void executeHandoff(params, true);
      return;
    }

    const targets = store.agents.filter(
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
  };

  const handleOpenOsSettings = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('cyber-open-settings-section', { detail: 'api' })
      );
    }
  };

  // Real system metrics derived strictly from store
  const totalAgents = store.agents.length;
  const connectedCount = store.agents.filter(
    (a) => a.connectionStatus === '연결됨'
  ).length;
  const hasConnError = store.agents.some(
    (a) => a.connectionStatus === '오류'
  );
  const workingCount = store.agents.filter(
    (a) => a.workStatus === '근무 중' || a.workStatus === '업무 진행 중'
  ).length;
  const activeTaskCount = store.tasks.filter((t) =>
    ['QUEUED', 'ANALYZING', 'DELEGATED', 'IN_PROGRESS'].includes(t.status)
  ).length;
  const displayActiveTasks = isRunning
    ? Math.max(activeTaskCount, 1)
    : activeTaskCount;

  const systemConnectionMeta = (() => {
    if (probing) {
      return {
        label: '연결 진단 중',
        dot: 'bg-amber-400',
        text: 'text-amber-200',
        border: 'border-amber-400/35 bg-amber-500/10',
      };
    }
    if (totalAgents > 0 && connectedCount === totalAgents) {
      return {
        label: `연결 정상 (${connectedCount}/${totalAgents})`,
        dot: 'bg-emerald-400',
        text: 'text-emerald-200',
        border: 'border-emerald-400/40 bg-emerald-500/10',
      };
    }
    if (connectedCount > 0) {
      return {
        label: `부분 연결 (${connectedCount}/${totalAgents})`,
        dot: 'bg-amber-400',
        text: 'text-amber-200',
        border: 'border-amber-400/40 bg-amber-500/10',
      };
    }
    if (hasConnError) {
      return {
        label: `연결 오류 (0/${totalAgents})`,
        dot: 'bg-rose-400',
        text: 'text-rose-200',
        border: 'border-rose-400/40 bg-rose-500/10',
      };
    }
    return {
      label: `연결 끊김 (0/${totalAgents})`,
      dot: 'bg-slate-400',
      text: 'text-slate-300',
      border: 'border-slate-500/35 bg-slate-800/60',
    };
  })();

  return (
    <div className="cc-root">
      {/* Top Header (Section 5-1) */}
      <header className="cc-header">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="cc-slashes" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-sm font-bold tracking-wide text-purple-50">
                {windowTitle}
              </h1>
              <span className="hidden sm:inline-block rounded border border-purple-400/30 bg-purple-500/15 px-1.5 py-0.5 font-mono text-[10px] text-purple-200">
                {runtimeInfo?.runtimeKind === 'electron-desktop'
                  ? 'DESKTOP'
                  : 'WEB PREVIEW'}
              </span>
            </div>
          </div>
        </div>

        {/* Real System Metrics + Controls */}
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <div
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-medium whitespace-nowrap ${systemConnectionMeta.border} ${systemConnectionMeta.text}`}
          >
            <span
              className={`h-2 w-2 rounded-full ${systemConnectionMeta.dot}`}
            />
            <span>{systemConnectionMeta.label}</span>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-md border border-purple-400/25 bg-[#18132e] px-2.5 py-1 text-purple-100 whitespace-nowrap">
            <span className="text-slate-400">근무 중</span>
            <span className="font-mono font-semibold text-white">
              {workingCount}/{totalAgents}
            </span>
          </div>

          <div
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 whitespace-nowrap ${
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
            <span className="font-mono font-semibold">{displayActiveTasks}건</span>
          </div>

          <button
            type="button"
            onClick={() => setActiveModal('diagnostics')}
            className="inline-flex items-center gap-1.5 rounded-md border border-purple-400/35 bg-[#1d1638] px-2.5 py-1 text-[11px] font-medium text-purple-100 hover:border-purple-400/65 hover:bg-[#271e49] whitespace-nowrap cursor-pointer"
          >
            <Activity className="h-3.5 w-3.5 text-purple-300" />
            <span>{probing ? '진단 중...' : '연결 진단'}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenOsSettings}
            title="사이버토끼 OS 환경설정 열기"
            className="inline-flex items-center gap-1.5 rounded-md border border-purple-400/35 bg-[#1d1638] px-2.5 py-1 text-[11px] font-medium text-purple-100 hover:border-purple-400/65 hover:bg-[#271e49] whitespace-nowrap cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5 text-purple-300" />
            <span>환경설정</span>
          </button>
        </div>
      </header>

      {/* Notice / Error Banner */}
      {uiNotice && (
        <div className="mx-2.5 mt-2 flex shrink-0 items-center justify-between gap-2 rounded-lg border border-rose-400/45 bg-rose-500/15 px-3 py-1.5 text-xs text-rose-100">
          <span className="min-w-0 break-words">{uiNotice}</span>
          <button
            type="button"
            onClick={() => setUiNotice(null)}
            className="shrink-0 rounded border border-rose-400/45 bg-rose-950/60 px-2 py-0.5 text-[11px] text-rose-100 hover:bg-rose-900/70 cursor-pointer"
          >
            닫기
          </button>
        </div>
      )}

      {/* 3-Column Workspace: Left 23% | Center 50% | Right 27% */}
      <main className="cc-workspace">
        <DepartmentRosterPanel
          agents={store.agents}
          selection={selection}
          onSelect={setSelection}
          onToggleManualWorkStatus={(id, next) => {
            void engineRef.current?.setManualWorkStatus(id, next);
          }}
          onOpenDiagnostics={() => setActiveModal('diagnostics')}
          onOpenOrganizationModal={() => setActiveModal('organization')}
          onOpenHandoffModal={() => setActiveModal('handoff')}
        />

        <div className="cc-center-column">
          <MessageFlowLogPanel
            store={store}
            selection={selection}
            onSelect={setSelection}
            onResetRecords={() => {
              void engineRef.current?.resetAllRecords();
            }}
          />

          <CentralCommandPanel
            agents={store.agents}
            selection={selection}
            isRunning={isRunning}
            sessionApproved={sessionApproved}
            onToggleSessionApproved={setSessionApproved}
            onDispatch={handleDispatchRequest}
            onAbort={() => engineRef.current?.abortCurrentExecution()}
          />
        </div>

        <RightOperationsPanel
          store={store}
          pendingApproval={pendingApproval}
          sessionApproved={sessionApproved}
          onToggleSessionApproved={setSessionApproved}
          onApprovePending={() => pendingApproval?.onConfirm(false)}
          onRejectPending={() => setPendingApproval(null)}
        />
      </main>

      {/* Diagnostics Modal */}
      {activeModal === 'diagnostics' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#06040e]/75 p-4 backdrop-blur-sm"
          role="presentation"
          onClick={() => setActiveModal('none')}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="AI 연결 상태 및 진단"
            className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-purple-400/45 bg-[#140f26] text-[#ede9fe] shadow-[0_12px_40px_rgba(0,0,0,0.65)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-purple-400/25 bg-[#1c1535] px-4 py-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-purple-100">
                <Activity className="h-4 w-4 text-purple-300" />
                <span>연결 상태 및 진단</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal('none')}
                className="rounded-md border border-purple-400/25 p-1 text-slate-300 hover:border-purple-400/55 hover:text-white cursor-pointer"
                aria-label="진단 창 닫기"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="cc-scroll flex-1 p-3">
              <ConnectorDiagnosticsPanel
                agents={store.agents}
                runtimeInfo={runtimeInfo}
                probing={probing}
                onRefreshProbe={() => {
                  void handleRefreshProbe();
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Organization / Rank / Lead Settings Modal */}
      <OrganizationSettingsModal
        isOpen={activeModal === 'organization'}
        agents={store.agents}
        onClose={() => setActiveModal('none')}
        onChangeOrganization={(p: {
          agentId: AIServiceId;
          rank?: Rank;
          department?: DepartmentId;
        }) => {
          void engineRef.current?.updateAgentOrganization(p);
        }}
        onSetCentralLead={(id) => {
          void engineRef.current?.setCentralLead(id);
        }}
      />

      {/* Inter-AI Handoff Verification Modal */}
      <HandoffVerifyModal
        isOpen={activeModal === 'handoff'}
        agents={store.agents}
        isRunning={isRunning}
        onClose={() => setActiveModal('none')}
        onVerifyHandoff={handleVerifyHandoffRequest}
      />

      {/* Execution Approval Modal */}
      <ApprovalModal
        pending={pendingApproval}
        onCancel={() => setPendingApproval(null)}
      />
    </div>
  );
}
