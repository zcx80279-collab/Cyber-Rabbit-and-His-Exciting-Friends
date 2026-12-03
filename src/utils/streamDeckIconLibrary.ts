import { deleteImage, getImage, saveImage } from './imageStorage';
import { notifyLocalBackupDataChanged } from './localBackupEvents';
import {
  getCustomPageInternalPages,
  loadStreamDeckState,
  normalizeCustomPage,
  saveStreamDeckState,
  type StreamDeckButtonConfig,
  type StreamDeckIconId,
  type StreamDeckPageConfig,
  type StreamDeckState,
} from './streamDeckState';
import {
  MAX_ICON_FILE_BYTES,
  matchMacroSlotFromFilename,
  type ExtractedZipThemeFolder,
  type ParsedZipIconPackage,
} from './streamDeckIconZip';
import {
  bytesToDataUrl,
  convertPngBytesToWebp,
  detectIconImageFormat,
  isValidPngBytes,
  isValidWebpBytes,
  replacePngExtensionWithWebp,
  type PngToWebpOptions,
} from './streamDeckImageConvert';

export const STREAM_DECK_ICON_THEMES_STORAGE_KEY = 'cyberrabbit_stream_deck_icon_themes_v1';
export const STREAM_DECK_THEMES_CHANGED_EVENT = 'cyberrabbit:stream-deck-themes-changed';
export const STREAM_DECK_ICON_IDB_PREFIX = 'sd_icon_';

export interface StreamDeckImportedIcon {
  id: string;
  fileName: string;
  baseName: string;
  imageRef: string; // 'idb://sd_icon_...' or 'data:image/webp;base64,...'
  matchedSlotIndex?: number;
  matchedIconId?: StreamDeckIconId;
}

export interface StreamDeckIconTheme {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  icons: StreamDeckImportedIcon[];
}

export type ZipThemeConflictPolicy = 'ask' | 'overwrite' | 'rename' | 'skip';

export type ImportZipThemesResult =
  | {
      status: 'conflict';
      conflictingNames: string[];
    }
  | {
      status: 'imported';
      themes: StreamDeckIconTheme[];
      importedThemes: StreamDeckIconTheme[];
      addedCount: number;
      overwrittenCount: number;
      renamedCount: number;
      skippedCount: number;
      totalIconsStored: number;
      matchedIconsCount: number;
      convertedPngToWebpCount: number;
      failedConversionCount: number;
    };

export interface RegisteredStreamDeckIconResult {
  imageRef: string;
  mimeType: string;
  fileName: string;
  convertedFromPng: boolean;
}

function createUid(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 10)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

// Fast in-memory cache for idb://sd_icon_... -> objectURL
const resolvedIconUrlCache = new Map<string, string>();
const inflightIconLoads = new Map<string, Promise<string | null>>();
const iconUrlListeners = new Set<() => void>();

export function subscribeIconUrlUpdates(listener: () => void): () => void {
  iconUrlListeners.add(listener);
  return () => {
    iconUrlListeners.delete(listener);
  };
}

function notifyIconUrlReady(): void {
  for (const listener of iconUrlListeners) {
    try {
      listener();
    } catch {}
  }
}

export function getCachedIconUrl(imageRef?: string): string | undefined {
  if (!imageRef) return undefined;
  if (!imageRef.startsWith('idb://')) return imageRef;
  return resolvedIconUrlCache.get(imageRef);
}

export async function loadStoredIconUrl(imageRef: string): Promise<string | null> {
  if (!imageRef) return null;
  if (!imageRef.startsWith('idb://')) return imageRef;
  const cached = resolvedIconUrlCache.get(imageRef);
  if (cached) return cached;

  const existingLoad = inflightIconLoads.get(imageRef);
  if (existingLoad) return existingLoad;

  const loadPromise = (async () => {
    try {
      if (typeof indexedDB === 'undefined') return null;
      const blob = await getImage(imageRef.slice(6));
      if (!blob || blob.size === 0) return null;
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const objectUrl = URL.createObjectURL(blob);
        resolvedIconUrlCache.set(imageRef, objectUrl);
        notifyIconUrlReady();
        return objectUrl;
      }
      return null;
    } catch {
      return null;
    } finally {
      inflightIconLoads.delete(imageRef);
    }
  })();

  inflightIconLoads.set(imageRef, loadPromise);
  return loadPromise;
}

