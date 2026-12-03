import {
  DEFAULT_BUTTON_PRESETS,
  type StreamDeckButtonConfig,
  type StreamDeckIconId,
} from './streamDeckState';
import { isValidPngBytes, isValidWebpBytes } from './streamDeckImageConvert';

export { isValidPngBytes, isValidWebpBytes };

export const MAX_ZIP_FILE_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_ZIP_ENTRIES = 2000;
export const MAX_ICON_FILE_BYTES = 5 * 1024 * 1024; // 5 MB per icon
export const MAX_TOTAL_UNCOMPRESSED_BYTES = 80 * 1024 * 1024; // 80 MB

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function isValidZipBytes(bytes: Uint8Array): boolean {
  if (!(bytes instanceof Uint8Array) || bytes.length < 22) return false;
  return findEocdOffset(bytes) >= 0;
}

function findEocdOffset(bytes: Uint8Array): number {
  const minOffset = Math.max(0, bytes.length - 65535 - 22);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
}

function decodeZipEntryName(rawBytes: Uint8Array, isUtf8Flag: boolean): string {
  if (isUtf8Flag) {
    return new TextDecoder('utf-8', { fatal: false }).decode(rawBytes);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
  } catch {
    try {
      return new TextDecoder('euc-kr', { fatal: false }).decode(rawBytes);
    } catch {
      return new TextDecoder('utf-8', { fatal: false }).decode(rawBytes);
    }
  }
}

async function inflateDeflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('현재 환경에서 ZIP 압축 해제를 지원하지 않습니다.');
  }
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const writePromise = writer.write(copy).then(() => writer.close());
  const chunks: Uint8Array[] = [];
  const reader = stream.readable.getReader();
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > MAX_ICON_FILE_BYTES) {
          await reader.cancel().catch(() => {});
          throw new Error('압축 해제된 아이콘 크기가 허용 제한(5MB)을 초과했습니다.');
        }
        chunks.push(value);
      }
    }
    await writePromise;
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

const SLOT_KEYWORD_ALIASES: ReadonlyArray<{
  slotIndex: number;
  iconId: StreamDeckIconId;
  keywords: readonly string[];
}> = [
  {
    slotIndex: 0,
    iconId: 'browser',
    keywords: ['browser', 'browsers', '브라우저', 'chrome', 'edge', 'firefox', 'safari'],
  },
  {
    slotIndex: 1,
    iconId: 'draw',
    keywords: ['draw', 'drawing', 'paint', 'painting', 'sketch', 'pen', 'brush', '그림', '드로잉', '페인팅', '펜'],
  },
  {
    slotIndex: 2,
    iconId: '3d',
    keywords: ['3d', 'blender', 'cube', 'model', 'modeling', '모델링', '쓰리디'],
  },
  {
    slotIndex: 3,
    iconId: 'video',
    keywords: ['video', 'videos', 'movie', 'film', 'media', 'player', 'record', 'stream', '영상', '비디오', '동영상', '녹화'],
  },
  {
    slotIndex: 4,
    iconId: 'setting',
    keywords: ['setting', 'settings', 'config', 'gear', 'option', 'options', 'pref', 'preferences', '설정', '환경설정'],
  },
  {
    slotIndex: 5,
    iconId: 'audio',
    keywords: ['audio', 'sound', 'music', 'headphone', 'headphones', 'mic', 'volume', 'speaker', '오디오', '음악', '사운드', '볼륨', '음량'],
  },
  {
    slotIndex: 6,
    iconId: 'game',
    keywords: ['game', 'games', 'gaming', 'gamepad', 'controller', 'play', '게임'],
  },
  {
    slotIndex: 7,
    iconId: 'folder',
    keywords: ['folder', 'folders', 'dir', 'directory', 'file', 'files', 'explorer', '폴더', '파일', '탐색기'],
  },
  {
    slotIndex: 8,
    iconId: 'note',
    keywords: ['note', 'notes', 'memo', 'notepad', 'doc', 'docs', 'document', 'text', '노트', '메모', '문서'],
  },
  {
    slotIndex: 9,
    iconId: 'download',
    keywords: ['download', 'downloads', 'save', 'dl', '다운로드', '저장'],
  },
  {
    slotIndex: 10,
    iconId: 'web',
    keywords: ['web', 'www', 'internet', 'globe', 'site', 'webpage', 'website', '웹', '인터넷', '웹사이트'],
  },
  {
    slotIndex: 11,
    iconId: 'link',
    keywords: ['link', 'links', 'url', 'bookmark', 'bookmarks', '링크', '북마크', '바로가기'],
  },
  {
    slotIndex: 12,
    iconId: 'macro',
    keywords: ['macro', 'macros', 'keyboard', 'hotkey', 'hotkeys', 'shortcut', 'key', '매크로', '단축키', '키보드'],
  },
  {
    slotIndex: 13,
    iconId: 'apps',
    keywords: ['apps', 'app', 'application', 'applications', 'launcher', 'program', 'programs', 'grid', '앱', '프로그램', '런처'],
  },
  {
    slotIndex: 14,
    iconId: 'power',
    keywords: ['power', 'shutdown', 'sleep', 'off', 'exit', 'quit', '전원', '종료'],
  },
];

