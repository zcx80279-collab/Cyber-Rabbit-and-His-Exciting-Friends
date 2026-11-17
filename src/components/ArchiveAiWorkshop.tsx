import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ArrowLeft, BookOpen, Check, ChevronDown, Globe, History, KeyRound, Link2, Plus, Save, ShieldCheck, Sparkles, Users, Wand2, X} from 'lucide-react';
import {ArchiveAiReviewTool} from './ArchiveAiReviewTool';
import {GeminiApiSettings} from './GeminiApiSettings';
import {StoredImage} from './StoredImage';
import {AiMode, AiEntity, AiWorkspace, AiResult, approveEntity, characterContext, collectArchiveSources, readWorkspace, savedAiDocuments, saveAiDocument, writeWorkspace} from '../utils/archiveAiData';
import {geminiRequest, GEMINI_MODELS} from '../utils/geminiClient';
const toggleId = (ids: string[], id: string) => ids.includes(id) ? ids.filter(v => v !== id) : [...ids, id];
function Fold({label, icon: Icon, children}: {label: string; icon: typeof Users; children: React.ReactNode}) {
  const [open, setOpen] = useState(true);
  return <section className="ai-fold"><button type="button" className="ai-fold-title" aria-expanded={open} onClick={() => setOpen(v => !v)}><Icon size={17}/><span>{label}</span><ChevronDown size={16} className={open ? 'ai-fold-open' : ''}/></button>{open && <div className="ai-fold-content">{children}</div>}</section>;
}
export function ArchiveAiWorkshop({mode, onBack, onEditWorld, onOpenDocuments}: {mode: AiMode; onBack: () => void; onEditWorld?: () => void; onOpenDocuments?: () => void}) {
  const [workspace, setWorkspace] = useState<AiWorkspace>(() => readWorkspace(mode)), current = useRef(workspace);
  const [sources, setSources] = useState<Awaited<ReturnType<typeof collectArchiveSources>>>({characters: [], planets: [], context: ''});
  const [loading, setLoading] = useState(true), [tab, setTab] = useState<'create' | 'history' | 'saved' | 'review' | 'documents'>('create');
  const [charactersOpen, setCharactersOpen] = useState(false), [planetsOpen, setPlanetsOpen] = useState(false), [count, setCount] = useState(3), [apiOpen, setApiOpen] = useState(false);
  const [busy, setBusy] = useState(''), [notice, setNotice] = useState(''), [storageError, setStorageError] = useState(''), [editing, setEditing] = useState(false), [planetForm, setPlanetForm] = useState(false);
  const [saved, setSaved] = useState<any[]>(() => savedAiDocuments(mode));
  const lock = useRef(false), controller = useRef<AbortController | null>(null), output = useRef<HTMLTextAreaElement>(null), mounted = useRef(true), lastSaved = useRef('');
  const commit = useCallback((action: Partial<AiWorkspace> | ((v: AiWorkspace) => AiWorkspace)) => {
    const next = typeof action === 'function' ? action(current.current) : {...current.current, ...action};
    current.current = next; setWorkspace(next);
    try {writeWorkspace(mode, next); setStorageError('');} catch {setStorageError('임시 원고를 저장하지 못했어요. 저장 공간을 확인해 주세요. 화면의 내용은 유지했어요.');}
  }, [mode]);
  useEffect(() => {
    mounted.current = true; let alive = true;
    const refresh = () => {setLoading(true); void collectArchiveSources().then(value => {if (alive) {setSources(value); setSaved(savedAiDocuments(mode));}}).catch(() => {if (alive) setNotice('아카이브 자료를 불러오지 못했어요. 기존 데이터는 유지했어요.');}).finally(() => {if (alive) setLoading(false);});};
    const restore = () => {controller.current?.abort(); const value = readWorkspace(mode); current.current = value; setWorkspace(value); lastSaved.current = ''; refresh();};
    const flush = (event: Event) => {try {writeWorkspace(mode, current.current);} catch {(event as CustomEvent<{errors: string[]}>).detail?.errors?.push('AI 임시 원고 저장에 실패했어요.');}};
    refresh();
    const events = ['omnis_characters_changed', 'omnis-ai-data-changed', 'storage', 'focus'];
    events.forEach(e => window.addEventListener(e, refresh)); window.addEventListener('omnis-backup-restored', restore); window.addEventListener('omnis-before-backup', flush);
    return () => {alive = false; mounted.current = false; controller.current?.abort(); events.forEach(e => window.removeEventListener(e, refresh)); window.removeEventListener('omnis-backup-restored', restore); window.removeEventListener('omnis-before-backup', flush);};
  }, [mode]);
  const addKeyword = () => {const word = current.current.keywordInput.trim().replace(/^#/, ''); if (word) commit(v => ({...v, keywordInput: '', keywords: [...new Set([...v.keywords, word])].slice(0, 60)}));};
  const historyWith = (next: AiResult, v: AiWorkspace) => [next, ...(v.content ? [{title: v.title, content: v.content}] : []), ...v.history].filter((item, index, arr) => arr.findIndex(other => other.content === item.content) === index).slice(0, 20);
  const run = async (action: 'keywords' | 'character' | 'planet' | 'story' | 'expand') => {
    if (lock.current) return;
    if (loading) {setNotice('아카이브 자료를 불러온 뒤 실행해 주세요.'); return;}
    lock.current = true; setBusy(action); setNotice('');
    const aborter = new AbortController(); controller.current = aborter;
    const timeout = setTimeout(() => aborter.abort(), 125000);
    try {
      const w = current.current, fresh = await collectArchiveSources();
      if (aborter.signal.aborted) throw new DOMException('취소', 'AbortError');
      const keywords = w.manualEnabled && w.keywordInput.trim() ? [...new Set([...w.keywords, w.keywordInput.trim().replace(/^#/, '')])] : w.keywords;
      const characters = [...fresh.characters.filter(c => w.characterIds.includes(c.id)).map(characterContext), ...w.temporary.filter(e => e.kind === 'character' && !e.approvedId && w.characterIds.includes(e.id))];
      const planets = [...fresh.planets.filter(p => w.planetIds.includes(p.id)), ...w.temporary.filter(e => e.kind === 'planet' && !e.approvedId && w.planetIds.includes(e.id))];
      const {result} = await geminiRequest('create', {action, mode, model: localStorage.getItem('omnis_ai_model') || GEMINI_MODELS[0], count, keywords, characters, planets, archiveContext: fresh.context, draft: w.content, instruction: w.instruction}, 'POST', aborter.signal);
      if (!mounted.current || aborter.signal.aborted) return;
      setSources(fresh);
      if (action === 'keywords') commit(v => ({...v, keywordInput: v.manualEnabled ? '' : v.keywordInput, keywords: [...new Set([...keywords, ...result.keywords.map((word: string) => word.trim()).filter(Boolean)])].slice(0, 60)}));
      else if (action === 'character' || action === 'planet') {
        const entity: AiEntity = {id: crypto.randomUUID(), kind: action, name: result.name, description: result.description, role: result.role || '', personality: result.personality || '', rules: result.rules || '', conflictNotes: result.conflictNotes || ''};
        commit(v => ({...v, temporary: [...v.temporary, entity], [action === 'character' ? 'characterIds' : 'planetIds']: [...(action === 'character' ? v.characterIds : v.planetIds), entity.id]}));
      } else {
        const next = {title: String(result.title || w.title || '제목 없는 이야기'), content: String(result.content), conflictNotes: String(result.conflictNotes || '')};
        commit(v => ({...v, ...next, keywords, keywordInput: v.manualEnabled ? '' : v.keywordInput, history: historyWith(next, v)}));
        setEditing(false); lastSaved.current = '';
      }
      setNotice('생성이 완료됐어요. 결과를 확인한 뒤 저장하거나 정식 설정으로 승인해 주세요.');
    } catch (error) {if (mounted.current) setNotice((error as Error).name === 'AbortError' ? '요청을 취소했거나 대기 시간이 지났어요. 기존 원고는 유지했어요.' : error instanceof Error ? error.message : String(error));}
    finally {clearTimeout(timeout); lock.current = false; if (mounted.current) setBusy('');}
  };
  const approve = async (entity: AiEntity) => {
    if (lock.current) return; lock.current = true; setBusy('approve'); setNotice('');
    try {
      if (!entity.name.trim() || !entity.description.trim()) throw new Error('이름과 설정을 입력해 주세요.');
      const id = await approveEntity(entity);
      if (mounted.current) {commit(v => ({...v, temporary: v.temporary.map(e => e.id === entity.id ? {...e, approvedId: id} : e)})); setNotice(`${entity.name}을 공식 ${entity.kind === 'character' ? '인물 도감' : '행성 목록'}에 등록했어요.`);}
    } catch (error) {if (mounted.current) setNotice(error instanceof Error ? error.message : String(error));}
    finally {lock.current = false; if (mounted.current) setBusy('');}
  };
  const save = () => {
    if (lock.current) return;
    const w = current.current, fingerprint = JSON.stringify([w.title, w.content]);
    if (lastSaved.current === fingerprint) {setNotice('이미 저장한 내용이에요. 수정하면 새 문서로 저장할 수 있어요.'); return;}
    try {
      saveAiDocument(mode, {title: w.title, content: w.content, conflictNotes: w.conflictNotes}, {keywords: w.keywords, characterIds: w.characterIds, planetIds: w.planetIds, temporary: w.temporary.filter(e => !e.approvedId && (w.characterIds.includes(e.id) || w.planetIds.includes(e.id)))});
      lastSaved.current = fingerprint; setSaved(savedAiDocuments(mode)); setNotice(mode === 'world' ? '새 세계관 문서로 저장했어요.' : '새 서브 스토리로 저장했어요.');
    } catch (error) {setNotice(error instanceof Error ? error.message : String(error));}
  };
  const changeEntity = (id: string, patch: Partial<AiEntity>) => commit(v => ({...v, temporary: v.temporary.map(e => e.id === id ? {...e, ...patch} : e)}));
  const tempCards = (kind: 'character' | 'planet') => workspace.temporary.filter(e => e.kind === kind).map(entity => <details key={entity.id} className="ai-temporary" open={!entity.approvedId}>
    <summary><input type="checkbox" aria-label={`임시 ${entity.name} 선택`} disabled={!!busy} checked={(kind === 'character' ? workspace.characterIds : workspace.planetIds).includes(entity.id)} onClick={e => e.stopPropagation()} onChange={() => commit(v => ({...v, [kind === 'character' ? 'characterIds' : 'planetIds']: toggleId(kind === 'character' ? v.characterIds : v.planetIds, entity.id)}))}/>{entity.name}<small>{entity.approvedId ? '정식 등록됨' : '임시 · 승인 전'}</small></summary>
    <label>이름<input aria-label={`임시 ${kind} 이름`} disabled={!!busy || !!entity.approvedId} value={entity.name} onChange={e => changeEntity(entity.id, {name: e.target.value})}/></label>
    <label>설정<textarea aria-label={`임시 ${kind} 설정`} disabled={!!busy || !!entity.approvedId} value={entity.description} onChange={e => changeEntity(entity.id, {description: e.target.value})}/></label>
    {kind === 'character' && <><label>역할<input disabled={!!busy || !!entity.approvedId} value={entity.role || ''} onChange={e => changeEntity(entity.id, {role: e.target.value})}/></label><label>성격 / 말투<textarea disabled={!!busy || !!entity.approvedId} value={entity.personality || ''} onChange={e => changeEntity(entity.id, {personality: e.target.value})}/></label></>}
    {kind === 'planet' && <label>행성 규칙<textarea disabled={!!busy || !!entity.approvedId} value={entity.rules || ''} onChange={e => changeEntity(entity.id, {rules: e.target.value})}/></label>}
    {entity.conflictNotes && <p className="ai-conflict">설정 검토: {entity.conflictNotes}</p>}
    <div className="ai-button-row">{!entity.approvedId && <button type="button" disabled={!!busy} onClick={() => void approve(entity)}><Check size={13}/>승인하고 {kind === 'character' ? '인물 도감' : '공식 행성'}에 등록</button>}<button type="button" disabled={!!busy} onClick={() => commit(v => ({...v, temporary: v.temporary.filter(e => e.id !== entity.id), characterIds: entity.approvedId ? v.characterIds : v.characterIds.filter(id => id !== entity.id), planetIds: entity.approvedId ? v.planetIds : v.planetIds.filter(id => id !== entity.id)}))}>임시 목록에서 제거</button></div>
  </details>);
  return <div className={`ai-workshop ai-workshop-${mode}`} data-ai-workshop={mode}>
    <header className="ai-workshop-header"><div><button type="button" title="아카이브로 돌아가기" disabled={!!busy} onClick={onBack}><ArrowLeft size={16}/></button>{mode === 'world' ? <Globe size={27}/> : <BookOpen size={27}/>}<h2>{mode === 'world' ? '세계관 AI 빌딩 및 도구' : 'AI 서브 스토리 제작기'}<small>{mode === 'world' ? 'AI WORLD BUILDING' : 'AI SUB STORY GENERATOR'}</small></h2></div>
      <nav>{mode === 'world' && onEditWorld && <button type="button" disabled={!!busy} onClick={onEditWorld}>설정 편집</button>}<button type="button" aria-pressed={tab === 'create'} disabled={!!busy} onClick={() => setTab('create')}><Sparkles size={14}/>{mode === 'world' ? 'AI 도구' : '스토리 제작'}</button><button type="button" disabled={!!busy} onClick={() => setTab('history')}><History size={14}/>생성 기록</button><button type="button" disabled={!!busy} onClick={() => setTab('saved')}><Save size={14}/>저장된 {mode === 'world' ? '문서' : '서브 스토리'}</button><button type="button" disabled={!!busy} onClick={() => setTab('review')}><ShieldCheck size={14}/>AI 검수 도구</button><button type="button" disabled={!!busy} onClick={() => setTab('documents')}><Link2 size={14}/>문서 연동</button><button type="button" disabled={!!busy} onClick={() => setApiOpen(true)}><KeyRound size={15}/>API 설정</button></nav>
    </header>
    {(notice || storageError) && <p className="ai-notice" role="status">{storageError || notice}</p>}
    {!!busy && <div className="ai-busy" role="status">{busy === 'approve' ? '공식 설정에 등록 중…' : 'Gemini가 요청을 처리 중이에요…'}<button type="button" disabled={busy === 'approve'} onClick={() => controller.current?.abort()}>요청 취소</button></div>}
    {tab === 'create' && <div className="ai-workshop-columns">
      <fieldset className="ai-workshop-controls" disabled={!!busy}>
        <Fold label="키워드 선택" icon={Sparkles}><label className="ai-check-row"><input type="checkbox" checked={workspace.manualEnabled} onChange={e => commit({manualEnabled: e.target.checked})}/>직접 입력</label>
          {workspace.manualEnabled && <form className="ai-keyword-form" onSubmit={e => {e.preventDefault(); addKeyword();}}><input aria-label="직접 키워드" placeholder="키워드를 입력하세요…" value={workspace.keywordInput} onChange={e => commit({keywordInput: e.target.value})}/><button type="submit" title="키워드 추가"><Plus size={16}/></button></form>}
          <div className="ai-button-row"><label className="ai-check-row"><input type="checkbox" checked={workspace.randomEnabled} onChange={e => commit({randomEnabled: e.target.checked})}/>AI 랜덤 키워드 생성</label><select aria-label="랜덤 키워드 개수" value={count} onChange={e => setCount(Number(e.target.value))}>{[3, 5, 7, 10].map(n => <option key={n} value={n}>{n}개</option>)}</select><button type="button" disabled={!workspace.randomEnabled || loading} onClick={() => void run('keywords')}><Wand2 size={13}/>랜덤 생성</button></div>
          <div className="ai-keyword-chips">{workspace.keywords.map(word => <button type="button" key={word} title={`${word} 제거`} onClick={() => commit(v => ({...v, keywords: v.keywords.filter(k => k !== word)}))}># {word}<X size={11}/></button>)}</div>
        </Fold>
        <Fold label="등장 캐릭터" icon={Users}><div className="ai-button-row"><button type="button" aria-expanded={charactersOpen} onClick={() => setCharactersOpen(v => !v)}>아카이브 캐릭터 선택 <ChevronDown size={13}/></button><button type="button" disabled={loading} onClick={() => void run('character')}><Sparkles size={13}/>AI 신규 {mode === 'substory' ? '서브 ' : ''}캐릭터 생성</button></div>
          {charactersOpen && <div className="ai-selection-list">{sources.characters.map(c => <label key={c.id}><input type="checkbox" aria-label={`캐릭터 ${c.name}`} checked={workspace.characterIds.includes(c.id)} onChange={() => commit(v => ({...v, characterIds: toggleId(v.characterIds, c.id)}))}/><StoredImage src={c.image} alt=""/><span>{c.name}</span></label>)}{!sources.characters.length && <p>등록된 캐릭터가 없어요.</p>}</div>}{tempCards('character')}
        </Fold>
        <Fold label="등장 행성" icon={Globe}><div className="ai-button-row"><button type="button" aria-expanded={planetsOpen} onClick={() => setPlanetsOpen(v => !v)}>아카이브 행성 선택 <ChevronDown size={13}/></button><button type="button" onClick={() => setPlanetForm(true)}><Plus size={13}/>새 행성 추가</button><button type="button" disabled={loading} onClick={() => void run('planet')}>AI 신규 행성 생성</button></div>
          {planetsOpen && <div className="ai-selection-list">{sources.planets.map(p => <label key={p.id} title={p.description}><input type="checkbox" aria-label={`행성 ${p.name}`} checked={workspace.planetIds.includes(p.id)} onChange={() => commit(v => ({...v, planetIds: toggleId(v.planetIds, p.id)}))}/><span className="ai-planet-orb"/><span>{p.name}</span></label>)}{!sources.planets.length && <p>등록된 행성이 없어요. 새 행성을 임시 추가한 뒤 승인할 수 있어요.</p>}</div>}{tempCards('planet')}
        </Fold>
        <button type="button" className="ai-generate-button" disabled={loading} onClick={() => void run('story')}><Sparkles size={18}/>{mode === 'world' ? '짧은 이야기 생성 (약 5줄)' : '서브 스토리 생성 (약 5줄)'}</button>
      </fieldset>
      <div className="ai-workshop-results"><section className="ai-result-panel"><header><BookOpen size={17}/><h3>{mode === 'world' ? 'AI 생성 결과' : '생성된 서브 스토리'}</h3><small>약 5줄 · 편집 및 확장 가능</small></header>
        <input className="ai-result-title" aria-label="이야기 제목" placeholder="이야기 제목" value={workspace.title} disabled={!!busy} onChange={e => commit({title: e.target.value})}/>
        <textarea ref={output} className="ai-result-content" aria-label="이야기 본문" placeholder="생성한 이야기가 여기에 표시돼요." value={workspace.content} readOnly={!editing} disabled={!!busy} onChange={e => commit({content: e.target.value})}/>
        {workspace.conflictNotes && <p className="ai-conflict">설정 검토: {workspace.conflictNotes}</p>}<div className="ai-result-decoration" aria-hidden="true"><Globe size={42}/><span>CYBER RABBIT ARCHIVE</span></div>
      </section><section className="ai-expansion-panel"><h3><Wand2 size={16}/>스토리 편집 및 확장</h3><div className="ai-button-row"><button type="button" disabled={!!busy} onClick={() => {setEditing(true); requestAnimationFrame(() => output.current?.focus());}}>직접 수정 / 이어쓰기</button><button type="button" disabled={!!busy || !workspace.content.trim()} onClick={() => void run('expand')}>AI로 이야기 확장하기</button><button type="button" disabled={!!busy || loading} onClick={() => void run('story')}>다시 생성하기</button><button type="button" disabled={!!busy || !workspace.content.trim()} onClick={save}><Save size={14}/>{mode === 'world' ? '세계관 문서로 저장' : '서브 스토리로 저장'}</button></div>
        <textarea aria-label="이야기 확장 지시" disabled={!!busy} placeholder="확장할 방향을 적어 주세요. 직접 이어쓰기는 위 본문에서 할 수 있어요." value={workspace.instruction} onChange={e => commit({instruction: e.target.value})}/>
        <small>신규 캐릭터·행성은 승인 전까지 임시 자료예요. 이야기를 저장해도 공식 인물·행성에 자동 등록하지 않아요.</small>
      </section></div>
    </div>}
    {(tab === 'history' || tab === 'saved') && <section className="ai-document-list"><h3>{tab === 'history' ? '생성 기록' : '저장된 문서'}</h3>{(tab === 'history' ? workspace.history : saved).map((doc, index) => <article key={doc.id || index}><h4>{doc.title}</h4><p>{doc.content}</p><button type="button" onClick={() => {commit(v => ({...v, title: doc.title, content: doc.content, conflictNotes: doc.conflictNotes || '', history: v.content ? [{title: v.title, content: v.content}, ...v.history].slice(0, 20) : v.history})); setTab('create'); setEditing(true); lastSaved.current = '';}}>편집창으로 복사</button></article>)}{!(tab === 'history' ? workspace.history : saved).length && <p>아직 기록이 없어요.</p>}</section>}
    {(tab === 'review' || tab === 'documents') && <div className="ai-existing-review">{tab === 'documents' && <p className="ai-notice">기존 문서 연동 목록에서 문서를 선택하세요. 새 서브 스토리는 서브 스크랩으로 연동돼요.</p>}<ArchiveAiReviewTool/></div>}
    {apiOpen && <GeminiApiSettings onClose={() => setApiOpen(false)}/>}
    {planetForm && <div className="ai-settings-overlay" role="dialog" aria-modal="true" aria-label="새 행성 추가"><form className="ai-api-panel" onSubmit={e => {e.preventDefault(); const data = new FormData(e.currentTarget), name = String(data.get('name') || '').trim(), description = String(data.get('description') || '').trim(); if (!name || !description) return; const entity: AiEntity = {id: crypto.randomUUID(), kind: 'planet', name, description, rules: String(data.get('rules') || '')}; commit(v => ({...v, temporary: [...v.temporary, entity], planetIds: [...v.planetIds, entity.id]})); setPlanetForm(false);}}><header><h3>새 행성 · 임시 추가</h3><button type="button" aria-label="행성 추가 닫기" onClick={() => setPlanetForm(false)}><X size={18}/></button></header><label>이름<input name="name" required/></label><label>설정<textarea name="description" required/></label><label>행성 규칙<textarea name="rules"/></label><button type="submit">임시 자료로 추가</button></form></div>}
  </div>;
}