export function bytesToPngDataUrl(bytes: Uint8Array): string {
  return bytesToDataUrl(bytes, 'image/png');
}

export function bytesToWebpDataUrl(bytes: Uint8Array): string {
  return bytesToDataUrl(bytes, 'image/webp');
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function storeIconBytes(
  bytes: Uint8Array,
  mimeType: string = 'image/webp'
): Promise<string> {
  const keyTag = mimeType === 'image/webp' ? 'webp' : 'img';
  const idbKey = `${STREAM_DECK_ICON_IDB_PREFIX}${createUid(keyTag)}`;
  if (typeof indexedDB !== 'undefined' && typeof Blob !== 'undefined') {
    try {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: mimeType });
      await saveImage(idbKey, blob);
      const imageRef = `idb://${idbKey}`;
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        resolvedIconUrlCache.set(imageRef, URL.createObjectURL(blob));
      }
      return imageRef;
    } catch {
      // Fallback to data URL when IDB is unavailable
    }
  }
  return bytesToDataUrl(bytes, mimeType);
}

export async function storeIconPngBytes(
  bytes: Uint8Array,
  options?: PngToWebpOptions
): Promise<string> {
  const webpBytes = await convertPngBytesToWebp(bytes, options);
  return await storeIconBytes(webpBytes, 'image/webp');
}

export async function storeIconImageAutoWebp(
  input: {
    bytes: Uint8Array;
    fileName?: string;
    mimeType?: string;
  },
  options?: PngToWebpOptions
): Promise<RegisteredStreamDeckIconResult> {
  const { bytes } = input;
  const originalFileName = (input.fileName || '').trim();
  const originalMime = (input.mimeType || '').trim().toLowerCase();

  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
    throw new Error('빈 이미지 파일입니다.');
  }
  if (bytes.byteLength > MAX_ICON_FILE_BYTES) {
    throw new Error('아이콘 이미지 크기가 허용 제한(5MB)을 초과했습니다.');
  }

  const detectedFormat = detectIconImageFormat(bytes);
  const expectsPng = originalMime === 'image/png' || /\.png$/i.test(originalFileName);
  const expectsWebp = originalMime === 'image/webp' || /\.webp$/i.test(originalFileName);

  if (detectedFormat === 'png') {
    const webpBytes = await convertPngBytesToWebp(bytes, options);
    const imageRef = await storeIconBytes(webpBytes, 'image/webp');
    return {
      imageRef,
      mimeType: 'image/webp',
      fileName: replacePngExtensionWithWebp(originalFileName || 'icon.png'),
      convertedFromPng: true,
    };
  }

  if (expectsPng) {
    throw new Error('유효한 PNG 이미지 파일이 아닙니다.');
  }

  if (detectedFormat === 'webp') {
    const imageRef = await storeIconBytes(bytes, 'image/webp');
    return {
      imageRef,
      mimeType: 'image/webp',
      fileName: originalFileName || 'icon.webp',
      convertedFromPng: false,
    };
  }

  if (expectsWebp && !isValidWebpBytes(bytes)) {
    throw new Error('유효한 WebP 이미지 파일이 아닙니다.');
  }

  const safeMime = originalMime.startsWith('image/') ? originalMime : 'image/png';
  const imageRef = await storeIconBytes(bytes, safeMime);
  return {
    imageRef,
    mimeType: safeMime,
    fileName: originalFileName || 'icon',
    convertedFromPng: false,
  };
}

export async function registerStreamDeckIconFile(
  file: Pick<File, 'name' | 'type' | 'size' | 'arrayBuffer'>,
  options?: PngToWebpOptions
): Promise<RegisteredStreamDeckIconResult> {
  if (file.size === 0) {
    throw new Error('빈 이미지 파일입니다.');
  }
  if (file.size > MAX_ICON_FILE_BYTES) {
    throw new Error('아이콘 이미지 크기가 허용 제한(5MB)을 초과했습니다.');
  }
  const buffer = await file.arrayBuffer();
  return await storeIconImageAutoWebp(
    {
      bytes: new Uint8Array(buffer),
      fileName: file.name,
      mimeType: file.type,
    },
    options
  );
}

