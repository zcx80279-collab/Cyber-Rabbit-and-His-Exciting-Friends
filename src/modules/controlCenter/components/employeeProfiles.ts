import type { AIServiceId } from '../types/controlCenter.ts';
import type { OfficeCharacterId } from './VillageSprite.tsx';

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
  /** 파일을 직접 여는 직원에게 알려 주는 본문 위치 */
  file?: string;
  /** SKILL.md가 아니라 옵시디언 스킬 게시판 설명을 읽는 일 */
  board?: boolean;
  /** 지시에 덧붙이는 주의 */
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
  /** 스킬이 없을 때 보여 주는 까닭 */
  noSkillReason?: string;
  /** 그림마다 책갈피·상태 자리가 다를 때만 [x0, y0, x1, y1] (1670×941 기준) */
  spots?: Partial<Record<'blue' | 'green' | 'red' | 'snap' | 'status', [number, number, number, number]>>;
}

// 붉은 책 그림 다섯 장은 자리가 같습니다.
const RED_BOOK_SPOTS: EmployeeProfile['spots'] = {
  blue: [1552, 203, 1640, 272],
  green: [1556, 492, 1648, 558],
  red: [1558, 573, 1650, 642],
  snap: [1550, 362, 1668, 462],
  status: [1098, 287, 1290, 337],
};

// 뮤즈 프로필 책 좌표 (1670×941 기준)
const MUSE_BOOK_SPOTS: EmployeeProfile['spots'] = {
  blue: [1560, 255, 1655, 320],
  green: [1556, 520, 1650, 580],
  red: [1558, 590, 1652, 650],
  snap: [1550, 365, 1668, 485],
  status: [1095, 295, 1285, 342],
};

// 스킬은 옵시디언 스킬 게시판·분담표를 따릅니다. 직원이 OS 안에서 본문을 읽을 수 있는 것만 넣습니다.
const CONTROL = 'D:\\OS 중앙통제실\\';

const firstPass = (executor: AIServiceId, file?: string): ProfileSkill => ({
  name: '수동 1차 분류',
  skill: 'memory-first-pass-manual',
  summary: '제미나이가 하지 못할 때, 아직 분류하지 않은 업무 기록을 살펴 공용 기억에 추가합니다.',
  usage: '제미나이의 자동 분류를 대신해야 할 때 사용합니다. 기존 기억을 수정하거나 삭제하지 않습니다.',
  order: '1차 분류해',
  executor,
  file,
});

