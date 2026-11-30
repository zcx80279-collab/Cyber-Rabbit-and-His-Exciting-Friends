import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  Cloud,
  CloudOff,
  Database,
  FolderSync,
  HardDrive,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  X,
  Zap,
} from 'lucide-react';
import { DriveStorageManagerModal } from './DriveStorageManagerModal';
import { getGoogleAuthManager } from '../utils/googleAuthManager';
import { getGoogleDriveBackupManager } from '../utils/googleDriveBackupManager';
import { SHARED_FOLDERS_CHANGED } from '../utils/sharedStorageConfig';
import {
  formatBytes,
  formatMegabytes,
  runAutoMemoryOptimization,
  setAutoMemoryOptimizationEnabled,
} from '../utils/storageCleaner';
import {
  collectStorageSummarySnapshot,
  formatDriveBackupIntervalLabel,
  type StorageSummarySnapshot,
} from '../utils/storageSummary';

interface StorageSummaryOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSettingsSection: (section: 'google' | 'shared' | 'backup') => void;
}

function formatBackupTimestamp(isoOrFormatted: string | null): string {
  if (!isoOrFormatted) return '기록 없음';
  const parsed = Date.parse(isoOrFormatted);
  if (Number.isFinite(parsed)) {
    return new Date(parsed).toLocaleString('ko-KR');
  }
  return isoOrFormatted;
}

