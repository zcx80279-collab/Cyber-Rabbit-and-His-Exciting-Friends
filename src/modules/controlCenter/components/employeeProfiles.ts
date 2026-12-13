import type { AIServiceId } from '../types/controlCenter.ts';

// 직원 프로필 책 설정. 직원을 추가할 때는 그림 두 장(기본, 오른쪽 글자를 지운 것)을
// public/assets/profiles/ 에 넣고 아래에 항목 하나를 더합니다.

export interface ProfileSkill {
  /** 스킬게시판 설명 파일 이름 */
  name: string;
  /** 실제로 실행하는 직원 */
  executor: AIServiceId;
  /** 화면에 덧붙일 안내 */
  note?: string;
}

export interface EmployeeProfile {
  /** 기본 페이지 그림 (이름·역할·담당 업무가 그려져 있음) */
  image: string;
  /** 스킬·준비 중 페이지 그림 (역할·담당 업무 자리가 빈 종이) */
  blankImage: string;
  name: string;
  subtitle: string;
  role: string;
  duties: string[];
  skills: ProfileSkill[];
}

export const EMPLOYEE_PROFILES: Partial<Record<AIServiceId, EmployeeProfile>> = {
  gemini: {
    image: '/assets/profiles/gemini.webp',
    blankImage: '/assets/profiles/gemini-blank.webp',
    name: '제미나이',
    subtitle: 'Gemini · 잉어',
    role: '구글 서비스 전담 및 자료 관리',
    duties: ['구글 서비스 연동', '자료 조사 및 정리', '구글 문서 및 드라이브 관리'],
    skills: [
      { name: '구글 연동', executor: 'gemini_work' },
      {
        name: '일정·달력 자동 연동',
        executor: 'gemini_work',
        note: 'AI가 할 수 있는 것은 일정 확인까지입니다.',
      },
      { name: '스킬 문서 정리·분류', executor: 'antigravity' },
    ],
  },
};

export interface BoardSkill {
  name: string;
  summary: string;
  status: string;
  body: string;
}

/** 기존 업무 지시 경로로 보낼 글. 직원 호출(@이름)은 그 경로가 붙입니다. 본문의 @는 다른 직원 호출로 읽히지 않게 바꿉니다. */
export function buildSkillCommand(skill: BoardSkill): string {
  return [
    `[스킬 실행: ${skill.name}]`,
    '아래 스킬 설명을 읽고 지금 실행해 주세요. 삭제·수정·게시는 대상을 먼저 확인하고, 필요한 정보가 없으면 물어보세요.',
    '끝나면 어느 단계를 했고 무엇을 못 했는지(이유 포함) 보고해 주세요.',
    '',
    skill.body.replaceAll('@', '＠'),
  ].join('\n');
}