function normalizeThemeRecord(raw: unknown): StreamDeckIconTheme | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;
  if (typeof obj.name !== 'string' || !obj.name.trim()) return null;
  if (!Array.isArray(obj.icons)) return null;

  const icons: StreamDeckImportedIcon[] = [];
  for (const rawIcon of obj.icons) {
    if (!rawIcon || typeof rawIcon !== 'object' || Array.isArray(rawIcon)) continue;
    const ic = rawIcon as Record<string, unknown>;
    if (
      typeof ic.id !== 'string' ||
      typeof ic.fileName !== 'string' ||
      typeof ic.imageRef !== 'string' ||
      !ic.imageRef.trim()
    ) {
      continue;
    }
    icons.push({
      id: ic.id,
      fileName: ic.fileName,
      baseName:
        typeof ic.baseName === 'string' && ic.baseName.trim()
          ? ic.baseName
          : ic.fileName.replace(/\.(?:png|webp)$/i, ''),
      imageRef: ic.imageRef,
      matchedSlotIndex:
        typeof ic.matchedSlotIndex === 'number' &&
        Number.isInteger(ic.matchedSlotIndex) &&
        ic.matchedSlotIndex >= 0 &&
        ic.matchedSlotIndex < 15
          ? ic.matchedSlotIndex
          : undefined,
      matchedIconId:
        typeof ic.matchedIconId === 'string'
          ? (ic.matchedIconId as StreamDeckIconId)
          : undefined,
    });
  }

  return {
    id: obj.id.trim(),
    name: obj.name.trim().slice(0, 64),
    createdAt:
      typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString(),
    updatedAt:
      typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
    icons,
  };
}

export function loadIconThemes(): StreamDeckIconTheme[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STREAM_DECK_ICON_THEMES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const normalized: StreamDeckIconTheme[] = [];
    const seenIds = new Set<string>();
    for (const item of parsed) {
      const theme = normalizeThemeRecord(item);
      if (!theme || seenIds.has(theme.id)) continue;
      seenIds.add(theme.id);
      normalized.push(theme);
    }
    return normalized;
  } catch {
    return [];
  }
}

export function saveIconThemes(themes: StreamDeckIconTheme[]): void {
  if (typeof localStorage === 'undefined') {
    throw new Error('테마 저장소를 사용할 수 없습니다.');
  }
  localStorage.setItem(STREAM_DECK_ICON_THEMES_STORAGE_KEY, JSON.stringify(themes));
  notifyLocalBackupDataChanged('localStorage:stream_deck_icon_themes');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(STREAM_DECK_THEMES_CHANGED_EVENT, { detail: { themes } })
    );
  }
}

export function findConflictingThemeNames(
  existingThemes: ReadonlyArray<StreamDeckIconTheme>,
  incomingThemes: ReadonlyArray<ExtractedZipThemeFolder>
): string[] {
  const existingNames = new Set(
    existingThemes.map((t) => t.name.trim().toLowerCase())
  );
  const conflicts: string[] = [];
  for (const incoming of incomingThemes) {
    const normalized = incoming.themeName.trim().toLowerCase();
    if (existingNames.has(normalized) && !conflicts.includes(incoming.themeName)) {
      conflicts.push(incoming.themeName);
    }
  }
  return conflicts;
}

function generateUniqueThemeName(
  desiredName: string,
  occupiedLowerNames: Set<string>
): string {
  const base = desiredName.trim().slice(0, 56) || '가져온 아이콘 테마';
  if (!occupiedLowerNames.has(base.toLowerCase())) {
    occupiedLowerNames.add(base.toLowerCase());
    return base;
  }
  let suffix = 2;
  while (suffix < 1000) {
    const candidate = `${base} (${suffix})`;
    if (!occupiedLowerNames.has(candidate.toLowerCase())) {
      occupiedLowerNames.add(candidate.toLowerCase());
      return candidate;
    }
    suffix++;
  }
  const fallback = `${base} (${Date.now().toString(36).slice(-4)})`;
  occupiedLowerNames.add(fallback.toLowerCase());
  return fallback;
}

