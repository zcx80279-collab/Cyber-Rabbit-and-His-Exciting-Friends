import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createRoom,
  deleteRoomData,
  loadMessages,
  loadRooms,
  loadSettings,
  newId,
  saveMessages,
  saveRooms,
  saveSettings,
} from './communityStore.ts';
import {
  DiscussionRunner,
  buildSystemPrompt,
  newMessageId,
  type CallTurn,
  type DiscussionResult,
  type RunOptions,
  type TurnSpeaker,
} from './discussionEngine.ts';
import { callTurnViaServer, saveMeetingNoteToVault } from './communityApi.ts';
import type { CommunityMessage, CommunityRoom, CommunitySettings } from './types.ts';

export const MEETING_END_COMMAND = '/회의종료';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function notice(result: DiscussionResult, maxTurns: number): string | null {
  switch (result.reason) {
    case 'max_turns': return `최대 ${maxTurns}턴까지 이야기하고 멈췄어요.`;
    case 'user_stop': return '토론을 중지했어요.';
    case 'token_limit': return '토큰 상한에 닿아서 토론을 멈췄어요.';
    case 'cost_limit': return '비용 상한에 닿아서 토론을 멈췄어요.';
    case 'error': return `${result.errorSpeaker ? `${result.errorSpeaker} 호출 오류로` : 'AI 호출 오류로'} 토론을 멈췄어요. ${result.error ?? ''}`.trim();
    default: return null; // user_interrupt / no_speakers 는 따로 안내하지 않는다
  }
}

