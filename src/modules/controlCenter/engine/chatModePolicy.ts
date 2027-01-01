import type {
  AIAgentConfig,
  AIServiceId,
  ChatMode,
  CommandTargetMode,
  CommonAIMessage,
  HandoffRecord,
  SavedDeliverable,
  SharedControlStore,
  TaskRecord,
  TaskStatus,
  WorkLogEntry,
} from '../types/controlCenter.ts';

export const CHAT_AUTO_CLEANUP_INTERVAL_MS = 3 * 24 * 60 * 60 * 1000;

export const DEFAULT_CHAT_MODE: ChatMode = 'chat';

export const CHAT_MODE_OPTIONS: ReadonlyArray<{
  mode: ChatMode;
  label: string;
  shortHint: string;
  placeholder: string;
  submitLabel: string;
}> = [
  {
    mode: 'chat',
    label: '일반 대화',
    shortHint: '자유 대화 · 업무 미등록',
    placeholder: 'AI 직원과 자유롭게 대화하세요... (Enter 전송, Shift+Enter 줄바꿈)',
    submitLabel: '대화 전송',
  },
  {
    mode: 'meeting',
    label: '회의',
    shortHint: '의견 교환 및 방향 논의 · 업무 미등록',
    placeholder: '회의 안건이나 의견을 입력하세요... (Enter 전송, Shift+Enter 줄바꿈)',
    submitLabel: '의견 전송',
  },
  {
    mode: 'work_order',
    label: '업무 지시',
    shortHint: '확정 업무 전달 · 우측 업무 지시 패널 등록',
    placeholder: '확정된 업무 지시 내용을 입력하세요... (Enter 전송, Shift+Enter 줄바꿈)',
    submitLabel: '업무 지시',
  },
];

export function getChatModeMeta(mode: ChatMode) {
  return (
    CHAT_MODE_OPTIONS.find((item) => item.mode === mode) ?? CHAT_MODE_OPTIONS[0]
  );
}

export function shouldRegisterTaskForMode(chatMode: ChatMode): boolean {
  return chatMode === 'work_order';
}

export function deriveTaskTitle(commandText: string, maxLength = 42): string {
  const firstLine = commandText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  const base = (firstLine ?? commandText.trim()).replace(/\s+/g, ' ');
  if (base.length <= maxLength) {
    return base || '제목 없는 업무';
  }
  return `${base.slice(0, maxLength - 1).trimEnd()}…`;
}

