import React, { useEffect, useState } from 'react';
import {
  CleanupResult,
  DeepCleanOptions,
  StorageUsageReport,
  getStorageUsageReport,
  runAutoStorageCleanup,
  runDeepStorageCleanup,
} from '../utils/storageCleaner';
import { HardDrive, RefreshCw, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';

export interface StorageCleanerControlProps {
  onCleaned?: (result: CleanupResult) => void;
}

export const StorageCleanerControl: React.FC<StorageCleanerControlProps> = ({ onCleaned }) => {
  const [report, setReport] = useState<StorageUsageReport>(() => getStorageUsageReport());
  const [options, setOptions] = useState<DeepCleanOptions>({
    cleanLogs: true,
    cleanCorrupted: true,
    cleanOrphanedPositions: true,
    cleanTempMediaCache: false,
  });
  const [lastResult, setLastResult] = useState<CleanupResult | null>(null);

  const refreshReport = () => {
    setReport(getStorageUsageReport());
  };

  useEffect(() => {
    const handleCleaned = () => refreshReport();
    window.addEventListener('omnis-memory-cleaned', handleCleaned);
    window.addEventListener('storage', handleCleaned);
    return () => {
      window.removeEventListener('omnis-memory-cleaned', handleCleaned);
      window.removeEventListener('storage', handleCleaned);
    };
  }, []);

  const handleAutoCleanup = () => {
    const result = runAutoStorageCleanup(false);
    setLastResult(result);
    refreshReport();
    onCleaned?.(result);
  };

  const handleDeepCleanup = () => {
    const result = runDeepStorageCleanup(options);
    setLastResult(result);
    refreshReport();
    onCleaned?.(result);
  };

  const toggleOption = (key: keyof DeepCleanOptions) => {
    setOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div
      data-testid="storage-cleaner-control"
      className="rounded-lg border border-[#b085cd44] bg-[#0e0917] p-3.5 text-xs text-[#ead8f6] space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b085cd26] pb-2.5">
        <div className="flex items-center gap-2">
          <HardDrive size={15} className="text-[#80e5ee]" />
          <span className="font-bold text-[#f5e9ff]">스토리지 안전 정리 · 캐시 최적화</span>
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px] text-[#cbb4da]">
          <span>
            사용량: <strong className="text-[#80e5ee]">{report.totalFormatted}</strong> ({report.usagePercentage}%)
          </span>
          <button
            type="button"
            onClick={refreshReport}
            className="inline-flex items-center gap-1 rounded border border-[#b085cd55] bg-[#1a102a] px-2 py-0.5 text-[10px] text-[#e5a2ff] hover:bg-[#2a1842] cursor-pointer"
          >
            <RefreshCw size={11} />
            새로고침
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 rounded border border-[#00ff9d44] bg-[#09241b]/70 px-2.5 py-1.5 text-[11px] text-[#a7f3d0]">
        <ShieldCheck size={14} className="shrink-0 text-[#00ff9d]" />
        <span>
          핵심 데이터(원고, 캐릭터, 미디어, 다이어리, 연동 설정)는 영구 보호되며 삭제 대상에서 제외됩니다.
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
        <label className="flex items-center gap-2 rounded border border-[#b085cd33] bg-[#150d24] px-2.5 py-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={options.cleanLogs}
            onChange={() => toggleOption('cleanLogs')}
            className="accent-[#e5a2ff]"
          />
          <span>데스크톱 작업 로그 정리</span>
        </label>
        <label className="flex items-center gap-2 rounded border border-[#b085cd33] bg-[#150d24] px-2.5 py-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={options.cleanCorrupted}
            onChange={() => toggleOption('cleanCorrupted')}
            className="accent-[#e5a2ff]"
          />
          <span>손상된 임시 캐시 정리</span>
        </label>
        <label className="flex items-center gap-2 rounded border border-[#b085cd33] bg-[#150d24] px-2.5 py-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={options.cleanOrphanedPositions}
            onChange={() => toggleOption('cleanOrphanedPositions')}
            className="accent-[#e5a2ff]"
          />
          <span>미사용 아이콘 위치 기록 정리</span>
        </label>
        <label className="flex items-center gap-2 rounded border border-[#b085cd33] bg-[#150d24] px-2.5 py-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={options.cleanTempMediaCache}
            onChange={() => toggleOption('cleanTempMediaCache')}
            className="accent-[#e5a2ff]"
          />
          <span>임시 미디어 프리뷰 캐시 정리</span>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={handleAutoCleanup}
          className="inline-flex items-center gap-1.5 rounded border border-[#80e5ee88] bg-[#112a36] px-3 py-1.5 text-[11px] font-semibold text-[#80e5ee] hover:bg-[#173949] cursor-pointer"
        >
          <Sparkles size={13} />
          자동 안전 정리 실행
        </button>
        <button
          type="button"
          onClick={handleDeepCleanup}
          className="inline-flex items-center gap-1.5 rounded border border-[#e5a2ff] bg-[#432357] px-3 py-1.5 text-[11px] font-semibold text-[#fff0ff] hover:bg-[#582e71] cursor-pointer"
        >
          <Trash2 size={13} />
          선택 항목 정리 실행
        </button>
      </div>

      {lastResult && (
        <div
          role="status"
          className="rounded border border-[#00ff9d55] bg-[#09241b] px-2.5 py-1.5 font-mono text-[10.5px] text-[#00ff9d]"
        >
          정리 완료: {lastResult.removedKeysCount}개 항목 정리 ({lastResult.freedFormatted} 확보)
        </div>
      )}
    </div>
  );
};
