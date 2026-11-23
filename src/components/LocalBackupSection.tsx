import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FolderOpen,
  HardDrive,
  RefreshCw,
  Save,
  ShieldCheck,
  Unlink,
  Upload,
  X,
} from 'lucide-react';
import {
  getLocalBackupManager,
  type LocalBackupState,
  type PendingRestoreCandidate,
} from '../utils/localBackupManager';
import { getBackupPlatformLabel } from '../utils/localBackupPlatform';
import { formatBytes } from '../utils/storageCleaner';

function formatTimestamp(iso: string | null | undefined): string {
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

function getStatusLabel(state: LocalBackupState): string {
  switch (state.status) {
    case 'saving':
      return '저장 중…';
    case 'saved':
      return '최신 저장 완료';
    case 'ready':
      return '자동 저장 연결됨';
    case 'access-lost':
      return state.target?.needsPermissionPrompt ? '권한 재확인 필요' : '접근 불가 (재지정 필요)';
    case 'unsupported':
      return '수동 백업·복원 지원';
    default:
      return '미지정';
  }
}

interface RestoreConfirmModalProps {
  candidate: PendingRestoreCandidate;
  isRestoring: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function RestoreConfirmModal({
  candidate,
  isRestoring,
  onCancel,
  onConfirm,
}: RestoreConfirmModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isRestoring) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isRestoring, onCancel]);

  const { summary } = candidate;

  return (
    <div
      className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="presentation"
      onClick={() => {
        if (!isRestoring) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="local-backup-restore-title"
        className="w-full max-w-md rounded-lg border border-[#c77efa] bg-[#130a22] text-[#f5e9ff] shadow-[0_0_32px_rgba(168,78,245,0.42)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#b085cd44] bg-[#1c0f32] px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-5 h-5 text-[#00ff9d] shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] font-mono tracking-widest text-[#9d80b3]">
                LOCAL BACKUP // RESTORE CONFIRM
              </div>
              <h2 id="local-backup-restore-title" className="text-sm font-bold text-[#f8e9ff] truncate">
                백업 데이터 복원 확인
              </h2>
            </div>
          </div>
          <button
            type="button"
            disabled={isRestoring}
            onClick={onCancel}
            aria-label="복원 확인 창 닫기"
            className="w-7 h-7 flex items-center justify-center rounded border border-[#c77efa66] bg-[#24133e] text-[#ecc8ff] hover:bg-[#3e2068] hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded border border-[#9b59d166] bg-[#1b1030] px-3.5 py-2.5 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#bca6d4]">선택한 파일</span>
              <strong className="font-mono text-[#00ff9d] truncate max-w-[230px]">
                {candidate.fileName}
              </strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#bca6d4]">백업 시각</span>
              <span className="font-mono text-[#e8d7fb]">{formatTimestamp(summary.exportedAt)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#bca6d4]">앱 버전 · 크기</span>
              <span className="font-mono text-[#d6bdf2]">
                v{summary.appVersion} · {formatBytes(summary.estimatedBytes)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded border border-[#b085cd33] bg-[#0c0617] px-3 py-2 flex justify-between">
              <span className="text-[#a58cb9]">아카이브 항목</span>
              <strong className="font-mono text-[#f5e9ff]">{summary.loreEntryCount}</strong>
            </div>
            <div className="rounded border border-[#b085cd33] bg-[#0c0617] px-3 py-2 flex justify-between">
              <span className="text-[#a58cb9]">캐릭터</span>
              <strong className="font-mono text-[#f5e9ff]">{summary.characterCount}</strong>
            </div>
            <div className="rounded border border-[#b085cd33] bg-[#0c0617] px-3 py-2 flex justify-between">
              <span className="text-[#a58cb9]">일정 · 다이어리</span>
              <strong className="font-mono text-[#f5e9ff]">{summary.diaryEntryCount}</strong>
            </div>
            <div className="rounded border border-[#b085cd33] bg-[#0c0617] px-3 py-2 flex justify-between">
              <span className="text-[#a58cb9]">이미지 · 미디어</span>
              <strong className="font-mono text-[#f5e9ff]">
                {summary.galleryImageCount + summary.idbMediaCount}
              </strong>
            </div>
            <div className="rounded border border-[#b085cd33] bg-[#0c0617] px-3 py-2 flex justify-between col-span-2">
              <span className="text-[#a58cb9]">설정 · 폴더 · 북마크 키</span>
              <strong className="font-mono text-[#f5e9ff]">
                {summary.localStorageKeyCount}개 (폴더 {summary.folderCount} · 북마크 {summary.bookmarkCount})
              </strong>
            </div>
          </div>

          <div className="rounded border border-[#f59e0b55] bg-[#24180b] px-3.5 py-2.5 text-xs leading-relaxed text-[#fde68a]">
            복원을 진행하면 현재 기기의 사용자 데이터가 선택한 백업 파일 내용으로 교체됩니다. 복원 중 오류가 발생하면 기존 데이터는 자동으로 보존됩니다.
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
              <Upload className="w-3.5 h-3.5" />
              {isRestoring ? '복원 중…' : '백업 복원 진행'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface LocalBackupSectionProps {
  active: boolean;
  onNotice?: (message: string) => void;
}

export function LocalBackupSection({ active, onNotice }: LocalBackupSectionProps) {
  const manager = getLocalBackupManager();
  const [state, setState] = useState<LocalBackupState>(() => manager.getState());

  useEffect(() => {
    return manager.subscribe((next) => setState(next));
  }, [manager]);

  useEffect(() => {
    if (state.lastNotice && onNotice) {
      onNotice(state.lastNotice);
    }
  }, [state.lastNotice, onNotice]);

  const hasTarget = Boolean(state.target?.configured);
  const isAccessLost = state.status === 'access-lost';
  const isSaving = state.status === 'saving';
  const pathText = state.target?.filePath || state.target?.fileName || '';

  return (
    <>
      <section
        data-settings-section="backup"
        data-active={active}
        className="cyber-settings-card"
      >
        <header>
          <HardDrive size={18} />
          <h3>로컬 백업 · 즉시 저장</h3>
          <small>LOCAL BACKUP</small>
        </header>

        <p>
          아카이브, 캐릭터, 이미지, 일정, 설정 등 사용자 데이터를 JSON 파일로 지정해 변경 시마다 자동 덮어쓰기하거나, 수동 백업 및 복원을 수행합니다. (인증 토큰 및 임시 캐시 제외)
        </p>

        <div className="cyber-settings-version-grid">
          <div className="cyber-settings-version-item">
            <span>자동 저장 파일</span>
            <strong title={pathText || '지정 안 됨'}>
              {state.target?.fileName || '지정 안 됨'}
            </strong>
          </div>
          <div className="cyber-settings-version-item">
            <span>동기화 상태</span>
            <strong>{getStatusLabel(state)}</strong>
          </div>
          <div className="cyber-settings-version-item">
            <span>저장 방식</span>
            <strong>{getBackupPlatformLabel(state.platform)}</strong>
          </div>
        </div>

        {hasTarget && (
          <div
            className="mb-2.5 rounded border border-[#b085cd33] bg-[#0e0917] px-2.5 py-2 text-[11px] text-[#cbb4da] space-y-1"
            aria-label="지정된 자동 백업 파일 정보"
          >
            {state.target?.filePath && (
              <div className="font-mono text-[10px] text-[#9d80b3] break-all">
                위치: {state.target.filePath}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#a58cb9]">
              <span>최근 저장: {formatTimestamp(state.lastSavedAt || state.target?.updatedAt)}</span>
              {state.lastBytesWritten !== null && (
                <span className="font-mono">{formatBytes(state.lastBytesWritten)}</span>
              )}
            </div>
          </div>
        )}

        {isAccessLost && (
          <div
            role="alert"
            className="mb-2.5 rounded border border-[#f59e0b88] bg-[#24180b] px-3 py-2 text-[11px] leading-relaxed text-[#fde68a] flex items-start gap-2"
          >
            <AlertTriangle size={15} className="shrink-0 mt-0.5 text-[#fbbf24]" />
            <div>
              <div className="font-bold">지정한 백업 파일에 접근할 수 없어요</div>
              <div>
                {state.lastError ||
                  '파일이 이동·삭제되었거나 접근 권한이 변경되었습니다. 아래 버튼으로 백업 파일을 다시 지정해 주세요.'}
              </div>
            </div>
          </div>
        )}

        <div className="cyber-settings-actions">
          {state.supportsAutoSave && (
            <>
              <button
                type="button"
                className="cyber-settings-primary"
                disabled={state.isBusy || isSaving}
                onClick={() => void manager.selectAndBindAutoSaveFile('create')}
              >
                <FolderOpen size={15} />
                {isAccessLost
                  ? '백업 파일 재지정'
                  : hasTarget
                  ? '자동 저장 파일 변경'
                  : '자동 저장 파일 지정'}
              </button>

              {isAccessLost && state.target?.needsPermissionPrompt ? (
                <button
                  type="button"
                  disabled={state.isBusy || isSaving}
                  onClick={() => void manager.requestWebPermissionAndSync()}
                >
                  <RefreshCw size={15} />
                  파일 접근 권한 다시 허용
                </button>
              ) : hasTarget && !isAccessLost ? (
                <button
                  type="button"
                  disabled={state.isBusy || isSaving}
                  onClick={() => void manager.flushAutoSaveNow(true)}
                >
                  <Save size={15} />
                  {isSaving ? '저장 중…' : '지금 즉시 저장'}
                </button>
              ) : state.platform === 'android-saf' ? (
                <button
                  type="button"
                  disabled={state.isBusy || isSaving}
                  onClick={() => void manager.selectAndBindAutoSaveFile('open')}
                >
                  <FolderOpen size={15} />
                  기존 JSON 파일 연결
                </button>
              ) : null}
            </>
          )}

          <button
            type="button"
            disabled={state.isBusy}
            onClick={() => void manager.performManualBackup()}
          >
            <Download size={15} />
            수동 백업 (1회 저장)
          </button>

          <button
            type="button"
            disabled={state.isBusy || state.isRestoring}
            onClick={() => void manager.pickAndValidateRestoreFile()}
          >
            <Upload size={15} />
            백업 파일 불러오기
          </button>

          {hasTarget && (
            <button
              type="button"
              disabled={state.isBusy || isSaving}
              onClick={() => void manager.clearAutoSaveFile()}
            >
              <Unlink size={15} />
              자동 저장 연결 해제
            </button>
          )}
        </div>

        {!state.supportsAutoSave && (
          <div className="cyber-settings-update-status" role="status">
            현재 브라우저 환경에서는 파일 자동 덮어쓰기가 제한되어 수동 백업과 불러오기만 사용할 수 있어요. Windows PC 앱 또는 Android APK에서 자동 저장 파일을 지정할 수 있습니다.
          </div>
        )}

        {state.lastNotice && !isAccessLost && (
          <div className="cyber-settings-update-status flex items-center gap-2" role="status">
            <CheckCircle2 size={14} className="shrink-0 text-[#00ff9d]" />
            <span>{state.lastNotice}</span>
          </div>
        )}

        {state.lastError && !isAccessLost && (
          <div
            role="alert"
            className="mt-2.5 rounded border border-[#f8717188] bg-[#2a1019] px-3 py-2 text-[11px] leading-relaxed text-[#fecaca]"
          >
            {state.lastError}
          </div>
        )}
      </section>

      {state.pendingRestore && (
        <RestoreConfirmModal
          candidate={state.pendingRestore}
          isRestoring={state.isRestoring}
          onCancel={() => manager.cancelPendingRestore()}
          onConfirm={() => void manager.confirmRestorePendingBackup()}
        />
      )}
    </>
  );
}
