import React, { useEffect, useState, useRef } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Unlink,
  UserCheck,
  X,
} from 'lucide-react';
import { getGoogleAuthManager, type GoogleAuthState } from '../utils/googleAuthManager';
import {
  getGoogleAuthPlatformLabel,
  isValidGoogleOAuthClientId,
  normalizeGoogleOAuthClientId,
  type GoogleOAuthClientIdSource,
} from '../utils/googleAuthPlatform';
import { formatBytes } from '../utils/storageCleaner';

function formatTimestamp(iso: string | undefined): string {
  if (!iso) return '기록 없음';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getConnectionStatusLabel(state: GoogleAuthState): string {
  if (state.busyAction === 'signin') return 'Google 로그인 진행 중…';
  if (state.busyAction === 'verify-drive') return 'Drive 권한 확인 중…';
  if (state.busyAction === 'disconnect') return '연결 해제 중…';
  if (state.busyAction === 'save-config') return 'OAuth 설정 저장 중…';
  switch (state.status) {
    case 'connected':
      return '계정 연결됨';
    case 'reauth-required':
      return '권한 재확인 필요';
    case 'not-configured':
      return '외부 설정 필요';
    case 'connecting':
      return '연결 중…';
    case 'error':
      return '연결 오류';
    default:
      return '연결 안 됨';
  }
}

function getClientIdSourceLabel(source?: GoogleOAuthClientIdSource): string {
  switch (source) {
    case 'user-file':
      return '앱 설정 파일 (유지됨)';
    case 'env':
      return '시스템 환경 변수';
    case 'bundled':
      return '앱 기본 설정';
    default:
      return '미설정';
  }
}

function getDriveAccessLabel(state: GoogleAuthState): string {
  if (!state.account) return '미확인';
  if (state.driveAccess?.verified && !state.needsReauth) return 'Drive API 접근 가능';
  if (state.needsReauth) return '토큰 만료 · 재인증 필요';
  return '접근 확인 필요';
}

function GoogleLogoSvg() {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      width="16"
      height="16"
      aria-hidden="true"
      className="shrink-0 block"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
      <path fill="none" d="M0 0h48v48H0z" />
    </svg>
  );
}

interface GoogleAccountSectionProps {
  active: boolean;
  onNotice?: (message: string) => void;
}

