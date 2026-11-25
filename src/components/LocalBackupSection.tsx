import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Download,
  FolderOpen,
  HardDrive,
  Loader2,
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
  type RestoreProgressStage,
  type RestoreProgressState,
} from '../utils/localBackupManager';
import { getBackupPlatformLabel } from '../utils/localBackupPlatform';
import { formatBytes } from '../utils/storageCleaner';
import { GoogleDriveBackupSection } from './GoogleDriveBackupSection';
import {
  readDiaryEntriesSync,
  refreshDiaryFromStorage,
  saveDiaryEntries,
  extractAndSanitizeDiaryEntries,
  sortDiaryEntries,
  type DiaryEntry,
} from '../utils/diaryStorage';
import { getProgramLinkManager } from '../utils/programLinkManager';

async function handleImportCalendarFile(file: File, onNotice?: (message: string) => void) {
  try {
    const text = await file.text();
    const raw = JSON.parse(text);
    const sanitized = extractAndSanitizeDiaryEntries(raw);
    if (sanitized.length === 0) {
      alert('선택한 파일에서 유효한 달력·일정 데이터를 찾을 수 없어요.');
      return;
    }
    const existing = readDiaryEntriesSync();
    const map = new Map<string, DiaryEntry>();
    for (const item of existing) map.set(item.id, item);
    for (const item of sanitized) {
      map.set(item.id, item);
    }
    const merged = sortDiaryEntries(Array.from(map.values()));
    await saveDiaryEntries(merged);
    const msg = `달력 저장 파일 불러오기 성공: ${sanitized.length}개의 일정·다이어리를 반영하고 갱신했어요.`;
    if (onNotice) onNotice(msg);
    else alert(msg);
  } catch (err: any) {
    alert(`달력 저장 파일을 읽는 중 오류가 발생했어요: ${err?.message || err}`);
  }
}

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
  candidate: PendingRestoreCandidate | null;
  progress: RestoreProgressState | null;
  isRestoring: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

type RestoreStepStatus = 'pending' | 'active' | 'done';

const RESTORE_STEP_ITEMS: Array<{ id: 'read' | 'parse' | 'apply'; label: string }> = [
  { id: 'read', label: '1. 파일 읽기' },
  { id: 'parse', label: '2. JSON 파싱' },
  { id: 'apply', label: '3. 데이터 반영' },
];

function getRestoreStepStatus(
  stepId: 'read' | 'parse' | 'apply',
  stage: RestoreProgressStage,
  percent: number
): RestoreStepStatus {
  if (stepId === 'read') {
    return stage === 'picking' || stage === 'reading' ? 'active' : 'done';
  }
  if (stepId === 'parse') {
    if (stage === 'picking' || stage === 'reading') return 'pending';
    if (stage === 'parsing') return 'active';
    return 'done';
  }
  if (stage === 'applying') {
    return percent >= 100 ? 'done' : 'active';
  }
  return 'pending';
}

function getRestoreStageHeadline(stage: RestoreProgressStage): string {
  switch (stage) {
    case 'picking':
      return '1단계 · 파일 선택 및 읽기 대기';
    case 'reading':
      return '1단계 · 백업 파일 읽기';
    case 'parsing':
      return '2단계 · JSON 파싱 및 무결성 검증';
    case 'ready':
      return '검증 완료 · 복원 승인 대기';
    case 'applying':
      return '3단계 · OS 저장소 데이터 반영';
  }
}

