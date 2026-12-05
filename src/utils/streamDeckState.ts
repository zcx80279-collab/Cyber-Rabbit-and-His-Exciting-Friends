export type StreamDeckIconId =
  | 'browser'
  | 'draw'
  | '3d'
  | 'video'
  | 'setting'
  | 'audio'
  | 'game'
  | 'folder'
  | 'note'
  | 'download'
  | 'web'
  | 'link'
  | 'macro'
  | 'apps'
  | 'power'
  | 'record'
  | 'stream'
  | 'app'
  | 'image'
  | 'hotkey'
  | 'volume'
  | 'trash';

export type MacroActionType =
  | 'keyboard'
  | 'mouse'
  | 'program'
  | 'file'
  | 'website'
  | 'text'
  | 'system'
  | 'delay'
  | 'multi';

export interface MacroActionItem {
  id: string;
  type: MacroActionType;
  label: string;
  summary: string;
  config: Record<string, string>;
}

export interface StreamDeckButtonConfig {
  id: string;
  slotIndex: number; // 0..14
  name: string;
  iconId: StreamDeckIconId;
  customIconDataUrl?: string;
  macros: MacroActionItem[];
}

export interface StreamDeckPageCustomConfig {
  themeOverride?: DeckThemeId;
  iconThemeId?: string;
  customBgDataUrl?: string;
  cardOpacity?: number; // 40..100
  iconScale?: number; // 80..130
  labelColor?: string;
  showLabels?: boolean;
}

export interface StreamDeckInternalPageConfig {
  id: string;
  name?: string;
  buttons: StreamDeckButtonConfig[];
}

export interface StreamDeckPageConfig {
  id: string;
  name: string;
  buttons: StreamDeckButtonConfig[];
  internalPages?: StreamDeckInternalPageConfig[];
  activeInternalPageIndex?: number;
  custom?: StreamDeckPageCustomConfig;
}

export type DeckLightingMode = 'rgb-wave' | 'static' | 'off';
export type DeckPageTransitionMode = 'standard' | 'slide';
export type DeckThemeId = 'theme1' | 'theme2' | 'theme3';

export interface StreamDeckSettingsConfig {
  lightingMode: DeckLightingMode;
  staticColor: string;
  brightness: number; // 20..100
  speed: number; // 1..10
  pageTransitionMode: DeckPageTransitionMode;
  theme?: DeckThemeId;
  pageCount?: number;
}

export interface StreamDeckState {
  pages: StreamDeckPageConfig[];
  activePageIndex: number;
  settings: StreamDeckSettingsConfig;
}

export const STREAM_DECK_STORAGE_KEY = 'cyberrabbit_stream_deck_ui_v1';
export const MIN_CUSTOM_PAGES = 1;
export const DEFAULT_CUSTOM_PAGES = 3;
export const MAX_CUSTOM_PAGES = 3;
export const MIN_INTERNAL_PAGES = 1;
export const DEFAULT_INTERNAL_PAGES = 1;
export const MAX_INTERNAL_PAGES = 10;
export const MIN_STREAM_DECK_PAGES = MIN_INTERNAL_PAGES;
export const DEFAULT_STREAM_DECK_PAGES = DEFAULT_CUSTOM_PAGES;
export const MAX_STREAM_DECK_PAGES = MAX_INTERNAL_PAGES;
export const BUTTONS_PER_PAGE = 15;

export const DEFAULT_BUTTON_PRESETS: ReadonlyArray<{
  iconId: StreamDeckIconId;
  name: string;
}> = [
  { iconId: 'browser', name: 'BROWSER' },
  { iconId: 'draw', name: 'DRAW' },
  { iconId: '3d', name: '3D' },
  { iconId: 'video', name: 'VIDEO' },
  { iconId: 'setting', name: 'SETTING' },
  { iconId: 'audio', name: 'AUDIO' },
  { iconId: 'game', name: 'GAME' },
  { iconId: 'folder', name: 'FOLDER' },
  { iconId: 'note', name: 'NOTE' },
  { iconId: 'download', name: 'DOWNLOAD' },
  { iconId: 'web', name: 'WEB' },
  { iconId: 'link', name: 'LINK' },
  { iconId: 'macro', name: 'MACRO' },
  { iconId: 'apps', name: 'APPS' },
  { iconId: 'power', name: 'POWER' },
];

