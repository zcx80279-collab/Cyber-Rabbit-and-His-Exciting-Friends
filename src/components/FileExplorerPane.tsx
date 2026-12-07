import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  ClipboardPaste,
  Copy,
  Eye,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Pencil,
  RefreshCw,
  Scissors,
  Trash2,
} from 'lucide-react';

export interface ExplorerEntry {
  name: string;
  kind: 'file' | 'folder';
  size?: number;
  modifiedAt?: string;
  fullPath?: string;
}

export interface ExplorerLocation {
  rootDir: string;
  pathSegments: string[];
  label: string;
}

export interface ClipboardPayload {
  mode: 'copy' | 'cut';
  sourcePaneId: 'center' | 'right';
  rootDir: string;
  pathSegments: string[];
  entries: ExplorerEntry[];
}

export interface FileExplorerPaneProps {
  paneId: 'center' | 'right';
  title: string;
  location: ExplorerLocation | null;
  entries: ExplorerEntry[];
  loading: boolean;
  isWorkMode: boolean;
  /** 반대쪽이 작업 모드면 이미지는 거기서 미리보기만 하고 따로 열지 않는다. */
  previewImages?: boolean;
  clipboard: ClipboardPayload | null;
  onChangeLocation: (loc: ExplorerLocation) => void;
  onRefresh: () => void;
  onToggleWorkMode: () => void;
  onDesignateFiles: () => void;
  onSelectEntryForWorkMode: (entry: ExplorerEntry, loc: ExplorerLocation) => void;
  onClipboardChange: (payload: ClipboardPayload) => void;
  onPasteToPane: (targetLoc: ExplorerLocation) => Promise<void>;
  onDropTransfer: (
    sourcePaneId: 'center' | 'right',
    sourceLoc: ExplorerLocation,
    entries: ExplorerEntry[],
    targetLoc: ExplorerLocation,
    isCopy: boolean
  ) => Promise<void>;
  onExternalFileDrop: (files: File[], targetLoc: ExplorerLocation) => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'warn') => void;
}

function getBridge() {
  return window.cyberRabbitDesktop?.convenienceFiles ?? null;
}

