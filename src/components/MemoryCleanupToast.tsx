import React, { useState, useEffect } from 'react';
import { CleanupResult } from '../utils/storageCleaner';
import { Zap, X, HardDrive, Clock } from 'lucide-react';

export const MemoryCleanupToast: React.FC = () => {
  const [toast, setToast] = useState<CleanupResult | null>(null);
  const [visible, setVisible] = useState<boolean>(false);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [logRetentionDays, setLogRetentionDays] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('omnis_log_retention_days');
      const parsed = saved ? parseInt(saved, 10) : 7;
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 7;
    } catch {
      return 7;
    }
  });

  useEffect(() => {
    const handleCleanEvent = (event: Event) => {
      const customEvent = event as CustomEvent<CleanupResult>;
      if (customEvent.detail && !customEvent.detail.automatic && (customEvent.detail.freedBytes > 0 || customEvent.detail.details.length > 0)) {
        setToast(customEvent.detail);
        setVisible(true);
      }
    };

    const syncRetention = () => {
      try {
        const saved = localStorage.getItem('omnis_log_retention_days');
        const parsed = saved ? parseInt(saved, 10) : 7;
        if (Number.isFinite(parsed) && parsed > 0) setLogRetentionDays(parsed);
      } catch {}
    };

    window.addEventListener('omnis-memory-cleaned', handleCleanEvent);
    window.addEventListener('omnis-retention-changed', syncRetention);
    window.addEventListener('storage', syncRetention);
    return () => {
      window.removeEventListener('omnis-memory-cleaned', handleCleanEvent);
      window.removeEventListener('omnis-retention-changed', syncRetention);
      window.removeEventListener('storage', syncRetention);
    };
  }, []);

  useEffect(() => {
    if (!visible || isModalOpen) return;
    const timer = setTimeout(() => {
      setVisible(false);
    }, 5500);
    return () => clearTimeout(timer);
  }, [visible, isModalOpen, toast?.timestamp]);

  const handleRetentionChange = (days: number) => {
    setLogRetentionDays(days);
    try {
      localStorage.setItem('omnis_log_retention_days', String(days));
      window.dispatchEvent(new Event('omnis-retention-changed'));
    } catch {}
  };

  if (!visible || !toast) return null;

  return (
    <>
      <aside
        role="alert"
        aria-live="polite"
        onClick={() => setIsModalOpen(true)}
        className="fixed top-12 right-4 z-[9999] max-w-sm w-full bg-[#0a1813]/95 border-2 border-[#00ff9d] rounded-xl p-3.5 text-emerald-100 font-mono shadow-[0_0_25px_rgba(0,255,157,0.35)] backdrop-blur-md animate-in slide-in-from-top-4 duration-300 pointer-events-auto cursor-pointer hover:bg-[#0c2018]/95"
      >
        <div className="flex items-center justify-between pb-2 border-b border-[#00ff9d]/30 text-xs font-bold text-[#00ff9d]">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded bg-[#00ff9d]/20 border border-[#00ff9d] flex items-center justify-center">
              <Zap className="w-3.5 h-3.5 text-[#00ff9d] animate-bounce" />
            </div>
            <span className="tracking-wide">
              메모리 최적화 완료 (+{toast.freedFormatted} 공간 확보)
            </span>
          </div>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setVisible(false); }}
            className="text-emerald-400 hover:text-white p-1 rounded hover:bg-emerald-900/60 transition-colors cursor-pointer"
            aria-label="알림 닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="mt-2 text-[11px] text-emerald-300 font-semibold">
          {toast.removedKeysCount}개 항목 삭제. 상세 내역을 보려면 클릭하세요.
        </p>
      </aside>

      {isModalOpen && (
        <div
          onClick={() => setIsModalOpen(false)}
          className="fixed inset-0 z-[10001] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-[#071310] border-2 border-[#00ff9d] rounded-xl p-5 shadow-[0_0_35px_rgba(0,255,157,0.3)] text-emerald-200 font-mono relative animate-in zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#00ff9d]/30">
              <h2 className="text-sm font-bold text-[#00ff9d] flex items-center gap-2">
                <HardDrive className="w-4 h-4" />
                상세 정리 내역 ({toast.freedFormatted} 확보)
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-emerald-400 hover:text-white p-1 rounded bg-emerald-950 border border-emerald-500/40 cursor-pointer"
                aria-label="상세 창 닫기"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-56 overflow-y-auto pr-2 space-y-1.5 text-[11px]">
              {toast.details.map((item, idx) => (
                <div key={idx} className="flex items-start gap-1.5 p-1.5 rounded bg-[#0b1814] border border-emerald-900/50">
                  <span className="text-[#00ff9d] shrink-0">•</span>
                  <span className="break-all">{item}</span>
                </div>
              ))}
            </div>

            {/* 최근 삭제 내역 보존 기간 설정 */}
            <div className="mt-4 pt-3 border-t border-[#00ff9d]/20 flex items-center justify-between gap-3 bg-[#050e0b] p-2.5 rounded-lg border border-emerald-500/25">
              <div className="flex flex-col gap-0.5">
                <span className="text-[11px] font-bold text-[#00ff9d] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#00ff9d]" />
                  최근 삭제 내역 보존 기간 설정
                </span>
                <span className="text-[10px] text-emerald-300/75">
                  선택한 기간이 지난 오래된 작업·삭제 로그는 자동 정리 시 제거됩니다.
                </span>
              </div>
              <select
                aria-label="최근 삭제 내역 보존 기간 설정"
                value={logRetentionDays}
                onChange={(e) => handleRetentionChange(parseInt(e.target.value, 10))}
                className="bg-[#030d0a] border border-[#00ff9d]/60 rounded px-2.5 py-1.5 text-[#00ff9d] font-bold text-[11px] cursor-pointer focus:outline-none focus:border-[#00ff9d] shrink-0"
              >
                <option value={1}>1일 보존</option>
                <option value={3}>3일 보존</option>
                <option value={7}>7일 보존 (기본)</option>
                <option value={14}>14일 보존</option>
                <option value={30}>30일 보존</option>
              </select>
            </div>

            <div className="mt-4 pt-3 border-t border-[#00ff9d]/20 text-center">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 bg-[#00ff9d] text-black font-extrabold text-xs rounded hover:bg-emerald-300 transition-colors cursor-pointer"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

