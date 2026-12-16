import assert from 'node:assert/strict';
import test from 'node:test';

import { __setStoreForTest, loadSettings, saveSettings } from '../src/modules/community/communityStore.ts';
import { DEFAULT_COMMON_GUIDELINE, END_TAG, LEGACY_COMMON_GUIDELINES } from '../src/modules/community/defaults.ts';
import { MEETING_END_COMMAND } from '../src/modules/community/useCommunity.ts';

function memStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

test('회의 종료 명령어 이름', () => {
  assert.equal(MEETING_END_COMMAND, '/회의종료');
});

test('새 기본 지침은 AI가 스스로 끝내지 말라고 하고, [END] 안내는 없다', () => {
  assert.ok(!DEFAULT_COMMON_GUIDELINE.includes(END_TAG));
  assert.match(DEFAULT_COMMON_GUIDELINE, /스스로 끝내거나/);
});

test('예전 기본 지침이 그대로 저장돼 있으면 새 기본값으로 바뀌고, 직접 고친 지침은 건드리지 않는다', () => {
  __setStoreForTest(memStore());
  try {
    const base = loadSettings();
    saveSettings({ ...base, commonGuideline: LEGACY_COMMON_GUIDELINES[0] });
    assert.equal(loadSettings().commonGuideline, DEFAULT_COMMON_GUIDELINE);
    saveSettings({ ...base, commonGuideline: '내가 직접 쓴 지침' });
    assert.equal(loadSettings().commonGuideline, '내가 직접 쓴 지침');
  } finally {
    __setStoreForTest(null);
  }
});
