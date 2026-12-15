import type {
  AIAgentConfig,
  AIServiceId,
  CodingWorkspacePolicy,
  PipelineAgentBlock,
  PipelineConfigMap,
  PipelineNodeCode,
  PipelineParticipantId,
  PipelineStageConfig,
  PipelineStageMode,
  PipelineTrackId,
  TaskPipelineExecution,
  TaskProject,
  TeamPipelineConfig,
} from '../types/controlCenter.ts';

const VALID_AGENT_IDS: ReadonlySet<AIServiceId> = new Set([
  'gpt',
  'gemini',
  'antigravity',
  'gemini_work',
  'tosuni',
  'claude',
]);

/**
 * 화면에 표시하지 않는 내부 데이터 전용 모듈 번호 체계:
 * 00 - 우체통 / 01 - 토순이 / 02 - 안티그라비티 / 03 - 클로드 /
 * 04 - 제미나이(일반) / 05 - 제미나이 워크 / 06 - 지피티
 */
export const PIPELINE_NODE_CODE_BY_ID: Readonly<
  Record<PipelineParticipantId, PipelineNodeCode>
> = {
  mailbox: '00',
  tosuni: '01',
  antigravity: '02',
  claude: '03',
  gemini: '04',
  gemini_work: '05',
  gpt: '06',
};

export const PIPELINE_ID_BY_NODE_CODE: Readonly<
  Record<PipelineNodeCode, PipelineParticipantId>
> = {
  '00': 'mailbox',
  '01': 'tosuni',
  '02': 'antigravity',
  '03': 'claude',
  '04': 'gemini',
  '05': 'gemini_work',
  '06': 'gpt',
};

export const MAILBOX_NODE_CODE: '00' = '00';

export function getPipelineNodeCode(id: PipelineParticipantId): PipelineNodeCode {
  return PIPELINE_NODE_CODE_BY_ID[id];
}

export function resolveAgentIdFromNodeCode(
  code?: string | null
): AIServiceId | null {
  if (!code) return null;
  const participant = PIPELINE_ID_BY_NODE_CODE[code as PipelineNodeCode];
  if (!participant || participant === 'mailbox') return null;
  return participant;
}

export function isTosuniBlock(
  block: Pick<PipelineAgentBlock, 'agentId' | 'nodeCode'>
): boolean {
  return block.agentId === 'tosuni' || block.nodeCode === '01';
}

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createDefaultCodingWorkspacePolicy(): CodingWorkspacePolicy {
  return {
    customWorkspaceDir: null,
    updatedAt: new Date().toISOString(),
  };
}

export function hydrateCodingWorkspacePolicy(
  raw?: Partial<CodingWorkspacePolicy> | null
): CodingWorkspacePolicy {
  const defaults = createDefaultCodingWorkspacePolicy();
  if (!raw || typeof raw !== 'object') return defaults;
  return {
    customWorkspaceDir:
      typeof raw.customWorkspaceDir === 'string' && raw.customWorkspaceDir.trim()
        ? raw.customWorkspaceDir.trim()
        : null,
    updatedAt: raw.updatedAt ?? defaults.updatedAt,
  };
}

export function createDefaultPipelineConfigs(): PipelineConfigMap {
  const now = new Date().toISOString();
  return {
    general: {
      trackId: 'general',
      name: '일반팀 파이프라인',
      enabled: true,
      entryNodeCode: MAILBOX_NODE_CODE,
      stages: [
        {
          id: 'gen_stage_1',
          label: '1단계 · 일반팀 동시 처리',
          mode: 'parallel_group',
          blocks: [
            {
              id: 'gen_block_gpt',
              agentId: 'gpt',
              nodeCode: PIPELINE_NODE_CODE_BY_ID.gpt,
              orderNumber: 1,
              rolePrompt: '핵심 분석, 기획 및 종합 검토',
            },
            {
              id: 'gen_block_gemini',
              agentId: 'gemini',
              nodeCode: PIPELINE_NODE_CODE_BY_ID.gemini,
              orderNumber: 2,
              rolePrompt: '자료 조사, 사실 확인 및 보조 정리',
            },
          ],
        },
        {
          id: 'gen_stage_2',
          label: '2단계 · 토순이 검수·종합',
          mode: 'relay_step',
          blocks: [
            {
              id: 'gen_block_tosuni',
              agentId: 'tosuni',
              nodeCode: PIPELINE_NODE_CODE_BY_ID.tosuni,
              orderNumber: 3,
              rolePrompt: '앞 단계 결과 검수 및 사용자 보고용 종합 정리',
            },
          ],
        },
      ],
      tosuniGateEnabled: true,
      updatedAt: now,
    },
    coding: {
      trackId: 'coding',
      name: '개발팀 파이프라인',
      enabled: true,
      entryNodeCode: MAILBOX_NODE_CODE,
      stages: [
        {
          id: 'code_stage_1',
          label: '1단계 · 우선순위 대타',
          mode: 'fallback_chain',
          blocks: [
            {
              id: 'code_block_1',
              agentId: 'antigravity',
              nodeCode: PIPELINE_NODE_CODE_BY_ID.antigravity,
              orderNumber: 1,
              rolePrompt: '1순위: 지침서를 받아 끝까지 작업',
            },
            {
              id: 'code_block_2',
              agentId: 'claude',
              nodeCode: PIPELINE_NODE_CODE_BY_ID.claude,
              orderNumber: 2,
              rolePrompt: '2순위: 1순위가 한도 소진 등으로 멈추면 이어받아 작업',
            },
          ],
        },
        {
          id: 'code_stage_2',
          label: '2단계 · 토순이 검수·릴리스',
          mode: 'relay_step',
          blocks: [
            {
              id: 'code_block_tosuni',
              agentId: 'tosuni',
              nodeCode: PIPELINE_NODE_CODE_BY_ID.tosuni,
              orderNumber: 3,
              rolePrompt: '코드 검수 · 커밋/빌드 확인 후 사용자 보고',
            },
          ],
        },
      ],
      tosuniGateEnabled: true,
      updatedAt: now,
    },
  };
}

