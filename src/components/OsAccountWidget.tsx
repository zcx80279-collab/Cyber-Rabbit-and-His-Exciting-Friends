import React, { memo, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Unlink,
  UserCheck,
  UserRound,
} from 'lucide-react';
import { getGoogleAuthManager, type GoogleAuthState } from '../utils/googleAuthManager';
import { getGoogleAuthPlatformLabel } from '../utils/googleAuthPlatform';

export const CYBER_OPEN_SETTINGS_SECTION_EVENT = 'cyber-open-settings-section';

export function openGoogleAccountSettings(): void {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(CYBER_OPEN_SETTINGS_SECTION_EVENT, {
      detail: { section: 'google' },
    })
  );
}

/**
 * Subscribes any OS UI widget to real-time Google / Firebase Auth updates.
 * Performs strictly non-interactive initialization once if not already initialized.
 */
export function useGoogleAuthState(): GoogleAuthState {
  const manager = getGoogleAuthManager();
  const [authState, setAuthState] = useState<GoogleAuthState>(() => manager.getState());

  useEffect(() => {
    const unsubscribe = manager.subscribe((nextState) => {
      setAuthState(nextState);
    });
    if (!manager.getState().initialized) {
      void manager.initialize({ verifyDrive: false });
    }
    return unsubscribe;
  }, [manager]);

  return authState;
}

function getAccountBadgeMeta(state: GoogleAuthState): {
  label: string;
  tone: 'connected' | 'reauth' | 'busy' | 'error' | 'disconnected';
} {
  if (state.isBusy) {
    if (state.busyAction === 'signin') return { label: '로그인 중…', tone: 'busy' };
    if (state.busyAction === 'verify-drive') return { label: '권한 확인 중…', tone: 'busy' };
    if (state.busyAction === 'disconnect') return { label: '연결 해제 중…', tone: 'busy' };
    return { label: '동기화 중…', tone: 'busy' };
  }
  if (state.account) {
    if (state.status === 'reauth-required' || state.needsReauth) {
      return { label: '재인증 필요', tone: 'reauth' };
    }
    if (state.status === 'connected') {
      return { label: '계정 연결됨', tone: 'connected' };
    }
    return { label: '계정 연결됨', tone: 'connected' };
  }
  if (state.status === 'error') {
    return { label: '연결 오류', tone: 'error' };
  }
  if (state.status === 'not-configured') {
    return { label: '설정 필요', tone: 'reauth' };
  }
  return { label: '미연결', tone: 'disconnected' };
}

interface AccountAvatarProps {
  photoUrl?: string;
  displayName?: string;
  hasAccount: boolean;
  sizeClassName?: string;
}

function AccountAvatar({
  photoUrl,
  displayName,
  hasAccount,
  sizeClassName = 'w-8 h-8',
}: AccountAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [photoUrl]);

  if (photoUrl && !imgFailed) {
    return (
      <img
        src={photoUrl}
        alt={displayName ? `${displayName} 프로필` : '계정 프로필'}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClassName} rounded-full object-cover border border-[#e5a2ff88] bg-[#1e1033] shrink-0`}
      />
    );
  }

  return (
    <span
      className={`${sizeClassName} rounded-full border border-[#b085cd66] bg-[#221238] text-[#e5a2ff] flex items-center justify-center shrink-0`}
      aria-hidden="true"
    >
      {hasAccount ? <UserCheck size={14} /> : <UserRound size={14} />}
    </span>
  );
}

interface OsStartAccountCardProps {
  authState: GoogleAuthState;
  onOpenAccountSettings: () => void;
}

export const OsStartAccountCard = memo(function OsStartAccountCard({
  authState,
  onOpenAccountSettings,
}: OsStartAccountCardProps) {
  const badge = getAccountBadgeMeta(authState);
  const account = authState.account;
  const displayName = account?.displayName || '게스트 · 계정 미연결';
  const subtitle = account?.email || '클릭하여 Google 계정 연결하기';

  return (
    <button
      type="button"
      className="start-account-card"
      data-auth-tone={badge.tone}
      onClick={onOpenAccountSettings}
      aria-label={`OS 계정 상태: ${displayName} (${badge.label}). 클릭하여 계정 연동 설정 열기`}
    >
      <AccountAvatar
        photoUrl={account?.photoUrl}
        displayName={account?.displayName}
        hasAccount={Boolean(account)}
        sizeClassName="w-9 h-9"
      />
      <div className="start-account-info">
        <div className="start-account-top">
          <strong className="start-account-name">{displayName}</strong>
          <span className="start-account-badge" data-auth-tone={badge.tone}>
            {badge.label}
          </span>
        </div>
        <span className="start-account-email">{subtitle}</span>
      </div>
    </button>
  );
});

interface OsTrayAccountTriggerProps {
  authState: GoogleAuthState;
  open: boolean;
  onToggle: () => void;
}

