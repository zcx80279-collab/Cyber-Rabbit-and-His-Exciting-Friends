import {useCallback, useEffect, useMemo, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  FolderTree,
  HardDrive,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  computeFolderStatsForPeriod,
  fetchDriveRecordFolderStats,
  formatStorageBytes,
  sortDriveFolderStats,
  type DriveStoragePeriodFilter,
  type DriveStorageSortDirection,
  type DriveStorageSortKey,
  type RawDriveRecordFolder,
} from '../utils/driveStorageStats';
import {SHARED_FOLDERS_CHANGED, readSharedFolders, type SharedFolders} from '../utils/sharedStorageConfig';
import {withGoogleDriveTokenRetry} from '../utils/googleDriveAuth';

interface DriveStorageManagerModalProps {
  account: string;
  isOpen: boolean;
  onClose: () => void;
}

function formatTargetTimestamp(iso?: string | null): string {
  if (!iso) return '없음';
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return iso;
  return new Date(time).toLocaleString('ko-KR');
}

export function DriveStorageManagerModal({account, isOpen, onClose}: DriveStorageManagerModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rawFolders, setRawFolders] = useState<RawDriveRecordFolder[]>([]);
  const [configuredFolders, setConfiguredFolders] = useState<SharedFolders>({});
  const [period, setPeriod] = useState<DriveStoragePeriodFilter>('all');
  const [sortKey, setSortKey] = useState<DriveStorageSortKey>('size');
  const [sortDir, setSortDir] = useState<DriveStorageSortDirection>('desc');
  const [expandedFolderId, setExpandedFolderId] = useState<string | null>(null);

  const loadData = useCallback(async (interactive = false) => {
    if (!account) return;
    setLoading(true);
    setError(null);
    try {
      const conf = await readSharedFolders(account);
      setConfiguredFolders(conf);

      const raw = await withGoogleDriveTokenRetry(
        {
          interactive,
          account,
        },
        async token => {
          return fetchDriveRecordFolderStats({
            token,
            account,
            configuredFolders: conf,
          });
        }
      );

      if (raw) {
        setRawFolders(raw);
      } else {
        setError('Google Drive 토큰을 확인할 수 없어요. 계정 연결을 확인해 주세요.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [account]);

  useEffect(() => {
    if (isOpen && account) {
      void loadData(false);
    }
  }, [isOpen, account, loadData]);

  // Listen to shared folders changes
  useEffect(() => {
    const handleChanged = () => {
      if (isOpen && account) {
        void loadData(false);
      }
    };
    window.addEventListener(SHARED_FOLDERS_CHANGED, handleChanged);
    return () => window.removeEventListener(SHARED_FOLDERS_CHANGED, handleChanged);
  }, [isOpen, account, loadData]);

  // Compute analytics
  const {stats, summary} = useMemo(() => {
    return computeFolderStatsForPeriod(rawFolders, configuredFolders, period);
  }, [rawFolders, configuredFolders, period]);

  const sortedStats = useMemo(() => {
    return sortDriveFolderStats(stats, sortKey, sortDir);
  }, [stats, sortKey, sortDir]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const maxFolderBytes = Math.max(1, ...stats.map(s => s.totalBytes));

  const modalContent = (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-3 sm:p-6 bg-[#08040f]/85 backdrop-blur-md animate-fadeIn"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="구글 드라이브 저장소 관리 및 통계"
        className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-xl border border-[#e5a2ff55] bg-[#11091c] shadow-[0_0_40px_rgba(229,162,255,0.2)] overflow-hidden font-mono text-xs text-[#f5e9ff]"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#b085cd33] bg-[#160e24] px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#80e5ee55] bg-[#0c2530] text-[#80e5ee]">
              <BarChart3 className="h-4 w-4" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] tracking-wider text-[#80e5ee]">STORAGE MATRIX // ANALYTICS</span>
                <span className="rounded bg-[#2c1740] px-1.5 py-0.5 text-[9px] text-[#e5a2ff]">Drive v3</span>
              </div>
              <h2 className="text-sm font-bold text-[#f7e6fe] sm:text-base">구글 드라이브 저장소 관리 및 통계</h2>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadData(true)}
              className="flex items-center gap-1.5 rounded border border-[#80e5ee44] bg-[#102834] px-3 py-1.5 text-xs text-[#80e5ee] transition-colors hover:bg-[#16384a] disabled:opacity-50"
              title="새로고침"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">새로고침</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#b085cd44] bg-[#1a102b] text-[#cbb4da] transition-colors hover:bg-[#2c1740] hover:text-[#f7e6fe]"
              title="닫기"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Subheader account banner */}
        <div className="bg-[#140d20] px-4 py-2 sm:px-6 border-b border-[#b085cd22] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#b39bc6]">
          <div className="flex items-center gap-2 truncate">
            <HardDrive className="h-3.5 w-3.5 text-[#e5a2ff] shrink-0" />
            <span className="truncate">연결된 계정: <strong className="text-[#f7e6fe]">{account}</strong></span>
          </div>
          <div>
            마지막 조회: <span className="text-[#80e5ee] font-medium">{formatTargetTimestamp(summary.lastQueriedAt)}</span>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {error && (
            <div className="rounded-lg border border-[#ff9bb566] bg-[#2a1324] p-3 text-xs text-[#ffdce6]">
              <p className="font-semibold mb-1">통계 불러오기 오류</p>
              <p className="opacity-90">{error}</p>
              <button
                type="button"
                onClick={() => void loadData(true)}
                className="mt-2 rounded bg-[#ff9bb533] px-3 py-1 text-xs text-[#ff9bb5] hover:bg-[#ff9bb555]"
              >
                다시 시도
              </button>
            </div>
          )}

          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-[#b085cd44] bg-[#140d20] p-3.5 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-24 h-24 bg-[#e5a2ff]/5 rounded-full blur-xl pointer-events-none" />
              <p className="text-[10px] text-[#b39bc6] tracking-wider uppercase mb-1">총 사용 용량</p>
              <p className="text-lg sm:text-xl font-bold text-[#f7e6fe]">{formatStorageBytes(summary.totalBytes)}</p>
              <p className="text-[10px] text-[#80e5ee] mt-1">선택 기간 파일 기준</p>
            </div>

            <div className="rounded-xl border border-[#b085cd44] bg-[#140d20] p-3.5 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-24 h-24 bg-[#80e5ee]/5 rounded-full blur-xl pointer-events-none" />
              <p className="text-[10px] text-[#b39bc6] tracking-wider uppercase mb-1">총 파일 개수</p>
              <p className="text-lg sm:text-xl font-bold text-[#80e5ee]">{summary.totalFileCount.toLocaleString()}개</p>
              <p className="text-[10px] text-[#b39bc6] mt-1">지정 폴더 내 파일</p>
            </div>

            <div className="rounded-xl border border-[#b085cd44] bg-[#140d20] p-3.5 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-24 h-24 bg-[#00ff9d]/5 rounded-full blur-xl pointer-events-none" />
              <p className="text-[10px] text-[#b39bc6] tracking-wider uppercase mb-1">기록 폴더 수</p>
              <p className="text-lg sm:text-xl font-bold text-[#00ff9d]">{summary.folderCount}개</p>
              <p className="text-[10px] text-[#b39bc6] mt-1">활성 폴더 {summary.activeFolderCount}개</p>
            </div>

            <div className="rounded-xl border border-[#b085cd44] bg-[#140d20] p-3.5 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-24 h-24 bg-[#e5a2ff]/5 rounded-full blur-xl pointer-events-none" />
              <p className="text-[10px] text-[#b39bc6] tracking-wider uppercase mb-1">조회 상태</p>
              <p className="text-xs sm:text-sm font-bold text-[#e5a2ff] truncate">
                {loading ? '집계 중...' : '실시간 동기화 완료'}
              </p>
              <p className="text-[10px] text-[#b39bc6] mt-1">Google Drive API v3</p>
            </div>
          </div>

          {/* Filter & Sort Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#b085cd33] bg-[#140d20] p-3">
            {/* Period Filter Tabs */}
            <div className="flex items-center gap-1 bg-[#0c0714] rounded-lg p-1 border border-[#b085cd22]">
              {(
                [
                  ['all', '전체 기록'],
                  ['7d', '최근 7일'],
                  ['30d', '최근 30일'],
                  ['90d', '최근 90일'],
                ] as Array<[DriveStoragePeriodFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPeriod(key)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    period === key
                      ? 'bg-[#e5a2ff] text-[#0c0714] font-semibold'
                      : 'text-[#cbb4da] hover:text-[#f7e6fe] hover:bg-[#1f1233]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Sort Controls */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[#9c84b2]">정렬:</span>
              <select
                value={sortKey}
                onChange={e => setSortKey(e.target.value as DriveStorageSortKey)}
                aria-label="저장소 통계 정렬 기준"
                className="rounded-lg border border-[#b085cd44] bg-[#0c0714] px-2.5 py-1 text-[11px] text-[#f7e6fe] focus:outline-none focus:border-[#e5a2ff]"
              >
                <option value="size">사용 용량순</option>
                <option value="fileCount">파일 개수순</option>
                <option value="lastViewedAt">마지막 조회순</option>
                <option value="name">폴더 이름순</option>
              </select>
              <button
                type="button"
                onClick={() => setSortDir(d => (d === 'desc' ? 'asc' : 'desc'))}
                className="rounded-lg border border-[#b085cd44] bg-[#0c0714] px-2.5 py-1 text-[11px] text-[#80e5ee] hover:bg-[#1a102b]"
                title="정렬 방향 전환"
              >
                {sortDir === 'desc' ? '내림차순 ▾' : '오름차순 ▴'}
              </button>
            </div>
          </div>

          {/* Folder List */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold tracking-wider text-[#80e5ee] uppercase">
              구글 드라이브 기록 폴더 통계 ({sortedStats.length}개)
            </h3>

            {loading && rawFolders.length === 0 ? (
              <div className="py-12 text-center text-[#9c84b2]">
                <RefreshCw className="mx-auto h-8 w-8 animate-spin text-[#80e5ee] mb-2" />
                <p>Google Drive 기록 폴더를 검사하고 사용 용량을 집계하고 있어요…</p>
              </div>
            ) : sortedStats.length === 0 ? (
              <div className="rounded-xl border border-[#b085cd33] bg-[#140d20] p-8 text-center text-[#9c84b2]">
                <FolderTree className="mx-auto h-8 w-8 text-[#b085cd55] mb-2" />
                <p>표시할 Google Drive 기록 폴더가 없어요.</p>
              </div>
            ) : (
              sortedStats.map(stat => {
                const isExpanded = expandedFolderId === stat.folderId;
                const percentage = Math.min(100, Math.round((stat.totalBytes / maxFolderBytes) * 100));

                return (
                  <div
                    key={stat.folderId}
                    className="rounded-xl border border-[#b085cd44] bg-[#140d20] p-4 transition-all hover:border-[#e5a2ff66]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="rounded border border-[#80e5ee44] bg-[#0c2530] px-2 py-0.5 text-[10px] text-[#80e5ee]">
                          {stat.categoryLabel}
                        </span>
                        <h4 className="text-sm font-bold text-[#f7e6fe] truncate">{stat.folderName}</h4>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <span className="text-sm font-bold text-[#00ff9d]">{formatStorageBytes(stat.totalBytes)}</span>
                          <span className="text-[10px] text-[#b39bc6] ml-2">({stat.fileCount}개 파일)</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setExpandedFolderId(isExpanded ? null : stat.folderId)}
                          className="flex items-center gap-1 rounded border border-[#b085cd44] bg-[#1a102b] px-2.5 py-1 text-[11px] text-[#e5a2ff] hover:bg-[#2c1740]"
                        >
                          <span>{isExpanded ? '접기' : '파일 목록'}</span>
                          {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>

                    {/* Neon Progress Bar */}
                    <div className="my-2 h-1.5 w-full overflow-hidden rounded-full bg-[#0c0714]">
                      <div
                        className="h-full bg-gradient-to-r from-[#80e5ee] to-[#00ff9d] transition-all duration-500"
                        style={{width: `${percentage}%`}}
                      />
                    </div>

                    {/* Metadata strip */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#9c84b2] mt-2">
                      <div className="flex items-center gap-3 truncate">
                        <span className="font-mono truncate">ID: {stat.folderId}</span>
                        {stat.totalFileCount !== stat.fileCount && (
                          <span className="text-[#b39bc6]">전체 파일 {stat.totalFileCount}개 중 기간 내 {stat.fileCount}개</span>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <span>마지막 조회: <strong className="text-[#80e5ee]">{formatTargetTimestamp(stat.lastViewedAt)}</strong></span>
                        {stat.lastModifiedAt && (
                          <span>최근 수정: <strong className="text-[#f7e6fe]">{formatTargetTimestamp(stat.lastModifiedAt)}</strong></span>
                        )}
                      </div>
                    </div>

                    {stat.error && (
                      <div className="mt-2 rounded bg-[#ff9bb522] p-2 text-[11px] text-[#ff9bb5]">
                        폴더 검사 중 오류: {stat.error}
                      </div>
                    )}

                    {/* Expandable File Detail Preview */}
                    {isExpanded && (
                      <div className="mt-3 border-t border-[#b085cd33] pt-3">
                        <h5 className="text-[11px] font-semibold text-[#80e5ee] mb-2">
                          폴더 내 파일 상세 내역 ({stat.files.length}개)
                        </h5>
                        {stat.files.length === 0 ? (
                          <p className="text-[11px] text-[#9c84b2] py-2">선택한 기간 내 파일이 없어요.</p>
                        ) : (
                          <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                            {stat.files.map(file => (
                              <div
                                key={file.id}
                                className="flex items-center justify-between rounded border border-[#b085cd22] bg-[#0c0714] px-3 py-1.5 text-[11px]"
                              >
                                <div className="flex items-center gap-2 truncate pr-2">
                                  <span className="text-[#e5a2ff] shrink-0">📄</span>
                                  <span className="text-[#f7e6fe] truncate">{file.name}</span>
                                </div>
                                <div className="flex items-center gap-3 shrink-0 text-[#b39bc6]">
                                  <span className="font-semibold text-[#00ff9d]">{formatStorageBytes(file.size || 0)}</span>
                                  <span>{formatTargetTimestamp(file.modifiedTime || file.createdTime)}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#b085cd33] bg-[#160e24] px-4 py-3 sm:px-6">
          <p className="text-[11px] text-[#9c84b2]">
            Google Drive 기록 폴더의 파일 용량 및 조회 이력을 안전하게 분석합니다.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#e5a2ff55] bg-[#2c1740] px-4 py-1.5 text-xs text-[#f7e6fe] transition-colors hover:bg-[#3d2059]"
          >
            확인
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
