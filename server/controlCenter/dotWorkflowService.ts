import crypto from 'node:crypto';
import type { AIServiceId } from '../../src/modules/controlCenter/types/controlCenter.ts';
import {
  executeConnectorById,
  probeAllConnectors,
} from './adapters/connectorRegistry.ts';
import {
  collectDeliverableWithDot,
  notifyUserViaDot,
  readdressMailboxMessage,
  sendMailboxMessage,
} from './mailboxService.ts';
import { readLocalStore } from './storage/localFileStore.ts';
import {
  DEFAULT_DOT_PRIORITY_ORDER,
  DOT_CATEGORY_LABELS,
  normalizeDotPriorityOrder,
  type DotPriorityOrder,
  type DotWorkCategory,
} from '../../src/modules/controlCenter/engine/dotPriority.ts';

import type { MailClassifier } from './mailClassifier.ts';
import type { TaskPriority } from '../../src/modules/controlCenter/types/controlCenter.ts';

export type DotWorkStatus =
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

export const DOT_WORK_STATUS_LABELS: Record<DotWorkStatus, string> = {
  pending_delivery: '배달 대기',
  in_progress: '작업 중',
  interrupted: '작업 중단',
  failed: '작업 실패',
  restarting: '재시작 및 인계 중',
  pending_permission: '권한 승인 대기',
  pending_approval: '승인 대기',
  revising: '수정 중',
  cross_reviewing: '교차 검증 중',
  approved: '최종 승인 및 업무 종료',
};

export const CROSS_REVIEW_CANDIDATES: readonly AIServiceId[] = [
  'gpt',
  'gemini_work',
  'antigravity',
  'claude',
] as const;

export interface DotWorkHistoryEntry {
  at: string;
  actor: AIServiceId | 'dot' | 'admin';
  action: string;
  detail: string;
}

export interface DotReviewStepRecord {
  order: number;
  assignedAi: AIServiceId;
  replacedByAi?: AIServiceId;
  status: 'pending' | 'in_progress' | 'completed' | 'interrupted' | 'failed';
  report?: string;
  output?: string;
  error?: string;
  completedAt?: string;
}

export interface DotHandoffRecord {
  at: string;
  fromAi: AIServiceId;
  toAi: AIServiceId;
  reason: string;
  preservedOutputSummary: string;
}

