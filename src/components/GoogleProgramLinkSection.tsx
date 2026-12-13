import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Laptop,
  Link2,
  Loader2,
  Monitor,
  PlusCircle,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { getGoogleAuthManager, type GoogleAuthState } from '../utils/googleAuthManager';
import {
  getCalendarBidirectionalSyncManager,
  type CalendarSyncStatusSnapshot,
} from '../utils/calendarBidirectionalSync';
import {
  CURRENT_PROGRAM_CATEGORY,
  CURRENT_PROGRAM_ID,
  CURRENT_PROGRAM_NAME,
  PROGRAM_LINK_FEATURE_SLOTS,
  RABBIT_PROGRAM_CATALOG,
  getGoogleProgramLinkV2Manager,
  isValidSixDigitUniqueCode,
  type LinkedFeatureTargetV2,
  type LocalDeviceIdentityV2,
  type ProgramLinkFeatureSlot,
  type RabbitOsPlatform,
  type RabbitProgramCategory,
  type RabbitProgramId,
  type RegisteredProgramEntryV2,
} from '../utils/googleProgramLinkV2';

function formatDateTime(iso: string | undefined): string {
  if (!iso) return '기록 없음';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getCategoryBadgeStyle(category: RabbitProgramCategory): string {
  switch (category) {
    case 'OS':
      return 'border-[#80e5ee88] bg-[#0c2530] text-[#80e5ee]';
    case 'DIARY':
      return 'border-[#e5a2ff88] bg-[#29133d] text-[#f0c4ff]';
    case 'TALK':
      return 'border-[#00ff9d88] bg-[#09241b] text-[#00ff9d]';
  }
}

function getCategoryKoreanLabel(category: RabbitProgramCategory): 'OS' | '다이어리' | '러비러비톡' {
  switch (category) {
    case 'OS':
      return 'OS';
    case 'DIARY':
      return '다이어리';
    case 'TALK':
      return '러비러비톡';
  }
}

function OsPlatformIcon({ platform }: { platform: RabbitOsPlatform }) {
  if (platform === 'Android') return <Smartphone size={13} className="text-[#00ff9d]" />;
  if (platform === 'Windows') return <Monitor size={13} className="text-[#80e5ee]" />;
  return <Laptop size={13} className="text-[#e5a2ff]" />;
}

export interface GoogleProgramLinkSectionProps {
  active?: boolean;
  onNotice?: (message: string) => void;
}

export const GoogleProgramLinkSection: React.FC<GoogleProgramLinkSectionProps> = ({
  active = false,
  onNotice,
}) => {
  const authManager = getGoogleAuthManager();
  const linkManager = getGoogleProgramLinkV2Manager();

  const [authState, setAuthState] = useState<GoogleAuthState>(() => authManager.getState());
  const [deviceIdentity, setDeviceIdentity] = useState<LocalDeviceIdentityV2>(() =>
    linkManager.getDeviceIdentity()
  );
  const [deviceNameInput, setDeviceNameInput] = useState<string>(
    () => linkManager.getDeviceIdentity().deviceName
  );
  const isEditingDeviceNameRef = useRef(false);

  const accountEmail = authState.account?.email || null;
  const isGoogleConnected = Boolean(authState.account && accountEmail);

  const [currentRegistration, setCurrentRegistration] = useState<RegisteredProgramEntryV2 | null>(
    () => linkManager.getCurrentProgramRegistration(accountEmail)
  );
  const [deviceGroups, setDeviceGroups] = useState(() =>
    linkManager.getRegisteredProgramsGroupedByDevice(accountEmail)
  );
  const [allPrograms, setAllPrograms] = useState<RegisteredProgramEntryV2[]>(() =>
    linkManager.getRegisteredPrograms(accountEmail)
  );
  const [linkedTargets, setLinkedTargets] = useState<
    Partial<Record<ProgramLinkFeatureSlot, LinkedFeatureTargetV2>>
  >(() => linkManager.getLinkedTargets(accountEmail));

  const [showRegistrationPopup, setShowRegistrationPopup] = useState(false);
  const [popupWasExisting, setPopupWasExisting] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const [isRegistering, setIsRegistering] = useState(false);
  const [isSyncingRegistry, setIsSyncingRegistry] = useState(false);
  const [verifyingSlot, setVerifyingSlot] = useState<ProgramLinkFeatureSlot | null>(null);

  const [selectedCodeBySlot, setSelectedCodeBySlot] = useState<
    Record<ProgramLinkFeatureSlot, string>
  >({
    diary: '',
    talk: '',
    os_peer: '',
  });

  // 타 기기 프로그램 등록 폼 상태
  const [showCompanionForm, setShowCompanionForm] = useState(false);
  const [companionProgramId, setCompanionProgramId] = useState<RabbitProgramId>('cyber_diary');
  const [companionCodeInput, setCompanionCodeInput] = useState('');
  const [companionDeviceNameInput, setCompanionDeviceNameInput] = useState('');
  const [companionOsPlatform, setCompanionOsPlatform] = useState<RabbitOsPlatform>('Android');

  const calendarSyncManager = getCalendarBidirectionalSyncManager();
  const [calendarSyncStatus, setCalendarSyncStatus] = useState<CalendarSyncStatusSnapshot>(() =>
    calendarSyncManager.getStatus()
  );
  const [isSyncingCalendar, setIsSyncingCalendar] = useState(false);

  const [pendingDeleteTarget, setPendingDeleteTarget] = useState<
    | null
    | {
        kind: 'program';
        entry: RegisteredProgramEntryV2;
      }
    | {
        kind: 'device';
        deviceId: string;
        deviceName: string;
        osPlatform: RabbitOsPlatform;
        programs: RegisteredProgramEntryV2[];
      }
  >(null);
  const [isDeletingDevice, setIsDeletingDevice] = useState(false);

  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  const refreshLinkState = (email: string | null) => {
    const dev = linkManager.getDeviceIdentity();
    setDeviceIdentity(dev);
    setDeviceNameInput((prev) => (isEditingDeviceNameRef.current ? prev : dev.deviceName));
    const curReg = linkManager.getCurrentProgramRegistration(email);
    setCurrentRegistration(curReg);
    setDeviceGroups(linkManager.getRegisteredProgramsGroupedByDevice(email));
    const progs = linkManager.getRegisteredPrograms(email);
    setAllPrograms(progs);
    const targets = linkManager.getLinkedTargets(email);
    setLinkedTargets(targets);

    setSelectedCodeBySlot((prev) => ({
      diary: targets.diary?.targetUniqueCode || prev.diary || '',
      talk: targets.talk?.targetUniqueCode || prev.talk || '',
      os_peer: targets.os_peer?.targetUniqueCode || prev.os_peer || '',
    }));
  };

  useEffect(() => {
    void linkManager.ensureHydrated().then(() => {
      refreshLinkState(authManager.getState().account?.email || null);
      setCalendarSyncStatus(calendarSyncManager.getStatus());
    });
    const unsubAuth = authManager.subscribe((next) => {
      setAuthState(next);
      refreshLinkState(next.account?.email || null);
      setCalendarSyncStatus(calendarSyncManager.getStatus());
    });
    const unsubLink = linkManager.subscribe(() => {
      refreshLinkState(authManager.getState().account?.email || null);
      setCalendarSyncStatus(calendarSyncManager.getStatus());
    });
    const unsubCal = calendarSyncManager.subscribeStatus((snap) => {
      setCalendarSyncStatus(snap);
    });
    return () => {
      unsubAuth();
      unsubLink();
      unsubCal();
    };
  }, [authManager, linkManager, calendarSyncManager]);

  const emitNotice = (text: string, type: 'success' | 'info' | 'error' = 'info') => {
    setStatusBanner({ type, text });
    if (onNotice) onNotice(text);
  };

  /**
   * 프로그램 등록 버튼 클릭 핸들러:
   * - 최초 등록 시 6자리 고유번호 자동 생성 후 등록 정보 팝업 표시
   * - 이미 등록된 경우 기존 번호를 유지한 채 새 번호를 생성하지 않고 등록 정보 팝업 표시
   */
  const handleRegisterProgramClick = async () => {
    if (!authState.account || !accountEmail) {
      emitNotice('먼저 Google 계정을 연결해 주세요.', 'error');
      return;
    }

    setIsRegistering(true);
    try {
      const result = await linkManager.registerCurrentProgram(authState.account, {
        customDeviceName: deviceNameInput.trim() || undefined,
        syncDrive: true,
      });
      refreshLinkState(accountEmail);
      setPopupWasExisting(!result.createdNew);
      setShowRegistrationPopup(true);

      if (result.createdNew) {
        emitNotice(
          `[${CURRENT_PROGRAM_NAME}] 최초 등록 완료! 고정 6자리 고유번호 [${result.entry.uniqueCode}]가 발급되었습니다.`,
          'success'
        );
      } else {
        emitNotice(
          `이미 등록된 프로그램입니다. 기존 고정 6자리 고유번호 [${result.entry.uniqueCode}]를 그대로 표시합니다.`,
          'info'
        );
      }
    } catch (err: any) {
      emitNotice(err?.message || '프로그램 등록 중 오류가 발생했습니다.', 'error');
    } finally {
      setIsRegistering(false);
    }
  };

  const handleSaveDeviceName = () => {
    const trimmed = deviceNameInput.trim();
    if (!trimmed) {
      emitNotice('기기 이름을 입력해 주세요.', 'error');
      return;
    }
    const updated = linkManager.renameCurrentDevice(trimmed, accountEmail);
    isEditingDeviceNameRef.current = false;
    setDeviceIdentity(updated);
    setDeviceNameInput(updated.deviceName);
    refreshLinkState(accountEmail);
    emitNotice(`기기 이름이 "${updated.deviceName}"(으)로 자동 저장되었습니다. (고유 기기 식별자 유지)`, 'success');
  };

  const handleCopyUniqueCode = async (code: string) => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard blocked in some iframe contexts
    }
  };

  const handleSyncRegistry = async () => {
    if (!accountEmail) {
      emitNotice('Google 계정이 연결되어 있지 않습니다.', 'error');
      return;
    }
    setIsSyncingRegistry(true);
    try {
      const res = await linkManager.syncAccountRegistryWithGoogleDrive(accountEmail);
      refreshLinkState(accountEmail);
      emitNotice(res.message, res.synced ? 'success' : 'info');
    } catch (err: any) {
      emitNotice(err?.message || '레지스트리 동기화에 실패했습니다.', 'error');
    } finally {
      setIsSyncingRegistry(false);
    }
  };

  const handleRegisterCompanionProgram = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountEmail) {
      emitNotice('Google 계정을 먼저 연결해 주세요.', 'error');
      return;
    }
    const code = companionCodeInput.trim();
    if (!isValidSixDigitUniqueCode(code)) {
      emitNotice('고유번호는 앞자리 0을 허용하는 숫자 6자리로 입력해 주세요. (예: 042819)', 'error');
      return;
    }
    const devName =
      companionDeviceNameInput.trim() ||
      `${companionOsPlatform} ${RABBIT_PROGRAM_CATALOG[companionProgramId].categoryKorean} 기기`;

    try {
      const entry = linkManager.registerCompanionProgramByCode({
        accountEmail,
        programId: companionProgramId,
        uniqueCode: code,
        deviceName: devName,
        osPlatform: companionOsPlatform,
      });
      refreshLinkState(accountEmail);
      setCompanionCodeInput('');
      setCompanionDeviceNameInput('');
      setShowCompanionForm(false);
      emitNotice(
        `[${entry.programName} · ${entry.deviceName}] (고유번호: ${entry.uniqueCode}) 프로그램이 Google 계정 목록에 등록되었습니다.`,
        'success'
      );
    } catch (err: any) {
      emitNotice(err?.message || '외부 프로그램 등록에 실패했습니다.', 'error');
    }
  };

  const handleSelectTargetForSlot = (slot: ProgramLinkFeatureSlot) => {
    if (!accountEmail) {
      emitNotice('Google 계정을 먼저 연결해 주세요.', 'error');
      return;
    }
    const targetCode = (selectedCodeBySlot[slot] || '').trim();
    if (!targetCode) {
      emitNotice('연결할 대상 기기의 프로그램을 선택해 주세요.', 'error');
      return;
    }
    try {
      const linked = linkManager.selectLinkTarget({
        accountEmail,
        slot,
        targetUniqueCode: targetCode,
      });
      refreshLinkState(accountEmail);
      const slotMeta = PROGRAM_LINK_FEATURE_SLOTS[slot];
      emitNotice(
        `[${slotMeta.label}] 단일 연결 대상이 [${linked.targetDeviceName} · #${linked.targetUniqueCode}](으)로 지정 및 자동 저장되었습니다.`,
        'success'
      );
    } catch (err: any) {
      emitNotice(err?.message || '연결 대상 설정에 실패했습니다.', 'error');
    }
  };

  const handleUnlinkSlot = (slot: ProgramLinkFeatureSlot) => {
    if (!accountEmail) return;
    const removed = linkManager.unlinkTarget(accountEmail, slot);
    refreshLinkState(accountEmail);
    setSelectedCodeBySlot((prev) => ({ ...prev, [slot]: '' }));
    if (removed) {
      const slotMeta = PROGRAM_LINK_FEATURE_SLOTS[slot];
      emitNotice(`[${slotMeta.label}] 연결이 해제되고 변경 사항이 자동 저장되었습니다.`, 'info');
    }
  };

  const handleVerifySlotConnection = async (slot: ProgramLinkFeatureSlot) => {
    if (!accountEmail) {
      emitNotice('Google 계정이 연결되어 있지 않습니다.', 'error');
      return;
    }
    setVerifyingSlot(slot);
    try {
      const res = await linkManager.verifyTargetConnection(accountEmail, slot, {
        syncDrive: true,
      });
      refreshLinkState(accountEmail);
      emitNotice(
        `[${PROGRAM_LINK_FEATURE_SLOTS[slot].label}] ${res.message}`,
        res.ok ? 'success' : 'error'
      );
    } finally {
      setVerifyingSlot(null);
    }
  };

  const handleConfirmDeleteDevice = async () => {
    if (!accountEmail || !pendingDeleteTarget) return;
    setIsDeletingDevice(true);
    try {
      const result =
        pendingDeleteTarget.kind === 'program'
          ? await linkManager.removeConnectedDevice({
              accountEmail,
              registrationKey: pendingDeleteTarget.entry.registrationKey,
              uniqueCode: pendingDeleteTarget.entry.uniqueCode,
              syncDrive: true,
            })
          : await linkManager.removeConnectedDevice({
              accountEmail,
              deviceId: pendingDeleteTarget.deviceId,
              syncDrive: true,
            });

      refreshLinkState(accountEmail);
      if (result.revokedSlots.length > 0) {
        setSelectedCodeBySlot((prev) => {
          const next = { ...prev };
          for (const slot of result.revokedSlots) {
            next[slot] = '';
          }
          return next;
        });
      }
      setCalendarSyncStatus(calendarSyncManager.getStatus());
      setPendingDeleteTarget(null);
      emitNotice(result.message, result.ok ? 'success' : 'error');
    } catch (err: any) {
      emitNotice(err?.message || '연결 기기 삭제 중 오류가 발생했습니다.', 'error');
    } finally {
      setIsDeletingDevice(false);
    }
  };

  const handleManualCalendarSync = async () => {
    setIsSyncingCalendar(true);
    try {
      const res = await calendarSyncManager.syncNow();
      emitNotice(res.message, res.ok ? 'success' : res.status === 'offline-queued' ? 'info' : 'error');
    } finally {
      setIsSyncingCalendar(false);
    }
  };

  const getEligibleProgramsForSlot = (slot: ProgramLinkFeatureSlot): RegisteredProgramEntryV2[] => {
    const slotMeta = PROGRAM_LINK_FEATURE_SLOTS[slot];
    return allPrograms.filter((p) => {
      if (p.programId !== slotMeta.targetProgramId) return false;
      if (slot === 'os_peer' && p.deviceId === deviceIdentity.deviceId) return false;
      return true;
    });
  };

  return (
    <section
      data-settings-section="program_link"
      data-active={active}
      data-testid="google-program-link-v2-section"
      className="cyber-settings-card space-y-4 text-xs text-[#ead8f6]"
    >
      <header>
        <Link2 size={18} />
        <h3>프로그램 연동</h3>
        <small>GOOGLE PROGRAM LINK // V2</small>
      </header>

      {/* 헤더: Google 계정 기반 프로그램 연동 V2 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b085cd33] pb-3">
        <div>
          <h4 className="text-sm font-bold text-[#f5e9ff] flex items-center gap-2">
            <span>Google 계정 기반 프로그램 연동 V2</span>
            <span className="rounded border border-[#80e5ee66] bg-[#0c2530] px-1.5 py-0.5 font-mono text-[10px] text-[#80e5ee]">
              고정 6자리 고유번호
            </span>
          </h4>
          <p className="text-[11px] text-[#b39bc6] mt-0.5">
            Google 계정에 등록된 고정 6자리 고유번호로 CyberRabbit OS · 다이어리 · 러비러비톡을 연결합니다.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            data-testid="program-link-v2-account-badge"
            className={`inline-flex items-center gap-1.5 rounded px-2 py-1 font-mono text-[10.5px] border ${
              isGoogleConnected
                ? 'border-[#00ff9d66] bg-[#09241b] text-[#00ff9d]'
                : 'border-[#f59e0b66] bg-[#24180b] text-[#fde68a]'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isGoogleConnected ? 'bg-[#00ff9d]' : 'bg-[#f59e0b]'
              }`}
            />
            {isGoogleConnected ? `Google 연결됨 (${accountEmail})` : 'Google 계정 미연결'}
          </span>
        </div>
      </div>

      {/* 현재 프로그램 및 기기 식별 카드 */}
      <div className="rounded-lg border border-[#b085cd44] bg-[#0c0714] p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu size={15} className="text-[#e5a2ff]" />
            <span className="font-bold text-[#f5e9ff]">현재 프로그램 및 기기 식별 정보</span>
            <span
              data-testid="current-program-category-badge"
              className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${getCategoryBadgeStyle(
                CURRENT_PROGRAM_CATEGORY
              )}`}
            >
              프로그램 구분: {getCategoryKoreanLabel(CURRENT_PROGRAM_CATEGORY)} ({CURRENT_PROGRAM_NAME})
            </span>
          </div>

          {currentRegistration ? (
            <span
              data-testid="current-program-fixed-code-badge"
              className="inline-flex items-center gap-1.5 rounded border border-[#00ff9d88] bg-[#09241b] px-2.5 py-1 font-mono text-xs font-bold text-[#00ff9d]"
            >
              <QrCode size={13} />
              고정 고유번호: #{currentRegistration.uniqueCode}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded border border-[#b085cd55] bg-[#1a102a] px-2 py-0.5 font-mono text-[10.5px] text-[#cbb4da]">
              미등록 상태
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[11px]">
          <div className="rounded border border-[#b085cd26] bg-[#140c22] px-2.5 py-2">
            <div className="text-[10px] text-[#9d80b3]">프로그램 고유 식별자 / 이름</div>
            <div className="text-[#f5e9ff] font-bold mt-0.5">
              {CURRENT_PROGRAM_ID} · {CURRENT_PROGRAM_NAME}
            </div>
          </div>
          <div className="rounded border border-[#b085cd26] bg-[#140c22] px-2.5 py-2">
            <div className="text-[10px] text-[#9d80b3]">고유 기기 식별자 / 운영체제 (이름과 별도 고정)</div>
            <div className="text-[#80e5ee] font-bold mt-0.5 truncate" title={deviceIdentity.deviceId}>
              {deviceIdentity.deviceId} ({deviceIdentity.osPlatform})
            </div>
          </div>
          <div className="rounded border border-[#b085cd26] bg-[#140c22] px-2.5 py-2">
            <div className="text-[10px] text-[#9d80b3]">기기 이름 (업데이트 시 기존 이름 유지)</div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <input
                type="text"
                aria-label="현재 기기 이름"
                value={deviceNameInput}
                onFocus={() => {
                  isEditingDeviceNameRef.current = true;
                }}
                onBlur={() => {
                  isEditingDeviceNameRef.current = false;
                }}
                onChange={(e) => {
                  isEditingDeviceNameRef.current = true;
                  setDeviceNameInput(e.target.value);
                }}
                className="min-w-0 flex-1 rounded border border-[#b085cd55] bg-[#0c0714] px-2 py-0.5 text-[11px] text-[#f5e9ff] focus:border-[#80e5ee] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveDeviceName}
                className="rounded border border-[#b085cd66] bg-[#241438] px-2 py-0.5 text-[10px] text-[#e5a2ff] hover:bg-[#351d52] cursor-pointer shrink-0"
              >
                이름 저장
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="text-[11px] text-[#b39bc6]">
            {currentRegistration
              ? `이 기기는 고유번호 [${currentRegistration.uniqueCode}](으)로 등록되어 있습니다. 재실행·재부팅 후에도 동일 번호가 유지됩니다.`
              : 'Google 계정 연결 후 [프로그램 등록] 버튼을 누르면 6자리 고유번호가 자동 생성되어 영구 고정됩니다.'}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="program-link-register-btn"
              disabled={!isGoogleConnected || isRegistering}
              onClick={() => void handleRegisterProgramClick()}
              className="inline-flex items-center gap-1.5 rounded border border-[#e5a2ff] bg-[#4c2666] px-3.5 py-1.5 text-xs font-bold text-[#fff0ff] hover:bg-[#613182] disabled:opacity-40 cursor-pointer shadow-[0_0_15px_rgba(229,162,255,0.25)]"
            >
              {isRegistering ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Sparkles size={14} className="text-[#80e5ee]" />
              )}
              <span>프로그램 등록 {currentRegistration ? '· 등록 정보 보기' : ''}</span>
            </button>

            {isGoogleConnected && (
              <button
                type="button"
                data-testid="program-link-sync-btn"
                disabled={isSyncingRegistry}
                onClick={() => void handleSyncRegistry()}
                className="inline-flex items-center gap-1.5 rounded border border-[#80e5ee77] bg-[#102834] px-3 py-1.5 text-xs font-semibold text-[#80e5ee] hover:bg-[#163848] disabled:opacity-40 cursor-pointer"
              >
                <RefreshCw size={13} className={isSyncingRegistry ? 'animate-spin' : ''} />
                <span>등록 목록 동기화</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {statusBanner && (
        <div
          role="status"
          className={`rounded border px-3 py-2 text-[11px] flex items-center justify-between gap-2 ${
            statusBanner.type === 'error'
              ? 'border-[#f8717188] bg-[#2a1019] text-[#fecaca]'
              : statusBanner.type === 'success'
              ? 'border-[#00ff9d66] bg-[#09241b] text-[#a7f3d0]'
              : 'border-[#80e5ee66] bg-[#0c222e] text-[#bae6fd]'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 size={14} className="shrink-0" />
            <span>{statusBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-[10px] underline opacity-80 hover:opacity-100 cursor-pointer shrink-0"
          >
            닫기
          </button>
        </div>
      )}

      {/* 연동 기능별 단일 연결 대상 관리 */}
      <div className="rounded-lg border border-[#b085cd44] bg-[#0c0714] p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b085cd26] pb-2">
          <div>
            <h5 className="font-bold text-[#f5e9ff] flex items-center gap-2">
              <ShieldCheck size={15} className="text-[#00ff9d]" />
              <span>연동 기능별 연결 대상 관리 (단일 기기 지정)</span>
            </h5>
            <p className="text-[11px] text-[#b39bc6] mt-0.5">
              각 연동 기능(다이어리 · 러비러비톡 · 서브 OS)은 대상 기기를 하나만 지정할 수 있으며, 변경 시 즉시 자동 저장됩니다.
            </p>
          </div>
          <span className="font-mono text-[10px] text-[#00ff9d] bg-[#09241b] border border-[#00ff9d44] rounded px-2 py-0.5">
            AUTO-SAVE ACTIVE
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          {(['diary', 'talk', 'os_peer'] as ProgramLinkFeatureSlot[]).map((slot) => {
            const meta = PROGRAM_LINK_FEATURE_SLOTS[slot];
            const currentLink = linkedTargets[slot] || null;
            const eligible = getEligibleProgramsForSlot(slot);
            const selectedCode = selectedCodeBySlot[slot] || currentLink?.targetUniqueCode || '';

            return (
              <div
                key={slot}
                data-testid={`program-link-slot-${slot}`}
                className="rounded-lg border border-[#b085cd33] bg-[#140c22] p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${getCategoryBadgeStyle(
                        meta.targetCategory
                      )}`}
                    >
                      {meta.targetCategoryKorean}
                    </span>
                    <span className="font-bold text-[#f5e9ff]">{meta.label}</span>
                    <span className="text-[10.5px] text-[#9d80b3]">({meta.description})</span>
                  </div>

                  {currentLink ? (
                    <span
                      data-testid={`program-link-slot-status-${slot}`}
                      className="inline-flex items-center gap-1 rounded border border-[#00ff9d66] bg-[#09241b] px-2 py-0.5 font-mono text-[10px] text-[#00ff9d]"
                    >
                      <Check size={11} />
                      연결됨: #{currentLink.targetUniqueCode} ({currentLink.targetDeviceName})
                    </span>
                  ) : (
                    <span
                      data-testid={`program-link-slot-status-${slot}`}
                      className="inline-flex items-center rounded border border-[#b085cd44] bg-[#1c102e] px-2 py-0.5 font-mono text-[10px] text-[#a58cb9]"
                    >
                      미연결 (지정된 기기 없음)
                    </span>
                  )}
                </div>

                {currentLink && (
                  <div className="rounded border border-[#00ff9d33] bg-[#081b15] px-2.5 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5 font-mono">
                      <div className="text-[#a7f3d0] font-bold">
                        단일 연결 대상: [{currentLink.targetProgramName}] {currentLink.targetDeviceName} ({currentLink.targetOsPlatform}) · 고유번호 #{currentLink.targetUniqueCode}
                      </div>
                      <div className="text-[10px] text-[#6ee7b7]">
                        상태: {currentLink.statusMessage} · 최근 확인: {formatDateTime(currentLink.lastVerifiedAt)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid={`program-link-verify-${slot}`}
                        disabled={!isGoogleConnected || verifyingSlot === slot}
                        onClick={() => void handleVerifySlotConnection(slot)}
                        className="inline-flex items-center gap-1 rounded border border-[#80e5ee77] bg-[#102834] px-2.5 py-1 text-[10.5px] text-[#80e5ee] hover:bg-[#17394a] cursor-pointer"
                      >
                        <RefreshCw
                          size={11}
                          className={verifyingSlot === slot ? 'animate-spin' : ''}
                        />
                        연결 상태 확인
                      </button>
                      <button
                        type="button"
                        data-testid={`program-link-unlink-${slot}`}
                        disabled={!isGoogleConnected}
                        onClick={() => handleUnlinkSlot(slot)}
                        className="inline-flex items-center gap-1 rounded border border-[#f59e0b77] bg-[#2a1d0d] px-2.5 py-1 text-[10.5px] text-[#fde68a] hover:bg-[#3d2a12] cursor-pointer"
                      >
                        <Unlink size={11} />
                        연결 해제
                      </button>
                      <button
                        type="button"
                        data-testid={`program-link-delete-target-${slot}`}
                        disabled={!isGoogleConnected || isDeletingDevice}
                        onClick={() => {
                          const matched = allPrograms.find(
                            (p) =>
                              p.uniqueCode === currentLink.targetUniqueCode &&
                              p.deviceId === currentLink.targetDeviceId
                          );
                          if (matched) {
                            setPendingDeleteTarget({ kind: 'program', entry: matched });
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded border border-[#f8717177] bg-[#2a1019] px-2.5 py-1 text-[10.5px] text-[#fecaca] hover:bg-[#3d1623] cursor-pointer"
                      >
                        <Trash2 size={11} />
                        삭제
                      </button>
                    </div>
                  </div>
                )}

                {slot === 'diary' && currentLink && (
                  <div
                    data-testid="diary-calendar-sync-status-bar"
                    className="rounded border border-[#80e5ee33] bg-[#0a1a24] px-2.5 py-1.5 text-[10.5px] flex flex-wrap items-center justify-between gap-2 font-mono"
                  >
                    <div className="flex items-center gap-1.5 text-[#bae6fd] min-w-0">
                      <Calendar size={12} className="text-[#80e5ee] shrink-0" />
                      <span className="truncate">
                        양방향 달력 동기화: {calendarSyncStatus.message}
                        {calendarSyncStatus.lastSyncedAt
                          ? ` · 최근: ${formatDateTime(calendarSyncStatus.lastSyncedAt)}`
                          : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      data-testid="diary-calendar-sync-now-btn"
                      disabled={!isGoogleConnected || isSyncingCalendar}
                      onClick={() => void handleManualCalendarSync()}
                      className="inline-flex items-center gap-1 rounded border border-[#80e5ee66] bg-[#102834] px-2 py-0.5 text-[10px] text-[#80e5ee] hover:bg-[#17394a] disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      <RefreshCw size={10} className={isSyncingCalendar ? 'animate-spin' : ''} />
                      지금 동기화
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <select
                    aria-label={`${meta.label} 대상 기기 선택`}
                    data-testid={`program-link-select-${slot}`}
                    disabled={!isGoogleConnected || eligible.length === 0}
                    value={selectedCode}
                    onChange={(e) =>
                      setSelectedCodeBySlot((prev) => ({ ...prev, [slot]: e.target.value }))
                    }
                    className="min-w-[220px] flex-1 rounded border border-[#b085cd55] bg-[#0c0714] px-2.5 py-1.5 font-mono text-[11px] text-[#f5e9ff] focus:border-[#80e5ee] focus:outline-none disabled:opacity-50"
                  >
                    <option value="">
                      {eligible.length === 0
                        ? `등록된 [${meta.targetCategoryKorean}] 프로그램 없음 (아래에서 기기 등록 가능)`
                        : `-- 연결할 [${meta.targetCategoryKorean}] 기기 선택 (1개만 지정) --`}
                    </option>
                    {eligible.map((item) => (
                      <option key={item.registrationKey} value={item.uniqueCode}>
                        [{item.osPlatform}] {item.deviceName} — {item.programName} (#{item.uniqueCode})
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    data-testid={`program-link-apply-${slot}`}
                    disabled={!isGoogleConnected || !selectedCode}
                    onClick={() => handleSelectTargetForSlot(slot)}
                    className="inline-flex items-center gap-1.5 rounded border border-[#e5a2ff] bg-[#432357] px-3 py-1.5 text-[11px] font-bold text-[#fff0ff] hover:bg-[#582e71] disabled:opacity-40 cursor-pointer"
                  >
                    <Link2 size={12} />
                    {currentLink ? '연결 대상 변경' : '연결 대상 선택'}
                  </button>
                </div>
              </div>
            );
          })}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#b085cd33] bg-[#140c22] p-3">
            <span className="font-bold text-[#f5e9ff]">라비</span>
            <span className="text-[#a58cb9]">연동 미지원</span>
          </div>
        </div>
      </div>

      {/* 등록된 프로그램 목록 조회 (기기별 구분) */}
      <div className="rounded-lg border border-[#b085cd44] bg-[#0c0714] p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b085cd26] pb-2">
          <div>
            <h5 className="font-bold text-[#f5e9ff] flex items-center gap-2">
              <Monitor size={15} className="text-[#80e5ee]" />
              <span>Google 계정 등록 프로그램 목록 (기기별 구분)</span>
              <span className="rounded bg-[#221336] px-2 py-0.5 font-mono text-[10px] text-[#e5a2ff]">
                총 {allPrograms.length}개 프로그램 · {deviceGroups.length}대 기기
              </span>
            </h5>
            <p className="text-[11px] text-[#b39bc6] mt-0.5">
              동일 Google 계정에 등록된 OS · 다이어리 · 러비러비톡 프로그램을 기기별로 구분하여 조회합니다.
            </p>
          </div>

          <button
            type="button"
            data-testid="toggle-companion-register-form"
            disabled={!isGoogleConnected}
            onClick={() => setShowCompanionForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded border border-[#80e5ee77] bg-[#102834] px-2.5 py-1 text-[11px] font-semibold text-[#80e5ee] hover:bg-[#163848] disabled:opacity-40 cursor-pointer"
          >
            <PlusCircle size={13} />
            {showCompanionForm ? '타 기기 번호 등록 닫기' : '타 기기 고유번호 직접 등록'}
          </button>
        </div>

        {/* 타 기기 · 외부 프로그램(다이어리, 러비러비톡) 6자리 고유번호 등록 폼 */}
        {showCompanionForm && (
          <form
            data-testid="companion-program-register-form"
            onSubmit={handleRegisterCompanionProgram}
            className="rounded-lg border border-[#80e5ee55] bg-[#0e1d28] p-3 space-y-2.5"
          >
            <div className="text-[11px] font-bold text-[#80e5ee]">
              다른 기기(다이어리 · 러비러비톡 · 서브 OS)에서 발급된 고정 6자리 고유번호 등록
            </div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2">
              <label className="space-y-1">
                <span className="text-[10px] font-mono text-[#bae6fd]">프로그램 종류</span>
                <select
                  aria-label="등록할 프로그램 종류"
                  data-testid="companion-program-id-select"
                  value={companionProgramId}
                  onChange={(e) => setCompanionProgramId(e.target.value as RabbitProgramId)}
                  className="w-full rounded border border-[#80e5ee55] bg-[#09131a] px-2 py-1.5 text-[11px] text-[#f5e9ff]"
                >
                  <option value="cyber_diary">다이어리 (사이버 다이어리)</option>
                  <option value="lovey_dovey_talk">러비러비톡 (LoveyDoveyTalk)</option>
                  <option value="cyberrabbit_os">OS (CyberRabbit OS - 타 기기)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-mono text-[#bae6fd]">6자리 고유번호 (앞자리 0 허용)</span>
                <input
                  type="text"
                  data-testid="companion-unique-code-input"
                  maxLength={6}
                  inputMode="numeric"
                  placeholder="예: 042819"
                  value={companionCodeInput}
                  onChange={(e) => setCompanionCodeInput(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                  className="w-full rounded border border-[#80e5ee55] bg-[#09131a] px-2.5 py-1.5 font-mono text-[11px] text-[#00ff9d]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-mono text-[#bae6fd]">설치 기기 이름</span>
                <input
                  type="text"
                  data-testid="companion-device-name-input"
                  placeholder="예: 갤럭시 탭 다이어리"
                  value={companionDeviceNameInput}
                  onChange={(e) => setCompanionDeviceNameInput(e.target.value)}
                  className="w-full rounded border border-[#80e5ee55] bg-[#09131a] px-2.5 py-1.5 text-[11px] text-[#f5e9ff]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[10px] font-mono text-[#bae6fd]">운영체제</span>
                <select
                  aria-label="등록할 기기 운영체제"
                  data-testid="companion-os-select"
                  value={companionOsPlatform}
                  onChange={(e) => setCompanionOsPlatform(e.target.value as RabbitOsPlatform)}
                  className="w-full rounded border border-[#80e5ee55] bg-[#09131a] px-2 py-1.5 text-[11px] text-[#f5e9ff]"
                >
                  <option value="Android">Android</option>
                  <option value="Windows">Windows</option>
                  <option value="Web">Web</option>
                </select>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="submit"
                data-testid="companion-register-submit"
                className="inline-flex items-center gap-1.5 rounded border border-[#00ff9d88] bg-[#09241b] px-3 py-1.5 text-[11px] font-bold text-[#00ff9d] hover:bg-[#0e3628] cursor-pointer"
              >
                <Check size={13} />
                목록에 프로그램 추가
              </button>
            </div>
          </form>
        )}

        {!isGoogleConnected ? (
          <div className="rounded border border-[#b085cd26] bg-[#140c22] p-4 text-center text-[11px] text-[#a58cb9] space-y-2">
            <div>
              이 페이지의 Google 계정 · Drive 연동에서 계정을 연결하면 계정에 등록된 프로그램 목록이 표시됩니다.
            </div>
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(new CustomEvent('cyber-open-settings-section', { detail: 'google' }))
              }
              className="inline-flex items-center gap-1.5 rounded border border-[#e5a2ff] bg-[#432357] px-3 py-1.5 text-[11px] font-bold text-[#fff0ff] hover:bg-[#582e71] cursor-pointer"
            >
              Google 연동 설정으로 이동
            </button>
          </div>
        ) : deviceGroups.length === 0 ? (
          <div className="rounded border border-[#b085cd26] bg-[#140c22] p-4 text-center text-[11px] text-[#a58cb9]">
            아직 등록된 프로그램이 없습니다. [프로그램 등록] 버튼을 눌러 현재 CyberRabbit OS의 6자리 고유번호를 발급받으세요.
          </div>
        ) : (
          <div className="space-y-2.5" data-testid="registered-device-groups">
            {deviceGroups.map((group) => (
              <div
                key={group.deviceId}
                className="rounded-lg border border-[#b085cd33] bg-[#140c22] p-2.5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b085cd22] pb-1.5">
                  <div className="flex items-center gap-2">
                    <OsPlatformIcon platform={group.osPlatform} />
                    <span className="font-bold text-[#f5e9ff]">{group.deviceName}</span>
                    <span className="rounded border border-[#b085cd44] bg-[#1f1233] px-1.5 py-0.5 font-mono text-[10px] text-[#cbb4da]">
                      {group.osPlatform}
                    </span>
                    {group.isCurrentDevice && (
                      <span className="rounded border border-[#80e5ee66] bg-[#0c2530] px-1.5 py-0.5 font-mono text-[10px] text-[#80e5ee]">
                        현재 기기
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] text-[#9d80b3]">
                      기기 ID: {group.deviceId}
                    </span>
                    {!group.isCurrentDevice && (
                      <button
                        type="button"
                        data-testid={`delete-device-group-${group.deviceId}`}
                        disabled={isDeletingDevice}
                        onClick={() =>
                          setPendingDeleteTarget({
                            kind: 'device',
                            deviceId: group.deviceId,
                            deviceName: group.deviceName,
                            osPlatform: group.osPlatform,
                            programs: group.programs,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded border border-[#f8717166] bg-[#2a1019] px-2 py-0.5 text-[10px] font-semibold text-[#fecaca] hover:bg-[#3d1623] disabled:opacity-40 cursor-pointer"
                      >
                        <Trash2 size={11} />
                        기기 삭제
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {group.programs.map((prog) => {
                    const isSelfProgram =
                      group.isCurrentDevice && prog.programId === CURRENT_PROGRAM_ID;
                    const isCurrentlyLinked = Object.values(linkedTargets).some(
                      (t) =>
                        t &&
                        t.targetProgramId === prog.programId &&
                        t.targetDeviceId === prog.deviceId &&
                        t.targetUniqueCode === prog.uniqueCode
                    );
                    return (
                      <div
                        key={prog.registrationKey}
                        className="rounded border border-[#b085cd26] bg-[#0d0817] px-2.5 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-bold ${getCategoryBadgeStyle(
                                prog.programCategory
                              )}`}
                            >
                              {getCategoryKoreanLabel(prog.programCategory)}
                            </span>
                            <span className="font-bold text-[#f5e9ff] truncate">
                              {prog.programName}
                            </span>
                            {isCurrentlyLinked ? (
                              <span className="rounded border border-[#00ff9d55] bg-[#09241b] px-1.5 py-0.5 font-mono text-[9.5px] text-[#00ff9d]">
                                연동 중
                              </span>
                            ) : !isSelfProgram ? (
                              <span className="rounded border border-[#b085cd44] bg-[#1e1230] px-1.5 py-0.5 font-mono text-[9.5px] text-[#cbb4da]">
                                미사용 · 개별 삭제 가능
                              </span>
                            ) : null}
                          </div>
                          <div className="font-mono text-[10px] text-[#9d80b3] truncate">
                            식별자: {prog.programId} · 등록: {formatDateTime(prog.registeredAt)}
                          </div>
                        </div>

                        <div className="shrink-0 flex items-center gap-1.5">
                          <div className="rounded border border-[#00ff9d66] bg-[#09241b] px-2 py-1 font-mono text-xs font-bold text-[#00ff9d]">
                            #{prog.uniqueCode}
                          </div>
                          {!isSelfProgram && (
                            <button
                              type="button"
                              data-testid={`delete-program-${prog.uniqueCode}`}
                              aria-label={`${prog.deviceName} ${prog.programName} 연결 기기 삭제`}
                              disabled={isDeletingDevice}
                              onClick={() =>
                                setPendingDeleteTarget({ kind: 'program', entry: prog })
                              }
                              className="inline-flex items-center gap-1 rounded border border-[#f8717166] bg-[#2a1019] px-2 py-1 text-[10px] font-semibold text-[#fecaca] hover:bg-[#3d1623] disabled:opacity-40 cursor-pointer"
                            >
                              <Trash2 size={11} />
                              삭제
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 프로그램 등록 정보 팝업 (고정 6자리 고유번호 모달) */}
      {showRegistrationPopup && currentRegistration && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#08040f]/85 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="프로그램 등록 정보 팝업"
          data-testid="program-registration-info-popup"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              setShowRegistrationPopup(false);
            }
          }}
        >
          <div className="w-full max-w-md rounded-xl border-2 border-[#e5a2ff] bg-[#140b24] p-5 text-[#f5e9ff] shadow-[0_0_40px_rgba(229,162,255,0.4)] space-y-4">
            <div className="flex items-center justify-between border-b border-[#b085cd44] pb-3">
              <div className="flex items-center gap-2 font-mono text-xs text-[#e5a2ff]">
                <QrCode size={16} className="text-[#80e5ee]" />
                <span>PROGRAM_LINK_V2 // REGISTRATION INFO</span>
              </div>
              <button
                type="button"
                aria-label="등록 정보 팝업 닫기"
                onClick={() => setShowRegistrationPopup(false)}
                className="rounded p-1 text-[#b39bc6] hover:bg-[#2a163d] hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="rounded-lg border border-[#00ff9d88] bg-[#071f17] p-4 text-center space-y-2">
              <div className="text-[10.5px] font-mono text-[#6ee7b7]">
                {popupWasExisting
                  ? '이미 등록된 기기입니다 · 기존 고정 고유번호 유지됨'
                  : '최초 프로그램 등록 완료 · 고정 6자리 고유번호 발급됨'}
              </div>
              <div
                data-testid="popup-fixed-unique-code"
                className="font-mono text-3xl font-extrabold tracking-[0.25em] text-[#00ff9d] drop-shadow-[0_0_12px_rgba(0,255,157,0.5)]"
              >
                {currentRegistration.uniqueCode}
              </div>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleCopyUniqueCode(currentRegistration.uniqueCode)}
                  className="inline-flex items-center gap-1.5 rounded border border-[#00ff9d88] bg-[#0c3326] px-3 py-1 font-mono text-[11px] font-bold text-[#00ff9d] hover:bg-[#124735] cursor-pointer"
                >
                  {copiedCode ? <Check size={12} /> : <Copy size={12} />}
                  {copiedCode ? '고유번호 복사됨' : '6자리 고유번호 복사'}
                </button>
              </div>
              <p className="text-[10.5px] text-[#a7f3d0]/90 pt-1">
                이 6자리 고유번호(앞자리 0 포함)는 최초 등록 이후 영구 고정되며, 프로그램 재실행 및 기기 재부팅 후에도 변하지 않습니다.
              </p>
            </div>

            <div className="rounded-lg border border-[#b085cd44] bg-[#0d0718] p-3.5 space-y-2 font-mono text-[11px]">
              <div className="flex items-center justify-between gap-2 border-b border-[#b085cd22] pb-1.5">
                <span className="text-[#a58cb9]">프로그램 구분</span>
                <span className="font-bold text-[#80e5ee]">
                  {getCategoryKoreanLabel(currentRegistration.programCategory)} ({currentRegistration.programName})
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-[#b085cd22] pb-1.5">
                <span className="text-[#a58cb9]">프로그램 고유 식별자</span>
                <span className="font-bold text-[#f5e9ff]">{currentRegistration.programId}</span>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-[#b085cd22] pb-1.5">
                <span className="text-[#a58cb9]">프로그램 이름</span>
                <span className="font-bold text-[#f5e9ff]">{currentRegistration.programName}</span>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-[#b085cd22] pb-1.5">
                <span className="text-[#a58cb9]">설치 기기 식별자</span>
                <span className="text-[#e5a2ff]">{currentRegistration.deviceId}</span>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-[#b085cd22] pb-1.5">
                <span className="text-[#a58cb9]">기기 이름</span>
                <span className="text-[#f5e9ff]">{currentRegistration.deviceName}</span>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-[#b085cd22] pb-1.5">
                <span className="text-[#a58cb9]">운영체제</span>
                <span className="text-[#80e5ee]">{currentRegistration.osPlatform}</span>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-[#b085cd22] pb-1.5">
                <span className="text-[#a58cb9]">Google 계정</span>
                <span className="text-[#cbb4da] truncate">{currentRegistration.accountEmail}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#a58cb9]">최초 등록 일시</span>
                <span className="text-[#cbb4da]">{formatDateTime(currentRegistration.registeredAt)}</span>
              </div>
            </div>

            <button
              type="button"
              data-testid="close-registration-popup-btn"
              onClick={() => setShowRegistrationPopup(false)}
              className="w-full rounded-lg border border-[#e5a2ff] bg-[#4c2666] py-2 font-mono text-xs font-bold text-[#fff0ff] hover:bg-[#613182] cursor-pointer"
            >
              [ 확인 · 닫기 ]
            </button>
          </div>
        </div>
      )}

      {/* 연결 기기 삭제 확인 팝업 */}
      {pendingDeleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#08040f]/85 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="연결 기기 삭제 확인"
          data-testid="program-link-delete-confirm-popup"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget && !isDeletingDevice) {
              setPendingDeleteTarget(null);
            }
          }}
        >
          <div className="w-full max-w-md rounded-xl border-2 border-[#f87171] bg-[#1a0b16] p-5 text-[#fde8f0] shadow-[0_0_40px_rgba(248,113,113,0.35)] space-y-4">
            <div className="flex items-center justify-between border-b border-[#f8717144] pb-3">
              <div className="flex items-center gap-2 font-mono text-xs font-bold text-[#fca5a5]">
                <AlertTriangle size={16} className="text-[#f87171]" />
                <span>연결 기기 삭제 및 양방향 연동 해제 확인</span>
              </div>
              <button
                type="button"
                aria-label="삭제 확인 팝업 닫기"
                disabled={isDeletingDevice}
                onClick={() => setPendingDeleteTarget(null)}
                className="rounded p-1 text-[#d4a3b5] hover:bg-[#331424] hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="rounded-lg border border-[#f8717144] bg-[#120710] p-3 font-mono text-[11px] space-y-1.5">
              {pendingDeleteTarget.kind === 'program' ? (
                <>
                  <div className="font-bold text-[#fff0f6]">
                    {pendingDeleteTarget.entry.deviceName} · {pendingDeleteTarget.entry.programName}
                  </div>
                  <div className="text-[#fca5a5]">
                    운영체제: {pendingDeleteTarget.entry.osPlatform} · 고유번호: #
                    {pendingDeleteTarget.entry.uniqueCode}
                  </div>
                  <div className="text-[10px] text-[#cbb4da] break-all">
                    고유 기기 ID: {pendingDeleteTarget.entry.deviceId}
                  </div>
                </>
              ) : (
                <>
                  <div className="font-bold text-[#fff0f6]">
                    {pendingDeleteTarget.deviceName} ({pendingDeleteTarget.osPlatform})
                  </div>
                  <div className="text-[10px] text-[#cbb4da] break-all">
                    고유 기기 ID: {pendingDeleteTarget.deviceId}
                  </div>
                  <div className="text-[#fca5a5]">
                    포함된 프로그램 {pendingDeleteTarget.programs.length}개:{' '}
                    {pendingDeleteTarget.programs
                      .map((p) => `${p.programName}(#${p.uniqueCode})`)
                      .join(', ')}
                  </div>
                </>
              )}
            </div>

            <ul className="space-y-1.5 text-[11.5px] leading-relaxed text-[#f3d1df]">
              <li>• 선택한 기기만 삭제되며, 다른 기기의 연결 상태에는 영향을 주지 않습니다.</li>
              <li>• 상대 기기가 오프라인이거나 기존 앱이 삭제된 상태에서도 즉시 삭제되며 목록에 다시 나타나지 않습니다.</li>
              <li>• 양쪽 프로그램의 연결 정보와 연동 권한이 해제되어 원격 실행 및 달력 동기화가 중단됩니다.</li>
              <li className="text-[#a7f3d0]">
                • 기기 등록 정보 삭제와 사용자 데이터(일정·기록·아카이브)는 완전히 분리되어 데이터는 그대로 보존됩니다.
              </li>
              <li className="text-[#bae6fd]">
                • 필요 시 기존 6자리 숫자 고유번호 방식으로 언제든 다시 연동할 수 있습니다.
              </li>
            </ul>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                data-testid="cancel-delete-device-btn"
                disabled={isDeletingDevice}
                onClick={() => setPendingDeleteTarget(null)}
                className="rounded-lg border border-[#b085cd66] bg-[#241438] px-3.5 py-2 font-mono text-xs font-semibold text-[#ead8f6] hover:bg-[#351d52] disabled:opacity-40 cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                data-testid="confirm-delete-device-btn"
                disabled={isDeletingDevice}
                onClick={() => void handleConfirmDeleteDevice()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#f87171] bg-[#7f1d3a] px-4 py-2 font-mono text-xs font-bold text-[#fff0f5] hover:bg-[#9f2448] disabled:opacity-40 cursor-pointer"
              >
                {isDeletingDevice ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Trash2 size={13} />
                )}
                <span>삭제 및 연동 해제</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