export const EMPLOYEE_PROFILES: Partial<Record<OfficeCharacterId, EmployeeProfile>> = {
  muse: {
    image: '/assets/profiles/muse.webp',
    blankImage: '/assets/profiles/muse-blank.webp',
    name: '뮤즈',
    subtitle: 'Muse · 보라돌이',
    role: '마스코트',
    duties: ['마스코트'],
    skills: [],
    noSkillReason: '우체통 기획안을 지키는 마스코트입니다',
    spots: MUSE_BOOK_SPOTS,
  },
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
  gpt: {
    image: '/assets/profiles/gpt.webp',
    blankImage: '/assets/profiles/gpt-blank.webp',
    name: 'GPT',
    subtitle: 'GPT',
    role: '업무 총괄 부장',
    duties: ['업무 지시서 기반 작업', '자료 조사·보조 정리', '핵심 분석·기획·종합 검토'],
    skills: [firstPass('gpt')],
    spots: RED_BOOK_SPOTS,
  },
  gemini_work: {
    image: '/assets/profiles/gemini-work.webp',
    blankImage: '/assets/profiles/gemini-work-blank.webp',
    name: '제미나이 워크',
    subtitle: 'Gemini Work',
    role: '통합팀 업무 지원',
    duties: ['일반·개발 업무 지원', '자료 조사·교차 검증', '코드 보조·테스트 검증'],
    skills: [],
    noSkillReason: '스킬 문서를 읽는 기능이 아직 없습니다',
    spots: RED_BOOK_SPOTS,
  },
  tosuni: {
    image: '/assets/profiles/tosuni.webp',
    blankImage: '/assets/profiles/tosuni-blank.webp',
    name: '토순이',
    subtitle: 'Tosuni',
    role: '검수 담당',
    duties: ['검수 의견 종합', '교차 검증', '보고서 정리·보고'],
    skills: [
      {
        name: '수정 결과 검수 체크리스트',
        skill: '수정 결과 검수 체크리스트',
        summary: '수정한 것이 정말 되는지 점검표로 확인합니다.',
        usage: '작업이 끝났다고 보고하기 전에 사용합니다. 확인하지 못한 항목은 "미검증"으로 적습니다.',
        order: '검수 체크리스트로 점검해',
        executor: 'tosuni',
        board: true,
      },
    ],
    spots: RED_BOOK_SPOTS,
  },
  antigravity: {
    image: '/assets/profiles/antigravity.webp',
    blankImage: '/assets/profiles/antigravity-blank.webp',
    name: 'Antigravity',
    subtitle: 'Antigravity',
    role: '코딩팀 개발 담당',
    duties: ['개발·분석·구현', '자료 조사·종합 검토', '옵시디언 기록·스킬 정리'],
    skills: [
      {
        name: '개발 일지 정리',
        skill: 'os-dev-journal',
        summary: '최신 인수인계서를 작업별로 쉽게 요약해 옵시디언 개발일지에 기록합니다.',
        usage: '"개발 일지 정리해 줘"라고 할 때 사용합니다. 이미 적은 내용은 다시 적지 않습니다.',
        order: '개발 일지 정리해',
        executor: 'antigravity',
        file: CONTROL + '스킬\\개발일지\\SKILL.md',
      },
      {
        name: '개발 결과 기록',
        skill: 'obsidian-result-logger',
        summary: '마친 개발 작업의 최종 결과를 옵시디언 결과판에 표준 형식으로 남깁니다.',
        usage: '개발 작업을 마쳤을 때 사용합니다.',
        order: '개발 결과를 기록해',
        executor: 'antigravity',
        file: CONTROL + '스킬\\옵시디언_결과기록\\SKILL.md',
      },
      {
        name: '스킬 문서 정리·분류',
        skill: '스킬 문서 정리·분류',
        summary: 'AI가 따라야 할 지시 문서를 모아 분류합니다.',
        usage: '새 규칙이 생기거나 오래된 내용을 고칠 때 사용합니다.',
        order: '스킬 문서를 정리해',
        executor: 'antigravity',
        board: true,
        file: CONTROL + '스킬게시판\\스킬 문서 정리·분류.md',
      },
      firstPass('antigravity', CONTROL + '스킬\\1차분류_수동\\SKILL.md'),
    ],
    spots: RED_BOOK_SPOTS,
  },
  claude: {
    image: '/assets/profiles/claude.webp',
    blankImage: '/assets/profiles/claude-blank.webp',
    name: 'Claude',
    subtitle: 'Claude',
    role: '코딩팀 팀장',
    duties: ['개발·분석·구현', '자료 조사·보조 정리', '핵심 분석·기획·종합 검토'],
    skills: [
      {
        ...firstPass('claude', CONTROL + '스킬\\1차분류_수동\\SKILL.md'),
        note: '명령은 본문에 적힌 모양 그대로 실행하세요. classifier.off 파일을 만들고 지우는 단계는 권한이 없으니 건너뛰고 보고에 적으세요.',
      },
      {
        name: '개발 결과 기록',
        skill: 'obsidian-result-logger',
        summary: '마친 개발 작업의 최종 결과를 옵시디언 개발일지에 남깁니다. 현황판 갱신은 하지 않습니다.',
        usage: '개발 작업을 마쳤을 때 사용합니다.',
        order: '개발 결과를 기록해',
        executor: 'claude',
        file: CONTROL + '스킬\\옵시디언_결과기록\\SKILL.md',
        note: '개발일지 파일만 쓰세요. 현황판·대시보드 갱신(4·5단계)은 권한이 없으니 하지 말고 못 한 일로 보고하세요.',
      },
    ],
    spots: RED_BOOK_SPOTS,
  },
};

/** 기존 업무 지시 경로로 보낼 글. 직원 호출(@이름)은 그 경로가 붙입니다. 본문은 직원이 직접 읽습니다. */
export function buildSkillCommand(skill: ProfileSkill): string {
  return [
    `[스킬 실행: ${skill.name}] ${skill.order}.`,
    skill.board
      ? `먼저 스킬 게시판의 "${skill.skill}" 설명을 읽고(board) 그 순서대로 실행하세요.`
      : `먼저 ${skill.skill} 스킬 본문을 읽고(read) 그 순서대로 실행하세요.`,
    ...(skill.file ? [`본문 파일: ${skill.file}`] : []),
    ...(skill.note ? [skill.note] : []),
    '끝나면 한 일과 못 한 일(이유 포함)을 보고하세요.',
    '기억 쓰기가 권한 때문에 거부되면 [PERMISSION_REQUIRED]와 사유를 적어 보고하세요.',
  ].join('\n');
}
