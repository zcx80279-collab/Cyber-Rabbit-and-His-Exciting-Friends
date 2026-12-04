import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createRequire } from 'node:module';
import { deflateRawSync } from 'node:zlib';
import sharp from 'sharp';

import {
  isValidPngBytes,
  isValidWebpBytes,
  matchMacroSlotFromFilename,
  parseStreamDeckIconZip,
} from '../src/utils/streamDeckIconZip';
import {
  convertPngBytesToWebp,
  setPngToWebpConverterForTesting,
} from '../src/utils/streamDeckImageConvert';
import {
  applyIconThemeToPage,
  base64ToUint8Array,
  clearIconThemeFromPage,
  deleteIconTheme,
  importZipIconPackage,
  loadIconThemes,
  registerStreamDeckIconFile,
  renameIconTheme,
  STREAM_DECK_ICON_THEMES_STORAGE_KEY,
} from '../src/utils/streamDeckIconLibrary';
import {
  createDefaultStreamDeckState,
  saveStreamDeckState,
  STREAM_DECK_STORAGE_KEY,
  type MacroActionItem,
} from '../src/utils/streamDeckState';
import { collectAllActiveMediaRefs } from '../src/utils/storageCleaner';

const { createDesktopStreamDeck } = createRequire(import.meta.url)('../desktop/streamDeck.cjs');

// Minimal valid 1x1 PNG bytes (with PNG signature + IHDR + IDAT + IEND)
const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

let VALID_WEBP_BYTES: Uint8Array;

before(async () => {
  setPngToWebpConverterForTesting(async (pngBytes, quality) => {
    const out = await sharp(Buffer.from(pngBytes))
      .webp({ quality: Math.round(quality * 100) })
      .toBuffer();
    return new Uint8Array(out);
  });
  VALID_WEBP_BYTES = await convertPngBytesToWebp(VALID_PNG_BYTES);
});

after(() => {
  setPngToWebpConverterForTesting(null);
});

function crc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k++) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipTestEntry {
  name: string;
  data: Uint8Array;
  method?: 0 | 8;
  flags?: number;
}

function buildZipBuffer(entries: ZipTestEntry[]): Uint8Array {
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = new TextEncoder().encode(entry.name);
    const method = entry.method ?? 8;
    const flags = entry.flags ?? 0x0800; // UTF-8 bit
    const rawData = entry.data;
    const compressed =
      method === 8 ? new Uint8Array(deflateRawSync(rawData)) : rawData;
    const crc = crc32(rawData);

    const local = new Uint8Array(30 + nameBytes.length + compressed.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, flags, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, compressed.length, true);
    lv.setUint32(22, rawData.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(compressed, 30 + nameBytes.length);
    localParts.push(local);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, flags, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, compressed.length, true);
    cv.setUint32(24, rawData.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    cdParts.push(cd);

    offset += local.length;
  }

  const cdSize = cdParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const totalSize = offset + cdSize + eocd.length;
  const out = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of cdParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(eocd, pos);
  return out;
}

function withMockLocalStorage<T>(fn: (store: Map<string, string>) => Promise<T> | T): Promise<T> {
  const priorLocal = (globalThis as any).localStorage;
  const priorWindow = (globalThis as any).window;
  const values = new Map<string, string>();
  (globalThis as any).localStorage = {
    get length() {
      return values.size;
    },
    key: (i: number) => Array.from(values.keys())[i] ?? null,
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => values.set(k, v),
    removeItem: (k: string) => values.delete(k),
  };
  (globalThis as any).window = {
    dispatchEvent: () => true,
  };
  return Promise.resolve(fn(values)).finally(() => {
    (globalThis as any).localStorage = priorLocal;
    (globalThis as any).window = priorWindow;
  });
}

test('filename macro slot auto-matching supports English, Korean, numeric prefixes, slot numbers, PNG and WebP', () => {
  assert.equal(matchMacroSlotFromFilename('browser.png').matchedSlotIndex, 0);
  assert.equal(matchMacroSlotFromFilename('browser.webp').matchedSlotIndex, 0);
  assert.equal(matchMacroSlotFromFilename('03_3d.png').matchedSlotIndex, 2);
  assert.equal(matchMacroSlotFromFilename('설정.png').matchedSlotIndex, 4);
  assert.equal(matchMacroSlotFromFilename('설정.webp').matchedSlotIndex, 4);
  assert.equal(matchMacroSlotFromFilename('slot15.png').matchedSlotIndex, 14);
  assert.equal(matchMacroSlotFromFilename('06-오디오.webp').matchedSlotIndex, 5);
  assert.equal(matchMacroSlotFromFilename('custom_rabbit_badge.png').matchedSlotIndex, undefined);
});