const LEGACY_DEFAULT_BUTTON_PRESETS: ReadonlyArray<{
  iconId: StreamDeckIconId;
  name: string;
}> = [
  { iconId: 'record', name: 'RECORD' },
  { iconId: 'audio', name: 'AUDIO' },
  { iconId: 'game', name: 'GAME' },
  { iconId: 'stream', name: 'STREAM' },
  { iconId: 'app', name: 'APP' },
  { iconId: 'folder', name: 'FOLDER' },
  { iconId: 'web', name: 'WEB' },
  { iconId: 'draw', name: 'DRAW' },
  { iconId: '3d', name: '3D' },
  { iconId: 'image', name: 'IMAGE' },
  { iconId: 'setting', name: 'SETTING' },
  { iconId: 'hotkey', name: 'HOTKEY' },
  { iconId: 'macro', name: 'MACRO' },
  { iconId: 'volume', name: 'VOLUME' },
  { iconId: 'trash', name: 'TRASH' },
];

export const MACRO_ACTION_CATALOG: ReadonlyArray<{
  type: MacroActionType;
  title: string;
  description: string;
  defaultSummary: string;
  fields: Array<{ key: string; label: string; placeholder: string; defaultValue: string }>;
}> = [
  {
    type: 'keyboard',
    title: '단축키 입력',
    description: '키 입력 또는 단축키를 전송합니다.',
    defaultSummary: 'Ctrl + S',
    fields: [
      { key: 'keys', label: '단축키 / 키 조합', placeholder: '예: Ctrl + S, Alt + Tab', defaultValue: 'Ctrl + S' },
    ],
  },
  {
    type: 'mouse',
    title: '마우스 입력',
    description: '클릭, 더블 클릭, 스크롤 등을 실행합니다.',
    defaultSummary: '좌클릭',
    fields: [
      { key: 'action', label: '마우스 동작', placeholder: '예: 좌클릭, 우클릭, 더블 클릭', defaultValue: '좌클릭' },
    ],
  },
  {
    type: 'program',
    title: '프로그램 실행',
    description: '지정한 프로그램을 실행합니다.',
    defaultSummary: 'notepad.exe',
    fields: [
      { key: 'path', label: '프로그램 경로 또는 이름', placeholder: '예: C:\\Program Files\\...', defaultValue: 'notepad.exe' },
    ],
  },
  {
    type: 'file',
    title: '파일 및 폴더',
    description: '파일을 열거나 폴더를 탐색합니다.',
    defaultSummary: '문서 폴더',
    fields: [
      { key: 'target', label: '파일 또는 폴더 경로', placeholder: '예: D:\\Projects\\CyberRabbit', defaultValue: '문서 폴더' },
    ],
  },
  {
    type: 'website',
    title: '웹사이트 열기',
    description: '지정한 웹사이트(URL)를 엽니다.',
    defaultSummary: 'https://github.com',
    fields: [
      { key: 'url', label: '웹사이트 URL', placeholder: 'https://example.com', defaultValue: 'https://github.com' },
    ],
  },
  {
    type: 'text',
    title: '텍스트 입력',
    description: '지정한 텍스트를 입력합니다.',
    defaultSummary: '안녕하세요!',
    fields: [
      { key: 'text', label: '입력할 텍스트', placeholder: '자동 입력할 문구를 입력하세요', defaultValue: '안녕하세요!' },
    ],
  },
  {
    type: 'system',
    title: '시스템 제어',
    description: '볼륨 조절, 음소거, 미디어 제어 등을 실행합니다.',
    defaultSummary: '음소거 토글',
    fields: [
      { key: 'command', label: '제어 명령', placeholder: '예: 볼륨 높이기, 음소거 토글, 재생/일시정지', defaultValue: '음소거 토글' },
    ],
  },
  {
    type: 'delay',
    title: '대기 시간',
    description: '다음 동작까지 지정한 시간만큼 대기합니다.',
    defaultSummary: '0.5초',
    fields: [
      { key: 'duration', label: '대기 시간', placeholder: '예: 0.5초, 500ms, 2초', defaultValue: '0.5초' },
    ],
  },
  {
    type: 'multi',
    title: '다중 명령 실행',
    description: '여러 개의 단축키와 명령 시퀀스를 줄바꿈으로 입력하여 연쇄적으로 일괄 실행합니다.',
    defaultSummary: '연쇄 다중 명령',
    fields: [
      { key: 'commands', label: '단축키 및 명령 시퀀스 (줄바꿈 구분)', placeholder: 'Ctrl + C\n500ms\nCtrl + V', defaultValue: 'Ctrl + C\nCtrl + V' },
    ],
  },
];

