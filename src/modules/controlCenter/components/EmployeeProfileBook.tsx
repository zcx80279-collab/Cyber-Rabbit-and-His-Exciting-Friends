import { useEffect, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { AIAgentConfig, AIServiceId } from '../types/controlCenter.ts';
import { getWorkStatusTone } from './controlCenterAssets.ts';
import { buildSkillCommand, type BoardSkill, type EmployeeProfile, type ProfileSkill } from './employeeProfiles.ts';

type Page = 'profile' | 'skills' | 'soon';

interface EmployeeProfileBookProps {
  profile: EmployeeProfile;
  agent: AIAgentConfig;
  agents: AIAgentConfig[];
  isRunning: boolean;
  onClose: () => void;
  onOpenCommand: () => void;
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
  page: area(894, 352, 1392, 694),
};

const font = (px: number): CSSProperties => ({ fontSize: `${(px / BOOK_W) * 100}cqw` });
const SERIF = '"Nanum Myeongjo", "Noto Serif KR", "Batang", serif';

async function loadSkills(): Promise<BoardSkill[]> {
  const res = await fetch('/api/control-center/skills', { credentials: 'same-origin', cache: 'no-store' });
  const data = await res.json();
  if (!res.ok || !Array.isArray(data?.skills)) throw new Error('skills');
  return data.skills;
}

export function EmployeeProfileBook({
  profile,
  agent,
  agents,
  isRunning,
  onClose,
  onOpenCommand,
  onUseSkill,
}: EmployeeProfileBookProps) {
  const [page, setPage] = useState<Page>('profile');
  const [skills, setSkills] = useState<BoardSkill[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (page !== 'skills') return;
    let alive = true;
    setNotice('');
    loadSkills()
      .then((next) => alive && setSkills(next))
      .catch(() => alive && setNotice('스킬 게시판을 읽지 못했습니다.'));
    return () => {
      alive = false;
    };
  }, [page]);

  // 누르는 순간 게시판을 다시 읽어 최신 내용으로 지시합니다.
  const runSkill = async (entry: ProfileSkill, executor: AIAgentConfig) => {
    setNotice('');
    try {
      const latest = (await loadSkills()).find((s) => s.name === entry.name);
      if (!latest) {
        setNotice(`'${entry.name}' 설명을 게시판에서 찾지 못했습니다.`);
        return;
      }
      onUseSkill(executor.id, buildSkillCommand(latest));
      onClose();
    } catch {
      setNotice('스킬 게시판을 읽지 못해 실행하지 않았습니다.');
    }
  };

  const connected = agent.connectionStatus === '연결됨';
  const statusLabel = connected ? agent.workStatus : agent.connectionStatus;
  const statusDot = getWorkStatusTone(connected ? agent.workStatus : (agent.connectionStatus as '미연결' | '오류')).dot;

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

  const others = (skills ?? []).filter((s) => !profile.skills.some((p) => p.name === s.name));

  // 창 안에 두면 창 조작 버튼이 책 위로 겹치므로 화면 맨 위에 띄웁니다.
  return createPortal(
    <div
      className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/75 p-2"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${profile.name} 프로필 (${profile.subtitle}, ${profile.role})`}
        onClick={(e) => e.stopPropagation()}
        className="relative select-none"
        style={{
          width: `min(96vw, calc(94vh * ${BOOK_W} / ${BOOK_H}))`,
          aspectRatio: `${BOOK_W} / ${BOOK_H}`,
          containerType: 'inline-size',
          fontFamily: SERIF,
        }}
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
          style={{ ...SPOTS.status, ...font(23) }}
          className="absolute flex items-center justify-center gap-[0.5em] whitespace-nowrap rounded-full border border-[#cdb47c] bg-[#fdf3dc] font-bold text-[#4a2f1b]"
        >
          <span className={`h-[0.7em] w-[0.7em] rounded-full ${statusDot}`} />
          {statusLabel}
        </div>

        {page === 'profile' && (
          <button
            type="button"
            onClick={onOpenCommand}
            style={{ ...SPOTS.command, ...font(18) }}
            className="absolute cursor-pointer whitespace-nowrap rounded border border-[#a9814a] bg-[#f6e3bd] font-bold text-[#4a2f1b] shadow-sm hover:bg-[#ffedc6]"
          >
            ✉ 업무 지시
          </button>
        )}

        {page === 'soon' && (
          <div style={{ ...SPOTS.page, ...font(30) }} className="absolute flex flex-col items-center justify-center text-[#6b472a]">
            <span aria-hidden="true">✦</span>
            <span className="font-bold">준비 중</span>
          </div>
        )}

        {page === 'skills' && (
          <div style={SPOTS.page} className="absolute flex flex-col text-[#4a2f1b]">
            <div className="flex shrink-0 items-center justify-between border-b border-dashed border-[#b08d57] pb-[0.3cqw]">
              <span style={font(22)} className="rounded-sm bg-[#7a4f2e] px-[0.9em] py-[0.15em] font-bold text-[#fdf3dc]">
                {showAll ? '전체 스킬' : '담당 스킬'}
              </span>
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                style={font(17)}
                className="cursor-pointer underline decoration-dotted underline-offset-4 hover:text-[#8a3b1c]"
              >
                {showAll ? '담당만 보기' : '전체 보기'}
              </button>
            </div>

            {notice && (
              <p role="alert" style={font(17)} className="shrink-0 font-bold text-[#a3321f]">
                {notice}
              </p>
            )}

            <ul className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
              {profile.skills.map((entry) => {
                const info = skills?.find((s) => s.name === entry.name);
                const executor = agents.find((a) => a.id === entry.executor);
                const reason = !info
                  ? skills
                    ? '게시판에 설명이 없음'
                    : '불러오는 중'
                  : !executor || executor.connectionStatus !== '연결됨'
                    ? `${executor?.name ?? '담당 직원'} 미연결`
                    : isRunning
                      ? '다른 업무 실행 중'
                      : '';
                return (
                  <li key={entry.name} className="flex items-center gap-[0.6cqw] border-b border-dashed border-[#c9a873] py-[0.5cqw]">
                    <div className="min-w-0 flex-1" title={info ? `${info.summary}\n\n지금 상태: ${info.status}` : entry.name}>
                      <p style={font(24)} className="truncate font-bold">
                        ✦ {entry.name}
                        {entry.executor !== agent.id && (
                          <span style={font(15)} className="ml-[0.5em] font-normal text-[#8a6a43]">
                            {executor?.name ?? entry.executor}가 실행
                          </span>
                        )}
                      </p>
                      <p style={font(19)} className="truncate">{info?.summary}</p>
                      <p style={font(16)} className="line-clamp-2 leading-snug text-[#8a6a43]">
                        {reason || entry.note || (info?.status ? `지금 상태: ${info.status}` : '')}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(reason)}
                      onClick={() => executor && void runSkill(entry, executor)}
                      aria-label={`${entry.name} 스킬 사용`}
                      style={font(18)}
                      className="h-[3.6em] w-[3.6em] shrink-0 cursor-pointer rounded-full border-[0.18em] border-double border-[#f3d9a4] bg-[#9a3f2a] font-bold text-[#fdf0d2] shadow-md transition hover:rotate-[-8deg] hover:bg-[#b24a31] disabled:cursor-default disabled:bg-[#b9a68a] disabled:hover:rotate-0"
                    >
                      사용
                    </button>
                  </li>
                );
              })}
              {showAll &&
                others.map((skill) => (
                  <li key={skill.name} title={skill.summary} className="border-b border-dashed border-[#c9a873] py-[0.4cqw]">
                    <p style={font(19)} className="truncate font-bold">
                      {skill.name}
                      <span style={font(14)} className="ml-[0.5em] font-normal text-[#8a6a43]">담당 아님</span>
                    </p>
                    <p style={font(15)} className="truncate">{skill.summary}</p>
                  </li>
                ))}
            </ul>
          </div>
        )}

        {hotspot('기본 프로필', SPOTS.blue, () => setPage('profile'), page === 'profile')}
        {hotspot('스킬 모음', SPOTS.green, () => setPage('skills'), page === 'skills')}
        {hotspot('준비 중', SPOTS.red, () => setPage('soon'), page === 'soon')}
        {hotspot('프로필 닫기', SPOTS.snap, onClose)}
      </div>
    </div>,
    document.body,
  );
}
