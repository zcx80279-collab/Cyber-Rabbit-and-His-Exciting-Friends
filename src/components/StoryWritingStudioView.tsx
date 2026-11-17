import {downloadBlob} from '../utils/backup';
import {readStoredList, persistStoredList} from '../utils/storedList';
import React, { useState, useEffect, useRef } from 'react';
import {
  Feather,
  BookOpen,
  List,
  Edit3,
  FileText,
  Folder,
  Sparkles,
  Bookmark,
  Tag,
  Layers,
  Undo2,
  Redo2,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  ListOrdered,
  ListChecks,
  Link,
  Image as ImageIcon,
  Quote,
  Code,
  Maximize2,
  Minimize2,
  ExternalLink,
  Target,
  Save,
  Hash,
  CheckCircle2,
  Eye,
  Download,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Bot,
  X,
  Check,
  Zap,
  Wand2,
  Heading,
  Copy,
  ArrowLeft,
  Plus,
  Trash2,
  Search,
  Upload,
  ArrowUp,
  ArrowDown,
  Globe,
  User,
  Shield,
  FileCode,
  Music,
  Maximize,
} from 'lucide-react';

export interface ChapterItem {
  id: string;
  title: string;
  content: string;
  wordCount: number;
  lastSaved: string;
}

export interface SettingNote {
  id: string;
  title: string;
  category: 'CHARACTER' | 'WORLD' | 'PLOT' | 'ITEM' | 'GENERAL';
  tags: string[];
  content: string;
  updatedAt: string;
}

export interface LibraryItem {
  id: string;
  title: string;
  type: 'image' | 'document' | 'audio';
  url: string;
  description: string;
  tags: string[];
  createdAt: string;
}

const DEFAULT_CHAPTERS: ChapterItem[] = [
  {
    id: 'ch-1',
    title: '제 1장 - 네온 에메랄드',
    content: `네오 에메랄드 섹터의 0번 디렉터리는 언제나 차가운 녹색 비의 소음으로 가득했다.\n\n시리아나는 손목 덱의 터치 인터페이스를 탭하여 방화벽 보안 프로토콜을 우회했다. 듀얼 토끼귀 형태의 센서 유닛이 미세한 진동과 함께 파장을 증폭했다.\n\n"준비됐어, OMNIS. 방화벽 너머의 억압된 노드를 개방할게."`,
    wordCount: 168,
    lastSaved: '10:18:22',
  },
  {
    id: 'ch-2',
    title: '제 2장 - 방화벽 돌파',
    content: `섹터 07 보안 메인프레임의 인크립션 방어선이 붉은색 시그널과 함께 요동쳤다.\n\n"경고: 허가되지 않은 신경망 액세스 탐지."\n\n하지만 시리아나의 표정은 침착했다. 그녀의 자수정빛 보라색 눈동자에 홀로그램 스트림이 구세계의 패치 코드를 고속으로 연산해내기 시작했다.`,
    wordCount: 142,
    lastSaved: '10:21:05',
  },
  {
    id: 'ch-3',
    title: '제 3장 - 접속자',
    content: `여기에 이야기를 작성하세요...\n\n어둠 속에서 반짝이는 라임 그린 시그널은 단순한 신호가 아니었다. 그것은 소실된 구세계의 기억이자, 이 도시에 숨겨진 마지막 아카이브의 열쇠였다.\n\n시리아나는 천천히 잭을 연결했다. 신경 싱크율 99.8%. 시야 전체가 에메랄드빛 홀로그램 데이터 스트림으로 물들어갔다.`,
    wordCount: 154,
    lastSaved: '10:24:17',
  },
  {
    id: 'ch-4',
    title: '제 4장 - 심층 데이터',
    content: `크리스탈 타워 지하 120미터에 위치한 데이터 코어 파편.\n\n오래된 텍스트와 이미지 레퍼런스들이 수면 위로 떠올랐다. OMNIS 하이퍼바이저가 자동 백업을 시작한다.`,
    wordCount: 89,
    lastSaved: '09:45:10',
  },
];

const DEFAULT_SETTING_NOTES: SettingNote[] = [
  {
    id: 'note-1',
    title: '시리아나 (SIRIANA) 캐릭터 외형 & 반응 어조',
    category: 'CHARACTER',
    tags: ['#시리아나', '#라임헤어', '#보라눈동자', '#토끼귀'],
    content: `선명한 라임 그린(Lime Green) 레이어드 헤어와 자수정빛 보라색(Amethyst Purple) 옵티컬 홍채.\n시그니처 토끼귀 무선 센서 유닛과 오버핏 화이트 테크웨어 자켓 착용.\n쿨하고 직관적인 독립 넷러너 말투 사용.`,
    updatedAt: '2026.10.31',
  },
  {
    id: 'note-2',
    title: '네오 에메랄드 섹터 0번 디렉터리 방화벽',
    category: 'WORLD',
    tags: ['#네오에메랄드', '#보안망', '#0번디렉터리'],
    content: `메가코프 기업 메인프레임과 분리된 구세계 서버 팜 지하 구역.\n초고밀도 네온 에너지 흐름과 백그라운드 퀀텀 암호화로 보호되는 아카이브 봉인 지역.`,
    updatedAt: '2026.10.30',
  },
  {
    id: 'note-3',
    title: 'OMNIS_CORE 신경망 싱크 하이퍼바이저',
    category: 'ITEM',
    tags: ['#OMNIS', '#파트너AI', '#싱크율'],
    content: `시리아나의 토끼귀 수신기 유닛과 상시 연동되는 백그라운드 지원 AI.\n신경 싱크율 99.8% 달성 시 광학 배리어 전개 및 데이터 디코딩 처리 속도 300% 오버클럭.`,
    updatedAt: '2026.10.29',
  },
  {
    id: 'note-4',
    title: '크리스탈 타워 지하 침투 작전 복선',
    category: 'PLOT',
    tags: ['#복선', '#크리스탈타워', '#섹터07'],
    content: `크로노스 아카이브 기록원과의 무선 비밀 거래 약조.\n섹터 07 보안 센티널 부대의 추적을 피해 데이터 코어를 탈환해야 함.`,
    updatedAt: '2026.10.28',
  },
];

const DEFAULT_LIBRARY_ITEMS: LibraryItem[] = [
  {
    id: 'lib-1',
    title: '시리아나 공식 메인 스탠딩 레퍼런스',
    type: 'image',
    url: '/assets/aistudio/1793230512950_1__1__1d7eec28.png',
    description: '라임 헤어와 보라 눈동자, 화이트 테크웨어 자켓 콘셉트 일러스트',
    tags: ['#일러스트', '#캐릭터', '#시리아나'],
    createdAt: '2026.10.31',
  },
  {
    id: 'lib-2',
    title: '네오 에메랄드 전경 & 타워 콘셉트 아트',
    type: 'image',
    url: '/assets/aistudio/1793250877272_856726df.png',
    description: '고밀도 네온 그린 라이트가 흐르는 야경 지구 비주얼',
    tags: ['#배경', '#네온', '#에메랄드'],
    createdAt: '2026.10.30',
  },
  {
    id: 'lib-3',
    title: '신목의 나라 - 엘리시움 부유 대륙',
    type: 'image',
    url: '/assets/aistudio/file_000000008fa48206be610601eaafcb9c_ea5625b2.png',
    description: '기술과 신비롭고 거대한 세계관 세계의 주 배경 비주얼',
    tags: ['#세계관', '#엘리시움', '#성목'],
    createdAt: '2026.10.28',
  },
];

interface StoryWritingStudioViewProps {
  onBack?: () => void;
  onPlaySound?: (freq: number, duration?: number) => void;
}

const storyReaders = {
  chapters: () => readStoredList<ChapterItem>('omnis_story_writing_chapters', DEFAULT_CHAPTERS, v => v && typeof v.id === 'string' && typeof v.title === 'string' && typeof v.content === 'string' ? {...v, wordCount: Number.isFinite(v.wordCount) ? v.wordCount : v.content.length, lastSaved: typeof v.lastSaved === 'string' ? v.lastSaved : ''} : null),
  notes: () => readStoredList<SettingNote>('omnis_story_setting_notes', DEFAULT_SETTING_NOTES, v => v && typeof v.id === 'string' && typeof v.title === 'string' && typeof v.content === 'string' ? {...v, category: ['CHARACTER','WORLD','PLOT','ITEM','GENERAL'].includes(v.category) ? v.category : 'GENERAL', tags: Array.isArray(v.tags) ? v.tags.filter((t: unknown) => typeof t === 'string') : [], updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : ''} : null),
  library: () => readStoredList<LibraryItem>('omnis_story_library_items', DEFAULT_LIBRARY_ITEMS, v => v && typeof v.id === 'string' && typeof v.title === 'string' ? {...v, type: ['image','document','audio'].includes(v.type) ? v.type : 'document', url: typeof v.url === 'string' ? v.url : '', description: typeof v.description === 'string' ? v.description : '', tags: Array.isArray(v.tags) ? v.tags.filter((t: unknown) => typeof t === 'string') : [], createdAt: typeof v.createdAt === 'string' ? v.createdAt : ''} : null),
};
const emptyChapter: ChapterItem = {id: 'draft-empty', title: '새 원고', content: '', wordCount: 0, lastSaved: ''};

