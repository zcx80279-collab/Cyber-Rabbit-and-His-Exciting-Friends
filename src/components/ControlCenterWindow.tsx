import React, { useRef } from 'react';
import {
  useWindowManager,
  createDefaultFolderWindowState,
} from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import { CyberWindowControls } from './CyberWindowFrame';
import { CyberRabbitControlModule } from '../modules/controlCenter/CyberRabbitControlModule';
import {
  buildAssignmentEligibilityMap,
  buildControlCenterDataReference,
  buildQuotaReferenceMap,
  buildStorageAndPlanReference,
  buildTaskDataReference,
  resolveAgentJobTrack,
  resolveAgentQuotaReference,
  type AgentAssignmentEligibility,
  type AgentQuotaReferenceEntry,
  type ControlCenterDataReferenceSnapshot,
  type StorageAndPlanReference,
  type TaskDataReferenceSummary,
} from '../modules/controlCenter/engine/controlCenterDataReference';
import type { RuntimeBridge } from '../modules/controlCenter/runtime/runtimeBridge';
import type { SharedStorageProvider } from '../modules/controlCenter/storage/sharedRepository';
import { detectAppPlatform } from '../utils/crossPlatformStorage';

const CONTROL_CENTER_WINDOW_ID = 'control_center';

/**
 * ============================================================================
 * [후속 담당자 연동 가이드 — AI 직원 한도 조회 및 업무 배정 데이터 참조 구조]
 * ============================================================================
 *
 * 본 파일(`ControlCenterWindow.tsx`)은 사이버래빗 OS 내 AI 중앙통제실 창 엔트리이며,
 * 모듈화된 데이터 참조 엔진(`src/modules/controlCenter/engine/controlCenterDataReference.ts`)의
 * 모든 셀렉터와 타입을 재노출(re-export)하여 후속 담당자가 [한도 조회(Quota / Usage Limits)]와
 * [업무 배정(Task Assignment)] 데이터를 단일 스냅샷(`ControlCenterDataReferenceSnapshot`)으로
 * 일관되게 참조·연동할 수 있도록 구성되어 있습니다.
 *
 * ----------------------------------------------------------------------------
 * 1. 모듈화된 데이터 참조 구조 (`controlCenterDataReference.ts`)
 * ----------------------------------------------------------------------------
 * - `resolveAgentQuotaReference` / `buildQuotaReferenceMap`:
 *   실시간 커넥터 프로브(`store.agents[i].probe?.quota`)와 백그라운드 스케줄러(`usageLimits[agentId]`)를
 *   병합하여 직원별 `isExhausted`, `isApproachingLimit`, `isQuotaAvailableForDispatch`, `quotaBlockReason` 산출
 * - `buildAssignmentEligibilityMap`:
 *   직급 명령 권한(`resolveCommandAuthority`), 부서·직군(`resolveAgentJobTrack`), 코딩팀 순차 잠금
 *   (`canCodingAgentStartWork`)을 결합하여 `canAssignGeneralWork`, `canAssignCodingWork`, `canAssign` 판정
 * - `buildTaskDataReference`:
 *   `activeTasks`, `reviewPendingTasks`, `assignmentsByTaskId` 추출
 * - `buildStorageAndPlanReference`:
 *   승인된 작업 계획서(`approvedWorkPlans`), D/G 6종 보관소 조회(`resolveVaultPath`),
 *   프로젝트별 저장소·계획서 매핑(`resolveProjectStorage`) 제공
 *
 * ----------------------------------------------------------------------------
 * 2. 미구현 항목 후속 연동 체크리스트 (각 함수 상단 상세 가이드 위치)
 * ----------------------------------------------------------------------------
 * - [미구현 1] `gpt`, `gemini`, `antigravity`, `gemini_work` 자동 한도 조회 확장:
 *   -> `src/modules/controlCenter/engine/controlCenterDataReference.ts` (`resolveAgentQuotaReference`)
 *   -> `server/controlCenter/router.ts` (`/api/control-center/usage-limits`, `/:employeeId/start|stop`)
 * - [미구현 2] `gemini_work` (통합팀 · 멀티 신입사원) 실제 OAuth/CLI 커넥터 연결:
 *   -> `server/controlCenter/adapters/geminiWorkAdapter.ts` (`probeGeminiWorkConnector`, `executeGeminiWorkConnector`)
 * - [미구현 3] 직원별 세부 작업 권한(`workPermissions`) 및 외부 접근 권한(`externalAccess`) 런타임 강제:
 *   -> `src/modules/controlCenter/engine/governancePolicy.ts` (`WORK_PERMISSION_DESCRIPTORS`, `EXTERNAL_ACCESS_DESCRIPTORS`)
 *   -> `src/modules/controlCenter/engine/centralEngine.ts` (`executeSingleAgent`)
 * - [미구현 4] 프롬프트(`unifiedGuidelines` + `teamPrompts` + `personalGuidelinesById`) 자동 조합·전달:
 *   -> `src/modules/controlCenter/engine/centralEngine.ts` (`buildReferenceAwareSystemInstruction`)
 * - [미구현 5] 승인된 작업 계획서(`approvedWorkPlans`) 업무 실행 전환 및 D/G 보관소 자동 백업 라우팅:
 *   -> `src/modules/controlCenter/engine/controlCenterDataReference.ts` (`buildStorageAndPlanReference`)
 *   -> `src/modules/controlCenter/engine/centralEngine.ts` (`dispatchCommand`, `signAndArchiveTask`)
 * ============================================================================
 */

