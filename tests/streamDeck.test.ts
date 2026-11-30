import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {activateStreamDeckPage, createDefaultStreamDeckState, executeMacroActions, loadStreamDeckState, MAX_STREAM_DECK_PAGES, MIN_STREAM_DECK_PAGES, resizeStreamDeckPages, saveStreamDeckState, STREAM_DECK_STORAGE_KEY, validateMacroAction, type MacroActionItem} from '../src/utils/streamDeckState';
import {STREAM_DECK_OFFICIAL_LAYOUTS} from '../src/utils/streamDeckLayouts';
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

test('configurable pageCount resizes pages cleanly and persists across reloads', () => {
  const prior = (globalThis as any).localStorage;
  const values = new Map<string,string>();
  (globalThis as any).localStorage = {getItem:(key:string)=>values.get(key) ?? null,setItem:(key:string,value:string)=>values.set(key,value)};
  try {
    const base = createDefaultStreamDeckState();
    const expandedPages = resizeStreamDeckPages(base.pages, 6);
    assert.equal(expandedPages.length, 6);
    assert.equal(expandedPages[5].name, 'PAGE 6');
    saveStreamDeckState({
      ...base,
      pages: expandedPages,
      activePageIndex: 5,
      settings: { ...base.settings, pageCount: 6 },
    });
    const reloaded6 = loadStreamDeckState();
    assert.equal(reloaded6.pages.length, 6);
    assert.equal(reloaded6.settings.pageCount, 6);
    assert.equal(reloaded6.activePageIndex, 5);

    const shrunkPages = resizeStreamDeckPages(reloaded6.pages, 2);
    saveStreamDeckState({
      ...reloaded6,
      pages: shrunkPages,
      activePageIndex: 1,
      settings: { ...reloaded6.settings, pageCount: 2 },
    });
    const reloaded2 = loadStreamDeckState();
    assert.equal(reloaded2.pages.length, 2);
    assert.equal(reloaded2.settings.pageCount, 2);

    assert.equal(resizeStreamDeckPages(reloaded2.pages, 0).length, MIN_STREAM_DECK_PAGES);
    assert.equal(resizeStreamDeckPages(reloaded2.pages, 99).length, MAX_STREAM_DECK_PAGES);
  } finally { (globalThis as any).localStorage = prior; }
});