export function StorageSummaryOverlay({
  isOpen,
  onClose,
  onOpenSettingsSection,
}: StorageSummaryOverlayProps) {
  const [snapshot, setSnapshot] = useState<StorageSummarySnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [optimizing, setOptimizing] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [driveModalOpen, setDriveModalOpen] = useState(false);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await collectStorageSummarySnapshot();
      setSnapshot(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : '저장소 요약 정보를 불러오지 못했어요.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setDriveModalOpen(false);
      return;
    }
    void loadSnapshot();
  }, [isOpen, loadSnapshot]);

  useEffect(() => {
    if (!isOpen) return;
    const refresh = () => {
      void loadSnapshot();
    };
    const authUnsub = getGoogleAuthManager().subscribe(() => {
      void loadSnapshot();
    });
    const backupUnsub = getGoogleDriveBackupManager().subscribe(() => {
      void loadSnapshot();
    });
    window.addEventListener('omnis-memory-cleaned', refresh);
    window.addEventListener(SHARED_FOLDERS_CHANGED, refresh);
    return () => {
      authUnsub();
      backupUnsub();
      window.removeEventListener('omnis-memory-cleaned', refresh);
      window.removeEventListener(SHARED_FOLDERS_CHANGED, refresh);
    };
  }, [isOpen, loadSnapshot]);

  useEffect(() => {
    if (!isOpen || driveModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, driveModalOpen, onClose]);

  if (!isOpen) return null;

  const handleOptimizeNow = async () => {
    if (optimizing) return;
    setOptimizing(true);
    try {
      await runAutoMemoryOptimization({ automatic: false });
      await loadSnapshot();
    } finally {
      setOptimizing(false);
    }
  };

  const handleToggleAutoOptimization = () => {
    if (!snapshot) return;
    const next = !snapshot.autoOptimizationEnabled;
    setAutoMemoryOptimizationEnabled(next);
    setSnapshot((prev) => (prev ? { ...prev, autoOptimizationEnabled: next } : prev));
  };

  const handleBackupNow = async () => {
    if (backingUp) return;
    setBackingUp(true);
    try {
      await getGoogleDriveBackupManager().performManualBackup();
      await loadSnapshot();
    } finally {
      setBackingUp(false);
    }
  };

  const drive = snapshot?.googleDrive;
  const authLabel =
    drive?.authStatus === 'connected'
      ? 'Google Drive 연결됨'
      : drive?.authStatus === 'reauth-needed'
      ? '재인증 필요'
      : '연결 안 됨';
  const authTone =
    drive?.authStatus === 'connected'
      ? 'text-[#00ff9d]'
      : drive?.authStatus === 'reauth-needed'
      ? 'text-amber-300'
      : 'text-rose-300';

  const sharedSync = drive?.sharedArchive;
  const sharedStatusText = !drive?.accountEmail
    ? 'Google 계정 미연결'
    : !sharedSync?.osFolderId
    ? '공동 폴더 미지정'
    : sharedSync.hasPendingUpload
    ? `업로드 대기 (r${sharedSync.revision})`
    : sharedSync.revision > sharedSync.syncedRevision
    ? `동기화 진행 중 (r${sharedSync.syncedRevision}/r${sharedSync.revision})`
    : `최신 동기화 완료 (r${sharedSync.revision})`;

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="데이터 저장소 요약 오버레이"
      onClick={onClose}
      className="fixed inset-0 z-[95] flex items-center justify-center p-3 sm:p-6 bg-[#05080d]/85 backdrop-blur-md animate-fadeIn"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-xl border border-[#00ff9d]/55 bg-[#071310] shadow-[0_0_45px_rgba(0,255,157,0.22)] overflow-hidden font-mono text-xs text-emerald-100"
      >
        {/* Header */}
        <header className="flex items-center justify-between gap-3 border-b border-[#00ff9d]/25 bg-[#0a1c17] px-4 py-3 sm:px-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#00f3ff]/50 bg-[#08252d] text-[#00f3ff] shrink-0">
              <Database className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[10px] tracking-wider text-[#00f3ff] uppercase truncate">
                LOCAL INDEXEDDB // GOOGLE DRIVE SYNC
              </div>
              <h2 className="text-sm sm:text-base font-bold text-[#00ff9d] truncate">
                데이터 저장소 요약
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadSnapshot()}
              className="flex items-center gap-1.5 rounded-lg border border-[#00f3ff]/45 bg-[#0b232a] px-3 py-1.5 text-xs font-bold text-[#00f3ff] hover:bg-[#10343e] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">새로고침</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="저장소 요약 닫기"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#00ff9d]/40 bg-[#0d221b] text-emerald-300 hover:bg-[#133328] hover:text-white transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {error && (
            <div className="rounded-lg border border-rose-500/60 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* Top 4-Card KPI Strip */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg border border-[#00ff9d]/30 bg-[#091813] p-3.5">
              <div className="flex items-center justify-between text-[11px] text-emerald-300/80">
                <span>로컬 브라우저 저장소</span>
                <HardDrive className="h-3.5 w-3.5 text-[#00ff9d]" />
              </div>
              <div className="mt-1.5 text-lg font-extrabold text-[#00ff9d] tabular-nums">
                {snapshot ? snapshot.localTotalMbFormatted : '측정 중...'}
              </div>
              <div className="mt-1 text-[10px] text-emerald-300/70 tabular-nums truncate">
                {snapshot?.browserQuota.supported && snapshot.browserQuota.usagePercent !== null
                  ? `브라우저 전체 ${snapshot.browserQuota.usageMbFormatted} · 할당량 ${snapshot.browserQuota.usagePercent}%`
                  : `IndexedDB + localStorage (${snapshot ? formatBytes(snapshot.localTotalBytes) : '-'})`}
              </div>
            </div>

            <div className="rounded-lg border border-[#00f3ff]/30 bg-[#08171c] p-3.5">
              <div className="flex items-center justify-between text-[11px] text-cyan-200/80">
                <span>정리 가능 캐시</span>
                <Zap className="h-3.5 w-3.5 text-[#00f3ff]" />
              </div>
              <div className="mt-1.5 text-lg font-extrabold text-[#00f3ff] tabular-nums">
                {snapshot ? snapshot.reclaimableMbFormatted : '0.00 MB'}
              </div>
              <div className="mt-1 text-[10px] text-cyan-200/70 tabular-nums truncate">
                {snapshot
                  ? `임시 ${snapshot.imageStats.tempCacheCount + snapshot.localStorageReport.cleanupCandidatesCount}건 · 중복 미디어 ${snapshot.imageStats.duplicateCount}건`
                  : '임시·중복 캐시 스캔 중'}
              </div>
            </div>

            <div className="rounded-lg border border-[#e5a2ff]/30 bg-[#120c1c] p-3.5">
              <div className="flex items-center justify-between text-[11px] text-purple-200/80">
                <span>Google Drive 복구 백업</span>
                {drive?.authStatus === 'connected' ? (
                  <Cloud className="h-3.5 w-3.5 text-[#00ff9d]" />
                ) : (
                  <CloudOff className="h-3.5 w-3.5 text-rose-300" />
                )}
              </div>
              <div className={`mt-1.5 text-sm font-extrabold truncate ${authTone}`}>
                {authLabel}
              </div>
              <div className="mt-1 text-[10px] text-purple-200/70 truncate">
                {drive?.lastBackupFormatted
                  ? `최근: ${drive.lastBackupFormatted}`
                  : formatBackupTimestamp(drive?.lastBackupAt ?? null)}
              </div>
            </div>

            <div className="rounded-lg border border-emerald-500/30 bg-[#091813] p-3.5">
              <div className="flex items-center justify-between text-[11px] text-emerald-300/80">
                <span>공동 저장소 · 연동 상태</span>
                <FolderSync className="h-3.5 w-3.5 text-[#00ff9d]" />
              </div>
              <div className="mt-1.5 text-sm font-extrabold text-emerald-100 truncate">
                {sharedStatusText}
              </div>
              <div className="mt-1 text-[10px] text-emerald-300/70 truncate">
                {sharedSync?.osFolderName
                  ? `OS 폴더: ${sharedSync.osFolderName}`
                  : `연결 슬롯 ${drive?.programLink.linkedSlotsCount ?? 0}개 · 등록 ${drive?.programLink.registeredCount ?? 0}개`}
              </div>
            </div>
          </section>

          {/* 2-Column Breakdown */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Left: IndexedDB & Local Cache */}
            <div className="rounded-xl border border-[#00ff9d]/30 bg-[#071611] p-4 flex flex-col justify-between gap-3">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#00ff9d]/20">
                  <h3 className="text-xs font-bold text-[#00ff9d] flex items-center gap-2">
                    <Database className="h-3.5 w-3.5" />
                    <span>로컬 브라우저 저장소 (IndexedDB & Cache)</span>
                  </h3>
                  <span className="text-[10px] text-emerald-300/75 tabular-nums">
                    {snapshot ? `${snapshot.indexedDbStores.length}개 DB` : ''}
                  </span>
                </div>

                {/* Browser Storage Quota Progress */}
                {snapshot?.browserQuota.supported && snapshot.browserQuota.usagePercent !== null && (
                  <div className="rounded-lg border border-emerald-500/20 bg-[#05100c] p-2.5">
                    <div className="flex items-center justify-between text-[10px] text-emerald-300/80 mb-1.5 tabular-nums">
                      <span>브라우저 스토리지 할당량 사용률</span>
                      <span>
                        {snapshot.browserQuota.usageMbFormatted} / {snapshot.browserQuota.quotaMbFormatted} ({snapshot.browserQuota.usagePercent}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-emerald-950 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#00ff9d] to-[#00f3ff] transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.max(2, snapshot.browserQuota.usagePercent))}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* IndexedDB Store Rows */}
                <div className="space-y-2">
                  {(snapshot?.indexedDbStores ?? []).map((store) => (
                    <div
                      key={store.id}
                      className="rounded-lg border border-emerald-500/20 bg-[#0a1d17]/90 px-3 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-emerald-100 truncate">
                          {store.name}
                        </div>
                        <div className="text-[10px] text-emerald-300/75 truncate">
                          {store.description}
                        </div>
                        <div className="text-[10px] text-[#00f3ff]/85 mt-0.5 truncate tabular-nums">
                          {store.details.join(' · ')}
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-xs font-extrabold text-[#00ff9d]">
                          {store.sizeMbFormatted}
                        </div>
                        <div className="text-[10px] text-emerald-400/70">
                          {store.sizeFormatted}
                        </div>
                      </div>
                    </div>
                  ))}

                  {/* localStorage Row */}
                  {snapshot && (
                    <div className="rounded-lg border border-emerald-500/20 bg-[#0a1d17]/90 px-3 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-emerald-100">localStorage 캐시</div>
                        <div className="text-[10px] text-emerald-300/75 truncate">
                          설정 · 작업 로그 · 임시 미리보기 캐시
                        </div>
                        <div className="text-[10px] text-[#00f3ff]/85 mt-0.5 tabular-nums truncate">
                          항목 {snapshot.localStorageReport.itemCount}개 · 정리 후보 {snapshot.localStorageReport.cleanupCandidatesCount}건
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-xs font-extrabold text-[#00ff9d]">
                          {formatMegabytes(snapshot.localStorageReport.totalBytes)}
                        </div>
                        <div className="text-[10px] text-emerald-400/70">
                          한도 {snapshot.localStorageReport.usagePercentage}%
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Local Cleanup Footer Controls */}
              <div className="pt-3 border-t border-[#00ff9d]/20 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleToggleAutoOptimization}
                  className="flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-[#05100c] px-2.5 py-1.5 text-[11px] font-bold text-emerald-200 hover:border-[#00f3ff] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#00f3ff]" />
                  <span>
                    자동 최적화 알림: {snapshot?.autoOptimizationEnabled ? '켜짐' : '꺼짐'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={optimizing}
                  onClick={() => void handleOptimizeNow()}
                  className="flex items-center gap-1.5 rounded-lg bg-[#00ff9d] px-3.5 py-1.5 text-xs font-extrabold text-black hover:bg-emerald-300 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Zap className={`h-3.5 w-3.5 ${optimizing ? 'animate-pulse' : ''}`} />
                  <span>
                    {optimizing
                      ? '정리 중...'
                      : `임시·중복 캐시 정리 (${snapshot?.reclaimableMbFormatted ?? '0.00 MB'})`}
                  </span>
                </button>
              </div>
            </div>

            {/* Right: Google Drive Sync & Backup */}
            <div className="rounded-xl border border-[#e5a2ff]/30 bg-[#100a19] p-4 flex flex-col justify-between gap-3">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#e5a2ff]/20">
                  <h3 className="text-xs font-bold text-[#e5a2ff] flex items-center gap-2">
                    <Cloud className="h-3.5 w-3.5" />
                    <span>Google Drive 동기화 & 백업 상태</span>
                  </h3>
                  <span className={`text-[10px] font-bold ${authTone}`}>{authLabel}</span>
                </div>

                {/* Account Card */}
                <div className="rounded-lg border border-[#e5a2ff]/20 bg-[#160f22] px-3 py-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] text-purple-300/75">연결된 Google 계정</span>
                    <span className="text-[10px] text-[#80e5ee] flex items-center gap-1">
                      <ShieldCheck className="h-3 w-3" />
                      {drive?.driveAccessVerified ? 'Drive 권한 확인됨' : 'Drive 권한 대기'}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-purple-100 truncate">
                    {drive?.accountEmail
                      ? `${drive.accountDisplayName ? `${drive.accountDisplayName} · ` : ''}${drive.accountEmail}`
                      : '로그인된 Google 계정이 없습니다'}
                  </div>
                </div>

                {/* Recovery Backup Status */}
                <div className="rounded-lg border border-[#e5a2ff]/20 bg-[#160f22] px-3 py-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-purple-100">OS 전체 복구 백업</span>
                    <span className="text-[10px] text-[#00ff9d]">
                      {drive?.autoBackupEnabled
                        ? formatDriveBackupIntervalLabel(drive.autoBackupInterval)
                        : '수동 백업 모드'}
                    </span>
                  </div>
                  <div className="text-[10px] text-purple-200/75 truncate">
                    폴더: {drive?.backupFolderName || 'CyberDiary Backups'} · 보관 파일 {drive?.backupFileCount ?? 0}개
                  </div>
                  <div className="text-[10px] text-[#80e5ee] tabular-nums truncate">
                    마지막 백업: {drive?.lastBackupFormatted || formatBackupTimestamp(drive?.lastBackupAt ?? null)}
                    {drive?.lastBackupSizeBytes ? ` · ${formatMegabytes(drive.lastBackupSizeBytes)}` : ''}
                  </div>
                </div>

                {/* Shared Archive & Program Link Status */}
                <div className="rounded-lg border border-[#e5a2ff]/20 bg-[#160f22] px-3 py-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-purple-100">공동 저장소 · 기기 연동 V2</span>
                    <span className="text-[10px] text-[#00f3ff] tabular-nums">
                      {drive?.programLink.currentProgramCode
                        ? `OS 고유번호 ${drive.programLink.currentProgramCode}`
                        : 'OS 미등록'}
                    </span>
                  </div>
                  <div className="text-[10px] text-purple-200/75 truncate">
                    공동 상태: {sharedStatusText}
                  </div>
                  <div className="text-[10px] text-purple-300/70 truncate">
                    {sharedSync && sharedSync.configuredTargets.length > 0
                      ? sharedSync.configuredTargets
                          .map((t) => `${t.label}(${t.targetName})`)
                          .join(' · ')
                      : '지정된 공동 저장 위치가 없습니다.'}
                  </div>
                </div>

                {drive?.lastError && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-950/35 px-3 py-2 text-[10px] text-amber-200 break-words">
                    최근 동기화 참고: {drive.lastError}
                  </div>
                )}
              </div>

              {/* Drive Action Buttons */}
              <div className="pt-3 border-t border-[#e5a2ff]/20 flex flex-wrap items-center justify-end gap-2">
                {drive?.accountEmail && (
                  <button
                    type="button"
                    onClick={() => setDriveModalOpen(true)}
                    className="flex items-center gap-1.5 rounded-lg border border-[#80e5ee]/50 bg-[#0d242e] px-3 py-1.5 text-xs font-bold text-[#80e5ee] hover:bg-[#133645] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                    <span>Drive 상세 통계</span>
                  </button>
                )}
                {drive?.accountEmail && drive.authStatus === 'connected' && (
                  <button
                    type="button"
                    disabled={backingUp}
                    onClick={() => void handleBackupNow()}
                    className="flex items-center gap-1.5 rounded-lg border border-[#00ff9d]/55 bg-[#0b271e] px-3 py-1.5 text-xs font-bold text-[#00ff9d] hover:bg-[#123d2f] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <UploadCloud className={`h-3.5 w-3.5 ${backingUp ? 'animate-pulse' : ''}`} />
                    <span>{backingUp ? '백업 중...' : '지금 Drive 백업'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSettingsSection(drive?.accountEmail ? 'shared' : 'google');
                  }}
                  className="flex items-center gap-1.5 rounded-lg border border-[#e5a2ff]/55 bg-[#261438] px-3 py-1.5 text-xs font-bold text-[#f5d5ff] hover:bg-[#351c4e] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Settings className="h-3.5 w-3.5" />
                  <span>{drive?.accountEmail ? '공동 저장소 설정' : 'Google 계정 연결'}</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>

      {drive?.accountEmail && (
        <DriveStorageManagerModal
          account={drive.accountEmail}
          isOpen={driveModalOpen}
          onClose={() => setDriveModalOpen(false)}
        />
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