export function normalizeTaskCommandText(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function buildTaskDedupeKey(
  commandText: string,
  targetMode: CommandTargetMode,
  targetAiId?: AIServiceId
): string {
  const normalizedText = normalizeTaskCommandText(commandText);
  const targetPart =
    targetMode === 'individual' ? `individual:${targetAiId ?? ''}` : targetMode;
  return `${targetPart}::${normalizedText}`;
}

const ACTIVE_OR_OPEN_WORK_ORDER_STATUSES = new Set<TaskStatus>([
  'QUEUED',
  'ANALYZING',
  'DELEGATED',
  'IN_PROGRESS',
  'WORK_CONFIRMATION_REQUESTED',
  'NEEDS_USER_CONFIRMATION',
  'HANDOFF_WAITING',
]);

const REUSABLE_DUPLICATE_BLOCK_STATUSES = new Set<TaskStatus>([
  'QUEUED',
  'ANALYZING',
  'DELEGATED',
  'IN_PROGRESS',
  'WORK_CONFIRMATION_REQUESTED',
  'NEEDS_USER_CONFIRMATION',
  'HANDOFF_WAITING',
  'COMPLETED',
  'PARTIAL',
]);

export function isOpenWorkOrderStatus(status: TaskStatus): boolean {
  return ACTIVE_OR_OPEN_WORK_ORDER_STATUSES.has(status);
}

function isRepeatableSkillCommand(commandText: string): boolean {
  return /^\s*(?:@[^\s]+\s+)?\[스킬 실행:/.test(commandText);
}

export function findDuplicateWorkOrderTask(
  tasks: ReadonlyArray<TaskRecord>,
  commandText: string,
  targetMode: CommandTargetMode,
  targetAiId?: AIServiceId
): TaskRecord | null {
  const dedupeKey = buildTaskDedupeKey(commandText, targetMode, targetAiId);
  const blockStatuses = isRepeatableSkillCommand(commandText)
    ? ACTIVE_OR_OPEN_WORK_ORDER_STATUSES
    : REUSABLE_DUPLICATE_BLOCK_STATUSES;
  for (const task of tasks) {
    if (!blockStatuses.has(task.status)) {
      continue;
    }
    const existingKey =
      task.dedupeKey ??
      buildTaskDedupeKey(task.commandText, task.targetMode, task.targetAiId);
    if (existingKey === dedupeKey) {
      return task;
    }
  }
  return null;
}

const FOLLOW_UP_PHRASE_PATTERN =
  /^(추가|수정|보완|변경|다시|이어서|방금|그거|그것|이거|이것|위\s*내용|앞선|이전|참고로|그리고|추가로|수정해|보완해|고쳐|반영해|확인해|설명\s*추가)/i;

const FOLLOW_UP_INLINE_PATTERN =
  /(추가\s*설명|수정\s*요청|다시\s*(작성|정리|수정|검토|확인)|보완해|반영해\s*줘|반영해\s*주세요|수정해\s*줘|수정해\s*주세요|이어서\s*진행)/i;

export function looksLikeFollowUpInstruction(commandText: string): boolean {
  const trimmed = commandText.trim();
  if (!trimmed) return false;
  return (
    FOLLOW_UP_PHRASE_PATTERN.test(trimmed) ||
    FOLLOW_UP_INLINE_PATTERN.test(trimmed)
  );
}

/**
 * Resolves an existing open work order to attach a follow-up / revision request to,
 * preventing duplicate task creation for ongoing work.
 */
export function findFollowUpTargetTask(params: {
  tasks: ReadonlyArray<TaskRecord>;
  commandText: string;
  targetMode: CommandTargetMode;
  targetAiId?: AIServiceId;
  explicitLinkedTaskId?: string | null;
}): TaskRecord | null {
  const { tasks, commandText, targetMode, targetAiId, explicitLinkedTaskId } =
    params;

  // 1. Explicit link selected by operator (must still be an existing non-completed task)
  if (explicitLinkedTaskId) {
    const explicit = tasks.find((t) => t.id === explicitLinkedTaskId);
    if (explicit && isOpenWorkOrderStatus(explicit.status)) {
      return explicit;
    }
  }

  // 2. Implicit follow-up/revision detection against the most recent open task for the same target
  if (looksLikeFollowUpInstruction(commandText)) {
    const matchingOpen = tasks.find(
      (t) =>
        isOpenWorkOrderStatus(t.status) &&
        t.targetMode === targetMode &&
        (targetMode !== 'individual' || t.targetAiId === targetAiId)
    );
    if (matchingOpen) {
      return matchingOpen;
    }
  }

  return null;
}

/**
 * Phase 2 rule: AI simply finishing a reply does NOT mark a task COMPLETED.
 * Successful AI execution transitions the task to NEEDS_USER_CONFIRMATION
 * (or HANDOFF_WAITING when handoff is pending), awaiting explicit completion.
 */
export function derivePostExecutionTaskStatus(params: {
  aborted: boolean;
  successCount: number;
  blockedCount: number;
  hasError?: boolean;
}): TaskStatus {
  if (params.aborted) {
    return 'STOPPED';
  }
  if (params.successCount > 0 && params.blockedCount === 0) {
    return 'NEEDS_USER_CONFIRMATION';
  }
  if (params.successCount > 0 && params.blockedCount > 0) {
    return 'NEEDS_USER_CONFIRMATION';
  }
  return params.hasError ? 'ERROR' : 'BLOCKED';
}

export const PLAN_APPROVAL_REASON = '업무 계획서 승인 요청 (작업 미완료)';

/**
 * AI 응답이 실제 작업 완료 보고가 아니라 "계획서를 승인해 달라"는 요청인지 판별한다.
 * 작업을 마쳤다고 명시한 보고는 완료 보고로 취급한다.
 */
export function detectPlanApprovalRequest(text: string): boolean {
  if (!/(계획서|계획안|(작업|업무|실행|구현|수정)\s*계획|implementation plan)/i.test(text)) {
    return false;
  }
  if (/(작업|구현|수정|개발)(을|를)?\s*(모두\s*)?(완료(했|하였|되었|됐)|마쳤)/.test(text)) {
    return false;
  }
  return /승인\s*(을\s*)?(요청|부탁|바랍|바람|대기|해\s*주|하시면)|승인\s*(후|받은\s*후|되면)[^\n]{0,40}(진행|착수|시작)|(진행|착수)해도\s*(될까|되겠|괜찮)/.test(
    text
  );
}

export function shouldArchiveDeliverable(params: {
  chatMode: ChatMode;
  taskStatus: TaskStatus;
  isIntermediate: boolean;
  finalOutputText: string;
  explicitCompletionConfirmed?: boolean;
}): boolean {
  if (params.chatMode !== 'work_order') {
    return false;
  }
  if (params.isIntermediate) {
    return false;
  }
  if (params.taskStatus !== 'COMPLETED') {
    return false;
  }
  if (!params.explicitCompletionConfirmed) {
    return false;
  }
  return params.finalOutputText.trim().length > 0;
}

/**
 * Groups and merges saved deliverables strictly by taskId (1 archive card per task)
 * while preserving all previously saved entries and attached work logs/handoff records.
 */
export function mergeSavedDeliverables(
  existing: ReadonlyArray<SavedDeliverable> | undefined,
  next: SavedDeliverable
): SavedDeliverable[] {
  const list = Array.isArray(existing) ? existing : [];
  const prevForTask = list.find((item) => item.taskId === next.taskId);
  const mergedWorkLogs = mergeById<WorkLogEntry>(
    prevForTask?.workLogs,
    next.workLogs
  );
  const mergedHandoffs = mergeById<HandoffRecord>(
    prevForTask?.handoffRecords,
    next.handoffRecords
  );
  const mergedRefs = Array.from(
    new Set([
      ...(prevForTask?.artifactReferences ?? []),
      ...(next.artifactReferences ?? []),
    ])
  ).filter((ref) => ref.trim().length > 0);
  const mergedAgents = Array.from(
    new Set([...(prevForTask?.agentIds ?? []), ...next.agentIds])
  );

  const grouped: SavedDeliverable = {
    ...prevForTask,
    ...next,
    id: prevForTask?.id ?? next.id,
    savedAt: prevForTask?.savedAt ?? next.savedAt,
    updatedAt: next.updatedAt ?? next.savedAt,
    agentIds: mergedAgents,
    workLogs: mergedWorkLogs,
    handoffRecords: mergedHandoffs,
    artifactReferences: mergedRefs,
  };

  const others = list.filter((item) => item.taskId !== next.taskId);
  return [grouped, ...others].slice(0, 200);
}

function mergeById<T extends { id: string }>(
  prev: ReadonlyArray<T> | undefined,
  next: ReadonlyArray<T> | undefined
): T[] {
  const map = new Map<string, T>();
  for (const item of prev ?? []) {
    map.set(item.id, item);
  }
  for (const item of next ?? []) {
    map.set(item.id, item);
  }
  return Array.from(map.values());
}

export function isAgentPaidConnected(agent: AIAgentConfig | undefined): boolean {
  if (!agent) return false;
  return (
    agent.connectionStatus === '연결됨' && agent.probe?.accountTier === 'paid'
  );
}

export function resolveAgentSelectedModel(
  agent: AIAgentConfig | undefined,
  selectedModelsByAgent?: Partial<Record<AIServiceId, string>>
): string | undefined {
  if (!agent || !agent.probe?.modelCatalog) {
    return undefined;
  }
  const catalog = agent.probe.modelCatalog;
  const preferred = selectedModelsByAgent?.[agent.id];
  if (
    preferred &&
    catalog.models.some((modelOption) => modelOption.id === preferred)
  ) {
    return preferred;
  }
  if (
    catalog.defaultModelId &&
    catalog.models.some(
      (modelOption) => modelOption.id === catalog.defaultModelId
    )
  ) {
    return catalog.defaultModelId;
  }
  return catalog.models[0]?.id;
}

export interface ImeEnterCheckInput {
  key: string;
  shiftKey: boolean;
  isComposing?: boolean;
  keyCode?: number;
  composingRefActive: boolean;
  compositionJustEnded: boolean;
}

/**
 * Determines whether a keydown event should submit the chat input.
 * Strictly guards against Korean/CJK IME composition commits so Enter during
 * or immediately after compositionend never prematurely submits or drops syllables.
 */
export function shouldSubmitOnEnterKeyDown(input: ImeEnterCheckInput): boolean {
  if (input.key !== 'Enter') {
    return false;
  }
  if (input.shiftKey) {
    return false;
  }
  if (
    input.isComposing ||
    input.composingRefActive ||
    input.compositionJustEnded ||
    input.keyCode === 229
  ) {
    return false;
  }
  return true;
}

/**
 * Enforces that only the human administrator ('USER') can sign or discard work reports.
 */
export function assertAdminReviewAuthority(
  actorId: AIServiceId | 'USER' | undefined,
  action: 'sign' | 'discard'
): void {
  const actor = actorId ?? 'USER';
  if (actor !== 'USER') {
    throw new Error(
      action === 'sign'
        ? '업무 서명 및 저장은 관리자만 수행할 수 있습니다.'
        : '업무 폐기는 관리자만 수행할 수 있습니다.'
    );
  }
}

function parseTimestampMs(iso: string | undefined): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Checks whether the 3-day collaboration chat cleanup window has elapsed,
 * including missed windows while the app was closed.
 */
export function shouldRunChatAutoCleanup(
  store: Pick<SharedControlStore, 'messages' | 'lastChatCleanupAt'>,
  nowMs: number = Date.now()
): boolean {
  const lastCleanupMs = parseTimestampMs(store.lastChatCleanupAt);
  if (lastCleanupMs !== null) {
    return nowMs - lastCleanupMs >= CHAT_AUTO_CLEANUP_INTERVAL_MS;
  }

  // First-time upgrade with no recorded cleanup timestamp:
  // trigger immediately if the oldest existing message is already >= 3 days old.
  let oldestMessageMs: number | null = null;
  for (const msg of store.messages ?? []) {
    const ms = parseTimestampMs(msg.timestamp);
    if (ms !== null && (oldestMessageMs === null || ms < oldestMessageMs)) {
      oldestMessageMs = ms;
    }
  }
  if (oldestMessageMs !== null) {
    return nowMs - oldestMessageMs >= CHAT_AUTO_CLEANUP_INTERVAL_MS;
  }
  return false;
}

/**
 * Clears collaboration chat history every 3 days while strictly preserving
 * signed saved deliverables, in-progress tasks, and review-pending tasks.
 */
export function evaluateCollaborationChatAutoCleanup(
  store: SharedControlStore,
  nowMs: number = Date.now()
): {
  messages: CommonAIMessage[];
  lastChatCleanupAt: string;
  removedCount: number;
  changed: boolean;
} {
  const nowIso = new Date(nowMs).toISOString();
  const currentMessages = Array.isArray(store.messages) ? store.messages : [];
  const lastCleanupMs = parseTimestampMs(store.lastChatCleanupAt);

  if (shouldRunChatAutoCleanup(store, nowMs)) {
    return {
      messages: [],
      lastChatCleanupAt: nowIso,
      removedCount: currentMessages.length,
      changed: true,
    };
  }

  // Initialize lastChatCleanupAt once on upgraded stores so the 3-day timer persists across restarts
  if (lastCleanupMs === null) {
    let anchorIso = nowIso;
    let oldestMs: number | null = null;
    for (const msg of currentMessages) {
      const ms = parseTimestampMs(msg.timestamp);
      if (ms !== null && (oldestMs === null || ms < oldestMs)) {
        oldestMs = ms;
        anchorIso = msg.timestamp;
      }
    }
    return {
      messages: currentMessages,
      lastChatCleanupAt: anchorIso,
      removedCount: 0,
      changed: true,
    };
  }

  return {
    messages: currentMessages,
    lastChatCleanupAt: store.lastChatCleanupAt!,
    removedCount: 0,
    changed: false,
  };
}