function formatSize(bytes?: number): string {
  if (typeof bytes !== 'number' || Number.isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const FileExplorerPane: React.FC<FileExplorerPaneProps> = ({
  paneId,
  title,
  location,
  entries,
  loading,
  isWorkMode,
  previewImages,
  clipboard,
  onChangeLocation,
  onRefresh,
  onToggleWorkMode,
  onDesignateFiles,
  onSelectEntryForWorkMode,
  onClipboardChange,
  onPasteToPane,
  onDropTransfer,
  onExternalFileDrop,
  onNotify,
}) => {
  const [selectedNames, setSelectedNames] = useState<string[]>([]);
  const [lastAnchorIndex, setLastAnchorIndex] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [isPaneDragOver, setIsPaneDragOver] = useState(false);
  const paneRef = useRef<HTMLElement | null>(null);
  // Electron 은 window.prompt 를 지원하지 않아 자체 입력창을 쓴다.
  const [nameDialog, setNameDialog] = useState<{
    label: string;
    value: string;
    resolve: (value: string | null) => void;
  } | null>(null);
  const askName = (label: string, value: string) =>
    new Promise<string | null>((resolve) => setNameDialog({ label, value, resolve }));
  const closeNameDialog = (value: string | null) => {
    nameDialog?.resolve(value);
    setNameDialog(null);
  };

  useEffect(() => {
    setSelectedNames([]);
    setLastAnchorIndex(null);
  }, [location?.rootDir, location?.pathSegments.join('/')]);

  useEffect(() => {
    const closeMenu = () => setContextMenu(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, []);

  const selectedEntries = entries.filter((e) => selectedNames.includes(e.name));

  const handleOpenGoogleDrive = async () => {
    const bridge = getBridge();
    if (!bridge) {
      onNotify('데스크톱 환경에서만 G:\\ 드라이브를 열 수 있어요.', 'warn');
      return;
    }
    try {
      await bridge.listDirectory({ rootDir: 'G:\\', pathSegments: [] });
      onChangeLocation({ rootDir: 'G:\\', pathSegments: [], label: '구글 드라이브 (G:\\)' });
      onNotify('구글 드라이브 (G:\\)를 열었어요.');
    } catch {
      onNotify('G:\\ 드라이브를 찾을 수 없어요. Google Drive 데스크톱 앱이 실행 중인지 확인해 주세요.', 'warn');
    }
  };

  const handlePickDeviceFolder = async () => {
    const bridge = getBridge();
    if (!bridge) {
      onNotify('데스크톱 환경에서만 기기 폴더를 선택할 수 있어요.', 'warn');
      return;
    }
    try {
      const picked = await bridge.pickDirectory({ title: '기기 폴더 선택', defaultPath: 'D:\\' });
      if (picked && !picked.canceled && picked.dirPath) {
        onChangeLocation({
          rootDir: picked.dirPath,
          pathSegments: [],
          label: picked.name || picked.dirPath,
        });
        onNotify(`「${picked.name || picked.dirPath}」 폴더를 열었어요.`);
      }
    } catch (err: any) {
      onNotify(err?.message || '폴더를 열지 못했어요.', 'warn');
    }
  };

  const handleGoUp = () => {
    if (!location) return;
    if (location.pathSegments.length > 0) {
      onChangeLocation({
        ...location,
        pathSegments: location.pathSegments.slice(0, -1),
      });
    }
  };

  const handleOpenItem = async (entry: ExplorerEntry) => {
    if (!location) return;
    if (entry.kind === 'folder') {
      onChangeLocation({
        ...location,
        pathSegments: [...location.pathSegments, entry.name],
      });
      return;
    }
    if (previewImages && /.(png|jpe?g|gif|webp|bmp|svg)$/i.test(entry.name)) {
      onSelectEntryForWorkMode(entry, location);
      return;
    }
    const bridge = getBridge();
    if (!bridge?.openPath) return;
    try {
      await bridge.openPath({
        rootDir: location.rootDir,
        pathSegments: location.pathSegments,
        name: entry.name,
      });
    } catch (err: any) {
      onNotify(err?.message || '파일을 실행하지 못했어요.', 'warn');
    }
  };

  const handleRenameSelected = useCallback(async () => {
    if (!location || selectedEntries.length !== 1) return;
    const target = selectedEntries[0];
    const nextName = await askName('새 이름을 입력하세요.', target.name);
    if (!nextName || nextName.trim() === target.name) return;
    const bridge = getBridge();
    if (!bridge) return;
    try {
      await bridge.renameEntry({
        rootDir: location.rootDir,
        pathSegments: location.pathSegments,
        oldName: target.name,
        newName: nextName.trim(),
      });
      onRefresh();
      onNotify(`「${nextName.trim()}」(으)로 이름을 변경했어요.`);
    } catch (err: any) {
      onNotify(err?.message || '이름 변경에 실패했어요.', 'warn');
    }
  }, [location, onNotify, onRefresh, selectedEntries]);

  const handleDeleteSelected = useCallback(async () => {
    if (!location || selectedEntries.length === 0) return;
    const msg =
      selectedEntries.length === 1
        ? `「${selectedEntries[0].name}」을(를) 삭제할까요?`
        : `선택한 ${selectedEntries.length}개 항목을 삭제할까요?`;
    if (!window.confirm(msg)) return;
    const bridge = getBridge();
    if (!bridge) return;
    try {
      for (const item of selectedEntries) {
        await bridge.deleteEntry({
          rootDir: location.rootDir,
          pathSegments: location.pathSegments,
          entryName: item.name,
          isFolder: item.kind === 'folder',
        });
      }
      setSelectedNames([]);
      onRefresh();
      onNotify(`${selectedEntries.length}개 항목을 삭제했어요.`);
    } catch (err: any) {
      onNotify(err?.message || '삭제에 실패했어요.', 'warn');
    }
  }, [location, onNotify, onRefresh, selectedEntries]);

  const handleCreateFolder = async () => {
    if (!location) return;
    const folderName = await askName('새 폴더 이름을 입력하세요.', '새 폴더');
    if (!folderName || !folderName.trim()) return;
    const bridge = getBridge();
    if (!bridge) return;
    try {
      await bridge.createDirectory({
        rootDir: location.rootDir,
        pathSegments: location.pathSegments,
        folderName: folderName.trim(),
      });
      onRefresh();
      onNotify(`「${folderName.trim()}」 폴더를 만들었어요.`);
    } catch (err: any) {
      onNotify(err?.message || '폴더 생성에 실패했어요.', 'warn');
    }
  };

  const handleRowClick = (e: React.MouseEvent, entry: ExplorerEntry, index: number) => {
    e.stopPropagation();
    if (e.shiftKey && lastAnchorIndex !== null) {
      const start = Math.min(lastAnchorIndex, index);
      const end = Math.max(lastAnchorIndex, index);
      const rangeNames = entries.slice(start, end + 1).map((item) => item.name);
      setSelectedNames(rangeNames);
    } else if (e.ctrlKey || e.metaKey) {
      setSelectedNames((prev) =>
        prev.includes(entry.name) ? prev.filter((n) => n !== entry.name) : [...prev, entry.name]
      );
      setLastAnchorIndex(index);
    } else {
      setSelectedNames([entry.name]);
      setLastAnchorIndex(index);
      if (entry.kind === 'file' && location) {
        onSelectEntryForWorkMode(entry, location);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'F5') {
      e.preventDefault();
      onRefresh();
      return;
    }
    if (e.key === 'Backspace' && location && location.pathSegments.length > 0) {
      e.preventDefault();
      handleGoUp();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      setSelectedNames(entries.map((item) => item.name));
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && location && selectedEntries.length > 0) {
      e.preventDefault();
      onClipboardChange({
        mode: 'copy',
        sourcePaneId: paneId,
        rootDir: location.rootDir,
        pathSegments: location.pathSegments,
        entries: selectedEntries,
      });
      onNotify(`${selectedEntries.length}개 항목을 복사했어요.`);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x' && location && selectedEntries.length > 0) {
      e.preventDefault();
      onClipboardChange({
        mode: 'cut',
        sourcePaneId: paneId,
        rootDir: location.rootDir,
        pathSegments: location.pathSegments,
        entries: selectedEntries,
      });
      onNotify(`${selectedEntries.length}개 항목을 잘라냈어요.`);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && location && clipboard) {
      e.preventDefault();
      void onPasteToPane(location);
      return;
    }
    if (e.key === 'F2') {
      e.preventDefault();
      void handleRenameSelected();
      return;
    }
    if (e.key === 'Delete') {
      e.preventDefault();
      void handleDeleteSelected();
      return;
    }
    if (e.key === 'Enter' && selectedEntries.length === 1) {
      e.preventDefault();
      void handleOpenItem(selectedEntries[0]);
    }
  };

  const currentPathText = location
    ? [location.rootDir.replace(/\\+$/, ''), ...location.pathSegments].join('\\')
    : '폴더를 선택해 주세요';

  return (
    <section style={{ position: 'relative' }}
      ref={paneRef}
      tabIndex={0}
      className={`conv-panel conv-files${isPaneDragOver ? ' is-dragover' : ''}`}
      aria-label={title}
      onKeyDown={handleKeyDown}
      onClick={() => setSelectedNames([])}
      onContextMenu={(e) => {
        e.preventDefault();
        setContextMenu({ x: e.clientX, y: e.clientY });
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setIsPaneDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsPaneDragOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsPaneDragOver(false);
        setDragOverFolder(null);
        if (!location) return;
        const internalRaw = e.dataTransfer.getData('application/x-magicrabbit-entries');
        if (internalRaw) {
          try {
            const parsed = JSON.parse(internalRaw) as {
              sourcePaneId: 'center' | 'right';
              sourceLoc: ExplorerLocation;
              entries: ExplorerEntry[];
            };
            void onDropTransfer(parsed.sourcePaneId, parsed.sourceLoc, parsed.entries, location, e.ctrlKey);
          } catch {
            // ignore malformed drag payload
          }
          return;
        }
        const droppedFiles = Array.from(e.dataTransfer.files || []);
        if (droppedFiles.length > 0) {
          void onExternalFileDrop(droppedFiles, location);
        }
      }}
    >
      <div className="conv-files-head">
        <h2>
          <Folder /> {title}
        </h2>
        <div style={{ display: 'flex', gap: '4px' }}>
          <button
            type="button"
            className="conv-icon-btn"
            title="상위 폴더"
            aria-label="상위 폴더"
            disabled={!location || location.pathSegments.length === 0}
            onClick={(e) => {
              e.stopPropagation();
              handleGoUp();
            }}
          >
            <ArrowUp />
          </button>
          <button
            type="button"
            className="conv-icon-btn"
            title="새 폴더"
            aria-label="새 폴더"
            disabled={!location}
            onClick={(e) => {
              e.stopPropagation();
              void handleCreateFolder();
            }}
          >
            <FolderPlus />
          </button>
          <button
            type="button"
            className={`conv-icon-btn${loading ? ' is-spinning' : ''}`}
            title="새로고침 (F5)"
            aria-label="새로고침"
            disabled={loading}
            onClick={(e) => {
              e.stopPropagation();
              onRefresh();
            }}
          >
            <RefreshCw />
          </button>
        </div>
      </div>

      <div className="conv-file-actions" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="conv-action-btn" onClick={() => void handleOpenGoogleDrive()}>
          <HardDrive />
          <span>구글 드라이브</span>
        </button>
        <button type="button" className="conv-action-btn" onClick={() => void handlePickDeviceFolder()}>
          <FolderOpen />
          <span>기기 폴더</span>
        </button>
        <button type="button" className="conv-action-btn" onClick={onDesignateFiles}>
          <FilePlus />
          <span>파일 등록</span>
        </button>
        <button
          type="button"
          className={`conv-action-btn${isWorkMode ? ' is-connected' : ''}`}
          onClick={onToggleWorkMode}
        >
          <Eye />
          <span>작업 모드</span>
        </button>
      </div>

      <div className="conv-dropdown-row">
        <div className="conv-location-name-bar" title={currentPathText}>
          <span>{currentPathText}</span>
        </div>
      </div>

      <div className="conv-file-list-wrap">
        <div className="conv-file-list">
          {entries.length > 0 ? (
            entries.map((entry, idx) => {
              const isSelected = selectedNames.includes(entry.name);
              const isFolderDropTarget = entry.kind === 'folder' && dragOverFolder === entry.name;
              return (
                <div
                  key={entry.name}
                  draggable={Boolean(location)}
                  className={`conv-file-row${isSelected ? ' is-selected' : ''}${isFolderDropTarget ? ' is-dragover' : ''}`}
                  style={{
                    backgroundColor: isSelected ? 'rgba(139, 92, 246, 0.28)' : undefined,
                    outline: isFolderDropTarget ? '1px solid #38bdf8' : undefined,
                  }}
                  onClick={(e) => handleRowClick(e, entry, idx)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    void handleOpenItem(entry);
                  }}
                  onDragStart={(e) => {
                    if (!location) return;
                    const dragItems = isSelected && selectedEntries.length > 0 ? selectedEntries : [entry];
                    e.dataTransfer.setData(
                      'application/x-magicrabbit-entries',
                      JSON.stringify({
                        sourcePaneId: paneId,
                        sourceLoc: location,
                        entries: dragItems,
                      })
                    );
                    e.dataTransfer.effectAllowed = 'copyMove';
                  }}
                  onDragOver={(e) => {
                    if (entry.kind === 'folder') {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragOverFolder(entry.name);
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverFolder === entry.name) setDragOverFolder(null);
                  }}
                  onDrop={(e) => {
                    if (entry.kind !== 'folder' || !location) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverFolder(null);
                    const targetLoc: ExplorerLocation = {
                      ...location,
                      pathSegments: [...location.pathSegments, entry.name],
                    };
                    const internalRaw = e.dataTransfer.getData('application/x-magicrabbit-entries');
                    if (internalRaw) {
                      try {
                        const parsed = JSON.parse(internalRaw) as {
                          sourcePaneId: 'center' | 'right';
                          sourceLoc: ExplorerLocation;
                          entries: ExplorerEntry[];
                        };
                        void onDropTransfer(parsed.sourcePaneId, parsed.sourceLoc, parsed.entries, targetLoc, e.ctrlKey);
                      } catch {
                        // ignore
                      }
                    }
                  }}
                >
                  <div className="conv-file-main">
                    <span className="conv-file-icon">{entry.kind === 'folder' ? <Folder /> : <FilePlus />}</span>
                    <div className="conv-file-meta">
                      <strong>{entry.name}</strong>
                      <small>{entry.kind === 'folder' ? '폴더' : formatSize(entry.size)}</small>
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="conv-file-empty">
              <Folder />
              <strong>{loading ? '불러오는 중…' : location ? '이 폴더에는 파일이 없어요.' : '폴더를 선택해 주세요.'}</strong>
              <small>구글 드라이브(G:\) 또는 기기 폴더(D:\)를 열어 파일을 관리하세요.</small>
            </div>
          )}
        </div>
      </div>

      {contextMenu && (
        <div
          className="conv-context-menu"
          style={{
            position: 'fixed',
            top: contextMenu.y,
            left: contextMenu.x,
            zIndex: 9999,
            background: '#16132b',
            border: '1px solid rgba(168, 85, 247, 0.5)',
            borderRadius: '8px',
            padding: '4px',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
            minWidth: '150px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="conv-action-btn"
            disabled={selectedEntries.length !== 1}
            onClick={() => {
              setContextMenu(null);
              if (selectedEntries[0]) void handleOpenItem(selectedEntries[0]);
            }}
          >
            <FolderOpen /> <span>열기</span>
          </button>
          <button
            type="button"
            className="conv-action-btn"
            disabled={!location || selectedEntries.length === 0}
            onClick={() => {
              setContextMenu(null);
              if (location) {
                onClipboardChange({
                  mode: 'copy',
                  sourcePaneId: paneId,
                  rootDir: location.rootDir,
                  pathSegments: location.pathSegments,
                  entries: selectedEntries,
                });
              }
            }}
          >
            <Copy /> <span>복사 (Ctrl+C)</span>
          </button>
          <button
            type="button"
            className="conv-action-btn"
            disabled={!location || selectedEntries.length === 0}
            onClick={() => {
              setContextMenu(null);
              if (location) {
                onClipboardChange({
                  mode: 'cut',
                  sourcePaneId: paneId,
                  rootDir: location.rootDir,
                  pathSegments: location.pathSegments,
                  entries: selectedEntries,
                });
              }
            }}
          >
            <Scissors /> <span>잘라내기 (Ctrl+X)</span>
          </button>
          <button
            type="button"
            className="conv-action-btn"
            disabled={!location || !clipboard}
            onClick={() => {
              setContextMenu(null);
              if (location) void onPasteToPane(location);
            }}
          >
            <ClipboardPaste /> <span>붙여넣기 (Ctrl+V)</span>
          </button>
          <button
            type="button"
            className="conv-action-btn"
            disabled={selectedEntries.length !== 1}
            onClick={() => {
              setContextMenu(null);
              void handleRenameSelected();
            }}
          >
            <Pencil /> <span>이름 변경 (F2)</span>
          </button>
          <button
            type="button"
            className="conv-action-btn"
            disabled={selectedEntries.length === 0}
            onClick={() => {
              setContextMenu(null);
              void handleDeleteSelected();
            }}
          >
            <Trash2 /> <span>삭제 (Del)</span>
          </button>
        </div>
      )}
      {nameDialog && (
        <form
          role="dialog"
          aria-label={nameDialog.label}
          style={{ position: 'absolute', inset: 'auto 12px 12px 12px', zIndex: 60, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: 12, background: '#150d26', border: '1px solid #a855f7', borderRadius: 8 }}
          onSubmit={(e) => {
            e.preventDefault();
            closeNameDialog(nameDialog.value);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') closeNameDialog(null);
          }}
        >
          <span>{nameDialog.label}</span>
          <input
            autoFocus
            style={{ flex: 1, minWidth: 120, color: '#fff', background: '#0b0716', border: '1px solid #6d4c9f', borderRadius: 4, padding: '4px 8px' }}
            value={nameDialog.value}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setNameDialog({ ...nameDialog, value: e.target.value })}
          />
          <button type="submit" className="conv-action-btn">확인</button>
          <button type="button" className="conv-action-btn" onClick={() => closeNameDialog(null)}>취소</button>
        </form>
      )}
    </section>
  );
};
