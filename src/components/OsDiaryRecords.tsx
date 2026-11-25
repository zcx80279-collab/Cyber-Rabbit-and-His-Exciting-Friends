import React, {useEffect, useState, type FormEvent} from 'react';
import type {DiaryRecordInput, JournalPhotoAttachment, OsDiaryRecord} from '../utils/osDiaryStorage';

type RecordKind = 'journal' | 'activity';
type RecordInput = Exclude<DiaryRecordInput, {kind: 'schedule'}>;

function JournalPhoto({photo}: {photo: JournalPhotoAttachment}) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(photo.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [photo]);
  return url ? <img src={url} alt={photo.name} loading="lazy"/> : null;
}

export function OsDiaryRecords({records, onSave}: {
  records: OsDiaryRecord[];
  onSave: (input: RecordInput) => Promise<void>;
}) {
  return (
    <>
      <DiaryRecordSection kind="journal" records={records} onSave={onSave}/>
      <DiaryRecordSection kind="activity" records={records} onSave={onSave}/>
    </>
  );
}

function DiaryRecordSection({kind, records, onSave}: {
  kind: RecordKind;
  records: OsDiaryRecord[];
  onSave: (input: RecordInput) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const journal = kind === 'journal';
  const sections = new Map<string, Exclude<OsDiaryRecord, {kind: 'schedule'}>[]>();
  for (const record of records) {
    if (record.kind !== kind) continue;
    const month = record.localDate.slice(0, 7);
    const entries = sections.get(month) ?? [];
    entries.push(record);
    sections.set(month, entries);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (saving || (!text.trim() && !photo)) return;
    if (photo && !photo.type.startsWith('image/')) {
      setMessage('이미지 파일을 선택해 주세요.');
      return;
    }
    setSaving(true);
    try {
      await onSave(journal ? {kind, text: text.trim(), photo} : {kind, text: text.trim()});
      setText('');
      setPhoto(null);
      form.reset();
      setMessage('저장했어요.');
    } catch {
      setMessage('기록을 저장하지 못했어요. 저장 공간을 확인하고 다시 시도해 주세요.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="conv-panel conv-diary-records" aria-labelledby={`os-diary-${kind}`}>
      <h2 id={`os-diary-${kind}`}>{journal ? '기록소' : '오늘 한 일'}</h2>
      <form className="conv-diary-form" onSubmit={save}>
        <label>내용<textarea value={text} onChange={event => setText(event.target.value)} disabled={saving} rows={3}/></label>
        {journal && <label>사진 첨부<input type="file" accept="image/*" disabled={saving} onChange={event => setPhoto(event.target.files?.[0] ?? null)}/></label>}
        <button type="submit" disabled={saving || (!text.trim() && !photo)} className="conv-action-btn">저장</button>
        {message && <p role="status">{message}</p>}
      </form>
      {Array.from(sections).sort(([a], [b]) => b.localeCompare(a)).map(([month, entries]) => (
        <div key={month} className="conv-diary-group">
          <h3>{month.slice(0, 4)}년 {Number(month.slice(5))}월</h3>
          <ul>{entries.map(record => (
            <li key={record.id}>
              <time dateTime={record.kind === 'journal' ? record.createdAt : record.localDate}>
                {record.kind === 'journal' ? new Date(record.createdAt).toLocaleString('ko-KR') : record.localDate}
              </time>
              {record.text && <p>{record.text}</p>}
              {record.kind === 'journal' && record.photo && <JournalPhoto photo={record.photo}/>}
            </li>
          ))}</ul>
        </div>
      ))}
    </section>
  );
}