function collectReferencedIconRefs(
  themes: ReadonlyArray<StreamDeckIconTheme>,
  deckState?: StreamDeckState
): Set<string> {
  const refs = new Set<string>();
  for (const theme of themes) {
    for (const icon of theme.icons) {
      if (icon.imageRef.startsWith('idb://')) {
        refs.add(icon.imageRef);
      }
    }
  }
  if (deckState) {
    for (const page of deckState.pages) {
      for (const ip of getCustomPageInternalPages(page)) {
        for (const btn of ip.buttons) {
          if (btn.customIconDataUrl?.startsWith('idb://')) {
            refs.add(btn.customIconDataUrl);
          }
        }
      }
    }
  }
  return refs;
}

async function pruneUnusedIconRefs(
  candidateRefs: Iterable<string>,
  remainingThemes: ReadonlyArray<StreamDeckIconTheme>,
  deckState?: StreamDeckState
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const stillReferenced = collectReferencedIconRefs(remainingThemes, deckState);
  for (const ref of candidateRefs) {
    if (!ref.startsWith(`idb://${STREAM_DECK_ICON_IDB_PREFIX}`)) continue;
    if (stillReferenced.has(ref)) continue;
    const cachedUrl = resolvedIconUrlCache.get(ref);
    if (cachedUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(cachedUrl);
      } catch {}
    }
    resolvedIconUrlCache.delete(ref);
    try {
      await deleteImage(ref.slice(6));
    } catch {}
  }
}

export async function importZipIconPackage(
  parsed: ParsedZipIconPackage,
  conflictPolicy: ZipThemeConflictPolicy = 'ask',
  currentDeckState?: StreamDeckState,
  options?: PngToWebpOptions
): Promise<ImportZipThemesResult> {
  const existingThemes = loadIconThemes();
  const conflictingNames = findConflictingThemeNames(existingThemes, parsed.themes);

  if (conflictPolicy === 'ask' && conflictingNames.length > 0) {
    return {
      status: 'conflict',
      conflictingNames,
    };
  }

  let nextThemes = [...existingThemes];
  const occupiedLower = new Set(existingThemes.map((t) => t.name.trim().toLowerCase()));
  const importedThemes: StreamDeckIconTheme[] = [];
  const replacedRefs: string[] = [];
  let addedCount = 0;
  let overwrittenCount = 0;
  let renamedCount = 0;
  let skippedCount = 0;
  let totalIconsStored = 0;
  let matchedIconsCount = 0;
  let convertedPngToWebpCount = 0;
  let failedConversionCount = 0;
  const now = new Date().toISOString();

  for (const folder of parsed.themes) {
    const normalizedIncoming = folder.themeName.trim().toLowerCase();
    const existingIdx = nextThemes.findIndex(
      (t) => t.name.trim().toLowerCase() === normalizedIncoming
    );

    if (existingIdx >= 0 && conflictPolicy === 'skip') {
      skippedCount++;
      continue;
    }

    let finalName = folder.themeName.trim().slice(0, 64) || '가져온 아이콘 테마';
    let targetExistingId: string | null = null;
    let targetCreatedAt = now;
    const candidateReplacedRefs: string[] = [];

    if (existingIdx >= 0) {
      if (conflictPolicy === 'overwrite') {
        targetExistingId = nextThemes[existingIdx].id;
        targetCreatedAt = nextThemes[existingIdx].createdAt;
        for (const oldIcon of nextThemes[existingIdx].icons) {
          if (oldIcon.imageRef.startsWith('idb://')) {
            candidateReplacedRefs.push(oldIcon.imageRef);
          }
        }
      } else if (conflictPolicy === 'rename') {
        finalName = generateUniqueThemeName(finalName, occupiedLower);
      }
    }

    const storedIcons: StreamDeckImportedIcon[] = [];
    for (const iconFile of folder.icons) {
      const shouldConvertPng =
        iconFile.format === 'png' || isValidPngBytes(iconFile.bytes);
      try {
        let imageRef: string;
        let storedFileName = iconFile.fileName;
        if (shouldConvertPng) {
          const webpBytes = await convertPngBytesToWebp(iconFile.bytes, options);
          imageRef = await storeIconBytes(webpBytes, 'image/webp');
          storedFileName = replacePngExtensionWithWebp(iconFile.fileName);
          convertedPngToWebpCount++;
        } else {
          imageRef = await storeIconBytes(iconFile.bytes, 'image/webp');
        }
        if (typeof iconFile.matchedSlotIndex === 'number') {
          matchedIconsCount++;
        }
        totalIconsStored++;
        storedIcons.push({
          id: createUid('ic'),
          fileName: storedFileName,
          baseName: iconFile.baseName,
          imageRef,
          matchedSlotIndex: iconFile.matchedSlotIndex,
          matchedIconId: iconFile.matchedIconId,
        });
      } catch {
        failedConversionCount++;
      }
    }

    if (storedIcons.length === 0) {
      continue;
    }

    if (existingIdx >= 0 && conflictPolicy === 'rename') {
      renamedCount++;
    } else if (existingIdx < 0) {
      occupiedLower.add(finalName.toLowerCase());
    }
    if (candidateReplacedRefs.length > 0) {
      replacedRefs.push(...candidateReplacedRefs);
    }

    const themeRecord: StreamDeckIconTheme = {
      id: targetExistingId ?? createUid('sdtheme'),
      name: finalName,
      createdAt: targetCreatedAt,
      updatedAt: now,
      icons: storedIcons,
    };

    if (targetExistingId && existingIdx >= 0) {
      nextThemes[existingIdx] = themeRecord;
      overwrittenCount++;
    } else {
      nextThemes.push(themeRecord);
      if (existingIdx < 0) addedCount++;
    }
    importedThemes.push(themeRecord);
  }

  if (totalIconsStored === 0 && skippedCount === 0 && failedConversionCount > 0) {
    throw new Error('ZIP 내부 PNG 아이콘을 WebP로 자동 변환하지 못했습니다.');
  }

  saveIconThemes(nextThemes);
  if (replacedRefs.length > 0) {
    await pruneUnusedIconRefs(replacedRefs, nextThemes, currentDeckState);
  }

  return {
    status: 'imported',
    themes: nextThemes,
    importedThemes,
    addedCount,
    overwrittenCount,
    renamedCount,
    skippedCount,
    totalIconsStored,
    matchedIconsCount,
    convertedPngToWebpCount,
    failedConversionCount,
  };
}

