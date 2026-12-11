import type {
  AIServiceId,
  ChatMode,
  CommonMessageType,
  ConnectionStatus,
  DepartmentId,
  TaskStatus,
  WorkPlanStatus,
  WorkStatus,
} from '../types/controlCenter.ts';

export const DEPARTMENT_ICONS: Record<DepartmentId, string> = {
  general_chat: '/assets/aistudio/team_general_6c2543e4.png',
  development: '/assets/aistudio/team_dev_906a37b6.png',
  shared_support: '/assets/aistudio/team_general_6c2543e4.png',
};

export const DEPARTMENT_DISPLAY_NAMES: Record<DepartmentId, string> = {
  general_chat: '일반팀',
  development: '코딩팀',
  shared_support: '통합팀',
};

export const AGENT_ICONS: Record<AIServiceId, string> = {
  gpt: '/assets/aistudio/gpt_115993f7.png',
  gemini: '/assets/aistudio/gemini_9a033ba3.png',
  antigravity: '/assets/aistudio/antigravity_235cd2ed.png',
  gemini_work: '/assets/aistudio/gemini_9a033ba3.png',
  tosuni: '/assets/aistudio/gemini_9a033ba3.png',
  claude: '/assets/aistudio/antigravity_235cd2ed.png',
};

export function getAgentIcon(
  agentId: AIServiceId,
  workStatus?: WorkStatus,
  connectionStatus?: ConnectionStatus,
): string {
  if (agentId === 'gemini') {
    if (connectionStatus === '오류' || workStatus === '오류') {
      return '/assets/aistudio/gemini_error.png';
    }
    if (workStatus === '업무 진행 중') {
      return '/assets/aistudio/gemini_working.png';
    }
  }
  return AGENT_ICONS[agentId];
}

export type ControlCenterSelection =
  | { scope: 'all' }
  | { scope: 'department'; department: DepartmentId }
  | { scope: 'agent'; agentId: AIServiceId };

/** Section 7 status color rules:
 * - 연결 정상: 녹색 (emerald)
 * - 연결 끊김: 검은색/어두운 회색 (black/slate)
 * - 업무 진행: 청록색 (cyan)
 * - 승인 대기 / 한도 임박: 황색 (amber)
 * - 오류: 적색 (rose)
 * - 현재 선택: 보라색 강조 (purple)
 */
export function getConnectionTone(status: ConnectionStatus): {
  dot: string;
  profileDot: string;
  text: string;
  badge: string;
} {
  switch (status) {
    case '연결됨':
      return {
        dot: 'bg-emerald-400',
        profileDot: 'bg-emerald-400 ring-2 ring-[#141028]',
        text: 'text-emerald-300',
        badge: 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300',
      };
    case '오류':
      return {
        dot: 'bg-rose-400',
        profileDot: 'bg-rose-500 ring-2 ring-[#141028]',
        text: 'text-rose-300',
        badge: 'border-rose-500/40 bg-rose-500/12 text-rose-300',
      };
    default:
      return {
        dot: 'bg-[#111116] border border-slate-500/70',
        profileDot: 'bg-[#09090d] border border-slate-500/80 ring-2 ring-[#141028]',
        text: 'text-slate-400',
        badge: 'border-slate-500/35 bg-slate-500/10 text-slate-300',
      };
  }
}

export function getWorkStatusTone(status: WorkStatus): {
  dot: string;
  text: string;
  badge: string;
} {
  switch (status) {
    case '근무 중':
      return {
        dot: 'bg-emerald-400',
        text: 'text-emerald-300',
        badge: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
      };
    case '업무 진행 중':
      return {
        dot: 'bg-cyan-400',
        text: 'text-cyan-300',
        badge: 'border-cyan-400/45 bg-cyan-500/12 text-cyan-200',
      };
    case '한도 임박':
      return {
        dot: 'bg-amber-400',
        text: 'text-amber-300',
        badge: 'border-amber-400/45 bg-amber-500/12 text-amber-200',
      };
    case '오류':
      return {
        dot: 'bg-rose-400',
        text: 'text-rose-300',
        badge: 'border-rose-500/45 bg-rose-500/12 text-rose-300',
      };
    case '퇴근':
    case '미연결':
    default:
      return {
        dot: 'bg-slate-400',
        text: 'text-slate-400',
        badge: 'border-slate-500/35 bg-slate-500/10 text-slate-300',
      };
  }
}