function RestoreConfirmModal({
  candidate,
  progress,
  isRestoring,
  onCancel,
  onConfirm,
}: RestoreConfirmModalProps) {
  const effectiveProgress: RestoreProgressState = progress ?? {
    stage: isRestoring ? 'applying' : candidate ? 'ready' : 'reading',
    percent: isRestoring ? 75 : candidate ? 67 : 10,
    detail: isRestoring
      ? 'OS 저장소에 데이터를 반영하고 있어요…'
      : candidate
      ? '파일 읽기 및 JSON 파싱이 완료되었어요. 복원 진행 여부를 확인해 주세요.'
      : '백업 파일을 준비하고 있어요…',
    fileName: candidate?.fileName,
  };

  const canCancel = isRestoring
    ? false
    : candidate !== null || effectiveProgress.stage === 'picking';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && canCancel) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canCancel, onCancel]);

  const clampedPercent = Math.max(0, Math.min(100, Math.round(effectiveProgress.percent)));
  const headerSubtitle = !candidate
    ? 'LOCAL BACKUP // RESTORE PROGRESS'
    : isRestoring
    ? 'LOCAL BACKUP // RESTORING DATA'
    : 'LOCAL BACKUP // RESTORE CONFIRM';
  const headerTitle = !candidate
    ? '백업 파일 불러오는 중'
    : isRestoring
    ? '백업 데이터 복원 중'
    : '백업 데이터 복원 확인';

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
        aria-labelledby="local-backup-restore-title"
        className="w-full max-w-md rounded-lg border border-[#c77efa] bg-[#130a22] text-[#f5e9ff] shadow-[0_0_32px_rgba(168,78,245,0.42)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#b085cd44] bg-[#1c0f32] px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-5 h-5 text-[#00ff9d] shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] font-mono tracking-widest text-[#9d80b3]">
                {headerSubtitle}
              </div>
              <h2 id="local-backup-restore-title" className="text-sm font-bold text-[#f8e9ff] truncate">
                {headerTitle}
              </h2>
            </div>
          </div>
          <button
            type="button"
            disabled={!canCancel}
            onClick={onCancel}
            aria-label="복원 확인 창 닫기"
            className="w-7 h-7 flex items-center justify-center rounded border border-[#c77efa66] bg-[#24133e] text-[#ecc8ff] hover:bg-[#3e2068] hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* 3-stage visual progress bar */}
          <div className="rounded border border-[#9b59d166] bg-[#0e071a] px-3.5 py-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#ecd9ff]">
                {getRestoreStageHeadline(effectiveProgress.stage)}
              </span>
              <span className="font-mono font-bold text-[#00ff9d]">
                {clampedPercent}%
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="백업 복원 진행률"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={clampedPercent}
              className="h-2.5 w-full overflow-hidden rounded-full border border-[#b085cd44] bg-[#07030f]"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#9b59d1] via-[#c77efa] to-[#00ff9d] transition-[width] duration-200 ease-out"
                style={{ width: `${Math.max(4, clampedPercent)}%` }}
              />
            </div>

            <div className="grid grid-cols-3 gap-1.5 pt-0.5">
              {RESTORE_STEP_ITEMS.map((step) => {
                const status = getRestoreStepStatus(
                  step.id,
                  effectiveProgress.stage,
                  clampedPercent
                );
                return (
                  <div
                    key={step.id}
                    data-restore-step={step.id}
                    data-step-status={status}
                    className={`flex items-center justify-center gap-1 rounded border px-1.5 py-1.5 text-[11px] font-medium transition-colors ${
                      status === 'done'
                        ? 'border-[#00ff9d66] bg-[#09241b] text-[#00ff9d]'
                        : status === 'active'
                        ? 'border-[#c77efa] bg-[#261442] text-[#f8e9ff] shadow-[0_0_10px_rgba(199,126,250,0.28)]'
                        : 'border-[#b085cd33] bg-[#120a21] text-[#8d73a6]'
                    }`}
                  >
                    {status === 'done' ? (
                      <CheckCircle2 className="w-3 h-3 shrink-0 text-[#00ff9d]" />
                    ) : status === 'active' ? (
                      <Loader2 className="w-3 h-3 shrink-0 animate-spin text-[#c77efa]" />
                    ) : null}
                    <span className="truncate">{step.label}</span>
                  </div>
                );
              })}
            </div>

            <div className="text-[11px] leading-snug text-[#cbb4da]" role="status">
              {effectiveProgress.fileName && !candidate && (
                <span className="block font-mono text-[10px] text-[#00ff9d] truncate mb-0.5">
                  {effectiveProgress.fileName}
                </span>
              )}
              {effectiveProgress.detail}
            </div>
          </div>

          {candidate ? (
            <>
              <div className="rounded border border-[#9b59d166] bg-[#1b1030] px-3.5 py-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#bca6d4]">선택한 파일</span>
                  <strong className="font-mono text-[#00ff9d] truncate max-w-[230px]">
                    {candidate.fileName}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#bca6d4]">백업 시각</span>
                  <span className="font-mono text-[#e8d7fb]">
                    {formatTimestamp(candidate.summary.exportedAt)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#bca6d4]">앱 버전 · 크기</span>
                  <span className="font-mono text-[#d6bdf2]">
                    v{candidate.summary.appVersion} · {formatBytes(candidate.summary.estimatedBytes)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded border border-[#b085cd33] bg-[#0c0617] px-3 py-2 flex justify-between">
                  <span className="text-[#a58cb9]">아카이브 항목</span>
                  <strong className="font-mono text-[#f5e9ff]">{candidate.summary.loreEntryCount}</strong>
                </div>
                <div className="rounded border border-[#b085cd33] bg-[#0c0617] px-3 py-2 flex justify-between">
                  <span className="text-[#a58cb9]">캐릭터</span>
                  <strong className="font-mono text-[#f5e9ff]">{candidate.summary.characterCount}</strong>
                </div>
                <div className="rounded border border-[#b085cd33] bg-[#0c0617] px-3 py-2 flex justify-between">
                  <span className="text-[#a58cb9]">일정 · 다이어리</span>
                  <strong className="font-mono text-[#f5e9ff]">{candidate.summary.diaryEntryCount}</strong>
                </div>
                <div className="rounded border border-[#b085cd33] bg-[#0c0617] px-3 py-2 flex justify-between">
                  <span className="text-[#a58cb9]">이미지 · 미디어</span>
                  <strong className="font-mono text-[#f5e9ff]">
                    {candidate.summary.galleryImageCount + candidate.summary.idbMediaCount}
                  </strong>
                </div>
                <div className="rounded border border-[#b085cd33] bg-[#0c0617] px-3 py-2 flex justify-between col-span-2">
                  <span className="text-[#a58cb9]">설정 · 폴더 · 북마크 키</span>
                  <strong className="font-mono text-[#f5e9ff]">
                    {candidate.summary.localStorageKeyCount}개 (폴더 {candidate.summary.folderCount} · 북마크 {candidate.summary.bookmarkCount})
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
            </>
          ) : (
            <div className="space-y-3">
              <div className="rounded border border-[#b085cd33] bg-[#1b1030] px-3.5 py-2.5 text-xs leading-relaxed text-[#cbb4da]">
                용량이 큰 백업 파일(이미지·아카이브 포함)은 앱이 멈추지 않도록 단계별로 안전하게 읽고 검증합니다. 오류가 발생하면 기존 데이터는 그대로 유지됩니다.
              </div>
              {canCancel && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onCancel}
                    className="px-4 py-2 rounded border border-[#8a58ac] bg-[#241338] text-xs font-medium text-[#e9d7fb] hover:bg-[#351b52] cursor-pointer"
                  >
                    취소
                  </button>
                </div>
              )}
            </div>
          )}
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

  const calendarFileInputRef = useRef<HTMLInputElement>(null);
  const [refreshingCalendar, setRefreshingCalendar] = useState(false);
  const [calendarRefreshNotice, setCalendarRefreshNotice] = useState<string | null>(null);

  const handleRefreshConvenienceCalendar = async () => {
    if (refreshingCalendar) return;
    setRefreshingCalendar(true);
    setCalendarRefreshNotice(null);
    try {
      const linkManager = getProgramLinkManager();
      const diaryTarget = linkManager.getFeatureTargetConnection('diary.calendar.read');
      if (diaryTarget) {
        const linkedResult = await linkManager.fetchConnectedDiaryCalendarData();
        if (linkedResult.ok) {
          setCalendarRefreshNotice(linkedResult.message);
          onNotice?.(linkedResult.message);
          return;
        }
      }
      const entries = await refreshDiaryFromStorage();
      const msg =
        entries.length > 0
          ? `다이어리의 최신 일정 데이터 ${entries.length}건을 불러와 편의성 달력에 반영했어요.`
          : '다이어리에 등록된 일정 데이터가 없어 최신 상태로 갱신했어요.';
      setCalendarRefreshNotice(msg);
      onNotice?.(msg);
    } catch (err: any) {
      const errMsg = `편의성 달력 데이터를 불러오는 중 오류가 발생했어요: ${err?.message || err}`;
      setCalendarRefreshNotice(errMsg);
      onNotice?.(errMsg);
    } finally {
      setRefreshingCalendar(false);
    }
  };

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
            {state.busyAction === 'restore-read' ? '불러오는 중…' : '백업 파일 불러오기'}
          </button>

          <button
            type="button"
            disabled={state.isBusy || state.isRestoring}
            onClick={() => calendarFileInputRef.current?.click()}
          >
            <Calendar size={15} />
            달력 저장 파일 불러오기
          </button>
          <button
            type="button"
            disabled={state.isBusy || state.isRestoring || refreshingCalendar}
            aria-busy={refreshingCalendar}
            onClick={() => void handleRefreshConvenienceCalendar()}
          >
            <RefreshCw size={15} className={refreshingCalendar ? 'animate-spin' : ''} />
            {refreshingCalendar ? '달력 데이터 갱신 중…' : '편의성 달력 데이터 불러오기 (갱신)'}
          </button>
          <input
            ref={calendarFileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                void handleImportCalendarFile(file, onNotice);
              }
              e.target.value = '';
            }}
          />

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

        {(state.busyAction === 'restore-read' || state.busyAction === 'restoring') && (
          <div className="cyber-settings-update-status" role="status">
            {state.busyAction === 'restore-read'
              ? '선택한 백업 파일을 읽고 데이터 유효성을 검증하고 있어요…'
              : '검증된 백업 데이터를 OS 저장소에 복원하고 있어요…'}
          </div>
        )}

        {state.lastNotice && !isAccessLost && (
          <div className="cyber-settings-update-status flex items-center gap-2" role="status">
            <CheckCircle2 size={14} className="shrink-0 text-[#00ff9d]" />
            <span>{state.lastNotice}</span>
          </div>
        )}

        {calendarRefreshNotice && (
          <div className="cyber-settings-update-status flex items-center gap-2" role="status">
            <CheckCircle2 size={14} className="shrink-0 text-[#00ff9d]" />
            <span>{calendarRefreshNotice}</span>
          </div>
        )}

        {state.lastError && (!isAccessLost || state.lastError !== state.target?.error) && (
          <div
            role="alert"
            className="mt-2.5 rounded border border-[#f8717188] bg-[#2a1019] px-3 py-2 text-[11px] leading-relaxed text-[#fecaca]"
          >
            {state.lastError}
          </div>
        )}

        <GoogleDriveBackupSection onNotice={onNotice} />
      </section>

      {(state.pendingRestore || state.restoreProgress) && (
        <RestoreConfirmModal
          candidate={state.pendingRestore}
          progress={state.restoreProgress}
          isRestoring={state.isRestoring}
          onCancel={() => manager.cancelPendingRestore()}
          onConfirm={() => void manager.confirmRestorePendingBackup()}
        />
      )}
    </>
  );
}
