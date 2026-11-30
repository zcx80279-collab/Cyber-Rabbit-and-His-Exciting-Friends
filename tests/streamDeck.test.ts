import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {activateStreamDeckPage, addCustomPage, createDefaultStreamDeckState, deleteCustomPage, executeMacroActions, getActiveInternalPage, getActiveInternalPageIndex, getCustomPageInternalPages, loadStreamDeckState, MAX_CUSTOM_PAGES, MAX_INTERNAL_PAGES, MIN_CUSTOM_PAGES, MIN_INTERNAL_PAGES, resizeInternalPagesForCustomPage, resizeStreamDeckPages, saveStreamDeckState, setCustomPageInternalIndex, STREAM_DECK_STORAGE_KEY, updateCustomPageButton, validateMacroAction, type MacroActionItem} from '../src/utils/streamDeckState';
import {getSlotContentBox, STREAM_DECK_OFFICIAL_LAYOUTS, STREAM_DECK_THEME_LAYOUTS, STREAM_DECK_WINDOW_CONTROL_LAYOUTS} from '../src/utils/streamDeckLayouts';
const {createDesktopStreamDeck} = createRequire(import.meta.url)('../desktop/streamDeck.cjs');

const action = (type: MacroActionItem['type'], config: Record<string,string>): MacroActionItem => ({id:type,type,label:type,summary:'',config});

test('macro actions execute in order and honor existing saved delay format', async () => {
  const calls: string[] = [];
  const prior = (globalThis as any).window;
  (globalThis as any).window = {cyberRabbitDesktop:{platform:'win32',streamDeck:{execute:async (item: MacroActionItem) => {calls.push(item.config.url); return true;}}}};
  try {
    const start = Date.now();
    await executeMacroActions([action('website',{url:'https://example.com/one'}),action('delay',{duration:'30ms'}),action('website',{url:'https://example.com/two'})]);
    assert.deepEqual(calls,['https://example.com/one','https://example.com/two']);
    assert.ok(Date.now()-start >= 25);
  } finally { (globalThis as any).window = prior; }
});

test('invalid config and missing desktop bridge fail without false success', async () => {
  assert.match(validateMacroAction(action('system',{command:'set-volume',volume:'101'}))!, /음량/);
  assert.match(validateMacroAction(action('delay',{duration:'-1',unit:'s'}))!, /대기/);
  const prior = (globalThis as any).window;
  (globalThis as any).window = {};
  try { await assert.rejects(executeMacroActions([action('mouse',{action:'left'})]), /Windows 데스크톱/); }
  finally { (globalThis as any).window = prior; }
});

test('desktop IPC rejects unauthorized calls and opens only valid website URLs', async () => {
  const handlers = new Map<string,(event: object, payload: unknown) => Promise<any>>();
  const opened: string[] = [];
  createDesktopStreamDeck({ipcMain:{handle:(name:string,handler:any)=>handlers.set(name,handler)},shell:{openExternal:async (url:string)=>opened.push(url)},dialog:{},getWindow:()=>({}),isAuthorized:(event: any)=>event.allowed,platform:'win32'});
  const execute = handlers.get('magicrabbit-deck-execute')!;
  assert.equal((await execute({allowed:false},action('website',{url:'https://example.com'}))).ok,false);
  assert.equal((await execute({allowed:true},action('website',{url:'file:///C:/secret'}))).ok,false);
  assert.equal((await execute({allowed:true},action('website',{url:'https://example.com/'}))).ok,true);
  assert.deepEqual(opened,['https://example.com/']);
});

