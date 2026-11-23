import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlink,
  UserCheck,
} from 'lucide-react';
import { getGoogleAuthManager, type GoogleAuthState } from '../utils/googleAuthManager';
import { getGoogleAuthPlatformLabel } from '../utils/googleAuthPlatform';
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
    if (state.lastNotice && onNotice) {
      onNotice(state.lastNotice);
    }
  }, [state.lastNotice, onNotice]);

  const isConnected = Boolean(state.account);
  const driveVerified = Boolean(state.driveAccess?.verified && !state.needsReauth);

  return (
    <section
      data-settings-section="google"
      data-active={active}
      className="cyber-settings-card"
    >
      <header>
        <Cloud size={18} />
        <h3>Google 계정 · Drive 연동</h3>
        <small>GOOGLE OAUTH // PHASE 1</small>
      </header>

      <p>
        Google 계정을 연결해 계정 정보와 Google Drive API 접근 권한을 확인합니다. (1단계에서는 계정 연결 상태와 Drive 권한만 확인하며 파일 업로드·자동 동기화는 수행하지 않고, 인증 토큰은 로컬 백업 JSON에 포함되지 않습니다.)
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
            <div className="font-bold">Google OAuth 외부 설정이 필요해요</div>
            <div>{state.setupGuideHint}</div>
          </div>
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

            {state.busyAction === 'signin' && state.platform === 'windows-electron' && (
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

      {state.lastNotice && !state.lastError && (
        <div className="cyber-settings-update-status flex items-center gap-2" role="status">
          <CheckCircle2 size={14} className="shrink-0 text-[#00ff9d]" />
          <span>{state.lastNotice}</span>
        </div>
      )}

      {state.lastError && (
        <div
          role="alert"
          className="mt-2.5 rounded border border-[#f8717188] bg-[#2a1019] px-3 py-2 text-[11px] leading-relaxed text-[#fecaca]"
        >
          {state.lastError}
        </div>
      )}
    </section>
  );
}
