import { COMMIT_HOLD_RULE, defaultTosuniStage, type TosuniStage } from './tosuniStage.ts';
import {
  buildPipelineHandoffPrompt,
  hydrateCodingWorkspacePolicy,
  hydratePipelineConfigs,
  isTosuniBlock,
  normalizeTaskPipelineExecution,
} from './pipelineEngine.ts';
import type {
  CodingWorkspacePolicy,
  PipelineConfigMap,
  TaskPipelineExecution,
  TaskPipelineTracker,
  TaskProject,
} from '../types/controlCenter.ts';
import {
  AI_CONNECTORS,
  deriveWorkStatusFromProbe,
  probeAllConnectors,
} from '../connectors/aiConnectors.ts';
import { evaluateAutoClockOut } from './autoClockOutPolicy.ts';
import { buildPromptWithAttachments } from './attachmentHelper.ts';
import { defaultRuntimeBridge, type RuntimeBridge } from '../runtime/runtimeBridge.ts';
import { DEPARTMENTS, type SharedStorageProvider } from '../storage/sharedRepository.ts';
import type {
  AIAgentConfig,
  AIServiceId,
  AgentDetailedSettings,
  AgentPersonalGuideline,
  ChatAttachment,
  ChatMode,
  CommandRecord,
  CommandTargetMode,
  CommonAIMessage,
  ControlCenterLayoutPreferences,
  DepartmentId,
  ErrorRecord,
  GeneralTeamPolicy,
  HandoffRecord,
  HandoffStage,
  ProjectAdditionalRecordsSection,
  ProjectStoragePaths,
  Rank,
  ReferenceDocument,
  ReferenceDocumentFormat,
  ReferenceProject,
  SavedDeliverable,
  SharedControlStore,
  StorageDriveKey,
  StorageVaultKind,
  TaskAssignment,
  TaskIndependentReviewRecord,
  TaskRecord,
  TaskStatus,
  TeamPromptId,
  WorkLogEntry,
  WorkPlanRecord,
  WorkPlanRevisionResult,
  WorkPlanStatus,
} from '../types/controlCenter.ts';
import {
  assertAdminReviewAuthority,
  buildTaskDedupeKey,
  DEFAULT_CHAT_MODE,
  derivePostExecutionTaskStatus,
  detectPlanApprovalRequest,
  PLAN_APPROVAL_REASON,
  deriveTaskTitle,
  evaluateCollaborationChatAutoCleanup,
  findDuplicateWorkOrderTask,
  findFollowUpTargetTask,
  mergeSavedDeliverables,
  resolveAgentSelectedModel,
  shouldArchiveDeliverable,
  shouldRegisterTaskForMode,
} from './chatModePolicy.ts';
import { evaluateAgentTaskPermission } from './aiRolePermissions.ts';
import {
  APPROVAL_RULE_TOPIC_PATTERN,
  MAX_SUPPORT_ROUNDS,
  buildCollaborationProtocolInstruction,
  buildResumeAfterSupportPrompt,
  buildResumeContext,
  buildSupportContext,
  buildSupportPrompt,
  buildSupportReviewContext,
  buildSupportReviewPrompt,
  getAiDisplayName,
  parseSupportRequest,
  listSupportReviewers,
  parseSupportReviewVerdict,
  requiresApprovalForSupportRequest,
  shouldReviewSupportResult,
  stripSupportTags,
  summarizeText,
} from './collaborationRelay.ts';
import type { AiCollaborationRecord } from '../types/controlCenter.ts';
import { takeNextByPriority } from './taskPriority.ts';
import { planWaitMs } from './planGate.ts';
import { reviewInstruction } from './reviewInstruction.ts';
import {
  buildSelectiveReferencePromptBlock,
  canCodingAgentStartWork,
  checkCommandAuthorityForAssignment,
  clampLayoutPreferences,
  createDefaultAgentDetailedSettings,
  createDefaultCodingTeamLock,
  createDefaultGeneralTeamPolicy,
  createDefaultPersonalGuideline,
  createDefaultProjectAdditionalRecords,
  createDefaultUnifiedGuidelines,
  findRelevantReferenceMatches,
  hydrateReferenceProject,
  hydrateStorageVaultRegistry,
  hydrateTeamPromptsMap,
  normalizeRank,
  resolveCommandAuthority,
} from './governancePolicy.ts';
import {
  sanitizeWindowsEntryName,
  type DiskReferenceFileEntry,
} from '../storage/referenceLibraryStorage.ts';
import {
  buildWorkPlanRevisionPrompts,
  parseWorkPlanRevisionResponse,
} from './workPlanRevision.ts';

/** 모든 업무 실행에 붙는 의무 보고 규칙 */
export const MANDATORY_REPORT_RULE =
  '[의무 보고] 성공·실패와 관계없이 답변 끝에 반드시 "[업무 보고]" 제목을 달고 결과(완료/실패/보류), 한 일, 발생한 오류와 원인, 해결 방법을 짧게 적으세요. 이 보고는 사용자가 읽으므로 영어·전문용어·파일 경로 없이 쉬운 우리말로 항목당 한 줄만 쓰세요. 해당이 없으면 "없음"으로 적고, 실제로 하지 않은 일을 완료로 쓰지 마세요.';

/** 개발팀이 이미지 리소스가 필요할 때 제미나이에게 협업 요청하는 규칙 */
export const DEV_TEAM_IMAGE_REQUEST_RULE = [
  '[이미지 생성 요청 규칙 (개발팀 → 제미나이 · 토순이 키 공유)]',
  '- 개발 업무 중 사진이나 이미지 리소스가 필요하면 직접 임의 생성하지 말고, 제미나이(Gemini)에게 협업으로 이미지 생성을 요청하세요.',
  '- 토순이 전용 유료 API 키는 협업 요청(`"collaborationRequest": true`)이 올 때만 제미나이가 공유해 사용합니다.',
  '- 요청 방법: 로컬 중앙통제실 API `POST http://127.0.0.1:3000/api/control-center/gemini/generate-image`에 JSON `{ "prompt": "이미지 설명", "outputPath": "저장할 절대경로.png", "aspectRatio": "16:9", "requestedBy": "담당자ID", "taskId": "현재업무ID", "collaborationRequest": true }`를 전송해 생성된 PNG 파일 경로를 받아 사용하세요.',
  '- 생성된 이미지를 사용자에게 전달할 때는 반환된 `filePath`(또는 `previewUrl`)를 보고서 본문에 반드시 함께 적어 주세요. 보고서 화면에서 자동으로 이미지 미리보기와 다운로드 버튼이 표시됩니다.',
  '- 토순이 공유 키가 없거나 이미지 생성이 실패하면 임의로 우회하지 말고 사용자에게 보고하세요.',
].join('\n');

/** 지침 + 계획서·자료실 블록의 전체 한도, 그리고 지침이 길어도 남겨 둘 계획서·자료실 최소 분량 */
const MAX_INSTRUCTION_CHARS = 30_000;
const MIN_EXTRA_BLOCK_CHARS = 2_000;

/** 마지막 "[업무 보고]"를 맨 위 쉬운 요약으로 올립니다. 자세한 기록은 아래에 둡니다. */
export function withEasySummary(outputs: ReadonlyArray<string>): string {
  const full = outputs.join('\n\n---\n\n');
  const at = full.lastIndexOf('[업무 보고]');
  if (at < 0) return full;
  const summary = full.slice(at + '[업무 보고]'.length).split('\n---')[0].trim();
  return `[쉬운 요약]\n${summary}\n\n---\n\n${full}`;
}

function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/** 작업 지시 모드의 업무를 수행할 때만 지시 원문을 서버에 보냅니다. */
function codingOrderText(task: { chatMode?: string; commandText?: string } | undefined, performsWork?: boolean) {
  return performsWork && task?.chatMode === 'work_order' ? task.commandText : undefined;
}

interface ExecuteSingleAgentParams {
  taskId: string;
  agent: AIAgentConfig;
  prompt: string;
  systemInstruction: string;
  generalChatPrompt?: boolean;
  userApprovedExecution: boolean;
  modelOverride?: string;
  contextMessages?: Array<{ from: string; content: string }>;
  attachments?: ChatAttachment[];
  signal: AbortSignal;
  /** false이면 다른 AI에게 도움을 부탁하는 기능을 쓰지 않습니다. (도와주는 AI 자신 등) */
  allowCollaboration?: boolean;
  /** 다른 AI의 협업/지원 요청으로 호출되는 경우 true */
  isCollaborationRequest?: boolean;
  /** 업무를 실제로 수행하는 실행. 검수·요약·전달 확인에는 쓰지 않습니다. */
  performsWork?: boolean;
}

interface ExecuteSingleAgentResult {
  ok: boolean;
  text: string;
  channelUsed: string | null;
  modelUsed?: string | null;
  blockedReason?: string;
  errorCode?: string;
}

interface ParsedDelegationPlan {
  analysis: string;
  assignments: Array<{
    targetAiId: AIServiceId;
    instruction: string;
  }>;
  directSummary?: string;
  workPlan?: {
    title: string;
    content: string;
  };
}

const WORK_PLAN_TAG_REGEX = /\[WORK_PLAN_JSON\]([\s\S]*?)\[\/WORK_PLAN_JSON\]/i;

function extractInlineWorkPlan(rawText: string): {
  cleanedText: string;
  workPlan?: { title: string; content: string };
} {
  const match = rawText.match(WORK_PLAN_TAG_REGEX);
  if (!match) {
    return { cleanedText: rawText };
  }
  const cleanedText = rawText.replace(WORK_PLAN_TAG_REGEX, '').trim();
  try {
    const parsed = JSON.parse(match[1].trim()) as {
      title?: string;
      content?: string;
    };
    if (
      parsed &&
      typeof parsed.title === 'string' &&
      parsed.title.trim().length > 0 &&
      typeof parsed.content === 'string' &&
      parsed.content.trim().length > 0
    ) {
      return {
        cleanedText,
        workPlan: {
          title: parsed.title.trim(),
          content: parsed.content.trim(),
        },
      };
    }
  } catch {
    // Ignore malformed inline work plan JSON
  }
  return { cleanedText };
}

function tryParseDelegationPlan(
  rawText: string,
  agents: AIAgentConfig[],
  leadId: AIServiceId
): ParsedDelegationPlan | null {
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    return null;
  }
  try {
    const parsed = JSON.parse(jsonMatch[0]) as {
      analysis?: string;
      assignments?: Array<{ targetAiId?: string; instruction?: string }>;
      directSummary?: string;
      workPlan?: { title?: string; content?: string };
    };
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    const validIds = new Set(agents.map((a) => a.id));
    const assignments = Array.isArray(parsed.assignments)
      ? parsed.assignments
          .filter(
            (item): item is { targetAiId: AIServiceId; instruction: string } =>
              Boolean(item) &&
              typeof item.targetAiId === 'string' &&
              validIds.has(item.targetAiId as AIServiceId) &&
              item.targetAiId !== leadId &&
              typeof item.instruction === 'string' &&
              item.instruction.trim().length > 0
          )
      : [];

    const workPlan =
      parsed.workPlan &&
      typeof parsed.workPlan === 'object' &&
      typeof parsed.workPlan.title === 'string' &&
      parsed.workPlan.title.trim().length > 0 &&
      typeof parsed.workPlan.content === 'string' &&
      parsed.workPlan.content.trim().length > 0
        ? {
            title: parsed.workPlan.title.trim(),
            content: parsed.workPlan.content.trim(),
          }
        : undefined;

    return {
      analysis: typeof parsed.analysis === 'string' ? parsed.analysis : rawText,
      assignments,
      directSummary:
        typeof parsed.directSummary === 'string' ? parsed.directSummary : undefined,
      workPlan,
    };
  } catch {
    return null;
  }
}

export type ReadDiskReferenceDocumentFn = (
  project: ReferenceProject,
  doc: ReferenceDocument
) => Promise<string | null>;

/**
 * 보고가 권한을 새로 요청하는지 판단합니다. '결과: 완료' 보고에서 지난 권한 문제를 설명한 것은
 * 요청이 아닙니다. 실제 쓰기 거부는 서버가 붙이는 '[추가 권한 필요]' 표시로 잡습니다.
 */
const NEGATED_REQUEST_PATTERN =
  /(?:필요하지\s*않|필요\s*없|요청하지\s*않|변경하지\s*않|삭제하지\s*않|첨부하지\s*않|문제\s*없|이상\s*없|영향\s*없|오류\s*없|없습니다|없음|제외|안\s*함|하지\s*않)/i;

const EXPLICIT_APPROVAL_REQUEST_PATTERN =
  /(?:(?:사용자\s*)?(?:승인|허락|허가)(?:을|를|이)?\s*(?:요청|필요|부탁|바랍니다|해\s*주세요|받아야|대기)|진행해도\s*(?:될까|되겠|괜찮)|승인해\s*주세요|허락해\s*주세요)/i;

const EXPLICIT_ATTACHMENT_REQUEST_PATTERN =
  /(?:(?:추가\s*)?(?:첨부파일|첨부\s*파일|파일|스크린샷|이미지|자료|로그\s*파일)(?:을|를|이|가)?\s*(?:첨부해|전달해|제공해|보내|올려)\s*(?:주세요|주시기|바랍니다|야\s*(?:진행|작업|확인))|(?:추가\s*)?(?:첨부파일|첨부\s*파일|스크린샷|자료)(?:이|가)?\s*(?:필요합니다|필요해요|누락되어|없어(?:서)?\s*(?:진행|작업|확인)\s*(?:할\s*수\s*없|불가)))/i;

const EXPLICIT_CLARIFICATION_REQUEST_PATTERN =
  /(?:(?:추가\s*설명|사용자\s*판단|사용자\s*확인|확인\s*요청)(?:이|을|를)?\s*(?:필요합니다|필요해요|요청합니다|부탁드립니다|해\s*주세요)|(?:명확히\s*해\s*주세요|선택해\s*주세요|어느\s*방식으로\s*진행할까요|진행\s*방향을\s*알려\s*주세요))/i;

const COMPLETED_REPORT_PATTERN =
  /(?:결과\**\s*:\**\s*완료|상태\**\s*:\**\s*완료|작업(?:을|이)?\s*(?:정상\s*)?완료|정상\s*완료|오류\s*없음|단위\s*테스트\s*\d+개\s*통과|(?:구현|수정|작업|검증)(?:을|를)?\s*(?:모두\s*)?(?:완료(?:했|하였|되었|됐)|마쳤))/i;

const EXPLICIT_HOLD_OR_BLOCK_PATTERN =
  /(?:결과\**\s*:\**\s*(?:보류|중단|실패|대기)|진행\s*불가|작업\s*중단|승인\s*대기|\[추가\s*권한\s*필요\]|\[PERMISSION_REQUIRED\])/i;

const MAX_TOSUNI_REWORK_ATTEMPTS = 2;

function isReworkableTosuniHold(holdReason: string): boolean {
  if (
    /(?:저장소의\s*변경\s*내용을\s*확인하지\s*못했습니다|커밋을\s*실행할\s*수\s*없습니다|버전을\s*정할\s*수\s*없습니다|검수\s*못\s*함:)/i.test(
      holdReason
    )
  ) {
    return false;
  }
  return true;
}

function inferTaskProjectFromText(text: string): Exclude<TaskProject, 'etc'> {
  if (/러비/.test(text)) return 'lovey';
  const isOs = /(?<![A-Za-z])OS(?![A-Za-z])|사이버\s*토끼|중앙\s*(?:통제|관리)실/i.test(text);
  if (/사이버\s*다이어리/.test(text) || (!isOs && /다이어리|diary/i.test(text))) {
    return 'diary';
  }
  return 'os';
}

/**
 * 업무 지시서의 대상 버튼 값(일반·개발)을 토순이가 아는 작업 대상으로 바꿉니다.
 * 일반은 커밋 대상이 아닌 'etc', 개발은 내용에서 저장소를 찾습니다(못 찾으면 OS).
 */
export function normalizeTaskProject(project: string | undefined, text: string): TaskProject | undefined {
  if (project === 'general') return 'etc';
  if (project === 'dev') return inferTaskProjectFromText(text);
  return project as TaskProject | undefined;
}

/**
 * 보고가 권한을 새로 요청하는지 판단합니다. '결과: 완료' 보고에서 지난 권한 문제를 설명한 것은
 * 요청이 아닙니다. 실제 쓰기 거부는 서버가 붙이는 '[추가 권한 필요]' 또는 '[PERMISSION_REQUIRED]' 표시로 잡습니다.
 */
export function requestsPermission(text: string): boolean {
  if (text.includes('[추가 권한 필요]') || text.includes('[PERMISSION_REQUIRED]')) return true;
  if (/결과\**\s*:\**\s*완료/.test(text)) return false;
  const lines = text.split(/\r?\n/);
  return lines.some((line) => {
    const trimmed = line.trim();
    if (!trimmed || NEGATED_REQUEST_PATTERN.test(trimmed)) return false;
    return /(?:권한\s*(?:허락|승인|부족|필요)|추가\s*권한|permission\s*(?:denied|required))/i.test(trimmed);
  });
}

/**
 * 작업자 보고가 실제 사용자 확인/승인이 필요한 상태인지 분류합니다.
 * - 삭제, 공개 배포, 비용 발생, 권한 변경, 업무 범위 외 작업 등 기존 승인 규칙에 해당하는 경우에만 사용자에게 직접 승인을 요청합니다.
 * - 정상 완료 보고는 첨부파일/확인 요청으로 오분류하지 않고 토순이 검수로 전달되도록 false를 반환합니다.
 */