test('registerStreamDeckIconFile auto-converts PNG files to WebP and preserves direct WebP uploads', async () => {
  const pngFile = {
    name: 'my_browser.png',
    type: 'image/png',
    size: VALID_PNG_BYTES.byteLength,
    arrayBuffer: async () => VALID_PNG_BYTES.slice().buffer,
  };
  const registeredPng = await registerStreamDeckIconFile(pngFile);
  assert.equal(registeredPng.convertedFromPng, true);
  assert.equal(registeredPng.mimeType, 'image/webp');
  assert.equal(registeredPng.fileName, 'my_browser.webp');
  assert.ok(registeredPng.imageRef.startsWith('data:image/webp;base64,'));
  const decodedWebp = base64ToUint8Array(
    registeredPng.imageRef.slice('data:image/webp;base64,'.length)
  );
  assert.equal(isValidWebpBytes(decodedWebp), true);

  const webpFile = {
    name: 'direct_icon.webp',
    type: 'image/webp',
    size: VALID_WEBP_BYTES.byteLength,
    arrayBuffer: async () => VALID_WEBP_BYTES.slice().buffer,
  };
  const registeredWebp = await registerStreamDeckIconFile(webpFile);
  assert.equal(registeredWebp.convertedFromPng, false);
  assert.equal(registeredWebp.mimeType, 'image/webp');
  assert.equal(registeredWebp.fileName, 'direct_icon.webp');
  assert.ok(registeredWebp.imageRef.startsWith('data:image/webp;base64,'));

  const fakePngBytes = new TextEncoder().encode('not-a-valid-png');
  await assert.rejects(
    registerStreamDeckIconFile({
      name: 'broken.png',
      type: 'image/png',
      size: fakePngBytes.byteLength,
      arrayBuffer: async () => fakePngBytes.slice().buffer,
    }),
    /유효한 PNG/
  );
});

test('parseStreamDeckIconZip groups folders into independent themes, supports PNG and WebP, and filters invalid files', async () => {
  assert.equal(isValidPngBytes(VALID_PNG_BYTES), true);
  assert.equal(isValidPngBytes(new TextEncoder().encode('not-a-png')), false);
  assert.equal(isValidWebpBytes(VALID_WEBP_BYTES), true);
  assert.equal(isValidWebpBytes(VALID_PNG_BYTES), false);

  const zipBytes = buildZipBuffer([
    { name: 'CyberNeon/browser.png', data: VALID_PNG_BYTES, method: 8 },
    { name: 'CyberNeon/05_setting.webp', data: VALID_WEBP_BYTES, method: 0 },
    { name: '네온 토끼 팩/설정.png', data: VALID_PNG_BYTES, method: 8 },
    { name: '네온 토끼 팩/custom_icon.png', data: VALID_PNG_BYTES, method: 8 },
    { name: '__MACOSX/CyberNeon/._browser.png', data: VALID_PNG_BYTES, method: 0 },
    { name: 'CyberNeon/readme.txt', data: new TextEncoder().encode('hello'), method: 8 },
    { name: 'CyberNeon/fake.png', data: new TextEncoder().encode('not actually a png header'), method: 0 },
    { name: 'CyberNeon/fake.webp', data: new TextEncoder().encode('not actually a webp header'), method: 0 },
    { name: '../traversal/evil.png', data: VALID_PNG_BYTES, method: 0 },
  ]);

  const parsed = await parseStreamDeckIconZip(zipBytes, 'pack.zip');
  assert.equal(parsed.themes.length, 2);
  assert.equal(parsed.totalPngCount, 3);
  assert.equal(parsed.totalWebpCount, 1);
  assert.equal(parsed.totalIconCount, 4);
  assert.equal(parsed.skippedUnsupportedCount, 1); // readme.txt
  assert.equal(parsed.skippedInvalidCount, 3); // fake.png + fake.webp + ../traversal/evil.png

  const cyber = parsed.themes.find((t) => t.themeName === 'CyberNeon')!;
  assert.ok(cyber);
  assert.equal(cyber.icons.length, 2);
  assert.equal(cyber.icons[0].matchedSlotIndex, 0);
  assert.equal(cyber.icons[0].format, 'png');
  assert.equal(cyber.icons[1].matchedSlotIndex, 4);
  assert.equal(cyber.icons[1].format, 'webp');

  const korean = parsed.themes.find((t) => t.themeName === '네온 토끼 팩')!;
  assert.ok(korean);
  assert.equal(korean.icons.length, 2);
  assert.equal(korean.icons.some((i) => i.matchedSlotIndex === 4), true);
  assert.equal(korean.icons.some((i) => i.fileName === 'custom_icon.png' && i.matchedSlotIndex === undefined), true);
});

