import { useEffect, useState, useCallback, useRef } from 'react';
import {
  Cloud,
  CloudUpload,
  CloudDownload,
  RefreshCw,
  LogOut,
  Trash2,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  initAuth,
  googleSignIn,
  cancelGoogleSignIn,
  clearCachedAccessToken,
  getAccessToken,
  getCurrentGoogleUser,
  getGoogleAuthMode,
  getGoogleAuthSnapshot,
  getLastGoogleAuthError,
  consumeRedirectFeedback,
  markDrivePermissionDenied,
  logout,
  type GoogleAuthStatus,
} from '../utils/googleIdentity';
import {
  DRIVE_BACKUP_FILE_NAME,
  DRIVE_BACKUP_FOLDER_NAME,
  listGoogleDriveBackups,
  uploadGoogleDriveBackup,
  downloadGoogleDriveBackup,
  deleteGoogleDriveBackup,
  buildDriveDatedBackupName,
  formatDriveFileSize,
  isDrivePermissionDeniedError,
  type DriveBackupFileItem,
} from '../utils/googleDriveBackup';

export interface GoogleDriveBackupPanelProps {
  compact?: boolean;
  disabled?: boolean;
  createBackupBlob?: () => Promise<Blob>;
  onRestoreBlob?: (blob: Blob) => Promise<boolean | void>;
  onNotice?: (message: string) => void;
}

const DRIVE_PANEL_STYLES = `
.cyber-drive-panel {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid #b085cd33;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cyber-drive-panel[data-compact="true"] {
  margin-top: 0;
  padding-top: 0;
  border-top: 0;
  gap: 8px;
}
.cyber-drive-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.cyber-drive-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  font-weight: 700;
  color: #e5a2ff;
}
.cyber-drive-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10px;
  font-family: 'JetBrains Mono', monospace;
  border: 1px solid #b085cd55;
  background: #1b1029;
  color: #cbb4da;
}
.cyber-drive-badge[data-connected="true"] {
  border-color: #00f3ff88;
  background: #0d2230;
  color: #80e5ee;
}
.cyber-drive-auth-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border: 1px solid #b085cd44;
  border-radius: 7px;
  background: #0e0917;
}
.cyber-drive-auth-box p {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: #b39bc6;
  flex: 1;
  min-width: 180px;
}
.gsi-material-button {
  -moz-user-select: none;
  -webkit-user-select: none;
  -ms-user-select: none;
  -webkit-appearance: none;
  background-color: #131314;
  background-image: none;
  border: 1px solid #8e918f;
  border-radius: 6px;
  box-sizing: border-box;
  color: #e3e3e3;
  cursor: pointer;
  font-family: 'Noto Sans KR', 'Roboto', arial, sans-serif;
  font-size: 12px;
  height: 36px;
  letter-spacing: 0.2px;
  outline: none;
  overflow: hidden;
  padding: 0 12px;
  position: relative;
  text-align: center;
  transition: background-color .2s, border-color .2s, box-shadow .2s;
  vertical-align: middle;
  white-space: nowrap;
  flex-shrink: 0;
}
.gsi-material-button:hover:not(:disabled) {
  border-color: #e5a2ff;
  background-color: #1f1929;
  box-shadow: 0 0 10px rgba(229, 162, 255, 0.25);
}
.gsi-material-button:disabled {
  cursor: default;
  opacity: 0.5;
}
.gsi-material-button .gsi-material-button-content-wrapper {
  align-items: center;
  display: flex;
  flex-direction: row;
  flex-wrap: nowrap;
  height: 100%;
  justify-content: center;
  position: relative;
  width: 100%;
  gap: 8px;
}
.gsi-material-button .gsi-material-button-icon {
  height: 16px;
  width: 16px;
  min-width: 16px;
  flex-shrink: 0;
}
.gsi-material-button .gsi-material-button-contents {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cyber-drive-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: 168px;
  overflow-y: auto;
  padding: 6px;
  border: 1px solid #b085cd33;
  border-radius: 6px;
  background: #0e0917;
}
.cyber-drive-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 5px;
  border: 1px solid #b085cd26;
  background: #170e24;
  font-size: 11px;
}
.cyber-drive-item-info {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.cyber-drive-item-info strong {
  color: #f3e4fa;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cyber-drive-item-info small {
  color: #a48bb9;
  font-size: 9px;
  font-family: 'JetBrains Mono', monospace;
}
.cyber-drive-item-actions {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}
.cyber-drive-item-actions button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 26px;
  padding: 3px 8px;
  border: 1px solid #b085cd55;
  border-radius: 4px;
  background: #241532;
  color: #ecd6f5;
  font-size: 10px;
  cursor: pointer;
}
.cyber-drive-item-actions button:hover:not(:disabled) {
  background: #3c224e;
  border-color: #e5a2ff;
}
.cyber-drive-confirm {
  padding: 10px 12px;
  border: 1px solid #f472b6aa;
  border-radius: 7px;
  background: #24102c;
  color: #fae8ff;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 11px;
}
.cyber-drive-confirm-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 700;
  color: #f9a8d4;
}
.cyber-drive-confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}
.cyber-drive-confirm-actions button {
  padding: 5px 11px;
  border-radius: 5px;
  border: 1px solid #b085cd66;
  background: #1b1027;
  color: #ecd6f5;
  font-size: 10px;
  cursor: pointer;
}
.cyber-drive-confirm-actions button[data-confirm="true"] {
  background: #702459;
  border-color: #f472b6;
  color: #ffffff;
  font-weight: 600;
}
`;

