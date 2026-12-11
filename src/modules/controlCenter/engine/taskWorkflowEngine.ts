import type {
  AIServiceId,
  HandoffRecord,
  TaskRecord,
  TaskStepItem,
  WorkLogEntry,
} from '../types/controlCenter.ts';

const SECRET_PATTERNS: ReadonlyArray<RegExp> = [
  /(?:api[_-]?key|token|secret|password|passwd|bot[_-]?token|app[_-]?token)\s*[:=]\s*["']?[A-Za-z0-9_\-:.]{8,}["']?/gi,
  /\b(?:sk|pk|ghp|gho|ghu|ghs|ghr|AIza)[A-Za-z0-9_\-]{12,}\b/g,
  /Bearer\s+[A-Za-z0-9._\-]{12,}/gi,
  /\b\d{8,12}:[A-Za-z0-9_\-]{25,}\b/g, // Telegram bot token pattern
];

/**
 * Masks credentials/secrets before writing work reports, backups, or handoff logs.
 */
export function sanitizeSecretsForReport(input: string): string {
  let sanitized = input;
  for (const pattern of SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, '[REDACTED_CREDENTIAL]');
  }
  return sanitized;
}

export function createNumberedTaskSteps(
  items: ReadonlyArray<{
    title: string;
    description: string;
    completionCriteria: string;
    assignedAgentId?: AIServiceId;
  }>
): TaskStepItem[] {
  return items.map((item, idx) => ({
    stepNumber: idx + 1,
    title: item.title.trim(),
    description: item.description.trim(),
    completionCriteria: item.completionCriteria.trim(),
    status: 'PENDING',
    assignedAgentId: item.assignedAgentId,
  }));
}

/**
 * Returns false whenever a task is paused or locked.
 * Blocks auto-execution, auto-handoff, auto-retry, and data mutations.
 */
export function canMutateOrExecuteTask(task: Pick<TaskRecord, 'status' | 'isPaused' | 'isLocked'>): boolean {
  if (task.status === 'PAUSED' || task.isPaused || task.isLocked) {
    return false;
  }
  return true;
}

/**
 * Finds the next incomplete step so handoff or resume never repeats completed work.
 */
export function getNextIncompleteStep(task: Pick<TaskRecord, 'steps'>): TaskStepItem | null {
  if (!task.steps || task.steps.length === 0) return null;
  return task.steps.find((step) => step.status !== 'COMPLETED') ?? null;
}

export function buildStepWorkReportMarkdown(entry: WorkLogEntry): string {
  const lines = [
    `# 작업 보고서 — ${entry.stepNumber ? `[${entry.stepNumber}번] ` : ''}${entry.taskTitle}`,
    '',
    `- **보고서 ID**: ${entry.id}`,
    `- **작업 번호**: ${entry.stepNumber ?? '전체/중간'}`,
    `- **담당 AI**: ${entry.agentIds.join(', ') || '미지정'}`,
    `- **작성 시각**: ${entry.workedAt}`,
    `- **중간 보고서 여부**: ${entry.isInterimReport ? '예 (업무 보류)' : '아니오'}`,
    `- **Git 커밋**: ${entry.gitCommitHash || '해당 없음'}`,
    `- **백업 경로**: ${entry.backupPath || '기록 대기'}`,
    '',
    '## 수행한 작업',
    sanitizeSecretsForReport(entry.workSummary || '내용 없음'),
    '',
    '## 수정된 파일 및 경로',
    ...(entry.modifiedFiles.length > 0
      ? entry.modifiedFiles.map((f) => `- \`${f}\``)
      : ['- 없음']),
    '',
    '## 검증 방법 및 결과',
    sanitizeSecretsForReport(entry.testVerificationResult || '미기록'),
    '',
    '## 발생한 오류 및 수정 사항 / 미완료 사항',
    sanitizeSecretsForReport(entry.unresolvedErrors || '없음'),
    '',
    '## 다음 작업자가 이어서 진행할 내용',
    sanitizeSecretsForReport(entry.handoffNoteForNextAgent || '없음'),
    '',
  ];
  return lines.join('\n');
}

export interface PauseTaskResult {
  task: TaskRecord;
  interimReport: WorkLogEntry;
  reportMarkdown: string;
}

/**
 * Executes the 6-step pause procedure:
 * 1. Stop new task/step assignments
 * 2. Record current task state
 * 3. Generate interim work report
 * 4. Record backup path metadata
 * 5. Transition task to PAUSED
 * 6. Lock task against automatic execution/handoff/retry/modification
 */