export function renameIconTheme(themeId: string, newName: string): StreamDeckIconTheme[] {
  const trimmed = newName.trim().slice(0, 64);
  if (!trimmed) {
    throw new Error('테마 이름을 입력해 주세요.');
  }
  const themes = loadIconThemes();
  const idx = themes.findIndex((t) => t.id === themeId);
  if (idx < 0) {
    throw new Error('수정할 테마를 찾지 못했습니다.');
  }
  const duplicate = themes.some(
    (t) => t.id !== themeId && t.name.trim().toLowerCase() === trimmed.toLowerCase()
  );
  if (duplicate) {
    throw new Error('같은 이름의 테마가 이미 존재합니다.');
  }
  const next = themes.map((t) =>
    t.id === themeId ? { ...t, name: trimmed, updatedAt: new Date().toISOString() } : t
  );
  saveIconThemes(next);
  return next;
}

export async function deleteIconTheme(
  themeId: string,
  deckState?: StreamDeckState
): Promise<{ themes: StreamDeckIconTheme[]; nextDeckState?: StreamDeckState }> {
  const themes = loadIconThemes();
  const target = themes.find((t) => t.id === themeId);
  if (!target) {
    return { themes, nextDeckState: deckState };
  }

  const nextThemes = themes.filter((t) => t.id !== themeId);
  const removedIconRefs = new Set(target.icons.map((i) => i.imageRef));
  const remainingThemeRefs = new Set<string>();
  for (const t of nextThemes) {
    for (const ic of t.icons) {
      remainingThemeRefs.add(ic.imageRef);
    }
  }

  const cleanDeckState = (source: StreamDeckState): StreamDeckState => {
    let changed = false;
    const nextPages = source.pages.map((page) => {
      const normalized = normalizeCustomPage(page);
      const isTargetThemePage = normalized.custom?.iconThemeId === themeId;
      let pageChanged = isTargetThemePage;
      const nextInternal = getCustomPageInternalPages(normalized).map((ip) => {
        const nextButtons = ip.buttons.map((btn) => {
          if (
            btn.customIconDataUrl &&
            removedIconRefs.has(btn.customIconDataUrl) &&
            (isTargetThemePage || !remainingThemeRefs.has(btn.customIconDataUrl))
          ) {
            pageChanged = true;
            return { ...btn, customIconDataUrl: undefined };
          }
          return btn;
        });
        return pageChanged ? { ...ip, buttons: nextButtons } : ip;
      });
      if (!pageChanged) return page;
      changed = true;
      const activeIdx = normalized.activeInternalPageIndex ?? 0;
      const nextCustom = isTargetThemePage
        ? { ...normalized.custom, iconThemeId: undefined }
        : normalized.custom;
      return {
        ...normalized,
        custom: nextCustom,
        internalPages: nextInternal,
        buttons: nextInternal[activeIdx]?.buttons ?? normalized.buttons,
      };
    });
    return changed ? { ...source, pages: nextPages } : source;
  };

  let nextDeckState = deckState ? cleanDeckState(deckState) : undefined;
  try {
    const persisted = loadStreamDeckState();
    const cleanedPersisted = cleanDeckState(persisted);
    if (cleanedPersisted !== persisted) {
      saveStreamDeckState(cleanedPersisted);
    }
  } catch {
    // Ignore storage unavailability in unit tests
  }

  saveIconThemes(nextThemes);
  await pruneUnusedIconRefs(removedIconRefs, nextThemes, nextDeckState);

  return { themes: nextThemes, nextDeckState };
}