type PendingConfirmation =
  | { kind: 'overwrite'; existingFile: DriveBackupFileItem }
  | { kind: 'restore'; file: DriveBackupFileItem }
  | { kind: 'delete'; file: DriveBackupFileItem };

export function GoogleDriveBackupPanel({
  compact = false,
  disabled = false,
  createBackupBlob,
  onRestoreBlob,
  onNotice,
}: GoogleDriveBackupPanelProps) {
  const initialSnapshot = getGoogleAuthSnapshot();
  const [authStatus, setAuthStatus] = useState<GoogleAuthStatus>(() => initialSnapshot.status);
  const [user, setUser] = useState<User | null>(() => initialSnapshot.user);
  const [token, setToken] = useState<string | null>(() => initialSnapshot.accessToken);
  const [busy, setBusy] = useState(false);
  const [waitingForBrowser, setWaitingForBrowser] = useState(false);
  const [files, setFiles] = useState<DriveBackupFileItem[]>([]);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [permissionRetryNeeded, setPermissionRetryNeeded] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const refreshInFlightRef = useRef<{ token: string; promise: Promise<void> } | null>(null);

  const report = useCallback(
    (msg: string) => {
      setStatusMessage(msg);
      onNotice?.(msg);
    },
    [onNotice]
  );

  const handleDriveAuthFailure = useCallback((msg: string) => {
    if (isDrivePermissionDeniedError(msg)) {
      markDrivePermissionDenied();
      setPermissionRetryNeeded(true);
      clearCachedAccessToken();
      setToken(null);
      return;
    }
    if (/401|UNAUTHENTICATED/i.test(msg)) {
      clearCachedAccessToken();
      setToken(null);
    }
  }, []);

  const refreshDriveFiles = useCallback(
    async (activeToken?: string | null) => {
      const resolvedToken = activeToken ?? (await getAccessToken());
      if (!resolvedToken) {
        setToken(null);
        return;
      }
      if (refreshInFlightRef.current?.token === resolvedToken) {
        return refreshInFlightRef.current.promise;
      }
      const task = (async () => {
        setBusy(true);
        try {
          const list = await listGoogleDriveBackups(resolvedToken);
          setFiles(list);
          setPermissionRetryNeeded(false);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          handleDriveAuthFailure(msg);
          report(`Drive 목록 조회 실패: ${msg}`);
        } finally {
          if (refreshInFlightRef.current?.token === resolvedToken) {
            refreshInFlightRef.current = null;
          }
          setBusy(false);
        }
      })();
      refreshInFlightRef.current = { token: resolvedToken, promise: task };
      return task;
    },
    [handleDriveAuthFailure, report]
  );

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setBusy(false);
        setWaitingForBrowser(false);
      }
    };
    window.addEventListener('pageshow', onPageShow);

    const unsubscribe = initAuth(
      (authedUser, accessToken) => {
        setUser(authedUser);
        setToken(accessToken);
        setAuthStatus('signed-in');
        const { successNotice } = consumeRedirectFeedback();
        if (successNotice) {
          report(successNotice);
        }
        if (accessToken) {
          void refreshDriveFiles(accessToken);
        }
      },
      (invalidationReason) => {
        setUser(getCurrentGoogleUser());
        setToken(null);
        setAuthStatus('signed-out');
        setFiles([]);
        if (invalidationReason) {
          report(invalidationReason);
        }
      },
      (redirectError) => {
        report(redirectError);
      }
    );
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      unsubscribe();
    };
  }, [refreshDriveFiles, report]);

  const requestDriveAuthorization = useCallback(
    async (forceSelectAccount = false): Promise<string | null> => {
      let navigatingAway = false;
      if (window.cyberRabbitGoogle) {
        setWaitingForBrowser(true);
        report('기본 브라우저에서 Google 로그인을 진행해 주세요.');
      }
      try {
        const result = await googleSignIn(compact ? 'convenience' : 'settings', {
          forceSelectAccount,
        });
        if (!result) {
          const lastErr = getLastGoogleAuthError();
          const isAndroidNative = getGoogleAuthMode() === 'android-native';
          if (isAndroidNative) {
            report(
              lastErr?.code && lastErr.code !== 'unknown' && lastErr.code !== 'USER_CANCELLED'
                ? `Google 계정 선택 또는 인증 창이 중단되었습니다 (${lastErr.code}).`
                : 'Google 계정 선택 또는 권한 승인이 취소되어 연동을 중단했습니다.'
            );
          } else {
            report(
              lastErr?.code && lastErr.code !== 'unknown'
                ? `Google 로그인 창이 닫혔습니다 (${lastErr.code}). 인증 화면이 멈춘 경우 팝업·쿠키 허용 및 허용 도메인을 확인해 주세요.`
                : 'Google 로그인 창이 닫혀 연동을 취소했습니다.'
            );
          }
          return null;
        }
        if ('redirected' in result) {
          navigatingAway = true;
          report('Google 계정 인증 페이지로 이동합니다…');
          return null;
        }
        setUser(result.user);
        setToken(result.accessToken);
        setAuthStatus('signed-in');
        setPermissionRetryNeeded(false);
        report(`Google Drive 연동 완료 (${result.user?.email || result.user?.displayName || '계정 연결됨'})`);
        return result.accessToken;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (isDrivePermissionDeniedError(msg) || /access_denied/i.test(msg)) {
          markDrivePermissionDenied();
          setPermissionRetryNeeded(true);
        }
        report(`Google 로그인 실패: ${msg}`);
        return null;
      } finally {
        setWaitingForBrowser(false);
        if (!navigatingAway) {
          setBusy(false);
        }
      }
    },
    [compact, report]
  );

  const handleLogin = async () => {
    if (busy || disabled) return;
    setBusy(true);
    const activeToken = await requestDriveAuthorization(authStatus !== 'signed-in');
    if (activeToken) {
      await refreshDriveFiles(activeToken);
    }
  };

  const ensureDriveToken = async (): Promise<string | null> => {
    const existing = token || (await getAccessToken());
    if (existing) return existing;
    setBusy(true);
    return requestDriveAuthorization(false);
  };

  const handleRefreshList = async () => {
    if (busy || disabled) return;
    const activeToken = await ensureDriveToken();
    if (!activeToken) return;
    await refreshDriveFiles(activeToken);
  };

  const handleLogout = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await logout();
      setUser(null);
      setToken(null);
      setAuthStatus('signed-out');
      setFiles([]);
      setPendingConfirm(null);
      report('Google 계정 로그아웃 및 Drive 연동을 해제했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const executeUpload = async (overwriteFileId?: string, customFileName?: string) => {
    if (!createBackupBlob) {
      report('백업 생성 함수가 연결되지 않았습니다.');
      return;
    }
    const activeToken = await ensureDriveToken();
    if (!activeToken) return;
    setBusy(true);
    setPendingConfirm(null);
    try {
      const blob = await createBackupBlob();
      const uploaded = await uploadGoogleDriveBackup(activeToken, blob, {
        overwriteFileId,
        fileName: customFileName || DRIVE_BACKUP_FILE_NAME,
      });
      report(`Google Drive 백업 저장 완료: ${uploaded.name}`);
      await refreshDriveFiles(activeToken);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      handleDriveAuthFailure(msg);
      report(`Google Drive 백업 업로드 실패: ${msg}`);
    } finally {
      setBusy(false);
    }
  };

  const handleRequestUploadMain = () => {
    if (busy || disabled) return;
    const existingMain = files.find((f) => f.name === DRIVE_BACKUP_FILE_NAME);
    if (existingMain) {
      setPendingConfirm({ kind: 'overwrite', existingFile: existingMain });
      return;
    }
    void executeUpload(undefined, DRIVE_BACKUP_FILE_NAME);
  };

  const handleUploadDatedSnapshot = () => {
    if (busy || disabled) return;
    void executeUpload(undefined, buildDriveDatedBackupName());
  };

  const executeRestore = async (file: DriveBackupFileItem) => {
    if (!onRestoreBlob) {
      report('백업 복원 함수가 연결되지 않았습니다.');
      return;
    }
    const activeToken = await ensureDriveToken();
    if (!activeToken) return;
    setBusy(true);
    setPendingConfirm(null);
    try {
      const blob = await downloadGoogleDriveBackup(activeToken, file.id);
      await onRestoreBlob(blob);
      report(`Google Drive 백업 복원 완료: ${file.name}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      handleDriveAuthFailure(msg);
      report(`Google Drive 백업 복원 실패: ${msg}`);
    } finally {
      setBusy(false);
    }
  };

  const executeDelete = async (file: DriveBackupFileItem) => {
    const activeToken = await ensureDriveToken();
    if (!activeToken) return;
    setBusy(true);
    setPendingConfirm(null);
    try {
      await deleteGoogleDriveBackup(activeToken, file.id);
      report(`Google Drive 백업 파일 삭제 완료: ${file.name}`);
      await refreshDriveFiles(activeToken);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      handleDriveAuthFailure(msg);
      report(`Google Drive 백업 삭제 실패: ${msg}`);
    } finally {
      setBusy(false);
    }
  };

  const isDisabled = busy || disabled;

  return (
    <div className="cyber-drive-panel" data-compact={compact ? 'true' : 'false'}>
      <style data-cyber-feature-style="google-drive-panel-v4">{DRIVE_PANEL_STYLES}</style>

      <div className="cyber-drive-header">
        <span className="cyber-drive-title">
          <Cloud size={15} />
          <span>Google Drive 클라우드 백업</span>
        </span>
        <span
          className="cyber-drive-badge"
          data-connected={authStatus === 'signed-in' ? 'true' : 'false'}
        >
          {authStatus === 'checking' ? (
            <span>로그인 상태 확인 중…</span>
          ) : authStatus === 'signed-in' ? (
            <>
              <CheckCircle2 size={11} />
              <span>{user?.email || user?.displayName || 'Drive 연결됨'}</span>
            </>
          ) : (
            <span>미연동</span>
          )}
        </span>
      </div>

      {authStatus === 'checking' ? (
        <div className="cyber-drive-auth-box" aria-busy="true">
          <p>저장된 Google 로그인 세션을 확인하고 있습니다…</p>
        </div>
      ) : authStatus === 'signed-out' ? (
        <div className="cyber-drive-auth-box">
          <p>
            Google 계정을 연결하면 <b>{DRIVE_BACKUP_FOLDER_NAME}</b> 폴더에 전체 백업을 안전하게 저장하고 복원할 수 있습니다.
          </p>
          <button
            type="button"
            className="gsi-material-button"
            disabled={isDisabled}
            onClick={handleLogin}
          >
            <div className="gsi-material-button-state" />
            <div className="gsi-material-button-content-wrapper">
              <div className="gsi-material-button-icon">
                <svg
                  version="1.1"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  style={{ display: 'block' }}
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
              </div>
              <span className="gsi-material-button-contents">
                {busy ? '연결 중…' : 'Sign in with Google'}
              </span>
            </div>
          </button>
          {waitingForBrowser && (
            <button type="button" className="cyber-settings-secondary" onClick={() => void cancelGoogleSignIn()}>
              로그인 취소
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="cyber-settings-actions">
            <button
              type="button"
              className="cyber-settings-primary"
              disabled={isDisabled || !createBackupBlob}
              onClick={handleRequestUploadMain}
            >
              <CloudUpload size={15} />
              {busy ? 'Drive 처리 중…' : '드라이브에 백업 저장'}
            </button>
            <button
              type="button"
              disabled={isDisabled || !createBackupBlob}
              onClick={handleUploadDatedSnapshot}
            >
              <CloudUpload size={15} />
              날짜별 스냅샷 저장
            </button>
            <button
              type="button"
              disabled={isDisabled}
              onClick={() => void handleRefreshList()}
            >
              <RefreshCw size={14} />
              {token ? '목록 새로고침' : 'Drive 목록 불러오기'}
            </button>
            <button
              type="button"
              disabled={isDisabled}
              onClick={() => void handleLogout()}
            >
              <LogOut size={14} />
              로그아웃
            </button>
          </div>
          {waitingForBrowser && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="cyber-settings-secondary" onClick={() => void cancelGoogleSignIn()}>
                인증 취소
              </button>
            </div>
          )}

          {pendingConfirm && (
            <div className="cyber-drive-confirm" role="alertdialog" aria-label="Google Drive 작업 확인">
              <div className="cyber-drive-confirm-head">
                <AlertTriangle size={14} />
                <span>
                  {pendingConfirm.kind === 'overwrite'
                    ? '기존 Google Drive 백업 덮어쓰기 확인'
                    : pendingConfirm.kind === 'restore'
                    ? 'Google Drive 백업 복원 확인'
                    : 'Google Drive 백업 삭제 확인'}
                </span>
              </div>
              <div>
                {pendingConfirm.kind === 'overwrite' && (
                  <>
                    Google Drive의 <b>{pendingConfirm.existingFile.name}</b> 파일을 현재 데이터로 덮어쓸까요?
                  </>
                )}
                {pendingConfirm.kind === 'restore' && (
                  <>
                    <b>{pendingConfirm.file.name}</b> 백업으로 현재 앱 데이터를 복원할까요?
                  </>
                )}
                {pendingConfirm.kind === 'delete' && (
                  <>
                    Google Drive에서 <b>{pendingConfirm.file.name}</b> 백업 파일을 삭제할까요? 이 작업은 되돌릴 수 없습니다.
                  </>
                )}
              </div>
              <div className="cyber-drive-confirm-actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingConfirm(null)}
                >
                  취소
                </button>
                <button
                  type="button"
                  data-confirm="true"
                  disabled={busy}
                  onClick={() => {
                    if (pendingConfirm.kind === 'overwrite') {
                      void executeUpload(pendingConfirm.existingFile.id, DRIVE_BACKUP_FILE_NAME);
                    } else if (pendingConfirm.kind === 'restore') {
                      void executeRestore(pendingConfirm.file);
                    } else {
                      void executeDelete(pendingConfirm.file);
                    }
                  }}
                >
                  {pendingConfirm.kind === 'overwrite'
                    ? '덮어쓰기'
                    : pendingConfirm.kind === 'restore'
                    ? '복원 실행'
                    : '삭제 확인'}
                </button>
              </div>
            </div>
          )}

          <div className="cyber-drive-list" aria-label="Google Drive 백업 파일 목록">
            {!token ? (
              <div style={{ padding: '8px 6px', fontSize: 11, color: '#b8e8ef', textAlign: 'center', lineHeight: 1.55 }}>
                {permissionRetryNeeded ? (
                  <>
                    <span style={{ color: '#f9a8d4', fontWeight: 600 }}>
                      Google Drive 접근 권한 승인이 필요합니다.
                    </span>
                    <br />
                    <span style={{ color: '#cbb4da', fontSize: 10 }}>
                      <b>Drive 목록 불러오기</b>를 눌러 권한 동의 화면에서 Google Drive 항목을 모두 체크해 허용해 주세요.
                    </span>
                  </>
                ) : (
                  <>
                    Google 계정 로그인 상태가 자동 복원되었습니다.
                    <br />
                    <span style={{ color: '#a48bb9', fontSize: 10 }}>
                      백업 저장 또는 <b>Drive 목록 불러오기</b>를 누르면 현재 계정 세션으로 Drive 권한을 자동 갱신합니다.
                    </span>
                  </>
                )}
              </div>
            ) : files.length === 0 ? (
              <div style={{ padding: '8px 4px', fontSize: 11, color: '#a48bb9', textAlign: 'center' }}>
                저장된 Google Drive 백업 파일이 없습니다.
              </div>
            ) : (
              files.map((file) => {
                const sizeText = formatDriveFileSize(file.size);
                const dateText = file.modifiedTime
                  ? new Date(file.modifiedTime).toLocaleString('ko-KR')
                  : '';
                return (
                  <div className="cyber-drive-item" key={file.id}>
                    <div className="cyber-drive-item-info">
                      <strong title={file.name}>{file.name}</strong>
                      <small>
                        {[dateText, sizeText].filter(Boolean).join(' · ')}
                      </small>
                    </div>
                    <div className="cyber-drive-item-actions">
                      {onRestoreBlob && (
                        <button
                          type="button"
                          disabled={isDisabled}
                          onClick={() => setPendingConfirm({ kind: 'restore', file })}
                        >
                          <CloudDownload size={12} />
                          복원
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isDisabled}
                        aria-label={`${file.name} 삭제`}
                        onClick={() => setPendingConfirm({ kind: 'delete', file })}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {statusMessage && !onNotice && (
        <div style={{ fontSize: 10, color: '#80e5ee' }}>{statusMessage}</div>
      )}
    </div>
  );
}