test('button actions, order, and settings survive a fresh load', () => {
  const prior = (globalThis as any).localStorage;
  const values = new Map<string,string>();
  (globalThis as any).localStorage = {getItem:(key:string)=>values.get(key) ?? null,setItem:(key:string,value:string)=>values.set(key,value)};
  try {
    const state = createDefaultStreamDeckState();
    state.pages[0].buttons[0].macros = [action('delay',{duration:'20',unit:'ms'}),action('website',{url:'https://example.com'})];
    state.settings.brightness = 60;
    saveStreamDeckState(state);
    assert.ok(values.has(STREAM_DECK_STORAGE_KEY));
    const restored = loadStreamDeckState();
    assert.deepEqual(restored.pages[0].buttons[0].macros.map(item=>item.type),['delay','website']);
    assert.equal(restored.settings.brightness,60);
    assert.equal(restored.pages[1]?.custom?.themeOverride, 'theme2');
    assert.deepEqual(
      restored.pages[1]?.buttons.map((b) => b.name),
      restored.pages[0]?.buttons.map((b) => b.name),
    );
  } finally { (globalThis as any).localStorage = prior; }
});

test('official custom page 2 and 3 layouts are registered and loadable on pages 2 and 3', () => {
  const official2 = STREAM_DECK_OFFICIAL_LAYOUTS['custom-page-2'];
  const official3 = STREAM_DECK_OFFICIAL_LAYOUTS['custom-page-3'];
  assert.equal(official2.themeId, 'theme2');
  assert.equal(official2.pageNumber, 2);
  assert.equal(official3.themeId, 'theme3');
  assert.equal(official3.pageNumber, 3);
  const prior = (globalThis as any).localStorage;
  const values = new Map<string,string>();
  (globalThis as any).localStorage = {getItem:(key:string)=>values.get(key) ?? null,setItem:(key:string,value:string)=>values.set(key,value)};
  try {
    const activated2 = activateStreamDeckPage(1, true);
    assert.equal(activated2.activePageIndex, 1);
    assert.equal(activated2.pages[1]?.custom?.themeOverride, 'theme2');
    const activated3 = activateStreamDeckPage(2, true);
    assert.equal(activated3.activePageIndex, 2);
    assert.equal(activated3.pages[2]?.custom?.themeOverride, 'theme3');
    assert.deepEqual(
      activated3.pages[2]?.buttons.map((b) => b.name),
      activated3.pages[0]?.buttons.map((b) => b.name),
    );
  } finally { (globalThis as any).localStorage = prior; }
});

test('window control layouts across all 3 themes stay ordered and inside viewport bounds', () => {
  for (const themeId of ['theme1', 'theme2', 'theme3'] as const) {
    const controls = STREAM_DECK_WINDOW_CONTROL_LAYOUTS[themeId];
    for (const box of [controls.minimize, controls.maximize, controls.close]) {
      assert.ok(box.x >= 0 && box.x + box.w <= 100);
      assert.ok(box.y >= 0 && box.y + box.h <= 100);
      assert.ok(box.w > 0 && box.h > 0);
    }
    assert.ok(controls.minimize.x + controls.minimize.w <= controls.maximize.x);
    assert.ok(controls.maximize.x + controls.maximize.w <= controls.close.x);
  }
});