export interface DotWorkOrder {
  id: string;
  title: string;
  instruction: string;
  assignmentMode: 'manual' | 'auto';
  currentAssignee: AIServiceId | null;
  participants: AIServiceId[];
  status: DotWorkStatus;
  executionEpoch: number;
  initialReport?: string;
  latestOutput?: string;
  revisionRequests: string[];
  reviewQueue: DotReviewStepRecord[];
  currentReviewIndex: number;
  handoffRecords: DotHandoffRecord[];
  failureReason?: string;
  /** 관리자가 [허락]한 업무. 이 업무의 이후 실행에 CLI 권한을 전달합니다. */
  permissionGranted?: boolean;
  pendingPermission?: {
    reason: string;
    requestedAction?: string;
    requestedAt: string;
  };
  history: DotWorkHistoryEntry[];
  approvedAt?: string;
  approvedBy?: '관리자';
  savedToArchive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DotAgentAvailability {
  available: boolean;
  reason?: string;
}

export type AvailabilityMap = Partial<Record<AIServiceId, DotAgentAvailability>>;

// 구글 업무: 구글 서비스가 명확히 언급된 경우만 (단독 '문서'·'시트'·'drive'·'docs'는 개발 문서/코드일 수 있어 제외)
const GOOGLE_WORKSPACE_RE =
  /구글|google|gmail|지메일|캘린더|calendar|스프레드\s*시트|spreadsheet|슬라이드|slides|구글\s*(드라이브|문서|시트)|google\s*(drive|docs|sheets)/i;
// 검색·이미지: 분야가 명확한 키워드
const SEARCH_IMAGE_RE = /검색|자료\s*조사|리서치|research|이미지|그림|배너|일러스트|썸네일|image/i;
// 검수·리뷰: 개발 키워드와 함께 나오면 개발 업무로 본다 (예: "코드 검토 후 수정")
const REVIEW_RE = /검수|리뷰|검토|review/i;
const DEVELOPMENT_RE =
  /코드|코딩|개발|구현|버그|디버그|debug|수정|빌드|build|테스트|test|리팩터|refactor|함수|컴포넌트|component|api|배포|deploy|커밋|commit|readme|스크립트|script|프로그램|앱|서버|server|\.(ts|tsx|js|py|json|md)\b/i;

export function detectWorkCategory(title: string, instruction: string): DotWorkCategory {
  const combined = `${title}\n${instruction}`;
  if (GOOGLE_WORKSPACE_RE.test(combined)) return 'google';
  if (SEARCH_IMAGE_RE.test(combined)) return 'search_review_image';
  if (REVIEW_RE.test(combined) && !DEVELOPMENT_RE.test(combined)) return 'search_review_image';
  return 'development';
}

export function resolveAutoAssignee(params: {
  title: string;
  instruction: string;
  manualAssignee?: AIServiceId | null;
  excludeAi?: AIServiceId | null;
  availability?: AvailabilityMap;
  priorityOrder?: Partial<DotPriorityOrder> | null;
}): { assignee: AIServiceId | null; mode: 'manual' | 'auto'; reason: string } {
  const isAvailable = (id: AIServiceId): boolean => {
    if (params.excludeAi && id === params.excludeAi) return false;
    if (!params.availability) return true;
    // 연결 상태 정보가 없는 AI는 작업 불가로 본다 (미연결 AI에게 배정 방지)
    const entry = params.availability[id];
    return entry ? entry.available : false;
  };

  if (params.manualAssignee) {
    if (isAvailable(params.manualAssignee)) {
      return {
        assignee: params.manualAssignee,
        mode: 'manual',
        reason: `관리자 수동 지정 (${params.manualAssignee})`,
      };
    }
    return {
      assignee: null,
      mode: 'manual',
      reason: `수동 지정된 ${params.manualAssignee}가 현재 작업 불가 상태입니다.`,
    };
  }

  const category = detectWorkCategory(params.title, params.instruction);
  const order = params.priorityOrder
    ? normalizeDotPriorityOrder(params.priorityOrder)
    : DEFAULT_DOT_PRIORITY_ORDER;
  const priorityOrder = order[category];

  for (let i = 0; i < priorityOrder.length; i += 1) {
    const candidate = priorityOrder[i];
    if (isAvailable(candidate)) {
      return {
        assignee: candidate,
        mode: 'auto',
        reason: `${DOT_CATEGORY_LABELS[category]} ${i + 1}순위(${candidate}) 자동 배정`,
      };
    }
  }

  return {
    assignee: null,
    mode: 'auto',
    reason: '작업 가능한 담당 AI가 없어 관리자 확인이 필요합니다.',
  };
}

export interface DotWorkflowDependencies {
  probeAvailability?: () => Promise<AvailabilityMap>;
  executeAgent?: (params: {
    serviceId: AIServiceId;
    prompt: string;
    systemInstruction?: string;
    permissionGranted?: boolean;
  }) => Promise<{ ok: boolean; text: string; errorCode?: string; errorMessage?: string }>;
}

const workOrders: DotWorkOrder[] = [];
const approvedArchive: DotWorkOrder[] = [];
const MAX_ORDERS = 200;

async function defaultProbeAvailability(): Promise<AvailabilityMap> {
  const probes = await probeAllConnectors();
  const map: AvailabilityMap = {};
  for (const p of probes) {
    const ok = p.connectionStatus === '연결됨' && !p.quota.isExhausted;
    map[p.serviceId] = {
      available: ok,
      reason: ok ? undefined : p.reason || p.connectionStatus,
    };
  }
  return map;
}

async function defaultExecuteAgent(params: {
  serviceId: AIServiceId;
  prompt: string;
  systemInstruction?: string;
  permissionGranted?: boolean;
}) {
  // 환경설정에서 고른 모델을 Dot 배정 작업에도 적용 (미선택이면 어댑터 기본값)
  const model = (await readLocalStore())?.selectedModelsByAgent?.[params.serviceId];
  const res = await executeConnectorById(params.serviceId, {
    serviceId: params.serviceId,
    model,
    prompt: params.prompt,
    systemInstruction: params.systemInstruction,
    userApprovedExecution: true,
    permissionGranted: params.permissionGranted,
  });
  return {
    ok: res.ok,
    text: res.text,
    errorCode: res.errorCode,
    errorMessage: res.errorMessage,
  };
}

function appendHistory(
  order: DotWorkOrder,
  actor: DotWorkHistoryEntry['actor'],
  action: string,
  detail: string
): void {
  const now = new Date().toISOString();
  order.history.push({ at: now, actor, action, detail });
  order.updatedAt = now;
}

export function formatMandatoryWorkReport(params: {
  assignee: AIServiceId | string;
  title: string;
  status: DotWorkStatus;
  progress: string;
  completedWork?: string;
  remainingWork?: string;
  errorAndCause?: string;
  requiredPermissions?: string;
  approvalRequest?: string;
  followUpPlan?: string;
}): string {
  const val = (v?: string) => (v && v.trim() ? v.trim() : '없음');
  return [
    `- 담당 AI: ${val(params.assignee)}`,
    `- 업무명: ${val(params.title)}`,
    `- 현재 상태: ${DOT_WORK_STATUS_LABELS[params.status] ?? params.status}`,
    `- 작업 진행 내용: ${val(params.progress)}`,
    `- 완료된 작업: ${val(params.completedWork)}`,
    `- 남은 작업: ${val(params.remainingWork)}`,
    `- 발생한 오류 및 원인: ${val(params.errorAndCause)}`,
    `- 필요한 권한: ${val(params.requiredPermissions)}`,
    `- 사용자 승인 요청 사항: ${val(params.approvalRequest)}`,
    `- 후속 처리 계획: ${val(params.followUpPlan)}`,
  ].join('\n');
}

export function listDotWorkOrders(): DotWorkOrder[] {
  return [...workOrders];
}

export function getDotWorkOrder(id: string): DotWorkOrder | undefined {
  return workOrders.find((o) => o.id === id);
}

export function listApprovedWorkArchive(): DotWorkOrder[] {
  return [...approvedArchive];
}

export function resetDotWorkflowStore(): void {
  workOrders.length = 0;
  approvedArchive.length = 0;
}

/**
 * 업무 지시서를 우체통에 접수하고 Dot이 우선순위에 따라 담당 AI를 정해 배달한다.
 * 실제 작업 실행은 업무 지시 패널(엔진)이 맡는다.
 */
export async function dispatchWorkLetter(
  input: {
    title: string;
    instruction: string;
    manualAssignee?: AIServiceId | null;
    priorityOrder?: Partial<DotPriorityOrder> | null;
  },
  deps?: Pick<DotWorkflowDependencies, 'probeAvailability'> & { classify?: MailClassifier }
): Promise<{
  ok: boolean;
  assignee: AIServiceId | null;
  reason: string;
  mailId: string;
  priority?: TaskPriority;
}> {
  const probeAvailability = deps?.probeAvailability ?? defaultProbeAvailability;
  const title = input.title.trim() || input.instruction.trim().slice(0, 40) || '업무 지시서';

  let availability: AvailabilityMap = {};
  try {
    availability = await probeAvailability();
  } catch {
    availability = {};
  }
  // 수동 지정이 없으면 구글 AI가 담당자와 긴급도를 정하고, 실패하면 규칙 배정을 씁니다.
  const classified =
    !input.manualAssignee && deps?.classify
      ? await deps.classify({
          title,
          instruction: input.instruction,
          candidates: (Object.keys(availability) as AIServiceId[]).filter(
            (id) => availability[id]?.available
          ),
        })
      : null;
  const assigned = classified
    ? {
        assignee: classified.assignee as AIServiceId | null,
        reason: `구글 AI 분류 배정 (${classified.assignee}): ${classified.reason}`,
      }
    : resolveAutoAssignee({
        title,
        instruction: input.instruction,
        manualAssignee: input.manualAssignee,
        availability,
        priorityOrder: input.priorityOrder,
      });

  if (!assigned.assignee) {
    const { message } = sendMailboxMessage({
      from: 'admin',
      to: 'admin',
      kind: 'task_assign',
      subject: `[배정 불가] ${title}`,
      body: `${input.instruction}\n\n— Dot: ${assigned.reason}`,
    });
    await notifyUserViaDot({
      eventType: 'ANOMALY_OR_ERROR',
      title: `업무 배정 불가: ${title}`,
      body: assigned.reason,
    }).catch(() => {});
    return { ok: false, assignee: null, reason: assigned.reason, mailId: message.id };
  }

  const sent = sendMailboxMessage({
    from: 'admin',
    to: assigned.assignee,
    kind: 'task_assign',
    subject: `[업무 지시] ${title}`,
    body: `${input.instruction}\n\n— Dot: ${assigned.reason}`,
  });
  if (sent.blockedByPermission) {
    return {
      ok: false,
      assignee: null,
      reason: sent.blockedReason || '권한이 없는 AI에게 배정할 수 없습니다.',
      mailId: sent.message.id,
    };
  }
  return {
    ok: true,
    assignee: assigned.assignee,
    reason: assigned.reason,
    mailId: sent.message.id,
    priority: classified?.priority,
  };
}

export async function createAndDispatchWorkOrder(
  input: {
    title: string;
    instruction: string;
    manualAssignee?: AIServiceId | null;
    deferDelivery?: boolean;
  },
  deps?: DotWorkflowDependencies
): Promise<{ ok: boolean; order: DotWorkOrder; error?: string }> {
  const probeAvailability = deps?.probeAvailability ?? defaultProbeAvailability;
  const executeAgent = deps?.executeAgent ?? defaultExecuteAgent;

  // 지시서는 접수 즉시 우체통에 보관된다 (배정·배달은 Dot이 이어서 처리)
  const receipt = sendMailboxMessage({
    from: 'admin',
    to: 'admin',
    kind: 'task_assign',
    subject: `[업무 지시서 접수] ${input.title}`,
    body: input.instruction,
  }).message;

  let availability: Awaited<ReturnType<typeof probeAvailability>> = {};
  try {
    availability = await probeAvailability();
  } catch {
    availability = {};
  }
  const assigned = resolveAutoAssignee({
    title: input.title,
    instruction: input.instruction,
    manualAssignee: input.manualAssignee,
    availability,
  });

  const now = new Date().toISOString();
  const order: DotWorkOrder = {
    id: `work_${crypto.randomBytes(5).toString('hex')}`,
    title: input.title.trim().slice(0, 120) || '(제목 없는 업무)',
    instruction: input.instruction.trim(),
    assignmentMode: assigned.mode,
    currentAssignee: assigned.assignee,
    participants: assigned.assignee ? [assigned.assignee] : [],
    status: assigned.assignee ? 'pending_delivery' : 'interrupted',
    executionEpoch: 1,
    revisionRequests: [],
    reviewQueue: [],
    currentReviewIndex: -1,
    handoffRecords: [],
    failureReason: assigned.assignee ? undefined : assigned.reason,
    history: [
      {
        at: now,
        actor: 'admin',
        action: '업무 작성',
        detail: `${assigned.reason}`,
      },
    ],
    savedToArchive: false,
    createdAt: now,
    updatedAt: now,
  };

  workOrders.unshift(order);
  if (workOrders.length > MAX_ORDERS) {
    workOrders.length = MAX_ORDERS;
  }

  if (!assigned.assignee) {
    sendMailboxMessage({
      from: 'admin',
      to: 'admin',
      kind: 'result',
      subject: `[배정 불가] ${order.title}`,
      body: assigned.reason,
    });
    await notifyUserViaDot({
      eventType: 'ANOMALY_OR_ERROR',
      title: `업무 배정 불가: ${order.title}`,
      body: assigned.reason,
    }).catch(() => {});
    return { ok: false, order, error: assigned.reason };
  }

  readdressMailboxMessage(receipt.id, assigned.assignee, `[업무 지시] ${order.title}`);
  appendHistory(order, 'dot', '우체통 접수', `담당 AI: ${assigned.assignee} (${assigned.reason})`);

  if (input.deferDelivery) {
    return { ok: true, order };
  }

  return runInitialExecution(order, executeAgent);
}

async function runInitialExecution(
  order: DotWorkOrder,
  executeAgent: NonNullable<DotWorkflowDependencies['executeAgent']>,
  handoffContext?: string
): Promise<{ ok: boolean; order: DotWorkOrder; error?: string }> {
  const assignee = order.currentAssignee;
  if (!assignee) {
    return { ok: false, order, error: '담당 AI가 지정되지 않았습니다.' };
  }

  const epoch = order.executionEpoch;
  order.status = 'in_progress';
  order.failureReason = undefined;
  appendHistory(order, 'dot', '업무 배달', `${assignee}에게 업무 지시서 전달 (epoch ${epoch})`);

  const prompt = handoffContext
    ? `${handoffContext}\n\n[최초 업무 지시서]\n제목: ${order.title}\n내용:\n${order.instruction}\n\n[재시작 규칙]\n기존에 완료된 부분은 유지하고, 미완료 작업부터 이어서 진행한 뒤 결과물과 작업 보고서를 제출해 주세요.`
    : `[업무 지시서]\n제목: ${order.title}\n내용:\n${order.instruction}\n\n업무 수행 후 작업 결과물과 작업 보고서를 작성해 제출해 주세요.`;

  const res = await executeAgent({
    serviceId: assignee,
    permissionGranted: order.permissionGranted,
    prompt,
    systemInstruction: [
      '당신은 사이버 토끼 OS 중앙통제실의 담당 직원입니다.',
      '[의무 보고 규칙] 작업 완료, 작업 실패, 오류 발생, 권한 부족, 추가 권한/사용자 승인 필요, 인증/연결 실패, 한도 소진, 작업 중단/보류, 타 직원 인계 필요, 사용자 판단 필요 시 반드시 아래 양식으로 보고서를 작성하세요. 해당 사항이 없는 항목은 "없음"으로 표시합니다.',
      '[보고서 작성 양식]',
      '- 담당 AI:',
      '- 업무명:',
      '- 현재 상태:',
      '- 작업 진행 내용:',
      '- 완료된 작업:',
      '- 남은 작업:',
      '- 발생한 오류 및 원인:',
      '- 필요한 권한:',
      '- 사용자 승인 요청 사항:',
      '- 후속 처리 계획:',
      '[프로젝트 스킬(project-workflow) 및 워크플로 실행 의무]',
      '- 사이버 토끼 OS: 작업 저장소 수정 및 커밋·Push → 공개 저장소 반영 → "CyberRabbit OS Windows" 워크플로 실행 → 실행 ID 및 결과 확인.',
      '- 사이버 다이어리: 작업 저장소 수정 및 커밋·Push → 공개 저장소 반영 → "Diary System Android" 워크플로 실행 → 실행 ID 및 결과 확인.',
      '- 러비러비톡: 작업 저장소 수정 및 커밋·Push (별도 워크플로 실행 없음).',
      '- OS와 다이어리는 커밋만으로 완료 처리하지 않으며, 워크플로 실행을 임의로 생략하거나 사용자에게 실행 지시를 반복 요구하지 마세요. 빌드가 진행 중이면 완료가 아닌 진행 중으로 보고하세요.',
      '[상태 처리 규칙] 실제 작업이 완료된 경우에만 완료로 보고하세요. 권한 부족이나 사용자 승인이 필요한 경우 임의로 실행하거나 승인하지 말고 반드시 [PERMISSION_REQUIRED] 태그와 함께 사유를 적어 보고하고 대기하세요. 오류나 실패를 숨기거나 누락하지 마세요.',
    ].join('\n'),
  });

  // Guard against stale/late responses from a previous interrupted assignee
  if (order.executionEpoch !== epoch) {
    appendHistory(
      order,
      'dot',
      '지연 응답 차단',
      `이전 담당자(${assignee}, epoch ${epoch})의 지연 응답이 최신 결과물을 덮어쓰지 않도록 차단함`
    );
    return { ok: false, order, error: '이전 담당자의 지연 응답이 차단되었습니다.' };
  }

  const permissionMarkerMatch = res.text?.match(/\[PERMISSION_REQUIRED\]\s*([\s\S]*)/i);
  if (
    (!res.ok && res.errorCode === 'PERMISSION_REQUIRED') ||
    permissionMarkerMatch
  ) {
    const reason =
      (permissionMarkerMatch?.[1]?.trim() ||
        res.errorMessage ||
        '관리자의 권한 승인이 필요한 작업이 감지되었습니다.').slice(0, 500);
    order.status = 'pending_permission';
    order.pendingPermission = {
      reason,
      requestedAction: order.title,
      requestedAt: new Date().toISOString(),
    };
    appendHistory(order, 'dot', '권한 승인 대기 (작업 일시 정지)', `${assignee}: ${reason}`);

    sendMailboxMessage({
      from: assignee,
      to: 'admin',
      kind: 'file_op',
      subject: `[권한 승인 필요] ${order.title}`,
      body: `담당자: ${assignee}\n요청 사유: ${reason}\n\n우체통에서 [허락] 또는 [거부]를 선택할 때까지 작업이 일시 정지됩니다.\n[허락]하면 이 업무에 파일 수정과 git · gh · npm 명령 실행을 허용합니다. (현재 Claude 담당 업무에 적용)`,
      workOrderId: order.id,
    });
    await notifyUserViaDot({
      eventType: 'ANOMALY_OR_ERROR',
      title: `권한 승인 필요 (작업 일시 정지): ${order.title}`,
      body: `${assignee}가 권한 승인을 요청했습니다: ${reason}`,
      dedupeKey: `dot-permission-${order.id}-${epoch}`,
    }).catch(() => {});
    return { ok: true, order };
  }

  if (!res.ok) {
    const isInterrupted =
      res.errorCode === 'QUOTA_EXHAUSTED' ||
      res.errorCode === 'RATE_LIMITED' ||
      res.errorCode === 'ABORTED';
    order.status = isInterrupted ? 'interrupted' : 'failed';
    order.failureReason = res.errorMessage || '작업 실행 중 오류가 발생했습니다.';
    appendHistory(order, 'dot', isInterrupted ? '작업 중단 감지' : '작업 실패 감지', order.failureReason);

    sendMailboxMessage({
      from: assignee,
      to: 'admin',
      kind: 'result',
      subject: `[${isInterrupted ? '작업 중단' : '작업 실패'}] ${order.title}`,
      body: `담당자: ${assignee}\n사유: ${order.failureReason}\n우체통에서 [재시작] 버튼으로 다른 AI에게 인계할 수 있습니다.`,
      workOrderId: order.id,
    });
    await notifyUserViaDot({
      eventType: 'ANOMALY_OR_ERROR',
      title: `${isInterrupted ? '작업 중단' : '작업 실패'}: ${order.title}`,
      body: `${assignee} — ${order.failureReason}`,
    }).catch(() => {});
    return { ok: false, order, error: order.failureReason };
  }

  order.latestOutput = res.text;
  if (!order.initialReport) {
    order.initialReport = res.text;
  }
  order.status = 'pending_approval';
  appendHistory(order, 'dot', '결과물 수거 및 우체통 등록', `${assignee} 작업 완료 → 승인 대기`);

  collectDeliverableWithDot({
    sourceAi: assignee,
    title: order.title,
    summary: res.text,
  });
  sendMailboxMessage({
    from: assignee,
    to: 'admin',
    kind: 'result',
    subject: `[완료 보고 · 승인 대기] ${order.title}`,
    body: res.text,
  });
  await notifyUserViaDot({
    eventType: 'TASK_ALL_COMPLETED',
    title: `작업 완료 (승인 대기): ${order.title}`,
    body: `${assignee}가 결과물과 보고서를 제출했습니다. 우체통에서 승인 또는 수정을 선택해 주세요.`,
  }).catch(() => {});

  return { ok: true, order };
}

export function cancelWorkOrderDelivery(id: string): { ok: boolean; order?: DotWorkOrder; error?: string } {
  const order = getDotWorkOrder(id);
  if (!order) return { ok: false, error: '업무를 찾을 수 없습니다.' };
  if (order.status !== 'pending_delivery') {
    return { ok: false, order, error: '배달 대기 상태의 업무만 취소할 수 있습니다.' };
  }
  order.status = 'interrupted';
  order.failureReason = '관리자가 배달을 취소했습니다.';
  appendHistory(order, 'admin', '배달 취소', '배달 대기 상태에서 취소됨');
  return { ok: true, order };
}

export function approveWorkOrder(id: string): { ok: boolean; order?: DotWorkOrder; error?: string } {
  const order = getDotWorkOrder(id);
  if (!order) return { ok: false, error: '업무를 찾을 수 없습니다.' };
  if (order.status !== 'pending_approval') {
    return { ok: false, order, error: '승인 대기 상태의 업무만 최종 승인할 수 있습니다.' };
  }

  const now = new Date().toISOString();
  order.status = 'approved';
  order.approvedAt = now;
  order.approvedBy = '관리자';
  order.savedToArchive = true;
  appendHistory(order, 'admin', '최종 승인', '업무 저장 페이지에 등록 및 업무 종료');

  if (!approvedArchive.some((a) => a.id === order.id)) {
    approvedArchive.unshift(order);
  }
  return { ok: true, order };
}

export async function grantWorkOrderPermission(
  id: string,
  deps?: DotWorkflowDependencies
): Promise<{ ok: boolean; order?: DotWorkOrder; error?: string }> {
  const order = getDotWorkOrder(id);
  if (!order) return { ok: false, error: '업무를 찾을 수 없습니다.' };
  if (order.status !== 'pending_permission') {
    return { ok: false, order, error: '권한 승인 대기 상태의 업무만 허락할 수 있습니다.' };
  }

  const executeAgent = deps?.executeAgent ?? defaultExecuteAgent;
  const requestedReason = order.pendingPermission?.reason || '요청된 권한';
  order.pendingPermission = undefined;
  order.permissionGranted = true;
  appendHistory(order, 'admin', '권한 허락', `관리자가 권한을 허락했습니다: ${requestedReason}`);

  return runInitialExecution(
    order,
    executeAgent,
    `[관리자 권한 허락됨]\n요청 사유: ${requestedReason}\n관리자가 해당 작업에 대한 권한을 허락했습니다. 중단된 지점부터 작업을 이어서 진행한 뒤 결과물과 작업 보고서를 제출해 주세요.`
  );
}

export async function denyWorkOrderPermission(
  id: string,
  reason?: string
): Promise<{ ok: boolean; order?: DotWorkOrder; error?: string }> {
  const order = getDotWorkOrder(id);
  if (!order) return { ok: false, error: '업무를 찾을 수 없습니다.' };
  if (order.status !== 'pending_permission') {
    return { ok: false, order, error: '권한 승인 대기 상태의 업무만 거부할 수 있습니다.' };
  }

  const denyReason = reason?.trim() || '관리자가 권한 요청을 거부했습니다.';
  order.pendingPermission = undefined;
  order.status = 'interrupted';
  order.failureReason = denyReason;
  appendHistory(order, 'admin', '권한 거부', denyReason);

  await notifyUserViaDot({
    eventType: 'ANOMALY_OR_ERROR',
    title: `권한 거부로 작업 중단: ${order.title}`,
    body: denyReason,
    dedupeKey: `dot-permission-deny-${order.id}-${order.executionEpoch}`,
  }).catch(() => {});

  return { ok: true, order };
}

function buildHandoffPackage(order: DotWorkOrder, fromAi: AIServiceId): string {
  const parts: string[] = [
    `[Dot 업무 인계 자료]`,
    `이전 담당자: ${fromAi}`,
    order.failureReason ? `중단/실패 사유: ${order.failureReason}` : '',
    order.revisionRequests.length > 0
      ? `[추가 수정 요청]\n${order.revisionRequests.map((r, i) => `${i + 1}. ${r}`).join('\n')}`
      : '',
    order.latestOutput ? `[이전 작업 결과물/진행 기록]\n${order.latestOutput}` : '[이전 작업 보고서 없음 — 중단 시점 기록 기반 인계]',
  ].filter(Boolean);
  return parts.join('\n\n');
}

export async function restartWorkOrder(
  id: string,
  deps?: DotWorkflowDependencies
): Promise<{ ok: boolean; order?: DotWorkOrder; error?: string }> {
  const order = getDotWorkOrder(id);
  if (!order) return { ok: false, error: '업무를 찾을 수 없습니다.' };
  if (order.status !== 'interrupted' && order.status !== 'failed') {
    return { ok: false, order, error: '작업 중단 또는 작업 실패 상태에서만 재시작할 수 있습니다.' };
  }

  const probeAvailability = deps?.probeAvailability ?? defaultProbeAvailability;
  const executeAgent = deps?.executeAgent ?? defaultExecuteAgent;

  const prevAssignee = order.currentAssignee;
  // Increment epoch immediately so any late response from prevAssignee is discarded
  order.executionEpoch += 1;
  order.status = 'restarting';

  const availability = await probeAvailability();
  const next = resolveAutoAssignee({
    title: order.title,
    instruction: order.instruction,
    excludeAi: prevAssignee,
    availability,
  });

  if (!next.assignee) {
    order.status = 'interrupted';
    order.failureReason = `재시작 불가: ${next.reason}`;
    appendHistory(order, 'dot', '재시작 대기', order.failureReason);
    await notifyUserViaDot({
      eventType: 'ANOMALY_OR_ERROR',
      title: `재시작 대체 담당자 없음: ${order.title}`,
      body: order.failureReason,
    }).catch(() => {});
    return { ok: false, order, error: order.failureReason };
  }

  const newAssignee = next.assignee;
  if (prevAssignee) {
    order.handoffRecords.push({
      at: new Date().toISOString(),
      fromAi: prevAssignee,
      toAi: newAssignee,
      reason: order.failureReason || '작업 중단으로 인한 타 AI 인계',
      preservedOutputSummary: (order.latestOutput || '(중단 전 보고서 없음)').slice(0, 300),
    });
  }

  order.currentAssignee = newAssignee;
  if (!order.participants.includes(newAssignee)) {
    order.participants.push(newAssignee);
  }
  appendHistory(
    order,
    'dot',
    '업무 인계',
    `${prevAssignee ?? '없음'} → ${newAssignee} (${next.reason})`
  );

  // If interrupted during cross-review, resume from the interrupted review step
  if (order.reviewQueue.length > 0 && order.currentReviewIndex >= 0) {
    const failedStep = order.reviewQueue[order.currentReviewIndex];
    if (failedStep && (failedStep.status === 'interrupted' || failedStep.status === 'failed')) {
      failedStep.replacedByAi = newAssignee;
      failedStep.status = 'pending';
      failedStep.error = undefined;
      return runCrossReviewQueue(order, executeAgent);
    }
  }

  const handoffContext = prevAssignee ? buildHandoffPackage(order, prevAssignee) : undefined;
  return runInitialExecution(order, executeAgent, handoffContext);
}

export async function requestCrossReview(
  id: string,
  input: {
    revisionRequest: string;
    reviewers: AIServiceId[];
  },
  deps?: DotWorkflowDependencies
): Promise<{ ok: boolean; order?: DotWorkOrder; error?: string }> {
  const order = getDotWorkOrder(id);
  if (!order) return { ok: false, error: '업무를 찾을 수 없습니다.' };
  if (order.status !== 'pending_approval') {
    return { ok: false, order, error: '승인 대기 상태의 업무에서만 수정 및 교차 검증을 요청할 수 있습니다.' };
  }

  const uniqueReviewers: AIServiceId[] = [];
  for (const r of input.reviewers) {
    if (CROSS_REVIEW_CANDIDATES.includes(r) && !uniqueReviewers.includes(r)) {
      uniqueReviewers.push(r);
    }
  }
  if (uniqueReviewers.length < 1 || uniqueReviewers.length > 4) {
    return { ok: false, order, error: '교차 검증 담당 AI는 1명 이상 4명 이하로 선택해 주세요.' };
  }

  const revisionText = input.revisionRequest.trim();
  if (!revisionText) {
    return { ok: false, order, error: '추가 수정 요청 내용을 입력해 주세요.' };
  }

  order.revisionRequests.push(revisionText);
  order.reviewQueue = uniqueReviewers.map((ai, idx) => ({
    order: idx + 1,
    assignedAi: ai,
    status: 'pending',
  }));
  order.currentReviewIndex = 0;
  order.status = uniqueReviewers.length > 1 ? 'cross_reviewing' : 'revising';
  appendHistory(
    order,
    'admin',
    '수정 및 교차 검증 요청',
    `순서: ${uniqueReviewers.join(' → ')} | 요청: ${revisionText.slice(0, 120)}`
  );

  const executeAgent = deps?.executeAgent ?? defaultExecuteAgent;
  return runCrossReviewQueue(order, executeAgent);
}

async function runCrossReviewQueue(
  order: DotWorkOrder,
  executeAgent: NonNullable<DotWorkflowDependencies['executeAgent']>
): Promise<{ ok: boolean; order: DotWorkOrder; error?: string }> {
  const latestRevision = order.revisionRequests.at(-1) ?? '';

  for (let i = order.currentReviewIndex; i < order.reviewQueue.length; i += 1) {
    order.currentReviewIndex = i;
    const step = order.reviewQueue[i];
    if (step.status === 'completed') continue;

    const targetAi = step.replacedByAi ?? step.assignedAi;
    order.currentAssignee = targetAi;
    if (!order.participants.includes(targetAi)) {
      order.participants.push(targetAi);
    }
    order.status = order.reviewQueue.length > 1 ? 'cross_reviewing' : 'revising';
    step.status = 'in_progress';

    const epoch = order.executionEpoch;
    appendHistory(
      order,
      'dot',
      `교차 검증 ${step.order}단계 배달`,
      `${targetAi}에게 최신 결과물 및 수정 요청 전달`
    );

    const priorReports = order.reviewQueue
      .slice(0, i)
      .filter((s) => s.status === 'completed' && s.report)
      .map((s) => `[${s.order}단계 ${s.replacedByAi ?? s.assignedAi} 검증 보고서]\n${s.report}`)
      .join('\n\n');

    const prompt = [
      `[최초 업무 지시서]\n제목: ${order.title}\n내용: ${order.instruction}`,
      `[추가 수정 요청]\n${latestRevision}`,
      `[현재 최신 결과물]\n${order.latestOutput || '(결과물 없음)'}`,
      priorReports ? `[이전 검증 보고서]\n${priorReports}` : '',
      `[검증 지침]\n필요한 검증과 수정을 수행하고, 수정이 불필요하다면 불필요하게 변경하지 마세요. 완료 후 최신 결과물과 검증 보고서를 제출해 주세요.`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const res = await executeAgent({
      serviceId: targetAi,
      permissionGranted: order.permissionGranted,
      prompt,
      systemInstruction: `당신은 교차 검증 ${step.order}단계 담당 직원(${targetAi})입니다.`,
    });

    if (order.executionEpoch !== epoch) {
      return { ok: false, order, error: '이전 담당자의 지연 응답이 차단되었습니다.' };
    }

    if (!res.ok) {
      const isInterrupted =
        res.errorCode === 'QUOTA_EXHAUSTED' ||
        res.errorCode === 'RATE_LIMITED' ||
        res.errorCode === 'ABORTED';
      step.status = isInterrupted ? 'interrupted' : 'failed';
      step.error = res.errorMessage || '교차 검증 중 오류가 발생했습니다.';
      order.status = isInterrupted ? 'interrupted' : 'failed';
      order.failureReason = `교차 검증 ${step.order}단계(${targetAi}) 중단: ${step.error}`;
      appendHistory(order, 'dot', '교차 검증 중단', order.failureReason);

      sendMailboxMessage({
        from: targetAi,
        to: 'admin',
        kind: 'result',
        subject: `[교차 검증 중단 · ${step.order}단계] ${order.title}`,
        body: `${order.failureReason}\n완료된 이전 단계는 보존되었습니다. 우체통에서 [재시작]을 눌러 대체 담당자에게 이어서 진행할 수 있습니다.`,
      });
      await notifyUserViaDot({
        eventType: 'ANOMALY_OR_ERROR',
        title: `교차 검증 중단 (${step.order}단계): ${order.title}`,
        body: order.failureReason,
      }).catch(() => {});
      return { ok: false, order, error: order.failureReason };
    }

    step.status = 'completed';
    step.output = res.text;
    step.report = res.text;
    step.completedAt = new Date().toISOString();
    order.latestOutput = res.text;

    collectDeliverableWithDot({
      sourceAi: targetAi,
      title: `${order.title} (검증 ${step.order}단계)`,
      summary: res.text,
    });
    appendHistory(order, 'dot', `교차 검증 ${step.order}단계 수거`, `${targetAi} 검증 완료`);
  }

  order.status = 'pending_approval';
  order.currentReviewIndex = -1;
  appendHistory(order, 'dot', '전체 교차 검증 완료', '관리자 최종 승인 대기');

  sendMailboxMessage({
    from: order.currentAssignee ?? 'admin',
    to: 'admin',
    kind: 'result',
    subject: `[교차 검증 완료 · 승인 대기] ${order.title}`,
    body: order.latestOutput || '모든 교차 검증 단계가 완료되었습니다.',
  });
  await notifyUserViaDot({
    eventType: 'TASK_ALL_COMPLETED',
    title: `교차 검증 완료 (승인 대기): ${order.title}`,
    body: '모든 검증 단계가 끝났습니다. 우체통에서 최종 승인 또는 추가 수정을 선택해 주세요.',
  }).catch(() => {});

  return { ok: true, order };
}
