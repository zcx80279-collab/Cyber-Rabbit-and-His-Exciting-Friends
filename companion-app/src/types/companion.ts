export type WorkOrderStatus =
  | 'queued'
  | 'pending_delivery'
  | 'in_progress'
  | 'interrupted'
  | 'failed'
  | 'restarting'
  | 'pending_permission'
  | 'pending_approval'
  | 'revising'
  | 'cross_reviewing'
  | 'approved';

export const WORK_STATUS_LABELS: Record<WorkOrderStatus, string> = {
  queued: '예약 대기',
  pending_delivery: '배달 대기',
  in_progress: '작업 중',
  interrupted: '작업 중단',
  failed: '작업 실패',
  restarting: '재시작 및 인계 중',
  pending_permission: '권한 승인 대기',
  pending_approval: '최종 승인 대기',
  revising: '수정 중',
  cross_reviewing: '교차 검증 중',
  approved: '최종 승인 완료',
};

export interface EmployeeUsageWindow {
  usedPercent: number;
  remainingPercent: number;
  resetsAtKST: string;
}

export interface EmployeeUsageLimitStatus {
  employeeId: string;
  employeeName: string;
  supported: boolean;
  schedulerStatus: 'running' | 'stopped' | 'error';
  intervalMinutes: number;
  isStale: boolean;
  data: {
    queriedAtKST: string;
    shortTerm: EmployeeUsageWindow | null;
    weekly: EmployeeUsageWindow | null;
    success: boolean;
    lastError?: string;
  } | null;
  checkedAt: string;
}

export interface CompanionEmployee {
  id: string;
  displayName: string;
  departmentId: string;
  rank: string;
  status: 'working' | 'error' | 'idle';
  isCodingLocked: boolean;
  activeWorkCount: number;
  runtimeError: string | null;
  usageLimit: EmployeeUsageLimitStatus | null;
}

export interface ReviewStepRecord {
  order: number;
  assignedAi: string;
  replacedByAi?: string;
  status: string;
  report?: string;
  output?: string;
  error?: string;
  completedAt?: string;
}

export interface WorkHandoffRecord {
  at: string;
  fromAi: string;
  toAi: string;
  reason: string;
  preservedOutputSummary: string;
}

export interface WorkOrder {
  id: string;
  title: string;
  instruction: string;
  currentAssignee: string | null;
  participants: string[];
  status: WorkOrderStatus;
  initialReport?: string;
  finalReport?: string;
  output?: string;
  lastError?: string;
  permissionReason?: string;
  /** 'question'이면 AI가 작업 중 사용자에게 물은 질문입니다. */
  pendingKind?: 'permission' | 'question';
  reviewSteps?: ReviewStepRecord[];
  handoffs?: WorkHandoffRecord[];
  createdAt?: string;
  updatedAt?: string;
}

export interface CompanionSummary {
  ok: boolean;
  serverTime: string;
  appVersion: string;
  activeCodingService: string | null;
  counts: {
    inProgress: number;
    pendingApproval: number;
    error: number;
    completed: number;
    queued?: number;
    total: number;
  };
  employees: CompanionEmployee[];
  workOrders: WorkOrder[];
  mailboxUnreadCount: number;
  mailboxRecentCount: number;
}

export interface MailboxMessage {
  id: string;
  from: string;
  to: string;
  kind: 'qa' | 'share' | 'result' | 'task_assign' | 'file_op';
  subject: string;
  body: string;
  requiresAdminApproval: boolean;
  status: 'delivered' | 'pending_approval' | 'approved' | 'rejected' | 'acked';
  createdAt: string;
  updatedAt: string;
  ackedAt: string | null;
  workOrderId?: string;
}

export interface CompanionSettings {
  serverUrl: string;
  pollingIntervalSec: 0 | 10 | 15;
}
