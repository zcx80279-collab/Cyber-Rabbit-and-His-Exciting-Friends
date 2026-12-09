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
  createDefaultCodingWorkspacePolicy,
  createDefaultPipelineConfigs,
  formatPipelinePreview,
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
  const [cleaning, setCleaning] = useState(false);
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

  const selectableAgents = agents.filter((a) => a.id !== 'tosuni');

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

  const applyCodingPreset = (preset: 'anti_claude_relay' | 'claude_anti_relay' | 'anti_claude_fallback') => {
    const now = new Date().toISOString();
    if (preset === 'anti_claude_fallback') {
      updateTrack('coding', (prev) => ({
        ...prev,
        enabled: true,
        stages: [
          {
            id: uid('stg'),
            label: '1순위 → 대타 체인',
            mode: 'fallback_chain',
            blocks: [
              { id: uid('blk'), agentId: 'antigravity', rolePrompt: '1순위 전담 개발' },
              { id: uid('blk'), agentId: 'claude', rolePrompt: '한도/오류 시 2순위 대타 이어받기' },
            ],
          },
        ],
        updatedAt: now,
      }));
      return;
    }

    const first: AIServiceId = preset === 'anti_claude_relay' ? 'antigravity' : 'claude';
    const second: AIServiceId = preset === 'anti_claude_relay' ? 'claude' : 'antigravity';
    updateTrack('coding', (prev) => ({
      ...prev,
      enabled: true,
      stages: [
        {
          id: uid('stg'),
          label: '1단계',
          mode: 'relay_step',
          blocks: [{ id: uid('blk'), agentId: first, rolePrompt: '1차 분석·코드 작성 및 수정' }],
        },
        {
          id: uid('stg'),
          label: '2단계',
          mode: 'relay_step',
          blocks: [{ id: uid('blk'), agentId: second, rolePrompt: '앞 단계 변경분 이어받아 마무리·검증' }],
        },
      ],
      updatedAt: now,
    }));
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
        if (targetIdx < 0 || targetIdx >= stage.blocks.length) return prev;
        const tmp = stage.blocks[blockIndex];
        stage.blocks[blockIndex] = stage.blocks[targetIdx];
        stage.blocks[targetIdx] = tmp;
        return { ...prev, stages };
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

  const handleAddBlock = (trackId: PipelineTrackId, agentId: AIServiceId) => {
    updateTrack(trackId, (prev) => {
      const stages = prev.stages.map((s) => ({ ...s, blocks: [...s.blocks] }));
      const newBlock: PipelineAgentBlock = {
        id: uid('blk'),
        agentId,
        rolePrompt: trackId === 'coding' ? '코드 작업 이어받기' : '공동 조사·검토',
      };
      if (trackId === 'general' && stages[0]?.mode === 'parallel_group') {
        stages[0].blocks.push(newBlock);
      } else if (stages[0]?.mode === 'fallback_chain') {
        stages[0].blocks.push(newBlock);
      } else {
        stages.push({
          id: uid('stg'),
          label: `${stages.length + 1}단계`,
          mode: 'relay_step',
          blocks: [newBlock],
        });
      }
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
              blocks: s.blocks.map((b, bIdx) =>
                bIdx === blockIndex ? { ...b, ...patch } : b
              ),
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

  const handleCleanupEphemeral = async () => {
    setCleaning(true);
    setNotice(null);
    try {
      const res = await fetch('/api/control-center/pipeline/workspace-cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ baseDir: wsDraft.customWorkspaceDir || undefined }),
      });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; removedCount?: number; baseDir?: string }
        | null;
      if (data?.ok) {
        setNotice(`임시 작업 폴더 정리 완료 (${data.removedCount ?? 0}개 삭제 · ${data.baseDir ?? ''})`);
      } else {
        setNotice('임시 작업 폴더 정리에 실패했습니다.');
      }
    } catch {
      setNotice('임시 작업 폴더 정리 요청 중 오류가 발생했습니다.');
    } finally {
      setCleaning(false);
    }
  };

  const renderTrackCard = (trackId: PipelineTrackId) => {
    const config = draft[trackId];
    const isCoding = trackId === 'coding';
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
              {isCoding ? '코딩팀' : '일반팀'}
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

        {/* 실시간 흐름 미리보기 */}
        <div className="flex items-center gap-1.5 rounded-lg border border-cyan-400/25 bg-[#0c091a] px-2.5 py-2 text-[11px] text-cyan-100">
          <span className="shrink-0 font-semibold text-amber-300">우체통</span>
          <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
          <span className="min-w-0 flex-1 break-words font-medium">{previewText}</span>
        </div>

        {isCoding && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10.5px] text-slate-400">빠른 조립:</span>
            <button
              type="button"
              onClick={() => applyCodingPreset('anti_claude_relay')}
              className="rounded border border-fuchsia-400/40 bg-fuchsia-500/15 px-2 py-1 text-[10.5px] font-medium text-fuchsia-100 hover:bg-fuchsia-500/25 cursor-pointer"
            >
              1. 안티 → 2. 클로드 (릴레이)
            </button>
            <button
              type="button"
              onClick={() => applyCodingPreset('claude_anti_relay')}
              className="rounded border border-purple-400/35 bg-purple-500/15 px-2 py-1 text-[10.5px] font-medium text-purple-100 hover:bg-purple-500/25 cursor-pointer"
            >
              1. 클로드 → 2. 안티 (릴레이)
            </button>
            <button
              type="button"
              onClick={() => applyCodingPreset('anti_claude_fallback')}
              className="rounded border border-amber-400/40 bg-amber-500/15 px-2 py-1 text-[10.5px] font-medium text-amber-100 hover:bg-amber-500/25 cursor-pointer"
            >
              1순위 안티 / 대타 클로드
            </button>
          </div>
        )}

        {/* 스테이지 & AI 조각 목록 */}
        <div className="space-y-2">
          {config.stages.map((stage, sIdx) => (
            <div
              key={stage.id}
              className="space-y-2 rounded-lg border border-purple-400/20 bg-[#181330] p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-purple-200">
                  {stage.label || `${sIdx + 1}단계`}
                </span>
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
                  <option value="relay_step">순차 릴레이 (완료 후 다음 단계로 인계)</option>
                  <option value="fallback_chain">우선순위 대타 (1순위 막히면 다음 대타 투입)</option>
                  {!isCoding && (
                    <option value="parallel_group">동시 실행 묶음 (여러 AI 동시 응답)</option>
                  )}
                </select>
              </div>

              <div className="space-y-1.5">
                {stage.blocks.map((block, bIdx) => {
                  const matchedAgent = agents.find((a) => a.id === block.agentId);
                  const isConnected = matchedAgent?.connectionStatus === '연결됨';
                  const canMoveUp = stage.blocks.length > 1 ? bIdx > 0 : sIdx > 0;
                  const canMoveDown =
                    stage.blocks.length > 1
                      ? bIdx < stage.blocks.length - 1
                      : sIdx < config.stages.length - 1;

                  return (
                    <div
                      key={block.id}
                      className="flex flex-wrap items-center gap-2 rounded-md border border-purple-400/25 bg-[#0e0a1e] p-2"
                    >
                      <span className="w-12 shrink-0 text-[10.5px] font-bold text-cyan-300">
                        {stage.mode === 'fallback_chain'
                          ? `${bIdx + 1}순위`
                          : stage.mode === 'parallel_group'
                            ? `묶음 ${bIdx + 1}`
                            : `${sIdx + 1}번`}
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
                        placeholder="이 조각의 세부 역할 (예: 1차 수정, 최종 검증)"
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
                            config.stages.reduce((acc, st) => acc + st.blocks.length, 0) <= 1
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
          <button
            type="button"
            onClick={() =>
              handleAddBlock(trackId, isCoding ? 'antigravity' : 'gpt')
            }
            className="inline-flex items-center gap-1 rounded border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-500/25 cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            <span>AI 조각 끼우기</span>
          </button>

          <label className="flex items-center gap-1.5 text-[11px] text-pink-200 cursor-pointer">
            <input
              type="checkbox"
              checked={config.tosuniGateEnabled}
              onChange={(e) =>
                updateTrack(trackId, (prev) => ({
                  ...prev,
                  tosuniGateEnabled: e.target.checked,
                }))
              }
              className="accent-pink-400"
            />
            <span>
              {isCoding
                ? '마지막 토순이 코드 검수 · 커밋/워크 확인 후 보고'
                : '마지막 토순이 결과 종합 정리 후 보고'}
            </span>
          </label>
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
          AI 직원들을 조각처럼 끼워 순서를 바꾸고, 1번 타자 종료·중단 시{' '}
          <span className="text-cyan-200 font-medium">실제 저장소 변경 내역(git diff)</span>을
          다음 타자에게 자동 전달합니다. 코딩팀은 파일 충돌 방지를 위해 순차 릴레이 또는 우선순위 대타로만 동작합니다.
        </p>
      </div>

      {renderTrackCard('general')}
      {renderTrackCard('coding')}

      {/* C 드라이브 배제 & GitHub 임시 작업 모드 */}
      <section className="space-y-3 rounded-xl border border-emerald-400/30 bg-[#101c22] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FolderGit2 className="h-4 w-4 text-emerald-300" />
            <h4 className="text-xs font-bold text-emerald-100">
              코딩 작업 저장소 정책 (C 드라이브 배제 · GitHub 중심)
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
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={wsDraft.ephemeralGithubMode}
              onChange={(e) =>
                setWsDraft((prev) => ({
                  ...prev,
                  ephemeralGithubMode: e.target.checked,
                  updatedAt: new Date().toISOString(),
                }))
              }
              className="accent-emerald-400"
            />
            <span>
              GitHub 중심 임시 작업 모드 (로컬 저장소를 상시 보관하지 않고 임시 경로에서 작업)
            </span>
          </label>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={wsDraft.autoCleanupOnComplete}
              onChange={(e) =>
                setWsDraft((prev) => ({
                  ...prev,
                  autoCleanupOnComplete: e.target.checked,
                  updatedAt: new Date().toISOString(),
                }))
              }
              className="accent-emerald-400"
            />
            <span>토순이 검수 · 푸시 완료 후 임시 작업 폴더 자동 정리</span>
          </label>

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
              placeholder="비어 있으면 D:\CyberRabbitWorkspace 또는 임시 폴더 사용 (C:\Users 미사용)"
              className="min-w-[240px] flex-1 rounded border border-emerald-400/30 bg-[#0b1318] px-2.5 py-1.5 text-[11px] text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
            />
            <button
              type="button"
              disabled={cleaning}
              onClick={handleCleanupEphemeral}
              className="rounded border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-40 cursor-pointer"
            >
              {cleaning ? '정리 중...' : '임시 폴더 지금 정리'}
            </button>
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
            setNotice('2번 그림 기본 구성(1. 안티 → 2. 클로드)으로 되돌렸습니다. 저장을 눌러 적용하세요.');
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-500/40 bg-slate-700/25 px-3 py-1.5 text-xs text-slate-200 hover:text-white cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>기본값 복원 (2번 그림 구성)</span>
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
