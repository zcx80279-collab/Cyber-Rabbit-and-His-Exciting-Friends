import type { AIServiceId } from './controlCenter.ts';

export interface EmployeeUsageWindow {
  usedPercent: number;
  remainingPercent: number;
  resetsAtKST: string;
}

export interface EmployeeUsageData {
  employeeName: string;
  queriedBy: string;
  queriedAtKST: string;
  lastAttemptAtKST: string | null;
  lastSuccessAtKST: string | null;
  shortTerm: EmployeeUsageWindow | null;
  weekly: EmployeeUsageWindow | null;
  success: boolean;
  lastError?: string;
}

export interface EmployeeUsageLimitStatus {
  employeeId: AIServiceId;
  employeeName: string;
  supported: boolean;
  schedulerStatus: 'running' | 'stopped' | 'error';
  intervalMinutes: number;
  isStale: boolean;
  data: EmployeeUsageData | null;
  checkedAt: string;
}

export type EmployeeUsageLimitsMap = Partial<
  Record<AIServiceId, EmployeeUsageLimitStatus>
>;
