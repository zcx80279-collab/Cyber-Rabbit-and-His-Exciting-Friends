import React, { useState, useEffect } from 'react';
import {
  getStorageUsageReport,
  runAutoStorageCleanup,
  runDeepStorageCleanup,
  formatBytes,
  StorageUsageReport,
  CleanupResult,
  DeepCleanOptions,
} from '../utils/storageCleaner';
import { Database, Trash2, Zap, RefreshCw, ShieldCheck, HardDrive, CheckCircle2, AlertTriangle } from 'lucide-react';
import { RabbitCheckbox } from './RabbitCheckbox';

interface StorageCleanerControlProps {
  onPlaySound?: (freq?: number, duration?: number) => void;
}

export const StorageCleanerControl: React.FC<StorageCleanerControlProps> = ({ onPlaySound }) => {
  const [report, setReport] = useState<StorageUsageReport>(() => getStorageUsageReport());
  const [autoCleanEnabled, setAutoCleanEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('omnis_autoclean_enabled') !== 'false';
    } catch {
      return true;
    }
  });

  const [logRetentionDays, setLogRetentionDays] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('omnis_log_retention_days');
      return saved ? parseInt(saved, 10) : 7;
    } catch {
      return 7;
    }
  });

  const [showDeepCleanOptions, setShowDeepCleanOptions] = useState<boolean>(false);
  const [deepOptions, setDeepOptions] = useState<DeepCleanOptions>({
    cleanLogs: true,
    cleanCorrupted: true,
    cleanOrphanedPositions: true,
    cleanTempMediaCache: false,
  });

  const [lastResult, setLastResult] = useState<CleanupResult | null>(null);
  const [isCleaning, setIsCleaning] = useState<boolean>(false);

  const refreshReport = () => {
    setReport(getStorageUsageReport());
  };

  useEffect(() => {
    refreshReport();
    const handleCleanEvent = () => {
      refreshReport();
      try {
        const saved = localStorage.getItem('omnis_log_retention_days');
        const parsed = saved ? parseInt(saved, 10) : 7;
        if (Number.isFinite(parsed) && parsed > 0) setLogRetentionDays(parsed);
      } catch {}
    };
    window.addEventListener('omnis-memory-cleaned', handleCleanEvent);
    window.addEventListener('omnis-retention-changed', handleCleanEvent);
    window.addEventListener('storage', handleCleanEvent);
    return () => {
      window.removeEventListener('omnis-memory-cleaned', handleCleanEvent);
      window.removeEventListener('omnis-retention-changed', handleCleanEvent);
      window.removeEventListener('storage', handleCleanEvent);
    };
  }, []);

  const playSound = (freq = 720, dur = 0.08) => {
    if (onPlaySound) onPlaySound(freq, dur);
  };

  const handleRunAutoClean = () => {
    setIsCleaning(true);
    playSound(880, 0.1);
    setTimeout(() => {
      const result = runAutoStorageCleanup();
      setLastResult(result);
      refreshReport();
      setIsCleaning(false);
      playSound(1040, 0.12);
    }, 300);
  };

  const handleRunDeepClean = () => {
    setIsCleaning(true);
    playSound(600, 0.1);
    setTimeout(() => {
      const result = runDeepStorageCleanup(deepOptions);
      setLastResult(result);
      refreshReport();
      setIsCleaning(false);
      playSound(960, 0.15);
    }, 400);
  };

  const handleToggleAutoClean = (enabled: boolean) => {
    setAutoCleanEnabled(enabled);
    try {
      localStorage.setItem('omnis_autoclean_enabled', String(enabled));
    } catch {}
    playSound(enabled ? 800 : 400, 0.08);
  };

  const handleRetentionChange = (days: number) => {
    setLogRetentionDays(days);
    try {
      localStorage.setItem('omnis_log_retention_days', String(days));
      window.dispatchEvent(new Event('omnis-retention-changed'));
    } catch {}
    playSound(600, 0.05);
  };

  const getUsageBarColor = (pct: number) => {
    if (pct < 50) return 'from-[#00ff9d] to-[#10b981] shadow-[0_0_10px_rgba(0,255,157,0.5)]';
    if (pct < 85) return 'from-[#f59e0b] to-[#d97706] shadow-[0_0_10px_rgba(245,158,11,0.5)]';
    return 'from-[#ef4444] to-[#dc2626] shadow-[0_0_12px_rgba(239,68,68,0.7)]';
  };

  return (
    <div className="mb-5 rounded-lg border border-[#00ff9d]/35 bg-[#0b1814] p-4 text-xs font-mono text-emerald-100 shadow-[0_0_20px_rgba(0,255,157,0.06)]">
      <div className="flex items-center justify-between pb-3 border-b border-[#00ff9d]/25">
        <div className="flex items-center gap-2">
          <HardDrive className="w-4 h-4 text-[#00ff9d] animate-pulse" />
          <span className="font-bold text-[#00ff9d] tracking-wide text-xs">
            로컬 스토리지 & 메모리 최적화 유틸리티
          </span>
        </div>
        <button
          type="button"
          onClick={refreshReport}
          title="용량 측정 새로고침"
          className="p-1 text-emerald-400 hover:text-[#00ff9d] hover:bg-emerald-950/80 rounded border border-emerald-500/30 transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isCleaning ? 'animate-spin' : ''}`} />
        </button>
      </div>
      <div className="mt-3 space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-emerald-300 font-bold flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-[#00ff9d]" />
            LocalStorage 메모리 실시간 점유율
          </span>
          <span className="font-bold text-[#00ff9d]">
            {report.totalFormatted} / 5.00 MB ({report.usagePercentage}%)
          </span>
        </div>
        <div className="w-full h-3 rounded-full bg-[#050d0a] border border-emerald-500/40 p-0.5 overflow-hidden relative">
          <div
            className={`h-full rounded-full bg-gradient-to-r transition-all duration-500 ${getUsageBarColor(
              report.usagePercentage
            )}`}
            style={{ width: `${Math.max(3, report.usagePercentage)}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[10px] text-emerald-400/80 pt-0.5">
          <span>저장 항목 수: {report.itemCount}개 키</span>
          {report.cleanupCandidatesCount > 0 ? (
            <span className="text-amber-300 font-semibold flex items-center gap-1">
              <AlertTriangle className="w-3 h-3 text-amber-400" />
              정리 권장 대상: {report.cleanupCandidatesCount}개 키 (~{formatBytes(report.estimatedCleanupBytes)})
            </span>
          ) : (
            <span className="text-[#00ff9d] font-semibold flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-[#00ff9d]" />
              스토리지 최적화 상태 양호
            </span>
          )}
        </div>
      </div>
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px]">
        {report.categories.map((cat) => (
          <div
            key={cat.category}
            className={`p-2 rounded border flex items-center justify-between ${
              cat.category === 'corrupted' && cat.count > 0
                ? 'bg-amber-950/40 border-amber-500/50 text-amber-200'
                : 'bg-[#050e0b] border-emerald-500/25 text-emerald-200'
            }`}
          >
            <div className="flex flex-col gap-0.5 min-w-0 pr-1">
              <span className="font-bold truncate">{cat.label}</span>
              <span className="text-[9px] opacity-70">
                {cat.count}개 항목 ({cat.sizeFormatted})
              </span>
            </div>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                cat.canClean
                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40'
                  : 'bg-emerald-900/30 text-emerald-500'
              }`}
            >
              {cat.canClean ? '정리 가능' : '보호됨'}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-col sm:flex-row items-center gap-2">
        <button
          type="button"
          disabled={isCleaning}
          onClick={handleRunAutoClean}
          className="w-full sm:flex-1 py-2 bg-gradient-to-r from-[#00ff9d]/20 via-emerald-900/50 to-[#00ff9d]/10 border border-[#00ff9d] text-[#00ff9d] hover:bg-[#00ff9d] hover:text-black text-xs font-bold rounded transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-[0_0_12px_rgba(0,255,157,0.25)] active:scale-95 disabled:opacity-50"
        >
          <Zap className="w-3.5 h-3.5 text-[#00ff9d] hover:text-black" />
          <span>⚡ 자동 메모리 최적화 실행</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setShowDeepCleanOptions(!showDeepCleanOptions);
            playSound(600, 0.05);
          }}
          className="w-full sm:w-auto px-3 py-2 bg-[#081511] border border-emerald-500/50 hover:border-[#00ff9d] text-emerald-200 text-xs font-bold rounded transition-colors cursor-pointer flex items-center justify-center gap-1"
        >
          <Trash2 className="w-3.5 h-3.5 text-emerald-400" />
          <span>{showDeepCleanOptions ? '정밀 정리 닫기 ▲' : '정밀 세척 옵션 ▼'}</span>
        </button>
      </div>
      {showDeepCleanOptions && (
        <div className="mt-3 p-3 rounded-lg bg-[#050d0a] border border-emerald-500/40 space-y-2.5 animate-in fade-in duration-200">
          <div className="font-bold text-[11px] text-[#00ff9d] border-b border-emerald-500/30 pb-1 flex items-center justify-between">
            <span>🛠️ 정밀 메모리 세척 (Deep Clean) 대상 설정</span>
            <span className="text-[9px] text-emerald-400/80">사용자 지정 선택</span>
          </div>
          <div className="space-y-1.5 text-[11px]">
            <label className="flex items-center gap-2 cursor-pointer hover:text-emerald-100">
              <RabbitCheckbox
                checked={deepOptions.cleanLogs}
                onChange={(checked) => setDeepOptions((prev) => ({ ...prev, cleanLogs: checked }))}
                label="데스크톱 작업 로그(desktop_activity) 전체 초기화"
              />
            </label>
            <label className="flex items-center gap-2 cursor-pointer hover:text-emerald-100">
              <RabbitCheckbox
                checked={deepOptions.cleanCorrupted}
                onChange={(checked) => setDeepOptions((prev) => ({ ...prev, cleanCorrupted: checked }))}
                label="손상되었거나 무효한 JSON 및 비어있는 임시 키 삭제"
              />
            </label>
            <label className="flex items-center gap-2 cursor-pointer hover:text-emerald-100">
              <RabbitCheckbox
                checked={deepOptions.cleanOrphanedPositions}
                onChange={(checked) => setDeepOptions((prev) => ({ ...prev, cleanOrphanedPositions: checked }))}
                label="존재하지 않는 옛 아이콘 드래그 위치 캐시(*_position) 정리"
              />
            </label>
            <label className="flex items-center gap-2 cursor-pointer hover:text-emerald-100">
              <RabbitCheckbox
                checked={deepOptions.cleanTempMediaCache}
                onChange={(checked) => setDeepOptions((prev) => ({ ...prev, cleanTempMediaCache: checked }))}
                label="임시 미디어/슬라이드 미리보기 캐시 비우기"
              />
            </label>
          </div>
          <button
            type="button"
            disabled={isCleaning}
            onClick={handleRunDeepClean}
            className="w-full mt-2 py-1.5 bg-amber-950/80 border border-amber-500 text-amber-200 hover:bg-amber-500 hover:text-black text-xs font-bold rounded transition-all cursor-pointer flex items-center justify-center gap-1 active:scale-95 disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>선택 항목 정밀 세척 실행</span>
          </button>
        </div>
      )}
      <div className="mt-3 pt-2.5 border-t border-emerald-500/20 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex flex-col gap-0.5">
            <RabbitCheckbox
              checked={autoCleanEnabled}
              onChange={handleToggleAutoClean}
              label="앱 시작 시 로컬 스토리지 자동 정리"
            />
            <span className="text-[9px] text-emerald-300/70 ml-6">
              임시 파일이 누적되면 실행 시 손상 키 및 오래된 로그를 자동으로 정리해요.
            </span>
          </div>
        </div>
        <div className="flex items-center justify-between">
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-bold text-[#00ff9d]">
              작업 로그 보존 기간 설정 (일)
            </span>
            <span className="text-[9px] text-emerald-300/70">
              최근 삭제 내역 및 작업 로그가 보존될 기한을 선택하세요.
            </span>
          </div>
          <select
            value={logRetentionDays}
            onChange={(e) => handleRetentionChange(parseInt(e.target.value, 10))}
            className="bg-[#030d0a] border border-emerald-500/50 rounded px-2 py-1 text-emerald-100 text-[11px] cursor-pointer focus:outline-none focus:border-[#00ff9d]"
          >
            <option value={1}>1일</option>
            <option value={3}>3일</option>
            <option value={7}>7일</option>
            <option value={14}>14일</option>
            <option value={30}>30일</option>
          </select>
        </div>
      </div>
      {lastResult && (
        <div className="mt-3 p-2.5 rounded bg-[#092219] border border-[#00ff9d]/50 text-[11px] text-[#00ff9d] flex flex-col gap-1 animate-in fade-in duration-200">
          <div className="flex items-center gap-1.5 font-bold">
            <CheckCircle2 className="w-4 h-4 text-[#00ff9d]" />
            <span>
              메모리 최적화 완료! 총 {lastResult.freedFormatted} 공간 확보 ({lastResult.removedKeysCount}개 키 삭제)
            </span>
          </div>
          {lastResult.details.length > 0 && (
            <ul className="pl-5 list-disc text-[10px] text-emerald-200 space-y-0.5 mt-0.5">
              {lastResult.details.map((msg, i) => (
                <li key={i}>{msg}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
