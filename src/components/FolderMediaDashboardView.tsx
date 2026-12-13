import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Disc3, Film, FolderOpen, Headphones, Image as ImageIcon, ListMusic, Pause, Play, Plus, Settings, SkipBack, SkipForward, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import type { MediaDashboardState, FolderType } from '../utils/idbStorage';
import { SubboardCalendarView } from './SubboardCalendarView';

interface FolderMediaDashboardViewProps {
  folderId: string;
  folders?: Array<{ id: string; name: string; type: FolderType }>;
  onOpenFolder?: (id: string) => void;
  isVisible?: boolean;
  folderName: string;
  folderType?: FolderType;
  mediaDashboardState?: MediaDashboardState;
  onUpdateMediaDashboard?: (updater: (prev: MediaDashboardState) => MediaDashboardState) => void;
  onChangeFolderType?: (type: FolderType) => void;
  onOpenSettings?: () => void;
  bannerImageUrl: string;
  tracks: Array<{ id: string; title: string; artist: string; duration: number; url?: string }>;
  currentTrackIndex: number;
  isPlaying: boolean;
  volume: number;
  isMuted: boolean;
  currentTime: number;
  onTogglePlay: () => void;
  onPrevTrack: () => void;
  onNextTrack: () => void;
  onSelectTrack: (index: number) => void;
  onSeek: (seconds: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onAddTracks?: (files: FileList | File[]) => void;
  onAddMediaFiles?: (files: FileList | File[]) => void;
  onDeleteMediaSlide?: (index: number) => void;
  onPlaySound?: (freq: number, duration?: number) => void;
  autoSlideEnabled?: boolean;
  slideInterval?: number;
  mediaSlides?: string[];
}

const timeLabel = (seconds: number) => `${Math.floor(Math.max(0, seconds) / 60).toString().padStart(2, '0')}:${Math.floor(Math.max(0, seconds) % 60).toString().padStart(2, '0')}`;

const DashboardClock = memo(function DashboardClock({ active }: { active: boolean }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const sync = () => {
      if (timer) clearInterval(timer);
      timer = undefined;
      if (active && !document.hidden) {
        setNow(new Date());
        timer = setInterval(() => setNow(new Date()), 1000);
      }
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [active]);

  return (
    <section className="subboard-clock interior-panel" aria-label="날짜와 시계">
      <img className="subboard-panel-frame subboard-panel-frame--clock" src="/assets/aistudio/subboard_frame_clock.png" alt="" aria-hidden="true" />
      <div className="subboard-date">
        <CalendarDays size={14} />
        {now.toLocaleDateString('sv-SE').replaceAll('-', '.')}
        <span>{now.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase()}</span>
      </div>
      <time dateTime={now.toISOString()}>{now.toLocaleTimeString('en-GB', { hour12: false })}</time>
      <svg className="subboard-clock-line" viewBox="0 0 260 24" aria-hidden="true">
        <path d="M0 14H77L86 9L95 19L105 4L114 22L123 10L132 14H260" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.3" />
        <path d="M0 14H77L86 9L95 19L105 4L114 22L123 10L132 14H260" fill="none" stroke="currentColor" strokeWidth="1.5" className="animate-ecg-scan" />
      </svg>
      <span className="subboard-clock-caption">CYBER RABBIT · LOCAL TIME</span>
    </section>
  );
});

const MediaViewer = memo(function MediaViewer({ slides, active, autoSlide, interval, onFiles, onDelete, onOpenSettings }: {
  slides: string[];
  active: boolean;
  autoSlide: boolean;
  interval: number;
  onFiles?: (files: FileList | File[]) => void;
  onDelete?: (index: number) => void;
  onOpenSettings?: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [running, setRunning] = useState(true);
  const [localVideo, setLocalVideo] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [showPhotoList, setShowPhotoList] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);

  const [source, setSource] = useState<'slides' | 'video'>('slides');
  const [viewMode, setViewMode] = useState<'media' | 'calendar'>('media');

  const currentIndex = index % Math.max(1, slides.length);
  const slide = slides[currentIndex];

  useEffect(() => {
    if (!active || !autoSlide || !running || source !== 'slides' || slides.length < 2) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const sync = () => {
      if (timer) clearInterval(timer);
      timer = undefined;
      if (!document.hidden) {
        timer = setInterval(() => setIndex(i => (i + 1) % slides.length), Math.max(1, interval) * 1000);
      }
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [active, autoSlide, running, source, slides.length, interval]);

  useEffect(() => () => {
    if (localVideo) URL.revokeObjectURL(localVideo);
  }, [localVideo]);

  const addFiles = (files: FileList | File[]) => {
    const arr = Array.from(files);
    const vid = arr.find(f => f.type.startsWith('video/'));
    const pics = arr.filter(f => f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(f.name));
    if (pics.length) { onFiles?.(pics); setSource('slides'); setIndex(0); }
    if (vid) { setLocalVideo(URL.createObjectURL(vid)); setSource('video'); setNotice('로컬 영상은 창을 다시 열면 다시 선택해 주세요.'); }
    if (!vid && !pics.length) setNotice('이미지 또는 영상 파일을 선택해 주세요.');
  };

  const executeDelete = () => {
    if (deleteConfirmation !== null) {
      onDelete?.(deleteConfirmation);
      if (currentIndex >= deleteConfirmation && currentIndex > 0) setIndex(currentIndex - 1);
      setDeleteConfirmation(null);
    }
  };

  return (
    <section
      className="subboard-viewer interior-panel"
      aria-label={viewMode === 'calendar' ? '일정 달력' : '사진과 영상'}
      onDragOver={e => {
        if (viewMode !== 'media') return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onDrop={e => {
        if (viewMode !== 'media') return;
        e.preventDefault();
        e.stopPropagation();
        addFiles(e.dataTransfer.files);
      }}
    >
      <header className="interior-panel-heading">
        <span>
          {viewMode === 'calendar' ? (
            <>
              <CalendarDays size={14} />달력
            </>
          ) : (
            <>
              <Film size={14} />미디어
            </>
          )}
        </span>
        <div>
          <button
            type="button"
            className="subboard-view-toggle-btn"
            data-active-mode={viewMode}
            data-testid="subboard-view-toggle-btn"
            title={viewMode === 'calendar' ? '사진 보기로 전환' : '달력 보기로 전환'}
            aria-label={viewMode === 'calendar' ? '사진 보기로 전환' : '달력 보기로 전환'}
            onClick={() => {
              setShowPhotoList(false);
              setViewMode((prev) => (prev === 'media' ? 'calendar' : 'media'));
            }}
          >
            {viewMode === 'calendar' ? (
              <>
                <ImageIcon size={13} />
                <span>사진</span>
              </>
            ) : (
              <>
                <CalendarDays size={13} />
                <span>달력</span>
              </>
            )}
          </button>
          {viewMode === 'media' && (
            <>
              <button type="button" title="사진 목록 관리" onClick={() => setShowPhotoList(v => !v)}><ListMusic size={16} /></button>
              <button type="button" title="사진·영상 추가" onClick={() => input.current?.click()}><Plus size={16} /></button>
              <button type="button" onClick={() => setShowPhotoList(v => !v)} title="사진 목록 관리 및 설정"><Settings size={14} /></button>
            </>
          )}
        </div>
      </header>

      {viewMode === 'calendar' ? (
        <SubboardCalendarView active={active} />
      ) : (
        <>

      {showPhotoList && (
        <div className="absolute inset-0 z-50 bg-[#070410]/95 p-3.5 flex flex-col animate-in fade-in duration-200">
          <div className="flex justify-between items-center pb-2 border-b border-[#c498db40] mb-2.5">
            <h3 className="text-xs text-[#eacbf6] font-bold flex items-center gap-1.5">
              <ListMusic size={13} className="text-[#e5a2ff]" />
              <span>사진 재생 목록 ({slides.length})</span>
            </h3>
            <div className="flex items-center gap-1.5">
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={() => {
                    setShowPhotoList(false);
                    onOpenSettings();
                  }}
                  className="px-2 py-0.5 text-[10px] rounded bg-[#1d1128] border border-[#c498db40] text-[#d6b3e8] hover:border-[#e5a2ff] hover:text-white"
                  title="OS 환경설정 열기"
                >
                  OS 설정
                </button>
              )}
              <button
                type="button"
                aria-label="목록 닫기"
                onClick={() => setShowPhotoList(false)}
                className="text-[#d6b3e8] hover:text-white p-0.5"
              >
                <X size={16} />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
            {slides.map((s, i) => {
              const isCurrent = source === 'slides' && i === currentIndex;
              const rawName = s.startsWith('data:')
                ? `업로드 이미지 #${i + 1}`
                : decodeURIComponent(s.split('/').pop()?.split('?')[0] || `사진_${i + 1}`);
              return (
                <div
                  key={`${i}-${s.slice(-16)}`}
                  onClick={() => {
                    setSource('slides');
                    setIndex(i);
                    setShowPhotoList(false);
                  }}
                  className={`flex items-center gap-2.5 p-2 rounded transition-colors cursor-pointer border ${
                    isCurrent
                      ? 'bg-[#261538] border-[#e5a2ff] shadow-[inset_0_0_8px_rgba(229,162,255,0.2)]'
                      : 'bg-[#0f091a] border-[#c498db26] hover:bg-[#1a102b] hover:border-[#d6b3e8]'
                  }`}
                >
                  <img src={s} alt={`사진 ${i + 1} 썸네일`} className="w-10 h-10 object-cover rounded border border-[#c498db40] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[#f3e1fc] truncate">사진 {i + 1}</span>
                      {isCurrent && (
                        <span className="px-1.5 py-0.2 rounded text-[8px] bg-[#e5a2ff]/20 border border-[#e5a2ff]/60 text-[#f5d0fe] shrink-0">
                          재생 중
                        </span>
                      )}
                    </div>
                    <p className="text-[9px] text-[#b097c1] truncate">{rawName}</p>
                  </div>
                  <button
                    type="button"
                    title="이 사진 삭제"
                    aria-label={`사진 ${i + 1} 삭제`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteConfirmation(i);
                    }}
                    className="p-1.5 rounded text-rose-300 hover:text-white hover:bg-rose-900/60 transition-colors shrink-0"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {deleteConfirmation !== null && (
        <div
          onClick={() => setDeleteConfirmation(null)}
          className="absolute inset-0 z-[60] bg-black/80 backdrop-blur-[2px] flex items-center justify-center p-4 animate-in fade-in duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#12091e] border-2 border-[#e5a2ff] shadow-[0_0_24px_rgba(229,162,255,0.35)] rounded-lg p-4 w-full max-w-[230px] text-center font-mono"
          >
            <h4 className="text-xs text-[#f8eafb] mb-2 font-bold tracking-wide">사진 삭제 확인</h4>
            <p className="text-[10px] text-[#d4b4e5] mb-4 leading-relaxed">
              선택한 사진(사진 {deleteConfirmation + 1})을 재생 목록에서 제거하시겠습니까?
            </p>
            <div className="flex gap-2 justify-center">
              <button
                type="button"
                onClick={() => setDeleteConfirmation(null)}
                className="px-3 py-1.5 text-[10px] bg-[#1e112d] hover:bg-[#2c1942] border border-[#7c5295] rounded text-[#e5d0f2] cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                onClick={executeDelete}
                className="px-3 py-1.5 text-[10px] bg-rose-900/90 hover:bg-rose-700 border border-rose-400 rounded text-white font-bold cursor-pointer"
              >
                삭제
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="subboard-media-stage">
        {source === 'video' && localVideo ? (
          <video ref={video} src={localVideo} controls preload="metadata" />
        ) : slide ? (
          /^(data:video\/)|\.(mp4|webm)(\?|$)/i.test(slide) ? <video ref={video} src={slide} controls preload="metadata" /> : <img className="subboard-media-image" src={slide} alt="선택한 미디어" decoding="async" />
        ) : (
          <span>사진이나 영상을 추가해 주세요.</span>
        )}
      </div>

      <footer className="subboard-media-controls">
        <div>
          <button type="button" title="이전 사진" disabled={slides.length < 2} onClick={() => { setSource('slides'); setIndex(i => (i - 1 + slides.length) % slides.length); }}><ChevronLeft size={15} /></button>
          <button type="button" title={running ? '사진 자동 재생 일시정지' : '사진 자동 재생'} aria-pressed={running} onClick={() => { setSource('slides'); setRunning(v => !v); }}>
            {running ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <button type="button" title="다음 사진" disabled={slides.length < 2} onClick={() => { setSource('slides'); setIndex(i => (i + 1) % slides.length); }}><ChevronRight size={15} /></button>
          <small>{source === 'slides' ? `${currentIndex + 1} / ${slides.length}` : '로컬 영상'}</small>
          {source === 'slides' && slides.length > 1 && (
            <span className="subboard-slide-dots" aria-hidden="true">
              {slides.slice(0, 8).map((_, i) => (
                <i key={i} data-active={i === currentIndex % Math.min(slides.length, 8)} />
              ))}
            </span>
          )}
        </div>
        <div>
          {onDelete && source === 'slides' && <button type="button" title="현재 사진 삭제" onClick={() => setDeleteConfirmation(currentIndex)}><X size={13} /></button>}
        </div>
      </footer>

      {notice && <p className="subboard-media-notice" role="status">{notice}</p>}
      <input ref={input} type="file" multiple accept="image/*,video/*" hidden onChange={e => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }} />
        </>
      )}
    </section>
  );
});

export const FolderMediaDashboardView: React.FC<FolderMediaDashboardViewProps> = props => {
  const { isVisible = true, bannerImageUrl, mediaSlides, autoSlideEnabled = true, slideInterval = 5, tracks, currentTrackIndex, isPlaying, currentTime, volume, isMuted } = props;
  const [tracksOpen, setTracksOpen] = useState(false);

  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const waveFrameRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const el = waveFrameRef.current;
    if (!el || !isPlaying || !isVisible) {
      if (el) {
        el.style.removeProperty('--beat-scale');
        el.style.removeProperty('--beat-bright');
      }
      return;
    }
    const audioEl = document.querySelector('audio') as (HTMLAudioElement & { __subboardAnalyser?: AnalyserNode }) | null;
    if (!audioEl) return;
    let analyser = audioEl.__subboardAnalyser;
    if (!analyser) {
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
        const src = ctx.createMediaElementSource(audioEl);
        analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        analyser.connect(ctx.destination);
        audioEl.__subboardAnalyser = analyser;
      } catch {
        return;
      }
    }
    const data = new Uint8Array(analyser.frequencyBinCount);
    let raf = 0;
    const tick = () => {
      analyser!.getByteFrequencyData(data);
      let bass = 0;
      for (let i = 0; i < 6; i += 1) bass += data[i] || 0;
      const level = bass / (6 * 255);
      el.style.setProperty('--beat-scale', (0.9 + level * 0.45).toFixed(3));
      el.style.setProperty('--beat-bright', (0.9 + level * 0.55).toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, isVisible]);

  const slides = useMemo(() => mediaSlides?.length ? mediaSlides : [bannerImageUrl || '/assets/aistudio/1793230512950_1__1__1d7eec28.png'], [mediaSlides, bannerImageUrl]);
  const current = tracks[currentTrackIndex] || tracks[0];
  const duration = current?.duration || 0;

  return (
    <div className="cyber-interior subboard-interior" data-interior="subboard">
      <div className="subboard-layout">
        <MediaViewer slides={slides} active={isVisible} autoSlide={autoSlideEnabled} interval={slideInterval} onFiles={props.onAddMediaFiles} onDelete={props.onDeleteMediaSlide} onOpenSettings={props.onOpenSettings} />
        <DashboardClock active={isVisible} />
        <section className="subboard-music interior-panel" data-tracks-open={tracksOpen} aria-label="뮤직 플레이어" onDragOver={e => { e.preventDefault(); e.stopPropagation(); }} onDrop={e => { e.preventDefault(); e.stopPropagation(); props.onAddTracks?.(e.dataTransfer.files); }}>
          <header className="interior-panel-heading">
            <span><Headphones size={14} />뮤직</span>
            <div>
              <button type="button" title="트랙 목록" aria-expanded={tracksOpen} onClick={() => setTracksOpen(v => !v)}><ListMusic size={15} /></button>
              <button type="button" title="음악 폴더 추가" onClick={() => folderInput.current?.click()}><FolderOpen size={14} /></button>
              <button type="button" title="음악 파일 추가" onClick={() => fileInput.current?.click()}><Plus size={16} /></button>
            </div>
          </header>

          <div className="subboard-music-stage">
            <div className="subboard-player-body">
            <div className="subboard-vinyl animate-vinyl" data-playing={isPlaying && isVisible} aria-hidden="true"><Disc3 size={35} /></div>
            <div className="subboard-player-info">
              <small>NOW PLAYING</small>
              <h3>{current?.title || '음악을 추가해 주세요'}</h3>
              <p>{current?.artist || '나만의 플레이리스트'}</p>
              <div className="subboard-wave" data-playing={isPlaying && isVisible} aria-hidden="true">
                {[3, 6, 9, 5, 12, 7, 15, 6, 11, 4, 9, 16, 8, 5, 13, 7, 4, 10, 6, 12, 5, 8, 4, 7, 11, 5, 8, 3].map((h, i) => (
                  <i key={i} style={{ height: h, animationDelay: `${(i % 7) * 0.09}s` }} />
                ))}
              </div>
              <label className="subboard-progress">
                <span className="sr-only">재생 위치</span>
                <input type="range" min={0} max={duration || 1} value={Math.min(currentTime, duration || 1)} disabled={!current} onChange={e => props.onSeek(Number(e.target.value))} />
              </label>
              <div className="subboard-player-time">
                <span>{timeLabel(currentTime)}</span>
                <span>{timeLabel(duration)}</span>
              </div>
              <div className="subboard-player-buttons">
                <button type="button" title="이전 곡" disabled={!tracks.length} onClick={props.onPrevTrack}><SkipBack size={18} /></button>
                <button type="button" title={isPlaying ? '음악 일시정지' : '음악 재생'} disabled={!current} className="subboard-play-button" onClick={props.onTogglePlay}>
                  {isPlaying ? <Pause size={19} /> : <Play size={19} />}
                </button>
                <button type="button" title="다음 곡" disabled={!tracks.length} onClick={props.onNextTrack}><SkipForward size={18} /></button>
              </div>
            </div>
          </div>

          <div className="subboard-volume">
            <button type="button" title={isMuted ? '음소거 해제' : '음소거'} onClick={props.onToggleMute}>
              {isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
            <input type="range" aria-label="음량" min={0} max={1} step={0.01} value={isMuted ? 0 : volume} onChange={e => props.onVolumeChange(Number(e.target.value))} />
            <small>{tracks.length} TRACKS</small>
          </div>
          </div>

          {tracksOpen && (
            <ol className="subboard-track-list">
              {tracks.map((track, i) => (
                <li key={track.id}>
                  <button type="button" aria-current={i === currentTrackIndex ? 'true' : undefined} onClick={() => props.onSelectTrack(i)}>
                    <span>{(i + 1).toString().padStart(2, '0')}</span>
                    {track.title}
                    <small>{timeLabel(track.duration)}</small>
                  </button>
                </li>
              ))}
            </ol>
          )}

          <input ref={fileInput} type="file" hidden multiple accept="audio/*" onChange={e => { if (e.target.files) props.onAddTracks?.(e.target.files); e.target.value = ''; }} />
          <input ref={folderInput} type="file" hidden multiple {...({ webkitdirectory: '', directory: '' } as any)} onChange={e => { if (e.target.files) props.onAddTracks?.(e.target.files); e.target.value = ''; }} />
        </section>
      </div>
    </div>
  );
};
