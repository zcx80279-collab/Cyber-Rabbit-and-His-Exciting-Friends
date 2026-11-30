import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudUpload,
  Database,
  FolderSync,
  Loader2,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { getGoogleAuthManager, type GoogleAuthState } from '../utils/googleAuthManager';
import {
  getGoogleDriveBackupManager,
  type GoogleDriveAutoBackupInterval,
  type GoogleDriveBackupState,
  type PendingDriveRestoreCandidate,
} from '../utils/googleDriveBackupManager';
import { formatBackupCompletionTime } from '../utils/googleDriveBackupSchema';
import type { DriveBackupFileEntry } from '../utils/googleDriveClient';
import type { RestoreProgressStage, RestoreProgressState } from '../utils/localBackupManager';
import { formatBytes } from '../utils/storageCleaner';

function GoogleSignInMaterialButton({
  onClick,
  disabled,
  label = 'Sign in with Google',
}: {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="gsi-material-button inline-flex items-center justify-center gap-2.5 rounded border border-[#747775] bg-white px-3.5 py-2 text-xs font-medium text-[#1f1f1f] shadow-sm hover:bg-[#f2f2f2] disabled:opacity-50 cursor-pointer transition-colors"
    >
      <div className="gsi-material-button-state" />
      <div className="gsi-material-button-content-wrapper flex items-center gap-2">
        <div className="gsi-material-button-icon w-4 h-4 shrink-0">
          <svg
            version="1.1"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 48 48"
            xmlnsXlink="http://www.w3.org/1999/xlink"
            className="block w-4 h-4"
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
        <span className="gsi-material-button-contents font-semibold">{label}</span>
      </div>
    </button>
  );
}

function getPlatformBadgeLabel(platform: 'android' | 'windows' | 'web'): string {
  if (platform === 'android') return 'Android';
  if (platform === 'windows') return 'Windows';
  return 'Web';
}

