import { memo, useEffect, useMemo, useState } from 'react';
import { Download, Image as ImageIcon, Maximize2, X } from 'lucide-react';

export interface ReportImageItem {
  filePath: string;
  fileName: string;
  previewUrl: string;
  downloadUrl: string;
  modelUsed?: string;
  requestedBy?: string;
}

interface GeneratedImagesApiResponse {
  ok?: boolean;
  images?: Array<{
    filePath: string;
    fileName: string;
    previewUrl: string;
    downloadUrl: string;
    modelUsed?: string;
    requestedBy?: string;
  }>;
}

function getBaseName(filePath: string): string {
  const parts = filePath.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || filePath;
}

function buildUrls(filePath: string): { previewUrl: string; downloadUrl: string } {
  const encoded = encodeURIComponent(filePath);
  return {
    previewUrl: `/api/control-center/tosuni/generated-image?path=${encoded}`,
    downloadUrl: `/api/control-center/tosuni/generated-image?path=${encoded}&download=1`,
  };
}

/**
 * 보고서 본문 텍스트에서 토순이 생성 이미지 경로(Windows/POSIX 경로, 마크다운 이미지, API URL)를 추출한다.
 */
export function extractImagePathsFromReport(reportText: string): string[] {
  if (!reportText || !reportText.trim()) return [];
  const results: string[] = [];
  const seen = new Set<string>();

  const pushPath = (raw: string) => {
    let cleaned = raw
      .trim()
      .replace(/^["'`(<[]+/, '')
      .replace(/["'`>)\],.;:]+$/, '')
      .trim();
    if (/^file:\/\//i.test(cleaned)) {
      cleaned = cleaned.replace(/^file:\/\/\/?/i, '');
      try {
        cleaned = decodeURIComponent(cleaned);
      } catch {
        // 그대로 유지
      }
    }
    if (!cleaned) return;
    if (!/\.(png|jpe?g|webp|gif)$/i.test(cleaned)) return;
    const key = cleaned.replace(/\\/g, '/').toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    results.push(cleaned);
  };

  // 1. API URL 형태: /api/control-center/tosuni/generated-image?path=...
  const apiUrlRegex = /\/api\/control-center\/tosuni\/generated-image\?path=([^&\s"'`)\]]+)/gi;
  for (const match of reportText.matchAll(apiUrlRegex)) {
    try {
      pushPath(decodeURIComponent(match[1]));
    } catch {
      pushPath(match[1]);
    }
  }

  // 2. file:/// URL 형태 (마크다운 링크 포함: [보기](file:///C:/.../apple.png))
  const fileUrlRegex = /file:\/\/\/?([^\r\n"'`<>|*?()[\]]+?\.(?:png|jpe?g|webp|gif))\b/gi;
  for (const match of reportText.matchAll(fileUrlRegex)) {
    pushPath(`file:///${match[1]}`);
  }

  // 3. 마크다운 이미지/링크: ![설명](경로.png) 또는 [설명](경로.png)
  const mdLinkRegex = /!?\[[^\]]*\]\(([^)]+\.(?:png|jpe?g|webp|gif))\)/gi;
  for (const match of reportText.matchAll(mdLinkRegex)) {
    pushPath(match[1]);
  }

  // 4. Windows 절대 경로 (file:/// 의 e: 오매칭 방지를 위해 드라이브 문자 앞 영문자 제외)
  const winPathRegex = /(?<![A-Za-z])([A-Za-z]:[\\/][^\r\n"'`<>|*?()[\]]+?\.(?:png|jpe?g|webp|gif))\b/gi;
  for (const match of reportText.matchAll(winPathRegex)) {
    pushPath(match[1]);
  }

  // 5. POSIX 절대 경로 (예: /tmp/cyber-rabbit-images/foo.png)
  const posixPathRegex = /(?:^|[\s"'`(])(\/(?:tmp|var|home|Users|mnt)[^\r\n"'`<>|*?()[\]]+?\.(?:png|jpe?g|webp|gif))\b/gi;
  for (const match of reportText.matchAll(posixPathRegex)) {
    pushPath(match[1]);
  }

  return results;
}

export interface ReportGeneratedImagesProps {
  reportText: string;
  taskId?: string;
}

export const ReportGeneratedImages = memo(function ReportGeneratedImages({
  reportText,
  taskId,
}: ReportGeneratedImagesProps) {
  const [serverImages, setServerImages] = useState<ReportImageItem[]>([]);
  const [lightboxImage, setLightboxImage] = useState<ReportImageItem | null>(null);
  const [failedPaths, setFailedPaths] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setFailedPaths({});
  }, [taskId, reportText]);

  useEffect(() => {
    let cancelled = false;
    if (!taskId) {
      setServerImages([]);
      return;
    }
    const controller = new AbortController();
    fetch(`/api/control-center/tosuni/generated-images?taskId=${encodeURIComponent(taskId)}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: GeneratedImagesApiResponse | null) => {
        if (cancelled || !data?.ok || !Array.isArray(data.images)) return;
        setServerImages(data.images);
      })
      .catch(() => {
        // 미리보기 목록 조회 실패 시 본문 경로 추출 결과만 사용
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [taskId]);

  const items = useMemo<ReportImageItem[]>(() => {
    const merged: ReportImageItem[] = [];
    const seen = new Set<string>();

    const addItem = (item: ReportImageItem) => {
      const key = item.filePath.replace(/\\/g, '/').toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      merged.push(item);
    };

    for (const img of serverImages) {
      addItem(img);
    }

    for (const filePath of extractImagePathsFromReport(reportText)) {
      const { previewUrl, downloadUrl } = buildUrls(filePath);
      addItem({
        filePath,
        fileName: getBaseName(filePath),
        previewUrl,
        downloadUrl,
      });
    }

    return merged;
  }, [reportText, serverImages]);

  if (items.length === 0) return null;

  return (
    <div className="mt-3 rounded-lg border border-cyan-400/30 bg-[#0b1322] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2 border-b border-cyan-400/20 pb-1.5">
        <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-cyan-200">
          <ImageIcon className="h-3.5 w-3.5" />
          <span>첨부 결과물 · 생성 이미지 ({items.length}건)</span>
        </div>
        <span className="text-[10px] text-slate-400">AI 협업 이미지 생성 결과</span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {items.map((item) => {
          const hasError = Boolean(failedPaths[item.filePath]);
          return (
            <div
              key={item.filePath}
              className="overflow-hidden rounded-lg border border-cyan-400/25 bg-[#080f1c] flex flex-col"
            >
              <div className="relative flex min-h-[140px] max-h-[220px] items-center justify-center bg-[#050a14] overflow-hidden">
                {!hasError ? (
                  <img
                    src={item.previewUrl}
                    alt={item.fileName}
                    loading="lazy"
                    onError={() =>
                      setFailedPaths((prev) => ({ ...prev, [item.filePath]: true }))
                    }
                    onClick={() => setLightboxImage(item)}
                    className="max-h-[220px] w-full object-contain cursor-pointer transition-transform hover:scale-[1.02]"
                  />
                ) : (
                  <div className="px-3 py-6 text-center text-[11px] text-slate-400">
                    이미지를 불러올 수 없습니다.
                    <div className="mt-1 break-all font-mono text-[10px] text-slate-500">
                      {item.filePath}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-cyan-400/15 px-2.5 py-2">
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-semibold text-slate-100" title={item.filePath}>
                    {item.fileName}
                  </div>
                  <div className="truncate font-mono text-[9.5px] text-slate-400" title={item.filePath}>
                    {item.filePath}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {!hasError && (
                    <button
                      type="button"
                      onClick={() => setLightboxImage(item)}
                      title="크게 보기"
                      className="inline-flex items-center gap-1 rounded border border-purple-400/40 bg-purple-500/15 px-2 py-1 text-[10.5px] font-semibold text-purple-100 hover:bg-purple-500/30 cursor-pointer"
                    >
                      <Maximize2 className="h-3 w-3" />
                      <span>보기</span>
                    </button>
                  )}
                  <a
                    href={item.downloadUrl}
                    download={item.fileName}
                    title="이미지 다운로드"
                    className="inline-flex items-center gap-1 rounded border border-cyan-400/45 bg-cyan-500/20 px-2 py-1 text-[10.5px] font-semibold text-cyan-100 hover:bg-cyan-500/35 cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    <span>저장</span>
                  </a>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {lightboxImage && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`${lightboxImage.fileName} 이미지 크게 보기`}
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="flex max-h-[90vh] max-w-[90vw] flex-col overflow-hidden rounded-xl border border-cyan-400/45 bg-[#0a1020] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-cyan-400/20 px-4 py-2.5">
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-cyan-100">
                  {lightboxImage.fileName}
                </div>
                <div className="truncate font-mono text-[10px] text-slate-400">
                  {lightboxImage.filePath}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <a
                  href={lightboxImage.downloadUrl}
                  download={lightboxImage.fileName}
                  className="inline-flex items-center gap-1 rounded-md border border-cyan-400/50 bg-cyan-500/20 px-2.5 py-1 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-500/35"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>다운로드</span>
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  className="rounded-md p-1 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                  aria-label="이미지 미리보기 닫기"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex items-center justify-center overflow-auto bg-[#050912] p-4">
              <img
                src={lightboxImage.previewUrl}
                alt={lightboxImage.fileName}
                className="max-h-[76vh] max-w-[84vw] object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
