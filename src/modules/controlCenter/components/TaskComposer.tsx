import { useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import { readFileAsAttachment } from '../engine/attachmentHelper.ts';
import {
  formatPipelinePreview,
  hydratePipelineConfigs,
  resolvePipelineTrackForTask,
} from '../engine/pipelineEngine.ts';
import type { AIAgentConfig, AIServiceId, ChatAttachment, PipelineConfigMap } from '../types/controlCenter.ts';

export interface ManualTaskParams {
  title: string;
  project: string;
  workerItems: Array<{ agentId: AIServiceId; instruction: string; model?: string }>;
  autoDispatchInstruction?: string;
  priority?: 'urgent' | 'normal' | 'low';
  attachments?: ChatAttachment[];
}

/** 우체통의 '작업 지시서' 작성 양식. 등록한 업무는 보드에 올라갑니다. */
export function TaskComposer({
  agents,
  pipelineConfigs,
  onCreateManualTask,
  onDone,
}: {
  agents: AIAgentConfig[];
  pipelineConfigs?: PipelineConfigMap;
  onCreateManualTask: (params: ManualTaskParams) => unknown;
  onDone: () => void;
}) {
  const [composerTitle, setComposerTitle] = useState('');
  const [composerProject, setComposerProject] = useState('');
  const [composerDirective, setComposerDirective] = useState('');
  const [composerPriority, setComposerPriority] = useState<'auto' | 'urgent' | 'normal' | 'low'>('auto');
  const [selectedWorkerIds, setSelectedWorkerIds] = useState<AIServiceId[]>([]);
  const [workerInstructions, setWorkerInstructions] = useState<
    Partial<Record<AIServiceId, string>>
  >({});
  const [workerModels, setWorkerModels] = useState<
    Partial<Record<AIServiceId, string>>
  >({});
  const [composerBusy, setComposerBusy] = useState(false);
  const [composerAttachments, setComposerAttachments] = useState<ChatAttachment[]>([]);
  const [composerAttachmentError, setComposerAttachmentError] = useState<string | null>(null);

  return (
    <div className="space-y-3">
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold text-purple-200">작업 대상 (필수)</span>
                    <div className="flex flex-wrap gap-1.5">
                      {[['general', '일반'], ['dev', '개발']].map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={composerProject === id}
                          onClick={() => setComposerProject(id)}
                          className={`rounded-md border px-3 py-1 text-xs font-medium cursor-pointer ${
                            composerProject === id
                              ? 'border-cyan-400/70 bg-cyan-500/25 text-cyan-100'
                              : 'border-purple-400/25 bg-[#17122d] text-slate-300 hover:border-purple-400/50'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-purple-200">
                      업무 지시서 제목
                    </label>
                    <input
                      type="text"
                      value={composerTitle}
                      onChange={(e) => setComposerTitle(e.target.value)}
                      placeholder="업무 지시서 제목을 입력하세요"
                      className="w-full rounded-lg border border-purple-400/35 bg-[#0c091a] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-purple-200">
                      지시사항 내용
                    </label>
                    <textarea
                      rows={6}
                      value={composerDirective}
                      onChange={(e) => setComposerDirective(e.target.value)}
                      placeholder="모든 작업자에게 공통으로 전달할 지시사항을 자세히 입력하세요..."
                      className="w-full resize-y rounded-lg border border-purple-400/35 bg-[#0c091a] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-purple-200">
                        첨부파일 ({composerAttachments.length}건)
                      </span>
                      <label className="inline-flex items-center gap-1 rounded border border-purple-400/40 bg-purple-500/15 px-2.5 py-1 text-[11px] font-medium text-purple-100 hover:bg-purple-500/25 cursor-pointer">
                        <Paperclip className="h-3 w-3" />
                        <span>파일 첨부</span>
                        <input
                          type="file"
                          multiple
                          className="hidden"
                          onChange={async (e) => {
                            const files = Array.from(e.target.files ?? []);
                            if (files.length === 0) return;
                            setComposerAttachmentError(null);
                            try {
                              const read = await Promise.all(files.map(readFileAsAttachment));
                              setComposerAttachments((prev) => [...prev, ...read]);
                            } catch (err) {
                              setComposerAttachmentError(
                                err instanceof Error ? err.message : '첨부파일 읽기에 실패했습니다.'
                              );
                            } finally {
                              e.target.value = '';
                            }
                          }}
                        />
                      </label>
                    </div>
                    {composerAttachmentError && (
                      <div className="text-[11px] text-rose-300">{composerAttachmentError}</div>
                    )}
                    {composerAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {composerAttachments.map((att) => (
                          <span
                            key={att.id}
                            className="inline-flex items-center gap-1.5 rounded border border-purple-400/35 bg-[#1a1330] px-2 py-0.5 text-[11px] text-purple-100"
                          >
                            <span className="max-w-[180px] truncate">{att.name}</span>
                            <span className="text-slate-400">({att.sizeBytes}B)</span>
                            <button
                              type="button"
                              aria-label={`${att.name} 첨부 제거`}
                              onClick={() =>
                                setComposerAttachments((prev) =>
                                  prev.filter((item) => item.id !== att.id)
                                )
                              }
                              className="text-slate-400 hover:text-rose-300 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <label className="flex items-center gap-2 text-xs font-semibold text-purple-200">
                    우선순위
                    <select
                      value={composerPriority}
                      onChange={(e) => setComposerPriority(e.target.value as 'auto' | 'urgent' | 'normal' | 'low')}
                      className="rounded border border-purple-400/35 bg-[#0c091a] px-2 py-1 text-xs text-purple-100 focus:border-purple-400 focus:outline-none"
                    >
                      <option value="auto">자동 (구글 AI 분류)</option>
                      <option value="urgent">긴급</option>
                      <option value="normal">보통</option>
                      <option value="low">낮음</option>
                    </select>
                    <span className="font-normal text-slate-400">대기 중인 업무는 이 순서대로 전달됩니다.</span>
                  </label>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-purple-200">
                      작업자 선택 (선택 안 하면 우체통으로 접수 → 자동 배정)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {agents.map((agent) => {
                        const selected = selectedWorkerIds.includes(agent.id);
                        return (
                          <button
                            key={agent.id}
                            type="button"
                            onClick={() =>
                              setSelectedWorkerIds((prev) =>
                                prev.includes(agent.id)
                                  ? prev.filter((id) => id !== agent.id)
                                  : [...prev, agent.id]
                              )
                            }
                            className={`rounded-md border px-3 py-1 text-xs font-medium cursor-pointer ${
                              selected
                                ? 'border-cyan-400/70 bg-cyan-500/25 text-cyan-100'
                                : 'border-purple-400/25 bg-[#17122d] text-slate-300 hover:border-purple-400/50'
                            }`}
                          >
                            {agent.name}
                          </button>
                        );
                      })}
                    </div>
                    {selectedWorkerIds.length === 0 && (() => {
                      const hydrated = hydratePipelineConfigs(pipelineConfigs);
                      const trackId = resolvePipelineTrackForTask({
                        project: composerProject,
                        title: composerTitle,
                        instruction: composerDirective,
                      });
                      const active = hydrated[trackId];
                      if (!active.enabled || active.stages.length === 0) return null;
                      return (
                        <div className="rounded-lg border border-cyan-400/30 bg-[#0d1424] px-2.5 py-1.5 text-[11px] text-cyan-100">
                          <span className="font-semibold text-cyan-300">
                            적용 파이프라인 ({active.name}):
                          </span>{' '}
                          {formatPipelinePreview(active, agents)}
                        </div>
                      );
                    })()}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-purple-400/25 pt-3">
                  <button
                    type="button"
                    onClick={() => onDone()}
                    className="rounded-md border border-slate-500/40 bg-slate-700/25 px-3.5 py-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    disabled={
                      composerBusy ||
                      !composerProject ||
                      (selectedWorkerIds.length === 0 && !composerDirective.trim()) ||
                      (selectedWorkerIds.length > 0 &&
                        !composerDirective.trim() &&
                        selectedWorkerIds.every(
                          (id) => !(workerInstructions[id] ?? '').trim()
                        ))
                    }
                  onClick={async () => {
                    setComposerBusy(true);
                    try {
                      if (selectedWorkerIds.length === 0) {
                        // 지정 AI 없음 → 우체통 접수 후 자동 배정·배달
                        void onCreateManualTask({
                          project: composerProject,
                          title: composerTitle.trim(),
                          workerItems: [],
                          autoDispatchInstruction: composerDirective.trim(),
                          priority: composerPriority === 'auto' ? undefined : composerPriority,
                          attachments: composerAttachments.length > 0 ? composerAttachments : undefined,
                        });
                        setComposerProject('');
                        setComposerTitle('');
                        setComposerDirective('');
                        setComposerPriority('auto');
                        setComposerAttachments([]);
                        setComposerAttachmentError(null);
                        onDone();
                        return;
                      }
                      await onCreateManualTask({
                        project: composerProject,
                        title: composerTitle.trim() || '업무 지시서',
                        workerItems: selectedWorkerIds
                          .map((id) => ({
                            agentId: id,
                            instruction: [
                              composerDirective.trim()
                                ? `[지시사항]\n${composerDirective.trim()}`
                                : '',
                              (workerInstructions[id] ?? '').trim(),
                            ]
                              .filter(Boolean)
                              .join('\n\n'),
                            model: workerModels[id] || undefined,
                          }))
                          .filter((w) => w.instruction.length > 0),
                        priority: composerPriority === 'auto' ? undefined : composerPriority,
                        attachments: composerAttachments.length > 0 ? composerAttachments : undefined,
                      });
                      setComposerAttachments([]);
                      setComposerAttachmentError(null);
                      setComposerProject('');
                      setComposerTitle('');
                      setComposerDirective('');
                        setComposerPriority('auto');
                      setSelectedWorkerIds([]);
                      setWorkerInstructions({});
                      setWorkerModels({});
                      onDone();
                    } finally {
                      setComposerBusy(false);
                    }
                  }}
                  className="rounded border border-emerald-400/60 bg-emerald-600/75 px-3 py-1 text-[10.5px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
                >
                  {selectedWorkerIds.length === 0 ? '우체통 접수 (자동 배정)' : '예약 등록'}
                </button>
              </div>
    </div>
  );
}
