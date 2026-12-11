import React, { memo, useEffect, useRef, useState } from 'react';
import {
  Calendar,
  CloudUpload,
  FolderSync,
  Loader2,
  RefreshCw,
  UserCheck,
  UserRound,
} from 'lucide-react';
import type { GoogleAuthState } from '../utils/googleAuthManager';
import type { GoogleDriveBackupState } from '../utils/googleDriveBackupManager';
import type { LocalBackupState } from '../utils/localBackupManager';
import {
  emitOsBackupToast,
  runTrayGoogleDriveBackup,
  runTrayLocalFolderBackup,
} from '../utils/trayQuickBackup';
import { refreshDiaryFromStorage } from '../utils/diaryStorage';

export const CYBER_OPEN_SETTINGS_SECTION_EVENT = 'cyber-open-settings-section';

export function openGoogleAccountSettings(): void {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(CYBER_OPEN_SETTINGS_SECTION_EVENT, {
      detail: { section: 'google' },
    })
  );
}

const INITIAL_GOOGLE_AUTH_STATE: GoogleAuthState = {
  initialized: false,
  platform: 'web-firebase',
  clientConfigured: true,
  status: 'disconnected',
  account: null,
  driveAccess: null,
  needsReauth: false,
  isBusy: false,
  busyAction: null,
  lastError: null,
  lastErrorCode: null,
  returnFailed: false,
  lastNotice: null,
};

/**
 * Subscribes any OS UI widget to real-time Google / Firebase Auth updates.
 * Performs strictly non-interactive initialization once if not already initialized.
 */