export {
  buildAssignmentEligibilityMap,
  buildControlCenterDataReference,
  buildQuotaReferenceMap,
  buildStorageAndPlanReference,
  buildTaskDataReference,
  resolveAgentJobTrack,
  resolveAgentQuotaReference,
  type AgentAssignmentEligibility,
  type AgentQuotaReferenceEntry,
  type ControlCenterDataReferenceSnapshot,
  type StorageAndPlanReference,
  type TaskDataReferenceSummary,
};

export interface ControlCenterWindowProps {
  runtimeBridge?: RuntimeBridge;
  storageProvider?: SharedStorageProvider;
  /**
   * [후속 담당자 연동 콜백]
   * 중앙통제실 내부 스토어(`SharedControlStore`) 또는 한도 폴링(`EmployeeUsageLimitsMap`)이
   * 갱신될 때 정규화된 데이터 참조 스냅샷을 수신합니다.
   */
  onDataReferenceChange?: (snapshot: ControlCenterDataReferenceSnapshot) => void;
}

export const ControlCenterWindow: React.FC<ControlCenterWindowProps> = ({
  runtimeBridge,
  storageProvider,
  onDataReferenceChange,
} = {}) => {
  const { windows, bringToFront, closeWindow, getZIndex, isWindowFocused } =
    useWindowManager();
  const isAndroid = detectAppPlatform() === 'android';
  const win =
    windows[CONTROL_CENTER_WINDOW_ID] ??
    createDefaultFolderWindowState(CONTROL_CENTER_WINDOW_ID, 'AI 중앙통제실');
  const containerRef = useRef<HTMLDivElement>(null);
  const { titleBarProps, windowStyle } = useDraggableWindow(
    CONTROL_CENTER_WINDOW_ID,
    containerRef
  );
  const { resizeHandles } = useResizableWindow(
    CONTROL_CENTER_WINDOW_ID,
    containerRef
  );

  if (!win.isOpen) {
    return null;
  }
  // Minimized: stay mounted (hidden) so restore is instant and connector probes are not re-run.
  const hiddenStyle = win.isMinimized ? { display: 'none' } : undefined;

  const focused = isWindowFocused(CONTROL_CENTER_WINDOW_ID);

  return (
    <div
      ref={containerRef}
      style={{
        ...windowStyle,
        position: 'fixed',
        left: win.isMaximized ? '4px' : (windowStyle.left ?? '50%'),
        top: win.isMaximized ? '4px' : (windowStyle.top ?? 'calc(50% - 26px)'),
        transform: !win.isMaximized && windowStyle.left === undefined ? 'translate(-50%, -50%)' : undefined,
        width: win.isMaximized ? 'calc(100vw - 8px)' : win.size.width,
        height: win.isMaximized ? 'calc(100dvh - 60px)' : win.size.height,
        maxWidth: win.isMaximized ? 'calc(100vw - 8px)' : 'calc(100vw - 16px)',
        maxHeight: win.isMaximized ? 'calc(100dvh - 60px)' : 'calc(100dvh - 68px)',
        zIndex: getZIndex(CONTROL_CENTER_WINDOW_ID),
        ...hiddenStyle,
      }}
      onMouseDown={() => bringToFront(CONTROL_CENTER_WINDOW_ID)}
      className={`cyber-window flex flex-col overflow-hidden rounded-xl border ${
        focused
          ? 'border-purple-400/75 shadow-[0_0_24px_rgba(168,85,247,0.22)]'
          : 'border-purple-500/30'
      } bg-[#0d0919]/95 backdrop-blur-md`}
    >
      <div
        {...titleBarProps}
        className="flex h-10 shrink-0 cursor-move items-center justify-between border-b border-purple-400/25 bg-[#161029]/95 px-3 select-none"
      >
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-purple-200">
          <span className="inline-flex items-center gap-0.5 text-purple-400/80" aria-hidden="true">
            ///
          </span>
          <span>AI 중앙통제실</span>
          <span className="text-[10px] font-normal text-slate-400">
            CENTRAL_AI_COMMAND
          </span>
        </div>
        <CyberWindowControls
          windowId={CONTROL_CENTER_WINDOW_ID}
          windowLabel="AI 중앙통제실"
        />
      </div>
      <div className="relative flex-1 min-h-0 overflow-hidden">
        {isAndroid ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="rounded-xl border border-purple-400/35 bg-[#161029]/90 px-6 py-5 shadow-lg">
              <p className="text-base font-semibold text-purple-100">
                PC전용 컨텐츠 입니다
              </p>
              <p className="mt-2 text-xs text-slate-300">
                AI 중앙통제실은 안드로이드에서 임시로 제한되어 있습니다.
              </p>
              <button
                type="button"
                onClick={() => closeWindow(CONTROL_CENTER_WINDOW_ID)}
                className="mt-4 rounded-lg border border-purple-400/50 bg-purple-500/20 px-4 py-1.5 text-xs font-medium text-purple-100 hover:bg-purple-500/30"
              >
                확인
              </button>
            </div>
          </div>
        ) : (
          <CyberRabbitControlModule
            windowTitle="AI 중앙통제실"
            runtimeBridge={runtimeBridge}
            storageProvider={storageProvider}
            onDataReferenceChange={onDataReferenceChange}
          />
        )}
      </div>
      {!win.isMaximized && resizeHandles}
    </div>
  );
};

export default ControlCenterWindow;