export interface MacroSlotMatchResult {
  matchedSlotIndex?: number;
  matchedIconId?: StreamDeckIconId;
  matchedLabel?: string;
}

export function stripPngExtension(fileName: string): string {
  return fileName.replace(/\.png$/i, '').trim();
}

export function stripIconExtension(fileName: string): string {
  return fileName.replace(/\.(?:png|webp)$/i, '').trim();
}

export function matchMacroSlotFromFilename(
  fileName: string,
  pageButtons?: ReadonlyArray<Pick<StreamDeckButtonConfig, 'slotIndex' | 'iconId' | 'name'>>
): MacroSlotMatchResult {
  const baseName = stripIconExtension(fileName).toLowerCase();
  if (!baseName) return {};

  // Strip common leading ordering prefixes like "01_", "01-", "01.", "01 "
  const withoutNumericPrefix = baseName.replace(/^\d{1,2}[\s_.\-]+/, '').trim();
  const candidates = [baseName, withoutNumericPrefix].filter(Boolean);

  // 1. Exact iconId or alias match on the full stripped name
  for (const candidate of candidates) {
    for (const entry of SLOT_KEYWORD_ALIASES) {
      if (entry.keywords.includes(candidate)) {
        return {
          matchedSlotIndex: entry.slotIndex,
          matchedIconId: entry.iconId,
          matchedLabel: DEFAULT_BUTTON_PRESETS[entry.slotIndex]?.name,
        };
      }
    }
  }

  // 2. Match against existing custom button names on the target page (if provided)
  if (pageButtons && pageButtons.length > 0) {
    for (const candidate of candidates) {
      const btnMatch = pageButtons.find((b) => b.name.trim().toLowerCase() === candidate);
      if (btnMatch) {
        return {
          matchedSlotIndex: btnMatch.slotIndex,
          matchedIconId: btnMatch.iconId,
          matchedLabel: btnMatch.name,
        };
      }
    }
  }

  // 3. Token-based matching (e.g. "theme1_browser", "icon_setting_v2", "cyber-macro")
  const tokens = baseName
    .split(/[\s_\-.()+[\]{}]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const token of tokens) {
    for (const entry of SLOT_KEYWORD_ALIASES) {
      if (entry.keywords.includes(token)) {
        return {
          matchedSlotIndex: entry.slotIndex,
          matchedIconId: entry.iconId,
          matchedLabel: DEFAULT_BUTTON_PRESETS[entry.slotIndex]?.name,
        };
      }
    }
  }

  // 4. Compact substring matching for multi-word names without separators (e.g. "mybrowsericon", "네온설정")
  const compact = baseName.replace(/[\s_\-.]+/g, '');
  for (const entry of SLOT_KEYWORD_ALIASES) {
    for (const kw of entry.keywords) {
      const isHangul = /[가-힣]/.test(kw);
      if (((isHangul && kw.length >= 2) || kw.length >= 5) && compact.includes(kw)) {
        return {
          matchedSlotIndex: entry.slotIndex,
          matchedIconId: entry.iconId,
          matchedLabel: DEFAULT_BUTTON_PRESETS[entry.slotIndex]?.name,
        };
      }
    }
  }

  // 5. Fallback: pure slot number naming ("01".."15", "slot01".."slot15", "btn1".."btn15")
  const numMatch = baseName.match(/^(?:slot|btn|button|key|icon)?[\s_\-]*0?([1-9]|1[0-5])$/i);
  if (numMatch) {
    const slotIdx = Number(numMatch[1]) - 1;
    const preset = DEFAULT_BUTTON_PRESETS[slotIdx];
    if (preset) {
      return {
        matchedSlotIndex: slotIdx,
        matchedIconId: preset.iconId,
        matchedLabel: preset.name,
      };
    }
  }

  return {};
}

