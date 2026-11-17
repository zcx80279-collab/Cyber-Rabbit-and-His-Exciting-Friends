export interface StoredList<T> {items: T[]; issue: string;}
/** Invalid persisted records stay untouched; callers may render safe entries read-only. */
export function readStoredList<T>(key: string, fallback: T[], normalize: (value: any) => T | null): StoredList<T> {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return {items: fallback, issue: ''};
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error();
    const entries = parsed.map(normalize), items = entries.filter((v): v is T => v !== null);
    return {items, issue: items.length === parsed.length ? '' : '일부 저장 항목을 읽지 못했어요. 원본 보호를 위해 이 목록의 덮어쓰기를 중지했어요.'};
  } catch {return {items: [], issue: '저장 목록을 읽지 못했어요. 원본은 유지했어요. 백업 파일에서 복원해 주세요.'};}
}
export function persistStoredList(key: string, value: unknown, issue = '') {
  if (issue) throw new Error(issue);
  localStorage.setItem(key, JSON.stringify(value));
}
