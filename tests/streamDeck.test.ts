import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {createDefaultStreamDeckState, executeMacroActions, loadStreamDeckState, saveStreamDeckState, STREAM_DECK_STORAGE_KEY, validateMacroAction, type MacroActionItem} from '../src/utils/streamDeckState';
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
  } finally { (globalThis as any).localStorage = prior; }
});
