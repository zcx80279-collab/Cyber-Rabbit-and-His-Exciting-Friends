import {useEffect, useState} from 'react';
import {Download, ExternalLink, RefreshCw, Smartphone, Monitor, Globe, X, Sparkles} from 'lucide-react';
import {
  formatAssetSize,
  getPlatformDisplayLabel,
  GITHUB_RELEASES_PAGE_URL,
  performPlatformUpdate,
  type UpdateCheckResult,
} from '../utils/appUpdater';

interface AppUpdateModalProps {
  isOpen: boolean;
  updateResult: UpdateCheckResult | null;
  onClose: () => void;
}

export function AppUpdateModal({isOpen, updateResult, onClose}: AppUpdateModalProps) {
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<string>('');

  useEffect(() => {
    setDownloading(false);
    setProgress(null);
    setFeedback('');
  }, [isOpen, updateResult?.release?.version]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!downloading) onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, downloading, onClose]);

  if (!isOpen || !updateResult || !updateResult.release) return null;

  const {currentVersion, platform, release, matchedAsset, webUpdateAvailable} = updateResult;
  const isWeb = platform === 'web';
  const isWebBundleUpdate = isWeb && Boolean(webUpdateAvailable);
  const isAndroid = platform === 'android-app';
  const PlatformIcon = isAndroid ? Smartphone : isWeb ? Globe : Monitor;

  const handleAction = async () => {
    if (downloading) return;
    setDownloading(true);
    setProgress(platform === 'windows-desktop' ? 0 : null);
    setFeedback('');
    try {
      const result = await performPlatformUpdate({
        platform,
        release,
        matchedAsset,
        webUpdateAvailable,
        onProgress: (pct) => setProgress(pct),
      });
      setFeedback(result.message);
    } catch (error: any) {
      setFeedback(error?.message || '업데이트를 진행하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="presentation"
      onClick={() => {
        if (!downloading) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-update-modal-title"
        className="w-full max-w-md rounded-lg border border-[#c77efa] bg-[#130a22] text-[#f5e9ff] shadow-[0_0_32px_rgba(168,78,245,0.42)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#b085cd44] bg-[#1c0f32] px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="w-5 h-5 text-[#00ff9d] shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] font-mono tracking-widest text-[#9d80b3]">
                MAGIC-RABBIT // UPDATE
              </div>
              <h2 id="app-update-modal-title" className="text-sm font-bold text-[#f8e9ff] truncate">
                {isWeb
                  ? isWebBundleUpdate
                    ? '새 웹 버전 업데이트 안내'
                    : 'PC · Android 설치 릴리스 안내'
                  : '새 버전 업데이트 알림'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            disabled={downloading}
            onClick={onClose}
            aria-label="업데이트 알림 닫기"
            className="w-7 h-7 flex items-center justify-center rounded border border-[#c77efa66] bg-[#24133e] text-[#ecc8ff] hover:bg-[#3e2068] hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Version badges & environment */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#9b59d166] bg-[#1b1030] px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2 font-mono">
              <span className="text-[#bca6d4]">현재 {isWeb ? '웹 ' : ''}v{currentVersion}</span>
              <span className="text-[#80e5ee]">{isWeb && !isWebBundleUpdate ? '·' : '→'}</span>
              <span className="font-bold text-[#00ff9d]">
                {isWeb && !isWebBundleUpdate ? `앱 릴리스 v${release.version}` : `최신 v${release.version}`}
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#d6bdf2]">
              <PlatformIcon className="w-3.5 h-3.5 text-[#80e5ee]" />
              {getPlatformDisplayLabel(platform)}
            </span>
          </div>

          {/* Release notes */}
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-[#e5a2ff]">
              {release.title || `사이버토끼OS v${release.version}`}
            </div>
            <div className="max-h-36 overflow-y-auto rounded border border-[#b085cd33] bg-[#0c0617] p-3 text-xs leading-relaxed text-[#d8c8ec] whitespace-pre-wrap">
              {release.notes || '새로운 기능과 안정성 개선이 포함된 최신 버전이 출시되었습니다.'}
            </div>
          </div>

          {/* Platform-specific download or web refresh info */}
          {isWeb ? (
            isWebBundleUpdate ? (
              <div className="rounded border border-[#80e5ee55] bg-[#0e202c] px-3.5 py-2.5 text-xs leading-relaxed text-[#c6f3f8]">
                서버에 새로운 웹 빌드가 배포되었어요. 캐시를 비우고 새로고침하면 최신 버전이 바로 적용됩니다.
              </div>
            ) : (
              <div className="rounded border border-[#80e5ee55] bg-[#0e202c] px-3.5 py-2.5 text-xs leading-relaxed text-[#c6f3f8]">
                현재 웹 브라우저는 서버의 최신 웹 버전(v{currentVersion})으로 실행 중이에요. GitHub 릴리스(v{release.version})는 Windows(.exe)·Android(.apk) 설치 파일용 버전이며, 웹 페이지 새로고침으로는 버전이 올라가지 않습니다.
              </div>
            )
          ) : matchedAsset ? (
            <div className="rounded border border-[#00ff9d44] bg-[#0a1d17] px-3.5 py-2.5 text-xs text-[#c7ffe8] space-y-1">
              <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                <span className="truncate font-semibold text-[#00ff9d]">{matchedAsset.name}</span>
                {matchedAsset.size > 0 && (
                  <span className="shrink-0 text-[#8fe8c5]">{formatAssetSize(matchedAsset.size)}</span>
                )}
              </div>
              <p className="text-[11px] text-[#a7dec7]">
                {isAndroid
                  ? '안드로이드용 .apk 설치 파일을 내려받아 업데이트를 진행합니다.'
                  : 'Windows PC용 .exe 설치 파일을 내려받은 뒤 자동으로 실행합니다.'}
              </p>
            </div>
          ) : (
            <div className="rounded border border-[#f59e0b55] bg-[#24180b] px-3.5 py-2.5 text-xs text-[#fde68a]">
              이번 릴리스에 {isAndroid ? '.apk' : '.exe'} 설치 파일이 아직 등록되지 않아 릴리스 페이지로 안내합니다.
            </div>
          )}

          {/* Download progress bar for Electron Windows EXE */}
          {downloading && progress !== null && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-mono text-[#80e5ee]">
                <span>설치 파일 다운로드 중…</span>
                <span>{progress}%</span>
              </div>
              <div className="h-2 w-full rounded bg-[#0c0617] border border-[#80e5ee44] overflow-hidden">
                <div
                  className="h-full bg-[#00ff9d] transition-all duration-150"
                  style={{width: `${Math.max(4, progress)}%`}}
                />
              </div>
            </div>
          )}

          {/* Execution feedback */}
          {feedback && (
            <div
              role="status"
              className="rounded border border-[#80e5ee66] bg-[#142334] px-3 py-2 text-xs leading-relaxed text-[#d3f6fb]"
            >
              {feedback}
            </div>
          )}

          {/* Buttons */}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={downloading}
              onClick={onClose}
              className="px-4 py-2 rounded border border-[#8a58ac] bg-[#241338] text-xs font-medium text-[#e9d7fb] hover:bg-[#351b52] disabled:opacity-40 cursor-pointer"
            >
              {isWeb ? '닫기' : '나중에'}
            </button>
            {isWeb && !isWebBundleUpdate ? (
              <a
                href={release.htmlUrl || GITHUB_RELEASES_PAGE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded border border-[#80e5ee] bg-[#112838] text-xs font-bold text-[#c6f3f8] hover:bg-[#193c52]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                GitHub 릴리스 열기
              </a>
            ) : (
              <button
                type="button"
                disabled={downloading}
                onClick={handleAction}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded border border-[#7affcb] bg-[#00ff9d] text-xs font-bold text-[#071710] hover:bg-[#6effc7] disabled:opacity-50 cursor-pointer"
              >
                {isWeb ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5" />
                    캐시 비우고 새로고침
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    {downloading ? '다운로드 중…' : '지금 업데이트 (다운로드)'}
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
