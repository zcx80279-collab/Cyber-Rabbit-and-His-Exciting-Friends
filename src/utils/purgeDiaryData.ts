/**
 * 다이어리 기능 제거에 따른 저장 데이터 삭제 (사용자 요청). 실행할 때마다 남은 항목만 지운다.
 * 작업도구 바로가기(omnis_convenience_*)는 다이어리 데이터가 아니므로 건드리지 않는다.
 * Google Drive에 이미 올라간 백업 파일과 노션 페이지는 지우지 않는다.
 */
import { loadAppState, saveAppState } from './idbStorage';
import { writeIdbAppData } from './crossPlatformStorage';

const LOCAL_KEYS = [
  'omnis_diary_entries_v1',
  'omnis_diary_selected_date_v1',
  'cyber-rabbit-diary-bookmarks-v1',
  'cyber-rabbit-diary-schedules-v1',
  'cyberrabbit_subboard_manual_calendar_v1',
  'cyberrabbit_calendar_sync_v2_state',
];
const IDB_KEYS = ['diary_entries_v1', 'cyberrabbit_calendar_sync_v2_state'];

export async function purgeDiaryData(): Promise<void> {
  if (typeof localStorage !== 'undefined') {
    for (const key of LOCAL_KEYS) localStorage.removeItem(key);
  }
  if (typeof indexedDB === 'undefined') return;
  for (const key of IDB_KEYS) await writeIdbAppData(key, null).catch(() => {});
  indexedDB.deleteDatabase('CyberRabbitOsDiary');
  const state = await loadAppState().catch(() => null);
  if (state?.diaryEntries?.length) await saveAppState({ diaryEntries: [] }).catch(() => {});
}