export type TaskStatusCategory =
  | 'pending'
  | 'working'
  | 'needs_confirmation'
  | 'handoff_waiting'
  | 'completed'
  | 'stopped_error';

export function getTaskStatusMeta(status: TaskStatus): {
  label: string;
  shortLabel: string;
  category: TaskStatusCategory;
  badge: string;
} {
  switch (status) {
    case 'QUEUED':
      return {
        label: '대기',
        shortLabel: '대기',
        category: 'pending',
        badge: 'border-slate-500/40 bg-slate-500/15 text-slate-200',
      };
    case 'ANALYZING':
    case 'DELEGATED':
    case 'IN_PROGRESS':
      return {
        label: '진행 중',
        shortLabel: '진행 중',
        category: 'working',
        badge: 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200',
      };
    case 'WORK_CONFIRMATION_REQUESTED':
      return {
        label: '업무 확인 요청',
        shortLabel: '업무 확인 요청',
        category: 'needs_confirmation',
        badge: 'border-amber-400/60 bg-amber-500/20 text-amber-200',
      };
    case 'NEEDS_USER_CONFIRMATION':
    case 'PARTIAL':
      return {
        label: '완료 보고·승인 대기',
        shortLabel: '완료 보고·승인 대기',
        category: 'needs_confirmation',
        badge: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200',
      };
    case 'HANDOFF_WAITING':
      return {
        label: '인수인계 대기',
        shortLabel: '인수인계',
        category: 'handoff_waiting',
        badge: 'border-fuchsia-400/50 bg-fuchsia-500/15 text-fuchsia-200',
      };
    case 'COMPLETED':
      return {
        label: '완료',
        shortLabel: '완료',
        category: 'completed',
        badge: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
      };
    case 'ERROR':
      return {
        label: '오류 보고',
        shortLabel: '오류 보고',
        category: 'stopped_error',
        badge: 'border-rose-500/50 bg-rose-500/20 text-rose-200',
      };
    case 'PAUSED':
    case 'BLOCKED':
    case 'STOPPED':
    default:
      return {
        label: '업무 중단',
        shortLabel: '업무 중단',
        category: 'stopped_error',
        badge: 'border-rose-500/45 bg-rose-500/15 text-rose-300',
      };
  }
}

export type TaskDisplayGroup = 'waiting' | 'in_progress' | 'review';

/**
 * Maps internal TaskStatus values onto the simplified 3-bucket display groups:
 * - waiting (대기): 업무 배정 및 시작 대기
 * - in_progress (진행): 작업 중 및 인수인계
 * - review (검토): 완료 보고, 오류 및 관리자 확인 필요
 */
export function getTaskDisplayGroup(status: TaskStatus): TaskDisplayGroup {
  switch (status) {
    case 'QUEUED':
      return 'waiting';
    case 'ANALYZING':
    case 'DELEGATED':
    case 'IN_PROGRESS':
    case 'HANDOFF_WAITING':
      return 'in_progress';
    case 'WORK_CONFIRMATION_REQUESTED':
    case 'NEEDS_USER_CONFIRMATION':
    case 'PARTIAL':
    case 'COMPLETED':
    case 'PAUSED':
    case 'BLOCKED':
    case 'STOPPED':
    case 'ERROR':
    default:
      return 'review';
  }
}