export type ZipIconFormat = 'png' | 'webp';

export interface ExtractedZipIconFile {
  fileName: string;
  baseName: string;
  format: ZipIconFormat;
  bytes: Uint8Array;
  matchedSlotIndex?: number;
  matchedIconId?: StreamDeckIconId;
}

export interface ExtractedZipThemeFolder {
  themeName: string;
  icons: ExtractedZipIconFile[];
}

export interface ParsedZipIconPackage {
  themes: ExtractedZipThemeFolder[];
  totalPngCount: number;
  totalWebpCount: number;
  totalIconCount: number;
  skippedUnsupportedCount: number;
  skippedInvalidCount: number;
}

function deriveFallbackThemeName(zipFileName?: string): string {
  if (!zipFileName) return '가져온 아이콘 테마';
  const cleaned = zipFileName
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.zip$/i, '')
    .trim();
  return (cleaned || '가져온 아이콘 테마').slice(0, 64);
}

function isIgnoredSystemEntry(segments: string[], fileName: string): boolean {
  if (segments.some((s) => s === '__MACOSX')) return true;
  const lower = fileName.toLowerCase();
  if (
    lower === '.ds_store' ||
    lower === 'thumbs.db' ||
    lower === 'desktop.ini' ||
    fileName.startsWith('._')
  ) {
    return true;
  }
  return false;
}