function sanitizeBlock(raw: unknown): PipelineAgentBlock | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<PipelineAgentBlock>;
  const resolvedAgentId: AIServiceId | null =
    candidate.agentId && VALID_AGENT_IDS.has(candidate.agentId)
      ? candidate.agentId
      : resolveAgentIdFromNodeCode(candidate.nodeCode);
  if (!resolvedAgentId) return null;

  return {
    id:
      typeof candidate.id === 'string' && candidate.id.trim()
        ? candidate.id
        : uid('blk'),
    agentId: resolvedAgentId,
    nodeCode: getPipelineNodeCode(resolvedAgentId),
    rolePrompt:
      typeof candidate.rolePrompt === 'string' && candidate.rolePrompt.trim()
        ? candidate.rolePrompt.trim()
        : undefined,
    model:
      typeof candidate.model === 'string' && candidate.model.trim()
        ? candidate.model.trim()
        : undefined,
  };
}

/**
 * 파이프라인 내 모든 블록에 1부터 시작하는 순서 번호(orderNumber)와
 * 숨겨진 모듈 번호(nodeCode)를 일관되게 부여합니다.
 */
export function assignPipelineOrderNumbers(
  stages: ReadonlyArray<PipelineStageConfig>
): PipelineStageConfig[] {
  let cursor = 1;
  return stages.map((stage) => ({
    ...stage,
    blocks: stage.blocks.map((block) => ({
      ...block,
      nodeCode: getPipelineNodeCode(block.agentId),
      orderNumber: cursor++,
    })),
  }));
}

function hasTosuniBlock(stages: ReadonlyArray<PipelineStageConfig>): boolean {
  return stages.some((stage) => stage.blocks.some((b) => isTosuniBlock(b)));
}

function createTosuniStage(trackId: PipelineTrackId, stageIndex: number): PipelineStageConfig {
  return {
    id: uid('stg_tosuni'),
    label:
      trackId === 'coding'
        ? `${stageIndex + 1}단계 · 토순이 검수·릴리스`
        : `${stageIndex + 1}단계 · 토순이 검수·종합`,
    mode: 'relay_step',
    blocks: [
      {
        id: uid('blk_tosuni'),
        agentId: 'tosuni',
        nodeCode: PIPELINE_NODE_CODE_BY_ID.tosuni,
        rolePrompt:
          trackId === 'coding'
            ? '코드 검수 · 커밋/빌드 확인 후 사용자 보고'
            : '앞 단계 결과 검수 및 사용자 보고용 종합 정리',
      },
    ],
  };
}

/**
 * 파이프라인 설정을 정규화합니다.
 * - 개발팀(코딩팀)은 동일 저장소 동시 수정 충돌 방지를 위해 동시 실행(parallel_group)만 차단하고,
 *   순차 릴레이(relay_step)와 우선순위 대타(fallback_chain)를 자유롭게 조합할 수 있습니다.
 * - 모든 블록에는 숨겨진 AI 모듈 번호(nodeCode)와 화면용 실행 순서 번호(orderNumber)가 자동 부여됩니다.
 * - 기존 저장 데이터 호환을 위해 tosuniGateEnabled=true인데 stages에 토순이(01)가 없으면
 *   마지막 단계에 토순이(01) 모듈을 자동 보완합니다.
 */
