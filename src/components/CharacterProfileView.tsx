import React, { useState, useEffect, useRef } from 'react';
import { InteriorNav } from './CyberInterior';
import { BookOpen, ContactRound, Image as ImageIcon, Package, Users, Pencil, Check, Plus, X as XIcon } from 'lucide-react';
import { RabbitCheckbox } from './RabbitCheckbox';
import {
  Upload,
  User,
  ArrowLeft,
  FileText,
  FolderOpen,
  Palette,
  Lock,
} from 'lucide-react';
import { useGenre } from '../context/GenreContext';
import { GENRE_CONFIG } from '../data/genreData';
import {
  LoreSubTab,
  DEFAULT_SIRIANA_PROFILE,
  DEFAULT_SIRIANA_QUOTES,
  DEFAULT_SIRIANA_SUBTABS,
} from '../data/characterDefaults';
import {
  CharacterRecord,
  CharacterCategory,
  CATEGORY_LABELS,
  getCharacterById,
  updateCharacterImageInStorage,
  updateCharacterInStorage,
  compressImageFile,
  blobToDataUrl,
} from '../utils/characterArchiveStorage';
import { getImage } from '../utils/imageStorage';

export interface CharacterProfileViewProps {
  folderName?: string;
  characterId?: string;
  characterImageUrl?: string | null;
  onUpdateCharacterImage?: (dataUrl: string) => void;
  onPlaySound?: (freq: number, duration?: number) => void;
  folders?: any[];
  onAddBookmark?: (data: {
    title: string;
    url: string;
    description?: string;
    tags?: string[];
    folderId?: string;
  }) => void;
  onAddLore?: (data: {
    title: string;
    summary: string;
    folderId?: string;
    tags?: string[];
  }) => void;
  onBackToIndex?: () => void;
  onBackToCatalog?: () => void;
  onSelectCharacter?: (charId: string) => void;
}

