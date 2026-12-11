import React, { useEffect, useState } from 'react';
import { EyeOff, FileText, Image as ImageIcon, Save } from 'lucide-react';
import type { ExplorerEntry, ExplorerLocation } from './FileExplorerPane';

export interface WorkspaceTargetFile {
  entry: ExplorerEntry;
  location: ExplorerLocation;
}

export interface WorkspaceEditorPaneProps {
  title: string;
  target: WorkspaceTargetFile | null;
  onExitWorkMode: () => void;
  onSaved: () => void;
  onNotify: (msg: string, tone?: 'info' | 'warn') => void;
}

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp']);
const TEXT_EXTS = new Set([
  '.txt',
  '.md',
  '.json',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.css',
  '.html',
  '.log',
  '.csv',
  '.yml',
  '.yaml',
  '.xml',
  '.ini',
  '.env',
]);

function getExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

function getBridge() {
  return window.cyberRabbitDesktop?.convenienceFiles ?? null;
}

export const WorkspaceEditorPane: React.FC<WorkspaceEditorPaneProps> = ({
  title,
  target,
  onExitWorkMode,
  onSaved,
  onNotify,
}) => {
  const [loading, setLoading] = useState(false);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string>('');
  const [dirty, setDirty] = useState(false);
  const [unsupportedReason, setUnsupportedReason] = useState<string | null>(null);

  useEffect(() => {
    let revokedUrl: string | null = null;
    let cancelled = false;

    const loadFile = async () => {
      setImageUrl(null);
      setTextContent('');
      setDirty(false);
      setUnsupportedReason(null);

      if (!target || target.entry.kind !== 'file') return;
      const ext = getExt(target.entry.name);
      const isImage = IMAGE_EXTS.has(ext);
      const isText = TEXT_EXTS.has(ext);
      if (!isImage && !isText) {
        setUnsupportedReason('이미지 또는 텍스트 파일만 작업 모드에서 미리보기·편집할 수 있어요.');
        return;
      }

      const bridge = getBridge();
      if (!bridge?.readFile) {
        setUnsupportedReason('데스크톱 환경에서만 파일을 읽을 수 있어요.');
        return;
      }

      setLoading(true);
      try {
        const res = await bridge.readFile({
          rootDir: target.location.rootDir,
          pathSegments: target.location.pathSegments,
          fileName: target.entry.name,
        });
        if (cancelled) return;
        const bytes = Uint8Array.from(atob(res.dataBase64), (c) => c.charCodeAt(0));
        if (isImage) {
          const blob = new Blob([bytes], { type: /.svg$/i.test(target.entry.name) ? 'image/svg+xml' : 'image/*' });
          revokedUrl = URL.createObjectURL(blob);
          setImageUrl(revokedUrl);
        } else {
          if (bytes.byteLength > 2 * 1024 * 1024) {
            setUnsupportedReason('2MB를 초과하는 텍스트 파일은 안전을 위해 편집기에서 열지 않아요.');
          } else {
            const decoded = new TextDecoder('utf-8').decode(bytes);
            setTextContent(decoded);
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          setUnsupportedReason(err?.message || '파일을 불러오지 못했어요.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadFile();
    return () => {
      cancelled = true;
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [target]);

  const handleSave = async () => {
    if (!target) return;
    const bridge = getBridge();
    if (!bridge?.saveTextFile) return;
    try {
      await bridge.saveTextFile({
        rootDir: target.location.rootDir,
        pathSegments: target.location.pathSegments,
        name: target.entry.name,
        content: textContent,
      });
      setDirty(false);
      onSaved();
      onNotify(`「${target.entry.name}」을(를) 저장했어요.`);
    } catch (err: any) {
      onNotify(err?.message || '파일 저장에 실패했어요.', 'warn');
    }
  };

  const ext = target ? getExt(target.entry.name) : '';
  const isImage = IMAGE_EXTS.has(ext);

  return (
    <section className="conv-panel conv-files" aria-label={`${title} 작업 모드`}>
      <div className="conv-files-head">
        <h2>
          {isImage ? <ImageIcon /> : <FileText />} {title} · 작업 모드
        </h2>
        <div style={{ display: 'flex', gap: '6px' }}>
          {target && !isImage && !unsupportedReason && (
            <button
              type="button"
              className="conv-action-btn"
              disabled={!dirty || loading}
              onClick={() => void handleSave()}
              title="저장 (Ctrl+S)"
            >
              <Save />
              <span>저장</span>
            </button>
          )}
          <button type="button" className="conv-action-btn is-connected" onClick={onExitWorkMode}>
            <EyeOff />
            <span>작업 모드 해제</span>
          </button>
        </div>
      </div>

      <div className="conv-dropdown-row">
        <div className="conv-location-name-bar">
          <span>
            {target
              ? `${target.entry.name}${dirty ? ' *' : ''}`
              : '반대쪽 패널에서 이미지나 텍스트 파일을 선택해 주세요'}
          </span>
        </div>
      </div>

      <div className="conv-file-list-wrap" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
        {loading ? (
          <div className="conv-file-empty">
            <strong>파일을 불러오는 중…</strong>
          </div>
        ) : !target ? (
          <div className="conv-file-empty">
            <FileText />
            <strong>선택된 파일이 없어요.</strong>
            <small>반대쪽 파일 관리 영역에서 파일을 클릭하면 여기에 표시됩니다.</small>
          </div>
        ) : unsupportedReason ? (
          <div className="conv-file-empty">
            <strong>미리보기 불가</strong>
            <small>{unsupportedReason}</small>
          </div>
        ) : isImage && imageUrl ? (
          <div
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '12px',
              overflow: 'auto',
            }}
          >
            <img
              src={imageUrl}
              alt={target.entry.name}
              title="누르면 이미지 파일을 열어요"
              onClick={() => {
                void getBridge()
                  ?.openPath({
                    rootDir: target.location.rootDir,
                    pathSegments: target.location.pathSegments,
                    name: target.entry.name,
                  })
                  .catch((err: Error) => onNotify(err.message, 'warn'));
              }}
              style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: '8px', cursor: 'pointer' }}
            />
          </div>
        ) : (
          <textarea
            value={textContent}
            onChange={(e) => {
              setTextContent(e.target.value);
              setDirty(true);
            }}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                void handleSave();
              }
            }}
            spellCheck={false}
            style={{
              flex: 1,
              width: '100%',
              minHeight: '320px',
              resize: 'none',
              background: 'rgba(12, 10, 26, 0.75)',
              color: '#f3e8ff',
              border: '1px solid rgba(168, 85, 247, 0.35)',
              borderRadius: '8px',
              padding: '12px',
              fontFamily: 'Consolas, Monaco, monospace',
              fontSize: '13px',
              lineHeight: 1.5,
              outline: 'none',
            }}
          />
        )}
      </div>
    </section>
  );
};