export async function parseStreamDeckIconZip(
  input: ArrayBuffer | Uint8Array,
  zipFileName?: string
): Promise<ParsedZipIconPackage> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength === 0) {
    throw new Error('빈 파일입니다. 올바른 ZIP 파일을 선택해 주세요.');
  }
  if (bytes.byteLength > MAX_ZIP_FILE_BYTES) {
    throw new Error('ZIP 파일 크기가 너무 큽니다. 50MB 이하의 파일만 불러올 수 있습니다.');
  }

  const eocdOffset = findEocdOffset(bytes);
  if (eocdOffset < 0) {
    throw new Error('올바른 ZIP 파일이 아닙니다. 손상되었거나 지원하지 않는 파일 형식입니다.');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff ||
    cdOffset + cdSize > eocdOffset
  ) {
    throw new Error('ZIP 디렉터리 구조가 손상되었거나 지원하지 않는 형식(ZIP64)입니다.');
  }

  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`ZIP 내부 항목이 너무 많습니다. (최대 ${MAX_ZIP_ENTRIES}개)`);
  }

  const themeMap = new Map<string, ExtractedZipIconFile[]>();
  let totalPngCount = 0;
  let totalWebpCount = 0;
  let skippedUnsupportedCount = 0;
  let skippedInvalidCount = 0;
  let totalUncompressedBytes = 0;
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > cdOffset + cdSize) {
      throw new Error('ZIP 파일 헤더가 손상되었습니다.');
    }
    const sig = view.getUint32(cursor, true);
    if (sig !== 0x02014b50) {
      throw new Error('ZIP 파일 엔트리 헤더가 올바르지 않습니다.');
    }

    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const expectedCrc32 = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const fileNameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const externalAttrs = view.getUint32(cursor + 38, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const nameStart = cursor + 46;
    const nameEnd = nameStart + fileNameLen;
    cursor = nameEnd + extraLen + commentLen;
    if (cursor > cdOffset + cdSize) {
      throw new Error('ZIP 파일 항목 길이가 올바르지 않습니다.');
    }

    const rawEntryName = decodeZipEntryName(
      bytes.subarray(nameStart, nameEnd),
      (flags & 0x0800) !== 0
    );

    const normalizedPath = rawEntryName.replace(/\\/g, '/').replace(/^\/+/, '');
    const isDirectory =
      rawEntryName.endsWith('/') ||
      rawEntryName.endsWith('\\') ||
      (externalAttrs & 0x10) !== 0;

    if (isDirectory || !normalizedPath) {
      continue;
    }

    if (normalizedPath.includes('\0')) {
      skippedInvalidCount++;
      continue;
    }

    const segments = normalizedPath.split('/').filter((s) => s.length > 0 && s !== '.');
    if (segments.length === 0 || segments.some((s) => s === '..')) {
      skippedInvalidCount++;
      continue;
    }

    const fileName = segments[segments.length - 1];
    if (isIgnoredSystemEntry(segments, fileName)) {
      continue;
    }

    const isPngFile = /\.png$/i.test(fileName);
    const isWebpFile = /\.webp$/i.test(fileName);
    if (!isPngFile && !isWebpFile) {
      skippedUnsupportedCount++;
      continue;
    }

    // Encrypted entry or unsupported compression method
    if ((flags & 0x0001) !== 0 || (method !== 0 && method !== 8)) {
      skippedUnsupportedCount++;
      continue;
    }

    if (
      uncompressedSize > MAX_ICON_FILE_BYTES ||
      totalUncompressedBytes + uncompressedSize > MAX_TOTAL_UNCOMPRESSED_BYTES
    ) {
      skippedInvalidCount++;
      continue;
    }

    if (localHeaderOffset + 30 > cdOffset) {
      skippedInvalidCount++;
      continue;
    }
    const localSig = view.getUint32(localHeaderOffset, true);
    if (localSig !== 0x04034b50) {
      skippedInvalidCount++;
      continue;
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > cdOffset) {
      skippedInvalidCount++;
      continue;
    }

    const compressedSlice = bytes.subarray(dataStart, dataEnd);
    let fileBytes: Uint8Array;
    try {
      if (method === 0) {
        fileBytes = compressedSlice.slice();
      } else {
        fileBytes = await inflateDeflateRaw(compressedSlice);
      }
    } catch {
      skippedInvalidCount++;
      continue;
    }

    if (fileBytes.byteLength > MAX_ICON_FILE_BYTES || computeCrc32(fileBytes) !== expectedCrc32) {
      skippedInvalidCount++;
      continue;
    }

    if (isPngFile ? !isValidPngBytes(fileBytes) : !isValidWebpBytes(fileBytes)) {
      skippedInvalidCount++;
      continue;
    }

    totalUncompressedBytes += fileBytes.byteLength;

    const rawThemeName =
      segments.length >= 2
        ? segments[segments.length - 2].trim()
        : deriveFallbackThemeName(zipFileName);
    const themeName = (rawThemeName || deriveFallbackThemeName(zipFileName)).slice(0, 64);

    const match = matchMacroSlotFromFilename(fileName);
    const iconEntry: ExtractedZipIconFile = {
      fileName,
      baseName: stripIconExtension(fileName),
      format: isPngFile ? 'png' : 'webp',
      bytes: fileBytes,
      matchedSlotIndex: match.matchedSlotIndex,
      matchedIconId: match.matchedIconId,
    };

    const existingList = themeMap.get(themeName) || [];
    existingList.push(iconEntry);
    themeMap.set(themeName, existingList);
    if (isPngFile) {
      totalPngCount++;
    } else {
      totalWebpCount++;
    }
  }

  const totalIconCount = totalPngCount + totalWebpCount;
  if (totalIconCount === 0) {
    throw new Error(
      'ZIP 파일에서 등록 가능한 PNG/WebP 아이콘을 찾지 못했습니다. 폴더 내부에 유효한 .png 또는 .webp 파일이 있는지 확인해 주세요.'
    );
  }

  const themes: ExtractedZipThemeFolder[] = Array.from(themeMap.entries()).map(
    ([themeName, icons]) => ({
      themeName,
      icons: [...icons].sort((a, b) => {
        const aSlot = a.matchedSlotIndex ?? 999;
        const bSlot = b.matchedSlotIndex ?? 999;
        if (aSlot !== bSlot) return aSlot - bSlot;
        return a.fileName.localeCompare(b.fileName, 'ko');
      }),
    })
  );

  return {
    themes,
    totalPngCount,
    totalWebpCount,
    totalIconCount,
    skippedUnsupportedCount,
    skippedInvalidCount,
  };
}