test('parseStreamDeckIconZip safely rejects corrupted or empty ZIP files', async () => {
  await assert.rejects(parseStreamDeckIconZip(new Uint8Array(0), 'empty.zip'), /빈 파일/);
  await assert.rejects(
    parseStreamDeckIconZip(new TextEncoder().encode('corrupted bytes 12345678901234567890'), 'bad.zip'),
    /올바른 ZIP 파일이 아닙니다/
  );
  const noPngZip = buildZipBuffer([
    { name: 'OnlyText/notes.txt', data: new TextEncoder().encode('text only'), method: 8 },
  ]);
  await assert.rejects(parseStreamDeckIconZip(noPngZip, 'nopng.zip'), /PNG\/WebP 아이콘을 찾지 못했습니다/);
});

test('theme import handles duplicates (ask, overwrite, rename, skip), rename, delete, and page preset application without altering macros', async () => {
  await withMockLocalStorage(async (store) => {
    const zipBytes = buildZipBuffer([
      { name: 'RetroPack/browser.png', data: VALID_PNG_BYTES, method: 8 },
      { name: 'RetroPack/game.webp', data: VALID_WEBP_BYTES, method: 8 },
    ]);
    const parsed = await parseStreamDeckIconZip(zipBytes, 'retro.zip');

    // Initial import auto-converts PNG -> WebP and keeps WebP as WebP
    const first = await importZipIconPackage(parsed, 'ask');
    assert.equal(first.status, 'imported');
    assert.equal(first.themes.length, 1);
    assert.equal(first.themes[0].name, 'RetroPack');
    assert.equal(first.totalIconsStored, 2);
    assert.equal(first.convertedPngToWebpCount, 1);
    assert.equal(first.failedConversionCount, 0);
    assert.equal(first.themes[0].icons[0].fileName, 'browser.webp');
    assert.equal(first.themes[0].icons[0].baseName, 'browser');
    assert.equal(first.themes[0].icons[1].fileName, 'game.webp');
    assert.ok(store.has(STREAM_DECK_ICON_THEMES_STORAGE_KEY));

    // Duplicate check returns conflict when policy is 'ask'
    const conflict = await importZipIconPackage(parsed, 'ask');
    assert.equal(conflict.status, 'conflict');
    assert.deepEqual(conflict.conflictingNames, ['RetroPack']);

    // Overwrite replaces existing theme keeping count 1
    const overwritten = await importZipIconPackage(parsed, 'overwrite');
    assert.equal(overwritten.status, 'imported');
    assert.equal(overwritten.overwrittenCount, 1);
    assert.equal(overwritten.themes.length, 1);

    // Rename appends suffix and preserves both
    const renamedImport = await importZipIconPackage(parsed, 'rename');
    assert.equal(renamedImport.status, 'imported');
    assert.equal(renamedImport.renamedCount, 1);
    assert.equal(renamedImport.themes.length, 2);
    assert.equal(renamedImport.themes[1].name, 'RetroPack (2)');

    // Rename theme explicitly
    const renamedThemes = renameIconTheme(renamedImport.themes[1].id, 'My Arcade Pack');
    assert.equal(renamedThemes[1].name, 'My Arcade Pack');
    assert.throws(() => renameIconTheme(renamedThemes[1].id, 'RetroPack'), /이미 존재/);

    // Apply theme preset to page while keeping macros, name, themeOverride, and background intact
    const state = createDefaultStreamDeckState();
    const customMacro: MacroActionItem = {
      id: 'm1',
      type: 'website',
      label: '웹 열기',
      summary: 'https://example.com',
      config: { url: 'https://example.com' },
    };
    state.pages[0].name = 'MAIN DECK';
    state.pages[0].buttons[0].macros = [customMacro];
    state.pages[0].internalPages![0].buttons[0].macros = [customMacro];
    state.pages[0].custom = {
      ...state.pages[0].custom,
      themeOverride: 'theme2',
      customBgDataUrl: 'data:image/png;base64,BGDATA',
    };

    const applied = applyIconThemeToPage(state.pages[0], renamedThemes[0]);
    assert.equal(applied.matchedButtonCount, 2);
    assert.equal(applied.page.custom?.iconThemeId, renamedThemes[0].id);
    assert.equal(applied.page.custom?.themeOverride, 'theme2');
    assert.equal(applied.page.custom?.customBgDataUrl, 'data:image/png;base64,BGDATA');
    assert.equal(applied.page.name, 'MAIN DECK');
    assert.equal(applied.page.buttons[0].macros[0].id, 'm1');
    assert.ok(applied.page.buttons[0].customIconDataUrl?.startsWith('data:image/webp;base64,'));
    assert.ok(applied.page.buttons[6].customIconDataUrl?.startsWith('data:image/webp;base64,'));
    const decodedBtn0 = base64ToUint8Array(
      applied.page.buttons[0].customIconDataUrl!.slice('data:image/webp;base64,'.length)
    );
    assert.equal(isValidWebpBytes(decodedBtn0), true);

    // Persist and verify reload
    state.pages[0] = applied.page;
    saveStreamDeckState(state);
    const reloadedThemes = loadIconThemes();
    assert.equal(reloadedThemes.length, 2);

    // Delete applied theme clears page.custom.iconThemeId & orphan icons
    const deleted = await deleteIconTheme(renamedThemes[0].id, state);
    assert.equal(deleted.themes.length, 1);
    assert.equal(deleted.nextDeckState?.pages[0].custom?.iconThemeId, undefined);
    assert.equal(deleted.nextDeckState?.pages[0].buttons[0].customIconDataUrl, undefined);
    assert.equal(deleted.nextDeckState?.pages[0].buttons[0].macros[0].id, 'm1');

    // Clear theme helper resets custom icons
    const pageWithManualIcon = {
      ...deleted.nextDeckState!.pages[0],
      buttons: deleted.nextDeckState!.pages[0].buttons.map((b, idx) =>
        idx === 0 ? { ...b, customIconDataUrl: 'data:image/png;base64,TEST' } : b
      ),
      internalPages: deleted.nextDeckState!.pages[0].internalPages?.map((ip, ipIdx) =>
        ipIdx === 0
          ? {
              ...ip,
              buttons: ip.buttons.map((b, idx) =>
                idx === 0 ? { ...b, customIconDataUrl: 'data:image/png;base64,TEST' } : b
              ),
            }
          : ip
      ),
    };
    const cleared = clearIconThemeFromPage(pageWithManualIcon);
    assert.equal(cleared.buttons[0].customIconDataUrl, undefined);
  });
});

