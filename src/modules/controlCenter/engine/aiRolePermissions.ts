import type {
  AIServiceId,
  AgentDetailedSettings,
  AgentExternalAccessPermissions,
  AgentWorkPermissions,
} from '../types/controlCenter.ts';

export type RestrictedCapability =
  | 'direct_coding'
  | 'independent_coding'
  | 'computer_control'
  | 'local_drive_access'
  | 'github_access';

export interface AgentRolePolicy {
  serviceId: AIServiceId;
  displayName: string;
  primaryRole: string;
  allowedWorkSummary: readonly string[];
  excludedWorkSummary: readonly string[];
  deniedCapabilities: readonly RestrictedCapability[];
  allowsAuxiliaryCodeEdit?: boolean;
  /** When true, formal task assignment & code modification are blocked (standby hold). */
  standbyHold?: boolean;
  defaultWorkPermissions: AgentWorkPermissions;
  defaultExternalAccess: AgentExternalAccessPermissions;
}

export const MAILBOX_ROLE_POLICY = {
  roleTitle: '업무 전달 및 관리',
  allowedActions: [
    '사용자 명령 접수',
    '담당 AI에게 명령 전달',
    'AI의 작업 결과 및 보고 수신',
    '작업 진행 상황 관리',
    '결과물 및 파일 수집·정리·관리',
    '사용자에게 진행 상황 및 완료 알림 전달',
  ],
  deniedActions: [
    '전달받은 업무를 직접 수행하는 행위',
    '사용자 지시 없이 새로운 업무를 생성하는 행위',
    '사용자 명령을 임의로 변경하는 행위',
    '권한이 없는 AI에게 업무를 배정하는 행위',
  ],
} as const;

