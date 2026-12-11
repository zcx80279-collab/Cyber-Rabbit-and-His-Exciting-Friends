import React, {useEffect, useState, type FormEvent} from 'react';
import type {DiaryRecordInput, JournalPhotoAttachment, OsDiaryRecord} from '../utils/osDiaryStorage';

type RecordKind = 'journal' | 'activity';
const TABS = [
  {id: 'journal', label: '기록소'},
  {id: 'activity', label: '오늘 한 일'},
  {id: 'schedule', label: '일정 추가'},
] as const;
type DiaryTab = typeof TABS[number]['id'];

function JournalPhoto({photo}: {photo: JournalPhotoAttachment}) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(photo.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [photo]);
  return url ? <img src={url} alt={photo.name} loading="lazy"/> : null;
}

export function OsDiaryRecords({records, selectedDate, onSave}: {
  records: OsDiaryRecord[];
  selectedDate: string;
  onSave: (input: DiaryRecordInput) => Promise<void>;
}) {
  const [activeTab, setActiveTab] = useState<DiaryTab>('journal');

  function handleTabKeys(event: React.KeyboardEvent<HTMLDivElement>) {
    const current = TABS.findIndex(tab => tab.id === activeTab);
    const last = TABS.length - 1;
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = (current + last) % TABS.length; break;
      case 'ArrowRight': next = (current + 1) % TABS.length; break;
      case 'Home': next = 0; break;
      case 'End': next = last; break;
      default: return;
    }
    event.preventDefault();
    setActiveTab(TABS[next].id);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  return (
    <section className="conv-panel conv-diary-records" aria-label="다이어리 작성">
      <div role="tablist" aria-label="작성 유형" className="conv-diary-tabs" onKeyDown={handleTabKeys}>
        {TABS.map(({id, label}) => (
          <button
            key={id} type="button" role="tab" id={`os-diary-tab-${id}`}
            aria-controls={`os-diary-panel-${id}`} aria-selected={activeTab === id}
            tabIndex={activeTab === id ? 0 : -1} onClick={() => setActiveTab(id)}
          >{label}</button>
        ))}
      </div>
      {TABS.map(({id}) => (
        <div
          key={id} id={`os-diary-panel-${id}`} role="tabpanel" aria-labelledby={`os-diary-tab-${id}`}
          className="conv-diary-tab-panel" hidden={activeTab !== id} tabIndex={0}
        >
          {id === 'schedule' ? <DiaryScheduleForm selectedDate={selectedDate} onSave={onSave}/>
            : <DiaryRecordSection kind={id} records={records} onSave={onSave}/>}
        </div>
      ))}
    </section>
  );
}

function DiaryScheduleForm({selectedDate, onSave}: {
  selectedDate: string;
  onSave: (input: DiaryRecordInput) => Promise<void>;
}) {
  const [draftDate, setDraftDate] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const date = draftDate ?? selectedDate;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !title.trim() || !date) return;
    setSaving(true);
    try {
      await onSave({kind: 'schedule', date, title: title.trim(), time: ''});
      setDraftDate(null);
      setTitle('');
      setMessage('일정을 저장했어요.');
    } catch {
      setMessage('일정을 저장하지 못했어요. 다시 시도해 주세요.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="conv-diary-form" onSubmit={save}>
      <label>날짜<input type="date" required min="1970-01-01" max="9999-12-31" value={date} onChange={event => setDraftDate(event.target.value)} disabled={saving}/></label>
      <label>일정 내용<input required maxLength={120} value={title} onChange={event => {
        setDraftDate(date);
        setTitle(event.target.value);
      }} disabled={saving}/></label>
      <button type="submit" className="conv-action-btn" disabled={saving || !title.trim() || !date}>저장</button>
      {message && <p role="status">{message}</p>}
    </form>
  );
}

function DiaryRecordSection({kind, records, onSave}: {
  kind: RecordKind;
  records: OsDiaryRecord[];
  onSave: (input: DiaryRecordInput) => Promise<void>;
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
    <>
      <form className="conv-diary-form" onSubmit={save}>
        <label>내용<textarea value={text} onChange={event => setText(event.target.value)} disabled={saving} rows={2}/></label>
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
    </>
  );
}