test('desktop IPC magicrabbit-deck-pick-zip validates authorization and reads valid ZIP files', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-zip-test-'));
  const zipPath = path.join(tmpDir, 'icons.zip');
  const zipBytes = buildZipBuffer([
    { name: 'WinTheme/browser.png', data: VALID_PNG_BYTES, method: 8 },
  ]);
  fs.writeFileSync(zipPath, zipBytes);

  try {
    const handlers = new Map<string, (event: object, payload?: unknown) => Promise<any>>();
    let canceled = false;
    createDesktopStreamDeck({
      ipcMain: {
        handle: (name: string, handler: any) => handlers.set(name, handler),
      },
      shell: {},
      dialog: {
        showOpenDialog: async () =>
          canceled ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [zipPath] },
      },
      getWindow: () => ({}),
      isAuthorized: (event: any) => event.allowed,
      platform: 'win32',
    });

    const pickZip = handlers.get('magicrabbit-deck-pick-zip')!;
    assert.ok(pickZip);

    // Unauthorized call rejected
    assert.equal((await pickZip({ allowed: false })).ok, false);

    // Canceled dialog returns ok: true, value: null
    canceled = true;
    const cancelRes = await pickZip({ allowed: true });
    assert.equal(cancelRes.ok, true);
    assert.equal(cancelRes.value, null);

    // Valid selection returns fileName & base64
    canceled = false;
    const okRes = await pickZip({ allowed: true });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.value.fileName, 'icons.zip');
    const decoded = Uint8Array.from(Buffer.from(okRes.value.base64, 'base64'));
    const parsed = await parseStreamDeckIconZip(decoded, okRes.value.fileName);
    assert.equal(parsed.themes[0].themeName, 'WinTheme');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('collectAllActiveMediaRefs preserves Stream Deck button and theme IDB icon refs', async () => {
  await withMockLocalStorage(async (store) => {
    const state = createDefaultStreamDeckState();
    state.pages[0].buttons[0].customIconDataUrl = 'idb://sd_icon_button_ref';
    state.pages[0].internalPages![0].buttons[0].customIconDataUrl = 'idb://sd_icon_button_ref';
    store.set(STREAM_DECK_STORAGE_KEY, JSON.stringify(state));
    store.set(
      STREAM_DECK_ICON_THEMES_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'theme-1',
          name: 'Test',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          icons: [
            {
              id: 'ic-1',
              fileName: 'browser.png',
              baseName: 'browser',
              imageRef: 'idb://sd_icon_theme_ref',
            },
          ],
        },
      ])
    );

    const activeRefs = await collectAllActiveMediaRefs();
    assert.equal(activeRefs.has('idb://sd_icon_button_ref'), true);
    assert.equal(activeRefs.has('idb://sd_icon_theme_ref'), true);
  });
});
