import React, { useMemo, useState } from 'react';
import ChatRoomView from './ChatRoomView.tsx';
import { CommunitySettingsModal, NewRoomModal, RoomSettingsModal } from './CommunityModals.tsx';
import { roomIconSrc } from './communityStore.ts';
import { useCommunity } from './useCommunity.ts';
import type { CommunityRoom } from './types.ts';

type View = 'entry' | 'list' | 'room';
type Modal = null | 'new' | 'settings' | 'roomSettings';

const BubbleGlyph = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="currentColor" aria-hidden>
    <path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
    <circle cx="8" cy="10.5" r="1.3" fill="#2a0f3d" /><circle cx="12" cy="10.5" r="1.3" fill="#2a0f3d" /><circle cx="16" cy="10.5" r="1.3" fill="#2a0f3d" />
  </svg>
);

/** 2번 시안: 방 일러스트. 가운데 모니터를 누르면 채팅 공간으로 들어간다. */
function EntryScreen({ onEnter }: { onEnter: () => void }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#0d0919] [container-type:size]">
      <div className="relative" style={{ aspectRatio: '1675 / 939', width: 'min(100cqw, calc(100cqh * 1675 / 939))' }}>
        <img src="/community/room.webp" alt="사이버 토끼 방" className="absolute inset-0 h-full w-full select-none object-fill" draggable={false} />
        <button
          type="button"
          onClick={onEnter}
          aria-label="모니터를 눌러 커뮤니티 채팅 공간으로 들어가기"
          title="클릭해서 들어가기"
          className="group absolute cursor-pointer rounded-md outline-none"
          style={{ left: '32.2%', top: '29.3%', width: '36.4%', height: '33.5%' }}
        >
          <span className="absolute inset-0 rounded-md opacity-0 shadow-[0_0_28px_6px_rgba(0,243,255,0.75),inset_0_0_24px_rgba(0,243,255,0.35)] transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100" />
        </button>
      </div>
    </div>
  );
}

