import { useEffect, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { AIAgentConfig, AIServiceId, ConnectionStatus, WorkStatus } from '../types/controlCenter.ts';
import { getWorkStatusTone } from './controlCenterAssets.ts';
import { buildSkillCommand, type EmployeeProfile } from './employeeProfiles.ts';
import type { OfficeCharacterId } from './VillageSprite.tsx';

type Page = 'profile' | 'skills' | 'order';

export interface ProfileBookSubject {
  id: OfficeCharacterId;
  name: string;
  connectionStatus: ConnectionStatus;
  workStatus: WorkStatus;
  statusLabelOverride?: string;
}

interface EmployeeProfileBookProps {
  profile: EmployeeProfile;
  agent: ProfileBookSubject;
  agents: AIAgentConfig[];
  isRunning: boolean;
  onClose: () => void;
  onSendOrder: (text: string) => void;
  onUseSkill: (executor: AIServiceId, text: string) => void;
}

// 책 그림(1670×941) 안의 위치. 모두 %라서 창 크기가 바뀌어도 그림과 함께 움직입니다.
const BOOK_W = 1670;
const BOOK_H = 941;
const area = (x0: number, y0: number, x1: number, y1: number): CSSProperties => ({
  left: `${(x0 / BOOK_W) * 100}%`,
  top: `${(y0 / BOOK_H) * 100}%`,
  width: `${((x1 - x0) / BOOK_W) * 100}%`,
  height: `${((y1 - y0) / BOOK_H) * 100}%`,
});

const SPOTS = {
  blue: area(1560, 220, 1662, 284),
  green: area(1556, 514, 1640, 578),
  red: area(1560, 586, 1644, 652),
  snap: area(1592, 396, 1668, 466),
  status: area(1096, 297, 1283, 343),
  command: area(1300, 300, 1420, 342),
  page: area(894, 348, 1396, 702),
};

const font = (px: number): CSSProperties => ({ fontSize: `${(px / BOOK_W) * 100}cqw` });
const SERIF = '"Nanum Myeongjo", "Noto Serif KR", "Batang", serif';

export function EmployeeProfileBook({
  profile,
  agent,
  agents,
  isRunning,
  onClose,
  onSendOrder,
  onUseSkill,
}: EmployeeProfileBookProps) {
  const [page, setPage] = useState<Page>('profile');
  const [order, setOrder] = useState('');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const spot = (key: keyof typeof SPOTS & keyof NonNullable<EmployeeProfile['spots']>) => {
    const own = profile.spots?.[key];
    return own ? area(...own) : SPOTS[key];
  };

  const connected = agent.connectionStatus === '연결됨';
  const statusLabel = agent.statusLabelOverride ?? (connected ? agent.workStatus : agent.connectionStatus);
  const statusDot = getWorkStatusTone(connected ? agent.workStatus : (agent.connectionStatus as '미연결' | '오류')).dot;

  const isMascot = agent.id === 'muse';
  const orderBlock = isMascot
    ? '마스코트는 직접 업무 지시를 받지 않습니다'
    : !connected
      ? `${agent.name} 미연결`
      : isRunning
        ? '다른 업무 실행 중'
        : '';
  const sendOrder = () => {
    if (orderBlock || !order.trim()) return;
    onSendOrder(order.trim());
    onClose();
  };

  const hotspot = (label: string, spot: CSSProperties, onClick: () => void, pressed?: boolean) => (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={onClick}
      style={spot}
      className="absolute cursor-pointer rounded-md transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-amber-300"
    />
  );

  // 창 안에 두면 창 조작 버튼이 책 위로 겹치므로 화면 맨 위에 띄웁니다.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${profile.name} 프로필 (${profile.subtitle}, ${profile.role})`}
      className="fixed inset-0 z-[100000] select-none"
      style={{ containerType: 'inline-size', fontFamily: SERIF }}
    >
        <img
          src={page === 'profile' ? profile.image : profile.blankImage}
          alt={page === 'profile' ? `${profile.name}: ${profile.role}. ${profile.duties.join(', ')}` : ''}
          draggable={false}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* 그림의 고정 상태 문구를 실제 상태로 덮습니다. */}
        <div
          role="status"
          style={{ ...spot('status'), ...font(23) }}
          className="absolute flex items-center justify-center gap-[0.5em] whitespace-nowrap rounded-full border border-[#cdb47c] bg-[#fdf3dc] font-bold text-[#4a2f1b]"
        >
          <span className={`h-[0.7em] w-[0.7em] rounded-full ${statusDot}`} />
          {statusLabel}
        </div>

        {page === 'profile' && (
          <button
            type="button"
            onClick={() => setPage('order')}
            style={{ ...SPOTS.command, ...font(18) }}
            className="absolute cursor-pointer whitespace-nowrap rounded border border-[#a9814a] bg-[#f6e3bd] font-bold text-[#4a2f1b] shadow-sm hover:bg-[#ffedc6]"
          >
            ✉ 업무 지시
          </button>
        )}

        {page === 'order' && (
          <div style={SPOTS.page} className="absolute flex flex-col gap-[0.5cqw] text-[#4a2f1b]">
            <div className="flex shrink-0 border-b border-dashed border-[#b08d57] pb-[0.3cqw]">
              <span style={font(19)} className="rounded-sm bg-[#9a3f2a] px-[0.9em] py-[0.1em] font-bold text-[#fdf3dc]">
                업무 지시
              </span>
            </div>
            <textarea
              value={order}
              onChange={(e) => setOrder(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                sendOrder();
              }}
              autoFocus
              aria-label={`${agent.name}에게 지시할 내용`}
              placeholder={`${agent.name}에게 지시할 내용을 적어 주세요`}
              style={font(19)}
              className="h-[45%] w-full shrink-0 select-text resize-none rounded border border-[#b08d57] bg-[#fff9ea]/80 p-[0.6em] leading-snug outline-none focus:border-[#9a3f2a]"
            />
            <div className="flex w-[78%] items-center justify-between gap-[0.6cqw]">
              <span style={font(14)} className="text-[#8a6a43]">{orderBlock || 'Enter 보내기 · Shift+Enter 줄바꿈'}</span>
              <button
                type="button"
                disabled={Boolean(orderBlock) || !order.trim()}
                onClick={sendOrder}
                style={font(19)}
                className="shrink-0 cursor-pointer rounded border-[0.15em] border-double border-[#f3d9a4] bg-[#9a3f2a] px-[1.2em] py-[0.2em] font-bold text-[#fdf0d2] shadow-md hover:bg-[#b24a31] disabled:cursor-default disabled:bg-[#b9a68a]"
              >
                보내기
              </button>
            </div>
          </div>
        )}

        {page === 'skills' && (
          <div style={SPOTS.page} className="absolute flex flex-col text-[#4a2f1b]">
            <div className="flex shrink-0 border-b border-dashed border-[#b08d57] pb-[0.3cqw]">
              <span style={font(19)} className="rounded-sm bg-[#7a4f2e] px-[0.9em] py-[0.1em] font-bold text-[#fdf3dc]">
                담당 스킬
              </span>
            </div>

            {profile.skills.length === 0 && (
              <p style={font(21)} className="py-[1cqw] text-center text-[#8a6a43]">{profile.noSkillReason ?? '등록된 스킬이 없습니다'}</p>
            )}

            <ul className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
              {profile.skills.map((entry) => {
                const executor = agents.find((a) => a.id === entry.executor);
                const reason = !executor || executor.connectionStatus !== '연결됨'
                  ? `${executor?.name ?? '담당 직원'} 미연결`
                  : isRunning
                    ? '다른 업무 실행 중'
                    : '';
                return (
                  <li key={entry.skill} className="flex items-center gap-[0.6cqw] border-b border-dashed border-[#c9a873] py-[0.2cqw]">
                    <div className="min-w-0 flex-1" title={`${entry.summary}\n\n${entry.usage}`}>
                      <p style={font(21)} className="truncate font-bold leading-tight">✦ {entry.name}</p>
                      <p style={font(15)} className="line-clamp-2 leading-tight">{entry.summary}</p>
                      <p style={font(13)} className="truncate leading-tight text-[#8a6a43]">{reason || entry.usage}</p>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(reason)}
                      onClick={() => {
                        if (!executor) return;
                        onUseSkill(executor.id, buildSkillCommand(entry));
                        onClose();
                      }}
                      aria-label={`${entry.name} 스킬 사용`}
                      style={font(18)}
                      className="h-[3.6em] w-[3.6em] shrink-0 cursor-pointer rounded-full border-[0.18em] border-double border-[#f3d9a4] bg-[#9a3f2a] font-bold text-[#fdf0d2] shadow-md transition hover:rotate-[-8deg] hover:bg-[#b24a31] disabled:cursor-default disabled:bg-[#b9a68a] disabled:hover:rotate-0"
                    >
                      사용
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {hotspot('프로필 나가기', spot('blue'), onClose)}
        {hotspot('스킬 모음', spot('green'), () => setPage((v) => (v === 'skills' ? 'profile' : 'skills')), page === 'skills')}
        {hotspot('업무 지시', spot('red'), () => setPage((v) => (v === 'order' ? 'profile' : 'order')), page === 'order')}
        {hotspot('프로필 닫기', spot('snap'), onClose)}
    </div>,
    document.body,
  );
}
