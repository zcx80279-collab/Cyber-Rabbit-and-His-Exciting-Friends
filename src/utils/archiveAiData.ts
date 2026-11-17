import {getStoredCharacters, createCharacterInStorage, persistCharacterRecords, CharacterRecord} from './characterArchiveStorage';
import {loadAppState} from './idbStorage';
import {INITIAL_LORE_ENTRIES} from '../data/loreData';
import {AI_WORLD_BASELINE} from '../data/aiWorldBaseline';
export type AiMode = 'world' | 'substory';
export interface PlanetRecord {id: string; name: string; description: string; rules?: string; source?: string;}
export interface AiEntity {id: string; kind: 'character' | 'planet'; name: string; description: string; role?: string; personality?: string; rules?: string; conflictNotes?: string; approvedId?: string;}
export interface AiResult {title: string; content: string; conflictNotes?: string;}
export interface AiWorkspace {manualEnabled: boolean; randomEnabled: boolean; keywordInput: string; keywords: string[]; characterIds: string[]; planetIds: string[]; temporary: AiEntity[]; title: string; content: string; instruction: string; history: AiResult[]; conflictNotes?: string;}
export const defaultWorkspace = (): AiWorkspace => ({manualEnabled: true, randomEnabled: true, keywordInput: '', keywords: [], characterIds: [], planetIds: [], temporary: [], title: '', content: '', instruction: '', history: []});
export function readJSON<T>(key: string, fallback: T): T {try {const raw = localStorage.getItem(key); return raw === null ? fallback : JSON.parse(raw);} catch {return fallback;}}
export function readWorkspace(mode: AiMode): AiWorkspace {
  const raw = readJSON<any>(`omnis_ai_workspace_${mode}`, {}), v = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const strings = (value: any) => Array.isArray(value) ? value.filter(x => typeof x === 'string') : [];
  return {...defaultWorkspace(), manualEnabled: v.manualEnabled !== false, randomEnabled: v.randomEnabled !== false, keywordInput: typeof v.keywordInput === 'string' ? v.keywordInput : '', title: typeof v.title === 'string' ? v.title : '', content: typeof v.content === 'string' ? v.content : '', instruction: typeof v.instruction === 'string' ? v.instruction : '', conflictNotes: typeof v.conflictNotes === 'string' ? v.conflictNotes : '', keywords: strings(v.keywords), characterIds: strings(v.characterIds), planetIds: strings(v.planetIds), temporary: Array.isArray(v.temporary) ? v.temporary.filter((x: any) => x && typeof x.id === 'string' && typeof x.name === 'string' && typeof x.description === 'string' && ['character', 'planet'].includes(x.kind)) : [], history: Array.isArray(v.history) ? v.history.filter((x: any) => typeof x?.title === 'string' && typeof x?.content === 'string') : []};
}
export function writeWorkspace(mode: AiMode, data: AiWorkspace) {localStorage.setItem(`omnis_ai_workspace_${mode}`, JSON.stringify(data));}
function listForWrite(key: string): any[] {
  const raw = localStorage.getItem(key); if (raw === null) return [];
  let value: any;
  try {value = JSON.parse(raw);} catch {throw new Error('기존 자료를 읽지 못해 저장을 중단했어요. 기존 데이터는 유지했어요.');}
  if (!Array.isArray(value)) throw new Error('기존 목록 형식을 확인해 주세요. 기존 데이터는 유지했어요.');
  return value;
}
export function savedAiDocuments(mode: AiMode): any[] {
  const list = readJSON<any>(mode === 'world' ? 'omnis_lore_items_WORLD' : 'omnis_lore_items_SCRAP', []);
  return Array.isArray(list) ? list.filter(v => v?.aiMode === mode && typeof v.content === 'string') : [];
}
export function saveAiDocument(mode: AiMode, result: AiResult, selection: {keywords: string[]; characterIds: string[]; planetIds: string[]; temporary?: AiEntity[]}) {
  if (!result.content.trim()) throw new Error('저장할 내용이 비어 있어요.');
  const key = mode === 'world' ? 'omnis_lore_items_WORLD' : 'omnis_lore_items_SCRAP', old = listForWrite(key);
  const record = {id: crypto.randomUUID(), title: result.title.trim() || '제목 없는 이야기', content: result.content, summary: result.content.slice(0, 180), aiMode: mode, category: mode === 'world' ? 'WORLD' : 'SUB_STORY', tag: mode === 'world' ? '세계관 AI 문서' : '서브 스토리', tags: [mode === 'world' ? '#세계관' : '#서브스토리'], date: new Date().toISOString(), selection};
  localStorage.setItem(key, JSON.stringify([record, ...old])); window.dispatchEvent(new Event('omnis-ai-data-changed')); return record;
}
export async function approveEntity(entity: AiEntity): Promise<string> {
  if (entity.approvedId) return entity.approvedId;
  if (entity.kind === 'character') {
    listForWrite('omnis_characters_list_v2');
    if (!getStoredCharacters().some(c => c.id === entity.id)) await createCharacterInStorage({id: entity.id, name: entity.name, title: entity.description.slice(0, 70), description: entity.description, role: entity.role || '', personality: entity.personality || entity.description, category: 'SUB', isPrivate: false, tags: ['#AI제안승인'], image: '/assets/aistudio/siriana_sd_avatar.png'});
    await persistCharacterRecords(getStoredCharacters());
  } else {
    const old = listForWrite('omnis_world_planets');
    if (!old.some(p => p.id === entity.id)) localStorage.setItem('omnis_world_planets', JSON.stringify([...old, {id: entity.id, name: entity.name, description: entity.description, rules: entity.rules || '', source: '승인된 신규 행성'}]));
  }
  window.dispatchEvent(new Event('omnis-ai-data-changed')); return entity.id;
}
export function characterContext(c: CharacterRecord) {
  const {image, ...fields} = c;
  return {...fields, profileDocument: readJSON(`omnis_profile_document_${c.id}`, {})};
}
export async function collectArchiveSources(): Promise<{characters: CharacterRecord[]; planets: PlanetRecord[]; context: string}> {
  const state = await loadAppState(), characters = getStoredCharacters(), planets = new Map<string, PlanetRecord>(), worlds: any[] = [];
  const visit = (node: any, source: string, inPlanets = false, depth = 0) => {
    if (!node || depth > 6) return;
    if (Array.isArray(node)) {node.forEach(v => visit(v, source, inPlanets, depth + 1)); return;}
    if (typeof node !== 'object') return;
    const name = node.name || node.title;
    if (inPlanets && !name) {Object.values(node).forEach(v => visit(v, source, true, depth + 1)); return;}
    const label = [node.type, node.kind, node.category, node.tag, node.subCategory, ...(Array.isArray(node.tags) ? node.tags : [])].join(' ');
    if (typeof name === 'string' && (inPlanets || /(^|[\s#])PLANET($|\s)|행성/i.test(label) || /^행성\s*[:：]/.test(name))) {
      const id = String(node.id || `${source}:${name}`);
      planets.set(id, {id, name, description: String(node.description || node.details || node.content || node.summary || ''), rules: String(node.rules || ''), source});
    }
    for (const key of ['planets', 'planetList', 'worlds', 'dimensions', 'entries', 'loreEntries', 'data']) if (node[key]) visit(node[key], source, inPlanets || key === 'planets' || key === 'planetList', depth + 1);
  };
  const entries = Array.isArray(state?.loreEntries) ? state.loreEntries : INITIAL_LORE_ENTRIES;
  worlds.push(...entries.map(v => ({title: v.title, category: v.category, content: v.details || v.summary}))); visit(entries, '아카이브');
  const savedLore = readJSON<any>('omnis_lore_data', []);
  if (Array.isArray(savedLore)) worlds.push(...savedLore.map(v => ({title: v.title, category: v.category, content: v.details || v.content || v.summary})));
  else if (savedLore && typeof savedLore === 'object' && Array.isArray(savedLore.loreEntries)) worlds.push(...savedLore.loreEntries);
  visit(savedLore, '저장된 설정');
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!;
    if (!/^(omnis_|siriana_)/.test(key) || !/world|planet|dimension|lore_items_WORLD/.test(key) || /image|cache|workspace|api|secret/i.test(key)) continue;
    const value = readJSON<any>(key, null); visit(value, key, /planet/i.test(key));
    if (key === 'omnis_lore_items_WORLD' && Array.isArray(value)) worlds.push(...value.map(v => ({title: v.title, content: v.content || v.summary})));
    else if (value && typeof value === 'object' && !Array.isArray(value) && !/planet/i.test(key)) worlds.push(value);
  }
  const notes = readJSON<any>('omnis_story_setting_notes', []); if (Array.isArray(notes)) worlds.push(...notes);
  const context = JSON.stringify({referencePolicy: '사용자가 저장한 설정을 내장 기본 설정보다 우선하며 충돌은 알려주세요.', builtInWorldReference: AI_WORLD_BASELINE, worldSettings: worlds, existingCharacters: characters.map(c => ({id: c.id, name: c.name, role: c.role, personality: c.personality}))}, (key, value) => /image|url|apiKey|secret|token/i.test(key) ? undefined : value).slice(0, 170000);
  return {characters, planets: [...planets.values()], context};
}
