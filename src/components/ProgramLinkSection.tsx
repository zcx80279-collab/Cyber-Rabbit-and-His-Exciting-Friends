import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  MonitorSmartphone,
  Play,
  RefreshCw,
  Server,
  ShieldAlert,
  Unlink,
  XCircle,
} from 'lucide-react';
import {
  getProgramLinkManager,
  PROGRAM_LINK_FEATURE_SLOTS,
  PROGRAM_LINK_PROTOCOL_NAME,
  PROGRAM_LINK_PROTOCOL_VERSION,
  type ConnectionLiveStatus,
  type FeatureSlotId,
  type IncomingPairingRequest,
  type OneTimeAuthCodeState,
  type PairedProgramConnection,
  type ProgramLinkRegistryState,
} from '../utils/programLinkManager';

interface ProgramLinkSectionProps {
  active?: boolean;
  onNotice?: (message: string) => void;
}

function formatRemainingTime(expiresAt: number, now: number): string {
  const diffSec = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const min = Math.floor(diffSec / 60);
  const sec = diffSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function getStatusBadgeMeta(status: ConnectionLiveStatus): {
  label: string;
  bg: string;
  border: string;
  text: string;
} {
  switch (status) {
    case 'CONNECTED':
      return {
        label: '연결됨',
        bg: 'rgba(16, 185, 129, 0.16)',
        border: 'rgba(52, 211, 153, 0.55)',
        text: '#6ee7b7',
      };
    case 'CHECKING':
      return {
        label: '확인 중…',
        bg: 'rgba(56, 189, 248, 0.16)',
        border: 'rgba(56, 189, 248, 0.5)',
        text: '#7dd3fc',
      };
    case 'OFFLINE':
      return {
        label: '오프라인 (응답 없음)',
        bg: 'rgba(245, 158, 11, 0.16)',
        border: 'rgba(251, 191, 36, 0.5)',
        text: '#fcd34d',
      };
    case 'DISCONNECTED':
    default:
      return {
        label: '연결 해제됨',
        bg: 'rgba(244, 63, 94, 0.15)',
        border: 'rgba(251, 113, 133, 0.45)',
        text: '#fda4af',
      };
  }
}

export function ProgramLinkSection({ active = false, onNotice }: ProgramLinkSectionProps) {
  const manager = getProgramLinkManager();

  const [registry, setRegistry] = useState<ProgramLinkRegistryState>(() => manager.getState());
  const [activeOtp, setActiveOtp] = useState<OneTimeAuthCodeState | null>(() => manager.getActiveOtp());
  const [incomingRequests, setIncomingRequests] = useState<IncomingPairingRequest[]>(() =>
    manager.getIncomingRequests()
  );

  const [deviceNameInput, setDeviceNameInput] = useState<string>(() => manager.getState().deviceName);
  const [relayUrlInput, setRelayUrlInput] = useState<string>(() => manager.getState().relayBaseUrl);
  const [showRelayConfig, setShowRelayConfig] = useState(false);

  const [inputCode, setInputCode] = useState('');
  const [isGeneratingOtp, setIsGeneratingOtp] = useState(false);
  const [isRequestingLink, setIsRequestingLink] = useState(false);
  const [checkingConnId, setCheckingConnId] = useState<string | null>(null);
  const [checkingAll, setCheckingAll] = useState(false);
  const [runningFeatureId, setRunningFeatureId] = useState<string | null>(null);
  const [copiedOtp, setCopiedOtp] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [statusFeedback, setStatusFeedback] = useState<{
    kind: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);

  const reportFeedback = (kind: 'info' | 'success' | 'error', text: string) => {
    setStatusFeedback({ kind, text });
    if (onNotice) {
      onNotice(text);
    }
  };

  useEffect(() => {
    void manager.hydrateFromPersistentStorage();
    manager.startRelayPolling(2500);

    const syncFromManager = () => {
      setRegistry(manager.getState());
      setActiveOtp(manager.getActiveOtp());
      setIncomingRequests(manager.getIncomingRequests());
    };

    const unsubscribe = manager.subscribe(syncFromManager);
    syncFromManager();

    return () => {
      unsubscribe();
      manager.stopRelayPolling();
    };
  }, [manager]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowTick(Date.now());
      setActiveOtp(manager.getActiveOtp());
      setIncomingRequests(manager.getIncomingRequests());
    }, 1000);
    return () => clearInterval(timer);
  }, [manager]);

  const handleSaveDeviceName = () => {
    const trimmed = deviceNameInput.trim();
    if (!trimmed) {
      reportFeedback('error', '기기 이름을 입력해 주세요.');
      return;
    }
    manager.setDeviceName(trimmed);
    reportFeedback('success', `현재 기기 이름이 「${trimmed}」(으)로 저장되었습니다.`);
  };

  const handleSaveRelayUrl = () => {
    const trimmed = relayUrlInput.trim() || '/api/program-link';
    manager.setRelayBaseUrl(trimmed);
    setRelayUrlInput(manager.getState().relayBaseUrl);
    reportFeedback('info', `연동 중계 주소가 「${manager.getState().relayBaseUrl}」(으)로 설정되었습니다.`);
  };

  const handleGenerateOtp = async () => {
    setIsGeneratingOtp(true);
    try {
      const otp = await manager.generateOneTimeAuthCode();
      setActiveOtp(otp);
      setCopiedOtp(false);
      reportFeedback(
        'info',
        `일회용 인증번호 [${otp.formattedCode}]가 생성되었습니다. 5분 이내에 연결할 프로그램에서 입력해 주세요.`
      );
    } catch (err: any) {
      reportFeedback('error', err?.message || '인증번호 생성 중 오류가 발생했습니다.');
    } finally {
      setIsGeneratingOtp(false);
    }
  };

  const handleCopyOtp = async () => {
    if (!activeOtp) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeOtp.code);
        setCopiedOtp(true);
        setTimeout(() => setCopiedOtp(false), 2000);
      }
    } catch {
      // Ignore clipboard permission failure
    }
  };

  const handleRequestConnection = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanCode = inputCode.trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      reportFeedback('error', '숫자 6자리 일회용 인증번호를 입력해 주세요.');
      return;
    }
    setIsRequestingLink(true);
    setStatusFeedback({
      kind: 'info',
      text: '상대 프로그램에 연결을 요청하고 수락을 대기하고 있습니다…',
    });
    try {
      const conn = await manager.requestConnectionWithCode(inputCode);
      setInputCode('');
      reportFeedback(
        'success',
        `「${conn.remoteProgramName}」 (${conn.remoteDeviceName})와(과) 연결이 완료되었습니다.`
      );
    } catch (err: any) {
      reportFeedback(
        'error',
        err?.message || '연결 요청이 실패했거나 상대 프로그램에서 수락하지 않았습니다.'
      );
    } finally {
      setIsRequestingLink(false);
    }
  };

  const handleAcceptIncoming = async (req: IncomingPairingRequest) => {
    try {
      const conn = await manager.acceptIncomingRequest(req.requestId);
      reportFeedback(
        'success',
        `「${conn.remoteProgramName}」 (${conn.remoteDeviceName})의 연결 요청을 수락했습니다.`
      );
    } catch (err: any) {
      reportFeedback('error', err?.message || '연결 요청 수락 중 오류가 발생했습니다.');
    }
  };

  const handleRejectIncoming = async (req: IncomingPairingRequest) => {
    try {
      await manager.rejectIncomingRequest(req.requestId);
      reportFeedback(
        'info',
        `「${req.requester.programName}」 (${req.requester.deviceName})의 연결 요청을 거절했습니다.`
      );
    } catch (err: any) {
      reportFeedback('error', err?.message || '연결 요청 거절 처리 중 오류가 발생했습니다.');
    }
  };

  const handleCheckConnection = async (conn: PairedProgramConnection) => {
    setCheckingConnId(conn.connectionId);
    try {
      const status = await manager.checkConnectionStatus(conn.connectionId);
      if (status === 'CONNECTED') {
        reportFeedback(
          'success',
          `「${conn.remoteProgramName}」 (${conn.remoteDeviceName}) 연결 상태: 정상 연결됨`
        );
      } else if (status === 'OFFLINE') {
        reportFeedback(
          'error',
          `「${conn.remoteProgramName}」 (${conn.remoteDeviceName}) 연결 상태: 현재 오프라인이거나 응답이 없습니다.`
        );
      } else {
        reportFeedback(
          'error',
          `「${conn.remoteProgramName}」 (${conn.remoteDeviceName}) 연결이 해제되었거나 인증이 만료되었습니다.`
        );
      }
    } finally {
      setCheckingConnId(null);
    }
  };

  const handleCheckAllConnections = async () => {
    if (registry.connections.length === 0) return;
    setCheckingAll(true);
    try {
      const results = await manager.checkAllConnectionsStatus();
      const connectedCount = Object.values(results).filter((s) => s === 'CONNECTED').length;
      reportFeedback(
        connectedCount > 0 ? 'success' : 'info',
        `연결 상태 확인 완료: 전체 ${registry.connections.length}개 중 ${connectedCount}개 온라인 연결됨`
      );
    } finally {
      setCheckingAll(false);
    }
  };

  const handleDisconnect = async (conn: PairedProgramConnection) => {
    await manager.disconnectConnection(conn.connectionId);
    reportFeedback(
      'info',
      `「${conn.remoteProgramName}」 (${conn.remoteDeviceName}) 연결을 해제했습니다.`
    );
  };

  const handleChangeFeatureTarget = (slotId: FeatureSlotId, connectionId: string) => {
    try {
      manager.setFeatureTarget(slotId, connectionId || null);
      const slot = PROGRAM_LINK_FEATURE_SLOTS.find((s) => s.slotId === slotId);
      const conn = registry.connections.find((c) => c.connectionId === connectionId);
      if (conn) {
        reportFeedback(
          'success',
          `[${slot?.label || slotId}] 연결 대상이 「${conn.remoteProgramName} · ${conn.remoteDeviceName}」(으)로 지정되었습니다.`
        );
      } else {
        reportFeedback('info', `[${slot?.label || slotId}] 연결 대상 지정이 해제되었습니다.`);
      }
    } catch (err: any) {
      reportFeedback('error', err?.message || '기능별 연결 대상 변경에 실패했습니다.');
    }
  };

  const handleExecuteFeatureAction = async (slotId: FeatureSlotId) => {
    setRunningFeatureId(slotId);
    try {
      if (slotId === 'diary.calendar.read') {
        const res = await manager.fetchConnectedDiaryCalendarData();
        reportFeedback(res.ok ? 'success' : 'error', res.message);
        return;
      }
      const res = await manager.requestConnectedProgramLaunch(slotId);
      reportFeedback(res.ok ? 'success' : 'error', res.message);
    } finally {
      setRunningFeatureId(null);
    }
  };

  const isOtpActive =
    activeOtp &&
    (activeOtp.status === 'ACTIVE' || activeOtp.status === 'REQUESTED') &&
    nowTick < activeOtp.expiresAt;

  return (
    <section
      data-settings-section="program_link"
      data-active={active}
      className="cyber-settings-card"
      aria-label="프로그램 연동 관리"
    >
      <header>
        <Link2 size={18} />
        <h3>프로그램 연동 관리</h3>
        <small>
          {PROGRAM_LINK_PROTOCOL_NAME} v{PROGRAM_LINK_PROTOCOL_VERSION}
        </small>
      </header>

      <p>
        CyberRabbit OS, 다이어리, 러비러비톡을 일회용 인증번호로 안전하게 연결하고 기능별 연결 대상 기기를
        관리합니다.
      </p>

      {statusFeedback && (
        <div
          role="status"
          className="mb-3 rounded border px-3 py-2 text-[11px] leading-relaxed"
          style={{
            borderColor:
              statusFeedback.kind === 'error'
                ? 'rgba(251, 113, 133, 0.55)'
                : statusFeedback.kind === 'success'
                ? 'rgba(52, 211, 153, 0.55)'
                : 'rgba(128, 229, 238, 0.55)',
            background:
              statusFeedback.kind === 'error'
                ? 'rgba(69, 10, 26, 0.65)'
                : statusFeedback.kind === 'success'
                ? 'rgba(6, 59, 43, 0.65)'
                : 'rgba(16, 28, 42, 0.75)',
            color:
              statusFeedback.kind === 'error'
                ? '#fecdd3'
                : statusFeedback.kind === 'success'
                ? '#a7f3d0'
                : '#c3f2f8',
          }}
        >
          {statusFeedback.text}
        </div>
      )}

      {/* 1. 현재 프로그램 이름 및 현재 기기 이름 */}
      <div className="mb-3 rounded border border-[#b085cd44] bg-[#0e0917] p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#f3e4ff]">
            <MonitorSmartphone size={15} className="text-[#80e5ee]" />
            <span>현재 프로그램 및 기기 정보</span>
          </div>
          <span className="rounded border border-[#80e5ee44] bg-[#132230] px-2 py-0.5 font-mono text-[10px] text-[#80e5ee]">
            프로그램: {registry.programName} ({registry.platform.toUpperCase()})
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
          <div className="flex flex-col gap-1">
            <label
              htmlFor="program-link-device-name"
              className="text-[10px] text-[#a78ec0]"
            >
              현재 프로그램 이름: <strong className="text-[#f5e8ff]">{registry.programName}</strong> · 현재 기기 이름
            </label>
            <input
              id="program-link-device-name"
              type="text"
              value={deviceNameInput}
              onChange={(e) => setDeviceNameInput(e.target.value)}
              placeholder="예: 내 메인 데스크톱, 갤럭시 탭 S9"
              className="w-full rounded border border-[#b085cd66] bg-[#191026] px-2.5 py-1.5 text-xs text-[#f5e8ff] outline-none focus:border-[#80e5ee]"
            />
          </div>
          <div className="flex items-end gap-1.5">
            <button
              type="button"
              onClick={handleSaveDeviceName}
              className="h-[32px] rounded border border-[#e5a2ff88] bg-[#3b204d] px-3 text-xs font-medium text-[#fff0ff] hover:bg-[#502c66]"
            >
              기기 이름 저장
            </button>
            <button
              type="button"
              onClick={() => setShowRelayConfig((v) => !v)}
              className="flex h-[32px] items-center gap-1 rounded border border-[#b085cd55] bg-[#211330] px-2.5 text-[11px] text-[#d5bee6] hover:border-[#80e5ee]"
              title="네트워크 중계 서버 설정"
            >
              <Server size={13} />
              <span>통신 설정</span>
            </button>
          </div>
        </div>

        {showRelayConfig && (
          <div className="mt-2.5 border-t border-[#b085cd33] pt-2.5">
            <label
              htmlFor="program-link-relay-url"
              className="mb-1 block text-[10px] text-[#a78ec0]"
            >
              공통 중계 엔드포인트 (동일 기기는 자동 직접 연결되며, 외부 기기/네트워크 연결 시 사용됩니다)
            </label>
            <div className="flex gap-1.5">
              <input
                id="program-link-relay-url"
                type="text"
                value={relayUrlInput}
                onChange={(e) => setRelayUrlInput(e.target.value)}
                placeholder="/api/program-link 또는 https://..."
                className="flex-1 rounded border border-[#b085cd66] bg-[#191026] px-2.5 py-1 text-xs font-mono text-[#e8d6f7] outline-none focus:border-[#80e5ee]"
              />
              <button
                type="button"
                onClick={handleSaveRelayUrl}
                className="rounded border border-[#80e5ee66] bg-[#172a3a] px-2.5 py-1 text-[11px] text-[#b8f2f8] hover:bg-[#203c52]"
              >
                적용
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 수신된 연결 요청 수락 / 거절 배너 */}
      {incomingRequests.length > 0 && (
        <div className="mb-3 rounded border border-[#80e5ee] bg-[#122636] p-3">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[#80e5ee]">
            <ShieldAlert size={15} />
            <span>수신된 프로그램 연결 요청 ({incomingRequests.length}건)</span>
          </div>
          <div className="flex flex-col gap-2">
            {incomingRequests.map((req) => (
              <div
                key={req.requestId}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#80e5ee55] bg-[#0b1824] p-2.5"
              >
                <div className="text-xs">
                  <div className="font-semibold text-[#f0fdfa]">
                    {req.requester.programName}{' '}
                    <span className="text-[#7dd3fc]">({req.requester.deviceName})</span>
                  </div>
                  <div className="text-[10px] text-[#94a3b8]">
                    플랫폼: {req.requester.platform.toUpperCase()} · 인증번호: {req.code}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleAcceptIncoming(req)}
                    className="flex items-center gap-1 rounded border border-emerald-400/70 bg-emerald-900/60 px-2.5 py-1 text-xs font-semibold text-emerald-100 hover:bg-emerald-800/80"
                  >
                    <Check size={13} />
                    연결 수락
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRejectIncoming(req)}
                    className="flex items-center gap-1 rounded border border-rose-400/60 bg-rose-950/60 px-2.5 py-1 text-xs text-rose-200 hover:bg-rose-900/70"
                  >
                    <XCircle size={13} />
                    거절
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. 일회용 인증번호 생성 & 입력 (2열 구성) */}
      <div className="mb-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {/* 인증번호 생성 카드 */}
        <div className="flex flex-col justify-between rounded border border-[#b085cd44] bg-[#0e0917] p-3">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-[#e5a2ff]">
                <KeyRound size={14} />
                일회용 인증번호 생성
              </span>
              {activeOtp && (
                <span className="font-mono text-[10px] text-[#80e5ee]">
                  {isOtpActive
                    ? `유효시간 ${formatRemainingTime(activeOtp.expiresAt, nowTick)}`
                    : activeOtp.status === 'CONSUMED'
                    ? '사용 완료됨'
                    : '유효시간 만료'}
                </span>
              )}
            </div>
            <p className="mb-2.5 text-[11px] text-[#a992bd]">
              연결할 다른 프로그램(다이어리, 러비러비톡)에 입력할 1회용 인증번호를 발급합니다.
            </p>

            <div className="mb-2.5 flex min-h-[44px] items-center justify-between rounded border border-[#b085cd55] bg-[#160e24] px-3 py-2">
              {activeOtp ? (
                <>
                  <div className="flex flex-col">
                    <span
                      data-testid="program-link-generated-otp"
                      className={`font-mono text-base font-bold tracking-wider ${
                        isOtpActive ? 'text-[#80e5ee]' : 'text-[#7c6891] line-through'
                      }`}
                    >
                      {activeOtp.formattedCode}
                    </span>
                    <span className="text-[10px] text-[#9c84b2]">
                      {isOtpActive
                        ? activeOtp.status === 'REQUESTED'
                          ? '연결 요청 수신됨 (수락 대기 중)'
                          : '일회용 · 재사용 불가'
                        : activeOtp.status === 'CONSUMED'
                        ? '사용 완료 (재사용 불가)'
                        : '만료됨 (새로 생성 필요)'}
                    </span>
                  </div>
                  {isOtpActive && (
                    <button
                      type="button"
                      onClick={handleCopyOtp}
                      className="flex items-center gap-1 rounded border border-[#b085cd55] bg-[#241533] px-2 py-1 text-[10px] text-[#e5d4f3] hover:border-[#e5a2ff]"
                    >
                      {copiedOtp ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedOtp ? '복사됨' : '복사'}</span>
                    </button>
                  )}
                </>
              ) : (
                <span className="text-xs text-[#7e6794]">생성된 인증번호가 없습니다.</span>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={isGeneratingOtp}
            onClick={handleGenerateOtp}
            className="flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded border border-[#e5a2ff] bg-[#462559] px-3 py-1.5 text-xs font-semibold text-[#fff0ff] hover:bg-[#593070] disabled:opacity-50"
          >
            {isGeneratingOtp ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
            <span>{activeOtp ? '새 일회용 인증번호 생성' : '일회용 인증번호 생성'}</span>
          </button>
        </div>

        {/* 인증번호 입력 및 연결 요청 카드 */}
        <form
          onSubmit={handleRequestConnection}
          className="flex flex-col justify-between rounded border border-[#b085cd44] bg-[#0e0917] p-3"
        >
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-[#80e5ee]">
                <ExternalLink size={14} />
                인증번호 입력 · 연결 요청
              </span>
            </div>
            <p className="mb-2.5 text-[11px] text-[#a992bd]">
              다이어리 또는 러비러비톡에서 생성한 일회용 인증번호를 입력해 연결을 요청합니다.
            </p>

            <div className="mb-2.5">
              <input
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                value={inputCode}
                onChange={(e) => setInputCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="인증번호 6자리 입력 (예: 482910)"
                maxLength={6}
                aria-label="일회용 인증번호 입력"
                className="h-[44px] w-full rounded border border-[#b085cd66] bg-[#160e24] px-3 font-mono text-sm tracking-wider text-[#f5e8ff] outline-none focus:border-[#80e5ee]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isRequestingLink || !inputCode.trim()}
            className="flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded border border-[#80e5ee88] bg-[#193549] px-3 py-1.5 text-xs font-semibold text-[#d7f9fd] hover:bg-[#224761] disabled:opacity-40"
          >
            {isRequestingLink ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
            <span>{isRequestingLink ? '연결 수락 대기 중…' : '연결 요청'}</span>
          </button>
        </form>
      </div>

      {/* 3. 기능별 연결 대상 지정 및 변경 (단일 대상 보장) */}
      <div className="mb-3 rounded border border-[#b085cd44] bg-[#0e0917] p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold text-[#f3e4ff]">
            기능별 연결 대상 지정 (기능당 1개 기기만 지정)
          </span>
          <span className="font-mono text-[10px] text-[#9c84b2]">SINGLE-TARGET ROUTING</span>
        </div>
        <p className="mb-2.5 text-[11px] text-[#a992bd]">
          같은 프로그램이 여러 기기에 연결되어 있어도 각 기능은 지정된 단일 대상 기기로만 요청을 전송합니다.
        </p>

        <div className="flex flex-col gap-2">
          {PROGRAM_LINK_FEATURE_SLOTS.map((slot) => {
            const candidateConnections = registry.connections.filter(
              (c) => c.remoteProgramId === slot.targetProgramId && c.status !== 'DISCONNECTED'
            );
            const selectedConnId = registry.featureTargets[slot.slotId] || '';
            const selectedConn = candidateConnections.find((c) => c.connectionId === selectedConnId) || null;
            const isRunning = runningFeatureId === slot.slotId;

            return (
              <div
                key={slot.slotId}
                className="flex flex-col gap-2 rounded border border-[#b085cd33] bg-[#150d22] p-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-[#f3e4ff]">{slot.label}</span>
                    <span className="rounded bg-[#28183b] px-1.5 py-0.5 text-[10px] text-[#d4b6f0]">
                      대상 프로그램: {slot.targetProgramName}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-[#9b82b0]">{slot.description}</p>
                  <div className="mt-1 text-[11px] text-[#80e5ee]">
                    현재 연결 대상:{' '}
                    {selectedConn ? (
                      <strong>
                        {selectedConn.remoteProgramName} · {selectedConn.remoteDeviceName}
                      </strong>
                    ) : (
                      <span className="text-[#8e76a3]">지정된 기기 없음</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    aria-label={`${slot.label} 연결 대상 변경`}
                    value={selectedConnId}
                    onChange={(e) => handleChangeFeatureTarget(slot.slotId, e.target.value)}
                    className="h-[32px] min-w-[170px] rounded border border-[#b085cd66] bg-[#1e122d] px-2 text-xs text-[#f3e4ff] outline-none focus:border-[#80e5ee]"
                  >
                    <option value="">연결 대상 미지정</option>
                    {candidateConnections.map((conn) => (
                      <option key={conn.connectionId} value={conn.connectionId}>
                        {conn.remoteProgramName} · {conn.remoteDeviceName} (
                        {conn.status === 'CONNECTED' ? '연결됨' : '오프라인'})
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={!selectedConn || isRunning}
                    onClick={() => handleExecuteFeatureAction(slot.slotId)}
                    className="flex h-[32px] items-center gap-1 rounded border border-[#e5a2ff88] bg-[#3d2050] px-2.5 text-xs font-medium text-[#fff0ff] hover:bg-[#522c6b] disabled:opacity-40"
                  >
                    {isRunning ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : slot.slotId === 'diary.calendar.read' ? (
                      <Calendar size={13} />
                    ) : (
                      <Play size={13} />
                    )}
                    <span>
                      {slot.slotId === 'diary.calendar.read' ? '달력 데이터 조회' : '실행 요청'}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. 연결된 프로그램 및 기기 목록 */}
      <div className="rounded border border-[#b085cd44] bg-[#0e0917] p-3">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#f3e4ff]">
            연결된 프로그램 및 기기 목록 ({registry.connections.length}개)
          </span>
          <button
            type="button"
            disabled={registry.connections.length === 0 || checkingAll}
            onClick={handleCheckAllConnections}
            className="flex items-center gap-1 rounded border border-[#b085cd66] bg-[#221431] px-2.5 py-1 text-[11px] text-[#e8d5f7] hover:border-[#80e5ee] disabled:opacity-40"
          >
            <RefreshCw size={12} className={checkingAll ? 'animate-spin' : ''} />
            <span>전체 연결 상태 확인</span>
          </button>
        </div>

        {registry.connections.length === 0 ? (
          <div className="rounded border border-dashed border-[#b085cd33] bg-[#130c1e] py-5 text-center text-xs text-[#8f76a3]">
            현재 연결된 외부 프로그램이 없습니다. 일회용 인증번호를 생성하거나 입력하여 다이어리·러비러비톡과 연결해 보세요.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {registry.connections.map((conn) => {
              const isChecking = checkingConnId === conn.connectionId;
              const badge = getStatusBadgeMeta(isChecking ? 'CHECKING' : conn.status);
              const assignedSlots = PROGRAM_LINK_FEATURE_SLOTS.filter(
                (s) => registry.featureTargets[s.slotId] === conn.connectionId
              );

              return (
                <div
                  key={conn.connectionId}
                  className="flex flex-col gap-2 rounded border border-[#b085cd44] bg-[#160e24] p-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-xs text-[#f6ebff]">{conn.remoteProgramName}</strong>
                      <span className="text-xs text-[#c7aee0]">· {conn.remoteDeviceName}</span>
                      <span
                        className="rounded border px-1.5 py-0.5 text-[10px] font-medium"
                        style={{
                          background: badge.bg,
                          borderColor: badge.border,
                          color: badge.text,
                        }}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[#9b82b0]">
                      <span>플랫폼: {conn.remotePlatform.toUpperCase()}</span>
                      <span>
                        최근 확인:{' '}
                        {conn.lastVerifiedAt
                          ? new Date(conn.lastVerifiedAt).toLocaleTimeString('ko-KR')
                          : '미확인'}
                      </span>
                      {assignedSlots.length > 0 && (
                        <span className="text-[#80e5ee]">
                          지정된 기능: {assignedSlots.map((s) => s.label).join(', ')}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isChecking}
                      onClick={() => handleCheckConnection(conn)}
                      className="flex h-[30px] items-center gap-1 rounded border border-[#b085cd66] bg-[#241533] px-2.5 text-[11px] text-[#ead6f7] hover:border-[#80e5ee] disabled:opacity-50"
                    >
                      {isChecking ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <CheckCircle2 size={12} />
                      )}
                      <span>상태 확인</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDisconnect(conn)}
                      className="flex h-[30px] items-center gap-1 rounded border border-rose-400/50 bg-rose-950/50 px-2.5 text-[11px] text-rose-200 hover:bg-rose-900/70"
                    >
                      <Unlink size={12} />
                      <span>연결 해제</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