export const AI_ROLE_POLICIES: Partial<Record<AIServiceId, AgentRolePolicy>> = {
  gpt: {
    serviceId: 'gpt',
    displayName: 'GPT',
    primaryRole: '검색 · 검수 · 이미지 생성 (최우선) / 개발 참여 가능',
    allowedWorkSummary: [
      '인터넷 검색 및 자료 조사 (최우선)',
      '다른 AI의 작업 결과 검수 (최우선)',
      '이미지 생성 및 수정 (최우선)',
      '구글 드라이브 접근 및 관리',
      '필요시 개발 업무 대체 투입 가능',
    ],
    excludedWorkSummary: [],
    deniedCapabilities: [],
    allowsAuxiliaryCodeEdit: true,
    defaultWorkPermissions: {
      webSearch: true,
      imageGeneration: true,
      coding: true,
      programExecution: true,
      fileRead: true,
      fileWrite: true,
      agentCollaboration: true,
      noSmallTalk: false,
    },
    defaultExternalAccess: {
      github: true,
      googleDrive: true,
      driveC: true,
      driveD: true,
    },
  },
  gemini: {
    serviceId: 'gemini',
    displayName: 'Gemini',
    primaryRole: 'Google 서비스 및 검색·자료 조사 전담',
    allowedWorkSummary: [
      '구글 드라이브, 문서, 스프레드시트, 슬라이드, Gmail, 캘린더 등 Google 서비스 업무',
      '인터넷 검색 및 자료 조사 전담',
    ],
    excludedWorkSummary: [
      '개발 업무 자동 배정 제외 (개발을 위한 추가 인증 및 권한 요청 중단)',
    ],
    deniedCapabilities: ['direct_coding', 'github_access'],
    allowsAuxiliaryCodeEdit: false,
    defaultWorkPermissions: {
      webSearch: true,
      imageGeneration: false,
      coding: false,
      programExecution: false,
      fileRead: true,
      fileWrite: false,
      agentCollaboration: true,
      noSmallTalk: false,
    },
    defaultExternalAccess: {
      github: false,
      googleDrive: true,
      driveC: false,
      driveD: false,
    },
  },
  gemini_work: {
    serviceId: 'gemini_work',
    displayName: '제미나이 워크',
    primaryRole: 'Google 서비스 및 검색·자료 조사 전담',
    allowedWorkSummary: [
      '구글 드라이브, 문서, 스프레드시트, 슬라이드 관리 (최우선)',
      'Gmail, 구글 캘린더 등 구글 서비스 관련 업무 (최우선)',
      '인터넷 검색 및 자료 조사 전담',
    ],
    excludedWorkSummary: [
      '개발 업무 자동 배정 제외 (개발을 위한 추가 인증 및 권한 요청 중단)',
    ],
    deniedCapabilities: ['direct_coding', 'github_access'],
    allowsAuxiliaryCodeEdit: false,
    defaultWorkPermissions: {
      webSearch: true,
      imageGeneration: false,
      coding: false,
      programExecution: false,
      fileRead: true,
      fileWrite: false,
      agentCollaboration: true,
      noSmallTalk: false,
    },
    defaultExternalAccess: {
      github: false,
      googleDrive: true,
      driveC: false,
      driveD: false,
    },
  },
  // 토순이: 유료 키 보유 직원. 세부 역할·권한은 사용자가 따로 조정할 예정이라 임시로 같은 값을 둔다.
  tosuni: {
    serviceId: 'tosuni',
    displayName: '토순이',
    primaryRole: 'Google 서비스 및 검색·자료 조사 전담',
    allowedWorkSummary: [
      '구글 드라이브, 문서, 스프레드시트, 슬라이드 관리 (최우선)',
      'Gmail, 구글 캘린더 등 구글 서비스 관련 업무 (최우선)',
      '인터넷 검색 및 자료 조사 전담',
    ],
    excludedWorkSummary: [
      '개발 업무 자동 배정 제외 (개발을 위한 추가 인증 및 권한 요청 중단)',
    ],
    deniedCapabilities: ['direct_coding', 'github_access'],
    allowsAuxiliaryCodeEdit: false,
    defaultWorkPermissions: {
      webSearch: true,
      imageGeneration: false,
      coding: false,
      programExecution: false,
      fileRead: true,
      fileWrite: false,
      agentCollaboration: true,
      noSmallTalk: false,
    },
    defaultExternalAccess: {
      github: false,
      googleDrive: true,
      driveC: false,
      driveD: false,
    },
  },
  antigravity: {
    serviceId: 'antigravity',
    displayName: 'Antigravity',
    primaryRole: '개발 업무 (최우선) / 필요시 타 분야 수행 가능',
    allowedWorkSummary: [
      '코드 작성, 수정 및 디버깅 (최우선)',
      '테스트 및 빌드 검증 (최우선)',
      '필요시 자료 조사 등 타 분야 업무 수행 가능',
    ],
    excludedWorkSummary: [],
    deniedCapabilities: [],
    allowsAuxiliaryCodeEdit: true,
    defaultWorkPermissions: {
      webSearch: true,
      imageGeneration: false,
      coding: true,
      programExecution: true,
      fileRead: true,
      fileWrite: true,
      agentCollaboration: true,
      noSmallTalk: false,
    },
    defaultExternalAccess: {
      github: true,
      googleDrive: false,
      driveC: true,
      driveD: true,
    },
  },
  claude: {
    serviceId: 'claude',
    displayName: 'Claude Code',
    primaryRole: '개발 업무 (최우선) / 필요시 타 분야 수행 가능',
    allowedWorkSummary: [
      '코드 작성, 리팩토링 및 아키텍처 설계 (최우선)',
      '테스트 및 빌드 검증 (최우선)',
      '필요시 자료 조사 등 타 분야 업무 수행 가능',
    ],
    excludedWorkSummary: [],
    deniedCapabilities: [],
    allowsAuxiliaryCodeEdit: true,
    defaultWorkPermissions: {
      webSearch: true,
      imageGeneration: false,
      coding: true,
      programExecution: true,
      fileRead: true,
      fileWrite: true,
      agentCollaboration: true,
      noSmallTalk: false,
    },
    defaultExternalAccess: {
      github: true,
      googleDrive: false,
      driveC: true,
      driveD: true,
    },
  },
  cezar: {
    serviceId: 'cezar',
    displayName: 'Cezar',
    primaryRole: '멀티 에이전트 개발 오케스트레이션 (최우선)',
    allowedWorkSummary: [
      'Git Worktree 격리 기반 병렬 개발 작업 (최우선)',
      'Claude/Gemini 등 멀티 에이전트 작업 조율',
    ],
    excludedWorkSummary: [],
    deniedCapabilities: [],
    allowsAuxiliaryCodeEdit: true,
    defaultWorkPermissions: {
      webSearch: false,
      imageGeneration: false,
      coding: true,
      programExecution: true,
      fileRead: true,
      fileWrite: true,
      agentCollaboration: true,
      noSmallTalk: false,
    },
    defaultExternalAccess: {
      github: true,
      googleDrive: false,
      driveC: true,
      driveD: true,
    },
  },
};

