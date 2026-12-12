export interface DiaryBookmark {
  id: string;
  title: string;
  url: string;
}

export const BOOKMARKS_KEY = 'cyber-rabbit-diary-bookmarks-v1';

export const DEFAULT_BOOKMARKS: DiaryBookmark[] = [
  { id: 'notion', title: '노션', url: 'https://www.notion.so/' },
];

export function normalizeBookmarkUrl(raw: string): string | null {
  const text = String(raw || '').trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export function parseBookmarks(raw: string | null): DiaryBookmark[] {
  if (raw === null) return DEFAULT_BOOKMARKS;
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return DEFAULT_BOOKMARKS;
    const seen = new Set<string>();
    const result: DiaryBookmark[] = [];
    for (const item of list) {
      const url = normalizeBookmarkUrl(item?.url);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      result.push({
        id: String(item?.id || url),
        title: String(item?.title || '').trim().slice(0, 40) || new URL(url).hostname,
        url,
      });
    }
    return result;
  } catch {
    return DEFAULT_BOOKMARKS;
  }
}

export function isBookmarked(list: DiaryBookmark[], rawUrl: string): boolean {
  const url = normalizeBookmarkUrl(rawUrl);
  if (!url) return false;
  return list.some((item) => item.url === url);
}

export function addBookmark(list: DiaryBookmark[], title: string, rawUrl: string): DiaryBookmark[] {
  const url = normalizeBookmarkUrl(rawUrl);
  if (!url || list.some((item) => item.url === url)) return list;
  const label = String(title || '').trim().slice(0, 40) || new URL(url).hostname;
  return [...list, { id: `${Date.now().toString(36)}-${list.length}`, title: label, url }];
}

export function removeBookmark(list: DiaryBookmark[], id: string): DiaryBookmark[] {
  return list.filter((item) => item.id !== id);
}

export function removeBookmarkByUrl(list: DiaryBookmark[], rawUrl: string): DiaryBookmark[] {
  const url = normalizeBookmarkUrl(rawUrl);
  if (!url) return list;
  return list.filter((item) => item.url !== url);
}
