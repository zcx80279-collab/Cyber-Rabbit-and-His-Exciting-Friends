import type {
  AIAgentConfig,
  AIServiceId,
  ChatMode,
  CommandTargetMode,
  SavedDeliverable,
  TaskRecord,
  TaskStatus,
} from '../types/controlCenter.ts';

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
    shortHint: '확정 업무 전달 · 우측 업무 목록 등록',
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

const REUSABLE_DUPLICATE_BLOCK_STATUSES = new Set<TaskStatus>([
  'QUEUED',
  'ANALYZING',
  'DELEGATED',
  'IN_PROGRESS',
  'COMPLETED',
  'PARTIAL',
]);

export function findDuplicateWorkOrderTask(
  tasks: ReadonlyArray<TaskRecord>,
  commandText: string,
  targetMode: CommandTargetMode,
  targetAiId?: AIServiceId
): TaskRecord | null {
  const dedupeKey = buildTaskDedupeKey(commandText, targetMode, targetAiId);
  for (const task of tasks) {
    if (!REUSABLE_DUPLICATE_BLOCK_STATUSES.has(task.status)) {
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

export function shouldArchiveDeliverable(params: {
  chatMode: ChatMode;
  taskStatus: TaskStatus;
  isIntermediate: boolean;
  finalOutputText: string;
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
  return params.finalOutputText.trim().length > 0;
}

export function mergeSavedDeliverables(
  existing: ReadonlyArray<SavedDeliverable> | undefined,
  next: SavedDeliverable
): SavedDeliverable[] {
  const list = Array.isArray(existing) ? existing : [];
  const filtered = list.filter((item) => item.taskId !== next.taskId);
  return [next, ...filtered].slice(0, 200);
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
