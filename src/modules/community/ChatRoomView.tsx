import React, { useEffect, useRef, useState } from 'react';
import { aiProfileSrc, roomIconSrc } from './communityStore.ts';
import type { CommunityAi, CommunityMessage, CommunityRoom } from './types.ts';

const timeLabel = (at: number) =>
  new Date(at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });

/** 말풍선: 시안처럼 윗면에 토끼 귀가 달린다. */
function Bubble({ mine, children }: { mine: boolean; children: React.ReactNode }) {
  const bg = mine ? 'bg-[#c9a2f5]' : 'bg-[#f3c6f7]';
  const ear = mine ? 'bg-[#c9a2f5]' : 'bg-[#f3c6f7]';
  return (
    <div className={`relative max-w-[68%] rounded-[22px] px-5 py-3 text-[15px] font-bold leading-relaxed text-[#2a0f3d] whitespace-pre-wrap break-words ${bg} shadow-[0_0_14px_rgba(244,114,182,0.35)]`}>
      <span className={`absolute -top-2.5 ${mine ? 'left-12' : 'right-12'} h-4 w-2.5 rounded-t-full ${ear}`} aria-hidden />
      <span className={`absolute -top-2.5 ${mine ? 'left-[3.75rem]' : 'right-[3.75rem]'} h-4 w-2.5 rounded-t-full ${ear}`} aria-hidden />
      {children}
    </div>
  );
}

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

  const submit = () => {
    if (!text.trim()) return;
    onSend(text);
    setText('');
    setPick(false);
  };

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border-2 border-[#d946ef]/70 bg-[#1b0a30]/90 shadow-[0_0_18px_rgba(217,70,239,0.3)]">
      <header className="flex shrink-0 items-center gap-3 border-b border-[#d946ef]/40 px-4 py-2.5">
        <img src={roomIconSrc(room.iconIndex)} alt="" className="h-12 w-12 object-contain [image-rendering:pixelated]" draggable={false} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-extrabold text-[#fae8ff]">{room.name}</h2>
          {room.description && <p className="truncate text-sm text-[#e9b5f7]">{room.description}</p>}
        </div>
        <span className="rounded-full border border-[#d946ef]/70 bg-[#2b1148] px-3 py-1 text-sm font-bold text-[#fae8ff]" title="참여 AI 수">
          👥 {memberCount}
        </span>
        <button
          type="button"
          onClick={onToggleMenu}
          aria-label="방 메뉴"
          className="rounded-full border border-[#d946ef]/70 bg-[#2b1148] px-3 py-1 text-sm font-extrabold text-[#fae8ff] hover:border-[#00f3ff]"
        >
          •••
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {messages.map((m) => {
          if (m.author === 'system') {
            return (
              <div key={m.id} className="text-center text-xs font-bold text-[#d8a7ee]">
                ✦ {m.text}
              </div>
            );
          }
          const mine = m.author === 'user';
          const ai = mine ? undefined : aiOf(m.author);
          const avatar = mine ? roomIconSrc(0) : aiProfileSrc(ai?.profileIndex ?? 0);
          const name = mine ? '나' : ai?.name ?? 'AI';
          return (
            <div key={m.id} className={`flex items-end gap-3 ${mine ? 'flex-row-reverse' : ''}`}>
              <img src={avatar} alt="" className="h-14 w-14 shrink-0 rounded-xl border border-[#d946ef]/60 bg-[#12061f] object-contain p-0.5" draggable={false} />
              <div className={`flex min-w-0 flex-1 flex-col ${mine ? 'items-end' : 'items-start'}`}>
                <div className="mb-1 flex items-baseline gap-2 text-xs text-[#e9b5f7]">
                  <b className="text-sm text-[#fae8ff]">{name}</b>
                  <span>{timeLabel(m.at)}</span>
                </div>
                <Bubble mine={mine}>{m.text}</Bubble>
              </div>
            </div>
          );
        })}
        {busy && <div className="text-center text-xs font-bold text-[#00f3ff]">AI가 이야기하는 중…</div>}
        <div ref={endRef} />
      </div>

      <div className="relative shrink-0 border-t border-[#d946ef]/40 p-3">
        {pick && (
          <div className="absolute bottom-full left-3 z-20 mb-2 min-w-[180px] rounded-xl border border-[#d946ef]/80 bg-[#1b0a30] p-1.5 shadow-[0_0_18px_rgba(217,70,239,0.45)]">
            {roomAis.length === 0 && <div className="px-3 py-2 text-sm text-[#e9b5f7]">참여한 AI가 없어요</div>}
            {roomAis.map((a) => (
              <button
                key={a.id}
                type="button"
                disabled={busy}
                onClick={() => { setPick(false); onCallAi(a.id); }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm font-bold text-[#fae8ff] hover:bg-[#3a1760] disabled:opacity-50"
              >
                <img src={aiProfileSrc(a.profileIndex)} alt="" className="h-7 w-7 object-contain" />
                {a.name}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPick((v) => !v)}
            className="shrink-0 rounded-xl border-2 border-[#d946ef]/80 bg-[#2b1148] px-3 py-2 text-sm font-extrabold text-[#fae8ff] hover:border-[#00f3ff]"
          >
            ✨ AI 호출
          </button>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit(); }}
            placeholder="메시지를 입력하세요…  (@이름 으로 AI 지목)"
            className="min-w-0 flex-1 rounded-full border-2 border-[#d946ef]/70 bg-[#2b1148] px-4 py-2 text-[15px] font-bold text-[#fae8ff] outline-none placeholder:text-[#b98bd6] focus:border-[#00f3ff]"
          />
          {busy && (
            <button
              type="button"
              onClick={onStop}
              className="shrink-0 rounded-xl border-2 border-[#fb7185] bg-[#4c0d27] px-3 py-2 text-sm font-extrabold text-[#ffe4e6] hover:bg-[#6b1236]"
            >
              ■ 중지
            </button>
          )}
          <button
            type="button"
            onClick={submit}
            aria-label="보내기"
            className="shrink-0 rounded-xl border-2 border-[#f0abfc] bg-[#f0abfc] px-4 py-2 text-lg font-extrabold text-[#2a0f3d] hover:bg-[#f5d0fe]"
          >
            ➤
          </button>
        </div>
      </div>
    </section>
  );
}
