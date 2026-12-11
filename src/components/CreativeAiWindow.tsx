import { useState, useEffect, useRef, useCallback } from 'react';
import { BookOpen, Check, Copy, Dice5, Download, FileText, FolderOpen, Orbit, RefreshCw, Save, Search, Shuffle, SlidersHorizontal, Sparkles, Trash2, UserRound, Wand2, X } from 'lucide-react';
import { useWindowManager, createDefaultFolderWindowState } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import { CyberWindowControls } from './CyberWindowFrame';
import { GEMINI_MODELS, geminiRequest } from '../utils/geminiClient';
import { collectArchiveSources, approveEntity, AiEntity } from '../utils/archiveAiData';
import { STORY_REVIEW_OPTIONS, SETTING_REVIEW_OPTIONS, normalizeCreativeReview, isSettingIssue, CreativeReviewResult } from '../utils/creativeAiReview';
import './creativeAi.css';

export const CREATIVE_AI_WINDOW_ID = 'creative_ai';
export interface StoryArchiveItem { id: string; title: string; content: string; source: string; }
type Tab = 'keyword' | 'character' | 'dimension' | 'setting' | 'story';
type ReviewTab = 'summary' | 'suggestions' | 'issues' | 'sentences';
const NAV_ITEMS = [
  { id: 'keyword', label: '키워드 생성', icon: Dice5 }, { id: 'character', label: '캐릭터 제작', icon: UserRound },
  { id: 'dimension', label: '차원 제작', icon: Orbit }, { id: 'setting', label: '설정 검토', icon: Search }, { id: 'story', label: '스토리 검토', icon: BookOpen },
] as const;
const CATEGORIES = ['전체 카테고리', '인물·성격', '외형·의상', '관계·감정', '사건·갈등', '장소·차원', '판타지', '일상·로맨스', 'SF·사이버펑크', '미스터리·공포'];
const STORE_KEY = 'omnis_creative_ai_workspace_v2';
const MAX_TEXT = 20000;
interface Creation { mode: 'random' | 'conditions'; draft: string; entity: AiEntity | null; }
interface Review { title: string; content: string; options: string[]; result: CreativeReviewResult | null; reviewedContent: string; resultTab: ReviewTab; }
interface Workspace {
  version: 2; activeTab: Tab; model: string;
  keyword: { category: string; groups: { hint: string; count: number; words: string[] }[] };
  character: Creation; dimension: Creation; setting: Review; story: Review;
}
function emptyReview(kind: 'setting' | 'story'): Review {
  return { title: '', content: '', options: kind === 'story' ? ['spelling', 'readability', 'conflict'] : SETTING_REVIEW_OPTIONS.map(x => x.id), result: null, reviewedContent: '', resultTab: 'summary' };
}
function initialWorkspace(): Workspace {
  return { version: 2, activeTab: 'keyword', model: GEMINI_MODELS[0],
    keyword: { category: CATEGORIES[0], groups: Array.from({ length: 3 }, () => ({ hint: '', count: 2, words: [] })) },
    character: { mode: 'random', draft: '', entity: null }, dimension: { mode: 'random', draft: '', entity: null },
    setting: emptyReview('setting'), story: emptyReview('story') };
}
function parseWorkspace(raw: any): Workspace {
  if (raw?.version !== 2) throw new Error('창작 AI 저장 파일 형식이 아니에요.');
  const base = initialWorkspace();
  if (NAV_ITEMS.some(n => n.id === raw.activeTab)) base.activeTab = raw.activeTab;
  if (GEMINI_MODELS.includes(raw.model)) base.model = raw.model;
  if (typeof raw.keyword?.category === 'string') base.keyword.category = raw.keyword.category;
  base.keyword.groups = base.keyword.groups.map((g, i) => {
    const v = raw.keyword?.groups?.[i];
    return { hint: typeof v?.hint === 'string' ? v.hint.slice(0, 120) : '', count: [1, 2, 3].includes(v?.count) ? v.count : 2,
      words: Array.isArray(v?.words) ? v.words.filter((x: unknown) => typeof x === 'string').slice(0, 3) : g.words };
  });
  for (const kind of ['character', 'dimension'] as const) {
    const v = raw[kind];
    base[kind] = { mode: v?.mode === 'conditions' ? 'conditions' : 'random', draft: typeof v?.draft === 'string' ? v.draft.slice(0, 3000) : '',
      entity: v?.entity && typeof v.entity.name === 'string' && typeof v.entity.description === 'string' ? {
        id: typeof v.entity.id === 'string' ? v.entity.id : crypto.randomUUID(), kind: kind === 'character' ? 'character' : 'planet',
        name: v.entity.name, description: v.entity.description,
        ...Object.fromEntries(['role', 'personality', 'rules', 'conflictNotes', 'approvedId'].filter(k => typeof v.entity[k] === 'string').map(k => [k, v.entity[k]])),
      } : null };
  }
  for (const kind of ['setting', 'story'] as const) {
    const v = raw[kind], opts = kind === 'story' ? STORY_REVIEW_OPTIONS : SETTING_REVIEW_OPTIONS;
    base[kind] = { ...base[kind], title: typeof v?.title === 'string' ? v.title.slice(0, 200) : '', content: typeof v?.content === 'string' ? v.content.slice(0, MAX_TEXT) : '',
      options: Array.isArray(v?.options) ? opts.filter(o => v.options.includes(o.id)).map(o => o.id) : base[kind].options,
      reviewedContent: typeof v?.reviewedContent === 'string' ? v.reviewedContent.slice(0, MAX_TEXT) : '' };
    if (v?.result?.summary) base[kind].result = normalizeCreativeReview({ result: { ...v.result, overallSummary: v.result.summary, scoreOrStatus: v.result.status } });
  }
  return base;
}
function readWorkspace(): Workspace { try { const raw = localStorage.getItem(STORE_KEY); return raw ? parseWorkspace(JSON.parse(raw)) : initialWorkspace(); } catch { return initialWorkspace(); } }
function BunnyMark() {
  return <svg viewBox="0 0 64 70" fill="none" aria-hidden="true"><path d="M19 34C5 8 12-6 21 10L29 30M36 30C41 0 58-4 50 20L43 35M20 32C6 38 4 55 17 60C29 66 49 62 53 53C60 37 44 28 20 32Z" stroke="currentColor" strokeWidth="2.7"/><path d="M22 45V49M40 44V48" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round"/><path d="M29 53L32 55L35 52" stroke="currentColor" strokeWidth="2"/></svg>;
}
function Art({ kind }: { kind: 'rabbit' | 'character' | 'dimension' | 'book' | 'check' }) {
  // Render only decorative regions of the supplied artwork. Every control is real HTML.
  return <div className={`cai-art cai-art-${kind}`} aria-hidden="true"><img src={kind === 'book' ? '/creative-ai/story-review.jpg' : '/creative-ai/reference-grid.jpg'} alt="" draggable={false}/></div>;
}
function ReviewItems({ items }: { items: CreativeReviewResult['items'] }) {
  if (!items.length) return <div className="cai-empty small"><Check/><p>이 탭에 표시할 제안이 없어요.<br/><small>검토 범위와 자세한 내용은 전체 요약을 확인해 주세요.</small></p></div>;
  return <div className="cai-review-items">{items.map((item, i) => <article key={`${item.id}-${i}`}>
    <span className="cai-badge">{item.category || '검토 의견'}</span>
    {item.before && <p className="cai-before"><b>원문</b>{item.before}</p>}
    {item.after && <p className="cai-after"><b>제안</b>{item.after}</p>}
    {item.reason && <p>{item.reason}</p>}{item.evidence && <blockquote>근거 · {item.evidence}</blockquote>}
    {item.alternatives.map((a, j) => <p key={j} className="cai-alternative">대안 {j + 1} · {a}</p>)}
  </article>)}</div>;
}