function RoomCard({ room, aiCount, onOpen, onFavorite }: { room: CommunityRoom; aiCount: number; onOpen: () => void; onFavorite: () => void }) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }}
      className="flex cursor-pointer gap-3 rounded-2xl border-2 border-[#f0abfc] bg-gradient-to-b from-[#f6d3fb] to-[#e3b0f3] p-3.5 text-[#2a0f3d] shadow-[0_0_16px_rgba(240,171,252,0.4)] transition-transform hover:-translate-y-0.5 hover:shadow-[0_0_22px_rgba(0,243,255,0.55)]"
    >
      <img src={roomIconSrc(room.iconIndex)} alt="" className="h-20 w-20 shrink-0 object-contain [image-rendering:pixelated]" draggable={false} />
      <div className="flex min-w-0 flex-1 flex-col">
        <h3 className="truncate text-xl font-extrabold">{room.name}</h3>
        <p className="mt-1 line-clamp-2 min-h-[2.6rem] text-sm font-bold leading-snug text-[#4a2a63]">{room.description}</p>
        <div className="mt-auto flex items-center justify-end gap-4 pt-1 text-sm font-extrabold">
          <span title="참여 AI 수">👥 {aiCount}</span>
          <span title="메시지 수" className="flex items-center gap-1"><BubbleGlyph />{room.messageCount}</span>
          <button
            type="button"
            title="즐겨찾기"
            aria-pressed={room.favorite}
            onClick={(e) => { e.stopPropagation(); onFavorite(); }}
            className="flex items-center gap-1 hover:scale-110"
          >
            <span className={room.favorite ? 'text-[#e11d74]' : 'text-[#a77bc0]'}>{room.favorite ? '♥' : '♡'}</span>{room.favorite ? 1 : 0}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function CommunityApp() {
  const c = useCommunity();
  const [view, setView] = useState<View>('entry');
  const [modal, setModal] = useState<Modal>(null);
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);

  const aiCountOf = (r: CommunityRoom) => r.members.filter((m) => c.settings.ais.some((a) => a.id === m.aiId)).length;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? c.rooms.filter((r) => r.name.toLowerCase().includes(q) || r.description.toLowerCase().includes(q)) : c.rooms;
  }, [c.rooms, query]);

  if (view === 'entry') return <EntryScreen onEnter={() => setView('list')} />;

  const goList = async () => { await c.openRoom(null); setMenuOpen(false); setView('list'); };
  const goRoom = async (id: string) => { await c.openRoom(id); setMenuOpen(false); setView('room'); };

  return (
    <div className="relative flex h-full w-full flex-col gap-3 bg-[#14062a] p-3 text-[#fae8ff]">
      {/* 상단 줄: 커뮤니티 · 검색 · 설정 */}
      <div className="flex shrink-0 items-center gap-3">
        <button type="button" onClick={() => void goList()} className="flex items-center gap-2 rounded-full border-2 border-[#f0abfc] bg-[#f0abfc] px-5 py-2 text-lg font-extrabold text-[#2a0f3d] shadow-[0_0_14px_rgba(240,171,252,0.6)]">
          <BubbleGlyph /> 커뮤니티
        </button>
        <div className="flex-1" />
        <div className="flex w-[34%] min-w-[200px] items-center gap-2 rounded-full border-2 border-[#d946ef]/70 bg-[#2b1148] px-4 py-2">
          <span aria-hidden>🔍</span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="채팅방 검색…"
            className="min-w-0 flex-1 bg-transparent text-sm font-bold text-[#fae8ff] outline-none placeholder:text-[#b98bd6]"
          />
        </div>
        <button type="button" onClick={() => setModal('settings')} aria-label="커뮤니티 설정" title="커뮤니티 설정" className="rounded-full border-2 border-[#d946ef]/70 bg-[#2b1148] px-3 py-1.5 text-xl hover:border-[#00f3ff]">⚙</button>
      </div>

      <div className="flex min-h-0 flex-1 gap-3">
        {/* 왼쪽: 새 방 + 방 목록 */}
        <aside className="flex w-[230px] shrink-0 flex-col gap-3 rounded-2xl border-2 border-[#d946ef]/60 bg-[#1b0a30]/90 p-3">
          <button type="button" onClick={() => setModal('new')} className="rounded-xl border-2 border-[#f0abfc] bg-[#f0abfc] px-3 py-2.5 text-base font-extrabold text-[#2a0f3d] hover:bg-[#f5d0fe]">
            ＋ 새 게시글 작성
          </button>
          <nav className="min-h-0 flex-1 space-y-1.5 overflow-y-auto">
            {shown.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => void goRoom(r.id)}
                className={`flex w-full items-center gap-2 rounded-xl border-2 px-3 py-2 text-left text-[15px] font-extrabold ${
                  c.activeId === r.id ? 'border-[#f0abfc] bg-[#3a1760] text-white' : 'border-transparent text-[#e9b5f7] hover:bg-[#2b1148]'
                }`}
              >
                <BubbleGlyph /><span className="truncate">{r.name}</span>
              </button>
            ))}
          </nav>
        </aside>

        {view === 'list' || !c.room ? (
          <section className="min-w-0 flex-1 overflow-y-auto rounded-2xl border-2 border-[#d946ef]/40 p-3">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
              {shown.map((r) => (
                <RoomCard
                  key={r.id}
                  room={r}
                  aiCount={aiCountOf(r)}
                  onOpen={() => void goRoom(r.id)}
                  onFavorite={() => c.updateRoom(r.id, { favorite: !r.favorite })}
                />
              ))}
            </div>
          </section>
        ) : (
          <div className="relative flex min-w-0 flex-1">
            <ChatRoomView
              room={c.room}
              messages={c.messages}
              ais={c.settings.ais}
              busy={c.busy}
              memberCount={aiCountOf(c.room)}
              onSend={(t) => void c.sendUserMessage(t)}
              onCallAi={(id) => void c.callAi(id)}
              onStop={() => void c.stop()}
              onToggleMenu={() => setMenuOpen((v) => !v)}
            />
            {menuOpen && (
              <div className="absolute right-3 top-14 z-30 rounded-xl border-2 border-[#d946ef]/80 bg-[#1b0a30] p-1.5 shadow-[0_0_18px_rgba(217,70,239,0.45)]">
                <button type="button" className="block w-full rounded-lg px-4 py-2 text-left text-sm font-extrabold text-[#fae8ff] hover:bg-[#3a1760]" onClick={() => { setMenuOpen(false); setModal('roomSettings'); }}>
                  방 설정 · AI 역할
                </button>
                <button type="button" className="block w-full rounded-lg px-4 py-2 text-left text-sm font-extrabold text-[#fae8ff] hover:bg-[#3a1760]" onClick={() => { setMenuOpen(false); void c.saveMeetingNote(); }}>
                  회의록 저장 (중앙통제실)
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {modal === 'new' && (
        <NewRoomModal
          onClose={() => setModal(null)}
          onCreate={(n, d) => { const r = c.addRoom(n, d); setModal(null); void goRoom(r.id); }}
        />
      )}
      {modal === 'settings' && <CommunitySettingsModal settings={c.settings} onSave={c.setSettings} onClose={() => setModal(null)} />}
      {modal === 'roomSettings' && c.room && (
        <RoomSettingsModal
          room={c.room}
          ais={c.settings.ais}
          onSave={(p) => c.updateRoom(c.room!.id, p)}
          onDelete={() => { const id = c.room!.id; setModal(null); void c.removeRoom(id).then(() => setView('list')); }}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}
