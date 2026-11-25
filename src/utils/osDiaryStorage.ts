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
  localDate: string;
};

export type OsDiarySchedule = Extract<OsDiaryRecord, {kind: 'schedule'}>;

const STORE = 'entries';
const connect = createDatabaseConnection('CyberRabbitOsDiary', STORE, 1);

export async function readOsDiaryRecords(): Promise<OsDiaryRecord[]> {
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
  const record: OsDiaryRecord = {
    ...data,
    id: crypto.randomUUID(),
    createdAt: now.toISOString(),
    localDate: formatDateKey(now.getFullYear(), now.getMonth() + 1, now.getDate()),
  };
  const db = await connect();
  // A transaction appends one entry without replacing earlier records, including writes from other windows.
  return new Promise((resolve, reject) => {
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
    updatedAt: record.createdAt,
  };
}