test('custom pages (max 3) and independent per-page internal macro pages are decoupled', () => {
  const prior = (globalThis as any).localStorage;
  const values = new Map<string,string>();
  (globalThis as any).localStorage = {getItem:(key:string)=>values.get(key) ?? null,setItem:(key:string,value:string)=>values.set(key,value)};
  try {
    const base = createDefaultStreamDeckState();
    assert.equal(base.pages.length, MAX_CUSTOM_PAGES);

    // Custom page count stays capped between MIN_CUSTOM_PAGES (1) and MAX_CUSTOM_PAGES (3)
    assert.equal(addCustomPage(base.pages).length, MAX_CUSTOM_PAGES);
    assert.equal(resizeStreamDeckPages(base.pages, 99).length, MAX_CUSTOM_PAGES);
    assert.equal(resizeStreamDeckPages(base.pages, 0).length, MIN_CUSTOM_PAGES);

    // Configure independent internal macro pages for custom page 0 (4 pages) and custom page 1 (2 pages)
    let page0 = resizeInternalPagesForCustomPage(base.pages[0], 4);
    page0 = setCustomPageInternalIndex(page0, 2);
    page0 = updateCustomPageButton(page0, 0, (b) => ({ ...b, name: 'P1_INNER3' }), 2);

    let page1 = resizeInternalPagesForCustomPage(base.pages[1], 2);
    page1 = setCustomPageInternalIndex(page1, 1);
    page1 = updateCustomPageButton(page1, 1, (b) => ({ ...b, name: 'P2_INNER2' }), 1);

    const twoPages = deleteCustomPage([page0, page1, base.pages[2]], 2);
    assert.equal(twoPages.length, 2);
    // Deleting custom page 3 leaves page 1 and page 2 internal pages completely intact
    assert.equal(getCustomPageInternalPages(twoPages[0]).length, 4);
    assert.equal(getActiveInternalPageIndex(twoPages[0]), 2);
    assert.equal(getActiveInternalPage(twoPages[0]).buttons[0].name, 'P1_INNER3');
    assert.equal(getCustomPageInternalPages(twoPages[1]).length, 2);
    assert.equal(getActiveInternalPageIndex(twoPages[1]), 1);
    assert.equal(getActiveInternalPage(twoPages[1]).buttons[1].name, 'P2_INNER2');

    // Adding a custom page back leaves existing custom pages' internal page counts untouched
    const threePages = addCustomPage(twoPages);
    assert.equal(threePages.length, 3);
    assert.equal(getCustomPageInternalPages(threePages[0]).length, 4);
    assert.equal(getCustomPageInternalPages(threePages[1]).length, 2);
    assert.equal(getCustomPageInternalPages(threePages[2]).length, 1);

    saveStreamDeckState({ ...base, pages: twoPages, activePageIndex: 0 });
    const reloaded = loadStreamDeckState();
    assert.equal(reloaded.pages.length, 2);
    assert.equal(getCustomPageInternalPages(reloaded.pages[0]).length, 4);
    assert.equal(getActiveInternalPage(reloaded.pages[0]).buttons[0].name, 'P1_INNER3');
    assert.equal(getCustomPageInternalPages(reloaded.pages[1]).length, 2);
    assert.equal(getActiveInternalPage(reloaded.pages[1]).buttons[1].name, 'P2_INNER2');

    // Internal page bounds clamp strictly to 1..10
    assert.equal(getCustomPageInternalPages(resizeInternalPagesForCustomPage(page0, 0)).length, MIN_INTERNAL_PAGES);
    assert.equal(getCustomPageInternalPages(resizeInternalPagesForCustomPage(page0, 99)).length, MAX_INTERNAL_PAGES);
  } finally { (globalThis as any).localStorage = prior; }
});

test('folder contentBox bounds stay within each folder frame and autoFitIconSize persists', () => {
  for (const themeId of ['theme1', 'theme2', 'theme3'] as const) {
    for (const slotLayout of STREAM_DECK_THEME_LAYOUTS[themeId]) {
      const box = getSlotContentBox(themeId, slotLayout.slot);
      assert.ok(box.x >= 0 && box.x + box.w <= 100);
      assert.ok(box.y >= 0 && box.y + box.h <= 100);
      assert.ok(box.w >= 70 && box.h >= 70);
    }
  }
  assert.ok(getSlotContentBox('theme2', 'browser').y >= 16);
  assert.equal(getSlotContentBox('theme1', 'power').x, 12);

  const prior = (globalThis as any).localStorage;
  const values = new Map<string, string>();
  (globalThis as any).localStorage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v) };
  try {
    const state = createDefaultStreamDeckState();
    state.pages[0].custom = { ...state.pages[0].custom, autoFitIconSize: false };
    saveStreamDeckState(state);
    const reloaded = loadStreamDeckState();
    assert.equal(reloaded.pages[0].custom?.autoFitIconSize, false);
  } finally { (globalThis as any).localStorage = prior; }
});

