import React, { useEffect, useRef, useState } from 'react';
import { aiProfileSrc, roomIconSrc } from './communityStore.ts';
import type { CommunityAi, CommunityMessage, CommunityRoom } from './types.ts';

const timeLabel = (at: number) =>
  new Date(at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });

interface Props {
  room: CommunityRoom;
  messages: CommunityMessage[];
  ais: CommunityAi[];
  busy: boolean;
  onSend: (text: string) => void;
  onCallAi: (aiId: string) => void;
  onStop: () => void;
  onToggleMenu: () => void;
  memberCount: number;
}

export default function ChatRoomView({ room, messages, ais, busy, onSend, onCallAi, onStop, onToggleMenu, memberCount }: Props) {
  const [text, setText] = useState('');
  const [pick, setPick] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages.length, busy]);

  const roomAis = room.members
    .map((m) => ais.find((a) => a.id === m.aiId))
    .filter((a): a is CommunityAi => Boolean(a));
  const aiOf = (id: string) => ais.find((a) => a.id === id);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
  };
  const copyAll = () => {
    const lines = messages.map((m) => {
      if (m.author === 'system') return `▪ ${m.text} ▪`;
      return `${m.author === 'user' ? '나' : aiOf(m.author)?.name ?? 'AI'} [${timeLabel(m.at)}]: ${m.text}`;
    });
    void copyText('__all__', lines.join('\n'));
  };

  const submit = () => {
    if (!text.trim()) return;
    onSend(text);
    setText('');
    setPick(false);
  };

  return (
    <section className="cm-px cm-panel flex min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 items-center gap-3 px-4 py-2.5" style={{ borderBottom: '4px solid rgba(217,70,239,0.4)' }}>
        <img src={roomIconSrc(room.iconIndex)} alt="" className="h-12 w-12 object-contain" draggable={false} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-bold text-[#fae8ff]">{room.name}</h2>
          {room.description && <p className="truncate text-sm text-[#e9b5f7]">{room.description}</p>}
        </div>
        <span className="cm-px cm-panel2 px-3 py-1 text-sm font-bold" title="참여 AI 수">👥 {memberCount}</span>
        <button type="button" onClick={copyAll} disabled={messages.length === 0} className="cm-btn-ghost cm-px disabled:opacity-50">
          {copiedId === '__all__' ? '복사됨' : '전체 복사'}
        </button>
        <button type="button" onClick={onToggleMenu} aria-label="방 메뉴" className="cm-btn-ghost cm-px">•••</button>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-6 pt-3">
        {messages.map((m) => {
          if (m.author === 'system') return <div key={m.id} className="cm-note">▪ {m.text} ▪</div>;
          const mine = m.author === 'user';
          const ai = mine ? undefined : aiOf(m.author);
          const avatar = mine ? roomIconSrc(0) : aiProfileSrc(ai?.profileIndex ?? 0);
          const name = mine ? '나' : ai?.name ?? 'AI';
          return (
            <div key={m.id} className={`flex items-start gap-3 ${mine ? 'flex-row-reverse' : ''}`}>
              <img src={avatar} alt="" className="cm-avatar cm-px" draggable={false} />
              <div className={`flex min-w-0 flex-1 flex-col ${mine ? 'items-end' : 'items-start'}`}>
                <div className="flex items-baseline gap-2 text-xs text-[#e9b5f7]">
                  <b className="text-sm text-[#fae8ff]">{name}</b>
                  <span>{timeLabel(m.at)}</span>
                </div>
                <div className={`flex max-w-full items-end gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
                  <div
                    className={`cm-bubble cm-px ${mine ? 'cm-mine' : ''}`}
                    draggable
                    onDragStart={(e) => {
                      const selected = window.getSelection()?.toString() ?? '';
                      e.dataTransfer.setData('text/plain', selected || `${name}: ${m.text}`);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                  >
                    {m.text}
                  </div>
                  <button type="button" onClick={() => copyText(m.id, m.text)} className="cm-copy" aria-label="메시지 복사">
                    {copiedId === m.id ? '복사됨' : '복사'}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
        {busy && <div className="cm-note" style={{ color: '#00f3ff' }}>▪ AI가 이야기하는 중… ▪</div>}
        <div ref={endRef} />
      </div>

      <div className="relative shrink-0 p-3" style={{ borderTop: '4px solid rgba(217,70,239,0.4)' }}>
        {pick && (
          <div className="cm-px cm-panel absolute bottom-full left-3 z-20 mb-3 min-w-[180px] p-1.5">
            {roomAis.length === 0 && <div className="px-3 py-2 text-sm text-[#e9b5f7]">참여한 AI가 없어요</div>}
            {roomAis.map((a) => (
              <button
                key={a.id}
                type="button"
                disabled={busy}
                onClick={() => { setPick(false); onCallAi(a.id); }}
                className="cm-sideitem disabled:opacity-50"
              >
                <img src={aiProfileSrc(a.profileIndex)} alt="" className="h-7 w-7 object-contain" />
                {a.name}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setPick((v) => !v)} className="cm-btn-ghost cm-px shrink-0">✦ AI 호출</button>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit(); }}
            placeholder="메시지를 입력하세요…  (@이름 으로 AI 지목 · /회의종료)"
            className="cm-input cm-px min-w-0 flex-1"
          />
          {busy && <button type="button" onClick={onStop} className="cm-btn-danger cm-px shrink-0">■ 중지</button>}
          <button type="button" onClick={submit} aria-label="보내기" className="cm-btn cm-px shrink-0">▶</button>
        </div>
      </div>
    </section>
  );
}
