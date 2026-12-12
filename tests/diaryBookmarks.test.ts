import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BOOKMARKS, addBookmark, normalizeBookmarkUrl, parseBookmarks, removeBookmark } from '../src/utils/diaryBookmarks.ts';

test('normalizeBookmarkUrl accepts only http(s) and adds https to bare hosts', () => {
  assert.equal(normalizeBookmarkUrl('github.com'), 'https://github.com/');
  assert.equal(normalizeBookmarkUrl('http://a.com/x'), 'http://a.com/x');
  assert.equal(normalizeBookmarkUrl('javascript:alert(1)'), null);
  assert.equal(normalizeBookmarkUrl('file:///c:/a'), null);
  assert.equal(normalizeBookmarkUrl('  '), null);
});

test('parseBookmarks falls back to defaults and drops bad or duplicate entries', () => {
  assert.deepEqual(parseBookmarks(null), DEFAULT_BOOKMARKS);
  assert.deepEqual(parseBookmarks('not json'), DEFAULT_BOOKMARKS);
  const list = parseBookmarks(JSON.stringify([
    { id: 'a', title: 'A', url: 'https://a.com' },
    { id: 'b', title: 'dup', url: 'https://a.com' },
    { id: 'c', title: 'bad', url: 'javascript:1' },
  ]));
  assert.equal(list.length, 1);
  assert.equal(list[0].title, 'A');
  assert.deepEqual(parseBookmarks('[]'), []);
});

test('addBookmark and removeBookmark', () => {
  let list = addBookmark([], '', 'github.com');
  assert.equal(list[0].title, 'github.com');
  assert.equal(addBookmark(list, 'x', 'https://github.com/'), list);
  assert.equal(addBookmark(list, 'x', 'javascript:1'), list);
  assert.deepEqual(removeBookmark(list, list[0].id), []);
});