export function detectWorkConfirmationRequest(text: string): {
  isConfirmation: boolean;
  kind: 'clarification' | 'attachment' | 'revision' | 'permission' | 'decision';
  reason: string;
} {
  const trimmed = text.trim();
  if (!trimmed) {
    return { isConfirmation: false, kind: 'clarification', reason: '' };
  }
  if (trimmed.includes('[추가 권한 필요]') || trimmed.includes('[PERMISSION_REQUIRED]')) {
    return {
      isConfirmation: true,
      kind: 'permission',
      reason: '추가 권한 허락이 필요합니다.',
    };
  }
  if (detectPlanApprovalRequest(trimmed)) {
    return { isConfirmation: true, kind: 'decision', reason: PLAN_APPROVAL_REASON };
  }
  if (requestsPermission(trimmed)) {
    return {
      isConfirmation: true,
      kind: 'permission',
      reason: '추가 권한 허락이 필요합니다.',
    };
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  // 기존 승인 규칙(삭제, 공개 배포, 비용 발생, 권한 변경, 업무 범위 외 작업)에 대한 명시적 승인 요청
  for (const line of lines) {
    if (NEGATED_REQUEST_PATTERN.test(line)) continue;
    if (APPROVAL_RULE_TOPIC_PATTERN.test(line) && EXPLICIT_APPROVAL_REQUEST_PATTERN.test(line)) {
      return {
        isConfirmation: true,
        kind: 'permission',
        reason: '승인 규칙(삭제·공개 배포·비용·권한 변경·범위 외 작업)에 따라 사용자 승인이 필요합니다.',
      };
    }
  }

  // 정상 완료 보고는 추가 첨부파일/확인 요청으로 오분류하지 않고 토순이 검수 경로로 전달한다.
  const isCompletedReport =
    COMPLETED_REPORT_PATTERN.test(trimmed) && !EXPLICIT_HOLD_OR_BLOCK_PATTERN.test(trimmed);
  if (isCompletedReport) {
    return { isConfirmation: false, kind: 'clarification', reason: '' };
  }

  // 실제 추가 첨부파일이 필요한 경우(같은 줄에서 명시적으로 요청하고 부정문이 아닌 경우)
  for (const line of lines) {
    if (NEGATED_REQUEST_PATTERN.test(line)) continue;
    if (EXPLICIT_ATTACHMENT_REQUEST_PATTERN.test(line)) {
      return {
        isConfirmation: true,
        kind: 'attachment',
        reason: '추가 첨부파일 전달이 필요합니다.',
      };
    }
  }

  // 실제 추가 설명이나 사용자 판단이 필요한 경우(같은 줄에서 명시적으로 요청하고 부정문이 아닌 경우)
  for (const line of lines) {
    if (NEGATED_REQUEST_PATTERN.test(line)) continue;
    if (EXPLICIT_CLARIFICATION_REQUEST_PATTERN.test(line)) {
      return {
        isConfirmation: true,
        kind: 'clarification',
        reason: '추가 설명 또는 사용자 확인이 필요합니다.',
      };
    }
  }

  return { isConfirmation: false, kind: 'clarification', reason: '' };
}

export class CentralControlEngine {
  private store: SharedControlStore;
  private storage: SharedStorageProvider;
  private bridge: RuntimeBridge;
  private abortController: AbortController | null = null;
  /** 업무 지시서 실행이 끝났을 때 (우체통 보고서 등록용) */
  public tosuniStage: TosuniStage = defaultTosuniStage;
  /** 파이프라인 인계용 실시간 저장소 diff */
  public workspaceDiffStage: {
    captureDiff: (project?: TaskProject) => Promise<string>;
  } = {
    captureDiff: async (project) => {
      try {
        const res = await fetch('/api/control-center/pipeline/workspace-diff', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ projectId: project }),
        });
        if (!res.ok) return '';
        const data = (await res.json().catch(() => null)) as { summary?: string } | null;
        return typeof data?.summary === 'string' ? data.summary : '';
      } catch {
        return '';
      }
    },
  };

  public onManualTaskFinished:
    | ((info: {
        taskId: string;
        title: string;
        status: TaskStatus;
        summary: string;
        report: string;
        agentIds: AIServiceId[];
      }) => void)
    | null = null;
  private revisingWorkPlanIds = new Set<string>();
  private taskExecutionQueue: Array<{ taskId: string; userApprovedExecution: boolean }> = [];
  private isProcessingTaskQueue = false;
  private planWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private activeManualTaskId: string | null = null;
  private onStoreChange: (next: SharedControlStore) => void;
  private readDiskReferenceDocument?: ReadDiskReferenceDocumentFn;

  constructor(options: {
    initialStore: SharedControlStore;
    storage: SharedStorageProvider;
    bridge?: RuntimeBridge;
    onStoreChange: (next: SharedControlStore) => void;
    readDiskReferenceDocument?: ReadDiskReferenceDocumentFn;
  }) {
    this.store = options.initialStore;
    this.storage = options.storage;
    this.bridge = options.bridge ?? defaultRuntimeBridge;
    this.onStoreChange = options.onStoreChange;
    this.readDiskReferenceDocument = options.readDiskReferenceDocument;
  }

  public getStore(): SharedControlStore {
    return this.store;
  }

  public isRunning(): boolean {
    return this.abortController !== null;
  }

  public abortCurrentExecution(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  private async commit(mutator: (draft: SharedControlStore) => SharedControlStore) {
    const mutated = mutator(this.store);
    if (mutated === this.store) {
      return;
    }
    const next: SharedControlStore = {
      ...mutated,
      lastSavedAt: new Date().toISOString(),
    };
    this.store = next;
    this.onStoreChange(next);
    try {
      const saved = await this.storage.save(next);
      // Avoid redundant full-tree UI re-render when only server timestamp updated
      if (this.store === next) {
        this.store = {
          ...next,
          lastSavedAt: saved.lastSavedAt || next.lastSavedAt,
        };
      }
    } catch (err: unknown) {
      const errorRecord: ErrorRecord = {
        id: uid('err'),
        code: 'STORAGE_SAVE_ERROR',
        message: err instanceof Error ? err.message : '공용 저장소 저장 오류',
        timestamp: new Date().toISOString(),
      };
      this.store = {
        ...this.store,
        errors: [errorRecord, ...this.store.errors].slice(0, 200),
      };
      this.onStoreChange(this.store);
    }
  }

  private async commitStrict(
    mutator: (draft: SharedControlStore) => SharedControlStore
  ): Promise<
    { ok: true; store: SharedControlStore } | { ok: false; error: string }
  > {
    const mutated = mutator(this.store);
    if (mutated === this.store) {
      return { ok: true, store: this.store };
    }
    const next: SharedControlStore = {
      ...mutated,
      lastSavedAt: new Date().toISOString(),
    };
    try {
      const saved = await this.storage.save(next);
      this.store = {
        ...next,
        lastSavedAt: saved.lastSavedAt || next.lastSavedAt,
      };
      this.onStoreChange(this.store);
      return { ok: true, store: this.store };
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : '공용 저장소 저장 오류';
      const errorRecord: ErrorRecord = {
        id: uid('err'),
        code: 'STORAGE_SAVE_ERROR',
        message,
        timestamp: new Date().toISOString(),
      };
      this.store = {
        ...this.store,
        errors: [errorRecord, ...this.store.errors].slice(0, 200),
      };
      this.onStoreChange(this.store);
      return { ok: false, error: message };
    }
  }

  public async refreshConnectorProbes(): Promise<SharedControlStore> {
    const probes = await probeAllConnectors(this.bridge);
    await this.commit((prev) => ({
      ...prev,
      agents: prev.agents.map((agent) => {
        const probe = probes[agent.id];
        if (!probe) return agent;
        return {
          ...agent,
          connectionStatus: probe.connectionStatus,
          workStatus: deriveWorkStatusFromProbe(agent, probe),
          probe,
        };
      }),
    }));
    return this.store;
  }

  public async updateAgentOrganization(params: {
    agentId: AIServiceId;
    rank?: Rank;
    department?: DepartmentId;
    hasCommandAuthority?: boolean;
  }): Promise<void> {
    await this.commit((prev) => ({
      ...prev,
      agents: prev.agents.map((agent) => {
        if (agent.id !== params.agentId) return agent;
        const nextDept = params.department ?? agent.department;
        const nextRank = params.rank ? normalizeRank(params.rank) : normalizeRank(agent.rank);
        const nextAuthority = resolveCommandAuthority({
          rank: nextRank,
          hasCommandAuthority:
            params.hasCommandAuthority !== undefined
              ? params.hasCommandAuthority
              : agent.hasCommandAuthority,
        });
        return {
          ...agent,
          rank: nextRank,
          hasCommandAuthority: nextAuthority,
          department: nextDept,
          responsibilities: DEPARTMENTS[nextDept].responsibilities,
        };
      }),
    }));
  }

  public async setCentralLead(agentId: AIServiceId): Promise<void> {
    await this.commit((prev) => ({
      ...prev,
      agents: prev.agents.map((agent) => ({
        ...agent,
        isCentralLead: agent.id === agentId,
      })),
    }));
  }

  public async updateLayoutPreferences(
    partial: Partial<ControlCenterLayoutPreferences>
  ): Promise<void> {
    await this.commit((prev) => {
      const current = clampLayoutPreferences(prev.layoutPreferences);
      const next = clampLayoutPreferences({ ...current, ...partial });
      if (
        current.leftWidth === next.leftWidth &&
        current.rightWidth === next.rightWidth &&
        current.leftCollapsed === next.leftCollapsed &&
        current.rightCollapsed === next.rightCollapsed
      ) {
        return prev;
      }
      return {
        ...prev,
        layoutPreferences: next,
      };
    });
  }

  public async saveUnifiedGuidelines(content: string): Promise<void> {
    const result = await this.commitStrict((prev) => {
      const current = prev.unifiedGuidelines ?? createDefaultUnifiedGuidelines();
      if (current.content === content) {
        return prev;
      }
      return {
        ...prev,
        unifiedGuidelines: {
          content,
          version: (current.version || 0) + 1,
          updatedAt: new Date().toISOString(),
          updatedBy: '관리자',
        },
      };
    });
    if (!result.ok) throw new Error(result.error);
  }

  public async saveTeamPrompt(
    teamId: TeamPromptId,
    content: string
  ): Promise<void> {
    const result = await this.commitStrict((prev) => {
      const currentMap = hydrateTeamPromptsMap(prev.teamPrompts);
      const current = currentMap[teamId];
      if (current.content === content) {
        return prev;
      }
      return {
        ...prev,
        teamPrompts: {
          ...currentMap,
          [teamId]: {
            content,
            version: (current.version || 0) + 1,
            updatedAt: new Date().toISOString(),
            updatedBy: '관리자',
          },
        },
      };
    });
    if (!result.ok) throw new Error(result.error);
  }

  public async upsertWorkPlan(params: {
    id?: string;
    title: string;
    content: string;
    status?: WorkPlanStatus;
    assigneeIds?: AIServiceId[];
  }): Promise<WorkPlanRecord> {
    const existingPreCheck = params.id
      ? (this.store.workPlans ?? []).find((item) => item.id === params.id)
      : undefined;
    if (
      existingPreCheck?.status === 'ON_HOLD' &&
      params.status === 'APPROVED'
    ) {
      throw new Error('보류 상태의 작업 계획서는 승인할 수 없습니다.');
    }

    const now = new Date().toISOString();
    const cleanTitle = params.title.trim() || '제목 없는 작업 계획서';
    let resultRecord: WorkPlanRecord | null = null;

    await this.commit((prev) => {
      const list = prev.workPlans ?? [];
      const existing = params.id
        ? list.find((item) => item.id === params.id)
        : undefined;
      const nextStatus: WorkPlanStatus =
        params.status ??
        (existing
          ? existing.status === 'DRAFT' || existing.status === 'DISCARDED'
            ? 'SAVED'
            : existing.status
          : 'SAVED');

      if (existing) {
        const updated: WorkPlanRecord = {
          ...existing,
          title: cleanTitle,
          content: params.content,
          status: nextStatus,
          assigneeIds:
            params.assigneeIds !== undefined
              ? params.assigneeIds
              : existing.assigneeIds,
          updatedAt: now,
          approvedAt:
            nextStatus === 'APPROVED'
              ? existing.approvedAt ?? now
              : nextStatus === 'SAVED' ||
                  nextStatus === 'DRAFT' ||
                  nextStatus === 'ON_HOLD' ||
                  nextStatus === 'PENDING_APPROVAL'
                ? null
                : existing.approvedAt ?? null,
          discardedAt:
            nextStatus === 'DISCARDED'
              ? existing.discardedAt ?? now
              : null,
          lastRevisionError:
            nextStatus === 'APPROVED' || nextStatus === 'PENDING_APPROVAL'
              ? null
              : existing.lastRevisionError ?? null,
        };
        resultRecord = updated;
        return {
          ...prev,
          workPlans: list.map((item) =>
            item.id === existing.id ? updated : item
          ),
        };
      }

      const created: WorkPlanRecord = {
        id:
          params.id?.trim() ||
          `plan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: cleanTitle,
        content: params.content,
        status: nextStatus,
        assigneeIds: params.assigneeIds ?? [],
        createdAt: now,
        updatedAt: now,
        approvedAt: nextStatus === 'APPROVED' ? now : null,
        discardedAt: nextStatus === 'DISCARDED' ? now : null,
      };
      resultRecord = created;
      return {
        ...prev,
        workPlans: [created, ...list],
      };
    });

    return resultRecord!;
  }

  public async approveWorkPlan(planId: string): Promise<WorkPlanRecord | null> {
    const existing = (this.store.workPlans ?? []).find(
      (item) => item.id === planId
    );
    if (!existing) {
      return null;
    }
    if (existing.status === 'ON_HOLD') {
      throw new Error('보류 상태의 작업 계획서는 승인할 수 없습니다.');
    }

    const now = new Date().toISOString();
    let updated: WorkPlanRecord | null = null;
    await this.commit((prev) => {
      const list = prev.workPlans ?? [];
      if (!list.some((item) => item.id === planId)) {
        return prev;
      }
      return {
        ...prev,
        workPlans: list.map((item) => {
          if (item.id !== planId) return item;
          updated = {
            ...item,
            status: 'APPROVED',
            updatedAt: now,
            approvedAt: now,
            discardedAt: null,
            lastRevisionError: null,
          };
          return updated;
        }),
      };
    });
    return updated;
  }

  public canExecuteWorkPlan(planId: string): {
    allowed: boolean;
    reason?: string;
  } {
    const plan = (this.store.workPlans ?? []).find((item) => item.id === planId);
    if (!plan) {
      return {
        allowed: false,
        reason: '지정한 작업 계획서를 찾을 수 없습니다.',
      };
    }
    if (plan.status === 'ON_HOLD') {
      return {
        allowed: false,
        reason: '보류 상태의 작업 계획서는 업무를 실행할 수 없습니다.',
      };
    }
    if (plan.status !== 'APPROVED') {
      return {
        allowed: false,
        reason: '승인된 작업 계획서만 업무를 실행할 수 있습니다.',
      };
    }
    return { allowed: true };
  }

  public async requestWorkPlanRevision(params: {
    planId: string;
    revisionRequest: string;
    signal?: AbortSignal;
  }): Promise<WorkPlanRevisionResult> {
    const cleanRequest = params.revisionRequest.trim();
    const existing = (this.store.workPlans ?? []).find(
      (item) => item.id === params.planId
    );
    if (!existing) {
      return {
        ok: false,
        plan: null,
        error: '수정할 작업 계획서를 찾을 수 없습니다.',
        errorCode: 'PLAN_NOT_FOUND',
      };
    }
    if (!cleanRequest) {
      return {
        ok: false,
        plan: existing,
        error: '수정 요청사항을 입력하세요.',
        errorCode: 'EMPTY_REVISION_REQUEST',
      };
    }
    if (this.revisingWorkPlanIds.has(params.planId)) {
      return {
        ok: false,
        plan: existing,
        error: '이미 해당 작업 계획서의 수정 요청이 진행 중입니다.',
        errorCode: 'REVISION_IN_PROGRESS',
      };
    }

    const originalTitle = existing.title;
    const originalContent = existing.content;
    this.revisingWorkPlanIds.add(params.planId);

    const recordHoldError = async (
      errorMessage: string,
      errorCode: string
    ): Promise<WorkPlanRevisionResult> => {
      const failedAt = new Date().toISOString();
      const errRecord: ErrorRecord = {
        id: uid('err'),
        taskId: `workplan-revision:${params.planId}`,
        serviceId: 'gpt',
        code: errorCode,
        message: errorMessage,
        timestamp: failedAt,
      };
      let heldPlan: WorkPlanRecord | null = null;
      await this.commit((prev) => {
        const list = prev.workPlans ?? [];
        const nextPlans = list.map((item) => {
          if (item.id !== params.planId) return item;
          heldPlan = {
            ...item,
            title: originalTitle,
            content: originalContent,
            status: 'ON_HOLD',
            approvedAt: null,
            discardedAt: null,
            updatedAt: failedAt,
            lastRevisionRequest: cleanRequest,
            lastRevisionError: errorMessage,
          };
          return heldPlan;
        });
        return {
          ...prev,
          workPlans: nextPlans,
          errors: [errRecord, ...prev.errors].slice(0, 200),
        };
      });
      return {
        ok: false,
        plan:
          heldPlan ??
          (this.store.workPlans ?? []).find((p) => p.id === params.planId) ??
          null,
        error: errorMessage,
        errorCode,
      };
    };

    try {
      // 1. Transition status to ON_HOLD immediately and persist
      const holdAt = new Date().toISOString();
      let onHoldPlan: WorkPlanRecord | null = null;
      const holdSaveRes = await this.commitStrict((prev) => {
        const list = prev.workPlans ?? [];
        return {
          ...prev,
          workPlans: list.map((item) => {
            if (item.id !== params.planId) return item;
            onHoldPlan = {
              ...item,
              status: 'ON_HOLD',
              approvedAt: null,
              discardedAt: null,
              updatedAt: holdAt,
              lastRevisionRequest: cleanRequest,
              lastRevisionError: null,
            };
            return onHoldPlan;
          }),
        };
      });

      if (!holdSaveRes.ok) {
        const holdErrMsg = `보류 상태 저장에 실패했습니다: ${holdSaveRes.error}`;
        const failedAt = new Date().toISOString();
        let fallbackHeld: WorkPlanRecord | null = null;
        this.store = {
          ...this.store,
          workPlans: (this.store.workPlans ?? []).map((item) => {
            if (item.id !== params.planId) return item;
            fallbackHeld = {
              ...item,
              title: originalTitle,
              content: originalContent,
              status: 'ON_HOLD',
              approvedAt: null,
              discardedAt: null,
              updatedAt: failedAt,
              lastRevisionRequest: cleanRequest,
              lastRevisionError: holdErrMsg,
            };
            return fallbackHeld;
          }),
        };
        this.onStoreChange(this.store);
        return {
          ok: false,
          plan: fallbackHeld,
          error: holdErrMsg,
          errorCode: 'STORAGE_SAVE_ERROR',
        };
      }

      // 2. Resolve existing GPT connector without modifying AI connection/auth/model settings
      let gptAgent = this.store.agents.find((a) => a.id === 'gpt');
      if (gptAgent && !gptAgent.probe) {
        await this.refreshConnectorProbes();
        gptAgent = this.store.agents.find((a) => a.id === 'gpt');
      }
      if (!gptAgent) {
        return await recordHoldError(
          'GPT 에이전트 설정을 찾을 수 없습니다.',
          'GPT_AGENT_MISSING'
        );
      }

      const { systemInstruction, prompt } = buildWorkPlanRevisionPrompts({
        plan: { title: originalTitle, content: originalContent },
        revisionRequest: cleanRequest,
      });

      const controller = new AbortController();
      const onExternalAbort = () => controller.abort();
      if (params.signal) {
        if (params.signal.aborted) {
          controller.abort();
        } else {
          params.signal.addEventListener('abort', onExternalAbort, {
            once: true,
          });
        }
      }

      let gptRes: Awaited<ReturnType<CentralControlEngine['executeSingleAgent']>>;
      try {
        gptRes = await this.executeSingleAgent({
          taskId: `workplan-revision:${params.planId}`,
          agent: gptAgent,
          prompt,
          systemInstruction,
          userApprovedExecution: true,
          signal: controller.signal,
        });
      } finally {
        params.signal?.removeEventListener('abort', onExternalAbort);
      }

      if (!gptRes.ok) {
        return await recordHoldError(
          gptRes.blockedReason || 'GPT 수정 요청 처리에 실패했습니다.',
          gptRes.errorCode ?? 'GPT_REVISION_FAILED'
        );
      }

      // 3. Parse revised work plan content from GPT response
      const parsed = parseWorkPlanRevisionResponse(gptRes.text, originalTitle);
      if (!parsed.ok) {
        return await recordHoldError(parsed.error, 'WORK_PLAN_PARSE_ERROR');
      }

      // Verify target plan still exists before applying update
      const currentTarget = (this.store.workPlans ?? []).find(
        (item) => item.id === params.planId
      );
      if (!currentTarget) {
        return {
          ok: false,
          plan: null,
          error: '수정 처리 중 작업 계획서가 삭제되었습니다.',
          errorCode: 'PLAN_NOT_FOUND',
        };
      }

      // 4. Update existing record in place, persist strictly, and transition to PENDING_APPROVAL
      const completedAt = new Date().toISOString();
      let revisedPlan: WorkPlanRecord | null = null;
      const saveRevisedRes = await this.commitStrict((prev) => {
        const list = prev.workPlans ?? [];
        return {
          ...prev,
          workPlans: list.map((item) => {
            if (item.id !== params.planId) return item;
            revisedPlan = {
              ...item,
              title: parsed.title,
              content: parsed.content,
              status: 'PENDING_APPROVAL',
              updatedAt: completedAt,
              approvedAt: null,
              discardedAt: null,
              lastRevisionRequest: cleanRequest,
              lastRevisionError: null,
              lastRevisedAt: completedAt,
              revisionCount: (item.revisionCount ?? 0) + 1,
            };
            return revisedPlan;
          }),
        };
      });

      if (!saveRevisedRes.ok) {
        const saveErrMsg = `수정된 작업 계획서 저장에 실패했습니다: ${saveRevisedRes.error}`;
        const failedAt = new Date().toISOString();
        let keptOnHold: WorkPlanRecord | null = null;
        this.store = {
          ...this.store,
          workPlans: (this.store.workPlans ?? []).map((item) => {
            if (item.id !== params.planId) return item;
            keptOnHold = {
              ...item,
              title: originalTitle,
              content: originalContent,
              status: 'ON_HOLD',
              approvedAt: null,
              discardedAt: null,
              updatedAt: failedAt,
              lastRevisionRequest: cleanRequest,
              lastRevisionError: saveErrMsg,
            };
            return keptOnHold;
          }),
        };
        this.onStoreChange(this.store);
        return {
          ok: false,
          plan: keptOnHold,
          error: saveErrMsg,
          errorCode: 'STORAGE_SAVE_ERROR',
        };
      }

      return {
        ok: true,
        plan: revisedPlan,
      };
    } finally {
      this.revisingWorkPlanIds.delete(params.planId);
    }
  }

  public async discardWorkPlan(planId: string): Promise<WorkPlanRecord | null> {
    const now = new Date().toISOString();
    let updated: WorkPlanRecord | null = null;
    await this.commit((prev) => {
      const list = prev.workPlans ?? [];
      if (!list.some((item) => item.id === planId)) {
        return prev;
      }
      return {
        ...prev,
        workPlans: list.map((item) => {
          if (item.id !== planId) return item;
          updated = {
            ...item,
            status: 'DISCARDED',
            updatedAt: now,
            discardedAt: now,
          };
          return updated;
        }),
      };
    });
    return updated;
  }

  public async deleteWorkPlan(planId: string): Promise<void> {
    await this.commit((prev) => {
      const list = prev.workPlans ?? [];
      const next = list.filter((item) => item.id !== planId);
      const nextLibrary = (prev.referenceLibrary ?? []).map((proj) => {
        if (!proj.linkedWorkPlanIds?.includes(planId)) return proj;
        return {
          ...proj,
          linkedWorkPlanIds: proj.linkedWorkPlanIds.filter(
            (id) => id !== planId
          ),
        };
      });
      if (next.length === list.length) {
        return prev;
      }
      return {
        ...prev,
        workPlans: next,
        referenceLibrary: nextLibrary,
      };
    });
  }

  public async saveStorageVaultPaths(
    updates: ReadonlyArray<{
      kind: StorageVaultKind;
      drive: StorageDriveKey;
      path: string | null;
    }>
  ): Promise<void> {
    if (updates.length === 0) return;
    const now = new Date().toISOString();
    await this.commit((prev) => {
      const current = hydrateStorageVaultRegistry(prev.storageVaults);
      const next = { ...current };
      let changed = false;

      for (const update of updates) {
        const cleanPath = update.path?.trim() || null;
        const entry = next[update.kind];
        if (entry[update.drive] === cleanPath) continue;
        next[update.kind] = {
          ...entry,
          [update.drive]: cleanPath,
          updatedAt: now,
        };
        changed = true;
      }

      if (!changed) return prev;
      return {
        ...prev,
        storageVaults: next,
      };
    });
  }

  public async setReferenceStorageConfig(patch: {
    referenceStorageDir?: string | null;
    referenceReportFormat?: ReferenceDocumentFormat;
    defaultReportProjectId?: string | null;
  }): Promise<void> {
    await this.commit((prev) => {
      const nextDir =
        patch.referenceStorageDir !== undefined
          ? patch.referenceStorageDir?.trim() || null
          : prev.referenceStorageDir ?? null;
      const nextFormat =
        patch.referenceReportFormat !== undefined
          ? patch.referenceReportFormat
          : prev.referenceReportFormat ?? 'md';
      const nextDefaultProjectId =
        patch.defaultReportProjectId !== undefined
          ? patch.defaultReportProjectId || null
          : prev.defaultReportProjectId ?? null;

      if (
        (prev.referenceStorageDir ?? null) === nextDir &&
        (prev.referenceReportFormat ?? 'md') === nextFormat &&
        (prev.defaultReportProjectId ?? null) === nextDefaultProjectId
      ) {
        return prev;
      }

      return {
        ...prev,
        referenceStorageDir: nextDir,
        referenceReportFormat: nextFormat,
        defaultReportProjectId: nextDefaultProjectId,
      };
    });
  }

  public async upsertReferenceProject(params: {
    id?: string;
    name: string;
    summary: string;
    folderName?: string;
    storagePaths?: Partial<ProjectStoragePaths>;
    linkedWorkPlanIds?: string[];
    additionalRecords?: ProjectAdditionalRecordsSection;
  }): Promise<ReferenceProject | null> {
    const trimmedName = params.name.trim();
    if (!trimmedName) return null;
    const now = new Date().toISOString();
    let result: ReferenceProject | null = null;

    await this.commit((prev) => {
      const list = prev.referenceLibrary ?? [];
      if (params.id) {
        const exists = list.find((p) => p.id === params.id);
        if (exists) {
          const hydrated = hydrateReferenceProject(exists);
          const nextFolderName =
            params.folderName?.trim() ||
            hydrated.folderName ||
            sanitizeWindowsEntryName(trimmedName, 'project');
          const nextStoragePaths: ProjectStoragePaths = {
            driveD:
              params.storagePaths && params.storagePaths.driveD !== undefined
                ? params.storagePaths.driveD?.trim() || null
                : hydrated.storagePaths?.driveD ?? null,
            driveG:
              params.storagePaths && params.storagePaths.driveG !== undefined
                ? params.storagePaths.driveG?.trim() || null
                : hydrated.storagePaths?.driveG ?? null,
          };
          const nextLinkedWorkPlanIds =
            params.linkedWorkPlanIds !== undefined
              ? Array.from(
                  new Set(
                    params.linkedWorkPlanIds.filter(
                      (id) => typeof id === 'string' && id.trim().length > 0
                    )
                  )
                )
              : hydrated.linkedWorkPlanIds ?? [];

          result = {
            ...hydrated,
            name: trimmedName,
            summary: params.summary.trim(),
            folderName: nextFolderName,
            storagePaths: nextStoragePaths,
            linkedWorkPlanIds: nextLinkedWorkPlanIds,
            additionalRecords:
              params.additionalRecords ??
              hydrated.additionalRecords ??
              createDefaultProjectAdditionalRecords(),
            updatedAt: now,
          };
          return {
            ...prev,
            referenceLibrary: list.map((p) => (p.id === params.id ? result! : p)),
          };
        }
      }
      const folderName =
        params.folderName?.trim() ||
        sanitizeWindowsEntryName(trimmedName, 'project');
      const nextStoragePaths: ProjectStoragePaths = {
        driveD: params.storagePaths?.driveD?.trim() || null,
        driveG: params.storagePaths?.driveG?.trim() || null,
      };
      const nextLinkedWorkPlanIds = Array.isArray(params.linkedWorkPlanIds)
        ? Array.from(
            new Set(
              params.linkedWorkPlanIds.filter(
                (id) => typeof id === 'string' && id.trim().length > 0
              )
            )
          )
        : [];
      result = {
        id: params.id ?? uid('refproj'),
        name: trimmedName,
        summary: params.summary.trim(),
        folderName,
        documents: [],
        linkedWorkPlanIds: nextLinkedWorkPlanIds,
        storagePaths: nextStoragePaths,
        additionalRecords:
          params.additionalRecords ?? createDefaultProjectAdditionalRecords(),
        createdAt: now,
        updatedAt: now,
      };
      return {
        ...prev,
        referenceLibrary: [result, ...list],
        defaultReportProjectId: prev.defaultReportProjectId ?? result.id,
      };
    });

    return result;
  }

  public async linkWorkPlanToProject(
    projectId: string,
    planId: string
  ): Promise<void> {
    if (!projectId || !planId) return;
    const now = new Date().toISOString();
    await this.commit((prev) => {
      const list = prev.referenceLibrary ?? [];
      const planExists = (prev.workPlans ?? []).some((p) => p.id === planId);
      if (!planExists) return prev;
      let changed = false;
      const nextList = list.map((proj) => {
        if (proj.id !== projectId) return proj;
        const hydrated = hydrateReferenceProject(proj);
        if (hydrated.linkedWorkPlanIds?.includes(planId)) return hydrated;
        changed = true;
        return {
          ...hydrated,
          linkedWorkPlanIds: [...(hydrated.linkedWorkPlanIds ?? []), planId],
          updatedAt: now,
        };
      });
      if (!changed) return prev;
      return {
        ...prev,
        referenceLibrary: nextList,
      };
    });
  }

  public async unlinkWorkPlanFromProject(
    projectId: string,
    planId: string
  ): Promise<void> {
    if (!projectId || !planId) return;
    const now = new Date().toISOString();
    await this.commit((prev) => {
      const list = prev.referenceLibrary ?? [];
      let changed = false;
      const nextList = list.map((proj) => {
        if (proj.id !== projectId) return proj;
        const hydrated = hydrateReferenceProject(proj);
        if (!hydrated.linkedWorkPlanIds?.includes(planId)) return hydrated;
        changed = true;
        return {
          ...hydrated,
          linkedWorkPlanIds: (hydrated.linkedWorkPlanIds ?? []).filter(
            (id) => id !== planId
          ),
          updatedAt: now,
        };
      });
      if (!changed) return prev;
      return {
        ...prev,
        referenceLibrary: nextList,
      };
    });
  }

  public async deleteReferenceProject(projectId: string): Promise<void> {
    await this.commit((prev) => {
      const list = prev.referenceLibrary ?? [];
      if (!list.some((p) => p.id === projectId)) return prev;
      const nextList = list.filter((p) => p.id !== projectId);
      const nextDefault =
        prev.defaultReportProjectId === projectId
          ? nextList[0]?.id ?? null
          : prev.defaultReportProjectId ?? null;
      return {
        ...prev,
        referenceLibrary: nextList,
        defaultReportProjectId: nextDefault,
      };
    });
  }

  public async upsertReferenceDocument(params: {
    projectId: string;
    docId?: string;
    title: string;
    format: ReferenceDocumentFormat;
    content: string;
    fileName?: string;
    filePath?: string;
    sourceTaskId?: string;
    storageKind?: 'inline' | 'filesystem';
  }): Promise<ReferenceDocument | null> {
    const trimmedTitle = params.title.trim();
    if (!trimmedTitle) return null;
    const now = new Date().toISOString();
    let savedDoc: ReferenceDocument | null = null;

    await this.commit((prev) => {
      const list = prev.referenceLibrary ?? [];
      if (!list.some((p) => p.id === params.projectId)) return prev;
      return {
        ...prev,
        referenceLibrary: list.map((proj) => {
          if (proj.id !== params.projectId) return proj;
          const existingDoc = params.docId
            ? proj.documents.find((d) => d.id === params.docId)
            : params.sourceTaskId
              ? proj.documents.find((d) => d.sourceTaskId === params.sourceTaskId)
              : undefined;
          savedDoc = existingDoc
            ? {
                ...existingDoc,
                title: trimmedTitle,
                format: params.format,
                content: params.content,
                fileName: params.fileName ?? existingDoc.fileName,
                filePath: params.filePath ?? existingDoc.filePath,
                sourceTaskId: params.sourceTaskId ?? existingDoc.sourceTaskId,
                storageKind: params.storageKind ?? existingDoc.storageKind,
                updatedAt: now,
              }
            : {
                id: params.docId ?? uid('refdoc'),
                title: trimmedTitle,
                format: params.format,
                content: params.content,
                fileName: params.fileName,
                filePath: params.filePath,
                sourceTaskId: params.sourceTaskId,
                storageKind: params.storageKind ?? 'inline',
                createdAt: now,
                updatedAt: now,
              };
          const nextDocs = existingDoc
            ? proj.documents.map((d) => (d.id === existingDoc.id ? savedDoc! : d))
            : [savedDoc, ...proj.documents];
          return {
            ...proj,
            documents: nextDocs,
            updatedAt: now,
          };
        }),
      };
    });

    return savedDoc;
  }

  public async syncProjectDiskDocuments(
    projectId: string,
    diskFiles: DiskReferenceFileEntry[]
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.commit((prev) => {
      const list = prev.referenceLibrary ?? [];
      const target = list.find((p) => p.id === projectId);
      if (!target) return prev;

      const diskByLowerName = new Map(
        diskFiles.map((f) => [f.fileName.toLowerCase(), f])
      );

      const retainedDocs: ReferenceDocument[] = [];
      const seenLowerNames = new Set<string>();

      for (const existing of target.documents) {
        const key = existing.fileName?.toLowerCase();
        if (key && diskByLowerName.has(key)) {
          const disk = diskByLowerName.get(key)!;
          seenLowerNames.add(key);
          retainedDocs.push({
            ...existing,
            fileName: disk.fileName,
            filePath: disk.fullPath,
            format: disk.format,
            updatedAt: disk.modifiedAt || existing.updatedAt,
          });
        } else if (existing.storageKind !== 'filesystem') {
          retainedDocs.push(existing);
        }
      }

      const newlyDiscovered: ReferenceDocument[] = [];
      for (const disk of diskFiles) {
        const key = disk.fileName.toLowerCase();
        if (seenLowerNames.has(key)) continue;
        newlyDiscovered.push({
          id: uid('refdoc'),
          title: disk.title,
          format: disk.format,
          content: '',
          fileName: disk.fileName,
          filePath: disk.fullPath,
          storageKind: 'filesystem',
          createdAt: disk.modifiedAt || now,
          updatedAt: disk.modifiedAt || now,
        });
      }

      const nextDocs = [...newlyDiscovered, ...retainedDocs];
      return {
        ...prev,
        referenceLibrary: list.map((p) =>
          p.id === projectId
            ? {
                ...p,
                documents: nextDocs,
                updatedAt: now,
              }
            : p
        ),
      };
    });
  }

  public async recordSignedReportExport(params: {
    taskId: string;
    projectId: string;
    title: string;
    fileName: string;
    filePath: string;
    format: ReferenceDocumentFormat;
  }): Promise<void> {
    const now = new Date().toISOString();
    await this.commit((prev) => {
      const nextDeliverables = (prev.savedDeliverables ?? []).map((d) => {
        if (d.taskId !== params.taskId) return d;
        const refs = Array.from(
          new Set([...(d.artifactReferences ?? []), params.filePath])
        );
        return {
          ...d,
          projectId: params.projectId,
          exportedFilePath: params.filePath,
          exportedFormat: params.format,
          artifactReferences: refs,
          updatedAt: now,
        };
      });

      const nextLibrary = (prev.referenceLibrary ?? []).map((proj) => {
        if (proj.id !== params.projectId) return proj;
        const existingIndex = proj.documents.findIndex(
          (doc) =>
            doc.sourceTaskId === params.taskId ||
            (doc.fileName &&
              doc.fileName.toLowerCase() === params.fileName.toLowerCase())
        );
        const docRecord: ReferenceDocument =
          existingIndex >= 0
            ? {
                ...proj.documents[existingIndex],
                title: params.title,
                format: params.format,
                fileName: params.fileName,
                filePath: params.filePath,
                sourceTaskId: params.taskId,
                storageKind: 'filesystem',
                updatedAt: now,
              }
            : {
                id: uid('refdoc'),
                title: params.title,
                format: params.format,
                content: '',
                fileName: params.fileName,
                filePath: params.filePath,
                sourceTaskId: params.taskId,
                storageKind: 'filesystem',
                createdAt: now,
                updatedAt: now,
              };

        const nextDocs =
          existingIndex >= 0
            ? proj.documents.map((doc, idx) =>
                idx === existingIndex ? docRecord : doc
              )
            : [docRecord, ...proj.documents];

        return {
          ...proj,
          documents: nextDocs,
          updatedAt: now,
        };
      });

      return {
        ...prev,
        savedDeliverables: nextDeliverables,
        referenceLibrary: nextLibrary,
      };
    });
  }

  public async deleteReferenceDocument(
    projectId: string,
    docId: string
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.commit((prev) => ({
      ...prev,
      referenceLibrary: (prev.referenceLibrary ?? []).map((proj) =>
        proj.id === projectId
          ? {
              ...proj,
              documents: proj.documents.filter((d) => d.id !== docId),
              updatedAt: now,
            }
          : proj
      ),
    }));
  }

  public async updateAgentDetailedConfig(params: {
    agentId: AIServiceId;
    name?: string;
    department?: DepartmentId;
    rank?: Rank;
    responsibilities?: string[];
    hasCommandAuthority?: boolean;
    settings?: Partial<AgentDetailedSettings>;
    personalGuideline?: Partial<AgentPersonalGuideline>;
  }): Promise<void> {
    const now = new Date().toISOString();
    const result = await this.commitStrict((prev) => {
      const target = prev.agents.find((a) => a.id === params.agentId);
      if (!target) return prev;

      const nextDept = params.department ?? target.department;
      const nextRank = params.rank
        ? normalizeRank(params.rank)
        : normalizeRank(target.rank);
      const nextAuthority = resolveCommandAuthority({
        rank: nextRank,
        hasCommandAuthority:
          params.hasCommandAuthority !== undefined
            ? params.hasCommandAuthority
            : target.hasCommandAuthority,
      });
      const nextName =
        params.name && params.name.trim().length > 0
          ? params.name.trim()
          : target.name;
      const nextResp =
        params.responsibilities !== undefined
          ? params.responsibilities.map((r) => r.trim()).filter(Boolean)
          : target.responsibilities;

      const prevSettings =
        prev.agentSettingsById?.[params.agentId] ??
        createDefaultAgentDetailedSettings(target);
      const nextSettings: AgentDetailedSettings = params.settings
        ? {
            workPermissions: {
              ...prevSettings.workPermissions,
              ...(params.settings.workPermissions ?? {}),
            },
            externalAccess: {
              ...prevSettings.externalAccess,
              ...(params.settings.externalAccess ?? {}),
            },
            updatedAt: now,
          }
        : prevSettings;

      const prevGuideline =
        prev.personalGuidelinesById?.[params.agentId] ??
        createDefaultPersonalGuideline(target);
      const nextGuideline: AgentPersonalGuideline = params.personalGuideline
        ? {
            assignedWork:
              params.personalGuideline.assignedWork ?? prevGuideline.assignedWork,
            personalRole:
              params.personalGuideline.personalRole ?? prevGuideline.personalRole,
            workRules:
              params.personalGuideline.workRules ?? prevGuideline.workRules,
            content:
              params.personalGuideline.content ?? prevGuideline.content,
            updatedAt: now,
          }
        : prevGuideline;

      return {
        ...prev,
        agents: prev.agents.map((a) =>
          a.id === params.agentId
            ? {
                ...a,
                name: nextName,
                department: nextDept,
                rank: nextRank,
                hasCommandAuthority: nextAuthority,
                responsibilities:
                  nextResp.length > 0
                    ? nextResp
                    : DEPARTMENTS[nextDept].responsibilities,
              }
            : a
        ),
        agentSettingsById: {
          ...(prev.agentSettingsById ?? {}),
          [params.agentId]: nextSettings,
        },
        personalGuidelinesById: {
          ...(prev.personalGuidelinesById ?? {}),
          [params.agentId]: nextGuideline,
        },
      };
    });
    if (!result.ok) throw new Error(result.error);
  }

  public async updateGeneralTeamPolicy(
    partial: Partial<GeneralTeamPolicy>
  ): Promise<void> {
    await this.commit((prev) => {
      const current = prev.generalTeamPolicy ?? createDefaultGeneralTeamPolicy();
      const next = { ...current, ...partial };
      if (
        current.allowConcurrentCollaboration === next.allowConcurrentCollaboration &&
        current.crossCheckEnabled === next.crossCheckEnabled
      ) {
        return prev;
      }
      return {
        ...prev,
        generalTeamPolicy: next,
      };
    });
  }

  public async acquireCodingTeamLock(params: {
    agentId: AIServiceId;
    taskId?: string | null;
  }): Promise<{ ok: boolean; reason?: string }> {
    const check = canCodingAgentStartWork({
      agents: this.store.agents,
      codingTeamLock: this.store.codingTeamLock ?? createDefaultCodingTeamLock(),
      agentId: params.agentId,
      taskId: params.taskId,
      workLogs: this.store.workLogs ?? [],
    });
    if (!check.allowed) {
      return { ok: false, reason: check.reason };
    }
    const now = new Date().toISOString();
    const otherCodingAgents = this.store.agents
      .filter((a) => a.department === 'development' && a.id !== params.agentId)
      .map((a) => a.id);

    await this.commit((prev) => ({
      ...prev,
      codingTeamLock: {
        ...(prev.codingTeamLock ?? createDefaultCodingTeamLock()),
        activeAgentId: params.agentId,
        activeTaskId: params.taskId ?? prev.codingTeamLock?.activeTaskId ?? null,
        lockedAt: now,
        waitingAgentIds: otherCodingAgents,
      },
    }));
    return { ok: true };
  }

  public async releaseCodingTeamLock(params?: {
    workLogId?: string | null;
    handedOffBy?: AIServiceId | null;
  }): Promise<void> {
    await this.commit((prev) => {
      const current = prev.codingTeamLock ?? createDefaultCodingTeamLock();
      return {
        ...prev,
        codingTeamLock: {
          ...current,
          activeAgentId: null,
          lockedAt: null,
          waitingAgentIds: [],
          lastCompletedWorkLogId:
            params?.workLogId !== undefined
              ? params.workLogId
              : current.lastCompletedWorkLogId,
          lastHandedOffBy:
            params?.handedOffBy !== undefined
              ? params.handedOffBy
              : current.activeAgentId,
        },
      };
    });
  }

  public async setSelectedModelForAgent(
    agentId: AIServiceId,
    modelId: string | undefined
  ): Promise<void> {
    await this.commit((prev) => {
      const currentMap = prev.selectedModelsByAgent ?? {};
      const nextValue = modelId?.trim() || undefined;
      if (currentMap[agentId] === nextValue) {
        return prev;
      }
      const nextMap: Partial<Record<AIServiceId, string>> = { ...currentMap };
      if (nextValue) {
        nextMap[agentId] = nextValue;
      } else {
        delete nextMap[agentId];
      }
      return {
        ...prev,
        selectedModelsByAgent: nextMap,
      };
    });
  }

  public async setManualWorkStatus(
    agentId: AIServiceId,
    nextStatus: '근무 중' | '퇴근'
  ): Promise<void> {
    await this.commit((prev) => {
      const target = prev.agents.find((a) => a.id === agentId);
      if (!target || target.connectionStatus !== '연결됨') {
        return prev;
      }
      const sysMsg: CommonAIMessage = {
        id: uid('msg'),
        taskId: 'SYSTEM',
        fromId: 'CENTRAL_ENGINE',
        toId: agentId,
        messageType: 'SYSTEM',
        content: `${target.name} 근무 상태가 관리자 확인으로 [${nextStatus}] 상태로 전환되었습니다.`,
        hopCount: 0,
        timestamp: new Date().toISOString(),
      };
      return {
        ...prev,
        agents: prev.agents.map((a) =>
          a.id === agentId
            ? {
                ...a,
                workStatus: nextStatus,
                offDutyReason: nextStatus === '퇴근' ? ('manual' as const) : undefined,
                probe:
                  nextStatus === '근무 중' && a.probe
                    ? {
                        ...a.probe,
                        quota: { ...a.probe.quota, isExhausted: false },
                      }
                    : a.probe,
              }
            : a
        ),
        messages: [...prev.messages, sysMsg],
      };
    });
  }

  public async deleteTask(taskId: string): Promise<void> {
    await this.commit((prev) => {
      const nextTasks = prev.tasks.filter((t) => t.id !== taskId);
      const nextAssignments = prev.assignments.filter((a) => a.taskId !== taskId);
      const shouldReleaseLock = prev.codingTeamLock?.activeTaskId === taskId;
      return {
        ...prev,
        tasks: nextTasks,
        assignments: nextAssignments,
        codingTeamLock: shouldReleaseLock
          ? createDefaultCodingTeamLock()
          : prev.codingTeamLock,
      };
    });
  }

  public async deleteSavedDeliverable(deliverableId: string): Promise<void> {
    await this.commit((prev) => {
      const target = (prev.savedDeliverables ?? []).find(
        (d) => d.id === deliverableId
      );
      const nextDeliverables = (prev.savedDeliverables ?? []).filter(
        (d) => d.id !== deliverableId
      );
      if (!target) {
        return {
          ...prev,
          savedDeliverables: nextDeliverables,
        };
      }
      const taskStillInOrders = prev.tasks.some((t) => t.id === target.taskId);
      const taskStillInArchive = nextDeliverables.some(
        (d) => d.taskId === target.taskId
      );
      const shouldCleanOrphans = !taskStillInOrders && !taskStillInArchive;
      return {
        ...prev,
        savedDeliverables: nextDeliverables,
        workLogs: shouldCleanOrphans
          ? (prev.workLogs ?? []).filter((w) => w.taskId !== target.taskId)
          : prev.workLogs,
        handoffRecords: shouldCleanOrphans
          ? (prev.handoffRecords ?? []).filter(
              (h) => h.taskId !== target.taskId
            )
          : prev.handoffRecords,
      };
    });
  }

  /** 업무 저장 목록 전체 삭제 (진행 중인 업무 지시에 연결되지 않은 고아 기록도 함께 정리) */
  public async clearAllSavedDeliverables(): Promise<void> {
    await this.commit((prev) => {
      const activeTaskIds = new Set(prev.tasks.map((t) => t.id));
      return {
        ...prev,
        savedDeliverables: [],
        workLogs: (prev.workLogs ?? []).filter((w) => activeTaskIds.has(w.taskId)),
        handoffRecords: (prev.handoffRecords ?? []).filter((h) =>
          activeTaskIds.has(h.taskId)
        ),
      };
    });
  }

  /** 최근 오류 목록 전체 삭제 */
  public async clearErrors(): Promise<void> {
    await this.commit((prev) => ({
      ...prev,
      errors: [],
    }));
  }

  /**
   * Automatically clears collaboration chat history every 3 days (including missed
   * cycles while closed) while preserving signed deliverables, in-progress tasks,
   * and admin review-pending tasks.
   */
  public async runScheduledChatCleanup(
    nowMs: number = Date.now()
  ): Promise<{ cleaned: boolean; removedCount: number }> {
    const result = evaluateCollaborationChatAutoCleanup(this.store, nowMs);
    if (!result.changed) {
      return { cleaned: false, removedCount: 0 };
    }
    await this.commit((prev) => ({
      ...prev,
      messages: result.messages,
      lastChatCleanupAt: result.lastChatCleanupAt,
    }));
    return {
      cleaned: result.removedCount > 0,
      removedCount: result.removedCount,
    };
  }

  /**
   * Administrator-only discard: excludes the task from saved deliverables
   * and removes it from the active work order list.
   */
  public async discardTask(params: {
    taskId: string;
    actorId?: AIServiceId | 'USER';
  }): Promise<boolean> {
    assertAdminReviewAuthority(params.actorId, 'discard');
    const target = this.store.tasks.find((t) => t.id === params.taskId);
    if (!target) return false;

    await this.commit((prev) => {
      const nextTasks = prev.tasks.filter((t) => t.id !== params.taskId);
      const nextAssignments = prev.assignments.filter(
        (a) => a.taskId !== params.taskId
      );
      const hasExistingArchive = (prev.savedDeliverables ?? []).some(
        (d) => d.taskId === params.taskId
      );
      const shouldReleaseLock =
        prev.codingTeamLock?.activeTaskId === params.taskId;
      return {
        ...prev,
        tasks: nextTasks,
        assignments: nextAssignments,
        workLogs: hasExistingArchive
          ? prev.workLogs
          : (prev.workLogs ?? []).filter((w) => w.taskId !== params.taskId),
        handoffRecords: hasExistingArchive
          ? prev.handoffRecords
          : (prev.handoffRecords ?? []).filter(
              (h) => h.taskId !== params.taskId
            ),
        codingTeamLock: shouldReleaseLock
          ? createDefaultCodingTeamLock()
          : prev.codingTeamLock,
      };
    });
    return true;
  }

  /**
   * Administrator-only signature approval: registers/deduplicates the task result
   * in savedDeliverables and moves the signed task out of the active work order list.
   *
   * [후속 담당자 연동 가이드 — 미구현 항목: D/G 보관소 6종 Vault 자동 저장 및 백업 미러링]
   * - 현재 프로젝트 지정 폴더(`referenceStorageDir`)로 보고서를 저장하는 로직은
   *   `CyberRabbitControlModule.handleSignAndArchiveTask()`에서 Electron IPC로 수행됩니다.
   * - 환경설정 > 통합 자료실의 6종 보관소(`this.store.storageVaults`: `backup`, `project_hub`,
   *   `central_db`, `plan_room`, `work_reports`, `handoff`) 및 프로젝트별 독립 D/G 경로
   *   (`project.storagePaths.driveD` / `driveG`)를 활용한 자동 이중 백업은
   *   `controlCenterDataReference.ts`의 `resolveVaultPath('work_reports', 'driveD' | 'driveG')`를
   *   참조하여 후속 연동 시 연결하세요.
   */
  public async signAndArchiveTask(params: {
    taskId: string;
    actorId?: AIServiceId | 'USER';
    finalReport?: string;
    artifactReferences?: string[];
    projectId?: string;
  }): Promise<SavedDeliverable | null> {
    assertAdminReviewAuthority(params.actorId, 'sign');
    const targetTask = this.store.tasks.find((t) => t.id === params.taskId);
    if (!targetTask) {
      return (
        (this.store.savedDeliverables ?? []).find(
          (d) => d.taskId === params.taskId
        ) ?? null
      );
    }

    const effectiveMode = targetTask.chatMode ?? 'work_order';
    if (effectiveMode !== 'work_order') {
      return null;
    }

    const now = new Date().toISOString();
    const taskTitle = targetTask.title ?? deriveTaskTitle(targetTask.commandText);
    const taskAgentIds: AIServiceId[] =
      targetTask.assignedAgentIds && targetTask.assignedAgentIds.length > 0
        ? targetTask.assignedAgentIds
        : targetTask.targetAiId
          ? [targetTask.targetAiId]
          : [targetTask.centralLeadAtCreation];

    const reportText = (
      params.finalReport ??
      targetTask.finalReport ??
      targetTask.latestOutput ??
      targetTask.finalSummary ??
      targetTask.commandText
    ).trim();

    const canArchive = shouldArchiveDeliverable({
      chatMode: effectiveMode,
      taskStatus: 'COMPLETED',
      isIntermediate: false,
      finalOutputText: reportText,
      explicitCompletionConfirmed: true,
    });
    if (!canArchive) return null;

    const combinedRefs = Array.from(
      new Set([
        ...(targetTask.artifactReferences ?? []),
        ...(params.artifactReferences ?? []),
      ])
    )
      .map((r) => r.trim())
      .filter((r) => r.length > 0);

    const allWorkLogsForTask = (this.store.workLogs ?? []).filter(
      (w) => w.taskId === targetTask.id
    );
    const allHandoffsForTask = (this.store.handoffRecords ?? []).filter(
      (h) => h.taskId === targetTask.id
    );

    const resolvedProjectId = params.projectId ?? targetTask.projectId;

    const deliverable: SavedDeliverable = {
      id: uid('deliverable'),
      taskId: targetTask.id,
      title: taskTitle,
      content: reportText,
      finalReport: reportText || undefined,
      kind: 'final_report',
      agentIds: taskAgentIds,
      workLogs: allWorkLogsForTask,
      handoffRecords: allHandoffsForTask,
      artifactReferences: combinedRefs,
      savedAt: now,
      updatedAt: now,
      signedBy: '관리자',
      signedAt: now,
      projectId: resolvedProjectId,
    };

    await this.commit((prev) => {
      const shouldReleaseLock =
        prev.codingTeamLock?.activeTaskId === targetTask.id;
      return {
        ...prev,
        tasks: prev.tasks.filter((t) => t.id !== targetTask.id),
        savedDeliverables: mergeSavedDeliverables(
          prev.savedDeliverables,
          deliverable
        ),
        codingTeamLock: shouldReleaseLock
          ? createDefaultCodingTeamLock()
          : prev.codingTeamLock,
      };
    });

    return (
      this.store.savedDeliverables?.find((d) => d.taskId === targetTask.id) ??
      deliverable
    );
  }

  public async resetAllRecords(): Promise<void> {
    // Preserve administrator settings, unified guidelines, reference library, storage config, and layout preferences
    const preserved = {
      agents: this.store.agents,
      selectedModelsByAgent: this.store.selectedModelsByAgent,
      layoutPreferences: this.store.layoutPreferences,
      unifiedGuidelines: this.store.unifiedGuidelines,
      teamPrompts: this.store.teamPrompts,
      workPlans: this.store.workPlans,
      storageVaults: this.store.storageVaults,
      referenceLibrary: this.store.referenceLibrary,
      referenceStorageDir: this.store.referenceStorageDir,
      referenceReportFormat: this.store.referenceReportFormat,
      defaultReportProjectId: this.store.defaultReportProjectId,
      agentSettingsById: this.store.agentSettingsById,
      personalGuidelinesById: this.store.personalGuidelinesById,
      generalTeamPolicy: this.store.generalTeamPolicy,
    };
    await this.commit((prev) => ({
      ...prev,
      ...preserved,
      commands: [],
      tasks: [],
      assignments: [],
      messages: [],
      errors: [],
      savedDeliverables: [],
      workLogs: [],
      handoffRecords: [],
      codingTeamLock: createDefaultCodingTeamLock(),
    }));
    await this.refreshConnectorProbes();
  }

  private async setAgentBusy(agentId: AIServiceId, busy: boolean) {
    await this.commit((prev) => ({
      ...prev,
      agents: prev.agents.map((a) => {
        if (a.id !== agentId) return a;
        if (busy) {
          return { ...a, workStatus: '업무 진행 중' };
        }
        if (a.probe) {
          return { ...a, workStatus: deriveWorkStatusFromProbe(a, a.probe) };
        }
        return {
          ...a,
          workStatus: a.connectionStatus === '연결됨' ? '근무 중' : a.connectionStatus,
        };
      }),
    }));
  }

  /**
   * Builds a selective reference-aware system instruction:
   * - Always exposes compact project names & document title index so all employees
   *   know what reference materials exist.
   * - Only loads/injects full document contents on demand when the current prompt
   *   references a specific project or document.
   *
   * [후속 담당자 연동 가이드 — 프롬프트 자동 조합 및 전달 (미구현 항목)]
   * 현재 중앙 프롬프트(`this.store.unifiedGuidelines`), 팀별 프롬프트(`this.store.teamPrompts`),
   * 개인 지침(`this.store.personalGuidelinesById[agent.id]`)은 저장소(`SharedControlStore`)에
   * 영구 보존되며, 프롬프트 관리 UI까지만 구현된 상태입니다.
   * 후속 담당자가 AI 호출 시 프롬프트 자동 전달·조합을 활성화할 때는:
   * 1. `agent.department`에 따라 팀 프롬프트 키를 매핑합니다:
   *    - `'general_chat'` -> `this.store.teamPrompts?.general.content`
   *    - `'development'`  -> `this.store.teamPrompts?.coding.content`
   *    - `'shared_support'` -> `this.store.teamPrompts?.unified.content`
   * 2. `buildGuidelineInjectionContract()`(`governancePolicy.ts`) 또는 아래 조합 순서로
   *    `[중앙 프롬프트] -> [소속 팀 프롬프트] -> [직원 개인 지침] -> [baseInstruction] -> [통합 자료실 선택 블록]`을
   *    병합하여 반환하도록 확장하세요.
   */
  private async buildReferenceAwareSystemInstruction(
    baseInstruction: string,
    promptText: string
  ): Promise<string> {
    const activeWorkPlans = (this.store.workPlans ?? [])
      .filter((p) => p.status !== 'DISCARDED')
      .sort((a, b) => {
        if (a.status === 'APPROVED' && b.status !== 'APPROVED') return -1;
        if (a.status !== 'APPROVED' && b.status === 'APPROVED') return 1;
        return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
      })
      .slice(0, 5);

    const workPlanBlock =
      activeWorkPlans.length > 0
        ? `[등록된 업무 계획서 현황]\n${activeWorkPlans
            .map((p, idx) => {
              const statusLabel =
                p.status === 'APPROVED' ? '승인됨(실행 기준)' : '등록됨(승인 대기)';
              const bodyPreview = p.content.trim().slice(0, 1000);
              return `${idx + 1}. [${statusLabel}] ${p.title}\n${bodyPreview}`;
            })
            .join('\n\n')}`
        : '';

    const projects = this.store.referenceLibrary ?? [];
    let refBlock = '';
    if (projects.length > 0) {
      const matches = findRelevantReferenceMatches(projects, promptText, 2);
      const resolvedBodies: Array<{
        projectName: string;
        title: string;
        format: ReferenceDocumentFormat;
        content: string;
      }> = [];

      for (const match of matches) {
        const matchedProject = projects.find((p) => p.id === match.projectId);
        let body: string | null = match.doc.content?.trim() || null;
        if (!body && matchedProject && this.readDiskReferenceDocument) {
          try {
            body = await this.readDiskReferenceDocument(
              matchedProject,
              match.doc
            );
          } catch {
            body = null;
          }
        }
        if (body && body.trim().length > 0) {
          resolvedBodies.push({
            projectName: match.projectName,
            title: match.doc.title,
            format: match.doc.format,
            content: body.trim().slice(0, 1400),
          });
        }
      }

      refBlock =
        buildSelectiveReferencePromptBlock({
          projects,
          queryText: promptText,
          resolvedBodies,
        }) ?? '';
    }

    const extraBlocks = [workPlanBlock, refBlock].filter(Boolean).join('\n\n');
    if (!extraBlocks) return baseInstruction;

    // 지침(baseInstruction)은 절대 자르지 않습니다. 계획서·자료실 블록만 남는 자리만큼 줄이되,
    // 지침이 길어도 최소 분량은 남겨 통째로 사라지지 않게 합니다.
    const combined = `${baseInstruction}\n\n${extraBlocks}`;
    if (combined.length <= MAX_INSTRUCTION_CHARS) return combined;
    const room = Math.max(MIN_EXTRA_BLOCK_CHARS, MAX_INSTRUCTION_CHARS - baseInstruction.length - 2);
    return `${baseInstruction}\n\n${extraBlocks.slice(0, room)}`;
  }

  /**
   * [후속 담당자 연동 가이드 — 단일 AI 직원 실행, 한도 차감 반영 및 세부 권한 게이트]
   * 1. 사전 한도/근무 상태 검증:
   *    - `agent.connectionStatus !== '연결됨'` -> `NOT_CONNECTED` 차단
   *    - `agent.workStatus === '퇴근'` (한도 소진 또는 수동 퇴근) -> `QUOTA_EXHAUSTED` 차단
   *    - 후속 담당자가 `useEmployeeUsageLimits`의 백그라운드 한도(`shortTerm.remainingPercent <= 0`)를
   *      엔진 내부에서도 강제 차단하려면 `agent.probe.quota.isExhausted` 동기화 또는 이곳에서 추가 검증하세요.
   * 2. [미구현 항목] 직원별 세부 작업/외부 접근 권한(`this.store.agentSettingsById[agent.id]`) 런타임 제어:
   *    - 현재 `workPermissions.noSmallTalk`(잡담 금지)만 `dispatchCommand`에서 강제되며,
   *      `webSearch`, `imageGeneration`, `coding`, `programExecution`, `fileRead`, `fileWrite` 및
   *      `externalAccess`(`github`, `googleDrive`, `driveC`, `driveD`)는 설정 저장까지만 구현되어 있습니다.
   *    - 외부 AI 어댑터(`ExecuteConnectorRequest`)에 도구 실행 권한을 전달할 때
   *      `this.store.agentSettingsById?.[agent.id]` 값을 참조하여 허용된 도구만 활성화하세요.
   */
  /**
   * 모든 AI 실행의 입구입니다. 업무(대화 제외) 중 담당 AI가 다른 AI의 도움을 부탁하면
   * 실제로 그 AI를 실행하고, 결과를 넣어 같은 담당 AI를 이어서 실행합니다.
   */
  private async executeSingleAgent(
    params: ExecuteSingleAgentParams
  ): Promise<ExecuteSingleAgentResult> {
    const task = this.store.tasks.find((t) => t.id === params.taskId);
    const collaborationOn =
      params.allowCollaboration !== false && !params.generalChatPrompt && Boolean(task);
    if (!collaborationOn) {
      return this.executeSingleAgentRaw(params);
    }

    const colleagues = this.store.agents
      .filter(
        (a) =>
          a.id !== params.agent.id && a.connectionStatus === '연결됨' && a.workStatus !== '퇴근'
      )
      .map((a) => ({ id: a.id, name: a.name, role: a.responsibilities?.[0] }));
    const roundsUsed = task?.collaborations?.length ?? 0;
    const protocol = buildCollaborationProtocolInstruction(
      params.agent.id,
      colleagues,
      MAX_SUPPORT_ROUNDS - roundsUsed
    );
    const first = await this.executeSingleAgentRaw({
      ...params,
      systemInstruction: [params.systemInstruction, protocol].filter(Boolean).join('\n\n'),
    });
    if (!first.ok) return first;
    return this.runCollaborationLoop(params, first);
  }

  private async updateCollaboration(
    taskId: string,
    recordId: string,
    patch: Partial<AiCollaborationRecord>
  ): Promise<void> {
    await this.commit((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              collaborations: (t.collaborations ?? []).map((c) =>
                c.id === recordId ? { ...c, ...patch } : c
              ),
            }
          : t
      ),
    }));
  }

  /** 부탁 문구가 있으면 도와주는 AI를 실행하고 결과로 원래 담당 AI를 재개합니다. */
  private async runCollaborationLoop(
    params: ExecuteSingleAgentParams,
    first: ExecuteSingleAgentResult
  ): Promise<ExecuteSingleAgentResult> {
    const { agent, taskId, signal } = params;
    let current = first;

    for (;;) {
      const parsed = parseSupportRequest(current.text, { requesterId: agent.id });
      if (parsed.kind === 'none') return current;
      if (parsed.kind === 'invalid') {
        return { ...current, text: `${parsed.cleanedText}\n\n[협업 요청 무시됨: ${parsed.reason}]`.trim() };
      }

      const used = this.store.tasks.find((t) => t.id === taskId)?.collaborations?.length ?? 0;
      if (used >= MAX_SUPPORT_ROUNDS) {
        return {
          ...current,
          text: `${parsed.cleanedText}\n\n[협업 요청 무시됨: 한 업무당 부탁 횟수(${MAX_SUPPORT_ROUNDS}회)를 모두 썼습니다.]`.trim(),
        };
      }

      const responder = this.store.agents.find((a) => a.id === parsed.responderId);
      const task = this.store.tasks.find((t) => t.id === taskId);
      const checkpoint = parsed.cleanedText;
      const now = new Date().toISOString();
      const record: AiCollaborationRecord = {
        id: uid('collab'),
        taskId,
        round: used + 1,
        requesterId: agent.id,
        responderId: parsed.responderId,
        requestType: parsed.requestType,
        requestSummary: parsed.summary,
        instruction: parsed.instruction,
        status: 'REQUESTED',
        resultReturned: false,
        resumedOriginalTask: false,
        checkpointSummary: summarizeText(checkpoint, 400),
        createdAt: now,
      };
      const handoffMsg: CommonAIMessage = {
        id: uid('msg'),
        taskId,
        fromId: agent.id,
        toId: parsed.responderId,
        department: agent.department,
        messageType: 'INTER_AI_HANDOFF',
        content: `[도움 요청] ${parsed.summary}`,
        timestamp: now,
        hopCount: used + 1,
        conversationOwnerId: agent.id,
      };

      if (requiresApprovalForSupportRequest(parsed)) {
        record.status = 'NEEDS_APPROVAL';
        record.errorMessage = '삭제·공개 배포·비용·권한 변경·범위 외 작업이 포함되어 사용자 승인이 필요합니다.';
        await this.commit((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) =>
            t.id === taskId ? { ...t, collaborations: [...(t.collaborations ?? []), record] } : t
          ),
        }));
        return {
          ...current,
          text: `${checkpoint}\n\n사용자 승인을 요청합니다: ${getAiDisplayName(parsed.responderId)}에게 보낼 부탁에 삭제·공개 배포·비용·권한 변경·범위 외 작업이 포함되어 있어 자동으로 진행하지 않았습니다.`.trim(),
        };
      }

      await this.commit((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId ? { ...t, collaborations: [...(t.collaborations ?? []), record] } : t
        ),
        messages: [...prev.messages, handoffMsg],
      }));

      if (!responder) {
        await this.updateCollaboration(taskId, record.id, {
          status: 'FAILED',
          errorMessage: `${getAiDisplayName(parsed.responderId)}을(를) 찾을 수 없습니다.`,
        });
      } else {
        await this.updateCollaboration(taskId, record.id, { status: 'IN_PROGRESS' });
      }

      const support = responder
        ? await this.executeSingleAgentRaw({
            taskId,
            agent: responder,
            prompt: buildSupportPrompt({
              requesterName: agent.name,
              taskTitle: task?.title ?? task?.commandText ?? taskId,
              instruction: parsed.instruction,
            }),
            contextMessages: buildSupportContext({ originalPrompt: params.prompt }),
            systemInstruction: params.systemInstruction,
            userApprovedExecution: params.userApprovedExecution,
            signal,
            allowCollaboration: false,
            isCollaborationRequest: true,
          })
        : ({ ok: false, text: '', channelUsed: null, blockedReason: '대상 AI 없음' } as ExecuteSingleAgentResult);

      const supportFailed = !support.ok || !support.text.trim();
      const supportError = support.blockedReason ?? (supportFailed ? '응답이 비어 있습니다.' : undefined);
      await this.updateCollaboration(taskId, record.id, {
        status: supportFailed ? 'FAILED' : 'RESULT_RETURNED',
        resultReturned: !supportFailed,
        resultSummary: supportFailed ? undefined : summarizeText(stripSupportTags(support.text), 200),
        errorMessage: supportFailed ? supportError : undefined,
        completedAt: new Date().toISOString(),
      });

      if (signal.aborted) {
        return { ...current, text: checkpoint };
      }

      if (!supportFailed) {
        await this.commit((prev) => ({
          ...prev,
          messages: [
            ...prev.messages,
            {
              id: uid('msg'),
              taskId,
              fromId: parsed.responderId,
              toId: agent.id,
              department: responder?.department ?? agent.department,
              messageType: 'INTER_AI_HANDOFF' as const,
              content: `[도움 결과] ${summarizeText(stripSupportTags(support.text), 300)}`,
              timestamp: new Date().toISOString(),
              hopCount: used + 1,
              conversationOwnerId: agent.id,
            },
          ],
        }));
      }

      // 도와준 결과물은 토순이(안 되면 GPT)가 한 번 더 검수합니다. 검수가 실패해도 업무는 계속합니다.
      let reviewerName: string | undefined;
      let reviewText: string | undefined;
      const reviewerIds =
        !supportFailed && shouldReviewSupportResult(parsed.requestType)
          ? listSupportReviewers(agent.id, parsed.responderId, (id) => {
              const a = this.store.agents.find((x) => x.id === id);
              return Boolean(a && a.connectionStatus === '연결됨' && a.workStatus !== '퇴근');
            })
          : [];
      let reviewDone = false;
      let lastReviewError = '';
      for (const reviewerId of reviewerIds) {
        const reviewer = this.store.agents.find((a) => a.id === reviewerId);
        if (reviewDone || !reviewer || signal.aborted) break;
        await this.updateCollaboration(taskId, record.id, { status: 'REVIEWING', reviewerId });
        const reviewRes = await this.executeSingleAgentRaw({
          taskId,
          agent: reviewer,
          prompt: buildSupportReviewPrompt({
            requesterName: agent.name,
            responderName: getAiDisplayName(parsed.responderId),
          }),
          contextMessages: buildSupportReviewContext({
            responderName: getAiDisplayName(parsed.responderId),
            instruction: parsed.instruction,
            resultText: stripSupportTags(support.text),
          }),
          systemInstruction: params.systemInstruction,
          userApprovedExecution: params.userApprovedExecution,
          signal,
          allowCollaboration: false,
        });
        if (!reviewRes.ok || !reviewRes.text.trim()) {
          lastReviewError = reviewRes.blockedReason ?? '검수하지 못했습니다.';
          continue; // 토순이가 안 되면 GPT가 이어서 검수합니다.
        }
        const verdict = parseSupportReviewVerdict(reviewRes.text);
        reviewerName = getAiDisplayName(reviewerId);
        reviewText = reviewRes.text;
        reviewDone = true;
        await this.updateCollaboration(taskId, record.id, {
          status: 'RESULT_RETURNED',
          reviewerId,
          reviewVerdict: verdict === 'pass' ? 'pass' : verdict === 'revise' ? 'revise' : 'failed',
          reviewSummary: summarizeText(reviewRes.text, 200),
        });
      }
      if (reviewerIds.length > 0 && !reviewDone) {
        await this.updateCollaboration(taskId, record.id, {
          status: 'RESULT_RETURNED',
          reviewVerdict: 'failed',
          reviewSummary: lastReviewError,
        });
      }

      await this.updateCollaboration(taskId, record.id, { status: 'RESUMING', resumedAt: new Date().toISOString() });
      const resumed = await this.executeSingleAgentRaw({
        ...params,
        prompt: buildResumeAfterSupportPrompt({
          originalPrompt: params.prompt,
          responderName: getAiDisplayName(parsed.responderId),
          succeeded: !supportFailed,
        }),
        contextMessages: [
          ...(params.contextMessages ?? []),
          ...buildResumeContext({
            checkpoint,
            responderName: getAiDisplayName(parsed.responderId),
            succeeded: !supportFailed,
            resultText: supportFailed ? undefined : stripSupportTags(support.text),
            errorMessage: supportError,
            reviewerName,
            reviewText,
          }),
        ],
        systemInstruction: params.systemInstruction,
      });

      if (!resumed.ok) {
        // 재개가 실패해도 도움 결과와 중단 전 내용은 잃지 않습니다.
        await this.updateCollaboration(taskId, record.id, {
          status: supportFailed ? 'FAILED' : 'RESULT_RETURNED',
          errorMessage: resumed.blockedReason ?? record.errorMessage,
        });
        return {
          ...resumed,
          text: [checkpoint, supportFailed ? '' : `[${getAiDisplayName(parsed.responderId)}의 결과]\n${stripSupportTags(support.text)}`]
            .filter(Boolean)
            .join('\n\n'),
          ok: false,
        };
      }

      await this.updateCollaboration(taskId, record.id, {
        status: supportFailed ? 'FAILED' : 'RESUMED',
        resumedOriginalTask: true,
      });
      current = resumed;
    }
  }

  private async executeSingleAgentRaw(
    params: ExecuteSingleAgentParams
  ): Promise<ExecuteSingleAgentResult> {
    const { agent, taskId, signal } = params;

    if (signal.aborted) {
      return {
        ok: false,
        text: '',
        channelUsed: null,
        blockedReason: '사용자에 의해 중지됨',
        errorCode: 'ABORTED',
      };
    }

    if (agent.connectionStatus !== '연결됨') {
      return {
        ok: false,
        text: '',
        channelUsed: null,
        blockedReason: `${agent.name} 서비스가 현재 [미연결] 상태이므로 실행하지 않았습니다. (${agent.probe?.reason ?? '연결 정보 없음'})`,
        errorCode: 'NOT_CONNECTED',
      };
    }

    if (agent.workStatus === '퇴근') {
      return {
        ok: false,
        text: '',
        channelUsed: null,
        blockedReason: `${agent.name}이(가) [퇴근] 상태(한도 소진 또는 근무 종료)이므로 업무를 배정하지 않았습니다.`,
        errorCode: 'QUOTA_EXHAUSTED',
      };
    }

    // 업무별 허락은 직원 설정의 꺼진 권한보다 우선합니다. 역할상 제외 권한은 그대로 차단됩니다.
    const permissionGranted =
      this.store.tasks.find((t) => t.id === taskId)?.permissionGranted === true;
    const permissionCheck = evaluateAgentTaskPermission({
      serviceId: agent.id,
      prompt: params.prompt,
      agentSettings: permissionGranted ? undefined : this.store.agentSettingsById?.[agent.id],
      contextMessages: params.contextMessages,
    });
    if (!permissionCheck.allowed) {
      return {
        ok: false,
        text: '',
        channelUsed: null,
        blockedReason: permissionCheck.reason ?? `${agent.name} 권한 제한으로 실행이 차단되었습니다.`,
        errorCode: 'PERMISSION_DENIED',
      };
    }

    await this.setAgentBusy(agent.id, true);
    try {
      const connector = AI_CONNECTORS[agent.id];
      const preferredModel =
        params.modelOverride?.trim() ||
        resolveAgentSelectedModel(agent, this.store.selectedModelsByAgent);
      // Read the live store for every request, including existing chat sessions.
      const personal = this.store.personalGuidelinesById?.[agent.id];
      // 중앙 지침·팀·개인 프롬프트는 대화뿐 아니라 업무 지시서·파이프라인·토순이 단계에도 붙입니다.
      const isDevAgent = agent.department === 'development';
      const promptBlocks = [
        ['Central guidelines', this.store.unifiedGuidelines?.content],
        ['Shared team prompt', this.store.teamPrompts?.unified?.content],
        [
          'General chat prompt',
          params.generalChatPrompt || !isDevAgent ? this.store.teamPrompts?.general?.content : '',
        ],
        ['Coding team prompt', isDevAgent ? this.store.teamPrompts?.coding?.content : ''],
        ['Assigned work', personal?.assignedWork],
        ['Personal role', personal?.personalRole],
        ['Work rules', personal?.workRules],
        ['Personal prompt', personal?.content],
      ]
        .filter((block): block is [string, string] => Boolean(block[1]?.trim()))
        .map(([label, content]) => `[${label}]\n${content.trim()}`);
      // 업무 실행(대화·회의 제외)은 반드시 보고를 남기게 합니다.
      const reportRule = params.generalChatPrompt ? '' : MANDATORY_REPORT_RULE;
      const devImageRule = isDevAgent && !params.generalChatPrompt ? DEV_TEAM_IMAGE_REQUEST_RULE : '';
      const activeInstruction = [...promptBlocks, params.systemInstruction, devImageRule, reportRule]
        .filter(Boolean)
        .join('\n\n');
      const enrichedSystemInstruction =
        await this.buildReferenceAwareSystemInstruction(
          activeInstruction,
          params.prompt
        );
      const promptWithAttachments =
        params.attachments && params.attachments.length > 0
          ? buildPromptWithAttachments(params.prompt, params.attachments)
          : params.prompt;
      const res = await connector.execute(
        this.bridge,
        {
          serviceId: agent.id,
          prompt: promptWithAttachments,
          systemInstruction: enrichedSystemInstruction,
          model: preferredModel,
          userApprovedExecution: params.userApprovedExecution,
          permissionGranted,
          codingOrderText: codingOrderText(this.store.tasks.find((t) => t.id === taskId), params.performsWork),
          isCollaborationRequest: params.isCollaborationRequest === true,
          taskId: params.taskId,
          contextMessages: params.contextMessages,
          attachments: params.attachments,
        },
        signal
      );

      if (res.quotaUpdate || !res.ok) {
        await this.commit((prev) => ({
          ...prev,
          agents: prev.agents.map((a) => {
            if (a.id !== agent.id || !a.probe) return a;
            const nextProbe = {
              ...a.probe,
              quota: {
                ...a.probe.quota,
                ...(res.quotaUpdate ?? {}),
              },
            };
            const isQuotaOut =
              res.errorCode === 'QUOTA_EXHAUSTED' || nextProbe.quota.isExhausted;
            return {
              ...a,
              probe: nextProbe,
              offDutyReason: isQuotaOut ? ('quota' as const) : undefined,
              workStatus: isQuotaOut
                ? '퇴근'
                : res.errorCode === 'RATE_LIMITED'
                  ? '한도 임박'
                  : !res.ok && res.errorCode !== 'ABORTED'
                    ? '오류'
                    : deriveWorkStatusFromProbe(a, nextProbe),
            };
          }),
        }));
      } else {
        await this.setAgentBusy(agent.id, false);
      }

      // 한도 90% 도달(10% 여유분) 또는 429 한도 초과 시 자동 작업보고서 작성 후 퇴근 처리
      const latestStore = this.getStore();
      const latestAgent = latestStore.agents.find((a) => a.id === agent.id);
      if (latestAgent) {
        const latestCallCount = latestAgent.probe?.quota.sessionCallCount ?? 0;
        const isExhausted429 =
          res.errorCode === 'QUOTA_EXHAUSTED' ||
          Boolean(latestAgent.probe?.quota.isExhausted);
        const clockOutEval = evaluateAutoClockOut({
          agent: {
            ...latestAgent,
            // 429 직전 commit에서 이미 '퇴근'으로 바뀌었을 수 있으므로 보고서 발행 허용
            workStatus: isExhausted429 ? '근무 중' : latestAgent.workStatus,
          },
          sessionCallCount: latestCallCount,
          isExhausted429,
          tasks: latestStore.tasks,
        });
        if (clockOutEval.shouldClockOut && clockOutEval.reportContent) {
          const reportMsg: CommonAIMessage = {
            id: uid('msg'),
            taskId,
            fromId: agent.id,
            toId: 'CENTRAL_ENGINE',
            department: agent.department,
            messageType: 'AI_RESPONSE',
            content: clockOutEval.reportContent,
            timestamp: new Date().toISOString(),
            hopCount: 0,
            conversationOwnerId: agent.id,
          };
          await this.commit((prev) => ({
            ...prev,
            agents: prev.agents.map((a) =>
              a.id === agent.id ? { ...a, workStatus: '퇴근', offDutyReason: 'quota' as const } : a
            ),
            messages: [...prev.messages, reportMsg],
          }));
        }
      }

      if (!res.ok) {
        const errRecord: ErrorRecord = {
          id: uid('err'),
          taskId,
          serviceId: agent.id,
          code: res.errorCode ?? 'EXECUTION_FAILED',
          message: res.errorMessage ?? '알 수 없는 오류',
          timestamp: res.executedAt,
        };
        await this.commit((prev) => ({
          ...prev,
          errors: [errRecord, ...prev.errors].slice(0, 200),
        }));
        return {
          ok: false,
          text: '',
          channelUsed: res.channelUsed,
          blockedReason: res.errorMessage ?? '실행 실패',
          errorCode: res.errorCode,
        };
      }

      return {
        ok: true,
        text: res.text,
        channelUsed: res.channelUsed,
        modelUsed: res.modelUsed ?? preferredModel ?? null,
      };
    } catch (err: unknown) {
      await this.setAgentBusy(agent.id, false);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const msg = isAbort
        ? '사용자에 의해 중지됨'
        : err instanceof Error
          ? err.message
          : String(err);
      return {
        ok: false,
        text: '',
        channelUsed: null,
        blockedReason: msg,
        errorCode: isAbort ? 'ABORTED' : 'EXECUTION_FAILED',
      };
    }
  }

  private collectRecentConversationContext(
    chatMode: ChatMode
  ): Array<{ from: string; content: string }> {
    return this.store.messages
      .filter(
        (m) =>
          (m.messageType === 'USER_COMMAND' || m.messageType === 'AI_RESPONSE') &&
          (m.chatMode === chatMode || (!m.chatMode && chatMode === 'chat'))
      )
      .slice(-6)
      .map((m) => ({
        from: m.fromId === 'USER' ? '관리자' : m.fromId,
        content: m.content.slice(0, 1200),
      }));
  }

  /**
   * [후속 담당자 연동 가이드 — 미구현 항목: 승인된 작업 계획서 실행 및 일반팀 교차 검증]
   * 1. 승인된 작업 계획서(`this.store.workPlans` 중 `status === 'APPROVED'`)를 업무 지시로 전환할 때
   *    `plan.content`와 `linkedWorkPlanIds`를 참조해 본 메서드를 호출하세요.
   * 2. 일반팀 교차 검증(`this.store.generalTeamPolicy?.crossCheckEnabled`):
   *    현재 설정 저장까지만 구현되어 있으며, 일반팀 직원의 `work_order` 완료 후 타 일반팀 직원의
   *    후속 검토 호출을 추가하려면 아래 일반 대상 실행 분기에서 `this.store.generalTeamPolicy`를 참조하세요.
   */
  public async dispatchCommand(params: {
    commandText: string;
    targetMode: CommandTargetMode;
    targetAiId?: AIServiceId;
    chatMode?: ChatMode;
    linkedTaskId?: string | null;
    maxHops: number;
    userApprovedExecution: boolean;
    /** 명시 호출 대상 직원 ID (지정 시 참여자 전체를 호출하지 않고 해당 직원만 호출해 토큰 낭비 방지) */
    explicitTargetAgentIds?: AIServiceId[];
    /** 현재 대화방 참여 직원 목록 (대화 참여와 명령 권한은 별도 분리) */
    participantAgentIds?: AIServiceId[];
    /** 단독 직원 대화의 주 소유자 ID (직원 추가/제외 후에도 기존 대화 필터 유지) */
    conversationOwnerId?: AIServiceId;
    /** `@직원명` 멘션으로 호출된 직원 ID 목록 */
    mentionedAgentIds?: AIServiceId[];
    /** 특정 작업 계획서에 연동된 업무 실행 시 계획서 ID (보류 상태 실행 차단) */
    workPlanId?: string;
  }): Promise<{
    skippedDuplicate?: boolean;
    duplicateTaskId?: string;
    taskId?: string;
    attachedToExistingTask?: boolean;
  }> {
    if (params.workPlanId) {
      const execCheck = this.canExecuteWorkPlan(params.workPlanId);
      if (!execCheck.allowed) {
        throw new Error(
          execCheck.reason ??
            '보류 상태의 작업 계획서는 업무를 실행할 수 없습니다.'
        );
      }
    }

    if (this.abortController) {
      throw new Error('이미 진행 중인 요청이 있습니다. 중지 후 다시 시도하세요.');
    }

    const chatMode: ChatMode = params.chatMode ?? DEFAULT_CHAT_MODE;
    const isWorkOrder = shouldRegisterTaskForMode(chatMode);
    const boundedMaxHops = Math.max(1, Math.min(10, params.maxHops));
    const centralLead =
      this.store.agents.find((a) => a.isCentralLead) ?? this.store.agents[0];

    const explicitTargets: AIAgentConfig[] | null =
      params.explicitTargetAgentIds && params.explicitTargetAgentIds.length > 0
        ? params.explicitTargetAgentIds
            .map((id) => this.store.agents.find((a) => a.id === id))
            .filter((a): a is AIAgentConfig => Boolean(a))
        : null;

    const conversationMeta: Pick<
      CommonAIMessage,
      'conversationOwnerId' | 'participantIds' | 'mentionedAgentIds'
    > = {
      ...(params.conversationOwnerId
        ? { conversationOwnerId: params.conversationOwnerId }
        : {}),
      ...(params.participantAgentIds && params.participantAgentIds.length > 0
        ? { participantIds: params.participantAgentIds }
        : {}),
      ...(params.mentionedAgentIds && params.mentionedAgentIds.length > 0
        ? { mentionedAgentIds: params.mentionedAgentIds }
        : {}),
    };

    const participantContextNote =
      params.participantAgentIds && params.participantAgentIds.length > 1
        ? ` 현재 대화 참여 직원: [${params.participantAgentIds
            .map((id) => {
              const a = this.store.agents.find((item) => item.id === id);
              return a ? `${a.name}(${normalizeRank(a.rank)})` : id;
            })
            .join(', ')}]. 대화 참여만으로 타 직원에게 업무를 지시하는 명령권은 부여되지 않으며(명령권은 관리자·부장 전용), 협업이 필요한 다른 직원은 @직원명으로 참여를 요청할 수 있습니다.`
        : '';

    let linkedExistingTask: TaskRecord | null = null;
    if (isWorkOrder) {
      linkedExistingTask = findFollowUpTargetTask({
        tasks: this.store.tasks,
        commandText: params.commandText,
        targetMode: params.targetMode,
        targetAiId: params.targetAiId,
        explicitLinkedTaskId: params.linkedTaskId,
      });

      // Prevent duplicate work-order registration when not attaching as follow-up
      if (!linkedExistingTask) {
        const duplicate = findDuplicateWorkOrderTask(
          this.store.tasks,
          params.commandText,
          params.targetMode,
          params.targetAiId
        );
        if (duplicate) {
          return {
            skippedDuplicate: true,
            duplicateTaskId: duplicate.id,
          };
        }
      }
    }

    const controller = new AbortController();
    this.abortController = controller;
    const signal = controller.signal;

    const now = new Date().toISOString();
    const taskId = isWorkOrder
      ? linkedExistingTask?.id ?? uid('task')
      : chatMode === 'meeting'
        ? 'MEETING_SESSION'
        : 'CHAT_SESSION';

    const recipientId: CommonAIMessage['toId'] =
      params.mentionedAgentIds && params.mentionedAgentIds.length === 1
        ? params.mentionedAgentIds[0]
        : explicitTargets && explicitTargets.length === 1
          ? explicitTargets[0].id
          : params.targetMode === 'broadcast_all'
            ? 'ALL'
            : params.targetMode === 'department_general'
              ? 'GENERAL_CHAT'
              : params.targetMode === 'department_dev'
                ? 'DEVELOPMENT'
                : params.targetMode === 'individual' && params.targetAiId
                  ? params.targetAiId
                  : centralLead.id;

    const userMsg: CommonAIMessage = {
      id: uid('msg'),
      taskId,
      fromId: 'USER',
      toId: recipientId,
      messageType: 'USER_COMMAND',
      chatMode,
      content: params.commandText,
      ...conversationMeta,
      hopCount: 0,
      timestamp: now,
    };

    const resolvedInitialAgentIds: AIServiceId[] =
      explicitTargets && explicitTargets.length > 0
        ? explicitTargets.map((a) => a.id)
        : params.targetMode === 'central_lead_auto'
          ? [centralLead.id]
          : this.resolveDirectTargets(params.targetMode, params.targetAiId).map(
              (a) => a.id
            );

    if (isWorkOrder) {
      const commandRecord: CommandRecord = {
        id: uid('cmd'),
        taskId,
        rawCommand: params.commandText,
        targetMode: params.targetMode,
        targetAiId: params.targetAiId,
        chatMode,
        maxHops: boundedMaxHops,
        approvedPaidExecution: params.userApprovedExecution,
        createdAt: now,
      };

      if (linkedExistingTask) {
        const followUpNote = {
          id: uid('note'),
          content: params.commandText,
          createdAt: now,
        };
        await this.commit((prev) => ({
          ...prev,
          commands: [commandRecord, ...prev.commands].slice(0, 100),
          tasks: prev.tasks.map((t) =>
            t.id === linkedExistingTask!.id
              ? {
                  ...t,
                  status: 'IN_PROGRESS',
                  assignedAgentIds: Array.from(
                    new Set([
                      ...(t.assignedAgentIds ?? []),
                      ...resolvedInitialAgentIds,
                    ])
                  ),
                  followUpNotes: [...(t.followUpNotes ?? []), followUpNote],
                  updatedAt: now,
                }
              : t
          ),
          messages: [...prev.messages, userMsg],
        }));
      } else {
        const dedupeKey = buildTaskDedupeKey(
          params.commandText,
          params.targetMode,
          params.targetAiId
        );
        const initialTask: TaskRecord = {
          id: taskId,
          title: deriveTaskTitle(params.commandText),
          commandText: params.commandText,
          targetMode: params.targetMode,
          targetAiId: params.targetAiId,
          assignedAgentIds: resolvedInitialAgentIds,
          chatMode,
          dedupeKey,
          centralLeadAtCreation: centralLead.id,
          status: 'IN_PROGRESS',
          finalSummary: '작업 진행 중...',
          followUpNotes: [],
          artifactReferences: [],
          totalAiCalls: 0,
          maxHops: boundedMaxHops,
          createdAt: now,
          updatedAt: now,
        };
        await this.commit((prev) => ({
          ...prev,
          commands: [commandRecord, ...prev.commands].slice(0, 100),
          tasks: [initialTask, ...prev.tasks].slice(0, 100),
          messages: [...prev.messages, userMsg],
        }));
      }
    } else {
      // 일반 대화 / 회의 모드: 우측 업무 목록(tasks) 및 명령 기록에 등록하지 않고 대화 흐름만 기록
      await this.commit((prev) => ({
        ...prev,
        messages: [...prev.messages, userMsg],
      }));
    }

    let callCount = 0;

    try {
      // Non-work-order modes (일반 대화 / 회의): direct conversational or meeting responses, zero task registration & zero deliverable archiving
      if (!isWorkOrder) {
        const targets =
          explicitTargets && explicitTargets.length > 0
            ? explicitTargets
            : params.targetMode === 'central_lead_auto'
              ? [centralLead]
              : this.resolveDirectTargets(params.targetMode, params.targetAiId);
        const recentContext = this.collectRecentConversationContext(chatMode);

        for (const target of targets) {
          if (signal.aborted || callCount >= boundedMaxHops) {
            break;
          }
          // Section 6-2: Respect 잡담 금지 policy in 일반 대화 mode
          const agentSettings = this.store.agentSettingsById?.[target.id];
          if (chatMode === 'chat' && agentSettings?.workPermissions.noSmallTalk) {
            const blockedMsg: CommonAIMessage = {
              id: uid('msg'),
              taskId,
              fromId: target.id,
              toId: 'CENTRAL_ENGINE',
              fromRank: target.rank,
              department: target.department,
              messageType: 'BLOCKED',
              chatMode,
              content: `${target.name} 직원은 [잡담 금지] 설정이 활성화되어 일반 대화 응답을 생략했습니다. 회의 또는 업무 지시 모드를 사용하세요.`,
              ...conversationMeta,
              hopCount: callCount,
              timestamp: new Date().toISOString(),
            };
            await this.commit((prev) => ({
              ...prev,
              messages: [...prev.messages, blockedMsg],
            }));
            continue;
          }
          callCount += 1;
          const workPlanHint =
            target.isCentralLead || target.id === 'gpt'
              ? ' 사용자가 작업 계획서·업무 계획서 작성/등록을 요청하면 응답과 함께 반드시 [WORK_PLAN_JSON]{"title":"계획서 제목","content":"계획서 상세 본문"}[/WORK_PLAN_JSON] 블록을 포함하세요. 시스템이 이를 자동으로 업무 계획서 목록(승인 대기)에 등록합니다.'
              : '';
          const systemInstruction =
            chatMode === 'meeting'
              ? `당신은 AI 중앙통제실의 [${DEPARTMENTS[target.department].name}] 소속 [${target.rank}] 등급 AI(${target.name})입니다. 현재는 [회의] 모드입니다. 관리자와 의견을 교환하고 업무 방향·아이디어·검토 사항을 간결하고 명확하게 제안하세요. 아직 확정된 업무 지시가 아니므로 실행 착수나 작업 등록을 선언하지 마세요.${workPlanHint}${participantContextNote}`
              : `당신은 AI 중앙통제실의 [${DEPARTMENTS[target.department].name}] 소속 [${target.rank}] 등급 AI(${target.name})입니다. 현재는 [일반 대화] 모드입니다. 관리자와 자연스럽고 정확하게 대화하세요.${workPlanHint}${participantContextNote}`;

          const res = await this.executeSingleAgent({
            taskId,
            agent: this.store.agents.find((a) => a.id === target.id) ?? target,
            prompt: params.commandText,
            systemInstruction,
            generalChatPrompt: true,
            userApprovedExecution: params.userApprovedExecution,
            contextMessages: recentContext,
            signal,
          });

          if (res.ok) {
            const extracted = extractInlineWorkPlan(res.text);
            let finalContent = extracted.cleanedText || res.text;
            if (extracted.workPlan) {
              await this.upsertWorkPlan({
                title: extracted.workPlan.title,
                content: extracted.workPlan.content,
                status: 'SAVED',
              });
              finalContent = `${finalContent}\n\n[업무 계획서 등록 완료] "${extracted.workPlan.title}" (승인 대기) — 업무 계획서 패널에서 내용을 확인하고 승인해 주세요.`;
            }
            const msg: CommonAIMessage = {
              id: uid('msg'),
              taskId,
              fromId: target.id,
              toId: 'CENTRAL_ENGINE',
              fromRank: target.rank,
              department: target.department,
              messageType: 'AI_RESPONSE',
              chatMode,
              modelUsed: res.modelUsed ?? undefined,
              content: finalContent,
              structuredPayload: res.channelUsed
                ? { channelUsed: res.channelUsed }
                : undefined,
              ...conversationMeta,
              hopCount: callCount,
              timestamp: new Date().toISOString(),
            };
            await this.commit((prev) => ({
              ...prev,
              messages: [...prev.messages, msg],
            }));
          } else {
            const isError =
              res.errorCode !== 'ABORTED' &&
              res.errorCode !== 'QUOTA_EXHAUSTED' &&
              res.errorCode !== 'NOT_CONNECTED' &&
              res.errorCode !== 'CLI_NOT_AVAILABLE';
            const msg: CommonAIMessage = {
              id: uid('msg'),
              taskId,
              fromId: target.id,
              toId: 'CENTRAL_ENGINE',
              fromRank: target.rank,
              department: target.department,
              messageType: isError ? 'ERROR' : 'BLOCKED',
              chatMode,
              content: res.blockedReason ?? '실행 불가',
              ...conversationMeta,
              hopCount: callCount,
              timestamp: new Date().toISOString(),
            };
            await this.commit((prev) => ({
              ...prev,
              messages: [...prev.messages, msg],
            }));
          }
        }
        return {};
      }

      // Build existing task context when attaching follow-up / revision instructions
      const taskContextMessages: Array<{ from: string; content: string }> =
        linkedExistingTask
          ? [
              {
                from: '기존 업무 지시',
                content: linkedExistingTask.commandText,
              },
              ...(linkedExistingTask.followUpNotes ?? []).slice(-4).map((n) => ({
                from: '이전 추가 요청',
                content: n.content,
              })),
              ...(linkedExistingTask.latestOutput
                ? [
                    {
                      from: '이전 작업 응답',
                      content: linkedExistingTask.latestOutput.slice(0, 2000),
                    },
                  ]
                : []),
            ]
          : [];

      // Work Order Mode (업무 지시)
      const useChiefDelegation =
        params.targetMode === 'central_lead_auto' &&
        !(
          explicitTargets &&
          explicitTargets.length === 1 &&
          explicitTargets[0].id !== centralLead.id
        );

      if (useChiefDelegation) {
        await this.runCentralLeadDelegation({
          taskId,
          commandText: params.commandText,
          centralLead,
          maxHops: boundedMaxHops,
          userApprovedExecution: params.userApprovedExecution,
          contextMessages: taskContextMessages,
          conversationMeta,
          signal,
          incrementCallCount: () => {
            callCount += 1;
            return callCount;
          },
        });
      } else {
        const targets =
          explicitTargets && explicitTargets.length > 0
            ? explicitTargets
            : this.resolveDirectTargets(params.targetMode, params.targetAiId);
        let successCount = 0;
        let blockedCount = 0;
        let permissionDenial: { code: string; reason: string; agentId: AIServiceId } | undefined;
        let hasError = false;
        const collectedOutputs: Array<{
          agentId: AIServiceId;
          agentName: string;
          text: string;
        }> = [];

        for (const target of targets) {
          if (signal.aborted || callCount >= boundedMaxHops) {
            break;
          }
          // Section 6-2: Coding Team sequential execution lock (never run two coding agents concurrently)
          if (target.department === 'development') {
            const lockCheck = canCodingAgentStartWork({
              agents: this.store.agents,
              codingTeamLock:
                this.store.codingTeamLock ?? createDefaultCodingTeamLock(),
              agentId: target.id,
              taskId,
              workLogs: this.store.workLogs ?? [],
            });
            if (!lockCheck.allowed) {
              blockedCount += 1;
              const blockedMsg: CommonAIMessage = {
                id: uid('msg'),
                taskId,
                fromId: target.id,
                toId: 'CENTRAL_ENGINE',
                fromRank: target.rank,
                department: target.department,
                messageType: 'BLOCKED',
                chatMode: 'work_order',
                content:
                  lockCheck.reason ??
                  '코딩팀 순차 작업 규칙에 따라 현재 작업을 대기합니다.',
                ...conversationMeta,
                hopCount: callCount,
                timestamp: new Date().toISOString(),
              };
              await this.commit((prev) => ({
                ...prev,
                messages: [...prev.messages, blockedMsg],
              }));
              continue;
            }
            await this.acquireCodingTeamLock({ agentId: target.id, taskId });
          }

          callCount += 1;
          const assignmentId = uid('assign');
          const assign: TaskAssignment = {
            id: assignmentId,
            taskId,
            assignedBy: 'USER',
            targetAiId: target.id,
            targetDepartment: target.department,
            instruction: params.commandText,
            status: 'EXECUTING',
            updatedAt: new Date().toISOString(),
          };
          await this.commit((prev) => ({
            ...prev,
            assignments: [assign, ...prev.assignments],
          }));

          const workPlanHint =
            target.isCentralLead || target.id === 'gpt'
              ? ' 사용자가 작업 계획서·업무 계획서 작성/등록을 요청하면 직접 작성하고 반드시 [WORK_PLAN_JSON]{"title":"계획서 제목","content":"계획서 상세 본문"}[/WORK_PLAN_JSON] 블록을 포함하세요. 시스템이 이를 자동으로 업무 계획서 목록(승인 대기)에 등록합니다.'
              : '';
          const res = await this.executeSingleAgent({
            performsWork: true,
            taskId,
            agent: this.store.agents.find((a) => a.id === target.id) ?? target,
            prompt: params.commandText,
            systemInstruction: `당신은 AI 중앙통제실의 [${DEPARTMENTS[target.department].name}] 소속 [${target.rank}] 등급 AI(${target.name})입니다. 현재는 확정된 [업무 지시] 모드입니다. 말로만 완료라고 답하지 말고, 지시된 코딩·명령·워크플로우 작업을 실제로 수행한 뒤 [수행한 작업], [수정된 파일/경로], [실행 및 검증 결과]를 구체적으로 적어 보고하세요.${workPlanHint}${participantContextNote}`,
            userApprovedExecution: params.userApprovedExecution,
            contextMessages:
              taskContextMessages.length > 0 ? taskContextMessages : undefined,
            signal,
          });

          if (res.ok) {
            const extracted = extractInlineWorkPlan(res.text);
            let finalContent = extracted.cleanedText || res.text;
            if (extracted.workPlan) {
              await this.upsertWorkPlan({
                title: extracted.workPlan.title,
                content: extracted.workPlan.content,
                status: 'SAVED',
              });
              finalContent = `${finalContent}\n\n[업무 계획서 등록 완료] "${extracted.workPlan.title}" (승인 대기) — 업무 계획서 패널에서 내용을 확인하고 승인해 주세요.`;
            }
            successCount += 1;
            collectedOutputs.push({
              agentId: target.id,
              agentName: target.name,
              text: finalContent,
            });
            const msg: CommonAIMessage = {
              id: uid('msg'),
              taskId,
              fromId: target.id,
              toId: 'CENTRAL_ENGINE',
              fromRank: target.rank,
              department: target.department,
              messageType: 'AI_RESPONSE',
              chatMode: 'work_order',
              modelUsed: res.modelUsed ?? undefined,
              content: res.text,
              structuredPayload: { channelUsed: res.channelUsed },
              ...conversationMeta,
              hopCount: callCount,
              timestamp: new Date().toISOString(),
            };
            await this.commit((prev) => ({
              ...prev,
              assignments: prev.assignments.map((a) =>
                a.id === assignmentId
                  ? {
                      ...a,
                      status: 'COMPLETED',
                      resultSummary: res.text.slice(0, 200),
                      updatedAt: new Date().toISOString(),
                    }
                  : a
              ),
              messages: [...prev.messages, msg],
            }));
          } else {
            blockedCount += 1;
            if (res.errorCode === 'PERMISSION_DENIED' || res.errorCode === 'APPROVAL_REQUIRED') {
              permissionDenial = { code: res.errorCode, reason: res.blockedReason ?? '권한이 필요합니다.', agentId: target.id };
            }
            const status =
              res.errorCode === 'ABORTED'
                ? 'STOPPED'
                : res.errorCode === 'QUOTA_EXHAUSTED'
                  ? 'BLOCKED_OFF_DUTY'
                  : res.errorCode === 'NOT_CONNECTED' ||
                      res.errorCode === 'CLI_NOT_AVAILABLE'
                    ? 'BLOCKED_DISCONNECTED'
                    : 'ERROR';
            if (status === 'ERROR') {
              hasError = true;
            }
            const msg: CommonAIMessage = {
              id: uid('msg'),
              taskId,
              fromId: target.id,
              toId: 'CENTRAL_ENGINE',
              fromRank: target.rank,
              department: target.department,
              messageType: status === 'ERROR' ? 'ERROR' : 'BLOCKED',
              chatMode: 'work_order',
              content: res.blockedReason ?? '실행 불가',
              ...conversationMeta,
              hopCount: callCount,
              timestamp: new Date().toISOString(),
            };
            await this.commit((prev) => ({
              ...prev,
              assignments: prev.assignments.map((a) =>
                a.id === assignmentId
                  ? {
                      ...a,
                      status,
                      reason: res.blockedReason,
                      updatedAt: new Date().toISOString(),
                    }
                  : a
              ),
              messages: [...prev.messages, msg],
            }));
            if (target.department === 'development') {
              await this.releaseCodingTeamLock({ handedOffBy: null });
            }
          }
        }

        // Phase 2 rule: AI replying does NOT mark the task COMPLETED or auto-archive it.
        const postStatus = derivePostExecutionTaskStatus({
          aborted: signal.aborted,
          successCount,
          blockedCount,
          hasError,
        });

        const latestOutputText =
          collectedOutputs.length === 1
            ? collectedOutputs[0].text
            : collectedOutputs
                .map((item) => `[${item.agentName} 응답]\n${item.text}`)
                .join('\n\n');

        const updatedAt = new Date().toISOString();
        const respondingAgentIds = collectedOutputs.map((o) => o.agentId);
        const awaitsPlanApproval =
          postStatus === 'NEEDS_USER_CONFIRMATION' &&
          detectPlanApprovalRequest(latestOutputText);
        // 권한이 막힌 업무는 '권한 수락'으로 이어갈 수 있게 남깁니다.
        const reported = detectWorkConfirmationRequest(latestOutputText);
        const permissionReason = signal.aborted
          ? undefined
          : reported.isConfirmation && reported.kind === 'permission'
            ? reported.reason
            : successCount === 0
              ? permissionDenial?.reason
              : undefined;

        await this.commit((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  status: awaitsPlanApproval || permissionReason ? 'WORK_CONFIRMATION_REQUESTED' : postStatus,
                  lastErrorCode: permissionDenial?.code ?? t.lastErrorCode,
                  lastErrorMessage: permissionDenial?.reason ?? t.lastErrorMessage,
                  confirmationRequest: permissionReason
                    ? {
                        kind: 'permission' as const,
                        reason: permissionReason,
                        requestedBy: respondingAgentIds[0] ?? permissionDenial?.agentId,
                        requestedAt: updatedAt,
                      }
                    : awaitsPlanApproval
                    ? {
                        kind: 'decision' as const,
                        reason: PLAN_APPROVAL_REASON,
                        requestedBy: respondingAgentIds[0],
                        requestedAt: updatedAt,
                      }
                    : t.confirmationRequest,
                  assignedAgentIds: Array.from(
                    new Set([
                      ...(t.assignedAgentIds ?? []),
                      ...respondingAgentIds,
                    ])
                  ),
                  totalAiCalls: (linkedExistingTask ? t.totalAiCalls : 0) + callCount,
                  finalSummary: permissionReason
                    ? `업무 확인 요청 — ${permissionReason}`
                    : awaitsPlanApproval
                    ? `업무 확인 요청 — ${PLAN_APPROVAL_REASON}`
                    : postStatus === 'NEEDS_USER_CONFIRMATION'
                      ? `응답 수신 완료 (성공 ${successCount}건 / 미실행·차단 ${blockedCount}건) — 사용자 확인 후 완료 확정 필요`
                      : `대상 ${targets.length}개 중 성공 ${successCount}건 / 미실행·차단 ${blockedCount}건`,
                  latestOutput: latestOutputText || t.latestOutput,
                  updatedAt,
                }
              : t
          ),
        }));
      }
      return {
        taskId,
        attachedToExistingTask: Boolean(linkedExistingTask),
      };
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  private resolveDirectTargets(
    mode: CommandTargetMode,
    individualId?: AIServiceId
  ): AIAgentConfig[] {
    switch (mode) {
      case 'broadcast_all':
        return this.store.agents;
      case 'department_general':
        return this.store.agents.filter((a) => a.department === 'general_chat');
      case 'department_dev':
        return this.store.agents.filter((a) => a.department === 'development');
      case 'individual':
        return individualId
          ? this.store.agents.filter((a) => a.id === individualId)
          : [];
      default:
        return [];
    }
  }

  private async runCentralLeadDelegation(params: {
    taskId: string;
    commandText: string;
    centralLead: AIAgentConfig;
    maxHops: number;
    userApprovedExecution: boolean;
    contextMessages?: Array<{ from: string; content: string }>;
    conversationMeta?: Pick<
      CommonAIMessage,
      'conversationOwnerId' | 'participantIds' | 'mentionedAgentIds'
    >;
    signal: AbortSignal;
    incrementCallCount: () => number;
  }) {
    const { taskId, commandText, centralLead, maxHops, signal } = params;
    const conversationMeta = params.conversationMeta ?? {};
    const rosterDescription = this.store.agents
      .map(
        (a) =>
          `- id: "${a.id}", 이름: ${a.name}, 부서: ${DEPARTMENTS[a.department].name}, 직급: ${a.rank}, 연결상태: ${a.connectionStatus}, 근무상태: ${a.workStatus}, 담당: ${a.responsibilities.join('/')}`
      )
      .join('\n');

    const leadCallIndex = params.incrementCallCount();
    const leadSystem = `당신은 AI 중앙통제실의 [중앙 통제 담당자]이자 [${centralLead.rank}] 등급(${centralLead.name})입니다.
원칙: 관리직 AI는 모든 실무를 혼자 처리하지 않고, 아래 조직원 현황을 파악하여 적절한 담당 AI에게 업무를 분배합니다.
단, 사용자가 작업 계획서·업무 계획서 작성/등록을 요청한 경우에는 다른 직원에게 배정(assignments)하지 말고, 당신이 직접 아래 JSON의 "workPlan" 필드에 계획서를 작성하여 등록하세요 (이 경우 "assignments"는 []로 비워두세요).
또한 [미연결] 또는 [퇴근] 상태인 AI라도 업무 성격상 원래 해당 부서(예: 코드 구현은 개발 부서 Claude/Antigravity) 담당이면 그대로 배정 계획을 적되, 연결 상태를 고려한 안내를 analysis에 명시하세요.
반드시 아래 JSON 형식으로만 응답하세요:
{
  "analysis": "명령 해석 및 배분 근거",
  "assignments": [
    { "targetAiId": "gemini|gpt|claude|antigravity 중 본인(${centralLead.id}) 제외", "instruction": "구체적 지시사항" }
  ],
  "directSummary": "일반 채팅 부서 차원의 즉시 안내가 필요하면 작성",
  "workPlan": {
    "title": "업무 계획서 제목 (사용자가 계획서 작성/등록을 요청했거나 체계적 계획이 필요할 때 작성, 불필요하면 생략)",
    "content": "목표, 단계별 실행 계획, 담당자, 검증 기준 등을 포함한 상세 업무 계획서 본문"
  }
}`;

    const leadRes = await this.executeSingleAgent({
      taskId,
      agent: centralLead,
      prompt: `[현재 조직원 현황]\n${rosterDescription}\n\n[사용자 명령]\n${commandText}`,
      systemInstruction: leadSystem,
      userApprovedExecution: params.userApprovedExecution,
      contextMessages:
        params.contextMessages && params.contextMessages.length > 0
          ? params.contextMessages
          : undefined,
      signal,
    });

    if (!leadRes.ok) {
      const blockedMsg: CommonAIMessage = {
        id: uid('msg'),
        taskId,
        fromId: centralLead.id,
        toId: 'CENTRAL_ENGINE',
        fromRank: centralLead.rank,
        department: centralLead.department,
        messageType: leadRes.errorCode === 'ABORTED' ? 'SYSTEM' : 'BLOCKED',
        content: `중앙 통제 담당자(${centralLead.name}) 실행 불가: ${leadRes.blockedReason}. 상단 조직 관리에서 연결된 AI(예: Gemini)로 중앙 통제 담당자를 변경하거나 개별 명령을 사용하세요.`,
        ...conversationMeta,
        hopCount: leadCallIndex,
        timestamp: new Date().toISOString(),
      };
      await this.commit((prev) => ({
        ...prev,
        messages: [...prev.messages, blockedMsg],
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                status: leadRes.errorCode === 'ABORTED' ? 'STOPPED' : 'BLOCKED',
                totalAiCalls: leadCallIndex,
                finalSummary: blockedMsg.content,
                updatedAt: new Date().toISOString(),
              }
            : t
        ),
      }));
      return;
    }

    const plan = tryParseDelegationPlan(leadRes.text, this.store.agents, centralLead.id);
    if (plan?.workPlan) {
      await this.upsertWorkPlan({
        title: plan.workPlan.title,
        content: plan.workPlan.content,
        status: 'SAVED',
      });
    }
    const workPlanNotice = plan?.workPlan
      ? `\n\n[업무 계획서 등록 완료] "${plan.workPlan.title}" (승인 대기) — 업무 계획서 패널에서 내용을 확인하고 승인해 주세요.`
      : '';
    const planMsg: CommonAIMessage = {
      id: uid('msg'),
      taskId,
      fromId: centralLead.id,
      toId: 'CENTRAL_ENGINE',
      fromRank: centralLead.rank,
      department: centralLead.department,
      messageType: 'DELEGATION_PLAN',
      chatMode: 'work_order',
      modelUsed: leadRes.modelUsed ?? undefined,
      content: `${plan ? plan.analysis : leadRes.text}${workPlanNotice}`,
      structuredPayload: plan
        ? { assignments: plan.assignments, directSummary: plan.directSummary }
        : undefined,
      ...conversationMeta,
      hopCount: leadCallIndex,
      timestamp: new Date().toISOString(),
    };

    await this.commit((prev) => ({
      ...prev,
      messages: [...prev.messages, planMsg],
      tasks: prev.tasks.map((t) =>
        t.id === taskId ? { ...t, status: 'DELEGATED', updatedAt: new Date().toISOString() } : t
      ),
    }));

    const plannedAssignments = plan?.assignments ?? [];
    if (plannedAssignments.length === 0) {
      const directOutput = (plan?.directSummary || plan?.analysis || leadRes.text).trim();
      const updatedAt = new Date().toISOString();
      // Phase 2 rule: AI response awaits explicit user confirmation before COMPLETED / archive
      await this.commit((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                status: 'NEEDS_USER_CONFIRMATION',
                assignedAgentIds: Array.from(
                  new Set([...(t.assignedAgentIds ?? []), centralLead.id])
                ),
                totalAiCalls: leadCallIndex,
                finalSummary: '중앙 통제 응답 수신 완료 — 사용자 확인 후 완료 확정 필요',
                latestOutput: directOutput,
                updatedAt,
              }
            : t
        ),
      }));
      return;
    }

    const collectedResults: Array<{ agentId: AIServiceId; from: string; content: string }> = [];
    let okCount = 0;
    let failCount = 0;

    for (const item of plannedAssignments) {
      if (signal.aborted) break;
      const target = this.store.agents.find((a) => a.id === item.targetAiId);
      if (!target) continue;

      const currentCall = params.incrementCallCount();
      if (currentCall > maxHops) {
        const stopMsg: CommonAIMessage = {
          id: uid('msg'),
          taskId,
          fromId: 'CENTRAL_ENGINE',
          toId: target.id,
          messageType: 'SYSTEM',
          chatMode: 'work_order',
          content: `최대 호출 제한(${maxHops}회)에 도달하여 추가 AI 전달을 중단했습니다.`,
          ...conversationMeta,
          hopCount: currentCall,
          timestamp: new Date().toISOString(),
        };
        await this.commit((prev) => ({ ...prev, messages: [...prev.messages, stopMsg] }));
        break;
      }

      const handoffMsg: CommonAIMessage = {
        id: uid('msg'),
        taskId,
        fromId: centralLead.id,
        toId: target.id,
        fromRank: centralLead.rank,
        department: centralLead.department,
        messageType: 'INTER_AI_HANDOFF',
        chatMode: 'work_order',
        content: item.instruction,
        ...conversationMeta,
        hopCount: currentCall,
        timestamp: new Date().toISOString(),
      };

      const assignmentId = uid('assign');
      const assignment: TaskAssignment = {
        id: assignmentId,
        taskId,
        assignedBy: centralLead.id,
        targetAiId: target.id,
        targetDepartment: target.department,
        instruction: item.instruction,
        status: 'EXECUTING',
        updatedAt: new Date().toISOString(),
      };

      await this.commit((prev) => ({
        ...prev,
        assignments: [assignment, ...prev.assignments],
        messages: [...prev.messages, handoffMsg],
      }));

      const staffRes = await this.executeSingleAgent({
        performsWork: true,
        taskId,
        agent: target,
        prompt: item.instruction,
        systemInstruction: `당신은 AI 중앙통제실의 [${DEPARTMENTS[target.department].name}] 소속 [${target.rank}] 등급 AI(${target.name})입니다. 중앙 통제 담당자(${centralLead.name})로부터 전달받은 업무를 수행하세요.`,
        userApprovedExecution: params.userApprovedExecution,
        contextMessages: [{ from: centralLead.name, content: plan?.analysis ?? commandText }],
        signal,
      });

      if (staffRes.ok) {
        okCount += 1;
        collectedResults.push({
          agentId: target.id,
          from: target.name,
          content: staffRes.text,
        });
        const respMsg: CommonAIMessage = {
          id: uid('msg'),
          taskId,
          fromId: target.id,
          toId: centralLead.id,
          fromRank: target.rank,
          department: target.department,
          messageType: 'AI_RESPONSE',
          chatMode: 'work_order',
          modelUsed: staffRes.modelUsed ?? undefined,
          content: staffRes.text,
          ...conversationMeta,
          hopCount: currentCall,
          timestamp: new Date().toISOString(),
        };
        await this.commit((prev) => ({
          ...prev,
          assignments: prev.assignments.map((a) =>
            a.id === assignmentId
              ? {
                  ...a,
                  status: 'COMPLETED',
                  resultSummary: staffRes.text.slice(0, 200),
                  updatedAt: new Date().toISOString(),
                }
              : a
          ),
          messages: [...prev.messages, respMsg],
        }));
      } else {
        failCount += 1;
        const status =
          staffRes.errorCode === 'ABORTED'
            ? 'STOPPED'
            : staffRes.errorCode === 'QUOTA_EXHAUSTED'
              ? 'BLOCKED_OFF_DUTY'
              : staffRes.errorCode === 'NOT_CONNECTED' ||
                  staffRes.errorCode === 'CLI_NOT_AVAILABLE'
                ? 'BLOCKED_DISCONNECTED'
                : 'ERROR';
        const blockedMsg: CommonAIMessage = {
          id: uid('msg'),
          taskId,
          fromId: target.id,
          toId: centralLead.id,
          fromRank: target.rank,
          department: target.department,
          messageType: status === 'ERROR' ? 'ERROR' : 'BLOCKED',
          chatMode: 'work_order',
          content: staffRes.blockedReason ?? '실행 불가',
          ...conversationMeta,
          hopCount: currentCall,
          timestamp: new Date().toISOString(),
        };
        await this.commit((prev) => ({
          ...prev,
          assignments: prev.assignments.map((a) =>
            a.id === assignmentId
              ? {
                  ...a,
                  status,
                  reason: staffRes.blockedReason,
                  updatedAt: new Date().toISOString(),
                }
              : a
          ),
          messages: [...prev.messages, blockedMsg],
        }));
      }
    }

    const totalCalls = Math.min(maxHops, 1 + plannedAssignments.length);
    const postStatus = derivePostExecutionTaskStatus({
      aborted: signal.aborted,
      successCount: okCount + (plan?.directSummary ? 1 : 0),
      blockedCount: failCount,
      hasError: false,
    });

    const latestOutputText = collectedResults
      .map((item) => `[${item.from} 결과 보고]\n${item.content}`)
      .join('\n\n');

    const updatedAt = new Date().toISOString();
    const involvedAgents = Array.from(
      new Set([
        centralLead.id,
        ...plannedAssignments.map((p) => p.targetAiId),
        ...collectedResults.map((r) => r.agentId),
      ])
    );

    const awaitsPlanApproval =
      postStatus === 'NEEDS_USER_CONFIRMATION' &&
      detectPlanApprovalRequest(latestOutputText || plan?.directSummary || '');

    // Phase 2 rule: Never auto-complete or auto-archive solely because AI replied
    await this.commit((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              status: awaitsPlanApproval ? 'WORK_CONFIRMATION_REQUESTED' : postStatus,
              confirmationRequest: awaitsPlanApproval
                ? {
                    kind: 'decision' as const,
                    reason: PLAN_APPROVAL_REASON,
                    requestedBy: centralLead.id,
                    requestedAt: updatedAt,
                  }
                : t.confirmationRequest,
              assignedAgentIds: Array.from(
                new Set([...(t.assignedAgentIds ?? []), ...involvedAgents])
              ),
              totalAiCalls: totalCalls,
              finalSummary: awaitsPlanApproval
                ? `업무 확인 요청 — ${PLAN_APPROVAL_REASON}`
                : collectedResults.length > 0
                  ? `중앙 통제(${centralLead.name}) 응답 수신 (수행 ${okCount}건 / 차단 ${failCount}건) — 사용자 확인 필요`
                  : `중앙 통제(${centralLead.name}) 분석 완료 — 실무 대상 ${failCount}건 미연결/차단`,
              latestOutput: latestOutputText || plan?.directSummary || t.latestOutput,
              updatedAt,
            }
          : t
      ),
    }));
  }

  public async updateTaskStatus(
    taskId: string,
    nextStatus: TaskStatus
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.commit((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              status: nextStatus,
              completedAt:
                nextStatus === 'COMPLETED' ? t.completedAt ?? now : t.completedAt,
              updatedAt: now,
            }
          : t
      ),
    }));
  }

  public async addWorkLog(params: {
    taskId: string;
    agentIds?: AIServiceId[];
    receivedInstruction?: string;
    workSummary: string;
    modifiedFiles: string[];
    testVerificationResult: string;
    unresolvedErrors: string;
    handoffNoteForNextAgent: string;
    artifactPath: string;
    sourceVersion?: string;
    workedAt?: string;
  }): Promise<WorkLogEntry | null> {
    const targetTask = this.store.tasks.find((t) => t.id === params.taskId);
    if (!targetTask) return null;

    const now = params.workedAt ?? new Date().toISOString();
    const cleanedFiles = params.modifiedFiles
      .map((f) => f.trim())
      .filter((f) => f.length > 0);
    const cleanedPath = params.artifactPath.trim();
    const cleanedVersion = params.sourceVersion?.trim() || undefined;

    const entry: WorkLogEntry = {
      id: uid('wlog'),
      taskId: targetTask.id,
      taskTitle: targetTask.title ?? deriveTaskTitle(targetTask.commandText),
      agentIds:
        params.agentIds && params.agentIds.length > 0
          ? params.agentIds
          : targetTask.assignedAgentIds && targetTask.assignedAgentIds.length > 0
            ? targetTask.assignedAgentIds
            : targetTask.targetAiId
              ? [targetTask.targetAiId]
              : [targetTask.centralLeadAtCreation],
      workedAt: now,
      receivedInstruction:
        params.receivedInstruction?.trim() || targetTask.commandText,
      workSummary: params.workSummary.trim(),
      modifiedFiles: cleanedFiles,
      testVerificationResult: params.testVerificationResult.trim(),
      unresolvedErrors: params.unresolvedErrors.trim(),
      handoffNoteForNextAgent: params.handoffNoteForNextAgent.trim(),
      artifactPath: cleanedPath,
      sourceVersion: cleanedVersion,
    };

    await this.commit((prev) => {
      const nextWorkLogs = [entry, ...(prev.workLogs ?? [])].slice(0, 400);
      const nextTasks = prev.tasks.map((t) =>
        t.id === targetTask.id
          ? {
              ...t,
              artifactReferences: cleanedPath
                ? Array.from(
                    new Set([...(t.artifactReferences ?? []), cleanedPath])
                  )
                : t.artifactReferences,
              updatedAt: now,
            }
          : t
      );

      // Update codingTeamLock.lastCompletedWorkLogId if this log belongs to the active coding task/agent
      const currentLock = prev.codingTeamLock ?? createDefaultCodingTeamLock();
      const nextCodingLock =
        currentLock.activeTaskId === targetTask.id ||
        (currentLock.activeAgentId &&
          entry.agentIds.includes(currentLock.activeAgentId))
          ? {
              ...currentLock,
              lastCompletedWorkLogId: entry.id,
            }
          : currentLock;

      // If this task is already archived as COMPLETED, update its single grouped archive entry
      const existingArchive = (prev.savedDeliverables ?? []).find(
        (d) => d.taskId === targetTask.id
      );
      const nextSavedDeliverables = existingArchive
        ? mergeSavedDeliverables(prev.savedDeliverables, {
            ...existingArchive,
            workLogs: [entry],
            artifactReferences: cleanedPath ? [cleanedPath] : [],
            updatedAt: now,
          })
        : prev.savedDeliverables;

      return {
        ...prev,
        tasks: nextTasks,
        workLogs: nextWorkLogs,
        codingTeamLock: nextCodingLock,
        savedDeliverables: nextSavedDeliverables,
      };
    });

    return entry;
  }

  public async addHandoffRecord(params: {
    taskId: string;
    fromAgentId: AIServiceId | 'USER';
    toAgentId?: AIServiceId;
    orderedBy?: AIServiceId | 'USER';
    reason?: string;
    workLogId?: string;
    acknowledgedByNextAgent?: boolean;
    stage?: HandoffStage;
    summary: string;
    nextAction: string;
    artifactPath?: string;
    markHandoffWaiting?: boolean;
  }): Promise<HandoffRecord | null> {
    const targetTask = this.store.tasks.find((t) => t.id === params.taskId);
    if (!targetTask) return null;

    // Section 5 & 7: Only 관리자(USER) or 부장(with command authority) can order a handoff
    const orderActor = params.orderedBy ?? 'USER';
    const authorityCheck = checkCommandAuthorityForAssignment({
      actorId: orderActor,
      agents: this.store.agents,
    });
    if (!authorityCheck.allowed) {
      throw new Error(authorityCheck.reason);
    }

    const now = new Date().toISOString();
    const cleanedPath = params.artifactPath?.trim() || undefined;
    const record: HandoffRecord = {
      id: uid('ho'),
      taskId: targetTask.id,
      fromAgentId: params.fromAgentId,
      toAgentId: params.toAgentId,
      orderedBy: orderActor,
      reason: params.reason?.trim() || undefined,
      workLogId: params.workLogId || undefined,
      acknowledgedByNextAgent: Boolean(params.acknowledgedByNextAgent),
      stage:
        params.stage ??
        (params.acknowledgedByNextAgent
          ? 'acknowledged'
          : params.workLogId
            ? 'transferred'
            : 'ordered'),
      summary: params.summary.trim(),
      nextAction: params.nextAction.trim(),
      artifactPath: cleanedPath,
      createdAt: now,
    };

    await this.commit((prev) => {
      const nextHandoffs = [record, ...(prev.handoffRecords ?? [])].slice(0, 400);
      const nextTasks = prev.tasks.map((t) =>
        t.id === targetTask.id
          ? {
              ...t,
              status: params.markHandoffWaiting ? 'HANDOFF_WAITING' : t.status,
              assignedAgentIds: params.toAgentId
                ? Array.from(
                    new Set([...(t.assignedAgentIds ?? []), params.toAgentId])
                  )
                : t.assignedAgentIds,
              artifactReferences: cleanedPath
                ? Array.from(
                    new Set([...(t.artifactReferences ?? []), cleanedPath])
                  )
                : t.artifactReferences,
              updatedAt: now,
            }
          : t
      );

      // Update coding team sequential lock when handing off from a coding team member
      const currentLock = prev.codingTeamLock ?? createDefaultCodingTeamLock();
      const fromIsCoding =
        params.fromAgentId !== 'USER' &&
        prev.agents.find((a) => a.id === params.fromAgentId)?.department ===
          'development';
      const nextCodingLock = fromIsCoding
        ? {
            ...currentLock,
            activeAgentId:
              params.acknowledgedByNextAgent && params.toAgentId
                ? params.toAgentId
                : null,
            activeTaskId: targetTask.id,
            lockedAt:
              params.acknowledgedByNextAgent && params.toAgentId ? now : null,
            lastHandedOffBy: params.fromAgentId as AIServiceId,
            lastCompletedWorkLogId:
              params.workLogId ?? currentLock.lastCompletedWorkLogId,
            waitingAgentIds:
              params.acknowledgedByNextAgent && params.toAgentId
                ? prev.agents
                    .filter(
                      (a) =>
                        a.department === 'development' &&
                        a.id !== params.toAgentId
                    )
                    .map((a) => a.id)
                : [],
          }
        : currentLock;

      const existingArchive = (prev.savedDeliverables ?? []).find(
        (d) => d.taskId === targetTask.id
      );
      const nextSavedDeliverables = existingArchive
        ? mergeSavedDeliverables(prev.savedDeliverables, {
            ...existingArchive,
            handoffRecords: [record],
            artifactReferences: cleanedPath ? [cleanedPath] : [],
            updatedAt: now,
          })
        : prev.savedDeliverables;

      return {
        ...prev,
        tasks: nextTasks,
        handoffRecords: nextHandoffs,
        codingTeamLock: nextCodingLock,
        savedDeliverables: nextSavedDeliverables,
      };
    });

    return record;
  }

  /**
   * Explicitly confirms task completion and saves/updates ONE grouped deliverable
   * record per taskId containing final output, report, work logs, handoff records,
   * and artifact reference paths.
   */
  public async completeAndArchiveTask(params: {
    taskId: string;
    finalReport?: string;
    artifactReferences?: string[];
    workLog?: {
      workSummary: string;
      modifiedFiles: string[];
      testVerificationResult: string;
      unresolvedErrors: string;
      handoffNoteForNextAgent: string;
      artifactPath: string;
    };
  }): Promise<SavedDeliverable | null> {
    const targetTask = this.store.tasks.find((t) => t.id === params.taskId);
    if (!targetTask) return null;

    const now = new Date().toISOString();
    const taskTitle = targetTask.title ?? deriveTaskTitle(targetTask.commandText);
    const taskAgentIds: AIServiceId[] =
      targetTask.assignedAgentIds && targetTask.assignedAgentIds.length > 0
        ? targetTask.assignedAgentIds
        : targetTask.targetAiId
          ? [targetTask.targetAiId]
          : [targetTask.centralLeadAtCreation];

    const reportText = (
      params.finalReport ??
      targetTask.finalReport ??
      targetTask.latestOutput ??
      targetTask.finalSummary
    ).trim();

    let createdWorkLog: WorkLogEntry | null = null;
    if (params.workLog) {
      const wl = params.workLog;
      const hasAnyContent =
        wl.workSummary.trim().length > 0 ||
        wl.modifiedFiles.some((f) => f.trim().length > 0) ||
        wl.testVerificationResult.trim().length > 0 ||
        wl.unresolvedErrors.trim().length > 0 ||
        wl.handoffNoteForNextAgent.trim().length > 0 ||
        wl.artifactPath.trim().length > 0;
      if (hasAnyContent) {
        createdWorkLog = {
          id: uid('wlog'),
          taskId: targetTask.id,
          taskTitle,
          agentIds: taskAgentIds,
          workedAt: now,
          workSummary: wl.workSummary.trim(),
          modifiedFiles: wl.modifiedFiles
            .map((f) => f.trim())
            .filter((f) => f.length > 0),
          testVerificationResult: wl.testVerificationResult.trim(),
          unresolvedErrors: wl.unresolvedErrors.trim(),
          handoffNoteForNextAgent: wl.handoffNoteForNextAgent.trim(),
          artifactPath: wl.artifactPath.trim(),
        };
      }
    }

    const canArchive = shouldArchiveDeliverable({
      chatMode: targetTask.chatMode ?? 'work_order',
      taskStatus: 'COMPLETED',
      isIntermediate: false,
      finalOutputText: reportText || createdWorkLog?.workSummary || '',
      explicitCompletionConfirmed: true,
    });

    const combinedRefs = Array.from(
      new Set([
        ...(targetTask.artifactReferences ?? []),
        ...(params.artifactReferences ?? []),
        ...(createdWorkLog?.artifactPath ? [createdWorkLog.artifactPath] : []),
      ])
    )
      .map((r) => r.trim())
      .filter((r) => r.length > 0);

    const existingWorkLogsForTask = (this.store.workLogs ?? []).filter(
      (w) => w.taskId === targetTask.id
    );
    const allWorkLogsForTask = createdWorkLog
      ? [createdWorkLog, ...existingWorkLogsForTask]
      : existingWorkLogsForTask;
    const allHandoffsForTask = (this.store.handoffRecords ?? []).filter(
      (h) => h.taskId === targetTask.id
    );

    const deliverable: SavedDeliverable | null = canArchive
      ? {
          id: uid('deliverable'),
          taskId: targetTask.id,
          title: taskTitle,
          content: reportText || createdWorkLog?.workSummary || '',
          finalReport: reportText || undefined,
          kind: 'final_report',
          agentIds: taskAgentIds,
          workLogs: allWorkLogsForTask,
          handoffRecords: allHandoffsForTask,
          artifactReferences: combinedRefs,
          savedAt: now,
          updatedAt: now,
          signedBy: '관리자',
          signedAt: now,
        }
      : null;

    await this.commit((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === targetTask.id
          ? {
              ...t,
              status: 'COMPLETED',
              finalReport: reportText || t.finalReport,
              finalSummary: reportText
                ? `완료 확정 — ${reportText.slice(0, 120)}`
                : '업무 완료 확정',
              artifactReferences: combinedRefs,
              completedAt: t.completedAt ?? now,
              signedBy: '관리자',
              signedAt: t.signedAt ?? now,
              updatedAt: now,
            }
          : t
      ),
      workLogs: createdWorkLog
        ? [createdWorkLog, ...(prev.workLogs ?? [])].slice(0, 400)
        : prev.workLogs,
      savedDeliverables: deliverable
        ? mergeSavedDeliverables(prev.savedDeliverables, deliverable)
        : prev.savedDeliverables,
    }));

    return (
      this.store.savedDeliverables?.find((d) => d.taskId === targetTask.id) ??
      deliverable
    );
  }

  public async verifyInterAiHandoff(params: {
    fromAiId: AIServiceId;
    toAiId: AIServiceId;
    messageText: string;
    userApprovedExecution: boolean;
  }): Promise<void> {
    if (this.abortController) {
      throw new Error('진행 중인 작업이 완료되거나 중지된 후 실행하세요.');
    }

    const controller = new AbortController();
    this.abortController = controller;
    const signal = controller.signal;
    const taskId = uid('handoff');
    const now = new Date().toISOString();

    const fromAgent = this.store.agents.find((a) => a.id === params.fromAiId)!;
    const toAgent = this.store.agents.find((a) => a.id === params.toAiId)!;

    const handoffTask: TaskRecord = {
      id: taskId,
      commandText: `[AI 간 메시지 전달 검증] ${fromAgent.name} -> ${toAgent.name}: ${params.messageText}`,
      targetMode: 'individual',
      targetAiId: toAgent.id,
      centralLeadAtCreation: fromAgent.id,
      status: 'IN_PROGRESS',
      finalSummary: 'AI 간 전달 검증 진행 중...',
      totalAiCalls: 0,
      maxHops: 2,
      createdAt: now,
      updatedAt: now,
    };

    await this.commit((prev) => ({
      ...prev,
      tasks: [handoffTask, ...prev.tasks].slice(0, 100),
    }));

    try {
      // Hop 1: Source AI prepares standardized CommonAIMessage content
      const hop1 = await this.executeSingleAgent({
        taskId,
        agent: fromAgent,
        prompt: `다음 내용을 수신 AI(${toAgent.name}, ${DEPARTMENTS[toAgent.department].name} ${toAgent.rank})에게 전달할 실무 인계 메시지로 3문장 이내 요약 작성하세요:\n${params.messageText}`,
        systemInstruction: `당신은 ${fromAgent.name}(${fromAgent.rank})입니다. 다른 AI 부서원에게 전달할 간결한 인계 메시지를 작성합니다.`,
        userApprovedExecution: params.userApprovedExecution,
        signal,
      });

      const payloadContent = hop1.ok ? hop1.text : params.messageText;
      const handoffMsg: CommonAIMessage = {
        id: uid('msg'),
        taskId,
        fromId: fromAgent.id,
        toId: toAgent.id,
        fromRank: fromAgent.rank,
        department: fromAgent.department,
        messageType: hop1.ok ? 'INTER_AI_HANDOFF' : 'BLOCKED',
        content: hop1.ok
          ? payloadContent
          : `송신 AI(${fromAgent.name}) 호출 실패로 원본 메시지 직접 전달 시도: ${hop1.blockedReason}`,
        hopCount: 1,
        timestamp: new Date().toISOString(),
      };
      await this.commit((prev) => ({
        ...prev,
        messages: [...prev.messages, handoffMsg],
      }));

      // Hop 2: Destination AI receives CommonAIMessage
      const hop2 = await this.executeSingleAgent({
        taskId,
        agent: toAgent,
        prompt: `송신 AI(${fromAgent.name})로부터 전달받은 인계 메시지입니다. 수신 확인 및 검토 의견을 응답하세요:\n${payloadContent}`,
        systemInstruction: `당신은 ${toAgent.name}(${DEPARTMENTS[toAgent.department].name} ${toAgent.rank})입니다.`,
        userApprovedExecution: params.userApprovedExecution,
        contextMessages: [{ from: fromAgent.name, content: payloadContent }],
        signal,
      });

      const replyMsg: CommonAIMessage = {
        id: uid('msg'),
        taskId,
        fromId: toAgent.id,
        toId: fromAgent.id,
        fromRank: toAgent.rank,
        department: toAgent.department,
        messageType: hop2.ok ? 'AI_RESPONSE' : 'BLOCKED',
        content: hop2.ok ? hop2.text : hop2.blockedReason ?? '수신 AI 미연결/실행 불가',
        hopCount: 2,
        timestamp: new Date().toISOString(),
      };

      const finalStatus =
        hop1.ok && hop2.ok ? 'COMPLETED' : hop1.ok || hop2.ok ? 'PARTIAL' : 'BLOCKED';

      await this.commit((prev) => ({
        ...prev,
        messages: [...prev.messages, replyMsg],
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                status: finalStatus,
                totalAiCalls: (hop1.ok ? 1 : 0) + (hop2.ok ? 1 : 0),
                finalSummary: `송신(${fromAgent.name}): ${hop1.ok ? '성공' : '불가'} / 수신(${toAgent.name}): ${hop2.ok ? '성공' : '불가'}`,
                updatedAt: new Date().toISOString(),
              }
            : t
        ),
      }));
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  public async updatePipelineConfigs(
    next: PipelineConfigMap
  ): Promise<PipelineConfigMap> {
    const hydrated = hydratePipelineConfigs(next);
    await this.commitStrict((prev) => ({
      ...prev,
      pipelineConfigs: hydrated,
    }));
    return hydrated;
  }

  public async updateCodingWorkspacePolicy(
    next: CodingWorkspacePolicy
  ): Promise<CodingWorkspacePolicy> {
    const hydrated = hydrateCodingWorkspacePolicy(next);
    await this.commitStrict((prev) => ({
      ...prev,
      codingWorkspacePolicy: hydrated,
    }));
    return hydrated;
  }

  /**
   * 관리자가 직접 업무 지시서를 작성해 예약(대기) 상태로 등록합니다.
   * 실행 버튼을 누르기 전까지 실행되지 않습니다.
   */
  public async createManualTask(params: {
    title: string;
    workerItems: Array<{ agentId: AIServiceId; instruction: string; model?: string }>;
    priority?: TaskRecord['priority'];
    attachments?: ChatAttachment[];
    project?: TaskProject;
    pipelineExecution?: TaskPipelineExecution;
  }): Promise<TaskRecord> {
    const now = new Date().toISOString();
    const cleanTitle = params.title.trim() || '제목 없는 업무 지시서';
    const items = params.workerItems
      .filter((w) => w.instruction.trim().length > 0)
      .map((w) => ({
        agentId: w.agentId,
        instruction: w.instruction.trim(),
        model: w.model?.trim() || undefined,
        status: 'WAITING' as const,
        updatedAt: now,
      }));
    const centralLead =
      this.store.agents.find((a) => a.isCentralLead) ?? this.store.agents[0];
    const summaryText =
      items.length === 1
        ? items[0].instruction
        : items
            .map((w, i) => {
              const name =
                this.store.agents.find((a) => a.id === w.agentId)?.name ??
                w.agentId;
              return `${i + 1}. [${name}] ${w.instruction}`;
            })
            .join('\n');

    const task: TaskRecord = {
      id: uid('task'),
      title: cleanTitle,
      priority: params.priority,
      project: params.project,
      commandText: summaryText || cleanTitle,
      targetMode: items.length === 1 ? 'individual' : 'broadcast_all',
      targetAiId: items[0]?.agentId,
      assignedAgentIds: Array.from(new Set(items.map((w) => w.agentId))),
      workerItems: items,
      pipelineExecution: params.pipelineExecution,
      chatMode: 'work_order',
      centralLeadAtCreation: centralLead.id,
      status: 'QUEUED',
      finalSummary: '실행 대기 중 (예약됨)',
      totalAiCalls: 0,
      maxHops: Math.max(1, items.length),
      attachments:
        params.attachments && params.attachments.length > 0
          ? params.attachments
          : undefined,
      createdAt: now,
      updatedAt: now,
    };

    await this.commit((prev) => ({
      ...prev,
      tasks: [task, ...prev.tasks],
    }));

    return task;
  }

  private validateTaskAttachments(
    attachments: ReadonlyArray<ChatAttachment>
  ): { ok: true; valid: ChatAttachment[] } | { ok: false; error: string } {
    const valid: ChatAttachment[] = [];
    for (const att of attachments) {
      const hasText = typeof att.textContent === 'string' && att.textContent.trim().length > 0;
      const hasImage = typeof att.dataUrl === 'string' && att.dataUrl.startsWith('data:');
      if (!hasText && !hasImage) {
        return {
          ok: false,
          error: `첨부파일 '${att.name}'의 실제 내용을 읽지 못했습니다. 파일명이나 경로만으로는 첨부를 완료할 수 없습니다.`,
        };
      }
      valid.push(att);
    }
    return { ok: true, valid };
  }

  private detectWorkConfirmationRequest(text: string): {
    isConfirmation: boolean;
    kind: 'clarification' | 'attachment' | 'revision' | 'permission' | 'decision';
    reason: string;
  } {
    return detectWorkConfirmationRequest(text);
  }

  /**
   * 기존 업무에 첨부파일(실제 내용 포함)과 추가 설명/수정 지시를 연결한다.
   * 첨부파일 전달만으로 업무를 완료 처리하지 않는다.
   */
  public async attachFilesToTask(params: {
    taskId: string;
    attachments: ChatAttachment[];
    note?: string;
  }): Promise<{ ok: boolean; error?: string; task?: TaskRecord }> {
    const task = this.store.tasks.find((t) => t.id === params.taskId);
    if (!task) {
      return { ok: false, error: '대상 업무를 찾을 수 없습니다.' };
    }
    const validation = this.validateTaskAttachments(params.attachments);
    if (!validation.ok) {
      return { ok: false, error: validation.error };
    }
    const now = new Date().toISOString();
    const existing = task.attachments ?? [];
    const existingIds = new Set(existing.map((a) => a.id));
    const mergedAttachments = [
      ...existing,
      ...validation.valid.filter((a) => !existingIds.has(a.id)),
    ];
    const trimmedNote = params.note?.trim();
    const nextNotes = trimmedNote
      ? [
          ...(task.followUpNotes ?? []),
          {
            id: uid('note'),
            content: `[첨부파일 전달: ${validation.valid.map((a) => a.name).join(', ')}]\n${trimmedNote}`,
            createdAt: now,
          },
        ]
      : task.followUpNotes;

    await this.commit((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === params.taskId
          ? {
              ...t,
              attachments: mergedAttachments,
              followUpNotes: nextNotes,
              updatedAt: now,
            }
          : t
      ),
    }));

    const updated = this.store.tasks.find((t) => t.id === params.taskId);
    return { ok: true, task: updated };
  }

  /**
   * 업무 확인 요청에 대한 사용자 응답(추가 설명, 수정 지시, 첨부파일, 권한 승인 여부)을 기록한다.
   * 사용자 응답 및 첨부파일 전달만으로 업무를 완료 처리하지 않는다.
   */
  public async submitWorkConfirmationResponse(params: {
    taskId: string;
    note?: string;
    attachments?: ChatAttachment[];
    permissionGranted?: boolean;
    resumeAfter?: boolean;
    nextAgentId?: AIServiceId;
  }): Promise<{ ok: boolean; error?: string; task?: TaskRecord }> {
    const task = this.store.tasks.find((t) => t.id === params.taskId);
    if (!task) {
      return { ok: false, error: '대상 업무를 찾을 수 없습니다.' };
    }
    if (params.attachments && params.attachments.length > 0) {
      const attachRes = await this.attachFilesToTask({
        taskId: params.taskId,
        attachments: params.attachments,
      });
      if (!attachRes.ok) {
        return attachRes;
      }
    }

    const now = new Date().toISOString();
    const trimmedNote = params.note?.trim() ?? '';
    const permissionLabel =
      params.permissionGranted === true
        ? '권한 승인됨'
        : params.permissionGranted === false
          ? '권한 거절됨'
          : undefined;
    const combinedNote = [
      permissionLabel ? `[업무 확인 응답 · ${permissionLabel}]` : '[업무 확인 응답]',
      trimmedNote,
    ]
      .filter(Boolean)
      .join('\n');

    await this.commit((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === params.taskId
          ? {
              ...t,
              followUpNotes: combinedNote
                ? [
                    ...(t.followUpNotes ?? []),
                    { id: uid('note'), content: combinedNote, createdAt: now },
                  ]
                : t.followUpNotes,
              confirmationRequest: t.confirmationRequest
                ? {
                    ...t.confirmationRequest,
                    resolvedAt: now,
                    userResponse: trimmedNote || undefined,
                    permissionGranted: params.permissionGranted,
                  }
                : undefined,
              permissionGranted: params.permissionGranted ?? t.permissionGranted,
              updatedAt: now,
            }
          : t
      ),
    }));

    if (params.resumeAfter) {
      return this.restartTask({
        taskId: params.taskId,
        nextAgentId: params.nextAgentId,
        additionalInstruction: trimmedNote || undefined,
        userApprovedExecution: params.permissionGranted ?? true,
      });
    }

    const updated = this.store.tasks.find((t) => t.id === params.taskId);
    return { ok: true, task: updated };
  }

  /**
   * 독립 검수 담당자 선정 규칙:
   * - 1순위: GPT (단, 최초 작업 담당자이거나 미연결/오류/한도 소진이면 제외)
   * - 최초 작업 담당자의 자기 검수 금지
   * - 개발 업무 검수는 실제 코드 접근·검증 가능한 AI만 허용 (Gemini 계열 제외)
   * - Gemini는 Google 서비스 및 검색·자료 조사 업무에 한해 검수 참여
   */
  public selectIndependentReviewer(task: TaskRecord):
    | {
        ok: true;
        reviewer: AIAgentConfig;
        originalAssigneeId: AIServiceId;
        reason: string;
        changedFromDefault: boolean;
      }
    | { ok: false; error: string } {
    const originalAssigneeId: AIServiceId =
      task.assignedAgentIds?.[0] ?? task.targetAiId ?? task.centralLeadAtCreation;
    const combinedText = `${task.title ?? ''}\n${task.commandText}`;
    const isGoogleOrSearch =
      /구글|google|gmail|캘린더|드라이브|스프레드시트|슬라이드|검색|자료\s*조사|리서치|research/i.test(
        combinedText
      ) &&
      !/코드|코딩|개발|구현|버그|디버그|빌드|테스트|리팩터|컴포넌트|커밋|워크플로|\.(ts|tsx|js|py|json)\b/i.test(
        combinedText
      );

    const candidateOrder: AIServiceId[] = isGoogleOrSearch
      ? ['gpt', 'gemini_work', 'gemini', 'claude', 'antigravity']
      : ['gpt', 'claude', 'antigravity'];

    const isAgentAvailable = (agent: AIAgentConfig | undefined): agent is AIAgentConfig => {
      if (!agent) return false;
      if (agent.id === originalAssigneeId) return false;
      if (agent.connectionStatus !== '연결됨') return false;
      if (agent.workStatus === '오류' || agent.workStatus === '퇴근' || agent.workStatus === '미연결') {
        return false;
      }
      if (agent.probe?.quota?.isExhausted) return false;
      return true;
    };

    const gptAgent = this.store.agents.find((a) => a.id === 'gpt');
    let gptSkipReason = '';
    if (originalAssigneeId === 'gpt') {
      gptSkipReason = 'GPT가 최초 작업 담당자이므로 자기 검수를 방지하기 위해';
    } else if (!gptAgent || gptAgent.connectionStatus !== '연결됨') {
      gptSkipReason = 'GPT가 미연결/연결 오류 상태이므로';
    } else if (gptAgent.probe?.quota?.isExhausted || gptAgent.workStatus === '퇴근') {
      gptSkipReason = 'GPT가 한도 소진/퇴근 상태이므로';
    }

    for (const candidateId of candidateOrder) {
      const agent = this.store.agents.find((a) => a.id === candidateId);
      if (isAgentAvailable(agent)) {
        const changedFromDefault = candidateId !== 'gpt';
        const reason = changedFromDefault
          ? `${gptSkipReason || '기본 검수 담당자(GPT)를 사용할 수 없어'} ${agent.name}(${agent.id})로 검수 담당자를 변경했습니다.`
          : '기본 검수 담당자 1순위(GPT)로 배정되었습니다.';
        return {
          ok: true,
          reviewer: agent,
          originalAssigneeId,
          reason,
          changedFromDefault,
        };
      }
    }

    return {
      ok: false,
      error:
        '최초 작업 담당자를 제외하고 현재 검수 권한과 사용 가능 상태를 갖춘 AI가 없습니다.',
    };
  }

  /**
   * 완료 보고서 독립 검수 실행 (읽기 전용 검수 — 소스 코드 임의 수정 금지, 자동 수정 시작 금지)
   */
  public async runIndependentReview(params: {
    taskId: string;
    userApprovedExecution?: boolean;
  }): Promise<{ ok: boolean; review?: TaskIndependentReviewRecord; error?: string }> {
    const task = this.store.tasks.find((t) => t.id === params.taskId);
    if (!task) {
      return { ok: false, error: '검수할 업무를 찾을 수 없습니다.' };
    }

    const selection = this.selectIndependentReviewer(task);
    if (!selection.ok) {
      return { ok: false, error: selection.error };
    }

    const { reviewer, originalAssigneeId, reason, changedFromDefault } = selection;
    const now = new Date().toISOString();
    const reviewId = uid('review');
    const taskLogs = (this.store.workLogs ?? []).filter((w) => w.taskId === task.id);
    const modifiedFiles = Array.from(
      new Set(taskLogs.flatMap((w) => w.modifiedFiles ?? []))
    );
    const commitHashes = taskLogs
      .map((w) => w.gitCommitHash)
      .filter((h): h is string => Boolean(h));
    const testResults = taskLogs
      .map((w) => w.testVerificationResult)
      .filter((r): r is string => Boolean(r));

    const reviewPrompt = [
      `[독립 검수 요청 — 읽기 전용, 소스 코드 임의 수정 금지]`,
      `- 업무명: ${task.title ?? task.commandText}`,
      `- 최초 작업 담당자: ${originalAssigneeId}`,
      `- 검수 담당자: ${reviewer.name} (${reviewer.id})`,
      `- 배정 사유: ${reason}`,
      '',
      '## 1. 원본 업무 지시',
      task.commandText,
      '',
      '## 2. 완료 보고서 / 최근 작업 결과',
      task.finalReport ?? task.latestOutput ?? '(보고서 내용 없음)',
      '',
      '## 3. 실제 수정 파일 · 커밋 · 테스트 결과',
      `- 수정 파일: ${modifiedFiles.length > 0 ? modifiedFiles.join(', ') : '기록 없음'}`,
      `- 커밋 해시: ${commitHashes.length > 0 ? commitHashes.join(', ') : '기록 없음'}`,
      `- 테스트/빌드 결과: ${testResults.length > 0 ? testResults.join(' / ') : '기록 없음'}`,
      '',
      '## 검수 필수 규칙',
      '1. 완료 보고서 내용만 읽고 정상 여부를 판단하지 마세요. 실제 작업 결과와 최초 업무 지시가 일치하는지 확인하세요.',
      '2. 기능 누락, 오류, 기존 기능 훼손, 임의 수정, 스킬 및 업무 규칙 위반 여부를 점검하세요.',
      '3. 검수 과정에서 소스 코드를 임의로 수정하지 마세요.',
      '4. 아래 8개 항목을 빠짐없이 포함한 검수 보고서를 작성하세요:',
      '   - 최초 작업 담당자',
      '   - 검수 담당자',
      '   - 검수 결과 (정상 / 수정 필요)',
      '   - 정상적으로 구현된 항목',
      '   - 누락 및 오류 항목',
      '   - 추가 수정이 필요한 부분',
      '   - 권장 수정 방법',
      '   - 실제 검증하지 못한 항목',
    ].join('\n');

    const controller = new AbortController();
    const res = await this.executeSingleAgent({
      taskId: task.id,
      agent: reviewer,
      prompt: reviewPrompt,
      systemInstruction: `당신은 AI 중앙통제실의 독립 검수 담당자(${reviewer.name})입니다. 소스 코드를 임의로 수정하지 말고, 원본 업무 지시·첨부파일·완료 보고서·수정 코드·커밋·테스트 결과를 객관적으로 검수하여 8개 필수 항목 보고서를 제출하세요.`,
      userApprovedExecution: params.userApprovedExecution ?? true,
      attachments: task.attachments,
      signal: controller.signal,
    });

    const completedAt = new Date().toISOString();
    const reportText = res.ok
      ? res.text
      : `검수 실행 실패: ${res.blockedReason ?? '알 수 없는 오류'}`;
    const needsFollowUp =
      res.ok &&
      /(?:수정\s*필요|누락\s*및\s*오류\s*항목\s*[:：]\s*(?!없음)|추가\s*수정이\s*필요한\s*부분\s*[:：]\s*(?!없음)|권장\s*수정\s*방법\s*[:：]\s*(?!없음)|오류\s*발견|훼손\s*발견)/i.test(
        reportText
      );

    const record: TaskIndependentReviewRecord = {
      id: reviewId,
      taskId: task.id,
      originalAssigneeId,
      reviewerId: reviewer.id,
      reviewerSelectionReason: reason,
      reviewerChangedFromDefault: changedFromDefault,
      status: !res.ok ? 'FAILED' : needsFollowUp ? 'NEEDS_REVISION' : 'PASSED',
      reportText,
      needsFollowUp,
      createdAt: now,
      completedAt,
    };

    const reviewMsg: CommonAIMessage = {
      id: uid('msg'),
      taskId: task.id,
      fromId: reviewer.id,
      toId: 'CENTRAL_ENGINE',
      fromRank: reviewer.rank,
      department: reviewer.department,
      messageType: 'REVIEW',
      chatMode: 'work_order',
      modelUsed: res.modelUsed ?? undefined,
      content: `[독립 검수 보고서 — ${reviewer.name}]\n(${reason})\n\n${reportText}`,
      hopCount: 1,
      timestamp: completedAt,
    };

    await this.commit((prev) => ({
      ...prev,
      messages: [...prev.messages, reviewMsg],
      tasks: prev.tasks.map((t) =>
        t.id === task.id
          ? {
              ...t,
              independentReviews: [...(t.independentReviews ?? []), record],
              updatedAt: completedAt,
            }
          : t
      ),
    }));

    return { ok: res.ok, review: record, error: res.ok ? undefined : reportText };
  }

  /**
   * 검수 결과에 대한 사용자 결정 처리:
   * - PROCEED_FOLLOWUP: 추가 작업 진행 (기존 업무에 연결, 원본 지시·검수 보고서 유지)
   * - MODIFY_REVISION: 수정 내용 변경 후 추가 작업 진행
   * - CLOSE_WITHOUT_FOLLOWUP: 추가 작업 없이 종료 (임의 수정 없음)
   */
  public async resolveIndependentReviewDecision(params: {
    taskId: string;
    reviewId: string;
    decision: 'PROCEED_FOLLOWUP' | 'MODIFY_REVISION' | 'CLOSE_WITHOUT_FOLLOWUP';
    modifiedInstruction?: string;
  }): Promise<{ ok: boolean; error?: string; task?: TaskRecord }> {
    const task = this.store.tasks.find((t) => t.id === params.taskId);
    if (!task) {
      return { ok: false, error: '대상 업무를 찾을 수 없습니다.' };
    }
    const review = (task.independentReviews ?? []).find((r) => r.id === params.reviewId);
    if (!review) {
      return { ok: false, error: '해당 검수 보고서를 찾을 수 없습니다.' };
    }

    const now = new Date().toISOString();
    const note = params.modifiedInstruction?.trim();

    await this.commit((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === params.taskId
          ? {
              ...t,
              independentReviews: (t.independentReviews ?? []).map((r) =>
                r.id === params.reviewId
                  ? {
                      ...r,
                      userDecision: params.decision,
                      userDecisionNote: note,
                      userDecidedAt: now,
                    }
                  : r
              ),
              updatedAt: now,
            }
          : t
      ),
    }));

    if (params.decision === 'CLOSE_WITHOUT_FOLLOWUP') {
      const updated = this.store.tasks.find((t) => t.id === params.taskId);
      return { ok: true, task: updated };
    }

    const followUpInstruction =
      params.decision === 'MODIFY_REVISION' && note
        ? `[독립 검수 후 사용자 수정 지시]\n${note}\n\n[참고 검수 보고서 (${review.reviewerId})]\n${review.reportText}`
        : `[독립 검수 보고서 기반 추가 수정 작업]\n검수 담당자(${review.reviewerId})가 지적한 누락·오류·수정 필요 항목을 반영하세요.\n\n${review.reportText}`;

    return this.restartTask({
      taskId: params.taskId,
      additionalInstruction: followUpInstruction,
      userApprovedExecution: true,
    });
  }

  /**
   * 중단/오류/확인 요청 상태의 업무를 기존 AI 또는 다른 AI로 재시작한다.
   * - 중복 실행 방지
   * - 기존 업무 지시, 첨부파일, 보고서, 완료된 작업 단계(DONE) 유지
   * - 담당 AI 변경 시 인수인계 기록 생성 및 이전 작업 내용 전달
   */
  public async restartTask(params: {
    taskId: string;
    nextAgentId?: AIServiceId;
    additionalInstruction?: string;
    attachments?: ChatAttachment[];
    userApprovedExecution?: boolean;
  }): Promise<{ ok: boolean; queued?: boolean; error?: string; task?: TaskRecord }> {
    const task = this.store.tasks.find((t) => t.id === params.taskId);
    if (!task) {
      return { ok: false, error: '재시작할 업무를 찾을 수 없습니다.' };
    }
    if (
      this.activeManualTaskId === params.taskId ||
      this.taskExecutionQueue.some((item) => item.taskId === params.taskId)
    ) {
      return {
        ok: false,
        error: '이미 실행 중이거나 대기열에 등록된 업무입니다. 중복 실행할 수 없습니다.',
      };
    }

    if (params.attachments && params.attachments.length > 0) {
      const attachRes = await this.attachFilesToTask({
        taskId: params.taskId,
        attachments: params.attachments,
      });
      if (!attachRes.ok) {
        return attachRes;
      }
    }

    const refreshedTask = this.store.tasks.find((t) => t.id === params.taskId)!;
    const now = new Date().toISOString();
    const prevPrimaryAgent =
      refreshedTask.assignedAgentIds?.[0] ?? refreshedTask.targetAiId ?? refreshedTask.centralLeadAtCreation;
    const targetAgentId = params.nextAgentId ?? prevPrimaryAgent;
    const isAgentChanged = Boolean(params.nextAgentId && params.nextAgentId !== prevPrimaryAgent);

    const baseWorkerItems =
      refreshedTask.workerItems && refreshedTask.workerItems.length > 0
        ? refreshedTask.workerItems
        : [
            {
              agentId: targetAgentId,
              instruction: refreshedTask.commandText,
              status: 'WAITING' as const,
            },
          ];

    const updatedWorkerItems = baseWorkerItems.map((w) => {
      if (w.status === 'DONE') {
        return w; // 이미 완료된 작업은 반복하지 않음
      }
      return {
        ...w,
        agentId: isAgentChanged ? targetAgentId : w.agentId,
        status: 'WAITING' as const,
        updatedAt: now,
      };
    });

    // 모든 workerItem이 이미 DONE인데 재시작 요청(추가 지시/수정 등)이 들어온 경우 새 항목 1건 추가
    const hasPendingWork = updatedWorkerItems.some((w) => w.status !== 'DONE');
    const finalWorkerItems = hasPendingWork
      ? updatedWorkerItems
      : [
          ...updatedWorkerItems,
          {
            agentId: targetAgentId,
            instruction:
              params.additionalInstruction?.trim() ||
              `이전 작업 결과를 확인하고 미완료/추가 요청 사항을 이어서 처리하세요.`,
            status: 'WAITING' as const,
            updatedAt: now,
          },
        ];

    const handoffRecord: HandoffRecord | null = isAgentChanged
      ? {
          id: uid('handoff'),
          taskId: params.taskId,
          fromAgentId: prevPrimaryAgent,
          toAgentId: targetAgentId,
          orderedBy: 'USER',
          reason: '업무 재시작 및 담당 AI 변경',
          summary: `${prevPrimaryAgent} → ${targetAgentId} 업무 재시작 인계 (기존 지시, 첨부파일, 이전 보고서 포함)`,
          nextAction: '완료된 작업은 유지하고 미완료 작업부터 이어서 수행',
          createdAt: now,
        }
      : null;

    const trimmedExtra = params.additionalInstruction?.trim();
    const nextNotes = trimmedExtra
      ? [
          ...(refreshedTask.followUpNotes ?? []),
          {
            id: uid('note'),
            content: `[재시작 추가 지시]\n${trimmedExtra}`,
            createdAt: now,
          },
        ]
      : refreshedTask.followUpNotes;

    await this.commit((prev) => ({
      ...prev,
      handoffRecords: handoffRecord
        ? [...(prev.handoffRecords ?? []), handoffRecord]
        : prev.handoffRecords,
      tasks: prev.tasks.map((t) =>
        t.id === params.taskId
          ? {
              ...t,
              targetAiId: targetAgentId,
              assignedAgentIds: Array.from(
                new Set([...(t.assignedAgentIds ?? []), targetAgentId])
              ),
              workerItems: finalWorkerItems,
              followUpNotes: nextNotes,
              isPaused: false,
              isLocked: false,
              restartCount: (t.restartCount ?? 0) + 1,
              lastRestartedAt: now,
              lastErrorCode: undefined,
              lastErrorMessage: undefined,
              finalSummary: isAgentChanged
                ? `${targetAgentId}로 담당 AI 변경 후 업무 재시작 준비 중...`
                : '업무 재시작 준비 중...',
              updatedAt: now,
            }
          : t
      ),
    }));

    const enqueueRes = await this.enqueueAndExecuteTask(
      params.taskId,
      params.userApprovedExecution ?? true
    );
    const updatedTask = this.store.tasks.find((t) => t.id === params.taskId);
    return { ok: true, queued: enqueueRes.queued, task: updatedTask };
  }

  /**
   * 업무 지시서를 순차 실행 큐에 등록합니다.
   * 이미 다른 지시서가 실행 중이면 대기(PENDING) 상태로 쌓이고, 위 지시서가 끝나면 자동 실행됩니다.
   */
  public async enqueueAndExecuteTask(
    taskId: string,
    userApprovedExecution: boolean
  ): Promise<{ queued: boolean }> {
    if (this.activeManualTaskId === taskId) {
      return { queued: true };
    }
    const alreadyQueued = this.taskExecutionQueue.some(
      (item) => item.taskId === taskId
    );
    if (!alreadyQueued) {
      this.taskExecutionQueue.push({ taskId, userApprovedExecution });
    }

    if (this.isProcessingTaskQueue) {
      await this.commit((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                status: 'QUEUED' as const,
                finalSummary: '이전 업무 지시서 완료 대기 중',
                updatedAt: new Date().toISOString(),
              }
            : t
        ),
      }));
      return { queued: true };
    }

    void this.processTaskQueue();
    return { queued: false };
  }

  private async processTaskQueue(): Promise<void> {
    if (this.isProcessingTaskQueue) return;
    this.isProcessingTaskQueue = true;
    try {
      while (this.taskExecutionQueue.length > 0) {
        const next = await this.takeReadyTask();
        if (!next) break;
        await this.runSingleManualTask(next.taskId, next.userApprovedExecution);
      }
    } finally {
      this.isProcessingTaskQueue = false;
    }
  }

  /** 답 없는 개발 기획이 있으면 다음 개발 업무는 1시간 뒤로 미루고, 다른 업무를 먼저 합니다. */
  private async takeReadyTask(): Promise<{ taskId: string; userApprovedExecution: boolean } | undefined> {
    if (this.planWaitTimer) clearTimeout(this.planWaitTimer);
    this.planWaitTimer = null;
    const now = Date.now();
    const waits = this.taskExecutionQueue.map((item) => {
      const task = this.store.tasks.find((t) => t.id === item.taskId);
      return task ? planWaitMs(task, this.store.tasks, now) : 0;
    });
    const ready = this.taskExecutionQueue.filter((_, i) => waits[i] === 0);
    const next = takeNextByPriority(ready, this.store.tasks);
    if (next) {
      this.taskExecutionQueue.splice(this.taskExecutionQueue.indexOf(next), 1);
      return next;
    }
    if (waits.length === 0) return undefined;
    const held = new Set(this.taskExecutionQueue.map((item) => item.taskId));
    await this.commit((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        held.has(t.id)
          ? { ...t, status: 'QUEUED' as const, finalSummary: '답을 기다리는 개발 기획이 있어 잠시 대기 중 (최대 1시간)' }
          : t
      ),
    }));
    this.planWaitTimer = setTimeout(() => void this.processTaskQueue(), Math.min(...waits));
    (this.planWaitTimer as { unref?: () => void }).unref?.();
    return undefined;
  }

  private async runPipelineTask(
    task: TaskRecord,
    userApprovedExecution: boolean
  ): Promise<void> {
    const rawPipeline = task.pipelineExecution;
    if (!rawPipeline || rawPipeline.stages.length === 0) return;
    const pipeline = normalizeTaskPipelineExecution(rawPipeline);

    const taskId = task.id;
    this.activeManualTaskId = taskId;
    const controller = new AbortController();
    this.abortController = controller;
    const signal = controller.signal;

    await this.commit((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              status: 'IN_PROGRESS',
              finalSummary: `${pipeline.trackId === 'coding' ? '개발팀' : '일반팀'} 파이프라인 실행 중...`,
              updatedAt: new Date().toISOString(),
            }
          : t
      ),
    }));

    const collectedOutputs: string[] = [];
    const executedAgentIds: AIServiceId[] = [];
    let lastSuccessfulAgentId: AIServiceId | null = null;
    let successCount = 0;
    let failCount = 0;
    let quotaExhausted = false;
    let latestWorkspaceDiff = '';
    let confirmationDetected: {
      kind: 'clarification' | 'attachment' | 'revision' | 'permission' | 'decision';
      reason: string;
      requestedBy?: AIServiceId;
    } | null = null;
    let lastErrorCode: string | undefined;
    let lastErrorMessage: string | undefined;
    let tosuniResult = '';

    const runTosuniModuleBlock = async (params: {
      block: NonNullable<TaskRecord['pipelineExecution']>['stages'][number]['blocks'][number];
    }): Promise<boolean> => {
      if (signal.aborted || quotaExhausted || confirmationDetected || failCount > 0) {
        return false;
      }
      const orderTag = params.block.orderNumber ? `${params.block.orderNumber}번 · ` : '';

      const project = normalizeTaskProject(task.project, `${task.title ?? ''}\n${task.commandText}`);
      if (
        pipeline.trackId === 'coding' &&
        project &&
        project !== 'etc' &&
        lastSuccessfulAgentId
      ) {
        executedAgentIds.push('tosuni');
        const stageOutcome = await this.runTosuniReviewStage({
          taskId,
          task,
          project,
          assigneeId: lastSuccessfulAgentId,
          collectedOutputs,
          userApprovedExecution,
          signal,
        });
        tosuniResult = stageOutcome.tosuniResult;
        if (stageOutcome.quotaExhausted) quotaExhausted = true;
        if (stageOutcome.confirmationDetected) confirmationDetected = stageOutcome.confirmationDetected;
        if (stageOutcome.failed) {
          failCount += 1;
          lastErrorCode = stageOutcome.errorCode;
          lastErrorMessage = stageOutcome.errorMessage;
          return false;
        }
        return true;
      }

      const tosuniAgent = this.store.agents.find((a) => a.id === 'tosuni');
      if (!tosuniAgent || tosuniAgent.connectionStatus !== '연결됨') {
        return true;
      }

      executedAgentIds.push('tosuni');
      const roleNote = params.block.rolePrompt
        ? `\n\n[추가 검수 지침]\n${params.block.rolePrompt}`
        : '';
      const summaryRes = await this.executeSingleAgent({
        taskId,
        agent: tosuniAgent,
        prompt: `[업무 지시서: ${task.title ?? task.commandText}]\n${task.commandText}\n\n[앞 단계 AI 작업 결과 목록]\n${collectedOutputs.join('\n\n---\n\n')}${roleNote}\n\n위 결과들을 검수하고 중복 없이 핵심만 사용자에게 보고하기 좋게 종합 정리해 주세요.`,
        systemInstruction:
          '당신은 중앙통제실의 검수 및 보고 정리 담당 토순이입니다. 앞 단계 AI들의 응답을 검수·요약하여 사용자에게 깔끔한 최종 보고서를 작성하세요.',
        userApprovedExecution,
        modelOverride: params.block.model,
        signal,
      });

      if (summaryRes.ok && summaryRes.text.trim()) {
        tosuniResult = '토순이 종합 완료';
        collectedOutputs.unshift(`[${orderTag}토순이 종합 보고]\n${summaryRes.text.trim()}`);
        if (successCount === 0) {
          successCount += 1;
          lastSuccessfulAgentId = 'tosuni';
        }
        return true;
      }
      return true;
    };

    const runBlock = async (params: {
      agent: AIAgentConfig;
      block: NonNullable<TaskRecord['pipelineExecution']>['stages'][number]['blocks'][number];
      stageIndex: number;
      totalStages: number;
      stageMode: NonNullable<TaskRecord['pipelineExecution']>['stages'][number]['mode'];
      diffSnapshot: string;
    }) => {
      const liveTask = this.store.tasks.find((t) => t.id === taskId) ?? task;
      const followUpSection =
        liveTask.followUpNotes && liveTask.followUpNotes.length > 0
          ? `[추가 설명 · 수정 지시 기록]\n${liveTask.followUpNotes
              .map((n, nIdx) => `${nIdx + 1}. ${n.content}`)
              .join('\n')}`
          : undefined;
      const previousReportSection =
        liveTask.finalReport && (liveTask.restartCount ?? 0) > 0
          ? `[이전 작업 보고서 및 진행 상황 (완료된 작업은 반복하지 마세요)]\n${liveTask.finalReport}`
          : undefined;

      const prompt = buildPipelineHandoffPrompt({
        taskTitle: liveTask.title ?? liveTask.commandText,
        baseInstruction: liveTask.commandText,
        block: params.block,
        stageIndex: params.stageIndex,
        totalStages: params.totalStages,
        stageMode: params.stageMode,
        priorOutputs: collectedOutputs,
        workspaceDiffSummary: params.diffSnapshot,
        followUpSection,
        previousReportSection,
      });

      const res = await this.executeSingleAgent({
        performsWork: true,
        taskId,
        agent: params.agent,
        prompt,
        systemInstruction: `당신은 AI 중앙통제실의 [${DEPARTMENTS[params.agent.department].name}] 소속 [${params.agent.rank}] 등급 AI(${params.agent.name})입니다. 파이프라인 ${params.stageIndex + 1}/${params.totalStages}단계 담당 조각으로서 맡은 역할을 정확히 수행하고 결과를 보고하세요. 추가 설명, 첨부파일, 권한 허락 또는 사용자 판단이 필요하면 임의로 완료 보고하지 말고 명확히 요청하세요.${pipeline.trackId === 'coding' && liveTask.project ? `\n${COMMIT_HOLD_RULE}` : ''}`,
        userApprovedExecution,
        modelOverride: params.block.model,
        attachments: liveTask.attachments,
        signal,
      });

      const doneAt = new Date().toISOString();
      const itemOutput = res.ok ? res.text : res.blockedReason ?? '실행 불가';

      const msg: CommonAIMessage = {
        id: uid('msg'),
        taskId,
        fromId: params.agent.id,
        toId: 'CENTRAL_ENGINE',
        fromRank: params.agent.rank,
        department: params.agent.department,
        messageType: res.ok ? 'AI_RESPONSE' : 'BLOCKED',
        chatMode: 'work_order',
        modelUsed: res.modelUsed ?? undefined,
        content: itemOutput,
        hopCount: params.stageIndex + 1,
        timestamp: doneAt,
      };

      await this.commit((prev) => ({
        ...prev,
        messages: [...prev.messages, msg],
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                totalAiCalls: (t.totalAiCalls ?? 0) + 1,
                latestOutput: itemOutput,
                updatedAt: doneAt,
              }
            : t
        ),
      }));

      return { res, itemOutput };
    };

    try {
      const stages = pipeline.stages;
      for (let sIdx = 0; sIdx < stages.length; sIdx += 1) {
        if (signal.aborted || confirmationDetected) break;
        const stage = stages[sIdx];

        await this.commit((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  finalSummary: `${stage.label || `${sIdx + 1}단계`} 진행 중 (${sIdx + 1}/${stages.length})`,
                  updatedAt: new Date().toISOString(),
                }
              : t
          ),
        }));

        if (stage.mode === 'parallel_group' && stage.blocks.length > 1) {
          const runnable = stage.blocks
            .map((b) => ({
              block: b,
              agent: this.store.agents.find((a) => a.id === b.agentId),
            }))
            .filter(
              (entry): entry is { block: typeof entry.block; agent: AIAgentConfig } =>
                Boolean(entry.agent)
            );

          const results = await Promise.all(
            runnable.map(async ({ block, agent }) => {
              executedAgentIds.push(agent.id);
              const { res, itemOutput } = await runBlock({
                agent,
                block,
                stageIndex: sIdx,
                totalStages: stages.length,
                stageMode: stage.mode,
                diffSnapshot: latestWorkspaceDiff,
              });
              return { agent, res, itemOutput };
            })
          );

          const stageHasSuccess = results.some((r) => r.res.ok);
          for (const { agent, res, itemOutput } of results) {
            if (res.ok) {
              const confirmCheck = this.detectWorkConfirmationRequest(res.text);
              if (confirmCheck.isConfirmation) {
                confirmationDetected = {
                  kind: confirmCheck.kind,
                  reason: confirmCheck.reason,
                  requestedBy: agent.id,
                };
              } else {
                successCount += 1;
                lastSuccessfulAgentId = agent.id;
              }
              collectedOutputs.push(`[${agent.name} · ${stage.label}]\n${res.text}`);
            } else if (stageHasSuccess && res.errorCode === 'PERMISSION_DENIED') {
              // 병렬 협업 단계에서 다른 AI가 정상 성공했고, 해당 AI는 역할 권한 제외인 경우 전체 오류로 처리하지 않습니다.
              collectedOutputs.push(`[${agent.name} 참고 · 역할 제외로 건너뜀]\n${itemOutput}`);
            } else if (
              stageHasSuccess &&
              res.errorCode === 'EXECUTION_FAILED' &&
              /빈\s*응답/.test(itemOutput)
            ) {
              // 병렬 협업 단계에서 다른 AI가 정상 성공했고, 일시적 빈 응답만 발생한 경우 전체 파이프라인을 실패시키지 않습니다.
              collectedOutputs.push(`[${agent.name} 참고 · 응답 미수신으로 건너뜀]\n${itemOutput}`);
            } else {
              failCount += 1;
              lastErrorCode = res.errorCode;
              lastErrorMessage = itemOutput;
              if (res.errorCode === 'QUOTA_EXHAUSTED' || res.errorCode === 'RATE_LIMITED') {
                quotaExhausted = true;
              }
              collectedOutputs.push(`[${agent.name} 오류]\n${itemOutput}`);
            }
          }
          continue;
        }

        if (stage.mode === 'fallback_chain') {
          let stageSucceeded = false;
          for (let bIdx = 0; bIdx < stage.blocks.length; bIdx += 1) {
            if (signal.aborted) break;
            const block = stage.blocks[bIdx];
            const agent = this.store.agents.find((a) => a.id === block.agentId);
            if (!agent) continue;

            if (bIdx > 0 && pipeline.trackId === 'coding') {
              latestWorkspaceDiff = await this.workspaceDiffStage.captureDiff(task.project);
            }

            executedAgentIds.push(agent.id);
            const { res, itemOutput } = await runBlock({
              agent,
              block,
              stageIndex: sIdx,
              totalStages: stages.length,
              stageMode: stage.mode,
              diffSnapshot: latestWorkspaceDiff,
            });

            if (res.ok) {
              const confirmCheck = this.detectWorkConfirmationRequest(res.text);
              if (confirmCheck.isConfirmation) {
                confirmationDetected = {
                  kind: confirmCheck.kind,
                  reason: confirmCheck.reason,
                  requestedBy: agent.id,
                };
                collectedOutputs.push(`[${agent.name}]\n${res.text}`);
                stageSucceeded = true;
                break;
              }
              successCount += 1;
              lastSuccessfulAgentId = agent.id;
              collectedOutputs.push(
                `[${agent.name}${bIdx > 0 ? ` (${bIdx + 1}순위 대타 완수)` : ''}]\n${res.text}`
              );
              stageSucceeded = true;
              break;
            }

            lastErrorCode = res.errorCode;
            lastErrorMessage = itemOutput;

            // 권한·승인 요청은 대타가 해결할 수 없으므로 넘기지 않고 사용자에게 바로 보고합니다.
            if (res.errorCode === 'PERMISSION_DENIED' || res.errorCode === 'APPROVAL_REQUIRED') {
              confirmationDetected = {
                kind: 'permission',
                reason: itemOutput,
                requestedBy: agent.id,
              };
              collectedOutputs.push(`[${agent.name} 오류]\n${itemOutput}`);
              break;
            }

            // 한도 소진·속도 제한·미연결처럼 이 AI가 일할 수 없을 때만 다음 순위가 이어받습니다.
            // 그 밖의 오류는 대타로 넘기지 않고 그대로 보고합니다.
            const canHandOff =
              res.errorCode === 'QUOTA_EXHAUSTED' ||
              res.errorCode === 'RATE_LIMITED' ||
              res.errorCode === 'NOT_CONNECTED' ||
              res.errorCode === 'CLI_NOT_AVAILABLE';
            if (!canHandOff) {
              collectedOutputs.push(`[${agent.name} 오류]\n${itemOutput}`);
              break;
            }
            collectedOutputs.push(
              `[${agent.name} 중단 (${res.errorCode ?? 'ERROR'}) → 다음 순위 대타 인계]\n${itemOutput}`
            );
            if (
              bIdx === stage.blocks.length - 1 &&
              (res.errorCode === 'QUOTA_EXHAUSTED' || res.errorCode === 'RATE_LIMITED')
            ) {
              quotaExhausted = true;
            }
          }
          if (!stageSucceeded && !confirmationDetected) {
            failCount += 1;
          }
          continue;
        }

        // relay_step (순차 릴레이: 이전 단계 완료 후 git diff + 보고서를 다음 번호 모듈로 넘김)
        const block = stage.blocks[0];
        if (!block) continue;

        // 토순이(01) 모듈은 파이프라인 어느 위치에 배치되든 항상 검수·종합 역할로 동작합니다.
        if (isTosuniBlock(block)) {
          const ok = await runTosuniModuleBlock({ block });
          if (!ok) break;
          continue;
        }

        const agent = this.store.agents.find((a) => a.id === block.agentId);
        if (!agent) {
          failCount += 1;
          lastErrorCode = 'AGENT_NOT_FOUND';
          lastErrorMessage = `담당 AI(${block.agentId})를 찾을 수 없습니다.`;
          continue;
        }

        executedAgentIds.push(agent.id);
        const { res, itemOutput } = await runBlock({
          agent,
          block,
          stageIndex: sIdx,
          totalStages: stages.length,
          stageMode: stage.mode,
          diffSnapshot: latestWorkspaceDiff,
        });

        const orderLabel = block.orderNumber ? `${block.orderNumber}번` : `${sIdx + 1}단계`;
        if (res.ok) {
          const confirmCheck = this.detectWorkConfirmationRequest(res.text);
          if (confirmCheck.isConfirmation) {
            confirmationDetected = {
              kind: confirmCheck.kind,
              reason: confirmCheck.reason,
              requestedBy: agent.id,
            };
          } else {
            successCount += 1;
            lastSuccessfulAgentId = agent.id;
          }
          collectedOutputs.push(`[${orderLabel} · ${agent.name}]\n${res.text}`);

          // 다음 릴레이 단계가 남아있다면 코딩 저장소의 실제 git diff 스냅샷을 캡처해 넘긴다
          if (sIdx + 1 < stages.length && pipeline.trackId === 'coding') {
            latestWorkspaceDiff = await this.workspaceDiffStage.captureDiff(task.project);
          }
        } else {
          failCount += 1;
          lastErrorCode = res.errorCode;
          lastErrorMessage = itemOutput;
          if (res.errorCode === 'QUOTA_EXHAUSTED' || res.errorCode === 'RATE_LIMITED') {
            quotaExhausted = true;
          } else if (res.errorCode === 'PERMISSION_DENIED' || res.errorCode === 'APPROVAL_REQUIRED') {
            confirmationDetected = {
              kind: 'permission',
              reason: itemOutput,
              requestedBy: agent.id,
            };
          }
          collectedOutputs.push(`[${orderLabel} · ${agent.name} 오류]\n${itemOutput}`);
          if (pipeline.trackId === 'coding') {
            latestWorkspaceDiff = await this.workspaceDiffStage.captureDiff(task.project);
          }
          break;
        }
      }

      const nowDone = new Date().toISOString();
      const finalStatus: TaskStatus = signal.aborted || quotaExhausted
        ? 'STOPPED'
        : confirmationDetected
          ? 'WORK_CONFIRMATION_REQUESTED'
          : failCount > 0
            ? 'ERROR'
            : successCount > 0
              ? 'NEEDS_USER_CONFIRMATION'
              : 'ERROR';
      const finalSummary =
        finalStatus === 'NEEDS_USER_CONFIRMATION'
          ? `파이프라인 완료·승인 대기 (${successCount}단계)${tosuniResult ? ` · ${tosuniResult}` : ''}`
          : finalStatus === 'WORK_CONFIRMATION_REQUESTED'
            ? `업무 확인 요청 — ${confirmationDetected?.reason ?? '사용자 확인 필요'}`
            : finalStatus === 'STOPPED'
              ? quotaExhausted
                ? '한도 소진으로 파이프라인 중단'
                : '사용자에 의해 파이프라인 중단됨'
              : `파이프라인 오류 (성공 ${successCount} / 실패 ${failCount})`;

      const uniqueAgents = Array.from(new Set(executedAgentIds));
      await this.commit((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                assignedAgentIds: uniqueAgents.length > 0 ? uniqueAgents : t.assignedAgentIds,
                status: finalStatus,
                finalSummary,
                finalReport: withEasySummary(collectedOutputs),
                confirmationRequest: confirmationDetected
                  ? {
                      kind: confirmationDetected.kind,
                      reason: confirmationDetected.reason,
                      requestedBy: confirmationDetected.requestedBy,
                      requestedAt: nowDone,
                    }
                  : t.confirmationRequest,
                lastErrorCode,
                lastErrorMessage,
                updatedAt: nowDone,
              }
            : t
        ),
      }));

      try {
        this.onManualTaskFinished?.({
          taskId,
          title: task.title ?? task.commandText,
          status: finalStatus,
          summary: finalSummary,
          report: withEasySummary(collectedOutputs),
          agentIds: uniqueAgents,
        });
      } catch {
        // ignore report notification error
      }
    } finally {
      if (this.activeManualTaskId === taskId) {
        this.activeManualTaskId = null;
      }
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  private async runSingleManualTask(
    taskId: string,
    userApprovedExecution: boolean
  ): Promise<void> {
    const task = this.store.tasks.find((t) => t.id === taskId);
    if (!task) return;

    if (task.pipelineExecution && task.pipelineExecution.stages.length > 0) {
      await this.runPipelineTask(task, userApprovedExecution);
      return;
    }

    this.activeManualTaskId = taskId;
    const controller = new AbortController();
    this.abortController = controller;
    const signal = controller.signal;

    const workerItems =
      task.workerItems && task.workerItems.length > 0
        ? task.workerItems
        : (task.assignedAgentIds && task.assignedAgentIds.length > 0
            ? task.assignedAgentIds
            : task.targetAiId
              ? [task.targetAiId]
              : []
          ).map((agentId) => ({
            agentId,
            instruction: task.commandText,
            status: 'WAITING' as const,
          }));

    await this.commit((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              status: 'IN_PROGRESS',
              workerItems: workerItems.map((w) =>
                w.status === 'DONE'
                  ? w
                  : { ...w, status: 'WAITING' as const }
              ),
              finalSummary: '작업 진행 중...',
              updatedAt: new Date().toISOString(),
            }
          : t
      ),
    }));

    let successCount = 0;
    let failCount = 0;
    let quotaExhausted = false;
    let confirmationDetected: {
      kind: 'clarification' | 'attachment' | 'revision' | 'permission' | 'decision';
      reason: string;
      requestedBy?: AIServiceId;
    } | null = null;
    let lastErrorCode: string | undefined;
    let lastErrorMessage: string | undefined;
    const collectedOutputs: string[] = [];

    // 이미 완료된 이전 작업 결과 보존
    for (const prevItem of workerItems) {
      if (prevItem.status === 'DONE') {
        successCount += 1;
        if (prevItem.output) {
          collectedOutputs.push(`[${prevItem.agentId} (이전 완료)]\n${prevItem.output}`);
        }
      }
    }

    try {
      for (let idx = 0; idx < workerItems.length; idx += 1) {
        if (signal.aborted) break;
        const item = workerItems[idx];
        if (item.status === 'DONE') {
          continue; // 이미 완료된 작업은 불필요하게 반복하지 않음
        }
        const agent = this.store.agents.find((a) => a.id === item.agentId);
        if (!agent) {
          failCount += 1;
          lastErrorCode = 'AGENT_NOT_FOUND';
          lastErrorMessage = `담당 AI(${item.agentId})를 찾을 수 없습니다.`;
          continue;
        }

        // 현재 작업자 상태를 WORKING으로 자동 표기
        await this.commit((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  workerItems: (t.workerItems ?? []).map((w, wIdx) =>
                    wIdx === idx
                      ? { ...w, status: 'WORKING', updatedAt: new Date().toISOString() }
                      : w
                  ),
                  finalSummary: `${agent.name} 작업 중 (${idx + 1}/${workerItems.length})`,
                  updatedAt: new Date().toISOString(),
                }
              : t
          ),
        }));

        const liveTask = this.store.tasks.find((t) => t.id === taskId) ?? task;
        const followUpSection =
          liveTask.followUpNotes && liveTask.followUpNotes.length > 0
            ? `\n\n[추가 설명 · 수정 지시 기록]\n${liveTask.followUpNotes
                .map((n, nIdx) => `${nIdx + 1}. ${n.content}`)
                .join('\n')}`
            : '';
        const previousReportSection =
          liveTask.finalReport && (liveTask.restartCount ?? 0) > 0
            ? `\n\n[이전 작업 보고서 및 진행 상황 (완료된 작업은 반복하지 마세요)]\n${liveTask.finalReport}`
            : '';

        const priorWorkerSection =
          collectedOutputs.length > 0
            ? `\n\n[이전 작업자 진행 기록 (이미 완료된 내용은 반복하지 말고 이어서 진행하세요)]\n${collectedOutputs.join('\n\n---\n\n')}`
            : '';

        const res = await this.executeSingleAgent({
          performsWork: true,
          taskId,
          agent,
          prompt: `[업무 지시서: ${liveTask.title ?? liveTask.commandText}]\n${item.instruction}${followUpSection}${previousReportSection}${priorWorkerSection}`,
          systemInstruction: `당신은 AI 중앙통제실의 [${DEPARTMENTS[agent.department].name}] 소속 [${agent.rank}] 등급 AI(${agent.name})입니다. 관리자가 배정한 업무를 정확히 수행하고 결과를 보고하세요. 추가 설명, 첨부파일, 권한 허락 또는 사용자 판단이 필요하면 임의로 완료 보고하지 말고 명확히 요청하세요.${liveTask.project ? `\n${COMMIT_HOLD_RULE}` : ''}`,
          userApprovedExecution,
          modelOverride: 'model' in item ? item.model : undefined,
          attachments: liveTask.attachments,
          signal,
        });

        const doneAt = new Date().toISOString();
        const itemOutput = res.ok
          ? res.text
          : res.blockedReason ?? '실행 불가';

        if (res.ok) {
          const confirmCheck = this.detectWorkConfirmationRequest(res.text);
          if (confirmCheck.isConfirmation) {
            confirmationDetected = {
              kind: confirmCheck.kind,
              reason: confirmCheck.reason,
              requestedBy: agent.id,
            };
          } else {
            successCount += 1;
          }
          collectedOutputs.push(`[${agent.name}]\n${res.text}`);
        } else {
          failCount += 1;
          lastErrorCode = res.errorCode;
          lastErrorMessage = itemOutput;
          if (res.errorCode === 'QUOTA_EXHAUSTED' || res.errorCode === 'RATE_LIMITED') {
            quotaExhausted = true;
          } else if (res.errorCode === 'PERMISSION_DENIED' || res.errorCode === 'APPROVAL_REQUIRED') {
            confirmationDetected = {
              kind: 'permission',
              reason: itemOutput,
              requestedBy: agent.id,
            };
          }
          collectedOutputs.push(`[${agent.name} 오류]\n${itemOutput}`);
        }

        const itemStatus =
          res.ok && !confirmationDetected
            ? ('DONE' as const)
            : res.ok && confirmationDetected
              ? ('WAITING' as const)
              : ('FAILED' as const);

        const msg: CommonAIMessage = {
          id: uid('msg'),
          taskId,
          fromId: agent.id,
          toId: 'CENTRAL_ENGINE',
          fromRank: agent.rank,
          department: agent.department,
          messageType: res.ok ? 'AI_RESPONSE' : 'BLOCKED',
          chatMode: 'work_order',
          modelUsed: res.modelUsed ?? undefined,
          content: itemOutput,
          hopCount: idx + 1,
          timestamp: doneAt,
        };

        await this.commit((prev) => ({
          ...prev,
          messages: [...prev.messages, msg],
          tasks: prev.tasks.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  totalAiCalls: (t.totalAiCalls ?? 0) + 1,
                  latestOutput: itemOutput,
                  workerItems: (t.workerItems ?? []).map((w, wIdx) =>
                    wIdx === idx
                      ? { ...w, status: itemStatus, output: itemOutput, updatedAt: doneAt }
                      : w
                  ),
                  updatedAt: doneAt,
                }
              : t
          ),
        }));
      }

      // 작업자가 오류·승인 요청 없이 정상 완료한 경우 토순이에게 자동 전달합니다.
      const worker = workerItems.at(-1);
      let tosuniResult = '';
      const project = normalizeTaskProject(task.project, `${task.title ?? ''}\n${task.commandText}`);
      if (
        !signal.aborted && !quotaExhausted && !confirmationDetected && failCount === 0 && successCount > 0 &&
        worker && project && project !== 'etc'
      ) {
        const stageOutcome = await this.runTosuniReviewStage({
          taskId,
          task,
          project,
          assigneeId: worker.agentId,
          collectedOutputs,
          userApprovedExecution,
          signal,
        });
        tosuniResult = stageOutcome.tosuniResult;
        if (stageOutcome.quotaExhausted) quotaExhausted = true;
        if (stageOutcome.confirmationDetected) confirmationDetected = stageOutcome.confirmationDetected;
        if (stageOutcome.failed) {
          failCount += 1;
          lastErrorCode = stageOutcome.errorCode;
          lastErrorMessage = stageOutcome.errorMessage;
        }
      }

      const nowDone = new Date().toISOString();
      const finalStatus: TaskStatus = signal.aborted || quotaExhausted
        ? 'STOPPED'
        : confirmationDetected
          ? 'WORK_CONFIRMATION_REQUESTED'
          : failCount > 0
            ? 'ERROR'
            : successCount > 0
              ? 'NEEDS_USER_CONFIRMATION'
              : 'ERROR';
      const finalSummary =
        finalStatus === 'NEEDS_USER_CONFIRMATION'
          ? `완료 보고·승인 대기 (${successCount}/${workerItems.length}명)${tosuniResult ? ` · ${tosuniResult}` : ''}`
          : finalStatus === 'WORK_CONFIRMATION_REQUESTED'
            ? `업무 확인 요청 — ${confirmationDetected?.reason ?? '사용자 확인 필요'}`
            : finalStatus === 'STOPPED'
              ? quotaExhausted
                ? '한도 소진으로 업무 중단'
                : '사용자에 의해 업무 중단됨'
              : `오류 보고 (성공 ${successCount} / 실패 ${failCount})`;

      await this.commit((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                status: finalStatus,
                finalSummary,
                finalReport: collectedOutputs.join('\n\n---\n\n'),
                confirmationRequest: confirmationDetected
                  ? {
                      kind: confirmationDetected.kind,
                      reason: confirmationDetected.reason,
                      requestedBy: confirmationDetected.requestedBy,
                      requestedAt: nowDone,
                    }
                  : t.confirmationRequest,
                lastErrorCode,
                lastErrorMessage,
                updatedAt: nowDone,
              }
            : t
        ),
      }));
      try {
        this.onManualTaskFinished?.({
          taskId,
          title: task.title ?? task.commandText,
          status: finalStatus,
          summary: finalSummary,
          report: collectedOutputs.join('\n\n---\n\n'),
          agentIds: workerItems.map((w) => w.agentId),
        });
      } catch {
        // 보고 실패가 업무 실행 결과에 영향을 주지 않도록 한다
      }
    } finally {
      if (this.activeManualTaskId === taskId) {
        this.activeManualTaskId = null;
      }
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  private async runTosuniReviewStage(params: {
    taskId: string;
    task: TaskRecord;
    project: Exclude<TaskProject, 'etc'>;
    assigneeId: AIServiceId;
    collectedOutputs: string[];
    userApprovedExecution: boolean;
    signal: AbortSignal;
  }): Promise<{
    tosuniResult: string;
    quotaExhausted: boolean;
    failed: boolean;
    errorCode?: string;
    errorMessage?: string;
    confirmationDetected: {
      kind: 'clarification' | 'attachment' | 'revision' | 'permission' | 'decision';
      reason: string;
      requestedBy?: AIServiceId;
    } | null;
  }> {
    const { taskId, task, project, assigneeId, collectedOutputs, userApprovedExecution, signal } = params;
    const agent = this.store.agents.find((a) => a.id === assigneeId);
    let tosuniResult = '';
    let quotaExhausted = false;
    let failed = false;
    let errorCode: string | undefined;
    let errorMessage: string | undefined;
    let confirmationDetected: {
      kind: 'clarification' | 'attachment' | 'revision' | 'permission' | 'decision';
      reason: string;
      requestedBy?: AIServiceId;
    } | null = null;

    const setTrackerStep = async (
      patch: Partial<TaskPipelineTracker>,
      summaryOverride?: string
    ) => {
      const ts = new Date().toISOString();
      await this.commit((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => {
          if (t.id !== taskId) return t;
          const base: TaskPipelineTracker = t.pipelineTracker ?? {
            aiWork: {
              state: 'done',
              label: `${agent?.name ?? assigneeId} 작업 완료`,
              updatedAt: ts,
            },
            tosuniReview: { state: 'pending', label: '대기 중', updatedAt: ts },
            buildCommand: { state: 'pending', label: '미명령', updatedAt: ts },
            buildVerify: { state: 'pending', label: '대기 중', updatedAt: ts },
          };
          return {
            ...t,
            pipelineTracker: { ...base, ...patch },
            ...(summaryOverride ? { finalSummary: summaryOverride } : {}),
            updatedAt: ts,
          };
        }),
      }));
    };

    try {
      for (let reworkAttempt = 0; reworkAttempt <= MAX_TOSUNI_REWORK_ATTEMPTS; reworkAttempt += 1) {
        if (signal.aborted) break;
        const reviewLabel =
          reworkAttempt === 0 ? '토순이 검수 중' : `토순이 재검수 중 (${reworkAttempt}차)`;
        await setTrackerStep(
          { tosuniReview: { state: 'running', label: reviewLabel, updatedAt: new Date().toISOString() } },
          reviewLabel
        );

        const planned = await this.tosuniStage.review({
          project,
          assignee: assigneeId,
          // 검수 중에 들어온 승인도 보이도록 최신 기록을 읽습니다.
          instruction: reviewInstruction(this.store.tasks.find((t) => t.id === task.id) ?? task),
          report: collectedOutputs.join('\n\n---\n\n'),
        });

        if ('hold' in planned) {
          if (
            isReworkableTosuniHold(planned.hold) &&
            reworkAttempt < MAX_TOSUNI_REWORK_ATTEMPTS &&
            agent &&
            !signal.aborted
          ) {
            const round = reworkAttempt + 1;
            collectedOutputs.push(`[토순이 검수 불통과 — 재작업 지시 (${round}차)]\n${planned.hold}`);
            const nowTs = new Date().toISOString();
            await setTrackerStep(
              {
                tosuniReview: { state: 'hold', label: `검수 불통과 · 재작업 지시 (${round}차)`, updatedAt: nowTs },
                aiWork: { state: 'running', label: `${agent.name} 재작업 명령 수신 · 수정 중 (${round}차)`, updatedAt: nowTs },
                buildCommand: { state: 'pending', label: '재작업 후 재검수 대기', updatedAt: nowTs },
              },
              `${agent.name} 토순이 재작업 중 (${round}차)`
            );
            const reworkRes = await this.executeSingleAgent({
              performsWork: true,
              taskId,
              agent,
              prompt: `[업무 지시서: ${task.title ?? task.commandText}]\n${task.commandText}\n\n[토순이 재작업 지시 (${round}차)]\n${planned.hold}\n\n위 검수 지적 사항을 수정하고 필요한 테스트를 다시 실행한 뒤 결과를 보고하세요.`,
              systemInstruction: `당신은 AI 중앙통제실의 [${DEPARTMENTS[agent.department].name}] 소속 [${agent.rank}] 등급 AI(${agent.name})입니다. 토순이의 검수 지적 사항을 반영해 재작업하고 결과를 보고하세요.\n${COMMIT_HOLD_RULE}`,
              userApprovedExecution,
              attachments: task.attachments,
              signal,
            });
            const reworkText = reworkRes.ok ? reworkRes.text : reworkRes.blockedReason ?? '실행 불가';
            collectedOutputs.push(`[${agent.name} 재작업 보고 (${round}차)]\n${reworkText}`);
            await setTrackerStep({
              aiWork: {
                state: reworkRes.ok ? 'done' : 'failed',
                label: reworkRes.ok
                  ? `${agent.name} 재작업 완료 (${round}차)`
                  : `${agent.name} 재작업 중단 (${round}차)`,
                updatedAt: new Date().toISOString(),
              },
            });
            if (!reworkRes.ok) {
              if (reworkRes.errorCode === 'QUOTA_EXHAUSTED' || reworkRes.errorCode === 'RATE_LIMITED') {
                quotaExhausted = true;
              } else if (reworkRes.errorCode === 'PERMISSION_DENIED' || reworkRes.errorCode === 'APPROVAL_REQUIRED') {
                confirmationDetected = {
                  kind: 'permission',
                  reason: reworkText,
                  requestedBy: agent.id,
                };
              } else {
                failed = true;
                errorCode = reworkRes.errorCode;
                errorMessage = reworkText;
              }
              break;
            }
            const reworkConfirm = this.detectWorkConfirmationRequest(reworkRes.text);
            if (reworkConfirm.isConfirmation) {
              confirmationDetected = {
                kind: reworkConfirm.kind,
                reason: reworkConfirm.reason,
                requestedBy: agent.id,
              };
              break;
            }
            continue;
          }

          tosuniResult = '커밋·워크 보류';
          collectedOutputs.push(`[토순이] 커밋·워크를 명령하지 않았습니다.\n${planned.hold}`);
          const holdTs = new Date().toISOString();
          await setTrackerStep({
            tosuniReview: { state: 'hold', label: '검수 보류 (통과 안 됨)', updatedAt: holdTs },
            buildCommand: { state: 'hold', label: '빌드 명령 안 내림 (보류)', updatedAt: holdTs },
            buildVerify: { state: 'skipped', label: '미실행', updatedAt: holdTs },
          });
          break;
        }

        collectedOutputs.push(`[토순이 검수]\n${planned.release.verdict}`);
        const passTs = new Date().toISOString();
        await setTrackerStep(
          {
            tosuniReview: { state: 'done', label: '토순이 검수 통과', updatedAt: passTs },
            buildCommand: { state: 'running', label: '커밋·빌드 명령 실행 중', updatedAt: passTs },
          },
          '토순이 커밋·워크 실행 중'
        );
        if (signal.aborted) break;
        let execSummary = '';
        try {
          execSummary = await this.tosuniStage.execute(planned.release);
          collectedOutputs.push(`[토순이 커밋·워크] ${execSummary}`);
        } catch (err: unknown) {
          failed = true;
          errorCode = 'EXECUTION_FAILED';
          errorMessage = err instanceof Error ? err.message : '커밋·워크를 실행하지 못했습니다.';
          tosuniResult = '커밋·워크 실패';
          collectedOutputs.push(`[토순이] ${errorMessage}`);
          const failTs = new Date().toISOString();
          await setTrackerStep({
            buildCommand: { state: 'failed', label: '커밋·빌드 명령 실패', updatedAt: failTs },
            buildVerify: { state: 'skipped', label: '미실행', updatedAt: failTs },
          });
          break;
        }
        const verifyStartTs = new Date().toISOString();
        await setTrackerStep(
          {
            buildCommand: { state: 'done', label: `명령 완료 (${execSummary.slice(0, 36)})`, updatedAt: verifyStartTs },
            buildVerify: { state: 'running', label: '빌드 결과 확인 중', updatedAt: verifyStartTs },
          },
          '토순이 빌드 결과 확인 중'
        );
        tosuniResult = await this.tosuniStage.verify(planned.release, signal);
        collectedOutputs.push(`[토순이 보고] ${tosuniResult}`);
        await setTrackerStep({
          buildVerify: {
            state: /실패|오류|안 됨|확인 못/.test(tosuniResult) ? 'failed' : 'done',
            label: tosuniResult,
            updatedAt: new Date().toISOString(),
          },
        });
        break;
      }
    } catch (err: unknown) {
      tosuniResult = '토순이 확인 못 함';
      collectedOutputs.push(`[토순이] ${err instanceof Error ? err.message : '확인하지 못했습니다.'}`);
      await setTrackerStep({
        tosuniReview: { state: 'failed', label: '토순이 확인 못 함', updatedAt: new Date().toISOString() },
      });
    }

    return {
      tosuniResult,
      quotaExhausted,
      failed,
      errorCode,
      errorMessage,
      confirmationDetected,
    };
  }

  /**
   * 자동 전달이 누락되었거나 수동 검수가 필요한 경우 사용자가 '토순이 전달' 버튼으로
   * 현재 업무 보고를 토순이 검수 단계로 직접 전달합니다.
   */
  public async forwardTaskToTosuni(
    taskId: string,
    userApprovedExecution = true
  ): Promise<{ ok: boolean; error?: string; task?: TaskRecord }> {
    const task = this.store.tasks.find((t) => t.id === taskId);
    if (!task) {
      return { ok: false, error: '대상 업무를 찾을 수 없습니다.' };
    }
    if (task.status === 'IN_PROGRESS' || task.status === 'QUEUED' || this.activeManualTaskId === taskId) {
      return { ok: false, error: '이미 실행 중인 업무입니다.' };
    }
    const target = normalizeTaskProject(task.project, `${task.title ?? ''}\n${task.commandText}`);
    if (target === 'etc') {
      return { ok: false, error: '기타 업무는 토순이 검수 대상이 아닙니다.' };
    }

    const project: Exclude<TaskProject, 'etc'> =
      target ?? inferTaskProjectFromText(`${task.title ?? ''}\n${task.commandText}`);
    const assigneeId = task.workerItems?.at(-1)?.agentId ?? task.assignedAgentIds?.at(-1);
    if (!assigneeId) {
      return { ok: false, error: '담당 작업자 정보를 찾을 수 없습니다.' };
    }

    const controller = new AbortController();
    const { signal } = controller;
    this.activeManualTaskId = taskId;
    this.abortController = controller;

    const nowStart = new Date().toISOString();
    await this.commit((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              project,
              status: 'IN_PROGRESS',
              finalSummary: '토순이 수동 전달 — 검수 중',
              confirmationRequest: undefined,
              updatedAt: nowStart,
            }
          : t
      ),
    }));

    const existingReport = (task.finalReport ?? task.latestOutput ?? '').trim();
    const collectedOutputs: string[] = existingReport ? [existingReport] : [];
    if (collectedOutputs.length === 0 && task.workerItems) {
      for (const item of task.workerItems) {
        if (item.output?.trim()) {
          collectedOutputs.push(`[${item.agentId}]\n${item.output.trim()}`);
        }
      }
    }

    try {
      const stageOutcome = await this.runTosuniReviewStage({
        taskId,
        task: { ...task, project },
        project,
        assigneeId,
        collectedOutputs,
        userApprovedExecution,
        signal,
      });

      const nowDone = new Date().toISOString();
      const finalStatus: TaskStatus =
        signal.aborted || stageOutcome.quotaExhausted
          ? 'STOPPED'
          : stageOutcome.confirmationDetected
            ? 'WORK_CONFIRMATION_REQUESTED'
            : stageOutcome.failed
              ? 'ERROR'
              : 'NEEDS_USER_CONFIRMATION';

      const workerCount = task.workerItems?.length ?? Math.max(task.assignedAgentIds?.length ?? 0, 1);
      const finalSummary =
        finalStatus === 'NEEDS_USER_CONFIRMATION'
          ? `완료 보고·승인 대기 (${workerCount}/${workerCount}명)${stageOutcome.tosuniResult ? ` · ${stageOutcome.tosuniResult}` : ''}`
          : finalStatus === 'WORK_CONFIRMATION_REQUESTED'
            ? `업무 확인 요청 — ${stageOutcome.confirmationDetected?.reason ?? '사용자 확인 필요'}`
            : finalStatus === 'STOPPED'
              ? stageOutcome.quotaExhausted
                ? '한도 소진으로 업무 중단'
                : '사용자에 의해 업무 중단됨'
              : `오류 보고 (${stageOutcome.errorMessage ?? '토순이 단계 실행 오류'})`;

      await this.commit((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                project,
                status: finalStatus,
                finalSummary,
                finalReport: collectedOutputs.join('\n\n---\n\n'),
                confirmationRequest: stageOutcome.confirmationDetected
                  ? {
                      kind: stageOutcome.confirmationDetected.kind,
                      reason: stageOutcome.confirmationDetected.reason,
                      requestedBy: stageOutcome.confirmationDetected.requestedBy,
                      requestedAt: nowDone,
                    }
                  : undefined,
                lastErrorCode: stageOutcome.errorCode,
                lastErrorMessage: stageOutcome.errorMessage,
                updatedAt: nowDone,
              }
            : t
        ),
      }));

      try {
        this.onManualTaskFinished?.({
          taskId,
          title: task.title ?? task.commandText,
          status: finalStatus,
          summary: finalSummary,
          report: collectedOutputs.join('\n\n---\n\n'),
          agentIds: task.workerItems?.map((w) => w.agentId) ?? [assigneeId],
        });
      } catch {
        // 보고 실패가 업무 실행 결과에 영향을 주지 않도록 한다
      }

      const updated = this.store.tasks.find((t) => t.id === taskId);
      return { ok: true, task: updated };
    } finally {
      if (this.activeManualTaskId === taskId) {
        this.activeManualTaskId = null;
      }
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  /**
   * 자동 커밋·워크가 누락되었거나 즉시 배포가 필요한 경우 보고서의 버튼으로
   * 토순이 검수를 건너뛰고 강제로 커밋·푸시·워크플로를 실행합니다.
   */
  public async forceCommitAndWorkflow(
    taskId: string
  ): Promise<{ ok: boolean; error?: string; task?: TaskRecord }> {
    const task = this.store.tasks.find((t) => t.id === taskId);
    if (!task) {
      return { ok: false, error: '대상 업무를 찾을 수 없습니다.' };
    }
    if (task.status === 'IN_PROGRESS' || task.status === 'QUEUED' || this.activeManualTaskId === taskId) {
      return { ok: false, error: '이미 실행 중인 업무입니다.' };
    }
    const target = normalizeTaskProject(task.project, `${task.title ?? ''}\n${task.commandText}`);
    if (target === 'etc') {
      return { ok: false, error: '기타 업무는 커밋·워크 대상이 아닙니다.' };
    }

    const project: Exclude<TaskProject, 'etc'> =
      target ?? inferTaskProjectFromText(`${task.title ?? ''}\n${task.commandText}`);
    const assigneeId = task.workerItems?.at(-1)?.agentId ?? task.assignedAgentIds?.at(-1);

    const controller = new AbortController();
    const { signal } = controller;
    this.activeManualTaskId = taskId;
    this.abortController = controller;

    const nowStart = new Date().toISOString();
    await this.commit((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              project,
              status: 'IN_PROGRESS',
              finalSummary: '토순이 강제 커밋·워크 실행 중',
              confirmationRequest: undefined,
              updatedAt: nowStart,
            }
          : t
      ),
    }));

    const existingReport = (task.finalReport ?? task.latestOutput ?? '').trim();
    const collectedOutputs: string[] = existingReport ? [existingReport] : [];
    if (collectedOutputs.length === 0 && task.workerItems) {
      for (const item of task.workerItems) {
        if (item.output?.trim()) {
          collectedOutputs.push(`[${item.agentId}]\n${item.output.trim()}`);
        }
      }
    }

    let tosuniResult = '';
    let failed = false;
    let errorCode: string | undefined;
    let errorMessage: string | undefined;

    try {
      if (!this.tosuniStage.forceExecute) {
        throw new Error('강제 커밋·워크 실행기가 연결되지 않았습니다.');
      }
      const forced = await this.tosuniStage.forceExecute(project);
      collectedOutputs.push(`[토순이 강제 커밋·워크] ${forced.result}`);
      if (!signal.aborted) {
        try {
          tosuniResult = await this.tosuniStage.verify(forced.release, signal);
          collectedOutputs.push(`[토순이 보고] ${tosuniResult}`);
        } catch (err: unknown) {
          tosuniResult = '토순이 확인 못 함';
          collectedOutputs.push(`[토순이] ${err instanceof Error ? err.message : '확인하지 못했습니다.'}`);
        }
      }
    } catch (err: unknown) {
      failed = true;
      errorCode = 'EXECUTION_FAILED';
      errorMessage = err instanceof Error ? err.message : '강제 커밋·워크를 실행하지 못했습니다.';
      tosuniResult = '강제 커밋·워크 실패';
      collectedOutputs.push(`[토순이] ${errorMessage}`);
    }

    try {
      const nowDone = new Date().toISOString();
      const finalStatus: TaskStatus = signal.aborted
        ? 'STOPPED'
        : failed
          ? 'ERROR'
          : 'NEEDS_USER_CONFIRMATION';

      const workerCount = task.workerItems?.length ?? Math.max(task.assignedAgentIds?.length ?? 0, 1);
      const finalSummary =
        finalStatus === 'NEEDS_USER_CONFIRMATION'
          ? `완료 보고·승인 대기 (${workerCount}/${workerCount}명)${tosuniResult ? ` · ${tosuniResult}` : ''}`
          : finalStatus === 'STOPPED'
            ? '사용자에 의해 업무 중단됨'
            : `오류 보고 (${errorMessage ?? '강제 커밋·워크 실행 오류'})`;

      await this.commit((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                project,
                status: finalStatus,
                finalSummary,
                finalReport: collectedOutputs.join('\n\n---\n\n'),
                confirmationRequest: undefined,
                lastErrorCode: errorCode,
                lastErrorMessage: errorMessage,
                updatedAt: nowDone,
              }
            : t
        ),
      }));

      try {
        this.onManualTaskFinished?.({
          taskId,
          title: task.title ?? task.commandText,
          status: finalStatus,
          summary: finalSummary,
          report: collectedOutputs.join('\n\n---\n\n'),
          agentIds: task.workerItems?.map((w) => w.agentId) ?? (assigneeId ? [assigneeId] : []),
        });
      } catch {
        // 보고 실패가 업무 실행 결과에 영향을 주지 않도록 한다
      }

      const updated = this.store.tasks.find((t) => t.id === taskId);
      return failed ? { ok: false, error: errorMessage, task: updated } : { ok: true, task: updated };
    } finally {
      if (this.activeManualTaskId === taskId) {
        this.activeManualTaskId = null;
      }
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }
}
