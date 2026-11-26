import {createDatabaseConnection} from './databaseConnection';
import {formatDateKey, type DiaryEntry} from './diaryStorage';

export type DiaryRecordInput =
  | {kind: 'journal'; text: string; photo: File | null}
  | {kind: 'activity'; text: string}
  | {kind: 'schedule'; title: string; date: string; time: string};

export type JournalPhotoAttachment = {name: string; blob: Blob};

type DiaryRecordData =
  | Exclude<DiaryRecordInput, {kind: 'journal'}>
  | {kind: 'journal'; text: string; photo: JournalPhotoAttachment | null};

export type OsDiaryRecord = DiaryRecordData & {
  id: string;
  createdAt: string;
  updatedAt?: string;
  localDate: string;
};

export type OsDiarySchedule = Extract<OsDiaryRecord, {kind: 'schedule'}>;

const STORE = 'entries';
const connect = createDatabaseConnection('CyberRabbitOsDiary', STORE, 1);

export const OS_DIARY_RECORDS_UPDATED_EVENT = 'cyberrabbit-os-diary-records-updated';

function emitOsDiaryUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OS_DIARY_RECORDS_UPDATED_EVENT));
  }
}

export async function readOsDiaryRecords(): Promise<OsDiaryRecord[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await connect();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).getAll();
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error ?? new Error('다이어리 기록을 불러오지 못했어요.'));
  });
}

export async function appendOsDiaryRecord(input: DiaryRecordInput): Promise<OsDiaryRecord> {
  const now = new Date();
  const data: DiaryRecordData = input.kind === 'journal'
    ? {...input, photo: input.photo && {name: input.photo.name, blob: input.photo}}
    : input;
  const nowIso = now.toISOString();
  const record: OsDiaryRecord = {
    ...data,
    id: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `os-diary-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: nowIso,
    updatedAt: nowIso,
    localDate: formatDateKey(now.getFullYear(), now.getMonth() + 1, now.getDate()),
  };
  const db = await connect();
  // A transaction appends one entry without replacing earlier records, including writes from other windows.
  const saved = await new Promise<OsDiaryRecord>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const entries = tx.objectStore(STORE);
    const last = entries.openKeyCursor(null, 'prev');
    last.onsuccess = () => {
      const previousSequence = String(last.result?.key ?? '').split('-', 1)[0];
      const sequence = String(Number(previousSequence) + 1).padStart(16, '0');
      // Backup and restore preserve string keys. Padding keeps reads ordered by insertion.
      entries.add(record, `${sequence}-${record.id}`);
    };
    tx.oncomplete = () => resolve(record);
    tx.onabort = () => reject(tx.error ?? new Error('다이어리 기록을 저장하지 못했어요.'));
  });
  emitOsDiaryUpdated();
  return saved;
}

export async function updateOsDiarySchedule(
  id: string,
  patch: {title?: string; date?: string; time?: string; updatedAt?: string}
): Promise<OsDiarySchedule | null> {
  if (typeof indexedDB === 'undefined' || !id.trim()) return null;
  const db = await connect();
  const updated = await new Promise<OsDiarySchedule | null>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    let matched: OsDiarySchedule | null = null;
    const cursorReq = store.openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) return;
      const value = cursor.value as OsDiaryRecord;
      if (value && value.kind === 'schedule' && value.id === id) {
        matched = {
          ...value,
          title: patch.title !== undefined ? patch.title.trim() : value.title,
          date: patch.date !== undefined ? patch.date : value.date,
          time: patch.time !== undefined ? patch.time : value.time,
          updatedAt: patch.updatedAt || new Date().toISOString(),
        };
        cursor.update(matched);
        return;
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve(matched);
    tx.onabort = () => reject(tx.error ?? new Error('일정을 수정하지 못했어요.'));
  });
  if (updated) emitOsDiaryUpdated();
  return updated;
}

export async function deleteOsDiarySchedule(id: string): Promise<boolean> {
  if (typeof indexedDB === 'undefined' || !id.trim()) return false;
  const db = await connect();
  const deleted = await new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    let removed = false;
    const cursorReq = store.openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) return;
      const value = cursor.value as OsDiaryRecord;
      if (value && value.kind === 'schedule' && value.id === id) {
        removed = true;
        cursor.delete();
        return;
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve(removed);
    tx.onabort = () => reject(tx.error ?? new Error('일정을 삭제하지 못했어요.'));
  });
  if (deleted) emitOsDiaryUpdated();
  return deleted;
}

export function toCalendarEntry(record: OsDiarySchedule): DiaryEntry {
  return {
    id: record.id,
    date: record.date,
    time: record.time || undefined,
    title: record.title,
    content: '',
    category: 'schedule',
    createdAt: record.createdAt,
    updatedAt: record.updatedAt || record.createdAt,
  };
}