export const OsTrayAccountTrigger = memo(function OsTrayAccountTrigger({
  authState,
  open,
  onToggle,
}: OsTrayAccountTriggerProps) {
  const badge = getAccountBadgeMeta(authState);
  const account = authState.account;
  const label = account?.displayName || (authState.isBusy ? '동기화 중…' : '계정 연결');
  const titleText = account
    ? `${account.displayName} (${account.email || '이메일 없음'}) · ${badge.label}`
    : `Google 계정 ${badge.label}`;

  return (
    <button
      type="button"
      className="tray-account-hud"
      data-account-open={open ? 'true' : 'false'}
      data-auth-tone={badge.tone}
      aria-expanded={open}
      aria-label={`${titleText}. 클릭하여 계정 정보 열기`}
      title={titleText}
      onClick={onToggle}
    >
      <AccountAvatar
        photoUrl={account?.photoUrl}
        displayName={account?.displayName}
        hasAccount={Boolean(account)}
        sizeClassName="w-4 h-4"
      />
      <span className="tray-account-dot" data-auth-tone={badge.tone} aria-hidden="true" />
      <span className="tray-account-name">{label}</span>
    </button>
  );
});

interface OsTrayAccountPopoverProps {
  authState: GoogleAuthState;
  popoverRef: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
  onOpenAccountSettings: () => void;
  onPlaySound?: (frequency?: number, duration?: number) => void;
}

export const OsTrayAccountPopover = memo(function OsTrayAccountPopover({
  authState,
  popoverRef,
  onClose,
  onOpenAccountSettings,
  onPlaySound,
}: OsTrayAccountPopoverProps) {
  const manager = getGoogleAuthManager();
  const badge = getAccountBadgeMeta(authState);
  const account = authState.account;
  const driveVerified = Boolean(authState.driveAccess?.verified && !authState.needsReauth);

  return (
    <div
      ref={popoverRef}
      className="tray-hud-popover tray-account-popover"
      role="dialog"
      aria-label="OS 실시간 Google 계정 상태"
    >
      <div className="tray-hud-popover-head">
        <span className="tray-hud-popover-title">OS ACCOUNT // LIVE</span>
        <span className="start-account-badge" data-auth-tone={badge.tone}>
          {badge.label}
        </span>
      </div>

      <div className="tray-account-profile">
        <AccountAvatar
          photoUrl={account?.photoUrl}
          displayName={account?.displayName}
          hasAccount={Boolean(account)}
          sizeClassName="w-10 h-10"
        />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold text-[#f7e6fe] truncate">
            {account?.displayName || '연결된 계정 없음'}
          </div>
          <div className="text-[10.5px] font-mono text-[#cbb4da] truncate">
            {account?.email || 'Google 계정을 연결하면 실시간 동기화됩니다'}
          </div>
        </div>
      </div>

      <dl className="tray-hud-popover-grid">
        <div>
          <dt>인증 방식</dt>
          <dd>{getGoogleAuthPlatformLabel(authState.platform)}</dd>
        </div>
        <div>
          <dt>Drive 권한</dt>
          <dd>
            {!account
              ? '미연결'
              : driveVerified
              ? '정상 확인됨'
              : authState.needsReauth
              ? '재인증 필요'
              : '확인 대기'}
          </dd>
        </div>
      </dl>

      {authState.lastError && (
        <div className="mt-2 rounded border border-[#f8717177] bg-[#2a1019] px-2 py-1.5 text-[10px] leading-snug text-[#fecaca] flex items-start gap-1.5">
          <AlertTriangle size={12} className="shrink-0 mt-0.5 text-[#fca5a5]" />
          <span>{authState.lastError}</span>
        </div>
      )}

      <div className="tray-account-actions">
        {!account ? (
          <button
            type="button"
            className="tray-account-btn tray-account-btn-primary"
            disabled={authState.isBusy || !authState.clientConfigured}
            onClick={() => {
              onPlaySound?.(680, 0.06);
              void manager.signIn();
            }}
          >
            {authState.busyAction === 'signin' ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <UserCheck size={12} />
            )}
            <span>{authState.busyAction === 'signin' ? '로그인 중…' : 'Google 계정 연결'}</span>
          </button>
        ) : (
          <div className="tray-account-btn-row">
            <button
              type="button"
              className="tray-account-btn tray-account-btn-primary"
              disabled={authState.isBusy}
              onClick={() => {
                onPlaySound?.(640, 0.05);
                void manager.verifyDriveAccess();
              }}
            >
              {authState.busyAction === 'verify-drive' ? (
                <Loader2 size={12} className="animate-spin" />
              ) : driveVerified ? (
                <ShieldCheck size={12} />
              ) : (
                <RefreshCw size={12} />
              )}
              <span>{authState.needsReauth ? '권한 재인증' : '권한 확인'}</span>
            </button>
            <button
              type="button"
              className="tray-account-btn"
              disabled={authState.isBusy}
              onClick={() => {
                onPlaySound?.(360, 0.06);
                void manager.disconnect();
              }}
            >
              <Unlink size={12} />
              <span>연결 해제</span>
            </button>
          </div>
        )}

        <button
          type="button"
          className="tray-account-btn"
          onClick={() => {
            onPlaySound?.(580, 0.05);
            onOpenAccountSettings();
            onClose();
          }}
        >
          <ExternalLink size={12} />
          <span>환경설정 › 연동 관리 › Google 계정</span>
        </button>
      </div>
    </div>
  );
});