export function getTaskStatusBarMeta(category: TaskStatusCategory): {
  barColor: string;
  widthPercent: string;
} {
  switch (category) {
    case 'pending':
      return { barColor: 'bg-slate-400', widthPercent: '15%' };
    case 'working':
      return { barColor: 'bg-cyan-400 animate-pulse', widthPercent: '50%' };
    case 'needs_confirmation':
      return { barColor: 'bg-amber-400', widthPercent: '75%' };
    case 'handoff_waiting':
      return { barColor: 'bg-fuchsia-400', widthPercent: '85%' };
    case 'completed':
      return { barColor: 'bg-emerald-400', widthPercent: '100%' };
    case 'stopped_error':
    default:
      return { barColor: 'bg-rose-400', widthPercent: '100%' };
  }
}

export function getMessageTypeLabel(type: CommonMessageType): {
  label: string;
  tone: string;
} {
  switch (type) {
    case 'USER_COMMAND':
      return { label: '업무 지시', tone: 'text-purple-200 border-purple-400/40 bg-purple-500/15' };
    case 'DELEGATION_PLAN':
      return { label: '분배 계획', tone: 'text-cyan-200 border-cyan-400/40 bg-cyan-500/15' };
    case 'AI_RESPONSE':
      return { label: '업무 보고', tone: 'text-emerald-200 border-emerald-400/35 bg-emerald-500/12' };
    case 'INTER_AI_HANDOFF':
      return { label: '업무 전달', tone: 'text-cyan-200 border-cyan-400/40 bg-cyan-500/15' };
    case 'REVIEW':
      return { label: '검토', tone: 'text-purple-200 border-purple-400/35 bg-purple-500/12' };
    case 'BLOCKED':
      return { label: '차단', tone: 'text-amber-200 border-amber-400/45 bg-amber-500/15' };
    case 'ERROR':
      return { label: '오류', tone: 'text-rose-200 border-rose-500/45 bg-rose-500/15' };
    case 'SYSTEM':
    default:
      return { label: '시스템', tone: 'text-slate-300 border-slate-500/35 bg-slate-500/12' };
  }
}

export function getChatModeBadge(mode?: ChatMode): {
  label: string;
  tone: string;
} | null {
  switch (mode) {
    case 'chat':
      return {
        label: '일반 대화',
        tone: 'text-slate-200 border-slate-400/35 bg-slate-500/15',
      };
    case 'meeting':
      return {
        label: '회의',
        tone: 'text-cyan-200 border-cyan-400/40 bg-cyan-500/15',
      };
    case 'work_order':
      return {
        label: '업무 지시',
        tone: 'text-purple-200 border-purple-400/45 bg-purple-500/20',
      };
    default:
      return null;
  }
}

export function formatRecipientLabel(toId: string): string {
  switch (toId) {
    case 'ALL':
      return '전체 직원';
    case 'GENERAL_CHAT':
      return '일반팀';
    case 'DEVELOPMENT':
      return '코딩팀';
    case 'CENTRAL_ENGINE':
      return '중앙통제실';
    case 'gpt':
      return 'GPT 부장';
    case 'gemini':
      return 'Gemini 팀장';
    case 'antigravity':
      return 'Antigravity 신입사원';
    case 'gemini_work':
      return '제미나이 워크 신입사원';
    case 'tosuni':
      return '토순이 신입사원';
    case 'claude':
      return 'Claude 팀장';
    case 'SHARED_SUPPORT':
      return '통합팀';
    default:
      return toId;
  }
}

export function getWorkPlanStatusMeta(status: WorkPlanStatus): {
  label: string;
  badge: string;
} {
  switch (status) {
    case 'APPROVED':
      return {
        label: '승인됨',
        badge: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300',
      };
    case 'PENDING_APPROVAL':
      return {
        label: '승인 대기',
        badge: 'border-amber-400/50 bg-amber-500/15 text-amber-200',
      };
    case 'ON_HOLD':
      return {
        label: '보류',
        badge: 'border-orange-400/55 bg-orange-500/15 text-orange-200',
      };
    case 'DISCARDED':
      return {
        label: '폐기됨',
        badge: 'border-rose-500/45 bg-rose-500/15 text-rose-300',
      };
    case 'SAVED':
      return {
        label: '저장됨',
        badge: 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200',
      };
    case 'DRAFT':
    default:
      return {
        label: '작성 중',
        badge: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
      };
  }
}