export function useCommunity(callTurn: CallTurn = callTurnViaServer) {
  const [settings, setSettingsState] = useState<CommunitySettings>(loadSettings);
  const [rooms, setRoomsState] = useState<CommunityRoom[]>(loadRooms);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<CommunityMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const runner = useRef(new DiscussionRunner());
  const activeRef = useRef<string | null>(null);
  const settingsRef = useRef(settings);
  const roomsRef = useRef(rooms);
  settingsRef.current = settings;
  roomsRef.current = rooms;

  const setSettings = useCallback((s: CommunitySettings) => { saveSettings(s); setSettingsState(s); }, []);
  const setRooms = useCallback((r: CommunityRoom[]) => { saveRooms(r); setRoomsState(r); roomsRef.current = r; }, []);

  const stopRun = useCallback(async (reason: 'user_stop' | 'user_interrupt' = 'user_stop') => {
    runner.current.stop(reason);
    while (runner.current.running) await sleep(10);
  }, []);

  const openRoom = useCallback(async (id: string | null) => {
    await stopRun('user_interrupt'); // 방을 옮기면 진행 중인 토론은 끊는다
    activeRef.current = id;
    setActiveId(id);
    setMessages(id ? loadMessages(id) : []);
  }, [stopRun]);

  useEffect(() => () => { runner.current.stop('user_interrupt'); }, []);

  const append = useCallback((roomId: string, msg: CommunityMessage) => {
    const list = [...loadMessages(roomId), msg];
    saveMessages(roomId, list);
    if (msg.author !== 'system') {
      setRooms(roomsRef.current.map((r) => (r.id === roomId ? { ...r, messageCount: r.messageCount + 1 } : r)));
    }
    if (activeRef.current === roomId) setMessages(list);
  }, [setRooms]);

  const room = useMemo(() => rooms.find((r) => r.id === activeId) ?? null, [rooms, activeId]);

  const nameOf = useCallback((author: string) => {
    if (author === 'user') return '나';
    return settingsRef.current.ais.find((a) => a.id === author)?.name ?? 'AI';
  }, []);

  const speakersFor = useCallback((r: CommunityRoom): TurnSpeaker[] => {
    const s = settingsRef.current;
    return r.members.flatMap((m) => {
      const ai = s.ais.find((a) => a.id === m.aiId);
      if (!ai) return [];
      return [{
        id: ai.id,
        name: ai.name,
        provider: ai.provider,
        model: ai.model,
        systemPrompt: buildSystemPrompt(s.commonGuideline, ai.persona, m.role, ai.name),
      }];
    });
  }, []);

  const run = useCallback(async (roomId: string, mode: { kind: 'auto' } | { kind: 'ai'; ids: string[] }) => {
    const r = roomsRef.current.find((x) => x.id === roomId);
    if (!r) return;
    const speakers = speakersFor(r);
    if (speakers.length === 0) {
      append(roomId, { id: newMessageId(), author: 'system', text: '이 방에 참여한 AI가 없어요. 설정에서 AI를 추가해 주세요.', at: Date.now() });
      return;
    }
    const limits = settingsRef.current.limits;
    setBusy(true);
    try {
      let last: DiscussionResult | null = null;
      const base = (): RunOptions => {
        const hist = loadMessages(roomId);
        const lastAi = [...hist].reverse().find((m) => m.author !== 'user' && m.author !== 'system');
        return {
          speakers, history: hist, nameOf, limits, callTurn,
          onMessage: (m) => append(roomId, m),
          lastSpeakerId: lastAi?.author,
        };
      };
      if (mode.kind === 'auto') {
        last = await runner.current.runAuto(base());
      } else {
        for (const id of mode.ids) {
          last = await runner.current.runSingle(base(), id);
          if (last.reason !== 'max_turns') break; // 중지·오류면 다음 호출을 하지 않는다
        }
      }
      // 개별 호출은 1턴이 정상 종료(max_turns)라서 안내 문구를 붙이지 않는다.
      const skip = mode.kind === 'ai' && last?.reason === 'max_turns';
      const text = last && !skip ? notice(last, limits.maxTurns) : null;
      if (text) append(roomId, { id: newMessageId(), author: 'system', text, at: Date.now() });
    } finally {
      setBusy(false);
    }
  }, [append, callTurn, nameOf, speakersFor]);

  /** 사용자가 말하면 진행 중인 토론을 끊고, @이름이 있으면 그 AI만, 없으면 자유 토론을 시작한다. */
  const sendUserMessage = useCallback(async (text: string) => {
    const roomId = activeRef.current;
    const clean = text.trim();
    if (!roomId || !clean) return;
    if (clean === MEETING_END_COMMAND) {
      // 회의 종료 명령: 진행 중인 토론을 끊고, 대화 기록에는 안내만 남긴다(명령 자체는 발언으로 저장하지 않는다).
      await stopRun('user_stop');
      append(roomId, { id: newMessageId(), author: 'system', text: '회의를 종료했어요.', at: Date.now() });
      return;
    }
    await stopRun('user_interrupt');
    append(roomId, { id: newMessageId(), author: 'user', text: clean, at: Date.now() });
    const r = roomsRef.current.find((x) => x.id === roomId);
    if (!r) return;
    const mentioned = r.members
      .map((m) => settingsRef.current.ais.find((a) => a.id === m.aiId))
      .filter((a): a is NonNullable<typeof a> => Boolean(a) && clean.includes(`@${a!.name}`))
      .map((a) => a.id);
    await run(roomId, mentioned.length ? { kind: 'ai', ids: mentioned } : { kind: 'auto' });
  }, [append, run, stopRun]);

  /** 'AI 호출' 버튼: 지정한 AI만 답변한다. */
  const callAi = useCallback(async (aiId: string) => {
    const roomId = activeRef.current;
    if (!roomId) return;
    await stopRun('user_interrupt');
    await run(roomId, { kind: 'ai', ids: [aiId] });
  }, [run, stopRun]);

  /** 현재 방의 대화를 중앙통제실 '회의록' 폴더에 저장한다. 방 대화 기록 자체는 그대로 남는다. */
  const saveMeetingNote = useCallback(async () => {
    const roomId = activeRef.current;
    const r = roomsRef.current.find((x) => x.id === roomId);
    if (!roomId || !r) return;
    const lines = loadMessages(roomId)
      .filter((m) => m.author !== 'system')
      .map((m) => ({ who: nameOf(m.author), text: m.text, at: m.at }));
    const result = await saveMeetingNoteToVault(r.name, lines);
    append(roomId, { id: newMessageId(), author: 'system', text: result.message, at: Date.now() });
  }, [append, nameOf]);

  const addRoom = useCallback((name: string, description: string) => {
    const created = createRoom(name, description, settingsRef.current.ais);
    setRooms([created, ...roomsRef.current]);
    return created;
  }, [setRooms]);

  const updateRoom = useCallback((id: string, patch: Partial<CommunityRoom>) => {
    setRooms(roomsRef.current.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, [setRooms]);

  const removeRoom = useCallback(async (id: string) => {
    if (activeRef.current === id) await openRoom(null);
    deleteRoomData(id);
    setRooms(roomsRef.current.filter((r) => r.id !== id));
  }, [openRoom, setRooms]);

  return {
    settings, setSettings, rooms, room, activeId, messages, busy,
    openRoom, sendUserMessage, callAi, stop: () => stopRun('user_stop'),
    addRoom, updateRoom, removeRoom, saveMeetingNote, newId,
  };
}