export function pauseAndLockTask(
  task: TaskRecord,
  params: {
    reason?: string;
    backupPath?: string;
    modifiedFiles?: string[];
    nowIso?: string;
  } = {}
): PauseTaskResult {
  const now = params.nowIso ?? new Date().toISOString();
  const nextStep = getNextIncompleteStep(task);
  const pausedSteps: TaskStepItem[] | undefined = task.steps?.map((step) =>
    step.status === 'IN_PROGRESS' ? { ...step, status: 'PAUSED' } : step
  );

  const interimReport: WorkLogEntry = {
    id: `report-interim-${task.id}-${Date.now()}`,
    taskId: task.id,
    taskTitle: task.title || task.commandText.slice(0, 40),
    agentIds: task.assignedAgentIds ?? (task.targetAiId ? [task.targetAiId] : []),
    workedAt: now,
    receivedInstruction: task.commandText,
    workSummary: sanitizeSecretsForReport(
      `관리자 보류 명령으로 업무를 일시 중단하고 잠금 처리함. 사유: ${params.reason || '관리자 보류 요청'}`
    ),
    modifiedFiles: params.modifiedFiles ?? [],
    testVerificationResult: '보류 시점 상태 기록 완료',
    unresolvedErrors: nextStep
      ? `미완료 단계: ${nextStep.stepNumber}번 (${nextStep.title})`
      : '진행 중 작업 일시 보류',
    handoffNoteForNextAgent: nextStep
      ? `관리자 재개 승인 후 ${nextStep.stepNumber}번 작업(${nextStep.title})부터 이어서 진행`
      : '관리자 재개 승인 후 중단된 지점부터 이어서 진행',
    artifactPath: params.backupPath || task.lastBackupPath || '백업 경로 대기',
    backupPath: params.backupPath,
    stepNumber: nextStep?.stepNumber,
    isInterimReport: true,
  };

  const updatedTask: TaskRecord = {
    ...task,
    status: 'PAUSED',
    isPaused: true,
    isLocked: true,
    pausedAt: now,
    pauseReason: params.reason || '관리자 보류 요청',
    lastBackupPath: params.backupPath ?? task.lastBackupPath,
    lastBackupAt: params.backupPath ? now : task.lastBackupAt,
    steps: pausedSteps,
    updatedAt: now,
  };

  return {
    task: updatedTask,
    interimReport,
    reportMarkdown: buildStepWorkReportMarkdown(interimReport),
  };
}

/**
 * Resumes a paused/locked task ONLY when explicitly triggered by the admin.
 * Quota reset or automatic triggers are strictly rejected.
 */
export function resumeTaskByAdmin(
  task: TaskRecord,
  params: {
    actor: '관리자' | 'AUTO_QUOTA_RESET' | 'AI_AGENT';
    backupVerified: boolean;
    nowIso?: string;
  }
): { ok: true; task: TaskRecord; resumeFromStep: TaskStepItem | null } | { ok: false; error: string } {
  if (params.actor !== '관리자') {
    return {
      ok: false,
      error: '보류된 업무는 관리자의 직접 재개 명령으로만 재개할 수 있습니다. (자동 재개 금지)',
    };
  }
  if (!params.backupVerified) {
    return {
      ok: false,
      error: '기존 보고서 및 백업 데이터 확인 후에만 업무를 재개할 수 있습니다.',
    };
  }

  const now = params.nowIso ?? new Date().toISOString();
  const resumeFromStep = getNextIncompleteStep(task);
  const nextSteps: TaskStepItem[] | undefined = task.steps?.map((step) =>
    resumeFromStep && step.stepNumber === resumeFromStep.stepNumber
      ? { ...step, status: 'IN_PROGRESS' }
      : step
  );

  return {
    ok: true,
    resumeFromStep,
    task: {
      ...task,
      status: 'IN_PROGRESS',
      isPaused: false,
      isLocked: false,
      steps: nextSteps,
      updatedAt: now,
    },
  };
}

/**
 * Completes a numbered step, generates its individual report, and advances progress.
 */