function createUid(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function createDefaultButtons(ownerId: string, seedSampleMacros = false): StreamDeckButtonConfig[] {
  return DEFAULT_BUTTON_PRESETS.map((preset, slotIndex) => {
    const sampleMacros: MacroActionItem[] =
      seedSampleMacros && slotIndex === 0
        ? [
            {
              id: createUid('act'),
              type: 'keyboard',
              label: '단축키 입력',
              summary: 'Ctrl + S',
              config: { keys: 'Ctrl + S' },
            },
            {
              id: createUid('act'),
              type: 'delay',
              label: '대기 시간',
              summary: '0.5초',
              config: { duration: '500', unit: 'ms' },
            },
            {
              id: createUid('act'),
              type: 'keyboard',
              label: '단축키 입력',
              summary: 'Ctrl + Z',
              config: { keys: 'Ctrl + Z' },
            },
          ]
        : [];
    return {
      id: `${ownerId}-btn-${slotIndex}`,
      slotIndex,
      name: preset.name,
      iconId: preset.iconId,
      macros: sampleMacros,
    };
  });
}

function migrateLegacyButtonPresets(buttons: StreamDeckButtonConfig[]): StreamDeckButtonConfig[] {
  if (!Array.isArray(buttons) || buttons.length !== BUTTONS_PER_PAGE) {
    return Array.isArray(buttons) ? buttons : createDefaultButtons(createUid('rec'), false);
  }
  const legacyMatchCount = buttons.reduce((count, btn, idx) => {
    const legacy = LEGACY_DEFAULT_BUTTON_PRESETS[idx];
    return legacy &&
      !btn.customIconDataUrl &&
      btn.iconId === legacy.iconId &&
      btn.name === legacy.name
      ? count + 1
      : count;
  }, 0);
  if (legacyMatchCount < 10) return buttons;
  return buttons.map((btn, idx) => {
    const legacy = LEGACY_DEFAULT_BUTTON_PRESETS[idx];
    const nextPreset = DEFAULT_BUTTON_PRESETS[idx];
    if (
      legacy &&
      nextPreset &&
      !btn.customIconDataUrl &&
      btn.iconId === legacy.iconId &&
      btn.name === legacy.name
    ) {
      return { ...btn, iconId: nextPreset.iconId, name: nextPreset.name };
    }
    return btn;
  });
}

export function createDefaultInternalPage(
  internalNumber = 1,
  seedSampleMacros = false
): StreamDeckInternalPageConfig {
  const internalId = createUid(`ipage${internalNumber}`);
  return {
    id: internalId,
    name: `내부 ${internalNumber}`,
    buttons: createDefaultButtons(internalId, seedSampleMacros),
  };
}

export function createDefaultPage(pageNumber: number, seedSampleMacros = false): StreamDeckPageConfig {
  const pageId = createUid(`page${pageNumber}`);
  const firstInternal: StreamDeckInternalPageConfig = {
    id: `${pageId}-ip1`,
    name: '내부 1',
    buttons: createDefaultButtons(pageId, seedSampleMacros),
  };
  return {
    id: pageId,
    name: `PAGE ${pageNumber}`,
    buttons: firstInternal.buttons,
    internalPages: [firstInternal],
    activeInternalPageIndex: 0,
    ...(pageNumber === 2
      ? { custom: { themeOverride: 'theme2' as DeckThemeId } }
      : pageNumber === 3
        ? { custom: { themeOverride: 'theme3' as DeckThemeId } }
        : {}),
  };
}

export function getCustomPageInternalPages(page: StreamDeckPageConfig): StreamDeckInternalPageConfig[] {
  if (Array.isArray(page.internalPages) && page.internalPages.length > 0) {
    return page.internalPages;
  }
  return [
    {
      id: `${page.id}-ip1`,
      name: '내부 1',
      buttons: Array.isArray(page.buttons) && page.buttons.length > 0
        ? page.buttons
        : createDefaultButtons(page.id, false),
    },
  ];
}

export function getActiveInternalPageIndex(page: StreamDeckPageConfig): number {
  const list = getCustomPageInternalPages(page);
  const raw = typeof page.activeInternalPageIndex === 'number' ? page.activeInternalPageIndex : 0;
  return Math.max(0, Math.min(list.length - 1, raw));
}

export function getActiveInternalPage(page: StreamDeckPageConfig): StreamDeckInternalPageConfig {
  const list = getCustomPageInternalPages(page);
  const idx = getActiveInternalPageIndex(page);
  return list[idx] || list[0];
}

export function normalizeCustomPage(page: StreamDeckPageConfig): StreamDeckPageConfig {
  const rawList = getCustomPageInternalPages(page).slice(0, MAX_INTERNAL_PAGES);
  const internalPages = rawList.map((ip, idx) => ({
    id: ip.id || `${page.id}-ip${idx + 1}`,
    name: ip.name || `내부 ${idx + 1}`,
    buttons: migrateLegacyButtonPresets(ip.buttons),
  }));
  const activeInternalPageIndex = Math.max(
    0,
    Math.min(internalPages.length - 1, Number(page.activeInternalPageIndex) || 0)
  );
  return {
    ...page,
    internalPages,
    activeInternalPageIndex,
    buttons: internalPages[activeInternalPageIndex].buttons,
  };
}

export function setCustomPageInternalIndex(
  page: StreamDeckPageConfig,
  nextInternalIndex: number
): StreamDeckPageConfig {
  const normalized = normalizeCustomPage(page);
  const list = normalized.internalPages!;
  const safeIdx = Math.max(0, Math.min(list.length - 1, nextInternalIndex));
  return {
    ...normalized,
    activeInternalPageIndex: safeIdx,
    buttons: list[safeIdx].buttons,
  };
}

export function resizeInternalPagesForCustomPage(
  page: StreamDeckPageConfig,
  targetCount: number
): StreamDeckPageConfig {
  const normalized = normalizeCustomPage(page);
  const clamped = Math.max(
    MIN_INTERNAL_PAGES,
    Math.min(MAX_INTERNAL_PAGES, Math.round(targetCount))
  );
  const nextInternal = normalized.internalPages!.slice(0, clamped);
  while (nextInternal.length < clamped) {
    nextInternal.push(createDefaultInternalPage(nextInternal.length + 1, false));
  }
  const safeIdx = Math.max(
    0,
    Math.min(nextInternal.length - 1, normalized.activeInternalPageIndex ?? 0)
  );
  return {
    ...normalized,
    internalPages: nextInternal,
    activeInternalPageIndex: safeIdx,
    buttons: nextInternal[safeIdx].buttons,
  };
}

export function updateCustomPageButton(
  page: StreamDeckPageConfig,
  slotIndex: number,
  updater: (btn: StreamDeckButtonConfig) => StreamDeckButtonConfig,
  targetInternalIndex?: number
): StreamDeckPageConfig {
  const normalized = normalizeCustomPage(page);
  const list = normalized.internalPages!;
  const activeIdx = normalized.activeInternalPageIndex!;
  const editIdx =
    typeof targetInternalIndex === 'number'
      ? Math.max(0, Math.min(list.length - 1, targetInternalIndex))
      : activeIdx;
  const nextInternal = list.map((ip, idx) =>
    idx === editIdx
      ? {
          ...ip,
          buttons: ip.buttons.map((b, bIdx) => (bIdx === slotIndex ? updater(b) : b)),
        }
      : ip
  );
  return {
    ...normalized,
    internalPages: nextInternal,
    buttons: nextInternal[activeIdx].buttons,
  };
}

export function addCustomPage(pages: StreamDeckPageConfig[]): StreamDeckPageConfig[] {
  if (pages.length >= MAX_CUSTOM_PAGES) return pages;
  const existingNums = new Set(
    pages
      .map((p) => {
        const m = p.name.match(/^PAGE\s+(\d+)$/i);
        return m ? Number(m[1]) : 0;
      })
      .filter((n) => n > 0)
  );
  let nextNum = pages.length + 1;
  while (existingNums.has(nextNum) && nextNum <= MAX_CUSTOM_PAGES) {
    nextNum += 1;
  }
  const safeNum = Math.min(MAX_CUSTOM_PAGES, nextNum);
  return [...pages, createDefaultPage(safeNum, false)];
}

export function deleteCustomPage(
  pages: StreamDeckPageConfig[],
  deleteIndex: number
): StreamDeckPageConfig[] {
  if (pages.length <= MIN_CUSTOM_PAGES) return pages;
  return pages.filter((_, idx) => idx !== deleteIndex);
}

export function resizeStreamDeckPages(
  pages: StreamDeckPageConfig[],
  targetCount: number
): StreamDeckPageConfig[] {
  const clamped = Math.max(
    MIN_CUSTOM_PAGES,
    Math.min(MAX_CUSTOM_PAGES, Math.round(targetCount))
  );
  const nextPages = pages.slice(0, clamped);
  while (nextPages.length < clamped) {
    nextPages.push(createDefaultPage(nextPages.length + 1, false));
  }
  return nextPages;
}

export function createDefaultStreamDeckState(): StreamDeckState {
  return {
    pages: [createDefaultPage(1, true), createDefaultPage(2, false), createDefaultPage(3, false)],
    activePageIndex: 0,
    settings: {
      lightingMode: 'rgb-wave',
      staticColor: '#38e8ff',
      brightness: 90,
      speed: 5,
      pageTransitionMode: 'standard',
      theme: 'theme1',
    },
  };
}

export function loadStreamDeckState(): StreamDeckState {
  if (typeof localStorage === 'undefined') {
    return createDefaultStreamDeckState();
  }
  try {
    const raw = localStorage.getItem(STREAM_DECK_STORAGE_KEY);
    if (!raw) return createDefaultStreamDeckState();
    const parsed = JSON.parse(raw) as Partial<StreamDeckState>;
    if (!parsed || !Array.isArray(parsed.pages) || parsed.pages.length === 0) {
      return createDefaultStreamDeckState();
    }
    const pages = parsed.pages.slice(0, MAX_CUSTOM_PAGES).map((rawPage, pageIdx) => {
      let nextPage = normalizeCustomPage(rawPage);
      if (
        pageIdx === 1 &&
        !nextPage.custom?.themeOverride &&
        !nextPage.custom?.customBgDataUrl &&
        (!rawPage.internalPages || /^PAGE\s*2$/i.test(nextPage.name))
      ) {
        nextPage = {
          ...nextPage,
          custom: {
            ...nextPage.custom,
            themeOverride: 'theme2',
          },
        };
      }
      if (
        pageIdx === 2 &&
        !nextPage.custom?.themeOverride &&
        !nextPage.custom?.customBgDataUrl &&
        (!rawPage.internalPages || /^PAGE\s*3$/i.test(nextPage.name))
      ) {
        nextPage = {
          ...nextPage,
          custom: {
            ...nextPage.custom,
            themeOverride: 'theme3',
          },
        };
      }
      return nextPage;
    });
    const activePageIndex = Math.max(
      0,
      Math.min(pages.length - 1, Number(parsed.activePageIndex) || 0)
    );
    const def = createDefaultStreamDeckState().settings;
    return {
      pages,
      activePageIndex,
      settings: {
        lightingMode:
          parsed.settings?.lightingMode === 'static' || parsed.settings?.lightingMode === 'off'
            ? parsed.settings.lightingMode
            : 'rgb-wave',
        staticColor:
          typeof parsed.settings?.staticColor === 'string' && parsed.settings.staticColor
            ? parsed.settings.staticColor
            : def.staticColor,
        brightness:
          typeof parsed.settings?.brightness === 'number'
            ? Math.max(20, Math.min(100, parsed.settings.brightness))
            : def.brightness,
        speed:
          typeof parsed.settings?.speed === 'number'
            ? Math.max(1, Math.min(10, parsed.settings.speed))
            : def.speed,
        pageTransitionMode:
          parsed.settings?.pageTransitionMode === 'slide' ? 'slide' : 'standard',
        theme:
          parsed.settings?.theme === 'theme2' || parsed.settings?.theme === 'theme3'
            ? parsed.settings.theme
            : 'theme1',
      },
    };
  } catch {
    return createDefaultStreamDeckState();
  }
}

export function saveStreamDeckState(state: StreamDeckState): void {
  if (typeof localStorage === 'undefined') throw new Error('설정 저장소를 사용할 수 없습니다.');
  localStorage.setItem(STREAM_DECK_STORAGE_KEY, JSON.stringify(state));
}

export const STREAM_DECK_OPEN_PAGE_EVENT = 'cyberrabbit:open-stream-deck-page';

export function activateStreamDeckPage(pageIndex: number, applyOfficialCustomTheme = false): StreamDeckState {
  const current = loadStreamDeckState();
  const pages = [...current.pages];
  while (pages.length <= pageIndex && pages.length < MAX_CUSTOM_PAGES) {
    pages.push(createDefaultPage(pages.length + 1, false));
  }
  const safeIdx = Math.max(0, Math.min(pages.length - 1, pageIndex));
  if (applyOfficialCustomTheme && (safeIdx === 1 || safeIdx === 2)) {
    const targetTheme: DeckThemeId = safeIdx === 1 ? 'theme2' : 'theme3';
    pages[safeIdx] = {
      ...pages[safeIdx],
      custom: {
        ...pages[safeIdx].custom,
        themeOverride: targetTheme,
        customBgDataUrl: undefined,
      },
    };
  }
  const next: StreamDeckState = {
    ...current,
    pages,
    activePageIndex: safeIdx,
  };
  try {
    saveStreamDeckState(next);
  } catch {
    // ignore storage quota errors when launching from dashboard
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(STREAM_DECK_OPEN_PAGE_EVENT, {
        detail: { pageIndex: safeIdx, state: next },
      })
    );
  }
  return next;
}

