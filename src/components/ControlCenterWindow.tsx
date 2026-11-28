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
  buildControlCenterDataReference,
  type AgentAssignmentEligibility,
  type AgentQuotaReferenceEntry,
  type ControlCenterDataReferenceSnapshot,
} from '../modules/controlCenter/engine/governancePolicy';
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
 * 후속 담당자가 외부 AI 직원의 [한도 조회(Quota / Usage Limits)] 및 [업무 배정(Task Assignment)]을
 * 일관된 구조로 참조·연동할 수 있도록 정규화된 데이터 참조 스냅샷(`ControlCenterDataReferenceSnapshot`)과
 * 순수 셀렉터 함수(`buildControlCenterDataReference`)를 제공합니다.
 *
 * ----------------------------------------------------------------------------
 * 1. 한도 조회 (Quota & Usage Limit) 데이터 참조 경로
 * ----------------------------------------------------------------------------
 * - 실시간 프로브 한도 (`agent.probe.quota: QuotaInfo`):
 *   - 조회 위치: `store.agents[i].probe?.quota`
 *   - 갱신 경로: `CentralControlEngine.refreshConnectorProbes()` -> `/api/control-center/connectors/status`
 *   - 실행 시 갱신: `CentralControlEngine.executeSingleAgent()` 응답의 `res.quotaUpdate` 반영
 * - 백그라운드 스케줄러 한도 (`usageLimits[agentId]: EmployeeUsageLimitStatus`):
 *   - 조회 위치: `useEmployeeUsageLimits()` 훅 -> `GET /api/control-center/usage-limits` (30초 주기 UI 폴링)
 *   - 스케줄러 제어: `POST /api/control-center/usage-limits/:employeeId/start` | `/stop` (기본 5분 주기)
 *   - 현재 구현 완료: `codex` (`server/controlCenter/codexUsageService.ts`)
 *   - [미구현 연동 대상]: `gpt`, `gemini`, `antigravity`, `gemini_work`
 *     -> 각 서비스의 CLI 또는 공식 API/헤더 파서를 `server/controlCenter/router.ts`의
 *        `/api/control-center/usage-limits` 및 `/:employeeId/start|stop` 라우트에 연결하세요.
 *
 * ----------------------------------------------------------------------------
 * 2. 업무 배정 (Task Assignment) 및 권한·순차 잠금 참조 경로
 * ----------------------------------------------------------------------------
 * - 직급 및 명령 권한 (`resolveCommandAuthority(agent)`):
 *   - `부장` 직급만 `hasCommandAuthority === true` (타 AI에게 업무 분배 및 인수인계 명령 가능)
 *   - `팀장`, `일반사원`, `신입사원`(통합팀 멀티 포함)은 실무 수행 전용이며 타 직원 배정 권한 없음
 * - 부서 및 직군별 배정 규칙:
 *   - 일반팀 (`general_chat`, `jobTrack: 'general'`): 연결됨 + 근무 중 + 한도 미소진 시 즉시 배정 가능
 *   - 코딩팀 (`development`, `jobTrack: 'development'`): 동시 실행 금지. 반드시 `canCodingAgentStartWork()`로
 *     `store.codingTeamLock`을 검증하고 `acquireCodingTeamLock()` 획득 후 순차 실행
 *   - 통합팀 (`shared_support`, `jobTrack: 'multi'`, `gemini_work`):
 *     일반 업무 배정 시 일반팀 규칙(`canAssignGeneralWork`), 코딩 업무 배정 시 코딩팀 순차 잠금(`canAssignCodingWork`) 적용
 * - 업무 배정 실행 진입점:
 *   - `CentralControlEngine.dispatchCommand({ commandText, targetMode, targetAiId, chatMode: 'work_order', ... })`
 *
 * ----------------------------------------------------------------------------
 * 3. 미구현 항목 후속 연동 체크리스트
 * ----------------------------------------------------------------------------
 * - [미구현 1] 직원별 자동 한도 조회 확장 (`gpt`, `gemini`, `antigravity`, `gemini_work`):
 *   `server/controlCenter/router.ts` 내 `/api/control-center/usage-limits` 라우트 주석 참조
 * - [미구현 2] `gemini_work` (통합팀 · 멀티 신입사원) 실제 실행 어댑터 연동:
 *   `server/controlCenter/adapters/geminiWorkAdapter.ts` 참조
 * - [미구현 3] 프롬프트(`unifiedGuidelines` + `teamPrompts` + `personalGuidelinesById`) 자동 조합·전달:
 *   `src/modules/controlCenter/engine/centralEngine.ts` 내 `buildReferenceAwareSystemInstruction` 주석 참조
 * - [미구현 4] 승인된 작업 계획서(`WorkPlanRecord.status === 'APPROVED'`) 기반 업무 배정 및 D/G 보관소 라우팅:
 *   `ControlCenterDataReferenceSnapshot.approvedWorkPlans` 및 `resolveVaultPath` / `resolveProjectStorage` 참조
 * - [미구현 5] 직원별 세부 작업 권한(`workPermissions`) 및 외부 접근 권한(`externalAccess`) 런타임 강제:
 *   `src/modules/controlCenter/engine/centralEngine.ts` 내 `executeSingleAgent` 주석 참조
 * ============================================================================
 */

export {
  buildControlCenterDataReference,
  type AgentAssignmentEligibility,
  type AgentQuotaReferenceEntry,
  type ControlCenterDataReferenceSnapshot,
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

  if (!win.isOpen || win.isMinimized) {
    return null;
  }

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

