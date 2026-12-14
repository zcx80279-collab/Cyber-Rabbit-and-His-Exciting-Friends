import { memo, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  FolderGit2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  assignPipelineOrderNumbers,
  createDefaultCodingWorkspacePolicy,
  createDefaultPipelineConfigs,
  formatPipelinePreview,
  getPipelineNodeCode,
  hydrateCodingWorkspacePolicy,
  hydratePipelineConfigs,
  sanitizePipelineConfig,
} from '../engine/pipelineEngine.ts';
import type {
  AIAgentConfig,
  AIServiceId,
  CodingWorkspacePolicy,
  PipelineAgentBlock,
  PipelineConfigMap,
  PipelineStageMode,
  PipelineTrackId,
  TeamPipelineConfig,
} from '../types/controlCenter.ts';

export interface PipelineControlTabProps {
  agents: AIAgentConfig[];
  pipelineConfigs?: PipelineConfigMap;
  codingWorkspacePolicy?: CodingWorkspacePolicy;
  onSavePipelineConfigs: (next: PipelineConfigMap) => Promise<void>;
  onSaveCodingWorkspacePolicy: (next: CodingWorkspacePolicy) => Promise<void>;
}

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

export const PipelineControlTab = memo(function PipelineControlTab({
  agents,
  pipelineConfigs,
  codingWorkspacePolicy,
  onSavePipelineConfigs,
  onSaveCodingWorkspacePolicy,
}: PipelineControlTabProps) {
  const [draft, setDraft] = useState<PipelineConfigMap>(() =>
    hydratePipelineConfigs(pipelineConfigs)
  );
  const [wsDraft, setWsDraft] = useState<CodingWorkspacePolicy>(() =>
    hydrateCodingWorkspacePolicy(codingWorkspacePolicy)
  );
  const [serverWorkspaceInfo, setServerWorkspaceInfo] = useState<{
    workspaceDir: string;
    isCDrive: boolean;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setDraft(hydratePipelineConfigs(pipelineConfigs));
  }, [pipelineConfigs]);

  useEffect(() => {
    setWsDraft(hydrateCodingWorkspacePolicy(codingWorkspacePolicy));
  }, [codingWorkspacePolicy]);

  useEffect(() => {
    let active = true;
    fetch('/api/control-center/pipeline/workspace-info', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; workspaceDir?: string; isCDrive?: boolean } | null) => {
        if (active && data?.ok && data.workspaceDir) {
          setServerWorkspaceInfo({
            workspaceDir: data.workspaceDir,
            isCDrive: Boolean(data.isCDrive),
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [codingWorkspacePolicy]);

  // 토순이 포함 전체 AI를 모듈로 자유롭게 선택 가능 (숨겨진 AI 번호는 화면에 표시하지 않음)
  const selectableAgents = agents;

  const updateTrack = (
    trackId: PipelineTrackId,
    updater: (prev: TeamPipelineConfig) => TeamPipelineConfig
  ) => {
    setDraft((prev) => ({
      ...prev,
      [trackId]: sanitizePipelineConfig({
        ...updater(prev[trackId]),
        updatedAt: new Date().toISOString(),
      }),
    }));
  };

  const applyCodingPreset = (
    preset: 'anti_claude_fallback' | 'claude_tosuni' | 'anti_claude_relay'
  ) => {
    updateTrack('coding', (prev) => {
      const now = new Date().toISOString();
      if (preset === 'claude_tosuni') {
        return {
          ...prev,
          enabled: true,
          stages: [
            {
              id: uid('stg'),
              label: '1단계 · 개발 작업',
              mode: 'relay_step',
              blocks: [
                {
                  id: uid('blk'),
                  agentId: 'claude',
                  nodeCode: getPipelineNodeCode('claude'),
                  rolePrompt: '지침서를 받아 개발 작업 수행',
                },
              ],
            },
            {
              id: uid('stg'),
              label: '2단계 · 토순이 검수·릴리스',
              mode: 'relay_step',
              blocks: [
                {
                  id: uid('blk'),
                  agentId: 'tosuni',
                  nodeCode: getPipelineNodeCode('tosuni'),
                  rolePrompt: '코드 검수 · 커밋/빌드 확인 후 사용자 보고',
                },
              ],
            },
          ],
          updatedAt: now,
        };
      }
      if (preset === 'anti_claude_relay') {
        return {
          ...prev,
          enabled: true,
          stages: [
            {
              id: uid('stg'),
              label: '1단계 · 1차 개발',
              mode: 'relay_step',
              blocks: [
                {
                  id: uid('blk'),
                  agentId: 'antigravity',
                  nodeCode: getPipelineNodeCode('antigravity'),
                  rolePrompt: '1차 구현 및 구조 작업',
                },
              ],
            },
            {
              id: uid('stg'),
              label: '2단계 · 2차 마무리',
              mode: 'relay_step',
              blocks: [
                {
                  id: uid('blk'),
                  agentId: 'claude',
                  nodeCode: getPipelineNodeCode('claude'),
                  rolePrompt: '변경분 이어받아 검증 및 마무리',
                },
              ],
            },
            {
              id: uid('stg'),
              label: '3단계 · 토순이 검수·릴리스',
              mode: 'relay_step',
              blocks: [
                {
                  id: uid('blk'),
                  agentId: 'tosuni',
                  nodeCode: getPipelineNodeCode('tosuni'),
                  rolePrompt: '코드 검수 · 커밋/빌드 확인 후 사용자 보고',
                },
              ],
            },
          ],
          updatedAt: now,
        };
      }
      return {
        ...prev,
        enabled: true,
        stages: [
          {
            id: uid('stg'),
            label: '1단계 · 우선순위 대타',
            mode: 'fallback_chain',
            blocks: [
              {
                id: uid('blk'),
                agentId: 'antigravity',
                nodeCode: getPipelineNodeCode('antigravity'),
                rolePrompt: '1순위: 지침서를 받아 끝까지 작업',
              },
              {
                id: uid('blk'),
                agentId: 'claude',
                nodeCode: getPipelineNodeCode('claude'),
                rolePrompt: '2순위: 1순위가 한도 소진 등으로 멈추면 이어받아 작업',
              },
            ],
          },
          {
            id: uid('stg'),
            label: '2단계 · 토순이 검수·릴리스',
            mode: 'relay_step',
            blocks: [
              {
                id: uid('blk'),
                agentId: 'tosuni',
                nodeCode: getPipelineNodeCode('tosuni'),
                rolePrompt: '코드 검수 · 커밋/빌드 확인 후 사용자 보고',
              },
            ],
          },
        ],
        updatedAt: now,
      };
    });
  };

  const handleMoveBlock = (
    trackId: PipelineTrackId,
    stageIndex: number,
    blockIndex: number,
    direction: -1 | 1
  ) => {
    updateTrack(trackId, (prev) => {
      const stages = prev.stages.map((s) => ({ ...s, blocks: [...s.blocks] }));
      const stage = stages[stageIndex];
      if (!stage) return prev;

      // 같은 스테이지 안에 블록이 여러 개면 내부 순서 스왑
      if (stage.blocks.length > 1) {
        const targetIdx = blockIndex + direction;
        if (targetIdx >= 0 && targetIdx < stage.blocks.length) {
          const tmp = stage.blocks[blockIndex];
          stage.blocks[blockIndex] = stage.blocks[targetIdx];
          stage.blocks[targetIdx] = tmp;
          return { ...prev, stages };
        }
      }

      // 스테이지 간 순서 이동 (1단계 ↔ 2단계 스왑)
      const targetStageIdx = stageIndex + direction;
      if (targetStageIdx < 0 || targetStageIdx >= stages.length) return prev;
      const tmpStage = stages[stageIndex];
      stages[stageIndex] = stages[targetStageIdx];
      stages[targetStageIdx] = tmpStage;
      return { ...prev, stages };
    });
  };

  const handleAddStage = (trackId: PipelineTrackId, agentId: AIServiceId) => {
    updateTrack(trackId, (prev) => {
      const stages = prev.stages.map((s) => ({ ...s, blocks: [...s.blocks] }));
      const newBlock: PipelineAgentBlock = {
        id: uid('blk'),
        agentId,
        nodeCode: getPipelineNodeCode(agentId),
        rolePrompt:
          agentId === 'tosuni'
            ? trackId === 'coding'
              ? '코드 검수 · 커밋/빌드 확인 후 사용자 보고'
              : '앞 단계 결과 검수 및 사용자 보고용 종합 정리'
            : trackId === 'coding'
              ? '코드 작업 이어받기'
              : '단계별 조사·검토',
      };
      stages.push({
        id: uid('stg'),
        label: `${stages.length + 1}단계`,
        mode: 'relay_step',
        blocks: [newBlock],
      });
      return { ...prev, stages };
    });
  };

  const handleAddBlockToStage = (
    trackId: PipelineTrackId,
    stageIndex: number,
    agentId: AIServiceId
  ) => {
    updateTrack(trackId, (prev) => {
      const stages = prev.stages.map((s, idx) =>
        idx === stageIndex
          ? {
              ...s,
              blocks: [
                ...s.blocks,
                {
                  id: uid('blk'),
                  agentId,
                  nodeCode: getPipelineNodeCode(agentId),
                  rolePrompt:
                    s.mode === 'fallback_chain'
                      ? `${s.blocks.length + 1}순위 대타`
                      : '동시 조사·검토',
                },
              ],
            }
          : { ...s, blocks: [...s.blocks] }
      );
      return { ...prev, stages };
    });
  };

  const handleRemoveBlock = (
    trackId: PipelineTrackId,
    stageIndex: number,
    blockIndex: number
  ) => {
    updateTrack(trackId, (prev) => {
      const stages = prev.stages
        .map((s, sIdx) =>
          sIdx === stageIndex
            ? { ...s, blocks: s.blocks.filter((_, bIdx) => bIdx !== blockIndex) }
            : s
        )
        .filter((s) => s.blocks.length > 0);
      return { ...prev, stages };
    });
  };

  const handleBlockChange = (
    trackId: PipelineTrackId,
    stageIndex: number,
    blockIndex: number,
    patch: Partial<PipelineAgentBlock>
  ) => {
    updateTrack(trackId, (prev) => ({
      ...prev,
      stages: prev.stages.map((s, sIdx) =>
        sIdx === stageIndex
          ? {
              ...s,
              blocks: s.blocks.map((b, bIdx) => {
                if (bIdx !== blockIndex) return b;
                const nextAgentId = patch.agentId ?? b.agentId;
                return {
                  ...b,
                  ...patch,
                  nodeCode: getPipelineNodeCode(nextAgentId),
                };
              }),
            }
          : s
      ),
    }));
  };

  const handleStageModeChange = (
    trackId: PipelineTrackId,
    stageIndex: number,
    mode: PipelineStageMode
  ) => {
    updateTrack(trackId, (prev) => ({
      ...prev,
      stages: prev.stages.map((s, sIdx) =>
        sIdx === stageIndex ? { ...s, mode } : s
      ),
    }));
  };

  const handleSaveAll = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await onSavePipelineConfigs(draft);
      await onSaveCodingWorkspacePolicy(wsDraft);
      setNotice('파이프라인 조립 설정과 작업 저장소 정책이 저장되었습니다.');
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : '저장에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  };

  const nameOf = (id: AIServiceId) =>
    agents.find((a) => a.id === id)?.name ?? id;

  const renderTrackCard = (trackId: PipelineTrackId) => {
    const config = draft[trackId];
    const isCoding = trackId === 'coding';
    const numberedStages = assignPipelineOrderNumbers(config.stages);
    const previewText = formatPipelinePreview(config, agents);

    return (
      <section
        key={trackId}
        className="space-y-3 rounded-xl border border-purple-400/25 bg-[#120e25] p-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`rounded border px-2 py-0.5 text-[11px] font-bold ${
                isCoding
                  ? 'border-fuchsia-400/50 bg-fuchsia-500/20 text-fuchsia-200'
                  : 'border-sky-400/50 bg-sky-500/20 text-sky-200'
              }`}
            >
              {isCoding ? '개발팀' : '일반팀'}
            </span>
            <h4 className="text-xs font-bold text-white">{config.name}</h4>
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) =>
                updateTrack(trackId, (prev) => ({ ...prev, enabled: e.target.checked }))
              }
              className="accent-cyan-400"
            />
            <span>우체통 자동 배정에 적용</span>
          </label>
        </div>

        {/* 시각적 순서 번호 흐름도 (00 우체통 → 1, 2, 3... → 사용자) */}
        <div className="space-y-1.5 rounded-lg border border-cyan-400/25 bg-[#0c091a] px-2.5 py-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-200">
              <span className="font-mono text-[10px] text-amber-300">00</span>
              <span>우체통</span>
            </span>

            {numberedStages.map((stage) => (
              <div key={stage.id} className="inline-flex items-center gap-1.5">
                <ArrowRight className="h-3 w-3 shrink-0 text-slate-500" />
                {stage.mode === 'parallel_group' && stage.blocks.length > 1 ? (
                  <div className="flex flex-col gap-1 rounded-md border border-sky-400/30 bg-sky-500/10 px-2 py-1">
                    {stage.blocks.map((b) => (
                      <span
                        key={b.id}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-100"
                      >
                        <span className="rounded bg-cyan-500/25 px-1 font-mono text-[10px] font-bold text-cyan-200">
                          {b.orderNumber}
                        </span>
                        <span>{nameOf(b.agentId)}</span>
                      </span>
                    ))}
                  </div>
                ) : stage.mode === 'fallback_chain' && stage.blocks.length > 1 ? (
                  <div className="flex flex-col gap-1 rounded-md border border-fuchsia-400/30 bg-fuchsia-500/10 px-2 py-1">
                    {stage.blocks.map((b, idx) => (
                      <span
                        key={b.id}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-fuchsia-100"
                      >
                        <span className="rounded bg-fuchsia-500/25 px-1 font-mono text-[10px] font-bold text-fuchsia-200">
                          {b.orderNumber}
                        </span>
                        <span>{nameOf(b.agentId)}</span>
                        <span className="text-[9.5px] text-fuchsia-300/80">
                          ({idx === 0 ? '1순위' : `${idx + 1}순위 대타`})
                        </span>
                      </span>
                    ))}
                  </div>
                ) : (
                  stage.blocks.map((b) => (
                    <span
                      key={b.id}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium ${
                        b.agentId === 'tosuni'
                          ? 'border-pink-400/40 bg-pink-500/15 text-pink-100'
                          : 'border-cyan-400/35 bg-cyan-500/15 text-cyan-100'
                      }`}
                    >
                      <span className="font-mono text-[10px] font-bold text-cyan-200">
                        {b.orderNumber}
                      </span>
                      <span>{nameOf(b.agentId)}</span>
                    </span>
                  ))
                )}
              </div>
            ))}

            <ArrowRight className="h-3 w-3 shrink-0 text-slate-500" />
            <span className="inline-flex items-center rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-200">
              사용자
            </span>
          </div>
          <div className="text-[10px] text-slate-400 break-words">{previewText}</div>
        </div>

        {isCoding && (
          <div className="space-y-1.5">
            <p className="text-[10.5px] text-slate-300">
              개발팀은 파일 충돌 방지를 위해 동시 실행만 막고, 순차 릴레이와 우선순위 대타를 자유롭게 조합할 수 있습니다. 토순이를 끼워 넣으면 해당 순서에서 코드 검수·빌드 확인을 수행합니다.
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] text-slate-400">빠른 설정:</span>
              <button
                type="button"
                onClick={() => applyCodingPreset('anti_claude_fallback')}
                className="rounded border border-amber-400/40 bg-amber-500/15 px-2 py-1 text-[10.5px] font-medium text-amber-100 hover:bg-amber-500/25 cursor-pointer"
              >
                안티/클로드 대타 → 토순이
              </button>
              <button
                type="button"
                onClick={() => applyCodingPreset('claude_tosuni')}
                className="rounded border border-purple-400/35 bg-purple-500/15 px-2 py-1 text-[10.5px] font-medium text-purple-100 hover:bg-purple-500/25 cursor-pointer"
              >
                1 클로드 → 2 토순이
              </button>
              <button
                type="button"
                onClick={() => applyCodingPreset('anti_claude_relay')}
                className="rounded border border-cyan-400/35 bg-cyan-500/15 px-2 py-1 text-[10.5px] font-medium text-cyan-100 hover:bg-cyan-500/25 cursor-pointer"
              >
                1 안티 → 2 클로드 → 3 토순이
              </button>
            </div>
          </div>
        )}

        {/* 스테이지 & AI 모듈 조각 목록 */}
        <div className="space-y-2">
          {numberedStages.map((stage, sIdx) => (
            <div
              key={stage.id}
              className="space-y-2 rounded-lg border border-purple-400/20 bg-[#181330] p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-purple-200">
                  {stage.label || `${sIdx + 1}단계`}
                </span>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label={`${config.name} ${sIdx + 1}단계 실행 방식`}
                    value={stage.mode}
                    onChange={(e) =>
                      handleStageModeChange(
                        trackId,
                        sIdx,
                        e.target.value as PipelineStageMode
                      )
                    }
                    className="rounded border border-purple-400/30 bg-[#0d0a1c] px-2 py-0.5 text-[11px] text-slate-200 focus:border-purple-400 focus:outline-none"
                  >
                    <option value="relay_step">순차 릴레이 (완료 후 다음 번호로 전달)</option>
                    <option value="fallback_chain">우선순위 대타 (1순위 막히면 다음 대타 투입)</option>
                    {!isCoding && (
                      <option value="parallel_group">동시 실행 묶음 (여러 AI 동시 응답)</option>
                    )}
                  </select>
                  {(stage.mode === 'parallel_group' || stage.mode === 'fallback_chain') && (
                    <button
                      type="button"
                      onClick={() =>
                        handleAddBlockToStage(
                          trackId,
                          sIdx,
                          isCoding ? 'claude' : 'gemini'
                        )
                      }
                      className="inline-flex items-center gap-0.5 rounded border border-purple-400/35 bg-purple-500/15 px-1.5 py-0.5 text-[10.5px] text-purple-100 hover:bg-purple-500/25 cursor-pointer"
                    >
                      <Plus className="h-2.5 w-2.5" />
                      <span>묶음 추가</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                {stage.blocks.map((block, bIdx) => {
                  const matchedAgent = agents.find((a) => a.id === block.agentId);
                  const isConnected = matchedAgent?.connectionStatus === '연결됨';
                  const canMoveUp =
                    (stage.blocks.length > 1 && bIdx > 0) || sIdx > 0;
                  const canMoveDown =
                    (stage.blocks.length > 1 && bIdx < stage.blocks.length - 1) ||
                    sIdx < numberedStages.length - 1;

                  return (
                    <div
                      key={block.id}
                      className="flex flex-wrap items-center gap-2 rounded-md border border-purple-400/25 bg-[#0e0a1e] p-2"
                    >
                      <span className="min-w-[4.2rem] shrink-0 text-[10.5px] font-bold text-cyan-300">
                        {stage.mode === 'fallback_chain' && stage.blocks.length > 1
                          ? `${block.orderNumber}번 · ${bIdx + 1}순위`
                          : `${block.orderNumber}번`}
                      </span>

                      <span
                        title={matchedAgent?.connectionStatus ?? '미연결'}
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          isConnected ? 'bg-emerald-400' : 'bg-rose-400'
                        }`}
                      />

                      <select
                        aria-label="조각 담당 AI 선택"
                        value={block.agentId}
                        onChange={(e) =>
                          handleBlockChange(trackId, sIdx, bIdx, {
                            agentId: e.target.value as AIServiceId,
                          })
                        }
                        className="rounded border border-purple-400/30 bg-[#15102a] px-2 py-1 text-xs font-medium text-white focus:border-purple-400 focus:outline-none"
                      >
                        {selectableAgents.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({a.connectionStatus})
                          </option>
                        ))}
                      </select>

                      <input
                        type="text"
                        value={block.rolePrompt ?? ''}
                        onChange={(e) =>
                          handleBlockChange(trackId, sIdx, bIdx, {
                            rolePrompt: e.target.value,
                          })
                        }
                        placeholder={
                          block.agentId === 'tosuni'
                            ? '검수·종합 기준 (토순이는 어느 위치든 검수/종합 담당)'
                            : '이 순서 조각의 세부 지침 (선택)'
                        }
                        className="min-w-[160px] flex-1 rounded border border-purple-400/25 bg-[#15102a] px-2 py-1 text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                      />

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={!canMoveUp}
                          onClick={() => handleMoveBlock(trackId, sIdx, bIdx, -1)}
                          title="순서 위로"
                          className="rounded border border-purple-400/25 p-1 text-slate-300 hover:bg-purple-500/20 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={!canMoveDown}
                          onClick={() => handleMoveBlock(trackId, sIdx, bIdx, 1)}
                          title="순서 아래로"
                          className="rounded border border-purple-400/25 p-1 text-slate-300 hover:bg-purple-500/20 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={
                            numberedStages.reduce((acc, st) => acc + st.blocks.length, 0) <= 1
                          }
                          onClick={() => handleRemoveBlock(trackId, sIdx, bIdx)}
                          title="조각 제거"
                          className="rounded border border-rose-400/30 p-1 text-rose-300 hover:bg-rose-500/20 disabled:opacity-30 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                handleAddStage(trackId, isCoding ? 'antigravity' : 'gpt')
              }
              className="inline-flex items-center gap-1 rounded border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-500/25 cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              <span>다음 단계 추가</span>
            </button>
            <button
              type="button"
              onClick={() => handleAddStage(trackId, 'tosuni')}
              className="inline-flex items-center gap-1 rounded border border-pink-400/40 bg-pink-500/15 px-2.5 py-1 text-[11px] font-semibold text-pink-100 hover:bg-pink-500/25 cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              <span>토순이 검수 단계 추가</span>
            </button>
          </div>
          <span className="text-[10.5px] text-slate-400">
            00(우체통)부터 순서 번호대로 실행 후 사용자에게 전달됩니다.
          </span>
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-purple-400/25 bg-[#16112c] p-3 text-xs text-slate-300">
        <div className="font-semibold text-purple-100">
          모듈형 AI 파이프라인 제어실
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
          AI 직원들을 모듈 조각처럼 순서 번호대로 끼워 맞춰 파이프라인을 조립합니다.{' '}
          <span className="text-amber-200 font-medium">00(우체통)</span>에서 출발해 각 번호 순서대로 작업을 넘기며, 개발팀은 이전 단계의{' '}
          <span className="text-cyan-200 font-medium">실제 저장소 변경 내역(git diff)</span>을 다음 번호 모듈에 자동 전달합니다.
        </p>
      </div>

      {renderTrackCard('general')}
      {renderTrackCard('coding')}

      {/* 코딩 작업 폴더 */}
      <section className="space-y-3 rounded-xl border border-emerald-400/30 bg-[#101c22] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FolderGit2 className="h-4 w-4 text-emerald-300" />
            <h4 className="text-xs font-bold text-emerald-100">
              코딩 작업 저장소 정책 (작업 폴더 위치)
            </h4>
          </div>
          {serverWorkspaceInfo && (
            <span
              className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                serverWorkspaceInfo.isCDrive
                  ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                  : 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
              }`}
            >
              현재 경로: {serverWorkspaceInfo.workspaceDir}
            </span>
          )}
        </div>

        <div className="space-y-2 text-[11px] text-slate-300">
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="text"
              value={wsDraft.customWorkspaceDir ?? ''}
              onChange={(e) =>
                setWsDraft((prev) => ({
                  ...prev,
                  customWorkspaceDir: e.target.value,
                  updatedAt: new Date().toISOString(),
                }))
              }
              placeholder="비어 있으면 통합 자료실의 프로젝트 모음실(D:\OS 중앙통제실\프로젝트 모음실) 사용"
              className="min-w-[240px] flex-1 rounded border border-emerald-400/30 bg-[#0b1318] px-2.5 py-1.5 text-[11px] text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {notice && (
        <div className="rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-3 py-2 text-xs text-cyan-100">
          {notice}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => {
            setDraft(createDefaultPipelineConfigs());
            setWsDraft(createDefaultCodingWorkspacePolicy());
            setNotice('기본 파이프라인 구성으로 되돌렸습니다. 저장을 눌러 적용하세요.');
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-500/40 bg-slate-700/25 px-3 py-1.5 text-xs text-slate-200 hover:text-white cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>기본값 복원</span>
        </button>

        <button
          type="button"
          disabled={saving}
          onClick={handleSaveAll}
          className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/60 bg-cyan-600/80 px-4 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-40 cursor-pointer"
        >
          <Save className="h-3.5 w-3.5" />
          <span>{saving ? '저장 중...' : '파이프라인 저장'}</span>
        </button>
      </div>
    </div>
  );
});
