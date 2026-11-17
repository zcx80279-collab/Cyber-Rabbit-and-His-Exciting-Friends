import {WindowContentBoundary} from './WindowContentBoundary';
import {logActivity} from './DesktopTools';
import { CYBER_FRAMES, getFolderFrame, cyberFrameStyle, CyberFrameMark, CyberFrameOrnaments, CyberFrameFooter } from './CyberWindowFrame';
import React, { useRef, useState, useEffect } from 'react';
import {
  FileText,
  Pencil,
  Settings,
  X,
} from 'lucide-react';
import {
  useWindowManager,
  createDefaultFolderWindowState,
} from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import { FolderType, BookmarkLink, MediaDashboardState } from '../utils/idbStorage';
import { FolderPhotoAlbumView } from './FolderPhotoAlbumView';
import { FolderLinkCollectionView } from './FolderLinkCollectionView';
import { FolderMediaDashboardView } from './FolderMediaDashboardView';
import {LazyArchiveView} from './LazyArchiveView';
import { FolderUnclassifiedScrapView } from './FolderUnclassifiedScrapView';

export interface FolderItem {
  id: string;
  name: string;
  category: string;
  type: FolderType;
}

interface FolderWindowModalProps {
  windowId: string;
  folder: FolderItem;
  editingFolderId: string | null;
  editingFolderName: string;
  onStartEditingFolder: (folder: { id: string; name: string }) => void;
  onChangeEditingFolderName: (val: string) => void;
  onSaveEditingFolder: () => void;
  onChangeFolderType: (folderId: string, newType: FolderType) => void;
  bookmarks: BookmarkLink[];
  onAddBookmark: (data: {
    title: string;
    url: string;
    description?: string;
    tags?: string[];
    folderId?: string;
  }) => void;
  onDeleteBookmark: (id: string) => void;
  onAddLore: (data: {
    title: string;
    summary: string;
    folderId?: string;
    tags?: string[];
  }) => void;
  mediaDashboardState: MediaDashboardState;
  onUpdateMediaDashboard: (updater: (prev: MediaDashboardState) => MediaDashboardState) => void;
  tracks: Array<{ id: string; title: string; artist: string; duration: number; url?: string }>;
  currentTrackIndex: number;
  isPlaying: boolean;
  volume: number;
  isMuted: boolean;
  currentTime: number;
  onTogglePlay: () => void;
  onPrevTrack: () => void;
  onNextTrack: () => void;
  onSelectTrack: (idx: number) => void;
  onOpenSettings: () => void;
  bannerImageUrl: string;
  characterImageUrl?: string | null;
  onUpdateCharacterImage?: (dataUrl: string) => void;
  onSeek: (sec: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onAddTracks: (files: FileList | File[]) => void;
  onAddMediaFiles?: (files: FileList | File[]) => void;
  onDeleteMediaSlide?: (index: number) => void;
  onPlaySound: (freq?: number, duration?: number) => void;
  autoSlideEnabled: boolean;
  onToggleAutoSlide: () => void;
  slideInterval: number;
  onSelectSlideInterval: (sec: number) => void;
  mediaSlides: string[];
  onTriggerMediaAdd: () => void;
  folders: FolderItem[];
  onPickSaveFile?: () => void;
  onDirectSave?: () => void;
  onExportBackup?: () => void;
  onTriggerRestoreBackup?: () => void;
  linkedFileName?: string | null;
}

export const FolderWindowModal: React.FC<FolderWindowModalProps> = ({
  windowId,
  folder,
  editingFolderId,
  editingFolderName,
  onStartEditingFolder,
  onChangeEditingFolderName,
  onSaveEditingFolder,
  onChangeFolderType,
  bookmarks,
  onAddBookmark,
  onDeleteBookmark,
  onAddLore,
  mediaDashboardState,
  onUpdateMediaDashboard,
  tracks,
  currentTrackIndex,
  isPlaying,
  volume,
  isMuted,
  currentTime,
  onTogglePlay,
  onPrevTrack,
  onNextTrack,
  onSelectTrack,
  onOpenSettings,
  bannerImageUrl,
  characterImageUrl,
  onUpdateCharacterImage,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onAddTracks,
  onAddMediaFiles,
  onDeleteMediaSlide,
  onPlaySound,
  autoSlideEnabled,
  onToggleAutoSlide,
  slideInterval,
  onSelectSlideInterval,
  mediaSlides,
  onTriggerMediaAdd,
  folders,
  onPickSaveFile,
  onDirectSave,
  onExportBackup,
  onTriggerRestoreBackup,
  linkedFileName,
}) => {
  const {
    windows,
    closeWindow,
    bringToFront,
    isWindowFocused,
    openWindow,
  } = useWindowManager();

  const windowRef = useRef<HTMLDivElement | null>(null);

  const windowState = windows[windowId] || createDefaultFolderWindowState(windowId, folder.name);
  const isFocused = isWindowFocused(windowId);

  const { isDragging, titleBarProps, windowStyle } = useDraggableWindow(windowId, windowRef, {
    onPlaySound,
  });

  const { resizeHandles, isResizing } = useResizableWindow(windowId, windowRef);

  const [isAttrDropdownOpen, setIsAttrDropdownOpen] = useState(false);
  const [isPageEditable, setIsPageEditable] = useState(false);

  if (!windowState.isOpen) return null;

  const frameKind = getFolderFrame(folder.type, folder.name);
  const frame = CYBER_FRAMES[frameKind];
  const activeViewMode = frameKind === 'profile' ? 'archive' : frameKind === 'subboard' ? 'media' : frameKind;

  return (
    <div
      ref={windowRef}
      data-window-id={windowId}
      data-frame-kind={frameKind}
      onDoubleClick={(e) => e.stopPropagation()}
      onChangeCapture={(e) => { const input=e.target as HTMLInputElement; if(input.type === "file" && input.files?.length) logActivity(`${folder.name}에서 파일 ${input.files.length}개 추가`); }}
      onFocusCapture={(e) => { const input=e.target as HTMLInputElement; if(input.tagName === "INPUT" || input.tagName === "TEXTAREA") input.dataset.activityInitial=input.value; }}
      onBlurCapture={(e) => { const input=e.target as HTMLInputElement; if ((input.tagName === "INPUT" || input.tagName === "TEXTAREA") && input.type !== "file" && !/검색|search/i.test(input.placeholder || "") && input.dataset.activityInitial !== input.value) { logActivity(`${folder.name}에서 내용 수정`); input.dataset.activityInitial=input.value; } }}
      onMouseDown={() => {
        bringToFront(windowId);
      }}
      onTouchStart={() => {
        bringToFront(windowId);
      }}
      style={{
        ...windowStyle,
        width: windowState.isMaximized ? undefined : `${windowState.size.width}px`,
        height: windowState.isMaximized ? undefined : `${windowState.size.height}px`,
        maxWidth: 'calc(100vw - 12px)',
        maxHeight: 'calc(100dvh - 60px)',
        resize: 'none',
        overflow: 'visible',
      }}
      className={`fixed pointer-events-auto select-none transform ${
        isDragging || isResizing ? 'transition-none select-none' : 'transition-opacity duration-100 ease-out'
      } ${
        windowState.isMinimized
          ? 'opacity-0 scale-95 pointer-events-none hidden'
          : 'opacity-100 scale-100'
      } inset-2 sm:inset-4 bottom-16`}
    >
      <div
        className={`relative w-full h-full flex flex-col ${
          windowState.isMaximized ? 'h-[calc(100dvh-5.5rem)]' : 'h-full'
        }`}
      >
        <div
          style={cyberFrameStyle(frameKind)}
          data-focused={isFocused}
          data-frame={frameKind}
          className="cyber-window-shell relative h-full min-h-0 flex flex-col overflow-hidden"
        >
          <div
            className="relative flex flex-col flex-1 min-h-0 max-h-full p-2"
          >
            <CyberFrameOrnaments kind={frameKind} />
            <div
              onPointerDown={titleBarProps.onPointerDown}
              onMouseDown={titleBarProps.onMouseDown}
              onTouchStart={titleBarProps.onTouchStart}
              onDoubleClick={titleBarProps.onDoubleClick}
              style={titleBarProps.style}
              title={titleBarProps.title}
              className={`cyber-window-titlebar relative z-40 flex items-center justify-between gap-2 shrink-0 ${titleBarProps.className}`}
            >
              {(folder.type === 'archive' || folder.name === '아카이브') ? (
                <>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-5 h-5 rounded border border-cyan-400/60 bg-cyan-950/40 flex items-center justify-center text-cyan-300 text-xs shadow-[0_0_8px_rgba(0,243,255,0.4)]">
                      ◇
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs sm:text-sm font-black text-cyan-300 tracking-wider drop-shadow-[0_0_8px_rgba(0,243,255,0.6)] truncate">
                          OMNIS_CORE // 월드 아카이브
                        </span>
                      </div>
                      <div className="text-[9px] font-mono tracking-widest text-cyan-400/80">
                        WORLD ARCHIVE &gt; MULTIVERSE
                      </div>
                    </div>
                  </div>
                  <div
                    className="cyber-window-controls relative z-[48] flex items-center gap-1.5 shrink-0"
                    data-no-drag="true"
                    onPointerDown={e => e.stopPropagation()}
                    onMouseDown={e => e.stopPropagation()}
                    onTouchStart={e => e.stopPropagation()}
                    onDoubleClick={e => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); if (frameKind === 'profile' || frameKind === 'archive') window.dispatchEvent(new CustomEvent('omnis-archive-navigate', { detail: 'profile' })); closeWindow(windowId); }}
                      title="닫기 (✕)"
                      aria-label={`${folder.name} 창 닫기`}
                      className="cyber-window-control cyber-window-close"
                    >
                      <X size={17} />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2 min-w-0">
                    <CyberFrameMark kind={frameKind} />
                    <div className="min-w-0">
                      <div className="cyber-window-eyebrow">OMNIS_CORE <span>// {frame.english}</span></div>
                      {editingFolderId === folder.id ? (
                        <form onSubmit={e => { e.preventDefault(); onSaveEditingFolder(); }} data-no-drag="true"
                          onPointerDown={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()}>
                          <input aria-label="폴더 이름" value={editingFolderName} onChange={e => onChangeEditingFolderName(e.target.value)}
                            onBlur={onSaveEditingFolder} autoFocus className="cyber-window-name-input" />
                        </form>
                      ) : (
                        <h2 className="cyber-window-name truncate" title={folder.name}>{folder.name}</h2>
                      )}
                    </div>
                  </div>
                  <div className="cyber-window-controls relative z-[48] flex items-center gap-1.5 shrink-0" data-no-drag="true"
                    onPointerDown={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                    <button type="button" onClick={e => { e.stopPropagation(); if (frameKind === 'profile' || frameKind === 'archive') window.dispatchEvent(new CustomEvent('omnis-archive-navigate', { detail: 'profile' })); closeWindow(windowId); }}
                      title="닫기 (✕)" aria-label={`${folder.name} 창 닫기`} className="cyber-window-control cyber-window-close"><X size={17} /></button>
                  </div>
                </>
              )}
            </div>

            {!(folder.type === 'archive' || folder.name === '아카이브') && (
              <div className="cyber-window-toolbar relative z-30 flex items-center justify-between gap-2 shrink-0">
                <span className="cyber-window-module"><span aria-hidden="true">◇</span> {frame.english}</span>
                <div className="flex items-center gap-1 min-w-0">
                  <button type="button" onClick={() => onStartEditingFolder(folder)} title="타이틀 수정" className="cyber-window-tool"><Pencil size={12} /><span className="hidden sm:inline">이름</span></button>
                  <button type="button" onClick={() => setIsPageEditable(prev => !prev)} aria-pressed={isPageEditable}
                    title="문서 편집 모드 토글" className="cyber-window-tool"><FileText size={12} /><span>문서 편집</span></button>
                  <div className="relative">
                    <button type="button" onClick={() => setIsAttrDropdownOpen(prev => !prev)} aria-expanded={isAttrDropdownOpen}
                      title="폴더 속성 변경" className="cyber-window-tool"><Settings size={12} /><span>폴더 속성 ▾</span></button>
                    {isAttrDropdownOpen && (
                      <div className="cyber-window-attribute-menu absolute right-0 top-full mt-1 w-40 z-50 p-1">
                        {([
                          { type: 'media_dashboard' as FolderType, label: '서브보드 / 미디어' },
                          { type: 'gallery' as FolderType, label: '사진첩' },
                          { type: 'link' as FolderType, label: '자료수집 / 링크' },
                          { type: 'unclassified' as FolderType, label: '미분류' },
                          { type: 'archive' as FolderType, label: '아카이브 / 설정집' },
                        ]).map(opt => (
                          <button key={opt.type} type="button" aria-pressed={folder.type === opt.type}
                            onClick={() => { setIsAttrDropdownOpen(false); onChangeFolderType(folder.id, opt.type); }}
                            className="cyber-window-attribute-option">{opt.label}</button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div
              className="cyber-window-workspace cyber-themed-content flex-1 flex flex-col min-h-0 overflow-hidden outline-none"
              contentEditable={isPageEditable}
              suppressContentEditableWarning={true}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  if (onAddMediaFiles) {
                    onAddMediaFiles(e.dataTransfer.files);
                  } else {
                    onAddTracks(e.dataTransfer.files);
                  }
                }
              }}
            >
              <input
                type="file"
                className="hidden"
                id={`file-upload-input-${windowId}`}
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    if (onAddMediaFiles) {
                      onAddMediaFiles(e.target.files);
                    } else {
                      onAddTracks(e.target.files);
                    }
                  }
                }}
              />
              <WindowContentBoundary key={`${folder.id}:${activeViewMode}`}>
              {activeViewMode === 'gallery' && (
                <FolderPhotoAlbumView folderName={folder.name} onPlaySound={onPlaySound} />
              )}

              {activeViewMode === 'link' && (
                <FolderLinkCollectionView
                  folderId={folder.id}
                  folderName={folder.name}
                  bookmarks={bookmarks}
                  onAddBookmark={data => onAddBookmark({...data, folderId: folder.id})}
                  onDeleteBookmark={onDeleteBookmark}
                  onPlaySound={onPlaySound}
                />
              )}

              {activeViewMode === 'unclassified' && (
                <FolderUnclassifiedScrapView
                  folderId={folder.id}
                  folderName={folder.name}
                  folders={folders}
                  minimal={true}
                  onChangeFolderType={(type) => onChangeFolderType(folder.id, type)}
                  onAddBookmark={onAddBookmark}
                  onAddLore={onAddLore}
                  onPlaySound={onPlaySound}
                />
              )}

              {activeViewMode === 'media' && (
                <FolderMediaDashboardView
                  folderId={folder.id}
                  folderName={folder.name}
                  folderType={folder.type}
                  folders={folders}
                  onOpenFolder={openWindow}
                  isVisible={!windowState.isMinimized}
                  mediaDashboardState={mediaDashboardState}
                  onUpdateMediaDashboard={onUpdateMediaDashboard}
                  tracks={tracks}
                  currentTrackIndex={currentTrackIndex}
                  isPlaying={isPlaying}
                  volume={volume}
                  isMuted={isMuted}
                  currentTime={currentTime}
                  onTogglePlay={onTogglePlay}
                  onPrevTrack={onPrevTrack}
                  onNextTrack={onNextTrack}
                  onSelectTrack={onSelectTrack}
                  onChangeFolderType={(type) => onChangeFolderType(folder.id, type)}
                  onOpenSettings={onOpenSettings}
                  bannerImageUrl={bannerImageUrl}
                  onSeek={onSeek}
                  onVolumeChange={onVolumeChange}
                  onToggleMute={onToggleMute}
                  onAddTracks={onAddTracks}
                  onAddMediaFiles={onAddMediaFiles}
                  onDeleteMediaSlide={onDeleteMediaSlide}
                  onPlaySound={onPlaySound}
                  autoSlideEnabled={autoSlideEnabled}
                  slideInterval={slideInterval}
                  mediaSlides={mediaSlides}
                />
              )}

              {activeViewMode === 'archive' && (
                <LazyArchiveView
                  initialView={frameKind === 'profile' ? 'profile_detail' : 'index'}
                  folderName={folder.name}
                  characterImageUrl={characterImageUrl}
                  onUpdateCharacterImage={onUpdateCharacterImage}
                  onPlaySound={onPlaySound}
                  onAddBookmark={onAddBookmark}
                  onAddLore={onAddLore}
                  folders={folders}
                  isDocEditMode={isPageEditable}
                  setIsDocEditMode={setIsPageEditable}
                />
              )}
              </WindowContentBoundary>
            </div>
            <CyberFrameFooter kind={frameKind} />
          </div>
        </div>
      </div>

      {!windowState.isMaximized && !windowState.isPinned && resizeHandles}
    </div>
  );
};
