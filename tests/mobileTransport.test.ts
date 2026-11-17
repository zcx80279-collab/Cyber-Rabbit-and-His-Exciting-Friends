import test from 'node:test';
import assert from 'node:assert/strict';
import {createMobileFetch} from '../src/mobile/transport';
import {clearGeminiApiKey} from '../src/utils/geminiApiKeyStorage';

test('Android uses device API settings and calls Gemini without putting credentials in the model prompt', async () => {
  const storage = new Map<string, string>();
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const store = {getItem: (key: string) => storage.get(key) || null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key)};
  Object.defineProperty(globalThis, 'window', {configurable: true, value: {}});
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: store});
  let requested: any, receivedKey = '';
  const fetcher = createMobileFetch((async () => { throw new Error('Unexpected external request'); }) as typeof fetch, 'https://localhost', key => {
    receivedKey = key;
    return {models: {generateContent: async (params: any) => { requested = params; return {text: JSON.stringify({keywords: ['새 키워드']})}; }}};
  });
  try {
    const key = 'test-mobile-key-not-a-real-secret';
    const configured = await fetcher('/api/gemini/settings', {method: 'POST', body: JSON.stringify({apiKey: key})});
    assert.equal(configured.status, 200);
    assert.equal((await (await fetcher('/api/gemini/settings')).json()).configured, true);
    const result = await fetcher('/api/gemini/create', {method: 'POST', body: JSON.stringify({apiKey: key, action: 'keywords', count: 3})});
    assert.deepEqual((await result.json()).result.keywords, ['새 키워드']);
    assert.equal(receivedKey, key); assert.ok(!requested.contents.includes(key));
    assert.equal(requested.config.responseMimeType, 'application/json');
    await fetcher('/api/gemini/settings', {method: 'DELETE'});
    assert.equal((await (await fetcher('/api/gemini/settings')).json()).configured, false);
    assert.equal((await fetcher('/api/gemini/test', {method: 'POST', body: '{}'})).status, 400);
  } finally {
    clearGeminiApiKey();
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow); else delete (globalThis as any).window;
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage); else delete (globalThis as any).localStorage;
  }
});

test('Android transport preserves remote Drive requests and streams incremental AI text', async () => {
  let forwarded: unknown;
  const remote = new Response('remote response');
  const fetcher = createMobileFetch((async (input: unknown) => { forwarded = input; return remote; }) as typeof fetch, 'https://localhost', () => ({
    models: {generateContentStream: async function* () { yield {text: '첫 '}; yield {text: '응답'}; }},
  }));
  assert.equal(await fetcher('https://www.googleapis.com/drive/v3/files'), remote);
  assert.equal(forwarded, 'https://www.googleapis.com/drive/v3/files');
  const stream = await fetcher('/api/gemini/stream', {method: 'POST', body: JSON.stringify({apiKey: 'test-mobile-key-not-real', contents: 'hello'})});
  const text = await stream.text();
  assert.match(text, /첫 /); assert.match(text, /응답/); assert.match(text, /\[DONE\]/);
});