interface DriveRestoreConfirmModalProps {
  candidate: PendingDriveRestoreCandidate | null;
  progress: RestoreProgressState | null;
  isRestoring: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function getStageHeadline(stage: RestoreProgressStage): string {
  switch (stage) {
    case 'picking':
    case 'reading':
      return '1단계 · Google Drive 백업 다운로드';
    case 'parsing':
      return '2단계 · JSON 구조 및 무결성 검증';
    case 'ready':
      return '검증 완료 · 복원 승인 대기';
    case 'applying':
      return '3단계 · 로컬 저장소(IndexedDB/localStorage) 복원';
  }
}

function DriveRestoreConfirmModal({
  candidate,
  progress,
  isRestoring,
  onCancel,
  onConfirm,
}: DriveRestoreConfirmModalProps) {
  const effectiveProgress: RestoreProgressState = progress ?? {
    stage: isRestoring ? 'applying' : candidate ? 'ready' : 'reading',
    percent: isRestoring ? 75 : candidate ? 68 : 20,
    detail: isRestoring
      ? 'Google Drive 백업 데이터를 복원하고 있어요…'
      : candidate
      ? '백업 검증이 완료되었어요. 복원 진행 여부를 확인해 주세요.'
      : 'Google Drive에서 백업 데이터를 가져오고 있어요…',
    fileName: candidate?.fileName,
  };

  const canCancel = !isRestoring;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (canCancel) onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canCancel, onCancel]);

  const clampedPercent = Math.max(0, Math.min(100, Math.round(effectiveProgress.percent)));

  return (
    <div
      className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="presentation"
      onClick={() => {
        if (canCancel) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="drive-backup-restore-title"
        className="w-full max-w-md rounded-lg border border-[#80e5ee] bg-[#100b1e] text-[#f5e9ff] shadow-[0_0_32px_rgba(128,229,238,0.35)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#80e5ee44] bg-[#16152d] px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-5 h-5 text-[#00ff9d] shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] font-mono tracking-widest text-[#80e5ee]">
                GOOGLE DRIVE // RESTORE CONFIRM
              </div>
              <h2
                id="drive-backup-restore-title"
                className="text-sm font-bold text-[#f8e9ff] truncate"
              >
                {!candidate
                  ? 'Google Drive 백업 다운로드 중'
                  : isRestoring
                  ? 'Google Drive 백업 복원 중'
                  : 'Google Drive 백업 복원 확인'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            disabled={!canCancel}
            onClick={onCancel}
            aria-label="복원 확인 창 닫기"
            className="w-7 h-7 flex items-center justify-center rounded border border-[#80e5ee66] bg-[#1d223f] text-[#c3f2f8] hover:bg-[#2a335c] hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded border border-[#80e5ee55] bg-[#0b0816] px-3.5 py-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#d9f8fc]">
                {getStageHeadline(effectiveProgress.stage)}
              </span>
              <span className="font-mono font-bold text-[#00ff9d]">{clampedPercent}%</span>
            </div>

            <div
              role="progressbar"
              aria-label="Google Drive 백업 복원 진행률"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={clampedPercent}
              className="h-2.5 w-full overflow-hidden rounded-full border border-[#80e5ee44] bg-[#05030b]"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#38bdf8] via-[#c77efa] to-[#00ff9d] transition-[width] duration-200 ease-out"
                style={{ width: `${Math.max(5, clampedPercent)}%` }}
              />
            </div>

            <div className="text-[11px] leading-snug text-[#cbb4da]" role="status">
              {effectiveProgress.detail}
            </div>
          </div>

          {candidate && (
            <>
              <div className="rounded border border-[#80e5ee55] bg-[#161229] px-3.5 py-2.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#bca6d4]">백업 파일명</span>
                  <strong className="font-mono text-[#00ff9d] truncate max-w-[230px]">
                    {candidate.fileName}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#bca6d4]">백업 일시</span>
                  <span className="font-mono text-[#e8d7fb]">
                    {formatBackupCompletionTime(
                      candidate.validated.payload.createdAt || candidate.createdTime
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#bca6d4]">생성 플랫폼 · 버전</span>
                  <span className="font-mono text-[#80e5ee]">
                    {getPlatformBadgeLabel(candidate.validated.summary.devicePlatform)} · v
                    {candidate.validated.summary.appVersion} ({formatBytes(candidate.size)})
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded border border-[#b085cd33] bg-[#0c0617] px-3 py-2 flex justify-between">
                  <span className="text-[#a58cb9]">다이어리 · 일정</span>
                  <strong className="font-mono text-[#f5e9ff]">
                    {candidate.validated.summary.diaryEntryCount}
                  </strong>
                </div>
                <div className="rounded border border-[#b085cd33] bg-[#0c0617] px-3 py-2 flex justify-between">
                  <span className="text-[#a58cb9]">아카이브 항목</span>
                  <strong className="font-mono text-[#f5e9ff]">
                    {candidate.validated.summary.loreEntryCount}
                  </strong>
                </div>
                <div className="rounded border border-[#b085cd33] bg-[#0c0617] px-3 py-2 flex justify-between">
                  <span className="text-[#a58cb9]">캐릭터</span>
                  <strong className="font-mono text-[#f5e9ff]">
                    {candidate.validated.summary.characterCount}
                  </strong>
                </div>
                <div className="rounded border border-[#b085cd33] bg-[#0c0617] px-3 py-2 flex justify-between">
                  <span className="text-[#a58cb9]">이미지 · 캔버스 미디어</span>
                  <strong className="font-mono text-[#f5e9ff]">
                    {candidate.validated.summary.galleryImageCount +
                      candidate.validated.summary.idbMediaCount}
                  </strong>
                </div>
                <div className="rounded border border-[#b085cd33] bg-[#0c0617] px-3 py-2 flex justify-between col-span-2">
                  <span className="text-[#a58cb9]">localStorage 데이터 키</span>
                  <strong className="font-mono text-[#f5e9ff]">
                    {candidate.validated.summary.localStorageKeyCount}개 (폴더{' '}
                    {candidate.validated.summary.folderCount} · 북마크{' '}
                    {candidate.validated.summary.bookmarkCount})
                  </strong>
                </div>
              </div>

              <div className="rounded border border-[#f59e0b55] bg-[#24180b] px-3.5 py-2.5 text-xs leading-relaxed text-[#fde68a]">
                복원을 승인하면 현재 기기의 다이어리, 캔버스, 설정 데이터가 선택한 Google Drive 백업 시점 데이터로 교체됩니다. (오류 발생 시 기존 데이터 자동 롤백)
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isRestoring}
                  onClick={onCancel}
                  className="px-4 py-2 rounded border border-[#8a58ac] bg-[#241338] text-xs font-medium text-[#e9d7fb] hover:bg-[#351b52] disabled:opacity-40 cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="button"
                  disabled={isRestoring}
                  onClick={onConfirm}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded border border-[#7affcb] bg-[#00ff9d] text-xs font-bold text-[#071710] hover:bg-[#6effc7] disabled:opacity-50 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {isRestoring ? '복원 중…' : '이 백업으로 복원 진행'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

interface DriveDeleteConfirmModalProps {
  file: DriveBackupFileEntry;
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function DriveDeleteConfirmModal({
  file,
  isDeleting,
  onCancel,
  onConfirm,
}: DriveDeleteConfirmModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!isDeleting) onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDeleting, onCancel]);

  return (
    <div
      className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="presentation"
      onClick={() => {
        if (!isDeleting) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="drive-delete-confirm-title"
        className="w-full max-w-sm rounded-lg border border-[#f87171] bg-[#1a0d18] text-[#f5e9ff] shadow-[0_0_28px_rgba(248,113,113,0.35)] overflow-hidden p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 text-[#fca5a5]">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <h3 id="drive-delete-confirm-title" className="text-sm font-bold">
            Google Drive 백업 파일 삭제 확인
          </h3>
        </div>
        <p className="text-xs leading-relaxed text-[#e5d4f0]">
          Google Drive의 <strong className="font-mono text-[#00ff9d]">{file.name}</strong> 백업 파일을 영구적으로 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.
        </p>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={isDeleting}
            onClick={onCancel}
            className="px-3.5 py-1.5 rounded border border-[#8a58ac] bg-[#241338] text-xs text-[#e9d7fb] hover:bg-[#351b52] disabled:opacity-40 cursor-pointer"
          >
            취소
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded border border-[#fca5a5] bg-[#dc2626] text-xs font-bold text-white hover:bg-[#ef4444] disabled:opacity-50 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {isDeleting ? '삭제 중…' : '백업 파일 삭제'}
          </button>
        </div>
      </div>
    </div>
  );
}

interface GoogleDriveBackupSectionProps {
  onNotice?: (message: string) => void;
}

export function GoogleDriveBackupSection({ onNotice }: GoogleDriveBackupSectionProps) {
  const manager = getGoogleDriveBackupManager();
  const authManager = getGoogleAuthManager();
  const [state, setState] = useState<GoogleDriveBackupState>(() => manager.getState());
  const [authState, setAuthState] = useState<GoogleAuthState>(() => authManager.getState());
  const [showFileList, setShowFileList] = useState<boolean>(false);

  useEffect(() => {
    manager.initialize();
    return manager.subscribe((next) => setState(next));
  }, [manager]);

  useEffect(() => {
    const unsub = authManager.subscribe((next) => setAuthState(next));
    if (!authManager.getState().initialized) {
      void authManager.initialize({ verifyDrive: false });
    }
    return unsub;
  }, [authManager]);

  const lastPushedNoticeRef = useRef<string | null | undefined>(state.lastNotice);

  useEffect(() => {
    if (state.lastNotice === lastPushedNoticeRef.current) return;
    lastPushedNoticeRef.current = state.lastNotice;
    if (state.lastNotice && onNotice) {
      onNotice(state.lastNotice);
    }
  }, [state.lastNotice, onNotice]);

  const isDesktopClientUnconfigured =
    authState.platform === 'windows-electron' && !authState.clientConfigured;

  const openGoogleSettingsSection = () => {
    window.dispatchEvent(new CustomEvent('cyber-open-settings-section', { detail: 'google' }));
  };

  const handleToggleFileList = async () => {
    const nextOpen = !showFileList;
    setShowFileList(nextOpen);
    if (nextOpen && !state.hasLoadedFiles) {
      await manager.refreshBackupFileList();
    }
  };

  const handleIndexedDbBackupTest = async () => {
    const driveManager = getGoogleDriveBackupManager();
    await driveManager.runIndexedDbBackupTest();
  };

  return (
    <>
      <div
        data-testid="google-drive-backup-section"
        className="mt-4 pt-3.5 border-t border-[#b085cd44]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 text-[#80e5ee]">
            <Cloud size={17} />
            <h4 className="text-[12.5px] font-bold text-[#f2e2ff]">
              Google Drive 백업 및 복원
            </h4>
          </div>
          <span className="font-mono text-[9px] tracking-wider px-2 py-0.5 rounded border border-[#80e5ee55] bg-[#10212b] text-[#80e5ee]">
            CLOUD SYNC // {state.folderName}
          </span>
        </div>

        <p className="text-[11px] leading-relaxed text-[#b39bc6] mb-3">
          Windows, Android, Web 어디서든 상호 복원할 수 있는 공통 포맷(
          <code className="font-mono text-[#80e5ee]">CyberDiaryBackup v1</code>)으로 다이어리, 캔버스, 미디어, 설정 데이터를 Google Drive 최상단의{' '}
          <strong className="text-[#ead8f6]">{state.folderName}</strong> 폴더에 시점별 파일로 안전하게 백업합니다. (OAuth 토큰 및 보안 인증 정보 제외)
        </p>

        {isDesktopClientUnconfigured && (
          <div
            role="alert"
            className="mb-2.5 rounded border border-[#f59e0b88] bg-[#24180b] px-3 py-2 text-[11px] leading-relaxed text-[#fde68a] flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertTriangle size={14} className="shrink-0 mt-0.5 text-[#fbbf24]" />
              <span>
                Windows 데스크톱 앱에서 Google Drive 백업을 사용하려면 먼저 <strong className="text-white">연동 관리</strong> 메뉴에 기존 데스크톱 OAuth 클라이언트 ID를 등록해 주세요.
              </span>
            </div>
            <button
              type="button"
              onClick={openGoogleSettingsSection}
              className="shrink-0 rounded border border-[#fbbf2488] bg-[#3b250e] px-2.5 py-1 text-[10.5px] font-semibold text-[#fef3c7] hover:bg-[#523414] cursor-pointer"
            >
              Google 계정 설정으로 이동
            </button>
          </div>
        )}

        {/* Status Grid */}
        <div className="cyber-settings-version-grid">
          <div className="cyber-settings-version-item">
            <span>Google 계정 상태</span>
            <strong
              title={
                isDesktopClientUnconfigured
                  ? '데스크톱 OAuth 클라이언트 ID 설정 필요'
                  : state.hasValidToken
                  ? state.userEmail || '인증 연결됨'
                  : state.userEmail
                  ? `${state.userEmail} (토큰 재인증 필요)`
                  : '미연결 (백업 시 로그인)'
              }
            >
              {isDesktopClientUnconfigured
                ? 'OAuth 설정 필요'
                : state.hasValidToken
                ? state.userEmail || '인증됨'
                : state.userEmail
                ? `${state.userEmail} (대기)`
                : '미연결'}
            </strong>
          </div>
          <div className="cyber-settings-version-item">
            <span>최근 백업 완료 시간</span>
            <strong
              data-testid="drive-last-backup-time"
              className="text-[#00ff9d]"
              title={state.lastBackupFileName || '백업 기록 없음'}
            >
              {state.lastBackupFormatted || '기록 없음'}
            </strong>
          </div>
          <div className="cyber-settings-version-item col-span-full sm:col-span-1">
            <span>자동 백업</span>
            <div className="flex flex-wrap items-center justify-between gap-2 mt-0.5">
              <button
                type="button"
                role="switch"
                aria-checked={state.autoBackupEnabled}
                aria-label="Google Drive 자동 백업 켜기/끄기"
                data-testid="drive-auto-backup-toggle"
                disabled={state.isBusy || state.isRestoring || isDesktopClientUnconfigured}
                onClick={() => void manager.setAutoBackupEnabled(!state.autoBackupEnabled)}
                className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[10.5px] font-mono font-bold transition-colors disabled:opacity-40 cursor-pointer ${
                  state.autoBackupEnabled
                    ? 'border-[#00ff9d88] bg-[#09241b] text-[#00ff9d]'
                    : 'border-[#b085cd55] bg-[#1a0f2b] text-[#cbb4da] hover:border-[#e5a2ff]'
                }`}
              >
                <span
                  className={`inline-block w-2 h-2 rounded-full ${
                    state.autoBackupEnabled ? 'bg-[#00ff9d]' : 'bg-[#7d6694]'
                  }`}
                />
                {state.autoBackupEnabled ? '자동 백업 ON' : '자동 백업 OFF'}
              </button>
              <select
                aria-label="Google Drive 자동 백업 주기 선택"
                disabled={state.isBusy || state.isRestoring || isDesktopClientUnconfigured}
                value={state.autoBackupInterval}
                onChange={(e) =>
                  void manager.setAutoBackupInterval(
                    e.target.value as GoogleDriveAutoBackupInterval
                  )
                }
                className="rounded border border-[#b085cd66] bg-[#1a0f2b] px-2 py-1 text-[11px] font-mono text-[#f5e9ff] focus:border-[#80e5ee] focus:outline-none disabled:opacity-40 cursor-pointer"
              >
                <option value="1hour">1시간마다</option>
                <option value="6hours">6시간마다</option>
                <option value="12hours">12시간마다</option>
                <option value="daily">매일 (24시간)</option>
                <option value="3days">3일마다</option>
                <option value="weekly">일주일마다</option>
                <option value="idle-5min">실시간 변경 (5분 무활동)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Last Verified Backup File Details */}
        {state.lastBackupFileName && (
          <div className="mb-2.5 rounded border border-[#80e5ee33] bg-[#0c131f] px-3 py-2 text-[11px] text-[#c3f2f8] flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[#80e5ee] font-semibold mr-1.5">검증된 최근 파일:</span>
              <span className="font-mono text-[10.5px] break-all">{state.lastBackupFileName}</span>
            </div>
            <div className="flex items-center gap-2 text-[10px] font-mono text-[#80e5ee]">
              {state.lastBackupSize !== null && <span>{formatBytes(state.lastBackupSize)}</span>}
              {state.lastBackupFormatted && <span>· {state.lastBackupFormatted}</span>}
            </div>
          </div>
        )}

        {/* Auto-backup token renewal notice if auto-backup is ON after reload */}
        {state.autoBackupEnabled && state.needsAuthForAutoBackup && !isDesktopClientUnconfigured && (
          <div
            role="status"
            className="mb-2.5 rounded border border-[#80e5ee66] bg-[#101e2b] px-3 py-2 text-[11px] leading-relaxed text-[#c3f2f8] flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              자동 백업이 켜져 있습니다. 보안 정책상 앱 시작 시 자동 로그인 팝업을 띄우지 않으므로, 이 세션에서 자동 백업을 활성화하려면 Google 인증을 연결해 주세요.
            </span>
            <GoogleSignInMaterialButton
              disabled={state.isBusy}
              label="Google 인증 연결"
              onClick={() => void manager.signInWithGoogle()}
            />
          </div>
        )}

        {/* Primary Action Buttons */}
        <div className="cyber-settings-actions">
          <button
            type="button"
            data-testid="drive-manual-backup-button"
            className="cyber-settings-primary"
            disabled={state.isBusy || state.isRestoring || isDesktopClientUnconfigured}
            onClick={() => void manager.performManualBackup()}
          >
            {state.busyAction === 'manual-backup' || state.busyAction === 'auto-backup' ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <CloudUpload size={15} />
            )}
            {state.busyAction === 'manual-backup'
              ? 'Google Drive에 업로드·검증 중…'
              : state.busyAction === 'auto-backup'
              ? '자동 백업 업로드 중…'
              : 'Google Drive에 지금 백업'}
          </button>

          <button
            type="button"
            data-testid="drive-restore-latest-button"
            disabled={state.isBusy || state.isRestoring || isDesktopClientUnconfigured}
            onClick={() => void manager.prepareRestoreFromDriveFile()}
          >
            <RotateCcw size={15} />
            {state.busyAction === 'downloading-restore'
              ? '백업 다운로드 중…'
              : '최신 Drive 백업으로 복원'}
          </button>

          <button
            type="button"
            data-testid="drive-list-toggle-button"
            disabled={state.isBusy || state.isRestoring || isDesktopClientUnconfigured}
            onClick={() => void handleToggleFileList()}
          >
            <FolderSync size={15} />
            {showFileList ? 'Drive 백업 목록 접기' : 'Drive 백업 목록 조회 · 선택 복원'}
          </button>

          {state.isConnected ? (
            <button
              type="button"
              disabled={state.isBusy || state.isRestoring}
              onClick={() => void manager.signOutGoogle()}
            >
              <LogOut size={15} />
              Google 계정 연결 해제
            </button>
          ) : (
            <div className="flex items-center justify-center">
              <GoogleSignInMaterialButton
                disabled={state.isBusy || state.isRestoring || isDesktopClientUnconfigured}
                label="Sign in with Google"
                onClick={() => void manager.signInWithGoogle()}
              />
            </div>
          )}

          <button
            type="button"
            data-testid="drive-indexeddb-test-button"
            disabled={state.isBusy || state.isRestoring || isDesktopClientUnconfigured}
            onClick={() => void handleIndexedDbBackupTest()}
            className="col-span-full !border-[#00ff9d88] !bg-[#0a231c] !text-[#8fffe0] hover:!bg-[#10372c]"
          >
            {state.busyAction === 'manual-backup' ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <Database size={15} />
            )}
            {state.busyAction === 'manual-backup'
              ? 'IndexedDB Drive 백업 테스트 실행 중…'
              : `IndexedDB Drive 백업 테스트 (${state.folderName})`}
          </button>
        </div>

        {/* Expandable Drive Backup File List */}
        {showFileList && (
          <div className="mt-3 rounded border border-[#b085cd55] bg-[#0d0818] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#e5a2ff]">
                {state.folderName} 폴더 백업 목록 ({state.backupFiles.length}개)
              </span>
              <button
                type="button"
                disabled={state.isBusy || state.isRestoring}
                onClick={() => void manager.refreshBackupFileList()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#b085cd66] bg-[#1e1230] text-[11px] text-[#ecd6f5] hover:border-[#e5a2ff] disabled:opacity-40 cursor-pointer"
              >
                <RefreshCw
                  size={12}
                  className={state.busyAction === 'loading-list' ? 'animate-spin' : ''}
                />
                새로고침
              </button>
            </div>

            {state.busyAction === 'loading-list' ? (
              <div className="py-4 text-center text-xs text-[#b39bc6] flex items-center justify-center gap-2">
                <Loader2 size={14} className="animate-spin text-[#80e5ee]" />
                <span>Google Drive에서 백업 파일 목록을 조회하고 있어요…</span>
              </div>
            ) : state.backupFiles.length === 0 ? (
              <div className="py-3 text-center text-xs text-[#9c84b2]">
                저장된 백업 파일이 없거나 아직 목록을 불러오지 않았어요.
              </div>
            ) : (
              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                {state.backupFiles.map((file: DriveBackupFileEntry) => (
                  <div
                    key={file.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#b085cd33] bg-[#150d24] px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[11px] text-[#f5e9ff] truncate" title={file.name}>
                        {file.name}
                      </div>
                      <div className="text-[10px] font-mono text-[#9d80b3]">
                        {formatBackupCompletionTime(file.createdTime)} · {formatBytes(file.size)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={state.isBusy || state.isRestoring}
                        onClick={() => void manager.prepareRestoreFromDriveFile(file)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#00ff9d88] bg-[#08291d] text-[11px] font-semibold text-[#00ff9d] hover:bg-[#0d3d2b] disabled:opacity-40 cursor-pointer"
                      >
                        <RotateCcw size={12} />
                        복원
                      </button>
                      <button
                        type="button"
                        disabled={state.isBusy || state.isRestoring}
                        onClick={() => manager.requestDeleteBackupFile(file)}
                        aria-label={`${file.name} 삭제`}
                        className="inline-flex items-center justify-center p-1.5 rounded border border-[#f8717166] bg-[#2a121c] text-[#fca5a5] hover:bg-[#3f1828] disabled:opacity-40 cursor-pointer"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Notice & Error Feedback */}
        {state.lastNotice && (
          <div className="cyber-settings-update-status flex items-center gap-2 mt-2.5" role="status">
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
      </div>

      {/* Restore Confirmation Modal */}
      {(state.pendingRestore || state.restoreProgress) && (
        <DriveRestoreConfirmModal
          candidate={state.pendingRestore}
          progress={state.restoreProgress}
          isRestoring={state.isRestoring}
          onCancel={() => manager.cancelPendingRestore()}
          onConfirm={() => void manager.confirmRestoreFromDrive()}
        />
      )}

      {/* Delete Confirmation Modal */}
      {state.pendingDeleteFile && (
        <DriveDeleteConfirmModal
          file={state.pendingDeleteFile}
          isDeleting={state.busyAction === 'deleting'}
          onCancel={() => manager.cancelDeleteBackupFile()}
          onConfirm={() => void manager.confirmDeleteBackupFile()}
        />
      )}
    </>
  );
}
