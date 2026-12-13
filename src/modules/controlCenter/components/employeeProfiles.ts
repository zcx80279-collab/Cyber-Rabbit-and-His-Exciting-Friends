import type { AIServiceId } from '../types/controlCenter.ts';

// 직원 프로필 책 설정. 직원을 추가할 때는 그림 두 장(기본, 오른쪽 글자를 지운 것)을
// public/assets/profiles/ 에 넣고 아래에 항목 하나를 더합니다.

export interface ProfileSkill {
  /** 화면에 보이는 이름 */
  name: string;
  /** 직원이 읽을 SKILL.md의 name */
  skill: string;
  summary: string;
  usage: string;
  /** 누른 것을 그 일의 지시로 인정하는 말 */
  order: string;
  /** 실제로 실행하는 직원 */
  executor: AIServiceId;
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
    // 사용자가 정해 준 스킬만 둡니다. 실행도 본인이 합니다.
    skills: [
      {
        name: '수동 1차 분류',
        skill: 'memory-first-pass-manual',
        summary: '아직 분류하지 않은 업무 기록을 살펴보고, 나중에 다시 쓸 가치가 있는 내용을 공용 기억에 추가합니다.',
        usage: '제미나이의 자동 분류를 대신해야 할 때 사용합니다. 기존 기억을 수정하거나 삭제하지 않습니다.',
        order: '1차 분류해',
        executor: 'gemini',
      },
      {
        name: '기억 분류',
        skill: 'memory-classify',
        summary: '쌓인 업무 기록에서 경험, 결정, 문제와 해결 방법을 골라 근거와 함께 공용 기억에 추가합니다.',
        usage: '"기억 분류해"라고 요청받았을 때 실행합니다. 근거 없는 내용은 저장하지 않습니다.',
        order: '기억 분류해',
        executor: 'gemini',
      },
      {
        name: '기억 검토',
        skill: 'memory-review',
        summary: '공용 기억의 오류, 오래된 내용, 서로 충돌하는 내용을 찾아 주석과 검토 보고서로 남깁니다.',
        usage: '"기억 검토해"라고 요청받았을 때 실행합니다. 실제 내용 수정은 차차가 명확히 지시한 항목에만 합니다.',
        order: '기억 검토해',
        executor: 'gemini',
      },
    ],
  },
};

/** 기존 업무 지시 경로로 보낼 글. 직원 호출(@이름)은 그 경로가 붙입니다. 본문은 직원이 직접 읽습니다. */
export function buildSkillCommand(skill: ProfileSkill): string {
  return [
    `[스킬 실행: ${skill.name}] ${skill.order}.`,
    `먼저 ${skill.skill} 스킬 본문을 읽고(read) 그 순서대로 실행하세요.`,
    '끝나면 한 일과 못 한 일(이유 포함)을 보고하세요.',
    '기억 쓰기가 권한 때문에 거부되면 [PERMISSION_REQUIRED]와 사유를 적어 보고하세요.',
  ].join('\n');
}
