import type {
  AIAgentConfig,
  AIServiceId,
  CodingWorkspacePolicy,
  PipelineAgentBlock,
  PipelineConfigMap,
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

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createDefaultCodingWorkspacePolicy(): CodingWorkspacePolicy {
  return {
    ephemeralGithubMode: true,
    customWorkspaceDir: null,
    autoCleanupOnComplete: true,
    updatedAt: new Date().toISOString(),
  };
}

export function hydrateCodingWorkspacePolicy(
  raw?: Partial<CodingWorkspacePolicy> | null
): CodingWorkspacePolicy {
  const defaults = createDefaultCodingWorkspacePolicy();
  if (!raw || typeof raw !== 'object') return defaults;
  return {
    ephemeralGithubMode:
      typeof raw.ephemeralGithubMode === 'boolean'
        ? raw.ephemeralGithubMode
        : defaults.ephemeralGithubMode,
    customWorkspaceDir:
      typeof raw.customWorkspaceDir === 'string' && raw.customWorkspaceDir.trim()
        ? raw.customWorkspaceDir.trim()
        : null,
    autoCleanupOnComplete:
      typeof raw.autoCleanupOnComplete === 'boolean'
        ? raw.autoCleanupOnComplete
        : defaults.autoCleanupOnComplete,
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
      stages: [
        {
          id: 'gen_stage_1',
          label: '일반팀 공동 처리',
          mode: 'parallel_group',
          blocks: [
            {
              id: 'gen_block_gpt',
              agentId: 'gpt',
              rolePrompt: '핵심 분석, 기획 및 종합 검토',
            },
            {
              id: 'gen_block_gemini',
              agentId: 'gemini',
              rolePrompt: '자료 조사, 사실 확인 및 보조 정리',
            },
          ],
        },
      ],
      tosuniGateEnabled: true,
      updatedAt: now,
    },
    coding: {
      trackId: 'coding',
      name: '코딩팀 파이프라인',
      enabled: true,
      stages: [
        {
          id: 'code_stage_1',
          label: '1단계',
          mode: 'relay_step',
          blocks: [
            {
              id: 'code_block_1',
              agentId: 'antigravity',
              rolePrompt: '1차 분석·코드 작성 및 수정',
            },
          ],
        },
        {
          id: 'code_stage_2',
          label: '2단계',
          mode: 'relay_step',
          blocks: [
            {
              id: 'code_block_2',
              agentId: 'claude',
              rolePrompt: '앞 단계 변경분 이어받아 마무리·검증',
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
  if (!candidate.agentId || !VALID_AGENT_IDS.has(candidate.agentId)) return null;
  return {
    id: typeof candidate.id === 'string' && candidate.id.trim() ? candidate.id : uid('blk'),
    agentId: candidate.agentId,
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
 * 코딩팀은 동일 저장소 동시 수정 충돌을 방지하기 위해 parallel_group을 허용하지 않고
 * 순차 릴레이(relay_step) 또는 우선순위 대타(fallback_chain)로 정규화합니다.
 */
export function sanitizePipelineConfig(
  config: TeamPipelineConfig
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

  return {
    ...config,
    stages: cleanedStages,
    updatedAt: config.updatedAt || new Date().toISOString(),
  };
}

export function hydratePipelineConfigs(
  raw?: Partial<PipelineConfigMap> | null
): PipelineConfigMap {
  const defaults = createDefaultPipelineConfigs();
  if (!raw || typeof raw !== 'object') return defaults;

  const general = raw.general
    ? sanitizePipelineConfig({
        ...defaults.general,
        ...raw.general,
        trackId: 'general',
      })
    : defaults.general;

  const coding = raw.coding
    ? sanitizePipelineConfig({
        ...defaults.coding,
        ...raw.coding,
        trackId: 'coding',
      })
    : defaults.coding;

  return {
    general: general.stages.length > 0 ? general : defaults.general,
    coding: coding.stages.length > 0 ? coding : defaults.coding,
  };
}

const GENERAL_KEYWORDS_RE = /검색|자료\s*조사|리서치|research|이미지|그림|배너|일러스트|썸네일|기획|요약|정리|구글|google|gmail|캘린더/i;
const CODING_KEYWORDS_RE = /코드|코딩|개발|구현|버그|디버그|수정|빌드|테스트|리팩터|api|배포|커밋|앱|서버|\.(ts|tsx|js|py|json|md)\b/i;

export function resolvePipelineTrackForTask(params: {
  project?: TaskProject | string;
  title?: string;
  instruction?: string;
}): PipelineTrackId {
  if (params.project === 'os' || params.project === 'diary' || params.project === 'lovey') {
    return 'coding';
  }
  const text = `${params.title ?? ''}\n${params.instruction ?? ''}`;
  if (GENERAL_KEYWORDS_RE.test(text) && !CODING_KEYWORDS_RE.test(text)) {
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
  const sanitized = sanitizePipelineConfig(config);
  return {
    trackId: sanitized.trackId,
    stages: sanitized.stages.map((s) => ({
      ...s,
      blocks: s.blocks.map((b) => ({ ...b })),
    })),
    tosuniGateEnabled: sanitized.tosuniGateEnabled,
  };
}

export function formatPipelinePreview(
  config: TeamPipelineConfig,
  agents: ReadonlyArray<AIAgentConfig>
): string {
  const nameOf = (id: AIServiceId) =>
    agents.find((a) => a.id === id)?.name ?? id;

  const stageParts = config.stages.map((stage, idx) => {
    const names = stage.blocks.map((b) => nameOf(b.agentId));
    if (stage.mode === 'parallel_group' && names.length > 1) {
      return `[${names.join(' + ')} 동시]`;
    }
    if (stage.mode === 'fallback_chain' && names.length > 1) {
      return `(${names.map((n, i) => `${i + 1}순위 ${n}`).join(' / 대타 ')})`;
    }
    return `${idx + 1}. ${names.join(', ')}`;
  });

  if (config.tosuniGateEnabled) {
    stageParts.push(config.trackId === 'coding' ? '토순이(검수·릴리스)' : '토순이(종합)');
  }
  stageParts.push('사용자 보고');
  return stageParts.join(' → ');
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
  const parts: string[] = [
    `[업무 지시서: ${params.taskTitle}]`,
    params.baseInstruction.trim(),
  ];

  if (params.block.rolePrompt) {
    parts.push(
      `[이번 조각(${params.stageIndex + 1}/${params.totalStages}단계) 담당 역할]\n${params.block.rolePrompt}`
    );
  }

  if (params.priorOutputs.length > 0) {
    parts.push(
      `[이전 파이프라인 단계 완료/중단 기록 (이미 수행된 작업은 반복하지 말고 이어서 진행하세요)]\n${params.priorOutputs.join('\n\n---\n\n')}`
    );
  }

  if (params.workspaceDiffSummary && params.workspaceDiffSummary.trim()) {
    parts.push(
      `[현재 작업 저장소의 실제 변경 내역 (git status / diff 스냅샷)]\n${params.workspaceDiffSummary.trim()}`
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
