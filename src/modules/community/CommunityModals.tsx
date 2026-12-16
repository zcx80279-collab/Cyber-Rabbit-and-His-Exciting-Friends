import React, { useEffect, useState } from 'react';
import { createAi, aiProfileSrc } from './communityStore.ts';
import { fetchCommunityKeyStatus, saveCommunityKey } from './communityApi.ts';
import { AI_PROFILE_COUNT, DEFAULT_LIMITS } from './defaults.ts';
import type { CommunityAi, CommunityProvider, CommunityRoom, CommunitySettings, RoomMember } from './types.ts';

const field = 'w-full rounded-lg border-2 border-[#d946ef]/60 bg-[#2b1148] px-3 py-2 text-sm font-bold text-[#fae8ff] outline-none placeholder:text-[#b98bd6] focus:border-[#00f3ff]';
const btn = 'rounded-lg border-2 border-[#f0abfc] bg-[#f0abfc] px-4 py-2 text-sm font-extrabold text-[#2a0f3d] hover:bg-[#f5d0fe] disabled:opacity-50';
const btnGhost = 'rounded-lg border-2 border-[#d946ef]/70 bg-[#2b1148] px-4 py-2 text-sm font-extrabold text-[#fae8ff] hover:border-[#00f3ff]';

export function ModalFrame({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onMouseDown={onClose}>
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className={`flex max-h-full w-full flex-col rounded-2xl border-2 border-[#d946ef]/80 bg-[#1b0a30] shadow-[0_0_28px_rgba(217,70,239,0.5)] ${wide ? 'max-w-3xl' : 'max-w-md'}`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[#d946ef]/40 px-5 py-3">
          <h3 className="text-lg font-extrabold text-[#fae8ff]">{title}</h3>
          <button type="button" onClick={onClose} aria-label="닫기" className="text-xl font-extrabold text-[#e9b5f7] hover:text-white">✕</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

const Label = ({ children }: { children: React.ReactNode }) => (
  <div className="mb-1 mt-3 text-xs font-extrabold tracking-wide text-[#e9b5f7] first:mt-0">{children}</div>
);

export function NewRoomModal({ onCreate, onClose }: { onCreate: (name: string, description: string) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  return (
    <ModalFrame title="새 채팅방" onClose={onClose}>
      <Label>채팅방 이름</Label>
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={30} className={field} placeholder="예: 러비러비톡" />
      <Label>설명 (선택)</Label>
      <textarea value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={80} rows={2} className={field} placeholder="이 방에서 나눌 이야기" />
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className={btnGhost} onClick={onClose}>취소</button>
        <button type="button" className={btn} disabled={!name.trim()} onClick={() => onCreate(name, desc)}>만들기</button>
      </div>
    </ModalFrame>
  );
}

/** 방별 설정: 이름·설명, 이 방에 참여할 AI와 이 방에서만 적용되는 역할. */
export function RoomSettingsModal({
  room, ais, onSave, onDelete, onClose,
}: {
  room: CommunityRoom; ais: CommunityAi[];
  onSave: (patch: Partial<CommunityRoom>) => void; onDelete: () => void; onClose: () => void;
}) {
  const [name, setName] = useState(room.name);
  const [desc, setDesc] = useState(room.description);
  const [members, setMembers] = useState<RoomMember[]>(room.members);
  const [confirmDel, setConfirmDel] = useState(false);
  const roleOf = (id: string) => members.find((m) => m.aiId === id)?.role ?? '';
  const joined = (id: string) => members.some((m) => m.aiId === id);
  const toggle = (id: string) =>
    setMembers((ms) => (ms.some((m) => m.aiId === id) ? ms.filter((m) => m.aiId !== id) : [...ms, { aiId: id, role: '' }]));
  const setRole = (id: string, role: string) => setMembers((ms) => ms.map((m) => (m.aiId === id ? { ...m, role } : m)));

  return (
    <ModalFrame title="방 설정" onClose={onClose} wide>
      <Label>채팅방 이름</Label>
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} className={field} />
      <Label>설명</Label>
      <input value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={80} className={field} />
      <Label>이 방에 참여하는 AI와 역할 (이 방에서만 적용돼요)</Label>
      {ais.length === 0 && <p className="text-sm text-[#e9b5f7]">먼저 ⚙ 설정에서 AI를 추가해 주세요.</p>}
      <div className="space-y-3">
        {ais.map((a) => (
          <div key={a.id} className="rounded-xl border border-[#d946ef]/50 bg-[#2b1148]/60 p-3">
            <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" checked={joined(a.id)} onChange={() => toggle(a.id)} className="h-4 w-4 accent-[#f0abfc]" />
              <img src={aiProfileSrc(a.profileIndex)} alt="" className="h-9 w-9 object-contain" />
              <span className="font-extrabold text-[#fae8ff]">{a.name}</span>
              <span className="text-xs text-[#e9b5f7]">{a.provider === 'gpt' ? 'GPT' : 'Gemini'} · {a.model}</span>
            </label>
            {joined(a.id) && (
              <textarea
                value={roleOf(a.id)}
                onChange={(e) => setRole(a.id, e.target.value)}
                rows={2}
                maxLength={600}
                placeholder="이 방에서의 역할 (예: 아이디어를 내는 기획자)"
                className={`${field} mt-2`}
              />
            )}
          </div>
        ))}
      </div>
      <div className="mt-5 flex items-center justify-between gap-2">
        {confirmDel ? (
          <div className="flex items-center gap-2 text-sm font-bold text-[#fecdd3]">
            이 방과 대화 기록이 모두 지워져요.
            <button type="button" className="rounded-lg border-2 border-[#fb7185] bg-[#be123c] px-3 py-1.5 text-sm font-extrabold text-white" onClick={onDelete}>삭제</button>
            <button type="button" className={btnGhost} onClick={() => setConfirmDel(false)}>취소</button>
          </div>
        ) : (
          <button type="button" className="text-sm font-extrabold text-[#fda4af] hover:text-white" onClick={() => setConfirmDel(true)}>방 삭제</button>
        )}
        <div className="flex gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>닫기</button>
          <button type="button" className={btn} disabled={!name.trim()} onClick={() => { onSave({ name: name.trim(), description: desc.trim(), members }); onClose(); }}>저장</button>
        </div>
      </div>
    </ModalFrame>
  );
}

const GEMINI_MODEL_HINTS = ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
const GPT_MODEL_HINTS = ['gpt-4o-mini', 'gpt-4o'];

function KeyRow({ provider, label }: { provider: CommunityProvider; label: string }) {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [value, setValue] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { void fetchCommunityKeyStatus().then((s) => setSaved(s ? s[provider] : null)); }, [provider]);
  const act = async (key: string) => {
    const r = await saveCommunityKey(provider, key);
    setMsg(r.message);
    if (r.ok) { setSaved(Boolean(key)); setValue(''); }
  };
  return (
    <div className="mb-3">
      <div className="mb-1 flex items-center gap-2 text-xs font-extrabold text-[#e9b5f7]">
        {label} 유료 API 키
        <span className={saved ? 'text-[#86efac]' : 'text-[#fda4af]'}>{saved === null ? '확인 불가' : saved ? '● 저장됨' : '○ 없음'}</span>
      </div>
      <div className="flex gap-2">
        <input type="password" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} placeholder="새 키 붙여넣기 (저장 후 화면에 다시 보이지 않아요)" className={field} />
        <button type="button" className={btn} disabled={value.trim().length < 10} onClick={() => void act(value)}>저장</button>
        {saved && <button type="button" className={btnGhost} onClick={() => void act('')}>삭제</button>}
      </div>
      {msg && <div className="mt-1 text-xs font-bold text-[#00f3ff]">{msg}</div>}
    </div>
  );
}

export function CommunitySettingsModal({ settings, onSave, onClose }: { settings: CommunitySettings; onSave: (s: CommunitySettings) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<CommunitySettings>(settings);
  const setAi = (id: string, patch: Partial<CommunityAi>) => setDraft((d) => ({ ...d, ais: d.ais.map((a) => (a.id === id ? { ...a, ...patch } : a)) }));
  const addAi = (p: CommunityProvider) =>
    setDraft((d) => {
      const same = d.ais.filter((a) => a.provider === p).length + 1;
      return { ...d, ais: [...d.ais, createAi(p, `${p === 'gpt' ? 'GPT' : 'Gemini'} ${same}`, d.ais.length)] };
    });
  const lim = draft.limits;
  const setLim = (k: keyof typeof lim, v: string) => {
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) setDraft((d) => ({ ...d, limits: { ...d.limits, [k]: n } }));
  };
  const limitFields: Array<[keyof typeof lim, string, string]> = [
    ['maxTurns', '최대 턴 수', '자동 토론에서 AI가 발언하는 최대 횟수'],
    ['maxTotalTokens', '토론당 최대 토큰', '입력+출력 합계 상한'],
    ['maxCostUsd', '토론당 최대 비용(USD)', '추정치예요. 모르는 모델은 비싼 단가로 계산해요'],
    ['maxRetries', '오류 시 재시도 횟수', '이 횟수를 넘기면 토론을 멈춰요'],
    ['contextMessages', 'AI에게 보내는 최근 메시지 수', '적을수록 토큰이 줄어요'],
    ['maxOutputTokens', '답변 1회 최대 출력 토큰', ''],
  ];

  return (
    <ModalFrame title="커뮤니티 설정" onClose={onClose} wide>
      <Label>API 키 (같은 종류의 AI는 키 하나를 함께 써요)</Label>
      <KeyRow provider="gemini" label="Gemini" />
      <KeyRow provider="gpt" label="GPT" />

      <Label>AI 목록 ({draft.ais.length}명)</Label>
      <div className="space-y-3">
        {draft.ais.map((a) => (
          <div key={a.id} className="rounded-xl border border-[#d946ef]/50 bg-[#2b1148]/60 p-3">
            <div className="flex items-center gap-2">
              <img src={aiProfileSrc(a.profileIndex)} alt="" className="h-12 w-12 shrink-0 object-contain" />
              <input value={a.name} onChange={(e) => setAi(a.id, { name: e.target.value })} maxLength={20} className={`${field} max-w-[160px]`} aria-label="AI 이름" />
              <select value={a.provider} onChange={(e) => setAi(a.id, { provider: e.target.value as CommunityProvider })} className={`${field} max-w-[110px]`} aria-label="AI 종류">
                <option value="gemini">Gemini</option>
                <option value="gpt">GPT</option>
              </select>
              <input
                list={`models-${a.provider}`}
                value={a.model}
                onChange={(e) => setAi(a.id, { model: e.target.value.trim() })}
                className={field}
                aria-label="모델"
              />
              <button type="button" className="shrink-0 text-sm font-extrabold text-[#fda4af] hover:text-white" onClick={() => setDraft((d) => ({ ...d, ais: d.ais.filter((x) => x.id !== a.id) }))}>삭제</button>
            </div>
            <div className="mt-2 flex gap-1.5">
              {Array.from({ length: AI_PROFILE_COUNT }, (_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setAi(a.id, { profileIndex: i })}
                  aria-label={`프로필 ${i + 1}`}
                  className={`rounded-lg border-2 p-0.5 ${a.profileIndex === i ? 'border-[#00f3ff] bg-[#3a1760]' : 'border-transparent hover:border-[#d946ef]/60'}`}
                >
                  <img src={aiProfileSrc(i)} alt="" className="h-10 w-10 object-contain" />
                </button>
              ))}
            </div>
            <textarea
              value={a.persona}
              onChange={(e) => setAi(a.id, { persona: e.target.value })}
              rows={2}
              maxLength={800}
              placeholder="개별 프롬프트 (이 AI의 성격·말투·관점)"
              className={`${field} mt-2`}
            />
          </div>
        ))}
      </div>
      <datalist id="models-gemini">{GEMINI_MODEL_HINTS.map((m) => <option key={m} value={m} />)}</datalist>
      <datalist id="models-gpt">{GPT_MODEL_HINTS.map((m) => <option key={m} value={m} />)}</datalist>
      <div className="mt-3 flex gap-2">
        <button type="button" className={btnGhost} onClick={() => addAi('gemini')}>＋ Gemini AI 추가</button>
        <button type="button" className={btnGhost} onClick={() => addAi('gpt')}>＋ GPT AI 추가</button>
      </div>
      <p className="mt-1 text-xs text-[#b98bd6]">새로 추가한 AI는 새로 만드는 방에 자동 참여해요. 이미 있는 방은 방 설정에서 넣어 주세요.</p>

      <Label>커뮤니티 공통 지침 (모든 AI에게 적용)</Label>
      <textarea value={draft.commonGuideline} onChange={(e) => setDraft((d) => ({ ...d, commonGuideline: e.target.value }))} rows={6} className={field} />

      <Label>안전장치</Label>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
        {limitFields.map(([k, title, hint]) => (
          <label key={k} className="block">
            <span className="text-xs font-bold text-[#fae8ff]">{title}</span>
            <input type="number" min={k === 'maxRetries' ? 0 : 1} step={k === 'maxCostUsd' ? 0.1 : 1} value={lim[k]} onChange={(e) => setLim(k, e.target.value)} className={field} />
            {hint && <span className="text-[11px] text-[#b98bd6]">{hint}</span>}
          </label>
        ))}
      </div>

      <div className="mt-5 flex justify-between">
        <button type="button" className={btnGhost} onClick={() => setDraft((d) => ({ ...d, limits: DEFAULT_LIMITS }))}>안전장치 기본값</button>
        <div className="flex gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>닫기</button>
          <button
            type="button"
            className={btn}
            onClick={() => {
              const limits = { ...draft.limits, maxTurns: Math.max(1, draft.limits.maxTurns), maxOutputTokens: Math.max(50, draft.limits.maxOutputTokens), contextMessages: Math.max(1, draft.limits.contextMessages) };
              onSave({ ...draft, limits, ais: draft.ais.map((a) => ({ ...a, name: a.name.trim() || 'AI' })) });
              onClose();
            }}
          >
            저장
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}