export function CreativeAiWindow() {
  const windowRef = useRef<HTMLDivElement | null>(null);
  const { windows, closeWindow, bringToFront, isWindowFocused } = useWindowManager();
  const windowState = windows[CREATIVE_AI_WINDOW_ID] || createDefaultFolderWindowState(CREATIVE_AI_WINDOW_ID, '창작 AI');
  const { isDragging, titleBarProps, windowStyle } = useDraggableWindow(CREATIVE_AI_WINDOW_ID, windowRef);
  const { resizeHandles, isResizing } = useResizableWindow(CREATIVE_AI_WINDOW_ID, windowRef, { width: 360, height: 480 });
  const [workspace, setWorkspace] = useState<Workspace>(readWorkspace);
  const [archiveStories, setArchiveStories] = useState<StoryArchiveItem[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<Tab | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [dialog, setDialog] = useState<'generate' | 'load' | 'clear' | 'close' | null>(null);
  const [loadId, setLoadId] = useState('');
  const [hasSaved, setHasSaved] = useState(false);
  const requestLock = useRef(false);
  const mounted = useRef(true);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const activeTab = workspace.activeTab;
  const activeNav = NAV_ITEMS.find(n => n.id === activeTab)!;
  const HeadingIcon = activeNav.icon;
  const reviewKind = activeTab === 'setting' ? 'setting' : 'story';
  const review = workspace[reviewKind];
  const options = reviewKind === 'setting' ? SETTING_REVIEW_OPTIONS : STORY_REVIEW_OPTIONS;
  const creationKind = activeTab === 'dimension' ? 'dimension' : 'character';
  const creation = workspace[creationKind];
  const change = (fn: (previous: Workspace) => Workspace) => { setWorkspace(fn); setDirty(true); };
  const updateReview = (patch: Partial<Review>) => change(p => ({ ...p, [reviewKind]: { ...p[reviewKind], ...patch } }));
  const updateCreation = (patch: Partial<Creation>) => change(p => ({ ...p, [creationKind]: { ...p[creationKind], ...patch } }));
  const flash = (text: string) => { setNotice(text); if (noticeTimer.current) clearTimeout(noticeTimer.current); noticeTimer.current = setTimeout(() => setNotice(''), 4000); };
  const loadArchiveStories = useCallback(() => {
    const list: StoryArchiveItem[] = [];

    // 1. omnis_story_writing_chapters (집필실 챕터)
    try {
      const raw = localStorage.getItem('omnis_story_writing_chapters');
      if (raw) {
        const items = JSON.parse(raw);
        if (Array.isArray(items)) {
          items.forEach((item: any, i: number) => {
            if (item && (item.title || item.content)) {
              list.push({
                id: `chap-${item.id || i}`,
                title: item.title || `집필실 챕터 #${i + 1}`,
                content: item.content || '',
                source: '집필실 챕터',
              });
            }
          });
        }
      }
    } catch {}

    // 2. omnis_lore_items_STORY (메인 스토리)
    try {
      const raw = localStorage.getItem('omnis_lore_items_STORY');
      if (raw) {
        const items = JSON.parse(raw);
        if (Array.isArray(items)) {
          items.forEach((item: any, i: number) => {
            if (item && (item.title || item.content || item.summary)) {
              list.push({
                id: `story-${item.id || i}`,
                title: item.title || `메인 스토리 #${i + 1}`,
                content: item.content || item.summary || '',
                source: '메인 스토리 로그',
              });
            }
          });
        }
      }
    } catch {}

    // 3. omnis_lore_items_WORLD (세계관 기록)
    try {
      const raw = localStorage.getItem('omnis_lore_items_WORLD');
      if (raw) {
        const items = JSON.parse(raw);
        if (Array.isArray(items)) {
          items.forEach((item: any, i: number) => {
            if (item && (item.title || item.content || item.summary)) {
              list.push({
                id: `world-${item.id || i}`,
                title: item.title || `세계관 설정 #${i + 1}`,
                content: item.content || item.summary || '',
                source: '세계관 세부 기록',
              });
            }
          });
        }
      }
    } catch {}

    // 4. omnis_lore_items_SCRAP (서브 스크랩)
    try {
      const raw = localStorage.getItem('omnis_lore_items_SCRAP');
      if (raw) {
        const items = JSON.parse(raw);
        if (Array.isArray(items)) {
          items.forEach((item: any, i: number) => {
            if (item && (item.title || item.content || item.summary)) {
              list.push({
                id: `scrap-${item.id || i}`,
                title: item.title || `서브 스크랩 #${i + 1}`,
                content: item.content || item.summary || '',
                source: '서브 스크랩',
              });
            }
          });
        }
      }
    } catch {}

    // 5. omnis_lore_items_EVENTS (사건 연표)
    try {
      const raw = localStorage.getItem('omnis_lore_items_EVENTS');
      if (raw) {
        const items = JSON.parse(raw);
        if (Array.isArray(items)) {
          items.forEach((item: any, i: number) => {
            if (item && (item.title || item.content || item.summary)) {
              list.push({
                id: `events-${item.id || i}`,
                title: item.title || `사건 기록 #${i + 1}`,
                content: item.content || item.summary || '',
                source: '사건/에피소드 기록',
              });
            }
          });
        }
      }
    } catch {}

    // 6. omnis_story_setting_notes (플롯/설정 메모)
    try {
      const raw = localStorage.getItem('omnis_story_setting_notes');
      if (raw) {
        const items = JSON.parse(raw);
        if (Array.isArray(items)) {
          items.forEach((item: any, i: number) => {
            if (item && (item.title || item.content)) {
              list.push({
                id: `note-${item.id || i}`,
                title: item.title || `설정 메모 #${i + 1}`,
                content: item.content || '',
                source: '설정/플롯 메모',
              });
            }
          });
        }
      }
    } catch {}

    // 7. omnis_unclassified_scraps (미분류 스크랩)
    try {
      const raw = localStorage.getItem('omnis_unclassified_scraps');
      if (raw) {
        const items = JSON.parse(raw);
        if (Array.isArray(items)) {
          items.forEach((item: any, i: number) => {
            if (item && item.text) {
              list.push({
                id: `unclassified-${item.id || i}`,
                title: `미분류 스크랩 #${i + 1} (${item.text.slice(0, 15)}...)`,
                content: item.text,
                source: '미분류 스크랩',
              });
            }
          });
        }
      }
    } catch {}

    setArchiveStories(list.filter(item => typeof item.title === 'string' && typeof item.content === 'string'));
  }, []);
  useEffect(() => {
    mounted.current = true;
    loadArchiveStories();
    window.addEventListener('omnis-ai-data-changed', loadArchiveStories);
    window.addEventListener('storage', loadArchiveStories);
    return () => { mounted.current = false; if (noticeTimer.current) clearTimeout(noticeTimer.current); window.removeEventListener('omnis-ai-data-changed', loadArchiveStories); window.removeEventListener('storage', loadArchiveStories); };
  }, [loadArchiveStories]);
  useEffect(() => {
    if (!busy) return;
    setElapsed(0);
    const interval = setInterval(() => setElapsed(n => n + 1), 1000);
    return () => clearInterval(interval);
  }, [busy]);
  useEffect(() => {
    if (!dirty) return;
    const guard = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);
  useEffect(() => {
    if (!dialog) return;
    const previous = document.activeElement as HTMLElement | null;
    const root = dialogRef.current;
    root?.querySelector<HTMLElement>('button, select, input')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDialog(null); return; }
      if (e.key !== 'Tab') return;
      const nodes = Array.from(root?.querySelectorAll<HTMLElement>('button:not(:disabled), select, input:not([type="file"])') || []);
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    root?.addEventListener('keydown', onKey);
    return () => { root?.removeEventListener('keydown', onKey); previous?.focus(); };
  }, [dialog]);

  const save = (): boolean => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(workspace)); setDirty(false); flash('입력 내용과 결과를 이 기기에 저장했어요.'); return true; }
    catch { setError('기기 저장 공간이 부족하거나 저장이 차단되어 있어요. 파일 내보내기를 이용해 주세요.'); return false; }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(workspace, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `creative-ai-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); flash('창작 AI 작업 파일을 내보냈어요.');
  };
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); flash('복사했어요.'); }
    catch { setError('복사 권한을 확인해 주세요. 결과를 직접 선택해서 복사할 수도 있어요.'); }
  };
  const openLoad = () => {
    loadArchiveStories(); setLoadId('');
    try { setHasSaved(!!localStorage.getItem(STORE_KEY)); } catch { setHasSaved(false); }
    setDialog('load');
  };
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('2MB 이하의 TXT, MD 또는 창작 AI JSON 파일을 선택해 주세요.');
      const text = await file.text();
      if (/\.json$/i.test(file.name)) { change(() => parseWorkspace(JSON.parse(text))); }
      else {
        if (!/\.(txt|md)$/i.test(file.name)) throw new Error('TXT, MD 또는 창작 AI JSON 파일만 불러올 수 있어요.');
        if (text.length > MAX_TEXT) throw new Error('본문이 20,000자를 넘어요. 문서를 나누어 불러와 주세요.');
        change(p => ({ ...p, activeTab: reviewKind, [reviewKind]: { ...emptyReview(reviewKind), title: file.name.replace(/\.[^.]+$/, ''), content: text } }));
      }
      setDialog(null); setError(''); flash('파일을 불러왔어요. 저장 버튼으로 보관할 수 있어요.');
    } catch (e: any) { setError(e.message || '파일을 불러오지 못했어요.'); }
  };
  const loadSelected = () => {
    try {
      if (loadId === '__workspace') { setWorkspace(parseWorkspace(JSON.parse(localStorage.getItem(STORE_KEY) || 'null'))); setDirty(false); }
      else {
        const item = archiveStories.find(s => s.id === loadId);
        if (!item) throw new Error('불러올 문서를 선택해 주세요.');
        if (item.content.length > MAX_TEXT) throw new Error('20,000자를 넘는 문서예요. 필요한 부분을 나누어 붙여넣어 주세요.');
        change(p => ({ ...p, activeTab: reviewKind, [reviewKind]: { ...emptyReview(reviewKind), title: item.title, content: item.content } }));
      }
      setDialog(null); setError(''); flash('저장된 내용을 불러왔어요.');
    } catch (e: any) { setError(e.message || '저장된 내용을 읽지 못했어요.'); }
  };
  const request = () => {
    if (requestLock.current) return;
    setError('');
    if ((activeTab === 'character' || activeTab === 'dimension') && creation.mode === 'conditions' && !creation.draft.trim()) { setError('생성할 조건을 입력해 주세요.'); return; }
    if ((activeTab === 'setting' || activeTab === 'story') && (!review.content.trim() || !review.options.length)) { setError(!review.content.trim() ? '검토할 본문을 입력하거나 불러와 주세요.' : '검토 옵션을 하나 이상 선택해 주세요.'); return; }
    setDialog('generate');
  };
  const run = async () => {
    if (requestLock.current) return;
    requestLock.current = true;
    const tab = activeTab, snapshot = workspace;
    setDialog(null); setBusy(tab); setError('');
    try {
      if (tab === 'keyword') {
        const groups = snapshot.keyword.groups, total = groups.reduce((n, g) => n + g.count, 0);
        const instruction = `한국어 창작 키워드를 총 ${total}개 생성하세요. 카테고리: ${snapshot.keyword.category}. ${groups.map((g, i) => `조합 ${i + 1}: ${g.count}개, 조건: ${g.hint || '자유롭게'}`).join('; ')}. 조합 순서대로 하나의 keywords 배열로 반환하세요. 각 조합은 내부 키워드가 서로 어울리고 다른 조합과는 차별화되게 하세요. JSON: {"keywords":["키워드"]}`;
        const res = await geminiRequest('create', { action: 'keywords', mode: 'world', model: snapshot.model, count: total, keywords: [snapshot.keyword.category], instruction });
        const words = res.result?.keywords;
        if (!Array.isArray(words) || words.length !== total || words.some((w: unknown) => typeof w !== 'string' || !w.trim())) throw new Error('키워드 개수나 형식이 맞지 않아요. 다시 생성해 주세요.');
        if (!mounted.current) return;
        change(p => {
          let cursor = 0;
          return { ...p, keyword: { ...snapshot.keyword, groups: groups.map(g => ({ ...g, words: words.slice(cursor, cursor += g.count) })) } };
        });
      } else if (tab === 'character' || tab === 'dimension') {
        const data = snapshot[tab];
        const sources = await collectArchiveSources();
        const instruction = `${data.mode === 'random' ? '완전 랜덤으로 전체 설정을 자유롭게 생성하세요. 이전 입력 조건은 사용하지 마세요.' : '입력 데이터의 draft 필드에 있는 사용자 조건을 반드시 반영하세요.'} ${tab === 'character' ? '캐릭터 이름, 역할, 성격, 말투, 외형, 배경' : '차원 이름, 환경, 문명, 주요 지역과 세력, 핵심 규칙'}을 상세하게 제안하세요. JSON: {"name":"이름","description":"상세 설정","role":"역할","personality":"성격·말투","rules":"규칙","conflictNotes":"기존 아카이브와의 충돌 검토"}`;
        const res = await geminiRequest('create', { action: tab === 'character' ? 'character' : 'planet', mode: 'world', model: snapshot.model, draft: data.mode === 'random' ? '' : data.draft, instruction, archiveContext: sources.context });
        const r = res.result;
        if (typeof r?.name !== 'string' || !r.name.trim() || typeof r?.description !== 'string' || !r.description.trim()) throw new Error('생성 결과 형식이 맞지 않아요. 다시 생성해 주세요.');
        if (!mounted.current) return;
        const entity: AiEntity = { id: crypto.randomUUID(), kind: tab === 'character' ? 'character' : 'planet', name: r.name, description: r.description,
          ...Object.fromEntries(['role', 'personality', 'rules', 'conflictNotes'].filter(k => typeof r[k] === 'string').map(k => [k, r[k]])) };
        change(p => ({ ...p, [tab]: { ...p[tab], entity } }));
      } else {
        const data = snapshot[tab];
        const sources = await collectArchiveSources();
        const response = await geminiRequest('review', { model: snapshot.model, category: tab === 'setting' ? 'WORLD' : 'MAIN_STORY', reviewType: tab === 'setting' ? 'SETTING_CONFLICT' : 'SPELL_CHECK', creativeReview: tab, reviewOptions: data.options, documentTitle: data.title || '제목 없는 문서', documentContent: data.content, archiveContext: sources.context });
        const result = normalizeCreativeReview(response);
        if (!mounted.current) return;
        change(p => ({ ...p, [tab]: { ...p[tab], result, reviewedContent: data.content, resultTab: 'summary' } }));
      }
      flash('완료했어요. 결과를 확인한 뒤 저장해 주세요.');
    } catch (e: any) { if (mounted.current) setError(e.message || 'AI 요청을 처리하지 못했어요.'); }
    finally { requestLock.current = false; if (mounted.current) setBusy(null); }
  };
  const addEntity = async () => {
    if (!creation.entity || requestLock.current) return;
    requestLock.current = true; setBusy(activeTab); setError('');
    try { const approvedId = await approveEntity(creation.entity); if (mounted.current) { updateCreation({ entity: { ...creation.entity, approvedId } }); flash(creationKind === 'character' ? '인물 도감에 추가했어요.' : '세계관 행성·차원 목록에 추가했어요.'); } }
    catch (e: any) { if (mounted.current) setError(e.message || '추가하지 못했어요.'); }
    finally { requestLock.current = false; if (mounted.current) setBusy(null); }
  };
  const clearCurrent = () => {
    change(p => ({ ...p, [activeTab]: initialWorkspace()[activeTab] })); setDialog(null); setError('');
  };
  if (!windowState.isOpen) return null;
  const keywordText = workspace.keyword.groups.map((g, i) => `조합 ${i + 1}: ${g.words.join(', ')}`).join('\n');
  const entityText = creation.entity ? [creation.entity.name, creation.entity.description, creation.entity.role, creation.entity.personality, creation.entity.rules, creation.entity.conflictNotes].filter(Boolean).join('\n\n') : '';
  const primary = (label: string, Icon = Sparkles) => <button type="button" className="cai-button cai-primary" disabled={!!busy} onClick={request}><Icon size={23}/>{label}</button>;
  return <div ref={windowRef} data-window-id={CREATIVE_AI_WINDOW_ID} data-focused={isWindowFocused(CREATIVE_AI_WINDOW_ID)} className={`creative-ai-window ${windowState.isMinimized ? 'cai-minimized' : ''} ${isDragging || isResizing ? 'cai-moving' : ''}`} onPointerDown={() => bringToFront(CREATIVE_AI_WINDOW_ID)}
    style={{
      ...windowStyle,
      ...(windowState.isMaximized
        ? { left: 6, top: 6, right: 6, bottom: 'calc(56px + env(safe-area-inset-bottom, 0px))', width: 'auto', height: 'auto', maxWidth: 'none', maxHeight: 'none' }
        : { width: windowState.size.width, height: windowState.size.height, maxWidth: 'calc(100vw - 12px)', maxHeight: 'calc(100dvh - 60px)' }),
    }}>
    <div className="cai-shell">
      <header {...titleBarProps} className={`cai-titlebar ${titleBarProps.className || ''}`}>
        <div className="cai-brand"><BunnyMark/><div><strong>CYBER RABBIT OS</strong><small>CREATIVE AI SYSTEM</small></div></div>
        <CyberWindowControls
          windowId={CREATIVE_AI_WINDOW_ID}
          windowLabel="창작 AI"
          closeDisabled={!!busy}
          onClose={() => dirty ? setDialog('close') : closeWindow(CREATIVE_AI_WINDOW_ID)}
          className="cai-window-controls"
        />
      </header>
      <div className="cai-hero cai-frame">
        <Wand2 className="cai-wand"/>
        <div><h1>창작 AI</h1><p>CREATIVE AI TOOL</p></div>
        <svg className="cai-wave" viewBox="0 0 270 50" aria-hidden="true">
          <path d="M0 25H80L85 20L90 30L95 15L100 37L105 8L110 43L115 18L120 29L125 22L130 27H270" stroke="#dca0f7" strokeWidth="1.6" strokeOpacity="0.4" fill="none"/>
          <path d="M0 25H80L85 20L90 30L95 15L100 37L105 8L110 43L115 18L120 29L125 22L130 27H270" stroke="#00f3ff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" fill="none" className="cai-wave-light-beam"/>
        </svg>
        <div className="cai-hero-bunny"><BunnyMark/></div>
      </div>
      <div className="cai-body">
        <aside className="cai-sidebar cai-frame"><nav aria-label="창작 AI 메뉴">{NAV_ITEMS.map(({ id, label, icon: Icon }) => <button key={id} type="button" className={`cai-button cai-nav ${activeTab === id ? 'is-active' : ''}`} aria-current={activeTab === id ? 'page' : undefined} onClick={() => { setWorkspace(p => ({ ...p, activeTab: id })); setError(''); }}><Icon/><span>{label}</span>{busy === id && <RefreshCw className="cai-spin" size={14}/>}</button>)}</nav><Art kind="rabbit"/></aside>
        <main className="cai-content cai-frame" aria-label="창작 AI 작업 영역">
          <div className="cai-panel-heading"><HeadingIcon/><h2>{activeNav.label}</h2><span aria-hidden="true" className="cai-blossoms">✿<i>✿</i>✿</span></div>
          <div className="cai-scroll" aria-busy={busy === activeTab}>
            {error && <div className="cai-alert" role="alert"><span>{error}</span><button aria-label="오류 닫기" onClick={() => setError('')}><X size={17}/></button></div>}
            {busy && <div className="cai-progress" role="status"><RefreshCw className="cai-spin" size={18}/><div>{NAV_ITEMS.find(n => n.id === busy)?.label} 진행 중 · {elapsed}초<small>AI 응답을 기다리고 있어요. 완료 시간은 요청에 따라 달라져요.</small></div></div>}
            {activeTab === 'keyword' && <section className="cai-section cai-keywords">
              <label className="cai-label" htmlFor="cai-category">카테고리 선택</label>
              <select id="cai-category" value={workspace.keyword.category} disabled={!!busy} onChange={e => change(p => ({ ...p, keyword: { ...p.keyword, category: e.target.value } }))}>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select>
              <h3 className="cai-label">생성 옵션</h3><div className="cai-combinations">{workspace.keyword.groups.map((g, i) => <article key={i} className="cai-combination cai-frame"><h4>조합 {i + 1}</h4>
                <input aria-label={`조합 ${i + 1} 조건`} value={g.hint} maxLength={120} disabled={!!busy} placeholder="조건 입력 (선택)" onChange={e => change(p => ({ ...p, keyword: { ...p.keyword, groups: p.keyword.groups.map((v, n) => n === i ? { ...v, hint: e.target.value } : v) } }))}/>
                <div className="cai-keyword-slots">{g.words.length ? g.words.map((word, j) => <span key={j}>{word}</span>) : Array.from({ length: g.count }, (_, j) => <span key={j} className="is-empty">키워드 {j + 1}</span>)}</div>
                <label className="cai-count">개수 <select aria-label={`조합 ${i + 1} 개수`} value={g.count} disabled={!!busy} onChange={e => change(p => ({ ...p, keyword: { ...p.keyword, groups: p.keyword.groups.map((v, n) => n === i ? { ...v, count: Number(e.target.value) } : v) } }))}>{[1, 2, 3].map(n => <option key={n} value={n}>{n}개</option>)}</select></label>
              </article>)}</div>
              <div className="cai-center">{primary('생성', Shuffle)}</div>
              <p className="cai-hint">세 가지 조합에서 마음에 드는 영감을 골라 보세요.</p>
              <div className="cai-actions"><button className="cai-button" disabled={!workspace.keyword.groups.some(g => g.words.length)} onClick={() => copy(keywordText)}><Copy size={17}/>전체 복사</button><button className="cai-button" disabled={!!busy} onClick={() => setDialog('clear')}><Trash2 size={17}/>지우기</button></div>
            </section>}
            {(activeTab === 'character' || activeTab === 'dimension') && <section className="cai-section cai-creation">
              <div className="cai-choice-grid">{[{ mode: 'random', title: '완전 랜덤', icon: Dice5, desc: creationKind === 'character' ? 'AI가 전체 설정을\n자유롭게 생성합니다' : '하나의 차원을\n전체 설정으로 생성합니다' }, { mode: 'conditions', title: '조건 지정', icon: SlidersHorizontal, desc: '일부 조건을 설정하고\n생성합니다' }].map(({ mode, title, icon: Icon, desc }) => <button key={mode} className={`cai-choice cai-frame ${creation.mode === mode ? 'is-active' : ''}`} aria-pressed={creation.mode === mode} disabled={!!busy} onClick={() => updateCreation({ mode: mode as Creation['mode'] })}><Icon/><strong>{title}</strong><small>{desc}</small></button>)}</div>
              {creation.mode === 'conditions' && <div className="cai-conditions"><label className="cai-label" htmlFor="cai-conditions">{creationKind === 'character' ? '캐릭터 조건' : '차원 조건'}</label><textarea id="cai-conditions" value={creation.draft} maxLength={3000} disabled={!!busy} onChange={e => updateCreation({ draft: e.target.value })} placeholder={creationKind === 'character' ? '예: 벚꽃을 먹고 진화한 슬라임. 호기심은 많지만 돌아다니기는 귀찮아해요.' : '예: 하늘에 떠 있는 섬과 온실 도시. 모든 생명은 빛을 먹고 자라요.'}/><small className="cai-counter">{creation.draft.length.toLocaleString()} / 3,000</small></div>}
              <div className="cai-center">{primary('생성하기')}</div>
              {creation.entity ? <article className="cai-entity cai-frame"><div className="cai-result-title"><h3>{creation.entity.name}</h3><span className="cai-badge">{creation.entity.approvedId ? '아카이브에 추가됨' : '새로운 제안'}</span></div><p>{creation.entity.description}</p>{([['role', '역할'], ['personality', '성격·말투'], ['rules', '세계관 규칙'], ['conflictNotes', '기존 설정 검토']] as const).map(([k, label]) => creation.entity?.[k] && <div key={k}><h4>{label}</h4><p>{creation.entity[k]}</p></div>)}<div className="cai-actions"><button className="cai-button" onClick={() => copy(entityText)}><Copy size={16}/>복사</button><button className="cai-button" disabled={!!busy || !!creation.entity.approvedId} onClick={addEntity}><Save size={16}/>{creation.entity.approvedId ? '추가 완료' : creationKind === 'character' ? '인물 도감에 추가' : '행성·차원 목록에 추가'}</button></div></article> : <Art kind={creationKind}/>}
            </section>}
            {(activeTab === 'setting' || activeTab === 'story') && <>
              <section className="cai-section cai-review-input">
                <div className="cai-input-heading"><h3 className="cai-label">{reviewKind === 'story' ? '스토리 텍스트 입력' : '설정 텍스트 입력'}</h3><div className="cai-actions"><button className="cai-button" disabled={!!busy} onClick={() => { updateReview({ title: reviewKind === 'story' ? '예시: 벚꽃 온실' : '예시: 빛의 정원', content: reviewKind === 'story' ? '주인공은 온실 문 앞에서 한참을 망설였다. 바깥은 비가 내리고 있었다. 우산을 챙기지 않은 채 정원으로 뛰어나가자 젖은 벚꽃잎이 바람을 따라 흩날렸다. 새싹을 발견한 주인공은 신나게 정원을 거닐었다.' : '빛의 정원에서는 모든 식물이 달빛으로만 자란다. 정원의 밤은 일 년에 하루뿐이다. 주민들은 매일 새로 자란 식물을 수확한다.', result: null, reviewedContent: '' }); }}><Search size={15}/>예시</button><button className="cai-button" disabled={!!busy} onClick={openLoad}><FolderOpen size={15}/>불러오기</button><button className="cai-button" disabled={!!busy} onClick={save}><Save size={15}/>저장</button></div></div>
                <input className="cai-document-title" aria-label="문서 제목" value={review.title} maxLength={200} disabled={!!busy} placeholder="문서 제목 (선택)" onChange={e => updateReview({ title: e.target.value })}/>
                <div className="cai-textarea-wrap"><textarea aria-label={reviewKind === 'story' ? '스토리 본문' : '설정 본문'} value={review.content} disabled={!!busy} maxLength={MAX_TEXT} placeholder={`검토할 ${reviewKind === 'story' ? '스토리를' : '설정을'} 입력하거나 붙여넣어 주세요.`} onChange={e => updateReview({ content: e.target.value })}/><span className="cai-counter">{review.content.length.toLocaleString()} / 20,000</span></div>
                <div className="cai-review-controls"><h3 className="cai-label">검토 옵션</h3><div className="cai-options">{options.map(o => <label key={o.id}><input type="checkbox" checked={review.options.includes(o.id)} disabled={!!busy} onChange={() => updateReview({ options: review.options.includes(o.id) ? review.options.filter(v => v !== o.id) : [...review.options, o.id] })}/><span>{o.label}</span></label>)}</div><div className="cai-review-run">{primary('검토하기', Search)}</div>{reviewKind === 'setting' && <Art kind="check"/>}</div>
              </section>
              <section className="cai-section cai-results"><div className="cai-result-title"><h3 className="cai-label">검토 결과</h3>{review.result && <button className="cai-button" onClick={() => copy([review.result!.summary, ...review.result!.items.map(v => [v.category, v.before, v.after, v.reason, v.evidence, ...v.alternatives].filter(Boolean).join('\n')), review.result!.correctedFullText].filter(Boolean).join('\n\n'))}><Copy size={15}/>결과 복사</button>}</div>
                <div className="cai-result-tabs" role="tablist" aria-label="검토 결과 분류">{([{ id: 'summary', label: '전체 요약' }, { id: 'suggestions', label: '수정 제안' }, { id: 'issues', label: '설정 이슈' }, { id: 'sentences', label: '문장 추천' }] as const).map(t => <button key={t.id} id={`cai-result-${t.id}`} role="tab" aria-selected={review.resultTab === t.id} aria-controls="cai-review-panel" tabIndex={review.resultTab === t.id ? 0 : -1} onKeyDown={e => {
                    const ids: ReviewTab[] = ['summary', 'suggestions', 'issues', 'sentences'];
                    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
                    e.preventDefault();
                    const next = e.key === 'Home' ? ids[0] : e.key === 'End' ? ids[3] : ids[(ids.indexOf(t.id) + (e.key === 'ArrowRight' ? 1 : 3)) % 4];
                    setWorkspace(p => ({ ...p, [reviewKind]: { ...p[reviewKind], resultTab: next } }));
                    windowRef.current?.querySelector<HTMLElement>(`#cai-result-${next}`)?.focus();
                  }} className={`cai-button ${review.resultTab === t.id ? 'is-active' : ''}`} onClick={() => setWorkspace(p => ({ ...p, [reviewKind]: { ...p[reviewKind], resultTab: t.id } }))}>{t.label}</button>)}</div>
                {review.result && review.reviewedContent !== review.content && <p className="cai-stale">본문이 변경되었어요. 아래는 변경 전 본문의 검토 결과예요.</p>}
                <div id="cai-review-panel" role="tabpanel" aria-labelledby={`cai-result-${review.resultTab}`} className="cai-result-box" tabIndex={0}>
                  {!review.result ? <div className="cai-empty"><Sparkles/><p>검토 결과가 여기에 표시됩니다.</p><Art kind="book"/></div> : review.resultTab === 'summary' ? <><span className="cai-badge">{review.result.status || '검토 완료'}</span><p className="cai-summary">{review.result.summary}</p><small>{review.result.items.length}개의 검토 의견 · 제안은 원문에 자동 반영되지 않아요.</small></> : review.resultTab === 'suggestions' ? <ReviewItems items={review.result.items.filter(v => v.severity !== 'GOOD' && !isSettingIssue(v))}/> : review.resultTab === 'issues' ? <ReviewItems items={review.result.items.filter(isSettingIssue)}/> : <><ReviewItems items={review.result.items.filter(v => v.severity !== 'GOOD' && !!(v.after || v.alternatives.length))}/>{review.result.correctedFullText && <details className="cai-corrected"><summary>교정 참고 본문 보기</summary><p>{review.result.correctedFullText}</p><button className="cai-button" onClick={() => copy(review.result!.correctedFullText)}><Copy size={15}/>교정 본문 복사</button></details>}</>}
                </div>
              </section>
            </>}
          </div>
          <footer className="cai-footer"><label className="cai-model">AI 모델<select aria-label="AI 모델" value={workspace.model} disabled={!!busy} onChange={e => change(p => ({ ...p, model: e.target.value }))}>{GEMINI_MODELS.map(m => <option key={m}>{m}</option>)}</select></label><span className="cai-save-state">{dirty ? '저장하지 않은 변경' : '수동 저장'}</span><div className="cai-actions"><button className="cai-button" disabled={!!busy} onClick={openLoad} aria-label="작업 불러오기" title="작업 불러오기"><FolderOpen size={17}/></button><button className="cai-button" disabled={!!busy} onClick={save}><Save size={16}/>저장</button><button className="cai-button" disabled={!!busy} onClick={download} aria-label="작업 파일 내보내기" title="작업 파일 내보내기"><Download size={17}/></button>{activeTab !== 'keyword' && <button className="cai-button" disabled={!!busy} aria-label="현재 메뉴 초기화" title="현재 메뉴 초기화" onClick={() => setDialog('clear')}><Trash2 size={17}/></button>}</div></footer>
        </main>
      </div>
      <div className="cai-bottom" aria-hidden="true"><i/><i/><i/></div>
      {notice && <div className="cai-toast" role="status"><Check size={17}/>{notice}</div>}
      {dialog && <div className="cai-modal-backdrop"><div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="cai-dialog-title" className="cai-modal cai-frame">
        <button className="cai-dialog-close" aria-label="대화상자 닫기" onClick={() => setDialog(null)}><X/></button>
        <h2 id="cai-dialog-title">{dialog === 'generate' ? `${activeNav.label} 시작` : dialog === 'load' ? '불러오기' : dialog === 'close' ? '작업을 저장할까요?' : '현재 메뉴 초기화'}</h2>
        {dialog === 'generate' && <><p>{activeTab === 'keyword' ? '세 가지 키워드 조합을 생성해요.' : activeTab === 'character' || activeTab === 'dimension' ? `${creation.mode === 'random' ? '완전 랜덤' : '입력한 조건'}으로 ${activeNav.label}을 시작해요.` : `${review.options.length}개의 옵션으로 ${review.content.length.toLocaleString()}자 본문을 검토해요.`}</p><p className="cai-hint">{workspace.model} · 설정된 API 키의 사용량이 발생해요.</p><div className="cai-actions"><button className="cai-button" onClick={() => setDialog(null)}>취소</button><button className="cai-button cai-primary" onClick={run}>시작하기</button></div></>}
        {dialog === 'load' && <><p>기기에 저장한 창작 AI 작업이나 아카이브 문서를 불러오세요.</p>{dirty && <p className="cai-stale">저장된 전체 작업을 불러오면 현재의 저장하지 않은 변경을 덮어써요. 아카이브 문서는 현재 검토 입력을 바꿔요.</p>}<select aria-label="불러올 문서" value={loadId} onChange={e => setLoadId(e.target.value)}><option value="">문서 선택</option>{hasSaved && <option value="__workspace">이 기기에 저장한 창작 AI 전체 작업</option>}{archiveStories.map(s => <option key={s.id} value={s.id}>[{s.source}] {s.title}</option>)}</select>{!archiveStories.length && !hasSaved && <p className="cai-hint">저장된 문서가 없어요. 파일을 선택하거나 직접 입력해 주세요.</p>}<div className="cai-actions"><button className="cai-button" onClick={() => fileRef.current?.click()}><FileText size={17}/>파일 선택</button><button className="cai-button cai-primary" disabled={!loadId} onClick={loadSelected}>선택 문서 불러오기</button></div><small>TXT · MD · 창작 AI JSON / 최대 2MB, 본문 20,000자</small></>}
        {dialog === 'clear' && <><p>{activeNav.label}의 입력 내용과 결과를 지워요. 저장된 작업은 저장 버튼을 누르기 전까지 유지돼요.</p><div className="cai-actions"><button className="cai-button" onClick={() => setDialog(null)}>취소</button><button className="cai-button cai-primary" onClick={clearCurrent}>초기화</button></div></>}
        {dialog === 'close' && <><p>저장하지 않은 입력과 결과가 있어요.</p><div className="cai-actions"><button className="cai-button" onClick={() => closeWindow(CREATIVE_AI_WINDOW_ID)}>저장하지 않고 닫기</button><button className="cai-button cai-primary" onClick={() => { if (save()) closeWindow(CREATIVE_AI_WINDOW_ID); }}>저장 후 닫기</button></div></>}
        {error && <p className="cai-alert" role="alert">{error}</p>}
      </div></div>}
      <input ref={fileRef} type="file" hidden accept=".txt,.md,.json" onChange={e => { void importFile(e.target.files?.[0]); e.target.value = ''; }}/>
    </div>
    {!windowState.isPinned && !windowState.isMaximized && resizeHandles}
  </div>;
}