export function createMacroAction(
  type: MacroActionType,
  config: Record<string, string>
): MacroActionItem {
  const meta = MACRO_ACTION_CATALOG.find((item) => item.type === type)!;
  const firstVal = type === 'keyboard' ? `${config.mode || 'press'} ${config.keys || ''}` :
    type === 'mouse' ? `${config.action || ''}${config.action === 'scroll' ? ` ${config.direction || ''} ${config.amount || ''}` : ''}` :
    type === 'system' ? `${config.command || ''}${config.command === 'set-volume' ? ` ${config.volume || ''}%` : ''}` :
    type === 'delay' ? `${config.duration || ''} ${config.unit || 'ms'}` :
    type === 'multi' ? `${config.commands ? config.commands.split(/\r?\n/).filter(Boolean).length + '개 명령 연쇄' : '다중 명령'}` :
    Object.values(config).find((v) => v.trim().length > 0)?.trim();
  return {
    id: createUid('act'),
    type,
    label: meta.title,
    summary: firstVal || meta.defaultSummary,
    config,
  };
}

export function validateMacroAction(action: MacroActionItem): string | null {
  const c = action.config || {};
  if (action.type === 'keyboard' && (!/^(press|down|up)$/.test(c.mode || 'press') || !c.keys?.trim())) return '키 입력과 누름 방식을 확인하세요.';
  if (action.type === 'mouse' && (!/^(left|right|double|scroll)$/.test(c.action) || (c.action === 'scroll' && (!/^(up|down)$/.test(c.direction) || !Number.isInteger(Number(c.amount)) || Number(c.amount) < 1 || Number(c.amount) > 100)))) return '마우스 동작과 스크롤 값을 확인하세요.';
  if (action.type === 'program' && !c.path?.trim()) return '실행 파일 경로를 입력하세요.';
  if (action.type === 'file' && !c.target?.trim()) return '파일 또는 폴더 경로를 입력하세요.';
  if (action.type === 'website') { try { if (!['http:', 'https:'].includes(new URL(c.url).protocol)) throw Error(); } catch { return 'http 또는 https URL을 입력하세요.'; } }
  if (action.type === 'text' && !c.text) return '입력할 문장을 입력하세요.';
  if (action.type === 'system' && (!/^(volume-up|volume-down|set-volume|mute|unmute|play-pause|previous|next)$/.test(c.command) || (c.command === 'set-volume' && (!Number.isInteger(Number(c.volume)) || Number(c.volume) < 0 || Number(c.volume) > 100)))) return '시스템 명령과 음량을 확인하세요.';
  const legacyDelay = action.type === 'delay' ? c.duration?.match(/^(\d+(?:\.\d+)?)\s*(초|ms)$/) : null;
  if (action.type === 'delay' && !legacyDelay && (!c.duration?.trim() || !Number.isFinite(Number(c.duration)) || Number(c.duration) < 0 || Number(c.duration) * (c.unit === 's' ? 1000 : 1) > 3600000 || !/^(ms|s)$/.test(c.unit || 'ms'))) return '대기 시간과 단위를 확인하세요.';
  if (action.type === 'multi' && !c.commands?.trim()) return '실행할 다중 명령 시퀀스를 입력하세요.';
  if (!MACRO_ACTION_CATALOG.some(item => item.type === action.type)) return '지원하지 않는 동작입니다.';
  return null;
}