export function sanitizePipelineConfig(
  config: TeamPipelineConfig,
  options?: { migrateLegacyTosuniGate?: boolean }
): TeamPipelineConfig {
  const isCoding = config.trackId === 'coding';
  const cleanedStages: PipelineStageConfig[] = [];

  for (const stage of config.stages ?? []) {
    const blocks = (stage.blocks ?? [])
      .map(sanitizeBlock)
      .filter((b): b is PipelineAgentBlock => Boolean(b));
    if (blocks.length === 0) continue;

    let mode: PipelineStageMode = stage.mode ?? 'relay_step';
    if (isCoding && mode === 'parallel_group') {
      mode = 'relay_step';
    }

    if (mode === 'relay_step' && blocks.length > 1) {
      // 릴레이 모드에서 한 스테이지에 여러 블록이 들어있으면 각 블록을 순차 스테이지로 펼친다
      blocks.forEach((b, idx) => {
        cleanedStages.push({
          id: idx === 0 ? stage.id || uid('stg') : uid('stg'),
          label: `${cleanedStages.length + 1}단계`,
          mode: 'relay_step',
          blocks: [b],
        });
      });
    } else {
      cleanedStages.push({
        id: stage.id || uid('stg'),
        label: stage.label?.trim() || `${cleanedStages.length + 1}단계`,
        mode,
        blocks,
      });
    }
  }

  if (
    options?.migrateLegacyTosuniGate &&
    config.tosuniGateEnabled &&
    cleanedStages.length > 0 &&
    !hasTosuniBlock(cleanedStages)
  ) {
    cleanedStages.push(createTosuniStage(config.trackId, cleanedStages.length));
  }

  const numberedStages = assignPipelineOrderNumbers(cleanedStages);

  return {
    ...config,
    entryNodeCode: MAILBOX_NODE_CODE,
    stages: numberedStages,
    tosuniGateEnabled: hasTosuniBlock(numberedStages),
    updatedAt: config.updatedAt || new Date().toISOString(),
  };
}

export function hydratePipelineConfigs(
  raw?: Partial<PipelineConfigMap> | null
): PipelineConfigMap {
  const defaults = createDefaultPipelineConfigs();
  if (!raw || typeof raw !== 'object') return defaults;

  const general = raw.general
    ? sanitizePipelineConfig(
        {
          ...defaults.general,
          ...raw.general,
          trackId: 'general',
        },
        { migrateLegacyTosuniGate: true }
      )
    : defaults.general;

  const coding = raw.coding
    ? sanitizePipelineConfig(
        {
          ...defaults.coding,
          ...raw.coding,
          trackId: 'coding',
        },
        { migrateLegacyTosuniGate: true }
      )
    : defaults.coding;

  return {
    general: general.stages.length > 0 ? general : defaults.general,
    coding: coding.stages.length > 0 ? coding : defaults.coding,
  };
}

const GENERAL_KEYWORDS_RE =
  /검색|조사|리서치|research|조회|이미지|그림|배너|일러스트|썸네일|기획|요약|정리|구글|google|gmail|캘린더/i;
const CODING_ACTION_RE =
  /코드\s*수정|코딩|개발|구현|버그\s*수정|디버그|빌드|리팩터|배포\s*실행|파일\s*수정|파이프라인|오류|에러|고쳐|고치/i;
const CODING_KEYWORDS_RE =
  /코드|코딩|개발|구현|버그|디버그|수정|빌드|테스트|리팩터|api|배포|커밋|앱|서버|점검|파이프라인|오류|에러|저장소|모듈|로직|기능|\.(ts|tsx|js|py|json|md)\b/i;

export function resolvePipelineTrackForTask(params: {
  project?: TaskProject | string;
  title?: string;
  instruction?: string;
}): PipelineTrackId {
  if (params.project === 'os' || params.project === 'diary' || params.project === 'lovey') {
    return 'coding';
  }
  // 'etc'(일반 · 기타)는 커밋·배포 대상이 아닌 업무이므로 일반팀 파이프라인으로 연결합니다.
  if (params.project === 'etc') {
    return 'general';
  }
  const text = `${params.title ?? ''}\n${params.instruction ?? ''}`;
  if (GENERAL_KEYWORDS_RE.test(text) && !CODING_ACTION_RE.test(text)) {
    return 'general';
  }
  if (CODING_KEYWORDS_RE.test(text)) {
    return 'coding';
  }
  return 'general';
}

export function toTaskPipelineExecution(
  config: TeamPipelineConfig
): TaskPipelineExecution {
  const sanitized = sanitizePipelineConfig(config, {
    migrateLegacyTosuniGate: true,
  });
  return {
    trackId: sanitized.trackId,
    entryNodeCode: MAILBOX_NODE_CODE,
    stages: sanitized.stages.map((s) => ({
      ...s,
      blocks: s.blocks.map((b) => ({ ...b })),
    })),
    tosuniGateEnabled: sanitized.tosuniGateEnabled,
  };
}