export function GoogleAccountSection({ active, onNotice }: GoogleAccountSectionProps) {
  const manager = getGoogleAuthManager();
  const [state, setState] = useState<GoogleAuthState>(() => manager.getState());
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [copiedSha1, setCopiedSha1] = useState(false);
  const [clientIdInput, setClientIdInput] = useState(() => manager.getState().configuredClientId || '');
  const [clientIdValidationError, setClientIdValidationError] = useState<string | null>(null);
  const [showDesktopConfigEditor, setShowDesktopConfigEditor] = useState<boolean>(
    () => !manager.getState().clientConfigured
  );

  const prevBusyActionRef = useRef(state.busyAction);

  const handleCopySha1 = async (sha1: string) => {
    if (!sha1) return;
    try {
      await navigator.clipboard?.writeText(sha1);
      setCopiedSha1(true);
      window.setTimeout(() => setCopiedSha1(false), 2000);
    } catch {
      // Clipboard API may be blocked in restricted contexts
    }
  };

  useEffect(() => {
    const unsub = manager.subscribe((next) => setState(next));
    if (!manager.getState().initialized) {
      void manager.initialize({ verifyDrive: false });
    }
    return unsub;
  }, [manager]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [state.account?.photoUrl]);

  useEffect(() => {
    if (state.platform === 'windows-electron') {
      if (!state.clientConfigured) {
        setShowDesktopConfigEditor(true);
      }
      if (state.configuredClientId) {
        setClientIdInput((prev) => (prev.trim() ? prev : state.configuredClientId || ''));
      }
    }
  }, [state.platform, state.clientConfigured, state.configuredClientId]);

  const lastPushedNoticeRef = useRef<string | null | undefined>(state.lastNotice);

  useEffect(() => {
    if (state.lastNotice === lastPushedNoticeRef.current) return;
    lastPushedNoticeRef.current = state.lastNotice;
    if (state.lastNotice && onNotice) {
      onNotice(state.lastNotice);
    }
  }, [state.lastNotice, onNotice]);

  useEffect(() => {
    const prevAction = prevBusyActionRef.current;
    const isAuthModalAction =
      state.busyAction === 'signin' || state.busyAction === 'verify-drive';
    const wasAuthModalAction = prevAction === 'signin' || prevAction === 'verify-drive';

    // Automatically open modal only for user-initiated sign-in / Drive verification (not background init)
    if (isAuthModalAction && prevAction !== state.busyAction) {
      setShowStatusModal(true);
    }
    // Keep modal open when sign-in / Drive verification finishes with connected state
    if (!state.isBusy && wasAuthModalAction && state.status === 'connected') {
      setShowStatusModal(true);
    }
    prevBusyActionRef.current = state.busyAction;
  }, [state.isBusy, state.busyAction, state.status]);

  const handleSaveDesktopClientId = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = clientIdInput.trim();
    if (!trimmed) {
      setClientIdValidationError('Google OAuth 클라이언트 ID를 입력해 주세요.');
      return;
    }
    if (/^GOCSPX-/i.test(trimmed)) {
      setClientIdValidationError(
        'Client Secret(보안 비밀번호)은 입력하지 마세요. *.apps.googleusercontent.com 형식의 OAuth 클라이언트 ID만 입력해 주세요.'
      );
      return;
    }
    const normalized = normalizeGoogleOAuthClientId(trimmed);
    if (!isValidGoogleOAuthClientId(normalized)) {
      setClientIdValidationError(
        '올바른 데스크톱 OAuth 클라이언트 ID 형식이 아니에요. (예: 1234567890-xxxx.apps.googleusercontent.com)'
      );
      return;
    }
    setClientIdValidationError(null);
    const saved = await manager.saveDesktopClientId(normalized);
    if (saved) {
      setClientIdInput(normalized);
      setShowDesktopConfigEditor(false);
    }
  };

  const handleClearDesktopClientId = async () => {
    setClientIdValidationError(null);
    const cleared = await manager.clearDesktopClientId();
    if (cleared) {
      setClientIdInput('');
    }
  };

  const isConnected = Boolean(state.account);
  const driveVerified = Boolean(state.driveAccess?.verified && !state.needsReauth);
  const isWindowsDesktop = state.platform === 'windows-electron';

  return (
    <section
      data-settings-section="google"
      data-active={active}
      className="cyber-settings-card"
    >
      <header>
        <Cloud size={18} />
        <h3>Google 계정 · Drive 연동</h3>
        <small>GOOGLE OAUTH // DRIVE SYNC</small>
      </header>

      <p>
        Google 계정을 연결해 계정 정보와 Google Drive API(drive.file) 접근 권한을 인증합니다. 연결이 완료되면 로컬 백업 탭의 Google Drive 백업·복원 기능을 바로 사용할 수 있으며, 인증 토큰과 보안 키는 백업 파일이나 일반 로그에 절대 포함되지 않습니다.
      </p>

      <div className="cyber-settings-version-grid">
        <div className="cyber-settings-version-item">
          <span>연결 상태</span>
          <strong>{getConnectionStatusLabel(state)}</strong>
        </div>
        <div className="cyber-settings-version-item">
          <span>Drive API 권한</span>
          <strong>{getDriveAccessLabel(state)}</strong>
        </div>
        <div className="cyber-settings-version-item">
          <span>인증 방식</span>
          <strong title={getGoogleAuthPlatformLabel(state.platform)}>
            {getGoogleAuthPlatformLabel(state.platform)}
          </strong>
        </div>
      </div>

      {isConnected && state.account && (
        <div
          className="mb-2.5 rounded border border-[#b085cd44] bg-[#0e0917] p-3 space-y-2.5"
          aria-label="연결된 Google 계정 정보"
        >
          <div className="flex items-center gap-3 min-w-0">
            {state.account.photoUrl && !avatarFailed ? (
              <img
                src={state.account.photoUrl}
                alt={`${state.account.displayName} 프로필`}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-10 h-10 rounded-full border border-[#c77efa88] object-cover shrink-0 bg-[#1c1030]"
              />
            ) : (
              <div className="w-10 h-10 rounded-full border border-[#c77efa88] bg-[#24133e] flex items-center justify-center shrink-0 text-[#e5a2ff]">
                <UserCheck size={18} />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-[#f5e9ff] truncate">
                  {state.account.displayName}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono border ${
                    driveVerified
                      ? 'border-[#00ff9d66] bg-[#09241b] text-[#00ff9d]'
                      : 'border-[#f59e0b66] bg-[#24180b] text-[#fde68a]'
                  }`}
                >
                  {driveVerified ? (
                    <>
                      <ShieldCheck size={11} /> Drive 권한 확인됨
                    </>
                  ) : (
                    <>
                      <ShieldAlert size={11} /> 재인증 필요
                    </>
                  )}
                </span>
              </div>
              <div className="text-[11px] font-mono text-[#cbb4da] truncate">
                {state.account.email || '이메일 정보 없음'}
              </div>
            </div>
          </div>

          {state.driveAccess && (
            <div className="border-t border-[#b085cd26] pt-2 grid gap-1 text-[10px] text-[#a58cb9]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>권한 범위: {state.driveAccess.scopeSummary}</span>
                {state.driveAccess.verifiedAt && (
                  <span>최근 확인: {formatTimestamp(state.driveAccess.verifiedAt)}</span>
                )}
              </div>
              {typeof state.driveAccess.storageUsageBytes === 'number' &&
                typeof state.driveAccess.storageLimitBytes === 'number' && (
                  <div className="font-mono text-[#9d80b3]">
                    Drive 사용량: {formatBytes(state.driveAccess.storageUsageBytes)} /{' '}
                    {formatBytes(state.driveAccess.storageLimitBytes)}
                  </div>
                )}
            </div>
          )}
        </div>
      )}

      {!state.clientConfigured && state.setupGuideHint && (
        <div
          role="alert"
          className="mb-2.5 rounded border border-[#f59e0b88] bg-[#24180b] px-3 py-2 text-[11px] leading-relaxed text-[#fde68a] flex items-start gap-2"
        >
          <AlertTriangle size={15} className="shrink-0 mt-0.5 text-[#fbbf24]" />
          <div>
            <div className="font-bold">Google OAuth 데스크톱 클라이언트 ID 설정이 필요해요</div>
            <div>{state.setupGuideHint}</div>
          </div>
        </div>
      )}

      {isWindowsDesktop && (
        <div
          data-testid="desktop-oauth-client-config"
          className="mb-2.5 rounded border border-[#b085cd44] bg-[#0e0917] p-3 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#e5a2ff]">
              <KeyRound size={14} className="text-[#80e5ee]" />
              <span>Windows 데스크톱 OAuth 클라이언트 ID</span>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-mono border ${
                  state.clientConfigured
                    ? 'border-[#00ff9d55] bg-[#09241b] text-[#00ff9d]'
                    : 'border-[#f59e0b66] bg-[#24180b] text-[#fde68a]'
                }`}
              >
                {getClientIdSourceLabel(state.clientIdSource)}
              </span>
              {state.clientConfigured && (
                <button
                  type="button"
                  onClick={() => {
                    setClientIdValidationError(null);
                    setClientIdInput(state.configuredClientId || '');
                    setShowDesktopConfigEditor((prev) => !prev);
                  }}
                  className="text-[10px] font-mono text-[#80e5ee] hover:text-[#d9f8fc] underline cursor-pointer"
                >
                  {showDesktopConfigEditor ? '접기' : '변경 · 확인'}
                </button>
              )}
            </div>
          </div>

          {state.clientConfigured && !showDesktopConfigEditor && state.configuredClientId && (
            <div className="text-[10.5px] font-mono text-[#cbb4da] break-all">
              등록된 클라이언트 ID:{' '}
              <span className="text-[#80e5ee]">{state.configuredClientId}</span>
            </div>
          )}

          {(!state.clientConfigured || showDesktopConfigEditor) && (
            <form onSubmit={(e) => void handleSaveDesktopClientId(e)} className="space-y-2">
              <p className="text-[10.5px] leading-relaxed text-[#b39bc6]">
                Google Cloud Console에 이미 생성된 <strong className="text-[#ead8f6]">데스크톱 앱</strong> OAuth 클라이언트 ID를 입력해 주세요. 저장된 ID는 앱 데이터 폴더(<code className="font-mono text-[#80e5ee]">google-oauth-config.json</code>)에 보관되어 앱 재시작·업데이트 후에도 유지되며, Client Secret이나 토큰은 저장하지 않습니다.
              </p>

              <label className="block space-y-1">
                <span className="text-[10px] font-mono text-[#a58cb9]">
                  GOOGLE_DESKTOP_OAUTH_CLIENT_ID (*.apps.googleusercontent.com)
                </span>
                <input
                  type="text"
                  data-testid="desktop-oauth-client-id-input"
                  value={clientIdInput}
                  onChange={(e) => {
                    setClientIdInput(e.target.value);
                    if (clientIdValidationError) setClientIdValidationError(null);
                  }}
                  placeholder="예: 1234567890-xxxxxxxx.apps.googleusercontent.com"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={state.isBusy}
                  className="w-full rounded border border-[#b085cd66] bg-[#160d26] px-2.5 py-2 text-[11px] font-mono text-[#f5e9ff] placeholder:text-[#7c6591] focus:border-[#80e5ee] focus:outline-none disabled:opacity-50"
                />
              </label>

              {clientIdValidationError && (
                <div role="alert" className="text-[10.5px] text-[#fca5a5]">
                  {clientIdValidationError}
                </div>
              )}

              {state.hasEnvClientIdOverride && (
                <div className="text-[10px] text-[#fde68a]">
                  현재 OS 환경 변수(GOOGLE_DESKTOP_OAUTH_CLIENT_ID)가 설정되어 있어 앱 설정 파일보다 우선 적용되고 있습니다.
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="submit"
                  data-testid="desktop-oauth-client-id-save"
                  disabled={state.isBusy || !clientIdInput.trim()}
                  className="inline-flex items-center gap-1.5 rounded border border-[#e5a2ff] bg-[#50305e] px-3 py-1.5 text-[11px] font-semibold text-[#fff0ff] hover:bg-[#643c75] disabled:opacity-40 cursor-pointer"
                >
                  {state.busyAction === 'save-config' ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Save size={13} />
                  )}
                  클라이언트 ID 저장
                </button>

                {(state.clientIdSource === 'user-file' || state.hasEnvClientIdOverride) && (
                  <button
                    type="button"
                    data-testid="desktop-oauth-client-id-clear"
                    disabled={state.isBusy}
                    onClick={() => void handleClearDesktopClientId()}
                    className="inline-flex items-center gap-1.5 rounded border border-[#b085cd55] bg-[#1e1230] px-2.5 py-1.5 text-[11px] text-[#cbb4da] hover:border-[#f8717188] hover:text-[#fecaca] disabled:opacity-40 cursor-pointer"
                  >
                    <RotateCcw size={12} />
                    저장된 ID 초기화
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      )}

      {state.needsReauth && (
        <div
          role="alert"
          className="mb-2.5 rounded border border-[#f59e0b88] bg-[#24180b] px-3 py-2 text-[11px] leading-relaxed text-[#fde68a] flex items-start gap-2"
        >
          <AlertTriangle size={15} className="shrink-0 mt-0.5 text-[#fbbf24]" />
          <div>
            <div className="font-bold">Google Drive 권한 재확인이 필요해요</div>
            <div>
              {state.driveAccess?.error ||
                '액세스 토큰이 만료되었거나 앱 재실행으로 세션 토큰이 초기화되었어요. 아래 "Drive 접근 권한 확인" 버튼을 눌러 주세요.'}
            </div>
          </div>
        </div>
      )}

      <div className="cyber-settings-actions">
        {!isConnected ? (
          <>
            <button
              type="button"
              className="gsi-material-button cyber-settings-primary"
              disabled={state.isBusy || !state.clientConfigured}
              onClick={() => void manager.signIn()}
            >
              {state.busyAction === 'signin' ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <GoogleLogoSvg />
              )}
              <span>
                {state.busyAction === 'signin' ? 'Google 로그인 중…' : 'Sign in with Google · 계정 연결'}
              </span>
            </button>

            {state.busyAction === 'signin' &&
              (state.platform === 'windows-electron' || state.platform === 'android-native') && (
                <button
                  type="button"
                  onClick={() => void manager.cancelSignIn()}
                >
                  로그인 대기 취소
                </button>
              )}
          </>
        ) : (
          <>
            <button
              type="button"
              className="cyber-settings-primary"
              disabled={state.isBusy}
              onClick={() => void manager.verifyDriveAccess()}
            >
              <RefreshCw
                size={15}
                className={state.busyAction === 'verify-drive' ? 'animate-spin' : ''}
              />
              {state.busyAction === 'verify-drive'
                ? 'Drive 권한 확인 중…'
                : state.needsReauth
                ? 'Drive 권한 재인증 및 확인'
                : 'Drive 접근 권한 다시 확인'}
            </button>

            <button
              type="button"
              disabled={state.isBusy}
              onClick={() => void manager.disconnect()}
            >
              <Unlink size={15} />
              {state.busyAction === 'disconnect' ? '연결 해제 중…' : 'Google 연결 해제'}
            </button>
          </>
        )}
      </div>

      <div className="mt-2 flex justify-end">
        <button
          type="button"
          onClick={() => setShowStatusModal(true)}
          className="text-[10px] font-mono text-[#b085cd] hover:text-[#e5a2ff] underline cursor-pointer"
        >
          [ 연동 상태 알림 모달 보기 ]
        </button>
      </div>

      {state.lastNotice && !state.lastError && (
        <div className="cyber-settings-update-status flex items-center gap-2 mt-2" role="status">
          <CheckCircle2 size={14} className="shrink-0 text-[#00ff9d]" />
          <span>{state.lastNotice}</span>
        </div>
      )}

      {state.lastError && (
        <div
          role="alert"
          className="mt-2.5 rounded border border-[#f8717188] bg-[#2a1019] px-3 py-2 text-[11px] leading-relaxed text-[#fecaca] space-y-1.5"
        >
          <div>
            {state.returnFailed ? (
              <strong className="mr-1 text-[#fda4af]">[앱 복귀 실패]</strong>
            ) : null}
            {state.lastError}
          </div>
          {(state.diagnosticInfo?.signingSha1 || state.diagnosticInfo?.packageName || state.setupGuideHint) && (
            <div className="rounded border border-[#f8717144] bg-[#18080f] px-2.5 py-2 text-[10px] font-mono text-[#fecdd3] space-y-1">
              {state.diagnosticInfo?.packageName && (
                <div>패키지: {state.diagnosticInfo.packageName}</div>
              )}
              {state.diagnosticInfo?.signingSha1 && (
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="break-all">SHA-1: {state.diagnosticInfo.signingSha1}</span>
                  <button
                    type="button"
                    onClick={() => void handleCopySha1(state.diagnosticInfo?.signingSha1 || '')}
                    className="inline-flex items-center gap-1 rounded border border-[#f8717166] bg-[#2a1019] px-1.5 py-0.5 text-[10px] text-[#fecaca] hover:bg-[#3d1623] cursor-pointer shrink-0"
                  >
                    {copiedSha1 ? <Check size={11} /> : <Copy size={11} />}
                    {copiedSha1 ? '복사됨' : 'SHA-1 복사'}
                  </button>
                </div>
              )}
              {state.setupGuideHint && (
                <div className="whitespace-pre-line text-[#fde68a]/90 pt-0.5">
                  {state.setupGuideHint}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Cyberpunk OS UI Themed Google Login / Integration Status Modal */}
      {showStatusModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0a0612]/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Google 연동 상태 모달"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget && !state.isBusy) {
              setShowStatusModal(false);
            }
          }}
        >
          <div className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-xl border border-[#b16be0] bg-[#140d20] p-6 text-[#ead8f6] shadow-[0_0_35px_rgba(177,107,224,0.45)] relative animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-[#b085cd44] pb-3 mb-4 font-mono text-xs text-[#e5a2ff]">
              <span className="flex items-center gap-2">
                <Cloud size={14} className="text-[#80e5ee]" />
                CYBER_AUTH_DAEMON // OAUTH_LINK
              </span>
              {!state.isBusy && (
                <button
                  type="button"
                  onClick={() => setShowStatusModal(false)}
                  className="p-1 rounded text-[#a58cb9] hover:text-white hover:bg-[#2a163d]"
                  aria-label="닫기"
                >
                  <X size={16} />
                </button>
              )}
            </div>

            <div className="flex flex-col items-center text-center py-4 space-y-4">
              {state.isBusy ? (
                <>
                  <div className="relative flex items-center justify-center my-3">
                    <div className="absolute w-16 h-16 rounded-full border-2 border-[#80e5ee]/20 animate-ping" />
                    <Loader2 size={42} className="animate-spin text-[#80e5ee] drop-shadow-[0_0_12px_rgba(128,229,238,0.7)]" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-sm font-mono font-bold tracking-wider text-[#f7d9ff]">
                      GOOGLE OAUTH // AUTHENTICATING
                    </h4>
                    <p className="text-xs text-[#b39bc6] leading-relaxed">
                      {state.busyAction === 'signin'
                        ? 'Google 로그인 및 자격 증명 교환을 진행 중입니다. 브라우저 또는 시스템 인증 창을 확인해 주세요.'
                        : state.busyAction === 'verify-drive'
                        ? 'Google Drive API 접근 권한과 스토리지 상태를 검증 중입니다...'
                        : '시스템 보안 채널을 통해 인증 상태를 동기화하고 있습니다...'}
                    </p>
                  </div>

                  {(state.platform === 'windows-electron' || state.platform === 'android-native') &&
                    state.busyAction === 'signin' && (
                      <button
                        type="button"
                        onClick={() => void manager.cancelSignIn()}
                        className="mt-2 px-4 py-1.5 text-xs rounded border border-[#f59e0b88] bg-[#24180b] text-[#fde68a] hover:bg-[#3d260f]"
                      >
                        로그인 대기 취소
                      </button>
                    )}
                </>
              ) : isConnected && state.status === 'connected' ? (
                <>
                  <div className="relative flex items-center justify-center my-2">
                    <div className="absolute w-16 h-16 rounded-full border border-[#00ff9d]/30 animate-pulse" />
                    <div className="w-14 h-14 rounded-full bg-[#09241b] border border-[#00ff9d88] flex items-center justify-center text-[#00ff9d] shadow-[0_0_20px_rgba(0,255,157,0.4)]">
                      <ShieldCheck size={28} />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[10px] font-mono tracking-widest text-[#00ff9d]">
                      [ SECURITY_LINK // SECURE_AUTH_V1 ]
                    </div>
                    <h3 className="text-xl font-mono font-bold tracking-wider text-[#00ff9d] drop-shadow-[0_0_12px_rgba(0,255,157,0.5)]">
                      SYSTEM AUTHORIZED
                    </h3>
                    <p className="text-xs text-[#cbb4da] leading-relaxed">
                      Google 계정 연동 및 Drive API 권한 검증이 성공적으로 완료되었습니다. 보안 토큰이 암호화 저장소에 안전하게 유지됩니다.
                    </p>
                  </div>

                  {state.account && (
                    <div className="w-full rounded border border-[#b085cd44] bg-[#0e0917] p-3 flex items-center gap-3 text-left">
                      {state.account.photoUrl && !avatarFailed ? (
                        <img
                          src={state.account.photoUrl}
                          alt=""
                          className="w-9 h-9 rounded-full border border-[#c77efa88] object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-[#24133e] flex items-center justify-center text-[#e5a2ff] shrink-0">
                          <UserCheck size={16} />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-[#f5e9ff] truncate">
                          {state.account.displayName}
                        </div>
                        <div className="text-[11px] font-mono text-[#9d80b3] truncate">
                          {state.account.email}
                        </div>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowStatusModal(false)}
                    className="w-full mt-3 py-2 px-4 rounded font-mono text-xs font-bold bg-[#09241b] border border-[#00ff9d88] text-[#00ff9d] hover:bg-[#0f382a] shadow-[0_0_10px_rgba(0,255,157,0.2)] cursor-pointer"
                  >
                    [ 확인 ]
                  </button>
                </>
              ) : state.lastError ? (
                <>
                  <div className="w-14 h-14 rounded-full bg-[#2a1019] border border-[#f8717188] flex items-center justify-center text-[#fca5a5] shadow-[0_0_15px_rgba(248,113,113,0.3)]">
                    <AlertTriangle size={26} />
                  </div>
                  <div className="space-y-1.5 w-full">
                    <h4 className="text-sm font-mono font-bold tracking-wide text-[#fecaca]">
                      AUTHENTICATION ERROR
                    </h4>
                    <p className="text-xs text-[#fca5a5] leading-relaxed">
                      {state.lastError}
                    </p>
                  </div>

                  {(state.diagnosticInfo || state.setupGuideHint) && (
                    <div className="w-full rounded border border-[#f8717155] bg-[#1b0912] p-3 text-left font-mono text-[10px] leading-relaxed text-[#fecdd3] space-y-1.5">
                      {state.diagnosticInfo?.packageName && (
                        <div>
                          <span className="text-[#fca5a5]">패키지명: </span>
                          <span className="select-all">{state.diagnosticInfo.packageName}</span>
                        </div>
                      )}
                      {state.diagnosticInfo?.signingSha1 && (
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="break-all">
                            <span className="text-[#fca5a5]">앱 서명 SHA-1: </span>
                            <span className="select-all text-[#fde68a]">
                              {state.diagnosticInfo.signingSha1}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleCopySha1(state.diagnosticInfo?.signingSha1 || '')}
                            className="inline-flex items-center gap-1 rounded border border-[#f8717166] bg-[#2a1019] px-2 py-0.5 text-[10px] text-[#fecaca] hover:bg-[#3d1623] cursor-pointer shrink-0"
                          >
                            {copiedSha1 ? <Check size={11} /> : <Copy size={11} />}
                            {copiedSha1 ? '복사됨' : 'SHA-1 복사'}
                          </button>
                        </div>
                      )}
                      {state.diagnosticInfo?.rawErrorCode && (
                        <div>
                          <span className="text-[#fca5a5]">오류 코드: </span>
                          <span>{state.diagnosticInfo.rawErrorCode}</span>
                        </div>
                      )}
                      {state.setupGuideHint && (
                        <div className="border-t border-[#f8717133] pt-1.5 text-[#fde68a]/90 whitespace-pre-line max-h-32 overflow-y-auto">
                          {state.setupGuideHint}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="w-full mt-3 flex gap-2">
                    <button
                      type="button"
                      disabled={state.isBusy || !state.clientConfigured}
                      onClick={() =>
                        void (isConnected ? manager.verifyDriveAccess() : manager.signIn())
                      }
                      className="flex-1 py-2 px-4 rounded font-mono text-xs font-bold bg-[#3c224e] border border-[#e5a2ff] text-[#fff0ff] hover:bg-[#50305e] disabled:opacity-50 cursor-pointer"
                    >
                      [ 다시 시도 ]
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowStatusModal(false)}
                      className="flex-1 py-2 px-4 rounded font-mono text-xs font-bold bg-[#2a1019] border border-[#f8717188] text-[#fecaca] hover:bg-[#3d1623] cursor-pointer"
                    >
                      [ 닫기 ]
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="w-14 h-14 rounded-full bg-[#1b1027] border border-[#b085cd55] flex items-center justify-center text-[#e5a2ff]">
                    <Cloud size={24} />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-sm font-mono font-bold text-[#f7d9ff]">
                      GOOGLE OAUTH STATUS
                    </h4>
                    <p className="text-xs text-[#b39bc6]">
                      현재 연결 상태: {getConnectionStatusLabel(state)}
                    </p>
                    {!state.clientConfigured && state.setupGuideHint && (
                      <p className="text-[11px] text-[#fde68a] leading-relaxed pt-1">
                        {state.setupGuideHint}
                      </p>
                    )}
                    {state.clientConfigured && state.lastNotice && (
                      <p className="text-[11px] text-[#cbb4da] leading-relaxed pt-1">
                        {state.lastNotice}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowStatusModal(false)}
                    className="w-full mt-3 py-2 px-4 rounded font-mono text-xs font-bold bg-[#3c224e] border border-[#e5a2ff] text-[#fff0ff] hover:bg-[#50305e] cursor-pointer"
                  >
                    [ 확인 ]
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