export async function executeMacroActions(actions: MacroActionItem[]): Promise<void> {
  const bridge = window.cyberRabbitDesktop?.streamDeck;
  if (!bridge || window.cyberRabbitDesktop?.platform !== 'win32') throw new Error('매크로 실행은 Windows 데스크톱 앱에서만 가능합니다.');
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    const error = validateMacroAction(action);
    if (error) throw new Error(`${i + 1}번 동작: ${error}`);
    try {
      if (action.type === 'delay') {
        const legacy = action.config.duration.match(/^(\d+(?:\.\d+)?)\s*(초|ms)$/);
        const milliseconds = legacy ? Number(legacy[1]) * (legacy[2] === '초' ? 1000 : 1) : Number(action.config.duration) * (action.config.unit === 's' ? 1000 : 1);
        await new Promise(resolve => setTimeout(resolve, milliseconds));
      } else if (action.type === 'multi') {
        const lines = (action.config.commands || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        for (const line of lines) {
          const delayMatch = line.match(/^([\d.]+)\s*(ms|s|초)$/i);
          if (delayMatch) {
            const val = Number(delayMatch[1]);
            const unit = delayMatch[2].toLowerCase();
            const ms = unit === 's' || unit === '초' ? val * 1000 : val;
            await new Promise(resolve => setTimeout(resolve, ms));
          } else {
            const subAction = createMacroAction('keyboard', { keys: line, mode: 'press' });
            await bridge.execute(subAction);
            await new Promise(resolve => setTimeout(resolve, 80));
          }
        }
      }
      else await bridge.execute(action);
    } catch (cause) {
      throw new Error(`${i + 1}번 ${action.label}: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  }
}