export function normalizeTaskPipelineExecution(
  execution: TaskPipelineExecution
): TaskPipelineExecution {
  const sanitized = sanitizePipelineConfig(
    {
      trackId: execution.trackId,
      name: execution.trackId === 'coding' ? '개발팀 파이프라인' : '일반팀 파이프라인',
      enabled: true,
      entryNodeCode: execution.entryNodeCode ?? MAILBOX_NODE_CODE,
      stages: execution.stages,
      tosuniGateEnabled: execution.tosuniGateEnabled,
      updatedAt: new Date().toISOString(),
    },
    { migrateLegacyTosuniGate: true }
  );
  return {
    trackId: sanitized.trackId,
    entryNodeCode: MAILBOX_NODE_CODE,
    stages: sanitized.stages,
    tosuniGateEnabled: sanitized.tosuniGateEnabled,
  };
}

export function formatPipelinePreview(
  config: Pick<TeamPipelineConfig, 'trackId' | 'stages' | 'tosuniGateEnabled'>,
  agents: ReadonlyArray<AIAgentConfig>
): string {
  const nameOf = (id: AIServiceId) =>
    agents.find((a) => a.id === id)?.name ?? id;

  const numberedStages = assignPipelineOrderNumbers(config.stages);
  const parts: string[] = ['00(우체통)'];

  for (const stage of numberedStages) {
    const labeled = stage.blocks.map((b) => `${b.orderNumber}(${nameOf(b.agentId)})`);
    if (stage.mode === 'parallel_group' && labeled.length > 1) {
      parts.push(`[${labeled.join(' + ')} 동시]`);
    } else if (stage.mode === 'fallback_chain' && labeled.length > 1) {
      parts.push(`(${labeled.map((item, i) => `${i + 1}순위 ${item}`).join(' / 대타 ')})`);
    } else {
      parts.push(labeled.join(' → '));
    }
  }

  parts.push('사용자');
  return parts.join(' → ');
}

/** 인계 내용이 너무 길면 줄입니다. 기록은 최신(뒤)을, 변경 내역은 앞을 남깁니다. */
function clip(text: string, max: number, keep: 'start' | 'end'): string {
  if (text.length <= max) return text;
  const note = '(길어서 일부 생략 — 필요하면 저장소에서 직접 확인)';
  return keep === 'end' ? `${note}\n${text.slice(-max)}` : `${text.slice(0, max)}\n${note}`;
}

export function buildPipelineHandoffPrompt(params: {
  taskTitle: string;
  baseInstruction: string;
  block: PipelineAgentBlock;
  stageIndex: number;
  totalStages: number;
  stageMode: PipelineStageMode;
  priorOutputs: ReadonlyArray<string>;
  workspaceDiffSummary?: string;
  followUpSection?: string;
  previousReportSection?: string;
}): string {
  const stepTag = params.block.orderNumber
    ? `${params.block.orderNumber}번 조각 (${params.stageIndex + 1}/${params.totalStages}단계)`
    : `${params.stageIndex + 1}/${params.totalStages}단계`;

  const parts: string[] = [
    `[업무 지시서: ${params.taskTitle}]`,
    params.baseInstruction.trim(),
  ];

  if (params.block.rolePrompt) {
    parts.push(`[이번 ${stepTag} 담당 역할]\n${params.block.rolePrompt}`);
  }

  if (params.priorOutputs.length > 0) {
    parts.push(
      `[이전 파이프라인 단계 완료/중단 기록 (이미 수행된 작업은 반복하지 말고 이어서 진행하세요)]\n${clip(params.priorOutputs.join('\n\n---\n\n'), 12_000, 'end')}`
    );
  }

  if (params.workspaceDiffSummary && params.workspaceDiffSummary.trim()) {
    parts.push(
      `[현재 작업 저장소의 실제 변경 내역 (git status / diff 스냅샷)]\n${clip(params.workspaceDiffSummary.trim(), 12_000, 'start')}`
    );
  }

  if (params.stageMode === 'fallback_chain' && params.priorOutputs.length > 0) {
    parts.push(
      '[대타 인계 지침]\n앞 순위 AI가 한도 소진 또는 오류로 중단되어 귀하가 후속 대타로 투입되었습니다. 위 변경 내역과 진행 기록을 확인하고 미완료된 지점부터 이어서 완수해 주세요.'
    );
  } else if (params.priorOutputs.length > 0) {
    parts.push(
      '[릴레이 인계 지침]\n앞 단계 AI의 결과물과 실제 저장소 변경 내역을 바탕으로, 이번 단계에서 맡은 역할과 남은 검증/마무리 작업을 이어서 수행해 주세요.'
    );
  }

  if (params.followUpSection) {
    parts.push(params.followUpSection.trim());
  }
  if (params.previousReportSection) {
    parts.push(params.previousReportSection.trim());
  }

  return parts.filter(Boolean).join('\n\n');
}
