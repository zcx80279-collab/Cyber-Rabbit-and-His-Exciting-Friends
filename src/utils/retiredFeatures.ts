// Only the retired modules are removed. Shared archive records and AI settings stay intact.
export const isRetiredWindow = (id: unknown) => ['ai_talk', 'aitalk', 'mochi_world', 'notion_planner', 'diary'].includes(String(id));
export const isRetiredStorageKey = (key: string) => /^(omnis_aitalk_|omnis_mochi_|mochi_)/.test(key) ||
  ['omnis_chat_backup_enabled', 'omnis_chat_backup_interval', 'omnis_desktop_notification_enabled'].includes(key);
export const isRetiredFolder = (folder: any) => folder && (isRetiredWindow(folder.id) || folder.type === 'aitalk' || /^(러비러비톡|ai talk|모찌의 세상)$/i.test(String(folder.name || '').trim()));

export function withoutRetiredFeatures<T extends Record<string, any>>(raw: T): T {
  const next: Record<string, any> = {...raw};
  for (const key of ['mochiWorldSnapshot', 'aiTalk', 'aiTalkData', 'aiTalkBackup']) delete next[key];
  if (next.windows && typeof next.windows === 'object') next.windows = Object.fromEntries(Object.entries(next.windows).filter(([id]) => !isRetiredWindow(id)));
  if (Array.isArray(next.windowOrder)) next.windowOrder = next.windowOrder.filter((id: unknown) => !isRetiredWindow(id));
  if (Array.isArray(next.folders)) next.folders = next.folders.filter((folder: unknown) => !isRetiredFolder(folder));
  if (next.localStorage && typeof next.localStorage === 'object') next.localStorage = Object.fromEntries(Object.entries(next.localStorage).filter(([key]) => !isRetiredStorageKey(key)));
  if (isRetiredWindow(next.currentFolderId)) { delete next.currentFolderId; delete next.activeFolder; }
  return next as T;
}

export function clearRetiredBrowserStorage(): void {
  for (const storage of [localStorage, sessionStorage]) {
    for (const key of Object.keys(storage)) if (isRetiredStorageKey(key)) storage.removeItem(key);
  }
  for (const dbName of ['omnis_aitalk_db', 'CyberRabbitSharedStorage']) {
    try {
      const request = indexedDB.deleteDatabase(dbName);
      request.onerror = () => console.warn(`사용 종료된 저장소(${dbName}) 정리를 완료하지 못했어요.`);
      request.onblocked = () => console.warn(`이전 버전의 다른 탭을 닫으면 저장소(${dbName}) 정리가 완료돼요.`);
    } catch {
      // Ignore environments without IndexedDB
    }
  }
}