export const CharacterProfileView: React.FC<CharacterProfileViewProps> = ({
  folderName,
  characterId = 'siriana',
  characterImageUrl,
  onUpdateCharacterImage,
  onPlaySound,
  onAddBookmark,
  onAddLore,
  folders,
  onBackToIndex,
  onBackToCatalog,
  onSelectCharacter,
}) => {
  const { genre } = useGenre();
  const config = GENRE_CONFIG[genre];

  const SUB_TABS: LoreSubTab[] = [
    'APPEARANCE',
    'EQUIPMENT',
    'LORE',
    'RELATIONS',
    'GALLERY',
  ];

  const TAB_LABELS: Record<string, string> = {
    APPEARANCE: '외형',
    EQUIPMENT: '장비',
    LORE: '스토리 및 비하인드',
    RELATIONS: '관계',
    GALLERY: '이미지',
  };

  const [activeTab, setActiveTab] = useState<LoreSubTab | 'PROFILE'>('PROFILE');
  const [isEditing, setIsEditing] = useState<boolean>(false);

  // Synchronized character record from persistent storage
  const [charRecord, setCharRecord] = useState<CharacterRecord | null>(() => {
    return getCharacterById(characterId) || null;
  });

  const [displayImage, setDisplayImage] = useState<string>(
    '/assets/aistudio/1793230512950_1__1__1d7eec28.png'
  );

  // Keep character record in sync when characterId changes or storage updates
  useEffect(() => {
    const refresh = () => setCharRecord(getCharacterById(characterId) || null);
    refresh();
    window.addEventListener('omnis_characters_changed', refresh);
    return () => window.removeEventListener('omnis_characters_changed', refresh);
  }, [characterId]);

  useEffect(() => {
    let active = true;
    const resolveImage = async () => {
      const img = charRecord?.image || characterImageUrl || '/assets/aistudio/1793230512950_1__1__1d7eec28.png';
      if (img.startsWith('idb://')) {
        const key = img.replace('idb://', '');
        const blob = await getImage(key);
        if (blob) {
          const resolved = await blobToDataUrl(blob);
          if (active) setDisplayImage(resolved);
        } else if (active) {
          setDisplayImage('/assets/aistudio/1793230512950_1__1__1d7eec28.png');
        }
      } else {
        if (active) setDisplayImage(img);
      }
    };
    void resolveImage().catch(error => console.warn('Character image load failed:', error));
    return () => {active = false;};
  }, [charRecord?.image, characterImageUrl]);

  // Preserved character data
  const getCharDefaultProfile = () => {
    if (characterId === 'jade') {
      return {
        idCode: 'CHR-02 // JADE',
        name: '제이드 (JADE)',
        title: '빙결 넷러너',
        category: (charRecord?.category || 'SUB') as CharacterCategory,
        isPrivate: charRecord?.isPrivate ?? false,
        status: '활성',
        classRole: '사이버 스페셜리스트 / 프로스트',
        version: 'FROST HOOD VER.',
        syncRate: '98.5%',
        tags: ['#민트헤어', '#서브캐릭터', '#빙결넷러너', '#방탄파카'],
        quote: '“네트워크의 온도가 영하로 떨어질 때, 가장 순수한 데이터가 얼어붙어 결정이 돼.”',
        personality: '냉정하고 분석적이지만 팀원들의 안전에 민감한 서브 오퍼레이터. 데이터 구조 해석의 달인.',
      };
    }
    if (characterId === 'sakune') {
      return {
        idCode: 'CHR-03 // SAKUNE',
        name: '사쿠네 (SAKUNE)',
        title: '블라썸 위버',
        category: (charRecord?.category || 'ETC') as CharacterCategory,
        isPrivate: charRecord?.isPrivate ?? false,
        status: '활성',
        classRole: '블라썸 위버 / 외전',
        version: 'PINK BLOSSOM VER.',
        syncRate: '97.2%',
        tags: ['#핑크헤어', '#외전캐릭터', '#신호증폭사', '#벚꽃기어'],
        quote: '“흐드러지는 꽃잎 사이로 숨겨둔 시크릿 패킷, 찾을 수 있을까?”',
        personality: '장난기 가득하고 화사한 성격. 심층 네트워크에 숨겨진 비밀 아카이브를 탐색하는 스카우트.',
      };
    }
    if (characterId === 'new') {
      return {
        idCode: 'CHR-04 // NEW_OPERATOR',
        name: '신규 요원 (NEW OPERATOR)',
        title: '신임 오퍼레이터',
        category: (charRecord?.category || 'MAIN') as CharacterCategory,
        isPrivate: charRecord?.isPrivate ?? false,
        status: '활성',
        classRole: '넷러너 / 루키',
        version: 'INITIAL PROTOCOL VER.',
        syncRate: '99.0%',
        tags: ['#신규캐릭터', '#미분류', '#아카이브', '#테크웨어'],
        quote: '“새로운 방화벽 시그널 감지. 지금부터 옴니스 코어 기록을 개시합니다.”',
        personality: '호기심 넘치고 신속한 데이터 처리 능력을 지닌 신임 넷러너 요원.',
      };
    }
    return {
      idCode: 'CHR-01 // SIRIANA',
      name: '시리아나 (SIRIANA)',
      title: DEFAULT_SIRIANA_PROFILE.title,
      category: (charRecord?.category || 'MAIN') as CharacterCategory,
      isPrivate: charRecord?.isPrivate ?? false,
      status: '활성',
      classRole: '러너 / 테크웨어',
      version: 'WHITE TECHWEAR VER.',
      syncRate: '99.8%',
      tags: DEFAULT_SIRIANA_PROFILE.tags,
      quote: DEFAULT_SIRIANA_QUOTES.quote,
      personality: DEFAULT_SIRIANA_QUOTES.personalitySummary,
    };
  };

  const defaultChar = getCharDefaultProfile();
  const currentCategory: CharacterCategory =
    charRecord?.category || defaultChar.category;
  const currentIsPrivate: boolean =
    charRecord?.isPrivate ?? defaultChar.isPrivate;
  const charName = charRecord?.name || defaultChar.name;
  const charTitle = charRecord?.title || defaultChar.title;
  const charRole = charRecord?.role || defaultChar.classRole;
  const charTags = charRecord?.tags || defaultChar.tags;

  const playBlip = (freq = 640, dur = 0.07) => {
    if (onPlaySound) onPlaySound(freq, dur);
  };

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [localCustomImage, setLocalCustomImage] = useState<string | null>(null);

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 720, 720, 0.82);
      if (compressed) {
        setLocalCustomImage(compressed);
        await updateCharacterImageInStorage(characterId, compressed);
        setCharRecord((prev) => (prev ? { ...prev, image: compressed } : null));
        if (onUpdateCharacterImage) onUpdateCharacterImage(compressed);
        playBlip(880, 0.1);
      }
    } catch (err) {
      console.warn('[Profile] Image compression warning:', err);
    }
    e.target.value = '';
  };

  const handleCategoryChange = (newCat: CharacterCategory) => {
    playBlip(720, 0.06);
    updateCharacterInStorage(characterId, { category: newCat });
    setCharRecord((prev) => (prev ? { ...prev, category: newCat } : null));
  };

  const handlePrivacyChange = (isPriv: boolean) => {
    playBlip(720, 0.06);
    updateCharacterInStorage(characterId, { isPrivate: isPriv });
    setCharRecord((prev) => (prev ? { ...prev, isPrivate: isPriv } : null));
  };

  const documentKey = `omnis_profile_document_${characterId}`;
  const readDocument = () => { try { const parsed = JSON.parse(localStorage.getItem(documentKey) || '{}'); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, string> : {}; } catch { return {}; } };
  const [profileDocument, setProfileDocument] = useState<Record<string, string>>(readDocument);
  const [subTabItems, setSubTabItems] = useState<Record<LoreSubTab, {id: string, title: string, desc: string}[]>>(() => {
    const saved = localStorage.getItem(`omnis_subtabs_${characterId}`);
    return saved ? JSON.parse(saved) : {
      APPEARANCE: DEFAULT_SIRIANA_SUBTABS.APPEARANCE.map((i, idx) => ({...i, id: `app-${idx}`})),
      EQUIPMENT: config.equipmentData.map((i, idx) => ({...i, id: `eq-${idx}`})),
      LORE: [],
      RELATIONS: DEFAULT_SIRIANA_SUBTABS.RELATIONS.map((i, idx) => ({...i, id: `rel-${idx}`})),
      GALLERY: []
    };
  });

  useEffect(() => {
    localStorage.setItem(`omnis_subtabs_${characterId}`, JSON.stringify(subTabItems));
  }, [subTabItems, characterId]);

  const updateItem = (tab: LoreSubTab, id: string, field: 'title' | 'desc', value: string) => {
    setSubTabItems(prev => ({
      ...prev,
      [tab]: prev[tab].map(item => item.id === id ? {...item, [field]: value} : item)
    }));
  };

  const deleteItem = (tab: LoreSubTab, id: string) => {
    setSubTabItems(prev => ({
      ...prev,
      [tab]: prev[tab].filter(item => item.id !== id)
    }));
  };

  const addItem = (tab: LoreSubTab) => {
    setSubTabItems(prev => ({
      ...prev,
      [tab]: [...prev[tab], { id: `new-${Date.now()}`, title: '새 항목', desc: '내용을 입력하세요.' }]
    }));
  };

  const [notice, setNotice] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const documentSaveError = useRef('');
  useEffect(() => {
    const flush = (event: Event) => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && rootRef.current?.contains(active)) active.blur();
      if (documentSaveError.current) (event as CustomEvent<{errors: string[]}>).detail?.errors?.push(documentSaveError.current);
    };
    window.addEventListener('omnis-before-backup', flush);
    return () => window.removeEventListener('omnis-before-backup', flush);
  }, []);
  useEffect(() => { const refresh = () => setProfileDocument(readDocument()); refresh(); window.addEventListener('omnis-backup-restored', refresh); return () => window.removeEventListener('omnis-backup-restored', refresh); }, [documentKey]);
  const saveDocument = (key: string, value: string) => {
    try { const next = {...readDocument(), [key]:value}; localStorage.setItem(documentKey,JSON.stringify(next)); setProfileDocument(next); setNotice(''); documentSaveError.current = ''; }
    catch { documentSaveError.current = '인물 설정 문서를 저장하지 못했어요. 저장 공간을 확인해 주세요.'; setNotice(documentSaveError.current); }
  };
  const saveField = (field: keyof CharacterRecord, value: string) => {
    if (field === 'name' && !value.trim()) { setNotice('이름은 비워 둘 수 없어요.'); return; }
    updateCharacterInStorage(characterId, {[field]: field === 'tags' ? value.split(',').map(t=>t.trim()).filter(Boolean) : value.trim()});
    setCharRecord(getCharacterById(characterId) || null);
  };
  const rows = [
    {field:'name' as const,label:'이름',value:charName},
    {field:'affiliation' as const,label:'소속',value:charRecord?.affiliation || ''},
    {field:'race' as const,label:'종족',value:charRecord?.race || ''},
    {field:'age' as const,label:'나이',value:charRecord?.age || ''},
    {field:'role' as const,label:'역할',value:charRole},
  ];
  const editableText = (key: string, fallback: string) => <p key={`${characterId}-${key}`} className="profile-document-text" contentEditable={isEditing} suppressContentEditableWarning
    onBlur={e=>{if(isEditing)saveDocument(key,e.currentTarget.textContent || '');}}>{profileDocument[key] ?? fallback}</p>;
  return <div ref={rootRef} className="cyber-interior profile-interior" data-interior="profile">
      <aside className="interior-sidebar">
      <div className="interior-sidebar-label"><ContactRound size={20}/><span>PROFILE<br/><small>인물 설정집</small></span></div>
      <InteriorNav label="설정집 메뉴" active={activeTab} onSelect={tab=>setActiveTab(tab as any)} items={[
        {id:'PROFILE',label:'프로필',icon:ContactRound},
        {id:'APPEARANCE',label:'외형',icon:User},
        {id:'EQUIPMENT',label:'장비',icon:Package},
        {id:'LORE',label:'스토리 및 비하인드',icon:BookOpen},
        {id:'RELATIONS',label:'관계',icon:Users},
        {id:'GALLERY',label:'이미지',icon:ImageIcon},
      ]}/>
      <button type="button" className="profile-back-button" onClick={onBackToCatalog || onBackToIndex}><ArrowLeft size={14}/>인물 도감</button>
    </aside>
    <div className="profile-portrait interior-panel">
      <img src={displayImage} alt={charName} decoding="async"/>
      <div className="profile-portrait-tag"><small>{CATEGORY_LABELS[currentCategory]}</small><strong>{charName}</strong></div>
      <button type="button" className="profile-upload" onClick={()=>fileInputRef.current?.click()} title="일러스트 변경"><Upload size={15}/><span>일러스트 변경</span></button>
      <input type="file" hidden ref={fileInputRef} accept="image/*" onChange={handleImageFileChange}/>
    </div>
    <section className="profile-detail interior-panel">
      <header className="interior-panel-heading"><span>PROFILE // LORE_ARCHIVE</span><button type="button" title={isEditing?'수정 완료':'프로필 편집'} aria-pressed={isEditing} onClick={()=>setIsEditing(v=>!v)}>{isEditing?<Check size={15}/>:<Pencil size={15}/>}</button></header>
      {notice&&<p className="interior-notice" role="status">{notice}</p>}
      <div className="interior-scroll">
        {activeTab==='PROFILE' && <>
          <dl className="profile-field-list">{rows.filter(row=>isEditing||row.value).map(row=><div key={row.field}><dt>{row.label}</dt><dd>{isEditing?<input key={`${characterId}-${row.value}`} aria-label={row.label} defaultValue={row.value} onBlur={e=>saveField(row.field,e.target.value)}/>:row.value}</dd></div>)}</dl>
          <div className="profile-quote"><small>대표 대사</small><p contentEditable={isEditing} suppressContentEditableWarning onBlur={e=>{if(isEditing)saveField('quote',e.currentTarget.textContent || '');}}>{charRecord?.quote ?? defaultChar.quote}</p></div>
          <div className="profile-personality"><small>성격 / 말투</small><p contentEditable={isEditing} suppressContentEditableWarning onBlur={e=>{if(isEditing)saveField('personality',e.currentTarget.textContent || '');}}>{charRecord?.personality ?? defaultChar.personality}</p></div>
          {isEditing&&<div className="profile-options"><label>등장 구분<select aria-label="등장 구분" value={currentCategory} onChange={e=>handleCategoryChange(e.target.value as CharacterCategory)}>{Object.entries(CATEGORY_LABELS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><RabbitCheckbox checked={currentIsPrivate} onChange={handlePrivacyChange} label="비공개 인물"/></div>}
        </>}
        {(activeTab === 'APPEARANCE' || activeTab === 'EQUIPMENT' || activeTab === 'RELATIONS') && (
          <div className="profile-document-list">
            {subTabItems[activeTab as LoreSubTab].map((item) => (
              <article key={item.id} className="relative group">
                {isEditing && <button type="button" className="absolute -top-2 -right-2 p-1 bg-red-900/80 rounded-full" onClick={() => deleteItem(activeTab as LoreSubTab, item.id)}><XIcon size={12} /></button>}
                <h3>
                  {isEditing ? (
                    <input className="bg-transparent border-b border-purple-500 w-full" defaultValue={item.title} onBlur={e => updateItem(activeTab as LoreSubTab, item.id, 'title', e.target.value)} />
                  ) : item.title}
                </h3>
                {isEditing ? (
                  <textarea className="bg-transparent border border-purple-500 w-full mt-1 p-1" defaultValue={item.desc} onBlur={e => updateItem(activeTab as LoreSubTab, item.id, 'desc', e.target.value)} />
                ) : (
                  <p className="profile-document-text">{item.desc}</p>
                )}
              </article>
            ))}
            {isEditing && (
              <button type="button" className="interior-button w-full mt-2" onClick={() => addItem(activeTab as LoreSubTab)}>
                <Plus size={14} /> 항목 추가
              </button>
            )}
          </div>
        )}
        {activeTab === 'LORE' && <div className="profile-document-list"><article><h3>스토리 및 비하인드</h3>{editableText('lore-1', charRecord?.description || DEFAULT_SIRIANA_SUBTABS.LORE.paragraph1)}{editableText('lore-2', charRecord?.description ? '' : DEFAULT_SIRIANA_SUBTABS.LORE.paragraph2)}</article></div>}
        {activeTab === 'GALLERY' && <div className="profile-image-preview"><img src={displayImage} alt={`${charName} 이미지`} /><button type="button" className="interior-button" onClick={() => fileInputRef.current?.click()}><Upload size={14} />이미지 변경</button></div>}
      </div>
    </section>
  </div>;
};