export function useGoogleAuthState(): GoogleAuthState {
  const [authState, setAuthState] = useState<GoogleAuthState>(INITIAL_GOOGLE_AUTH_STATE);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;
    void import('../utils/googleAuthManager').then(({ getGoogleAuthManager }) => {
      if (!active) return;
      const manager = getGoogleAuthManager();
      setAuthState(manager.getState());
      unsubscribe = manager.subscribe((nextState) => {
        if (active) setAuthState(nextState);
      });
      if (!manager.getState().initialized) {
        void manager.initialize({ verifyDrive: false });
      }
    });
    const handleCalendarRefresh = async () => {
    if (calendarLockRef.current || calendarPending) return;
    calendarLockRef.current = true;
    setCalendarPending(true);
    onPlaySound?.(640, 0.05);
    try {
      const entries = await refreshDiaryFromStorage();
      const msg =
        entries.length > 0
          ? `달력 일정 ${entries.length}건을 최신 상태로 갱신했어요.`
          : '달력 일정을 최신 상태로 갱신했어요.';
      emitOsBackupToast(msg, 'success');
    } catch (err: any) {
      emitOsBackupToast(`달력 갱신 중 오류가 발생했어요: ${err?.message || err}`, 'error');
    } finally {
      calendarLockRef.current = false;
      setCalendarPending(false);
    }
  };

  const handleCheckUpdate = () => {
    if (updateLockRef.current || updatePending) return;
    updateLockRef.current = true;
    setUpdatePending(true);
    onPlaySound?.(680, 0.05);
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cyber-check-app-update'));
    }
    emitOsBackupToast('최신 버전을 확인하고 있어요…', 'info');
    window.setTimeout(() => {
      updateLockRef.current = false;
      setUpdatePending(false);
    }, 1200);
  };

  return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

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
    const handleCalendarRefresh = async () => {
    if (calendarLockRef.current || calendarPending) return;
    calendarLockRef.current = true;
    setCalendarPending(true);
    onPlaySound?.(640, 0.05);
    try {
      const entries = await refreshDiaryFromStorage();
      const msg =
        entries.length > 0
          ? `달력 일정 ${entries.length}건을 최신 상태로 갱신했어요.`
          : '달력 일정을 최신 상태로 갱신했어요.';
      emitOsBackupToast(msg, 'success');
    } catch (err: any) {
      emitOsBackupToast(`달력 갱신 중 오류가 발생했어요: ${err?.message || err}`, 'error');
    } finally {
      calendarLockRef.current = false;
      setCalendarPending(false);
    }
  };

  const handleCheckUpdate = () => {
    if (updateLockRef.current || updatePending) return;
    updateLockRef.current = true;
    setUpdatePending(true);
    onPlaySound?.(680, 0.05);
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cyber-check-app-update'));
    }
    emitOsBackupToast('최신 버전을 확인하고 있어요…', 'info');
    window.setTimeout(() => {
      updateLockRef.current = false;
      setUpdatePending(false);
    }, 1200);
  };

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

  const handleCalendarRefresh = async () => {
    if (calendarLockRef.current || calendarPending) return;
    calendarLockRef.current = true;
    setCalendarPending(true);
    onPlaySound?.(640, 0.05);
    try {
      const entries = await refreshDiaryFromStorage();
      const msg =
        entries.length > 0
          ? `달력 일정 ${entries.length}건을 최신 상태로 갱신했어요.`
          : '달력 일정을 최신 상태로 갱신했어요.';
      emitOsBackupToast(msg, 'success');
    } catch (err: any) {
      emitOsBackupToast(`달력 갱신 중 오류가 발생했어요: ${err?.message || err}`, 'error');
    } finally {
      calendarLockRef.current = false;
      setCalendarPending(false);
    }
  };

  const handleCheckUpdate = () => {
    if (updateLockRef.current || updatePending) return;
    updateLockRef.current = true;
    setUpdatePending(true);
    onPlaySound?.(680, 0.05);
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cyber-check-app-update'));
    }
    emitOsBackupToast('최신 버전을 확인하고 있어요…', 'info');
    window.setTimeout(() => {
      updateLockRef.current = false;
      setUpdatePending(false);
    }, 1200);
  };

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

  const handleCalendarRefresh = async () => {
    if (calendarLockRef.current || calendarPending) return;
    calendarLockRef.current = true;
    setCalendarPending(true);
    onPlaySound?.(640, 0.05);
    try {
      const entries = await refreshDiaryFromStorage();
      const msg =
        entries.length > 0
          ? `달력 일정 ${entries.length}건을 최신 상태로 갱신했어요.`
          : '달력 일정을 최신 상태로 갱신했어요.';
      emitOsBackupToast(msg, 'success');
    } catch (err: any) {
      emitOsBackupToast(`달력 갱신 중 오류가 발생했어요: ${err?.message || err}`, 'error');
    } finally {
      calendarLockRef.current = false;
      setCalendarPending(false);
    }
  };

  const handleCheckUpdate = () => {
    if (updateLockRef.current || updatePending) return;
    updateLockRef.current = true;
    setUpdatePending(true);
    onPlaySound?.(680, 0.05);
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cyber-check-app-update'));
    }
    emitOsBackupToast('최신 버전을 확인하고 있어요…', 'info');
    window.setTimeout(() => {
      updateLockRef.current = false;
      setUpdatePending(false);
    }, 1200);
  };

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

  const handleCalendarRefresh = async () => {
    if (calendarLockRef.current || calendarPending) return;
    calendarLockRef.current = true;
    setCalendarPending(true);
    onPlaySound?.(640, 0.05);
    try {
      const entries = await refreshDiaryFromStorage();
      const msg =
        entries.length > 0
          ? `달력 일정 ${entries.length}건을 최신 상태로 갱신했어요.`
          : '달력 일정을 최신 상태로 갱신했어요.';
      emitOsBackupToast(msg, 'success');
    } catch (err: any) {
      emitOsBackupToast(`달력 갱신 중 오류가 발생했어요: ${err?.message || err}`, 'error');
    } finally {
      calendarLockRef.current = false;
      setCalendarPending(false);
    }
  };

  const handleCheckUpdate = () => {
    if (updateLockRef.current || updatePending) return;
    updateLockRef.current = true;
    setUpdatePending(true);
    onPlaySound?.(680, 0.05);
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cyber-check-app-update'));
    }
    emitOsBackupToast('최신 버전을 확인하고 있어요…', 'info');
    window.setTimeout(() => {
      updateLockRef.current = false;
      setUpdatePending(false);
    }, 1200);
  };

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
  onPlaySound,
}: OsTrayAccountPopoverProps) {
  const [driveState, setDriveState] = useState<Pick<GoogleDriveBackupState, 'isBusy' | 'isRestoring'>>({
    isBusy: false,
    isRestoring: false,
  });
  const [localState, setLocalState] = useState<Pick<LocalBackupState, 'isBusy' | 'status' | 'isRestoring'>>({
    isBusy: false,
    status: 'unconfigured',
    isRestoring: false,
  });
  const [drivePending, setDrivePending] = useState(false);
  const [localPending, setLocalPending] = useState(false);
  const [calendarPending, setCalendarPending] = useState(false);
  const [updatePending, setUpdatePending] = useState(false);

  const driveLockRef = useRef(false);
  const localLockRef = useRef(false);
  const calendarLockRef = useRef(false);
  const updateLockRef = useRef(false);

  useEffect(() => {
    let active = true;
    let unsubDrive: (() => void) | null = null;
    let unsubLocal: (() => void) | null = null;
    void Promise.all([
      import('../utils/googleDriveBackupManager'),
      import('../utils/localBackupManager'),
    ]).then(([{ getGoogleDriveBackupManager }, { getLocalBackupManager }]) => {
      if (!active) return;
      const driveManager = getGoogleDriveBackupManager();
      const localManager = getLocalBackupManager();
      setDriveState(driveManager.getState());
      setLocalState(localManager.getState());
      unsubDrive = driveManager.subscribe((next) => {
        if (active) setDriveState(next);
      });
      unsubLocal = localManager.subscribe((next) => {
        if (active) setLocalState(next);
      });
      if (!localManager.getState().initialized) {
        void localManager.initialize();
      }
    });
    const handleCalendarRefresh = async () => {
    if (calendarLockRef.current || calendarPending) return;
    calendarLockRef.current = true;
    setCalendarPending(true);
    onPlaySound?.(640, 0.05);
    try {
      const entries = await refreshDiaryFromStorage();
      const msg =
        entries.length > 0
          ? `달력 일정 ${entries.length}건을 최신 상태로 갱신했어요.`
          : '달력 일정을 최신 상태로 갱신했어요.';
      emitOsBackupToast(msg, 'success');
    } catch (err: any) {
      emitOsBackupToast(`달력 갱신 중 오류가 발생했어요: ${err?.message || err}`, 'error');
    } finally {
      calendarLockRef.current = false;
      setCalendarPending(false);
    }
  };

  const handleCheckUpdate = () => {
    if (updateLockRef.current || updatePending) return;
    updateLockRef.current = true;
    setUpdatePending(true);
    onPlaySound?.(680, 0.05);
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cyber-check-app-update'));
    }
    emitOsBackupToast('최신 버전을 확인하고 있어요…', 'info');
    window.setTimeout(() => {
      updateLockRef.current = false;
      setUpdatePending(false);
    }, 1200);
  };

  return () => {
      active = false;
      unsubDrive?.();
      unsubLocal?.();
    };
  }, []);

  const badge = getAccountBadgeMeta(authState);
  const account = authState.account;

  const isDriveBusy = drivePending || driveState.isBusy || driveState.isRestoring;
  const isLocalBusy =
    localPending || localState.isBusy || localState.status === 'saving' || localState.isRestoring;

  const handleDriveBackup = async () => {
    if (driveLockRef.current || isDriveBusy) return;
    driveLockRef.current = true;
    setDrivePending(true);
    onPlaySound?.(660, 0.05);
    try {
      const result = await runTrayGoogleDriveBackup();
      emitOsBackupToast(result.message, result.tone);
    } finally {
      driveLockRef.current = false;
      setDrivePending(false);
    }
  };

  const handleLocalBackup = async () => {
    if (localLockRef.current || isLocalBusy) return;
    localLockRef.current = true;
    setLocalPending(true);
    onPlaySound?.(620, 0.05);
    try {
      const result = await runTrayLocalFolderBackup();
      emitOsBackupToast(result.message, result.tone);
    } finally {
      localLockRef.current = false;
      setLocalPending(false);
    }
  };

  const handleCalendarRefresh = async () => {
    if (calendarLockRef.current || calendarPending) return;
    calendarLockRef.current = true;
    setCalendarPending(true);
    onPlaySound?.(640, 0.05);
    try {
      const entries = await refreshDiaryFromStorage();
      const msg =
        entries.length > 0
          ? `달력 일정 ${entries.length}건을 최신 상태로 갱신했어요.`
          : '달력 일정을 최신 상태로 갱신했어요.';
      emitOsBackupToast(msg, 'success');
    } catch (err: any) {
      emitOsBackupToast(`달력 갱신 중 오류가 발생했어요: ${err?.message || err}`, 'error');
    } finally {
      calendarLockRef.current = false;
      setCalendarPending(false);
    }
  };

  const handleCheckUpdate = () => {
    if (updateLockRef.current || updatePending) return;
    updateLockRef.current = true;
    setUpdatePending(true);
    onPlaySound?.(680, 0.05);
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cyber-check-app-update'));
    }
    emitOsBackupToast('최신 버전을 확인하고 있어요…', 'info');
    window.setTimeout(() => {
      updateLockRef.current = false;
      setUpdatePending(false);
    }, 1200);
  };

  return (
    <div
      ref={popoverRef}
      className="tray-hud-popover tray-account-popover"
      role="dialog"
      data-os-popover-open="true"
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
            {account?.email || '연결된 Google 계정이 없어요'}
          </div>
        </div>
      </div>

      <div className="tray-account-actions">
        <div className="tray-account-btn-row tray-account-backup-row">
          <button
            type="button"
            className="tray-account-btn tray-account-backup-btn tray-account-backup-btn-drive"
            disabled={isDriveBusy}
            aria-busy={isDriveBusy}
            onClick={() => {
              void handleDriveBackup();
            }}
          >
            {isDriveBusy ? (
              <Loader2 size={13} className="animate-spin shrink-0" />
            ) : (
              <CloudUpload size={13} className="shrink-0" />
            )}
            <span>{isDriveBusy ? 'Drive 백업 중…' : 'Google Drive 백업'}</span>
          </button>

          <button
            type="button"
            className="tray-account-btn tray-account-backup-btn tray-account-backup-btn-local"
            disabled={isLocalBusy}
            aria-busy={isLocalBusy}
            onClick={() => {
              void handleLocalBackup();
            }}
          >
            {isLocalBusy ? (
              <Loader2 size={13} className="animate-spin shrink-0" />
            ) : (
              <FolderSync size={13} className="shrink-0" />
            )}
            <span>{isLocalBusy ? '폴더 백업 중…' : '내장 폴더 백업'}</span>
          </button>
        </div>

        <div className="tray-account-btn-row tray-account-backup-row">
          <button
            type="button"
            className="tray-account-btn tray-account-backup-btn tray-account-backup-btn-drive"
            disabled={calendarPending}
            aria-busy={calendarPending}
            onClick={() => {
              void handleCalendarRefresh();
            }}
          >
            {calendarPending ? (
              <Loader2 size={13} className="animate-spin shrink-0" />
            ) : (
              <Calendar size={13} className="shrink-0" />
            )}
            <span>{calendarPending ? '달력 갱신 중…' : '달력 갱신'}</span>
          </button>

          <button
            type="button"
            className="tray-account-btn tray-account-backup-btn tray-account-backup-btn-local"
            disabled={updatePending}
            aria-busy={updatePending}
            onClick={handleCheckUpdate}
          >
            {updatePending ? (
              <Loader2 size={13} className="animate-spin shrink-0" />
            ) : (
              <RefreshCw size={13} className="shrink-0" />
            )}
            <span>{updatePending ? '버전 확인 중…' : '버전 업데이트'}</span>
          </button>
        </div>
      </div>
    </div>
  );
});