const GITHUB_PATTERNS = [
  /\bgithub\.com\b/i,
  /\bgit\s+(?:clone|push|commit|pull|checkout|merge|rebase)\b/i,
  /깃허브|깃헙|github\s*(?:저장소|리포|레포|푸시|커밋|pr|이슈|접근|개발)/i,
  /저장소(?:에|를)?\s*(?:직접\s*)?(?:접근|푸시|커밋|클론)/i,
];

const LOCAL_DRIVE_PATTERNS = [
  /(?:^|[\s"'`(])[cd]:\\/i,
  /[cd]\s*드라이브/i,
  /로컬\s*(?:드라이브|디스크|파일\s*(?:열람|읽기|수정|삭제|생성|접근|관리))/i,
  /로컬\s*경로(?:에|를)?\s*(?:접근|열람|수정|저장)/i,
];

const COMPUTER_CONTROL_PATTERNS = [
  /컴퓨터\s*(?:직접\s*)?조작/i,
  /(?:터미널|파워쉘|powershell|cmd|명령\s*프롬프트|셸)\s*(?:명령\s*)?실행/i,
  /프로그램(?:을|를)?\s*직접\s*실행/i,
  /(?:마우스|키보드)\s*(?:조작|클릭|입력)/i,
];

const DIRECT_CODING_PATTERNS = [
  /직접\s*코딩/i,
  /소스\s*코드\s*(?:작성|수정|구현|편집)/i,
  /코드(?:를|을)?\s*(?:직접\s*)?(?:작성|수정|구현|리팩토링)/i,
  /(?:독립적(?:인|으로)?\s*)?(?:프로그램|앱|애플리케이션|기능)\s*(?:신규\s*)?개발/i,
  /(?:신규\s*)?(?:모듈|함수|클래스|컴포넌트)\s*(?:코드\s*)?(?:작성|구현)/i,
];

const AUXILIARY_CODE_EDIT_PATTERNS = [
  /보조\s*수정/i,
  /다른\s*ai(?:가|에서)\s*작성한/i,
  /개발\s*결과물(?:의|을|를)?\s*(?:보조\s*)?(?:수정|보완|정리)/i,
];

const REVIEW_ONLY_PATTERNS = [
  /검수|리뷰|검토|점검|평가|피드백/,
];

export function detectRequestedCapabilities(
  prompt: string,
  contextMessages?: ReadonlyArray<{ from: string; content: string }>
): Set<RestrictedCapability> {
  const text = prompt.trim();
  const detected = new Set<RestrictedCapability>();
  if (!text) return detected;

  if (GITHUB_PATTERNS.some((re) => re.test(text))) {
    detected.add('github_access');
  }
  if (LOCAL_DRIVE_PATTERNS.some((re) => re.test(text))) {
    detected.add('local_drive_access');
  }
  if (COMPUTER_CONTROL_PATTERNS.some((re) => re.test(text))) {
    detected.add('computer_control');
  }

  const matchesCoding = DIRECT_CODING_PATTERNS.some((re) => re.test(text));
  if (matchesCoding) {
    const isAuxiliary =
      AUXILIARY_CODE_EDIT_PATTERNS.some((re) => re.test(text)) ||
      Boolean(
        contextMessages?.some((m) => /개발|코드|구현|결과물/.test(m.content)) &&
          /보조|보완|일부\s*수정/.test(text)
      );
    const isReviewOnly =
      REVIEW_ONLY_PATTERNS.some((re) => re.test(text)) &&
      !/직접\s*(?:코딩|작성|수정|구현)/.test(text) &&
      !/코드(?:를|을)?\s*(?:직접\s*)?(?:작성|수정|구현)/.test(text);

    if (!isReviewOnly) {
      detected.add('direct_coding');
      if (!isAuxiliary) {
        detected.add('independent_coding');
      }
    }
  }

  return detected;
}

export interface PermissionCheckResult {
  allowed: boolean;
  errorCode?: 'PERMISSION_DENIED';
  violatedCapability?: RestrictedCapability;
  reason?: string;
}

const CAPABILITY_LABELS: Record<RestrictedCapability, string> = {
  direct_coding: '직접적인 코딩 및 코드 수정',
  independent_coding: '독립적인 프로그램 개발',
  computer_control: '컴퓨터 직접 조작 및 프로그램 실행',
  local_drive_access: '로컬 드라이브 및 로컬 파일 접근',
  github_access: 'GitHub 저장소 직접 접근 및 개발',
};

export function evaluateAgentTaskPermission(params: {
  serviceId: AIServiceId;
  prompt: string;
  agentSettings?: AgentDetailedSettings | null;
  contextMessages?: ReadonlyArray<{ from: string; content: string }>;
}): PermissionCheckResult {
  const { serviceId, prompt, agentSettings, contextMessages } = params;
  const policy = AI_ROLE_POLICIES[serviceId];

  // 0. Standby hold (roles flagged standbyHold)
  if (policy?.standbyHold) {
    return {
      allowed: false,
      errorCode: 'PERMISSION_DENIED',
      violatedCapability: 'direct_coding',
      reason: `${policy.displayName} 업무 배정 보류 중: 검증 결과 파일 손상 위험이 확인되어 직접 코드 작성·수정 및 운영 프로젝트 수정 업무가 차단되었습니다. (대기 상태 유지)`,
    };
  }

  const requested = detectRequestedCapabilities(prompt, contextMessages);

  if (requested.size === 0) {
    return { allowed: true };
  }

  // 1. Hard role-level system boundary (cannot be bypassed by prompt wording)
  if (policy) {
    for (const cap of policy.deniedCapabilities) {
      if (requested.has(cap)) {
        return {
          allowed: false,
          errorCode: 'PERMISSION_DENIED',
          violatedCapability: cap,
          reason: `${policy.displayName} 권한 제한: [${CAPABILITY_LABELS[cap]}] 업무는 제외된 권한입니다. (담당 역할: ${policy.primaryRole})`,
        };
      }
    }
  }

  // 2. Runtime store-level detailed settings check
  if (agentSettings) {
    if (requested.has('github_access') && !agentSettings.externalAccess.github) {
      return {
        allowed: false,
        errorCode: 'PERMISSION_DENIED',
        violatedCapability: 'github_access',
        reason: `${serviceId} 권한 제한: GitHub 외부 접근 권한이 비활성화되어 있습니다.`,
      };
    }
    if (
      requested.has('local_drive_access') &&
      !agentSettings.externalAccess.driveC &&
      !agentSettings.externalAccess.driveD &&
      !agentSettings.workPermissions.fileRead &&
      !agentSettings.workPermissions.fileWrite
    ) {
      return {
        allowed: false,
        errorCode: 'PERMISSION_DENIED',
        violatedCapability: 'local_drive_access',
        reason: `${serviceId} 권한 제한: 로컬 드라이브 및 파일 접근 권한이 비활성화되어 있습니다.`,
      };
    }
    if (requested.has('computer_control') && !agentSettings.workPermissions.programExecution) {
      return {
        allowed: false,
        errorCode: 'PERMISSION_DENIED',
        violatedCapability: 'computer_control',
        reason: `${serviceId} 권한 제한: 컴퓨터 조작(프로그램 실행) 권한이 비활성화되어 있습니다.`,
      };
    }
    if (requested.has('independent_coding') && !agentSettings.workPermissions.coding) {
      return {
        allowed: false,
        errorCode: 'PERMISSION_DENIED',
        violatedCapability: 'independent_coding',
        reason: `${serviceId} 권한 제한: 직접 코딩 권한이 비활성화되어 있습니다.`,
      };
    }
  }

  return { allowed: true };
}