export function completeTaskStep(
  task: TaskRecord,
  params: {
    stepNumber: number;
    agentId: AIServiceId;
    workSummary: string;
    modifiedFiles: string[];
    testVerificationResult: string;
    unresolvedErrors?: string;
    handoffNoteForNextAgent?: string;
    gitCommitHash?: string;
    backupPath: string;
    nowIso?: string;
  }
): { ok: true; task: TaskRecord; report: WorkLogEntry; reportMarkdown: string; allStepsCompleted: boolean } | { ok: false; error: string } {
  if (!canMutateOrExecuteTask(task)) {
    return { ok: false, error: '보류 및 잠금 상태의 업무는 수정하거나 진행할 수 없습니다.' };
  }

  const now = params.nowIso ?? new Date().toISOString();
  const steps = task.steps ?? [];
  const target = steps.find((s) => s.stepNumber === params.stepNumber);
  if (!target) {
    return { ok: false, error: `${params.stepNumber}번 작업을 찾을 수 없습니다.` };
  }

  const reportId = `report-step-${params.stepNumber}-${task.id}-${Date.now()}`;
  const updatedSteps: TaskStepItem[] = steps.map((s) =>
    s.stepNumber === params.stepNumber
      ? {
          ...s,
          status: 'COMPLETED',
          assignedAgentId: params.agentId,
          reportId,
          backupPath: params.backupPath,
          backedUpAt: now,
          completedAt: now,
        }
      : s
  );

  const nextStep = updatedSteps.find((s) => s.status !== 'COMPLETED') ?? null;
  const allStepsCompleted = nextStep === null && updatedSteps.length > 0;

  const report: WorkLogEntry = {
    id: reportId,
    taskId: task.id,
    taskTitle: `${task.title || task.commandText.slice(0, 32)} - ${target.title}`,
    agentIds: [params.agentId],
    workedAt: now,
    receivedInstruction: target.description,
    workSummary: sanitizeSecretsForReport(params.workSummary),
    modifiedFiles: params.modifiedFiles,
    testVerificationResult: sanitizeSecretsForReport(params.testVerificationResult),
    unresolvedErrors: sanitizeSecretsForReport(params.unresolvedErrors || '없음'),
    handoffNoteForNextAgent: sanitizeSecretsForReport(
      params.handoffNoteForNextAgent ||
        (nextStep ? `${nextStep.stepNumber}번 작업(${nextStep.title}) 진행` : '전체 작업 완료')
    ),
    artifactPath: params.backupPath,
    backupPath: params.backupPath,
    gitCommitHash: params.gitCommitHash,
    stepNumber: params.stepNumber,
    isInterimReport: false,
  };

  const updatedTask: TaskRecord = {
    ...task,
    steps: updatedSteps,
    status: allStepsCompleted ? 'COMPLETED' : 'IN_PROGRESS',
    lastBackupPath: params.backupPath,
    lastBackupAt: now,
    completedAt: allStepsCompleted ? now : task.completedAt,
    updatedAt: now,
  };

  return {
    ok: true,
    task: updatedTask,
    report,
    reportMarkdown: buildStepWorkReportMarkdown(report),
    allStepsCompleted,
  };
}

/**
 * Prepares a verified handoff from one AI to another without repeating completed steps.
 */
export function prepareTaskHandoff(
  task: TaskRecord,
  params: {
    fromAgentId: AIServiceId;
    toAgentId: AIServiceId;
    reason: string;
    lastWorkLogId?: string;
    backupVerified: boolean;
    nowIso?: string;
  }
): { ok: true; task: TaskRecord; handoff: HandoffRecord; resumeFromStep: TaskStepItem | null } | { ok: false; error: string } {
  if (!canMutateOrExecuteTask(task)) {
    return { ok: false, error: '보류 및 잠금 상태에서는 자동/수동 업무 인계를 진행할 수 없습니다.' };
  }
  if (!params.backupVerified) {
    return { ok: false, error: '보고서와 마지막 백업 데이터 일치 확인 후에만 업무를 인계할 수 있습니다.' };
  }

  const now = params.nowIso ?? new Date().toISOString();
  const resumeFromStep = getNextIncompleteStep(task);
  const handoff: HandoffRecord = {
    id: `handoff-${task.id}-${Date.now()}`,
    taskId: task.id,
    fromAgentId: params.fromAgentId,
    toAgentId: params.toAgentId,
    orderedBy: 'USER',
    reason: sanitizeSecretsForReport(params.reason),
    workLogId: params.lastWorkLogId,
    acknowledgedByNextAgent: true,
    stage: 'acknowledged',
    summary: sanitizeSecretsForReport(
      `${params.fromAgentId} → ${params.toAgentId} 업무 인계 (${params.reason})`
    ),
    nextAction: resumeFromStep
      ? `${resumeFromStep.stepNumber}번 작업(${resumeFromStep.title})부터 이어서 진행`
      : '중단 지점부터 이어서 진행',
    artifactPath: task.lastBackupPath,
    createdAt: now,
  };

  const updatedTask: TaskRecord = {
    ...task,
    targetAiId: params.toAgentId,
    assignedAgentIds: [params.toAgentId],
    status: 'IN_PROGRESS',
    updatedAt: now,
  };

  return {
    ok: true,
    task: updatedTask,
    handoff,
    resumeFromStep,
  };
}