export const StoryWritingStudioView: React.FC<StoryWritingStudioViewProps> = ({
  onBack,
  onPlaySound,
}) => {
  // Sidebar Tab State
  const [activeTab, setActiveTab] = useState<
    'info' | 'chapters' | 'write' | 'notes' | 'library'
  >('write');

  // Chapter & Content State
  const [loaded] = useState(() => ({chapters: storyReaders.chapters(), notes: storyReaders.notes(), library: storyReaders.library()}));
  const issues = useRef<Record<string, string>>({'omnis_story_writing_chapters': loaded.chapters.issue, 'omnis_story_setting_notes': loaded.notes.issue, 'omnis_story_library_items': loaded.library.issue});
  const [storageIssue, setStorageIssue] = useState(Object.values(issues.current).filter(Boolean).join(' · '));
  const saveStoryList = (key: string, data: unknown) => {
    try {persistStoredList(key, data, issues.current[key]); setStorageIssue(Object.values(issues.current).filter(Boolean).join(' · '));}
    catch (error) {setStorageIssue(error instanceof Error ? error.message : '원고 저장에 실패했어요.'); throw error;}
  };
  const [chapters, setChapters] = useState<ChapterItem[]>(() => loaded.chapters.items.length ? loaded.chapters.items : [emptyChapter]);
  const [currentChapterId, setCurrentChapterId] = useState<string>(() => chapters.find(c => c.id === 'ch-3')?.id || chapters[0]?.id || 'ch-1');
  const [text, setText] = useState<string>(() => {
    const ch = chapters.find((c) => c.id === currentChapterId) || chapters[0];
    return ch?.content || '';
  });

  // Setting Notes State
  const [notes, setNotes] = useState<SettingNote[]>(loaded.notes.items);
  const [noteCategoryFilter, setNoteCategoryFilter] = useState<string>('ALL');
  const [noteSearchQuery, setNoteSearchQuery] = useState<string>('');
  const [showAddNoteModal, setShowAddNoteModal] = useState<boolean>(false);
  const [newNoteTitle, setNewNoteTitle] = useState<string>('');
  const [newNoteCategory, setNewNoteCategory] = useState<SettingNote['category']>('CHARACTER');
  const [newNoteTags, setNewNoteTags] = useState<string>('#시리아나 #설정');
  const [newNoteContent, setNewNoteContent] = useState<string>('');

  // Library Items State
  const [libraryItems, setLibraryItems] = useState<LibraryItem[]>(loaded.library.items);
  const [libraryTypeFilter, setLibraryTypeFilter] = useState<string>('all');
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const libraryFileInputRef = useRef<HTMLInputElement | null>(null);

  // New Chapter Modal State
  const [showAddChapterModal, setShowAddChapterModal] = useState<boolean>(false);
  const [newChapterTitle, setNewChapterTitle] = useState<string>('');

  // Toggles State
  const [isFocusMode, setIsFocusMode] = useState<boolean>(false);
  const [isAutoSave, setIsAutoSave] = useState<boolean>(true);
  const [showWordCount, setShowWordCount] = useState<boolean>(true);
  const [isSpellCheck, setIsSpellCheck] = useState<boolean>(false);

  // Status & Utility States
  const [lastSavedTime, setLastSavedTime] = useState<string>(() => chapters.find(c => c.id === currentChapterId)?.lastSaved || '');
  const [showExportModal, setShowExportModal] = useState<boolean>(false);
  const [showPreviewModal, setShowPreviewModal] = useState<boolean>(false);
  const [showChapterDropdown, setShowChapterDropdown] = useState<boolean>(false);
  const [showWorkToolsDropdown, setShowWorkToolsDropdown] = useState<boolean>(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const playBlip = (freq = 720, dur = 0.08) => {
    if (onPlaySound) onPlaySound(freq, dur);
  };

  const [toast, setToast] = useState<{ message: string; x: number; y: number } | null>(null);

  const showToast = (msg: string, target?: HTMLElement) => {
    if (target) {
      const rect = target.getBoundingClientRect();
      setToast({ message: msg, x: rect.left + rect.width / 2, y: rect.top });
    } else {
      setToast({ message: msg, x: window.innerWidth / 2, y: 100 });
    }
    setTimeout(() => setToast(null), 3000);
  };

  // Switch active chapter
  const handleSelectChapter = (chId: string) => {
    playBlip(600, 0.07);
    setChapters((prev) =>
      prev.map((c) =>
        c.id === currentChapterId
          ? {
              ...c,
              content: text,
              wordCount: text.trim() ? text.trim().length : 0,
              lastSaved: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
            }
          : c
      )
    );
    const target = chapters.find((c) => c.id === chId);
    if (target) {
      setCurrentChapterId(chId);
      setText(target.content);
      setLastSavedTime(target.lastSaved);
    }
    setShowChapterDropdown(false);
  };

  useEffect(() => {
    const refresh = () => {
      const next = {chapters: storyReaders.chapters(), notes: storyReaders.notes(), library: storyReaders.library()};
      issues.current = {'omnis_story_writing_chapters': next.chapters.issue, 'omnis_story_setting_notes': next.notes.issue, 'omnis_story_library_items': next.library.issue};
      setStorageIssue(Object.values(issues.current).filter(Boolean).join(' · '));
      const restored = next.chapters.items.length ? next.chapters.items : [emptyChapter];
      setChapters(restored); setCurrentChapterId(restored[0].id); setText(restored[0].content); setLastSavedTime(restored[0].lastSaved);
      setNotes(next.notes.items); setLibraryItems(next.library.items);
    };
    window.addEventListener('omnis-backup-restored', refresh);
    return () => window.removeEventListener('omnis-backup-restored', refresh);
  }, []);

  useEffect(() => {
    const flush = (event: Event) => {
      const now = new Date().toLocaleTimeString('ko-KR', {hour12: false});
      const snapshot = chapters.map(chapter => chapter.id === currentChapterId ? {...chapter, content: text, wordCount: text.trim().length, lastSaved: now} : chapter);
      try { saveStoryList('omnis_story_writing_chapters', snapshot); }
      catch { (event as CustomEvent<{errors: string[]}>).detail.errors.push('작성 중인 스토리를 저장하지 못했어요.'); }
    };
    window.addEventListener('omnis-before-backup', flush);
    return () => window.removeEventListener('omnis-before-backup', flush);
  }, [chapters, currentChapterId, text]);

  // Do not rewrite untouched manuscripts on mount; flush pending edits when the window closes.
  const pendingDraft = useRef({chapters, currentChapterId, text, isAutoSave});
  pendingDraft.current = {chapters, currentChapterId, text, isAutoSave};
  useEffect(() => () => {
    const v = pendingDraft.current;
    if (!v.isAutoSave || v.chapters.find(c => c.id === v.currentChapterId)?.content === v.text) return;
    const next = v.chapters.map(c => c.id === v.currentChapterId ? {...c, content: v.text, wordCount: v.text.trim().length} : c);
    try {persistStoredList('omnis_story_writing_chapters', next, issues.current.omnis_story_writing_chapters);}
    catch (error) {window.dispatchEvent(new CustomEvent('omnis-save-error', {detail: error instanceof Error ? error.message : '원고 저장 실패'}));}
  }, []);
  useEffect(() => {
    if (!isAutoSave || issues.current.omnis_story_writing_chapters || chapters.find(c => c.id === currentChapterId)?.content === text) return;
    const timer = setTimeout(() => {
      const now = new Date().toLocaleTimeString('ko-KR', {hour12: false});
      const next = chapters.map(c => c.id === currentChapterId ? {...c, content: text, wordCount: text.trim().length, lastSaved: now} : c);
      try {saveStoryList('omnis_story_writing_chapters', next); setChapters(next); setLastSavedTime(now);} catch {}
    }, 1500);
    return () => clearTimeout(timer);
  }, [text, isAutoSave, currentChapterId, chapters]);

  const currentChapter = chapters.find((c) => c.id === currentChapterId) || chapters[0];
  const totalWordCount = chapters.reduce((acc, c) => acc + (c.id === currentChapterId ? text.trim().length : c.wordCount), 0);

  // Formatting toolbar helper
  const insertFormatting = (prefix: string, suffix = '') => {
    playBlip(800, 0.06);
    if (!textareaRef.current) return;
    const el = textareaRef.current;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = text.substring(start, end);
    const replacement = `${prefix}${selected || '텍스트'}${suffix}`;
    const nextText = text.substring(0, start) + replacement + text.substring(end);
    setText(nextText);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length, start + prefix.length + (selected.length || 3));
    }, 50);
  };

  // Export helper
  const handleExport = (type: 'txt' | 'md' | 'html') => {
    playBlip(900, 0.1);
    let content = text;
    let mime = 'text/plain';
    let ext = 'txt';

    const escapeHtml = (value: string) => value.replace(/[&<>\"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;'}[c] || c));
    if (type === 'md') {
      content = `# ${currentChapter.title}\n\n${text}`;
      mime = 'text/markdown';
      ext = 'md';
    } else if (type === 'html') {
      content = `<!DOCTYPE html>\n<html>\n<head><meta charset="utf-8"><title>${escapeHtml(currentChapter.title)}</title></head>\n<body style="font-family:sans-serif;padding:2rem;line-height:1.8;background:#0d1117;color:#e6edf3;">\n<h1>${escapeHtml(currentChapter.title)}</h1>\n<p>${escapeHtml(text).replace(/\n/g, '<br/>')}</p>\n</body>\n</html>`;
      mime = 'text/html';
      ext = 'html';
    }

    const blob = new Blob([content], { type: `${mime};charset=utf-8` });
    downloadBlob(blob, `${currentChapter.title.replace(/\s+/g, '_')}.${ext}`);
    setShowExportModal(false);
    showToast(`'${currentChapter.title}.${ext}' 파일이 다운로드되었습니다.`);
  };

  // Chapter Manager Handlers
  const handleAddChapter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChapterTitle.trim()) return;
    playBlip(880, 0.1);
    const newId = `ch-${Date.now()}`;
    const newCh: ChapterItem = {
      id: newId,
      title: newChapterTitle.trim(),
      content: '여기에 새로운 챕터의 이야기를 작성하세요...',
      wordCount: 23,
      lastSaved: new Date().toLocaleTimeString('ko-KR', { hour12: false }),
    };
    const nextChapters = [...chapters, newCh];
    setChapters(nextChapters);
    try {
      saveStoryList('omnis_story_writing_chapters', nextChapters);
    } catch {}
    setNewChapterTitle('');
    setShowAddChapterModal(false);
    showToast(`'${newCh.title}' 챕터가 추가되었습니다.`);
  };

  const handleDeleteChapter = (chId: string) => {
    if (chapters.length <= 1) {
      showToast('최소 1개 이상의 챕터가 유지되어야 합니다.');
      return;
    }
    playBlip(400, 0.1);
    const nextChapters = chapters.filter((c) => c.id !== chId);
    setChapters(nextChapters);
    if (currentChapterId === chId) {
      const fallback = nextChapters[0];
      setCurrentChapterId(fallback.id);
      setText(fallback.content);
    }
    try {
      saveStoryList('omnis_story_writing_chapters', nextChapters);
    } catch {}
    showToast('챕터가 삭제되었습니다.');
  };

  const handleReorderChapter = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= chapters.length) return;
    playBlip(700, 0.05);
    const updated = [...chapters];
    const temp = updated[index];
    updated[index] = updated[targetIndex];
    updated[targetIndex] = temp;
    setChapters(updated);
    try {
      saveStoryList('omnis_story_writing_chapters', updated);
    } catch {}
  };

  // Setting Note Manager Handlers
  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteTitle.trim()) return;
    playBlip(880, 0.1);
    const tagsArray = newNoteTags
      .split(' ')
      .map((t) => t.trim())
      .filter((t) => t.length > 0)
      .map((t) => (t.startsWith('#') ? t : `#${t}`));

    const newNote: SettingNote = {
      id: `note-${Date.now()}`,
      title: newNoteTitle.trim(),
      category: newNoteCategory,
      tags: tagsArray.length > 0 ? tagsArray : ['#설정'],
      content: newNoteContent.trim() || '새로운 설정 메모 내용입니다.',
      updatedAt: new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' }),
    };

    const nextNotes = [newNote, ...notes];
    setNotes(nextNotes);
    try {
      saveStoryList('omnis_story_setting_notes', nextNotes);
    } catch {}

    setNewNoteTitle('');
    setNewNoteContent('');
    setShowAddNoteModal(false);
    showToast('신규 설정 메모가 등록되었습니다.', e.currentTarget as any);
  };

  const handleDeleteNote = (id: string) => {
    playBlip(400, 0.08);
    const nextNotes = notes.filter((n) => n.id !== id);
    setNotes(nextNotes);
    try {
      saveStoryList('omnis_story_setting_notes', nextNotes);
    } catch {}
    showToast('설정 메모가 삭제되었습니다.');
  };

  const handleInsertNoteToEditor = (note: SettingNote) => {
    playBlip(850, 0.08);
    const noteText = `\n\n[참고 메모: ${note.title}]\n${note.content}\n`;
    setText((prev) => prev + noteText);
    setActiveTab('write');
    setActiveTab('write');
    setActiveTab('write');
    showToast(`'${note.title}' 메모 내용이 원고에 삽입되었습니다.`);
  };

  // Library Upload Handler
  const handleUploadLibraryFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    playBlip(880, 0.1);
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = reader.result as string;
      const newItem: LibraryItem = {
        id: `lib-${Date.now()}`,
        title: file.name.replace(/\.[^/.]+$/, ''),
        type: file.type.startsWith('image/') ? 'image' : file.type.startsWith('audio/') ? 'audio' : 'document',
        url: dataUrl,
        description: `사용자 정의 업로드 자료 (${(file.size / 1024).toFixed(1)} KB)`,
        tags: ['#자료실', '#업로드'],
        createdAt: new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' }),
      };
      const nextLibrary = [newItem, ...libraryItems];
      setLibraryItems(nextLibrary);
      try {
        saveStoryList('omnis_story_library_items', nextLibrary);
      } catch {}
      showToast(`'${file.name}' 파일이 자료실에 추가되었습니다.`);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDeleteLibraryItem = (id: string) => {
    playBlip(400, 0.08);
    const nextLib = libraryItems.filter((i) => i.id !== id);
    setLibraryItems(nextLib);
    try {
      saveStoryList('omnis_story_library_items', nextLib);
    } catch {}
    showToast('자료실 항목이 삭제되었습니다.');
  };

  // Filtered Notes
  const filteredNotes = notes.filter((n) => {
    const matchesCategory = noteCategoryFilter === 'ALL' || n.category === noteCategoryFilter;
    const matchesSearch =
      noteSearchQuery.trim() === '' ||
      n.title.toLowerCase().includes(noteSearchQuery.toLowerCase()) ||
      n.content.toLowerCase().includes(noteSearchQuery.toLowerCase()) ||
      n.tags.some((t) => t.toLowerCase().includes(noteSearchQuery.toLowerCase()));
    return matchesCategory && matchesSearch;
  });

  // Filtered Library Items
  const filteredLibrary = libraryItems.filter((i) => {
    if (libraryTypeFilter === 'all') return true;
    return i.type === libraryTypeFilter;
  });

  return (
    <div className="w-full h-full flex flex-col bg-[#050d0a] text-emerald-100 font-mono select-none overflow-hidden relative">
      {storageIssue && <p role="status" className="p-2 text-xs text-amber-200 border border-amber-500/40">{storageIssue}</p>}
      {/* Toast Popup */}
      {toast && (
        <div
          className="fixed z-50 px-4 py-2 rounded-xl bg-[#061813] border border-[#00ff9d] text-[#00ff9d] text-xs font-bold shadow-[0_0_20px_rgba(0,255,157,0.4)] animate-in fade-in zoom-in-95 duration-200 pointer-events-none"
          style={{
            left: `${toast.x}px`,
            top: `${toast.y - 10}px`,
            transform: 'translateX(-50%) translateY(-100%)',
          }}
        >
          {toast.message}
          <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-[#061813] border-b border-r border-[#00ff9d] rotate-45" />
        </div>
      )}

      {/* TOP WINDOW HEADER BAR */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#061813] border-b border-[#00ff9d]/40 shrink-0">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={() => {
                playBlip(520, 0.08);
                onBack();
              }}
              className="px-2 py-0.5 rounded bg-[#0b291d] hover:bg-[#00ff9d] border border-[#00ff9d]/60 text-[#00ff9d] hover:text-black text-xs font-bold transition-all cursor-pointer flex items-center gap-1 active:scale-95"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>아카이브</span>
            </button>
          )}

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#09291f] border border-[#00ff9d]/70 text-[#00ff9d] text-xs font-black shadow-[0_0_12px_rgba(0,255,157,0.25)]">
            <span>OMNIS_CORE // ARKDIVE</span>
            <span className="text-emerald-400 font-light opacity-60">✕</span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[#00ff9d] font-bold text-xs">[집필실]</span>
            <h1 className="text-xs sm:text-sm font-extrabold text-[#00ff9d] tracking-wider">
              STORY WRITING STUDIO
            </h1>
          </div>
        </div>

        {/* Top Right Action Controls */}
        <div className="flex items-center gap-2">

          <div className="relative hidden">
            <button
              type="button"
              onClick={() => {
                playBlip(680, 0.06);
                setShowWorkToolsDropdown(!showWorkToolsDropdown);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#072118] hover:bg-[#0c3325] border border-emerald-500/50 text-emerald-300 text-xs font-bold transition-all cursor-pointer"
            >
              <span>작업 도구</span>
              <ChevronDown className="w-3.5 h-3.5 text-emerald-400" />
            </button>

            {showWorkToolsDropdown && (
              <div className="absolute right-0 top-full mt-1 w-44 bg-[#071d15] border border-[#00ff9d] rounded-lg shadow-xl z-50 p-1 space-y-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    handleExport('txt');
                    setShowWorkToolsDropdown(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#0f3d2d] text-emerald-200 hover:text-[#00ff9d] flex items-center gap-2"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" />
                  <span>텍스트 (.txt) 저장</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleExport('md');
                    setShowWorkToolsDropdown(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#0f3d2d] text-emerald-200 hover:text-[#00ff9d] flex items-center gap-2"
                >
                  <FileText className="w-3.5 h-3.5 text-emerald-400" />
                  <span>마크다운 (.md) 저장</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowPreviewModal(true);
                    setShowWorkToolsDropdown(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#0f3d2d] text-emerald-200 hover:text-[#00ff9d] flex items-center gap-2"
                >
                  <Eye className="w-3.5 h-3.5 text-emerald-400" />
                  <span>미리보기 열기</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 border-l border-emerald-500/30 pl-2 ml-1">
            <button
              type="button"
              onClick={(e) => showToast('창이 최소화되었습니다.', e.currentTarget)}
              className="w-6 h-6 rounded bg-[#072118] hover:bg-emerald-800 border border-emerald-500/40 flex items-center justify-center text-emerald-300 text-xs font-bold cursor-pointer"
              title="최소화"
            >
              —
            </button>
            <button
              type="button"
              onClick={(e) => showToast('화면 크기가 변경되었습니다.', e.currentTarget)}
              className="w-6 h-6 rounded bg-[#072118] hover:bg-emerald-800 border border-emerald-500/40 flex items-center justify-center text-emerald-300 text-xs font-bold cursor-pointer"
              title="최대화"
            >
              ↗
            </button>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="w-6 h-6 rounded bg-rose-950/80 hover:bg-rose-700 border border-rose-500/50 flex items-center justify-center text-rose-200 text-xs font-bold cursor-pointer"
                title="닫기"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      </div>

      {/* MAIN CONTAINER BODY */}
      <div className="flex-1 flex min-h-0 overflow-hidden p-2 gap-2 relative">
        {/* Floating Restore Focus Mode Button */}
        {isFocusMode && (
          <button
            type="button"
            onClick={() => {
              playBlip(720, 0.08);
              setIsFocusMode(false);
            }}
            className="absolute top-4 right-4 z-40 px-3 py-1.5 rounded-full bg-[#061a14]/90 border border-[#00ff9d] text-[#00ff9d] text-xs font-bold shadow-[0_0_15px_rgba(0,255,157,0.4)] flex items-center gap-1.5 hover:bg-[#00ff9d] hover:text-black transition-all cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            <span>집중 모드 해제 (Esc)</span>
          </button>
        )}

        {/* LEFT NAVIGATION SIDEBAR */}
        {!isFocusMode && (
          <div className="hidden md:flex w-52 sm:w-56 bg-[#061612]/90 border border-emerald-500/40 rounded-xl flex-col justify-between p-2 shrink-0 shadow-lg">
            <div className="space-y-3">
              <div className="flex items-center gap-2 px-2 py-1.5 border-b border-emerald-500/30">
                <Feather className="w-5 h-5 text-[#00ff9d]" />
                <div>
                  <h2 className="text-sm font-extrabold text-[#00ff9d] tracking-wider leading-none">
                    집필실
                  </h2>
                  <p className="text-[9px] text-emerald-400/70 font-mono mt-0.5">
                    WRITING STUDIO
                  </p>
                </div>
              </div>

              {/* Navigation Menu List */}
              <div className="space-y-1">
                {[
                  { id: 'info', label: '작품 정보', icon: BookOpen },
                  { id: 'chapters', label: `챕터 목록 (${chapters.length})`, icon: List },
                  { id: 'write', label: '집필하기', icon: Edit3 },
                  { id: 'notes', label: `설정 메모 (${notes.length})`, icon: FileText },
                  { id: 'library', label: `자료실 (${libraryItems.length})`, icon: Folder },
                ].map((item) => {
                  const isActive = activeTab === item.id;
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        playBlip(750, 0.06);
                        setActiveTab(item.id as any);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        isActive
                          ? 'bg-[#093122] text-[#00ff9d] border border-[#00ff9d] shadow-[0_0_15px_rgba(0,255,157,0.3)]'
                          : 'text-emerald-300 hover:text-white hover:bg-[#072218] border border-transparent'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 ${
                          isActive ? 'text-[#00ff9d]' : 'text-emerald-400/80'
                        }`}
                      />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bottom Cyberpunk Hologram Graphic (3D Stacked Books) */}
            <div className="p-2 border border-emerald-500/30 rounded-lg bg-[#04110c] relative overflow-hidden group flex flex-col items-center justify-center min-h-[140px]">
              <div className="absolute inset-0 bg-gradient-to-t from-[#00ff9d]/10 via-transparent to-transparent pointer-events-none" />
              <div className="w-20 h-20 rounded-full border border-emerald-500/20 absolute animate-pulse pointer-events-none" />

              <div className="relative z-10 flex flex-col items-center justify-center py-2">
                <svg
                  className="w-24 h-24 drop-shadow-[0_0_12px_#00ff9d]"
                  viewBox="0 0 100 100"
                  fill="none"
                >
                  <ellipse cx="50" cy="80" rx="36" ry="10" stroke="#00ff9d" strokeWidth="1.5" fill="#00ff9d" fillOpacity="0.1" />
                  <ellipse cx="50" cy="80" rx="28" ry="7" stroke="#00ff9d" strokeWidth="1" strokeDasharray="3 3" />
                  <path d="M25 72 L50 62 L75 72 L50 82 Z" fill="#062e21" stroke="#00ff9d" strokeWidth="1.5" />
                  <path d="M25 72 L25 66 L50 56 L50 62 Z" fill="#094532" stroke="#00ff9d" strokeWidth="1" />
                  <path d="M75 72 L75 66 L50 56 L50 62 Z" fill="#073b2b" stroke="#00ff9d" strokeWidth="1" />
                  <path d="M28 62 L50 53 L72 62 L50 71 Z" fill="#073d2c" stroke="#00ff9d" strokeWidth="1.5" />
                  <path d="M28 62 L28 56 L50 47 L50 53 Z" fill="#0c5941" stroke="#00ff9d" strokeWidth="1" />
                  <path d="M72 62 L72 56 L50 47 L50 53 Z" fill="#094d38" stroke="#00ff9d" strokeWidth="1" />
                  <path d="M30 48 L50 40 L70 48 L50 56 Z" fill="#0a523b" stroke="#00ff9d" strokeWidth="1.5" />
                  <path d="M30 48 L30 42 L50 34 L50 40 Z" fill="#107555" stroke="#00ff9d" strokeWidth="1" />
                  <path d="M70 48 L70 42 L50 34 L50 40 Z" fill="#0d6348" stroke="#00ff9d" strokeWidth="1" />
                  <line x1="50" y1="34" x2="50" y2="10" stroke="#00ff9d" strokeWidth="1" strokeDasharray="2 2" />
                  <circle cx="50" cy="12" r="2" fill="#00ff9d" className="animate-ping" />
                  <circle cx="38" cy="22" r="1.5" fill="#4eff2e" />
                  <circle cx="62" cy="18" r="1.5" fill="#00ff9d" />
                </svg>
              </div>

              <span className="text-[9px] font-bold text-[#00ff9d] tracking-widest text-center mt-1">
                HOLOGRAM ARCHIVE
              </span>
            </div>
          </div>
        )}

        {/* CENTER MAIN PANEL (DYNAMIC VIEW BASED ON ACTIVE TAB) */}
        <div className="flex-1 bg-[#061612]/95 border border-emerald-500/40 rounded-xl flex flex-col justify-between overflow-hidden shadow-2xl relative">
          {/* TAB 1: WRITE (집필하기 에디터) */}
          {activeTab === 'write' && (
            <>
              {/* Top Bar of Editor */}
              <div className="p-2 sm:p-3 border-b border-emerald-500/30 bg-[#061913] flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-10 h-10 rounded-lg border border-[#00ff9d]/60 bg-[#072418] p-0.5 overflow-hidden shrink-0 shadow-[0_0_10px_rgba(0,255,157,0.3)]">
                    <img
                      src="/assets/aistudio/1793250877272_856726df.png"
                      alt="Story Thumbnail"
                      className="w-full h-full object-cover rounded"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-[#083324] border border-[#00ff9d]/60 text-[#00ff9d] shrink-0">
                      MAIN
                    </span>
                    <span className="text-xs sm:text-sm font-black text-emerald-100 truncate">
                      시리아나 (SIRIANA) - 메인 스토리
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  </div>

                  <div className="relative ml-1">
                    <button
                      type="button"
                      onClick={() => {
                        playBlip(600, 0.05);
                        setShowChapterDropdown(!showChapterDropdown);
                      }}
                      className="flex items-center gap-2 px-3 py-1 rounded-lg bg-[#04150f] hover:bg-[#0a291e] border border-[#00ff9d]/70 text-[#00ff9d] text-xs font-bold transition-all cursor-pointer shadow-inner"
                    >
                      <ChevronLeft className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{currentChapter.title}</span>
                      <Edit3 className="w-3 h-3 text-[#00ff9d] ml-1" />
                    </button>

                    {showChapterDropdown && (
                      <div className="absolute left-0 top-full mt-1 w-56 bg-[#071c14] border border-[#00ff9d] rounded-lg shadow-2xl z-50 p-1.5 space-y-1 text-xs">
                        <div className="px-2 py-1 text-[10px] text-[#00ff9d] font-bold border-b border-emerald-500/30">
                          CHAPTER LIST
                        </div>
                        {chapters.map((ch) => (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => handleSelectChapter(ch.id)}
                            className={`w-full text-left px-2.5 py-1.5 rounded flex items-center justify-between transition-colors ${
                              ch.id === currentChapterId
                                ? 'bg-[#00ff9d] text-black font-extrabold'
                                : 'text-emerald-200 hover:bg-[#0b3627] hover:text-[#00ff9d]'
                            }`}
                          >
                            <span className="truncate">{ch.title}</span>
                            <span className="text-[9px] opacity-75">{ch.wordCount}자</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => showToast('북마크가 등록되었습니다.', e.currentTarget)}
                    className="w-8 h-8 rounded-lg bg-[#08231a] hover:bg-[#00ff9d] border border-emerald-500/40 hover:border-[#00ff9d] flex items-center justify-center text-emerald-300 hover:text-black transition-all cursor-pointer shadow"
                    title="북마크"
                  >
                    <Bookmark className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => showToast('태그 목록: #메인스토리 #시리아나 #방화벽', e.currentTarget)}
                    className="w-8 h-8 rounded-lg bg-[#08231a] hover:bg-[#00ff9d] border border-emerald-500/40 hover:border-[#00ff9d] flex items-center justify-center text-emerald-300 hover:text-black transition-all cursor-pointer shadow"
                    title="태그"
                  >
                    <Tag className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                    showToast('레이어 버전 관리가 활성화되었습니다.', e.currentTarget);
                  }}
                    className="w-8 h-8 rounded-lg bg-[#08231a] hover:bg-[#00ff9d] border border-emerald-500/40 hover:border-[#00ff9d] flex items-center justify-center text-emerald-300 hover:text-black transition-all cursor-pointer shadow"
                    title="레이어"
                  >
                    <Layers className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                    setActiveTab('library');
                    showToast('자료실 열기', e.currentTarget);
                  }}
                    className="w-8 h-8 rounded-lg bg-[#08231a] hover:bg-[#00ff9d] border border-emerald-500/40 hover:border-[#00ff9d] flex items-center justify-center text-emerald-300 hover:text-black transition-all cursor-pointer shadow"
                    title="자료실 열기"
                  >
                    <Folder className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Formatting Toolbar */}
              <div className="px-3 py-1.5 bg-[#05130e] border-b border-emerald-500/30 flex flex-wrap items-center gap-1 text-xs shrink-0">
                <button
                  type="button"
                  onClick={() => insertFormatting('')}
                  className="p-1.5 rounded hover:bg-[#0a291e] text-emerald-300 hover:text-[#00ff9d]"
                  title="실행 취소"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting('')}
                  className="p-1.5 rounded hover:bg-[#0a291e] text-emerald-300 hover:text-[#00ff9d]"
                  title="다시 실행"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
                <span className="w-px h-4 bg-emerald-500/30 mx-0.5" />
                <button
                  type="button"
                  onClick={() => insertFormatting('### ')}
                  className="flex items-center gap-0.5 px-1.5 py-1 rounded hover:bg-[#0a291e] text-emerald-300 hover:text-[#00ff9d] font-bold text-xs"
                  title="제목"
                >
                  <span>H</span>
                  <ChevronDown className="w-3 h-3 text-emerald-500" />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting('**', '**')}
                  className="p-1.5 rounded hover:bg-[#0a291e] text-emerald-300 hover:text-[#00ff9d] font-bold"
                  title="굵게"
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting('*', '*')}
                  className="p-1.5 rounded hover:bg-[#0a291e] text-emerald-300 hover:text-[#00ff9d]"
                  title="기울임"
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting('<u>', '</u>')}
                  className="p-1.5 rounded hover:bg-[#0a291e] text-emerald-300 hover:text-[#00ff9d]"
                  title="밑줄"
                >
                  <Underline className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting('~~', '~~')}
                  className="p-1.5 rounded hover:bg-[#0a291e] text-emerald-300 hover:text-[#00ff9d]"
                  title="취소선"
                >
                  <Strikethrough className="w-3.5 h-3.5" />
                </button>

                <span className="w-px h-4 bg-emerald-500/30 mx-0.5" />
                <button
                  type="button"
                  onClick={() => insertFormatting('- ')}
                  className="p-1.5 rounded hover:bg-[#0a291e] text-emerald-300 hover:text-[#00ff9d]"
                  title="글머리 기호"
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting('1. ')}
                  className="p-1.5 rounded hover:bg-[#0a291e] text-emerald-300 hover:text-[#00ff9d]"
                  title="번호 목록"
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting('- [ ] ')}
                  className="p-1.5 rounded hover:bg-[#0a291e] text-emerald-300 hover:text-[#00ff9d]"
                  title="체크리스트"
                >
                  <ListChecks className="w-3.5 h-3.5" />
                </button>

                <span className="w-px h-4 bg-emerald-500/30 mx-0.5" />
                <button
                  type="button"
                  onClick={() => insertFormatting('[', '](https://)')}
                  className="p-1.5 rounded hover:bg-[#0a291e] text-emerald-300 hover:text-[#00ff9d]"
                  title="링크"
                >
                  <Link className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting('![이미지](', ')')}
                  className="p-1.5 rounded hover:bg-[#0a291e] text-emerald-300 hover:text-[#00ff9d]"
                  title="이미지"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting('> ')}
                  className="p-1.5 rounded hover:bg-[#0a291e] text-emerald-300 hover:text-[#00ff9d]"
                  title="인용구"
                >
                  <Quote className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => insertFormatting('```\n', '\n```')}
                  className="p-1.5 rounded hover:bg-[#0a291e] text-emerald-300 hover:text-[#00ff9d]"
                  title="코드 블록"
                >
                  <Code className="w-3.5 h-3.5" />
                </button>

                <span className="w-px h-4 bg-emerald-500/30 mx-0.5" />
                <button
                  type="button"
                  onClick={() => {
                    playBlip(780, 0.08);
                    setIsFocusMode(!isFocusMode);
                  }}
                  className="p-1.5 rounded hover:bg-[#0a291e] text-emerald-300 hover:text-[#00ff9d] ml-auto"
                  title="전체화면 / 집중 모드"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Main Textarea */}
              <div className="flex-1 relative p-4 flex flex-col min-h-0 bg-[#04100c]">
                <textarea
                  ref={textareaRef}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="여기에 이야기를 작성하세요..."
                  className="w-full h-full bg-transparent text-emerald-100 placeholder-emerald-800 font-mono text-sm leading-relaxed focus:outline-none resize-none z-10 custom-scrollbar"
                />

                <div className="absolute right-4 bottom-4 w-40 h-40 opacity-15 pointer-events-none z-0">
                  <svg viewBox="0 0 200 200" fill="none" className="w-full h-full stroke-[#00ff9d]">
                    <circle cx="100" cy="100" r="90" strokeWidth="1" strokeDasharray="4 4" />
                    <circle cx="100" cy="100" r="75" strokeWidth="1.5" />
                    <circle cx="100" cy="100" r="50" strokeWidth="1" />
                    <path d="M100 10 L100 190 M10 100 L190 100" strokeWidth="1.5" />
                    <polygon points="100,20 110,90 100,100 90,90" fill="#00ff9d" fillOpacity="0.2" />
                    <polygon points="100,180 110,110 100,100 90,110" fill="#00ff9d" fillOpacity="0.2" />
                    <polygon points="180,100 110,110 100,100 110,90" fill="#00ff9d" fillOpacity="0.2" />
                    <polygon points="20,100 90,110 100,100 90,90" fill="#00ff9d" fillOpacity="0.2" />
                    <circle cx="100" cy="100" r="8" fill="#00ff9d" fillOpacity="0.4" />
                  </svg>
                </div>
              </div>

              {/* Bottom Status Bar */}
              <div className="px-3 py-1.5 bg-[#051711] border-t border-emerald-500/30 flex items-center justify-between text-xs shrink-0">
                <div className="flex items-center gap-2 text-emerald-300 font-bold">
                  <BookOpen className="w-3.5 h-3.5 text-[#00ff9d]" />
                  <span>{currentChapter.title}</span>
                </div>
                <div className="flex items-center gap-3 text-emerald-400/80 font-mono text-[11px]">
                  {showWordCount && (
                    <span>
                      글자 수 <strong className="text-[#00ff9d]">{text.trim().length}</strong>자
                    </span>
                  )}
                  <span>|</span>
                  <div className="flex items-center gap-1 text-[#00ff9d]">
                    <span>{storageIssue ? '저장 실패 · 내용 확인 필요' : currentChapter.content !== text ? '수정 중 · 저장 대기' : lastSavedTime ? `저장됨 ${lastSavedTime}` : '원고 준비됨'}</span>
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#00ff9d]" />
                  </div>
                </div>
              </div>
            </>
          )}

          {/* TAB 2: CHAPTERS (챕터 목록 관리자) */}
          {activeTab === 'chapters' && (
            <div className="w-full h-full flex flex-col p-4 bg-[#05130e] text-emerald-100 font-mono overflow-hidden">
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-[#00ff9d]/30 shrink-0">
                <div className="flex items-center gap-2">
                  <List className="w-5 h-5 text-[#00ff9d]" />
                  <div>
                    <h2 className="text-base font-extrabold text-[#00ff9d]">챕터 관리자 (CHAPTER LIST)</h2>
                    <p className="text-[10px] text-emerald-400/70">총 {chapters.length}개 챕터 | 전체 {totalWordCount}자 작성됨</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAddChapterModal(true)}
                  className="px-3.5 py-1.5 rounded-lg bg-[#00ff9d] text-black font-extrabold text-xs shadow-[0_0_15px_#00ff9d] hover:bg-emerald-300 transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <Plus className="w-4 h-4" />
                  <span>신규 챕터 추가</span>
                </button>
              </div>

              {/* Chapters List Table */}
              <div className="flex-1 overflow-y-auto space-y-2 pr-1 custom-scrollbar">
                {chapters.map((ch, idx) => {
                  const isCurrent = ch.id === currentChapterId;
                  return (
                    <div
                      key={ch.id}
                      className={`p-3 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                        isCurrent
                          ? 'bg-[#092e20] border-[#00ff9d] shadow-[0_0_15px_rgba(0,255,157,0.2)]'
                          : 'bg-[#061913] border-emerald-900/80 hover:border-emerald-500/50'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span className="w-7 h-7 rounded-lg bg-[#072118] border border-emerald-500/40 text-[#00ff9d] font-bold text-xs flex items-center justify-center shrink-0">
                          0{idx + 1}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-black text-emerald-100 truncate">
                              {ch.title}
                            </h3>
                            {isCurrent && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-[#00ff9d] text-black">
                                집필 중
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-emerald-400/70 truncate mt-0.5">
                            {ch.content.substring(0, 70)}...
                          </p>
                        </div>
                      </div>

                      {/* Right Chapter Actions */}
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-mono text-emerald-400">{ch.wordCount}자</span>

                        {/* Reorder Up/Down */}
                        <div className="flex flex-col gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleReorderChapter(idx, 'up')}
                            className="p-1 rounded bg-[#072118] hover:bg-[#00ff9d] text-emerald-300 hover:text-black disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === chapters.length - 1}
                            onClick={() => handleReorderChapter(idx, 'down')}
                            className="p-1 rounded bg-[#072118] hover:bg-[#00ff9d] text-emerald-300 hover:text-black disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </div>

                        {/* Open in Editor */}
                        <button
                          type="button"
                          onClick={() => {
                            handleSelectChapter(ch.id);
                            setActiveTab('write');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#0a3627] hover:bg-[#00ff9d] border border-[#00ff9d]/70 text-[#00ff9d] hover:text-black font-extrabold text-xs transition-all flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>집필 시작</span>
                        </button>

                        {/* Delete Chapter */}
                        <button
                          type="button"
                          onClick={() => handleDeleteChapter(ch.id)}
                          className="p-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-700 border border-rose-500/40 text-rose-300 hover:text-white transition-all cursor-pointer"
                          title="챕터 삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: NOTES (설정 메모) */}
          {activeTab === 'notes' && (
            <div className="w-full h-full flex flex-col p-4 bg-[#05130e] text-emerald-100 font-mono overflow-hidden">
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#00ff9d]/30 shrink-0">
                <div className="flex items-center gap-2">
                  <FileText className="w-5 h-5 text-[#00ff9d]" />
                  <div>
                    <h2 className="text-base font-extrabold text-[#00ff9d]">설정 메모 (SETTING NOTES)</h2>
                    <p className="text-[10px] text-emerald-400/70">세계관, 캐릭터, 복선 및 아이템 아카이브 노트</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAddNoteModal(true)}
                  className="px-3.5 py-1.5 rounded-lg bg-[#00ff9d] text-black font-extrabold text-xs shadow-[0_0_15px_#00ff9d] hover:bg-emerald-300 transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <Plus className="w-4 h-4" />
                  <span>새 메모 작성</span>
                </button>
              </div>

              {/* Filters & Search */}
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3 shrink-0">
                <div className="flex items-center gap-1 overflow-x-auto py-0.5 custom-scrollbar">
                  {['ALL', 'CHARACTER', 'WORLD', 'PLOT', 'ITEM'].map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setNoteCategoryFilter(cat)}
                      className={`px-2.5 py-1 rounded-md text-[10px] font-bold border transition-all cursor-pointer ${
                        noteCategoryFilter === cat
                          ? 'bg-[#00ff9d] text-black border-[#00ff9d] font-extrabold'
                          : 'bg-[#072118] text-emerald-300 border-emerald-500/40 hover:bg-[#0c3627]'
                      }`}
                    >
                      {cat === 'ALL' ? '#전체' : cat === 'CHARACTER' ? '#캐릭터' : cat === 'WORLD' ? '#세계관' : cat === 'PLOT' ? '#복선' : '#아이템'}
                    </button>
                  ))}
                </div>

                <div className="relative max-w-xs w-full sm:w-48">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-emerald-500" />
                  <input
                    type="text"
                    value={noteSearchQuery}
                    onChange={(e) => setNoteSearchQuery(e.target.value)}
                    placeholder="메모 검색..."
                    className="w-full bg-[#04100c] border border-emerald-500/40 rounded-lg pl-8 pr-3 py-1.5 text-xs text-[#00ff9d] placeholder-emerald-800 focus:outline-none focus:border-[#00ff9d]"
                  />
                </div>
              </div>

              {/* Notes Grid */}
              <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-3 pr-1 custom-scrollbar">
                {filteredNotes.map((note) => (
                  <div
                    key={note.id}
                    className="p-3.5 rounded-xl bg-[#061913] border border-emerald-500/40 hover:border-[#00ff9d] transition-all flex flex-col justify-between gap-2 shadow group"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="px-2 py-0.5 rounded text-[9px] font-black bg-[#093122] border border-[#00ff9d]/50 text-[#00ff9d]">
                          {note.category}
                        </span>
                        <span className="text-[10px] text-emerald-400/60">{note.updatedAt}</span>
                      </div>

                      <h3 className="text-xs font-bold text-[#e2f8ea] group-hover:text-[#00ff9d] transition-colors">
                        {note.title}
                      </h3>

                      <p className="text-[11px] text-emerald-300/80 leading-relaxed whitespace-pre-line">
                        {note.content}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-emerald-500/20 flex items-center justify-between">
                      <div className="flex items-center gap-1 flex-wrap">
                        {note.tags.map((t, idx) => (
                          <span key={idx} className="text-[9px] text-[#00ff9d]/80 font-mono">
                            {t}
                          </span>
                        ))}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleInsertNoteToEditor(note)}
                          className="px-2.5 py-1 rounded bg-[#093323] hover:bg-[#00ff9d] border border-[#00ff9d]/60 text-[#00ff9d] hover:text-black font-extrabold text-[10px] transition-all cursor-pointer flex items-center gap-1"
                        >
                          <Copy className="w-3 h-3" />
                          <span>원고 삽입</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteNote(note.id)}
                          className="p-1 rounded bg-rose-950/60 hover:bg-rose-700 text-rose-300 hover:text-white transition-all cursor-pointer"
                          title="삭제"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: LIBRARY (자료실) */}
          {activeTab === 'library' && (
            <div className="w-full h-full flex flex-col p-4 bg-[#05130e] text-emerald-100 font-mono overflow-hidden">
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#00ff9d]/30 shrink-0">
                <div className="flex items-center gap-2">
                  <Folder className="w-5 h-5 text-[#00ff9d]" />
                  <div>
                    <h2 className="text-base font-extrabold text-[#00ff9d]">스토리 자료실 (REFERENCE LIBRARY)</h2>
                    <p className="text-[10px] text-emerald-400/70">일러스트, 컨셉 아트 및 설정 데이터 파일 허브</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => libraryFileInputRef.current?.click()}
                    className="px-3.5 py-1.5 rounded-lg bg-[#00ff9d] text-black font-extrabold text-xs shadow-[0_0_15px_#00ff9d] hover:bg-emerald-300 transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                  >
                    <Upload className="w-4 h-4" />
                    <span>자료 파일 업로드</span>
                  </button>
                  <input
                    type="file"
                    ref={libraryFileInputRef}
                    onChange={handleUploadLibraryFile}
                    accept="image/*,audio/*,.txt,.md"
                    className="hidden"
                  />
                </div>
              </div>

              {/* Type Filters */}
              <div className="flex items-center gap-1 mb-3 shrink-0">
                {['all', 'image', 'document', 'audio'].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setLibraryTypeFilter(t)}
                    className={`px-3 py-1 rounded-md text-xs font-bold border transition-all cursor-pointer ${
                      libraryTypeFilter === t
                        ? 'bg-[#00ff9d] text-black border-[#00ff9d]'
                        : 'bg-[#072118] text-emerald-300 border-emerald-500/40 hover:bg-[#0c3627]'
                    }`}
                  >
                    {t === 'all' ? '전체' : t === 'image' ? '🖼️ 이미지' : t === 'document' ? '📄 문서' : '🎵 오디오'}
                  </button>
                ))}
              </div>

              {/* Library Cards Grid */}
              <div className="flex-1 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 pr-1 custom-scrollbar">
                {filteredLibrary.map((item) => (
                  <div
                    key={item.id}
                    className="bg-[#061913] border border-emerald-500/40 rounded-xl overflow-hidden flex flex-col justify-between group hover:border-[#00ff9d] transition-all shadow"
                  >
                    {item.type === 'image' ? (
                      <div
                        onClick={() => setPreviewImageUrl(item.url)}
                        className="w-full h-32 bg-[#030d0a] relative overflow-hidden cursor-pointer"
                      >
                        <img
                          src={item.url}
                          alt={item.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <Maximize className="w-6 h-6 text-[#00ff9d]" />
                        </div>
                      </div>
                    ) : (
                      <div className="w-full h-32 bg-[#04120d] flex flex-col items-center justify-center gap-2 border-b border-emerald-500/30 text-emerald-400">
                        {item.type === 'audio' ? <Music className="w-10 h-10 text-[#00ff9d]" /> : <FileText className="w-10 h-10 text-[#00ff9d]" />}
                        <span className="text-[10px] font-bold tracking-wider">{item.type.toUpperCase()} FILE</span>
                      </div>
                    )}

                    <div className="p-3 space-y-1 flex-1 flex flex-col justify-between">
                      <div>
                        <h3 className="text-xs font-bold text-emerald-100 group-hover:text-[#00ff9d] truncate">
                          {item.title}
                        </h3>
                        <p className="text-[10px] text-emerald-400/70 line-clamp-2 mt-0.5">
                          {item.description}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-emerald-500/20 flex items-center justify-between text-[10px]">
                        <span className="text-emerald-500">{item.createdAt}</span>
                        <button
                          type="button"
                          onClick={() => handleDeleteLibraryItem(item.id)}
                          className="p-1 rounded hover:bg-rose-950 text-rose-400 cursor-pointer"
                          title="삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 5: INFO (작품 정보) */}
          {activeTab === 'info' && (
            <div className="w-full h-full p-5 bg-[#05130e] text-emerald-100 font-mono overflow-y-auto space-y-4 custom-scrollbar">
              <div className="flex items-center gap-3 pb-3 border-b border-[#00ff9d]/30">
                <BookOpen className="w-6 h-6 text-[#00ff9d]" />
                <div>
                  <h2 className="text-lg font-black text-[#00ff9d]">작품 개요 (STORY METADATA)</h2>
                  <p className="text-xs text-emerald-400/80">시리아나 메인 에피소드 파라미터 및 기획 데이터</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-3 bg-[#061913] border border-emerald-500/40 rounded-xl space-y-1">
                  <span className="text-[10px] text-emerald-400 font-bold">작품 제목</span>
                  <p className="text-sm font-extrabold text-[#00ff9d]">시리아나 (SIRIANA) - 메인 스토리</p>
                </div>
                <div className="p-3 bg-[#061913] border border-emerald-500/40 rounded-xl space-y-1">
                  <span className="text-[10px] text-emerald-400 font-bold">장르 및 태그</span>
                  <p className="text-sm font-extrabold text-[#00ff9d]">사이버펑크 / SF / 넷러너</p>
                </div>
                <div className="p-3 bg-[#061913] border border-emerald-500/40 rounded-xl space-y-1">
                  <span className="text-[10px] text-emerald-400 font-bold">총 작성 글자 수</span>
                  <p className="text-sm font-extrabold text-[#00ff9d]">{totalWordCount} 자 / 목표 50,000자</p>
                </div>
              </div>

              <div className="p-4 bg-[#061913] border border-emerald-500/40 rounded-xl space-y-2">
                <h3 className="text-xs font-bold text-[#00ff9d] flex items-center gap-1.5">
                  <Feather className="w-4 h-4" />
                  <span>시놉시스 (SYNOPSIS)</span>
                </h3>
                <p className="text-xs text-emerald-300/90 leading-relaxed whitespace-pre-line">
                  {`네오 에메랄드 섹터의 0번 디렉터리를 누비는 엘리트 넷러너 시리아나.\n기업들의 가혹한 감시망과 보안 센티널을 뚫고, 소실된 구세계의 희귀 설정 레퍼런스 데이터 아카이브를 복원하기 위한 위험천만한 신경망 액세스가 시작된다.`}
                </p>
              </div>
            </div>
          )}

        </div>

        {/* RIGHT SIDEBAR PANEL */}
        {!isFocusMode && (
          <div className="hidden md:flex w-64 sm:w-72 bg-[#061612]/90 border border-emerald-500/40 rounded-xl p-2.5 flex-col gap-2.5 shrink-0 shadow-lg overflow-y-auto custom-scrollbar">
            {/* Card 2: 집필 도구 (Toggles) */}
            <div className="bg-[#051912] border border-emerald-500/40 rounded-xl p-2.5 space-y-2.5 shadow">
              <div className="flex items-center justify-between text-xs font-bold text-[#00ff9d] pb-1 border-b border-emerald-500/20">
                <div className="flex items-center gap-1.5">
                  <Wand2 className="w-3.5 h-3.5 text-[#00ff9d]" />
                  <span>집필 도구</span>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-emerald-400" />
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Target className="w-3.5 h-3.5 text-[#00ff9d]" />
                    <span className="font-bold text-emerald-200">집중 모드</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      playBlip(750, 0.05);
                      setIsFocusMode(!isFocusMode);
                    }}
                    className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer ${
                      isFocusMode ? 'bg-[#00ff9d]' : 'bg-[#082b1e]'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-black transition-transform ${
                        isFocusMode ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Save className="w-3.5 h-3.5 text-[#00ff9d]" />
                    <span className="font-bold text-emerald-200">자동 저장</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      playBlip(750, 0.05);
                      setIsAutoSave(!isAutoSave);
                    }}
                    className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer ${
                      isAutoSave ? 'bg-[#00ff9d]' : 'bg-[#082b1e]'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-black transition-transform ${
                        isAutoSave ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Hash className="w-3.5 h-3.5 text-[#00ff9d]" />
                    <span className="font-bold text-emerald-200">글자 수 표시</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      playBlip(750, 0.05);
                      setShowWordCount(!showWordCount);
                    }}
                    className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer ${
                      showWordCount ? 'bg-[#00ff9d]' : 'bg-[#082b1e]'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-black transition-transform ${
                        showWordCount ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#00ff9d]" />
                    <span className="font-bold text-emerald-200">맞춤법 검사</span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      playBlip(750, 0.05);
                      setIsSpellCheck(!isSpellCheck);
                      if (!isSpellCheck) showToast('실시간 맞춤법 감지가 활성화되었습니다.', e.currentTarget as HTMLElement);
                    }}
                    className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer ${
                      isSpellCheck ? 'bg-[#00ff9d]' : 'bg-[#082b1e]'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-black transition-transform ${
                        isSpellCheck ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>

            {/* Card 3: 기타 기능 (Preview & Export) */}
            <div className="bg-[#051912] border border-emerald-500/40 rounded-xl p-2.5 space-y-2 shadow">
              <div className="flex items-center justify-between text-xs font-bold text-[#00ff9d]">
                <span>^ 기타 기능</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    playBlip(800, 0.07);
                    setShowPreviewModal(true);
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#072419] hover:bg-[#00ff9d] border border-emerald-500/60 hover:border-[#00ff9d] text-emerald-100 hover:text-black text-xs font-bold transition-all cursor-pointer shadow"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>미리보기</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playBlip(800, 0.07);
                    setShowExportModal(true);
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#072419] hover:bg-[#00ff9d] border border-emerald-500/60 hover:border-[#00ff9d] text-emerald-100 hover:text-black text-xs font-bold transition-all cursor-pointer shadow"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>내보내기 ▾</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* MODAL 1: ADD CHAPTER */}
      {showAddChapterModal && (
        <div
          onClick={() => setShowAddChapterModal(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#061813] border-2 border-[#00ff9d] rounded-xl p-5 shadow-[0_0_35px_rgba(0,255,157,0.4)] text-emerald-100 font-mono space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#00ff9d]/30 text-sm font-bold text-[#00ff9d]">
              <span className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#00ff9d]" />
                신규 챕터 추가
              </span>
              <button
                type="button"
                onClick={() => setShowAddChapterModal(false)}
                className="text-emerald-400 hover:text-white text-xs px-2 py-1 rounded bg-[#09291f] border border-emerald-500/40 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddChapter} className="space-y-3 text-xs">
              <div>
                <label className="block text-[10px] text-[#00ff9d] font-bold mb-1">
                  챕터 제목 (TITLE)
                </label>
                <input
                  type="text"
                  required
                  placeholder={`제 ${chapters.length + 1}장 - 챕터 제목 입력`}
                  value={newChapterTitle}
                  onChange={(e) => setNewChapterTitle(e.target.value)}
                  className="w-full bg-[#030d0a] border border-emerald-500/50 rounded px-3 py-2 text-emerald-100 focus:outline-none focus:border-[#00ff9d]"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddChapterModal(false)}
                  className="px-3 py-1.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/40 text-xs font-bold"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded bg-[#00ff9d] text-black font-extrabold text-xs shadow-[0_0_12px_#00ff9d] cursor-pointer hover:bg-emerald-300 transition-colors"
                >
                  챕터 추가 완료 ▷
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: ADD SETTING NOTE */}
      {showAddNoteModal && (
        <div
          onClick={() => setShowAddNoteModal(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-[#061813] border-2 border-[#00ff9d] rounded-xl p-5 shadow-[0_0_35px_rgba(0,255,157,0.4)] text-emerald-100 font-mono space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#00ff9d]/30 text-sm font-bold text-[#00ff9d]">
              <span className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#00ff9d]" />
                신규 설정 메모 작성
              </span>
              <button
                type="button"
                onClick={() => setShowAddNoteModal(false)}
                className="text-emerald-400 hover:text-white text-xs px-2 py-1 rounded bg-[#09291f] border border-emerald-500/40 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddNote} className="space-y-3 text-xs">
              <div>
                <label className="block text-[10px] text-[#00ff9d] font-bold mb-1">
                  메모 제목 (TITLE)
                </label>
                <input
                  type="text"
                  required
                  placeholder="예: 0번 디렉터리 암호 키 구조"
                  value={newNoteTitle}
                  onChange={(e) => setNewNoteTitle(e.target.value)}
                  className="w-full bg-[#030d0a] border border-emerald-500/50 rounded px-3 py-2 text-emerald-100 focus:outline-none focus:border-[#00ff9d]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-[#00ff9d] font-bold mb-1">
                    카테고리 (CATEGORY)
                  </label>
                  <select
                    value={newNoteCategory}
                    onChange={(e) => setNewNoteCategory(e.target.value as any)}
                    className="w-full bg-[#030d0a] border border-emerald-500/50 rounded px-3 py-2 text-emerald-100 focus:outline-none focus:border-[#00ff9d]"
                  >
                    <option value="CHARACTER">캐릭터 (CHARACTER)</option>
                    <option value="WORLD">세계관 (WORLD)</option>
                    <option value="PLOT">복선/스토리 (PLOT)</option>
                    <option value="ITEM">아이템/장비 (ITEM)</option>
                    <option value="GENERAL">일반 메모 (GENERAL)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] text-[#00ff9d] font-bold mb-1">
                    태그 (TAGS)
                  </label>
                  <input
                    type="text"
                    placeholder="#태그1 #태그2"
                    value={newNoteTags}
                    onChange={(e) => setNewNoteTags(e.target.value)}
                    className="w-full bg-[#030d0a] border border-emerald-500/50 rounded px-3 py-2 text-emerald-100 focus:outline-none focus:border-[#00ff9d]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] text-[#00ff9d] font-bold mb-1">
                  메모 상세 내용 (CONTENT)
                </label>
                <textarea
                  rows={4}
                  placeholder="설정 상세 내용을 입력하세요..."
                  value={newNoteContent}
                  onChange={(e) => setNewNoteContent(e.target.value)}
                  className="w-full bg-[#030d0a] border border-emerald-500/50 rounded px-3 py-2 text-emerald-100 focus:outline-none focus:border-[#00ff9d] resize-none"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddNoteModal(false)}
                  className="px-3 py-1.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/40 text-xs font-bold"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded bg-[#00ff9d] text-black font-extrabold text-xs shadow-[0_0_12px_#00ff9d] cursor-pointer hover:bg-emerald-300 transition-colors"
                >
                  메모 저장 ▷
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: IMAGE LIGHTBOX PREVIEW */}
      {previewImageUrl && (
        <div
          onClick={() => setPreviewImageUrl(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 animate-in zoom-in-95 duration-200 cursor-pointer"
        >
          <div className="relative max-w-4xl max-h-[90vh]">
            <img src={previewImageUrl} alt="Preview" className="max-w-full max-h-[85vh] rounded-xl border-2 border-[#00ff9d] shadow-[0_0_50px_rgba(0,255,157,0.5)] object-contain" />
            <button
              type="button"
              onClick={() => setPreviewImageUrl(null)}
              className="absolute top-2 right-2 px-3 py-1 rounded-lg bg-black/80 text-[#00ff9d] border border-[#00ff9d] text-xs font-bold cursor-pointer"
            >
              닫기 ✕
            </button>
          </div>
        </div>
      )}

      {/* MODAL 4: PREVIEW MODAL */}
      {showPreviewModal && (
        <div
          onClick={() => setShowPreviewModal(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-[#061813] border-2 border-[#00ff9d] rounded-xl p-5 shadow-[0_0_40px_rgba(0,255,157,0.4)] text-emerald-100 font-mono flex flex-col max-h-[85vh]"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#00ff9d]/30 text-sm font-bold text-[#00ff9d]">
              <span className="flex items-center gap-2">
                <Eye className="w-4 h-4" />
                {currentChapter.title} — 원고 미리보기
              </span>
              <button
                type="button"
                onClick={() => setShowPreviewModal(false)}
                className="text-emerald-400 hover:text-white text-xs px-2 py-1 rounded bg-[#09291f] border border-emerald-500/40 cursor-pointer"
              >
                닫기 ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm leading-relaxed my-3 bg-[#040f0c] border border-emerald-500/30 rounded-lg custom-scrollbar">
              <h2 className="text-lg font-black text-[#00ff9d] pb-2 border-b border-emerald-500/30">
                {currentChapter.title}
              </h2>
              {text.split('\n').map((paragraph, idx) => (
                <p key={idx} className="text-emerald-100 min-h-[1.2rem]">
                  {paragraph}
                </p>
              ))}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-emerald-500/30 text-xs">
              <span className="text-emerald-400">총 {text.trim().length} 자</span>
              <button
                type="button"
                onClick={() => handleExport('txt')}
                className="px-4 py-1.5 rounded-lg bg-[#00ff9d] text-black font-extrabold hover:bg-emerald-300 transition-colors cursor-pointer"
              >
                텍스트 파일로 다운로드
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: EXPORT MODAL */}
      {showExportModal && (
        <div
          onClick={() => setShowExportModal(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#061813] border-2 border-[#00ff9d] rounded-xl p-5 shadow-[0_0_40px_rgba(0,255,157,0.4)] text-emerald-100 font-mono space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#00ff9d]/30 text-sm font-bold text-[#00ff9d]">
              <span className="flex items-center gap-2">
                <Download className="w-4 h-4" />
                원고 내보내기 형식 선택
              </span>
              <button
                type="button"
                onClick={() => setShowExportModal(false)}
                className="text-emerald-400 hover:text-white text-xs px-2 py-1 rounded bg-[#09291f] border border-emerald-500/40 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-emerald-300/90">
              현재 작성 중인 [<strong>{currentChapter.title}</strong>] 원고를 파일 형태로 내보냅니다.
            </p>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => handleExport('txt')}
                className="w-full p-3 rounded-lg bg-[#07251a] hover:bg-[#00ff9d] border border-emerald-500/50 text-left hover:text-black transition-all cursor-pointer group"
              >
                <div className="text-xs font-bold text-[#00ff9d] group-hover:text-black">
                  📄 텍스트 파일 (.txt)
                </div>
                <div className="text-[10px] text-emerald-400 group-hover:text-black font-semibold">
                  범용 텍스트 에디터용 순수 문자열 포맷
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleExport('md')}
                className="w-full p-3 rounded-lg bg-[#07251a] hover:bg-[#00ff9d] border border-emerald-500/50 text-left hover:text-black transition-all cursor-pointer group"
              >
                <div className="text-xs font-bold text-[#00ff9d] group-hover:text-black">
                  📝 마크다운 파일 (.md)
                </div>
                <div className="text-[10px] text-emerald-400 group-hover:text-black font-semibold">
                  제목, 단락 서식이 포함된 표준 마크다운 문서
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleExport('html')}
                className="w-full p-3 rounded-lg bg-[#07251a] hover:bg-[#00ff9d] border border-emerald-500/50 text-left hover:text-black transition-all cursor-pointer group"
              >
                <div className="text-xs font-bold text-[#00ff9d] group-hover:text-black">
                  🌐 웹 문서 파일 (.html)
                </div>
                <div className="text-[10px] text-emerald-400 group-hover:text-black font-semibold">
                  웹 브라우저에서 바로 열 수 있는 스타일링 문서
                </div>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