function findMatchingIconForButton(
  btn: StreamDeckButtonConfig,
  icons: ReadonlyArray<StreamDeckImportedIcon>,
  allButtons: ReadonlyArray<StreamDeckButtonConfig>
): StreamDeckImportedIcon | undefined {
  const bySlot = icons.find((ic) => ic.matchedSlotIndex === btn.slotIndex);
  if (bySlot) return bySlot;

  const byIconId = icons.find((ic) => ic.matchedIconId && ic.matchedIconId === btn.iconId);
  if (byIconId) return byIconId;

  const btnNameLower = btn.name.trim().toLowerCase();
  if (btnNameLower) {
    const byButtonName = icons.find(
      (ic) => ic.baseName.trim().toLowerCase() === btnNameLower
    );
    if (byButtonName) return byButtonName;
  }

  for (const ic of icons) {
    const rematch = matchMacroSlotFromFilename(ic.fileName, allButtons);
    if (rematch.matchedSlotIndex === btn.slotIndex) {
      return ic;
    }
  }

  return undefined;
}

export function applyIconThemeToPage(
  page: StreamDeckPageConfig,
  theme: StreamDeckIconTheme
): { page: StreamDeckPageConfig; matchedButtonCount: number } {
  const normalized = normalizeCustomPage(page);
  const internalPages = getCustomPageInternalPages(normalized);
  let matchedButtonCount = 0;

  const nextInternalPages = internalPages.map((ip, ipIdx) => {
    const nextButtons = ip.buttons.map((btn) => {
      const matched = findMatchingIconForButton(btn, theme.icons, ip.buttons);
      if (matched && ipIdx === (normalized.activeInternalPageIndex ?? 0)) {
        matchedButtonCount++;
      }
      return {
        ...btn,
        customIconDataUrl: matched ? matched.imageRef : undefined,
      };
    });
    return {
      ...ip,
      buttons: nextButtons,
    };
  });

  const activeIdx = normalized.activeInternalPageIndex ?? 0;
  return {
    page: {
      ...normalized,
      custom: {
        ...normalized.custom,
        iconThemeId: theme.id,
      },
      internalPages: nextInternalPages,
      buttons: nextInternalPages[activeIdx]?.buttons ?? normalized.buttons,
    },
    matchedButtonCount,
  };
}

export function clearIconThemeFromPage(page: StreamDeckPageConfig): StreamDeckPageConfig {
  const normalized = normalizeCustomPage(page);
  const internalPages = getCustomPageInternalPages(normalized).map((ip) => ({
    ...ip,
    buttons: ip.buttons.map((btn) => ({
      ...btn,
      customIconDataUrl: undefined,
    })),
  }));
  const activeIdx = normalized.activeInternalPageIndex ?? 0;
  const nextCustom = normalized.custom
    ? { ...normalized.custom, iconThemeId: undefined }
    : undefined;
  return {
    ...normalized,
    custom: nextCustom,
    internalPages,
    buttons: internalPages[activeIdx]?.buttons ?? normalized.buttons,
  };
}
