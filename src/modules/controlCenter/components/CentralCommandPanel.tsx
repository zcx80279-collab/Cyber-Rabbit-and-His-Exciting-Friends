import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, Camera, Cpu, Link2, Paperclip, Send, Square, UserCheck, X } from 'lucide-react';
import {
  buildPromptWithAttachments,
  isTextLikeFile,
} from '../engine/attachmentHelper.ts';
import {
  extractActiveMentionQuery,
  filterMentionCandidates,
  formatMentionToken,
  getChiefAgent,
  parseAgentMentions,
} from '../engine/callRoutingPolicy.ts';
import {
  CHAT_MODE_OPTIONS,
  DEFAULT_CHAT_MODE,
  getChatModeMeta,
  resolveAgentSelectedModel,
  shouldSubmitOnEnterKeyDown,
} from '../engine/chatModePolicy.ts';
import { normalizeRank } from '../engine/governancePolicy.ts';
import type {
  AIAgentConfig,
  AIServiceId,
  ChatAttachment,
  ChatMode,
} from '../types/controlCenter.ts';
import { AGENT_ICONS, getConnectionTone } from './controlCenterAssets.ts';

interface CentralCommandPanelProps {
  agents: AIAgentConfig[];
  primaryTargetAgent?: AIAgentConfig;
  chiefAgentId?: AIServiceId;
  isRunning: boolean;
  sessionApproved: boolean;
  selectedModelsByAgent?: Partial<Record<AIServiceId, string>>;
  linkedTask?: { id: string; title: string } | null;
  onClearLinkedTask?: () => void;
  onCallChief: () => void;
  onSelectAgentModel: (agentId: AIServiceId, modelId: string) => void;
  onToggleSessionApproved: (next: boolean) => void;
  onDispatch: (params: {
    commandText: string;
    chatMode: ChatMode;
    linkedTaskId?: string | null;
    maxHops: number;
  }) => void;
  onAbort: () => void;
}

const IME_POST_COMPOSITION_GUARD_MS = 40;

export const CentralCommandPanel = memo(function CentralCommandPanel({
  agents,
  primaryTargetAgent,
  chiefAgentId,
  isRunning,
  sessionApproved,
  selectedModelsByAgent,
  linkedTask,
  onClearLinkedTask,
  onCallChief,
  onSelectAgentModel,
  onToggleSessionApproved,
  onDispatch,
  onAbort,
}: CentralCommandPanelProps) {
  const [commandText, setCommandText] = useState('');
  const [cursorPos, setCursorPos] = useState(0);
  const chatMode = 'chat' as ChatMode;
  const [maxHops, setMaxHops] = useState<number>(4);
  const [highlightMentionIndex, setHighlightMentionIndex] = useState(0);
  const [dismissedMentionAt, setDismissedMentionAt] = useState<number | null>(
    null
  );
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isDirectiveModalOpen, setIsDirectiveModalOpen] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isComposingRef = useRef(false);
  const compositionJustEndedAtRef = useRef(0);

  const resolvedChief = useMemo(
    () =>
      (chiefAgentId
        ? agents.find((a) => a.id === chiefAgentId)
        : undefined) ?? getChiefAgent(agents),
    [agents, chiefAgentId]
  );

  const displayTargetAgent = primaryTargetAgent ?? resolvedChief;
  const isDefaultChiefActive =
    Boolean(resolvedChief) && displayTargetAgent?.id === resolvedChief?.id;

  const { mentionedAgentIds } = useMemo(
    () => parseAgentMentions(commandText, agents),
    [commandText, agents]
  );

  const mentionedAgentsInDraft = useMemo(
    () =>
      mentionedAgentIds
        .map((id) => agents.find((a) => a.id === id))
        .filter((a): a is AIAgentConfig => Boolean(a)),
    [agents, mentionedAgentIds]
  );

  const activeMentionQuery = useMemo(
    () => extractActiveMentionQuery(commandText, cursorPos),
    [commandText, cursorPos]
  );

  const mentionCandidates = useMemo(() => {
    if (!activeMentionQuery) return [];
    if (dismissedMentionAt === activeMentionQuery.startIndex) return [];
    return filterMentionCandidates(agents, activeMentionQuery.query);
  }, [activeMentionQuery, agents, dismissedMentionAt]);

  useEffect(() => {
    setHighlightMentionIndex(0);
  }, [activeMentionQuery?.startIndex, activeMentionQuery?.query]);

  // Identify connected agents in the active outgoing target scope for independent model selectors
  const paidTargetAgents = useMemo(() => {
    const scoped =
      mentionedAgentsInDraft.length > 0
        ? mentionedAgentsInDraft
        : displayTargetAgent
          ? [displayTargetAgent]
          : [];
    return scoped.filter((a) => a.connectionStatus === '연결됨');
  }, [displayTargetAgent, mentionedAgentsInDraft]);

  // Hide unimplemented placeholder selects when live model list is not yet connected
  const selectablePaidTargetAgents = useMemo(
    () =>
      paidTargetAgents.filter(
        (a) => (a.probe?.modelCatalog?.models?.length ?? 0) > 0
      ),
    [paidTargetAgents]
  );

  const activeModeMeta = getChatModeMeta(chatMode);

  const applyMentionCandidate = (agent: AIAgentConfig) => {
    if (!activeMentionQuery) return;
    const token = `${formatMentionToken(agent)} `;
    const before = commandText.slice(0, activeMentionQuery.startIndex);
    const after = commandText.slice(cursorPos);
    const nextText = `${before}${token}${after}`;
    const nextCursor = before.length + token.length;
    setCommandText(nextText);
    setCursorPos(nextCursor);
    setDismissedMentionAt(null);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const submitMessage = () => {
    if (isComposingRef.current) return;
    const trimmed = commandText.trim();
    if (!trimmed || isRunning) return;
    onDispatch({
      commandText: trimmed,
      chatMode,
      linkedTaskId: chatMode === 'work_order' ? linkedTask?.id ?? null : null,
      maxHops,
    });
    setCommandText('');
    setCursorPos(0);
    setDismissedMentionAt(null);
    // Preserve input focus across submits/responses when no approval modal interrupts
    if (sessionApproved) {
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitMessage();
  };

  const connTone = displayTargetAgent
    ? getConnectionTone(displayTargetAgent.connectionStatus)
    : null;

  return (
    <section
      className="cc-panel shrink-0 p-2.5"
      aria-label="관리자 채팅 및 업무 지시 입력"
    >
      <form onSubmit={handleSubmit} className="space-y-2">
        {/* Unified Chat Header Strip */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-purple-400/15 pb-1.5">
          <span className="text-[10.5px] font-semibold text-purple-200/90">
            통합 채팅
          </span>

          {/* Existing Limit & Session Approval Controls */}
          <div className="flex items-center gap-2 text-[10.5px] text-slate-300">
            <label className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="text-slate-400">상한</span>
              <input
                type="number"
                aria-label="호출 횟수 상한"
                min={1}
                max={10}
                value={maxHops}
                onChange={(e) => setMaxHops(Number(e.target.value) || 4)}
                className="w-11 rounded border border-purple-400/30 bg-[#120d24] px-1.5 py-0.5 text-center font-mono text-[10.5px] tabular-nums text-white focus:border-purple-400 focus:outline-none"
              />
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap">
              <input
                type="checkbox"
                checked={sessionApproved}
                onChange={(e) => onToggleSessionApproved(e.target.checked)}
                className="h-3 w-3 accent-purple-500"
              />
              <span>세션 승인</span>
            </label>
          </div>
        </div>

        {/* Linked Work Order Indicator (for attaching follow-ups / revisions without duplicating tasks) */}
        {chatMode === 'work_order' && linkedTask && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-2.5 py-1 text-[10.5px] text-cyan-100">
            <div className="flex min-w-0 items-center gap-1.5">
              <Link2 className="h-3 w-3 shrink-0 text-cyan-300" />
              <span className="truncate">
                연결 업무: <strong>{linkedTask.title}</strong>
              </span>
            </div>
            {onClearLinkedTask && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onClearLinkedTask}
                className="shrink-0 rounded border border-cyan-400/40 bg-[#0f172a] px-1.5 py-0.5 text-[9.5px] text-cyan-200 hover:bg-cyan-500/20 whitespace-nowrap cursor-pointer"
              >
                해제
              </button>
            )}
          </div>
        )}

        {/* Default Single Call Button ('부장 호출') + Current Conversation Target Profile */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onCallChief}
              title="기본 부장 대화(GPT 부장)로 돌아갑니다"
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[10.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                isDefaultChiefActive && mentionedAgentsInDraft.length === 0
                  ? 'border-purple-400 bg-purple-600/35 text-white'
                  : 'border-purple-400/30 bg-[#141028] text-purple-100 hover:border-purple-400/60 hover:text-white'
              }`}
            >
              <UserCheck className="h-3 w-3 shrink-0 text-purple-200" />
              <span>부장 호출</span>
            </button>

            {displayTargetAgent && connTone && (
              <div
                className="inline-flex items-center gap-2 rounded-lg border border-purple-400/25 bg-[#130f26] px-2.5 py-1 text-[10.5px]"
                aria-label="현재 대화 대상"
              >
                <img
                  src={AGENT_ICONS[displayTargetAgent.id]}
                  alt={`${displayTargetAgent.name} 프로필`}
                  className="h-5 w-5 shrink-0 object-contain select-none"
                  draggable={false}
                />
                <span className="text-slate-400 whitespace-nowrap">
                  현재 대화 대상
                </span>
                <span className="font-bold text-white whitespace-nowrap">
                  {displayTargetAgent.name}{' '}
                  <span className="font-medium text-purple-300">
                    {normalizeRank(displayTargetAgent.rank)}
                  </span>
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.2 text-[9.5px] whitespace-nowrap ${connTone.badge}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${connTone.dot}`} />
                  {displayTargetAgent.connectionStatus}
                </span>
              </div>
            )}
          </div>

          {mentionedAgentsInDraft.length > 0 && (
            <div className="inline-flex flex-wrap items-center gap-1 rounded-md border border-cyan-400/40 bg-cyan-500/12 px-2 py-0.5 text-[10px] text-cyan-100">
              <span className="text-cyan-300">@지목 호출:</span>
              {mentionedAgentsInDraft.map((a) => (
                <span key={a.id} className="font-semibold">
                  {a.name}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Independent Per-Agent Model Selector for Paid-Account Connected AI Agents with live models */}
        {selectablePaidTargetAgents.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-400/25 bg-[#151029]/90 px-2.5 py-1.5 text-[10.5px]">
            <span className="inline-flex items-center gap-1 font-semibold text-amber-200 whitespace-nowrap">
              <Cpu className="h-3 w-3 text-amber-300" />
              <span>모델 선택</span>
            </span>

            {selectablePaidTargetAgents.map((agent) => {
              const catalog = agent.probe?.modelCatalog;
              const models = catalog?.models ?? [];
              const resolvedModelId =
                resolveAgentSelectedModel(agent, selectedModelsByAgent) ?? '';
              const canSelectModel =
                Boolean(catalog?.supportsRuntimeSelection) && models.length > 0;

              return (
                <label
                  key={agent.id}
                  className="inline-flex items-center gap-1.5 text-slate-200"
                  title={catalog?.note ?? '직원별 독립 모델 설정'}
                >
                  <span className="text-[10px] font-medium text-purple-200 whitespace-nowrap">
                    {agent.name}
                  </span>
                  <select
                    aria-label={`${agent.name} 모델 선택`}
                    value={resolvedModelId}
                    disabled={!canSelectModel}
                    onChange={(e) =>
                      onSelectAgentModel(agent.id, e.target.value)
                    }
                    className="max-w-[220px] rounded border border-amber-400/35 bg-[#100c20] px-2 py-0.5 font-mono text-[10.5px] text-amber-100 focus:border-amber-400 focus:outline-none disabled:cursor-default disabled:opacity-80"
                  >
                    {models.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
          </div>
        )}

        {/* Command Input & Actions (with @직원명 autocomplete; preserves Korean IME & focus) */}
        <div className="relative flex items-end gap-2">
          {activeMentionQuery && mentionCandidates.length > 0 && (
            <div
              role="listbox"
              aria-label="@직원명 호출 자동완성"
              className="absolute bottom-full left-0 z-30 mb-1.5 w-72 rounded-xl border border-purple-400/45 bg-[#15102b] p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.7)]"
            >
              <div className="border-b border-purple-400/20 px-2 py-1 text-[10px] font-semibold text-purple-200">
                @직원명 호출 (해당 직원만 응답 · 기존 참여자 유지)
              </div>
              <div className="mt-1 space-y-0.5">
                {mentionCandidates.map((agent, idx) => {
                  const isHighlighted = idx === highlightMentionIndex;
                  const agentConnTone = getConnectionTone(agent.connectionStatus);
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applyMentionCandidate(agent);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] cursor-pointer ${
                        isHighlighted
                          ? 'bg-purple-600/35 text-white'
                          : 'text-slate-200 hover:bg-purple-500/20'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <img
                          src={AGENT_ICONS[agent.id]}
                          alt={`${agent.name} 프로필`}
                          className="h-5 w-5 shrink-0 object-contain"
                          draggable={false}
                        />
                        <span className="truncate font-semibold">
                          @{agent.name}
                        </span>
                        <span className="shrink-0 text-[10px] text-purple-300">
                          {normalizeRank(agent.rank)}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-[10px] text-slate-300">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${agentConnTone.dot}`}
                        />
                        {agent.connectionStatus}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={2}
            lang="ko"
            autoComplete="off"
            value={commandText}
            onChange={(e) => {
              const nextVal = e.target.value;
              setCommandText(nextVal);
              // 한글 IME 조합 중에는 커서/멘션 상태 업데이트를 보류하여 입력 지연 및 영문 전환 방지
              if (!isComposingRef.current && !(e.nativeEvent as InputEvent)?.isComposing) {
                setCursorPos(e.target.selectionStart ?? nextVal.length);
                if (dismissedMentionAt !== null) {
                  setDismissedMentionAt(null);
                }
              }
            }}
            onClick={(e) => {
              if (!isComposingRef.current) {
                setCursorPos(e.currentTarget.selectionStart ?? 0);
              }
            }}
            onKeyUp={(e) => {
              if (!isComposingRef.current && !e.nativeEvent.isComposing) {
                setCursorPos(e.currentTarget.selectionStart ?? 0);
              }
            }}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              isComposingRef.current = false;
              compositionJustEndedAtRef.current = Date.now();
              setCursorPos(e.currentTarget.selectionStart ?? e.currentTarget.value.length);
            }}
            onKeyDown={(e) => {
              const compositionJustEnded =
                Date.now() - compositionJustEndedAtRef.current <
                IME_POST_COMPOSITION_GUARD_MS;

              const mentionOpen =
                Boolean(activeMentionQuery) && mentionCandidates.length > 0;
              if (
                mentionOpen &&
                !isComposingRef.current &&
                !e.nativeEvent.isComposing
              ) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setHighlightMentionIndex(
                    (prev) => (prev + 1) % mentionCandidates.length
                  );
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setHighlightMentionIndex(
                    (prev) =>
                      (prev - 1 + mentionCandidates.length) %
                      mentionCandidates.length
                  );
                  return;
                }
                if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                  e.preventDefault();
                  const chosen =
                    mentionCandidates[highlightMentionIndex] ??
                    mentionCandidates[0];
                  if (chosen) {
                    applyMentionCandidate(chosen);
                  }
                  return;
                }
                if (e.key === 'Escape' && activeMentionQuery) {
                  e.preventDefault();
                  setDismissedMentionAt(activeMentionQuery.startIndex);
                  return;
                }
              }

              if (
                shouldSubmitOnEnterKeyDown({
                  key: e.key,
                  shiftKey: e.shiftKey,
                  isComposing: e.nativeEvent.isComposing,
                  keyCode: e.keyCode,
                  composingRefActive: isComposingRef.current,
                  compositionJustEnded,
                })
              ) {
                e.preventDefault();
                const enriched = buildPromptWithAttachments(commandText.trim(), attachments);
                if (enriched) {
                  onDispatch({
                    commandText: enriched,
                    chatMode,
                    linkedTaskId: linkedTask?.id ?? null,
                    maxHops,
                  });
                  setCommandText('');
                  setAttachments([]);
                }
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!isDraggingFile) setIsDraggingFile(true);
            }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setIsDraggingFile(false);
              const files = Array.from(e.dataTransfer.files || []);
              for (const file of files) {
                const isImg = file.type.startsWith('image/');
                const textContent = isTextLikeFile(file.name, file.type)
                  ? await file.text()
                  : undefined;
                const dataUrl = isImg
                  ? await new Promise<string>((resolve) => {
                      const reader = new FileReader();
                      reader.onload = () => resolve(String(reader.result || ''));
                      reader.readAsDataURL(file);
                    })
                  : undefined;
                setAttachments((prev) => [
                  ...prev,
                  {
                    id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    kind: isImg ? 'image' : 'file',
                    name: file.name,
                    mimeType: file.type || 'application/octet-stream',
                    sizeBytes: file.size,
                    dataUrl,
                    textContent,
                    createdAt: new Date().toISOString(),
                  },
                ]);
              }
            }}
            placeholder={
              isDraggingFile
                ? '여기에 사진이나 파일을 놓으면 채팅에 첨부됩니다...'
                : isRunning
                  ? 'AI 응답 중... 다음 메시지를 입력할 수 있습니다.'
                  : `${displayTargetAgent?.name ?? 'GPT'}에게 ${activeModeMeta.placeholder} (@직원명으로 특정 직원 호출 가능)`
            }
            className={`min-h-[44px] max-h-28 flex-1 resize-none rounded-lg border px-3 py-2 text-xs leading-relaxed text-white placeholder:text-slate-500 focus:outline-none ${
              isDraggingFile
                ? 'border-cyan-400 bg-cyan-950/30'
                : 'border-purple-400/30 bg-[#110d22] focus:border-purple-400'
            }`}
          />

          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={async (e) => {
              const files = Array.from(e.target.files || []);
              for (const file of files) {
                const isImg = file.type.startsWith('image/');
                const textContent = isTextLikeFile(file.name, file.type)
                  ? await file.text()
                  : undefined;
                const dataUrl = isImg
                  ? await new Promise<string>((resolve) => {
                      const reader = new FileReader();
                      reader.onload = () => resolve(String(reader.result || ''));
                      reader.readAsDataURL(file);
                    })
                  : undefined;
                setAttachments((prev) => [
                  ...prev,
                  {
                    id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    kind: isImg ? 'image' : 'file',
                    name: file.name,
                    mimeType: file.type || 'application/octet-stream',
                    sizeBytes: file.size,
                    dataUrl,
                    textContent,
                    createdAt: new Date().toISOString(),
                  },
                ]);
              }
              e.target.value = '';
            }}
          />

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              title="지시문 크게 보기 (팝업)"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setIsDirectiveModalOpen(true)}
              className="rounded-lg border border-purple-400/30 bg-purple-500/15 px-2.5 py-2 text-xs font-semibold text-purple-200 transition hover:bg-purple-500/25"
            >
              확대
            </button>
            <button
              type="button"
              title="사진 또는 파일 첨부"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-purple-400/35 bg-[#17122b] px-2.5 text-purple-200 hover:bg-purple-500/20 cursor-pointer"
            >
              <Paperclip className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="화면 캡처 첨부"
              onMouseDown={(e) => e.preventDefault()}
              onClick={async () => {
                try {
                  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
                  const video = document.createElement('video');
                  video.srcObject = stream;
                  await video.play();
                  const canvas = document.createElement('canvas');
                  canvas.width = video.videoWidth || 1280;
                  canvas.height = video.videoHeight || 720;
                  canvas.getContext('2d')?.drawImage(video, 0, 0);
                  stream.getTracks().forEach((t) => t.stop());
                  const dataUrl = canvas.toDataURL('image/png');
                  setAttachments((prev) => [
                    ...prev,
                    {
                      id: `cap-${Date.now()}`,
                      kind: 'screenshot',
                      name: `screenshot-${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.png`,
                      mimeType: 'image/png',
                      sizeBytes: dataUrl.length,
                      dataUrl,
                      createdAt: new Date().toISOString(),
                    },
                  ]);
                } catch {
                  // 사용자가 캡처 취소 시 무시
                }
              }}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-purple-400/35 bg-[#17122b] px-2.5 text-purple-200 hover:bg-purple-500/20 cursor-pointer"
            >
              <Camera className="h-3.5 w-3.5" />
            </button>
            {isRunning && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onAbort}
                className="inline-flex h-10 items-center gap-1 rounded-lg border border-rose-500/60 bg-rose-500/20 px-3 text-xs font-semibold text-rose-200 hover:bg-rose-500/30 whitespace-nowrap cursor-pointer"
              >
                <Square className="h-3.5 w-3.5" />
                <span>중지</span>
              </button>
            )}
            <button
              type="submit"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                if (attachments.length > 0 && commandText.trim().length > 0) {
                  e.preventDefault();
                  const enriched = buildPromptWithAttachments(commandText.trim(), attachments);
                  onDispatch({
                    commandText: enriched,
                    chatMode,
                    linkedTaskId: linkedTask?.id ?? null,
                    maxHops,
                  });
                  setCommandText('');
                  setAttachments([]);
                }
              }}
              disabled={isRunning || (commandText.trim().length === 0 && attachments.length === 0)}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-purple-400/70 bg-purple-600/85 px-3.5 text-xs font-semibold text-white hover:bg-purple-500 disabled:border-purple-400/20 disabled:bg-purple-900/40 disabled:text-slate-400 whitespace-nowrap cursor-pointer"
            >
              <Send className="h-3.5 w-3.5 shrink-0" />
              <span>{isRunning ? '처리 중' : activeModeMeta.submitLabel}</span>
            </button>
          </div>
        </div>
        {attachments.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {attachments.map((att) => (
              <span
                key={att.id}
                className="inline-flex items-center gap-1 rounded border border-cyan-400/35 bg-cyan-500/15 px-2 py-0.5 text-[10.5px] text-cyan-100"
              >
                <span className="max-w-[160px] truncate">{att.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                  className="text-cyan-300 hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </form>

      {isDirectiveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setIsDirectiveModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl border border-purple-400/40 bg-[#120e24] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-purple-100">
                지시문 크게 작성하기 ({displayTargetAgent?.name ?? 'GPT'})
              </h3>
              <button
                type="button"
                onClick={() => setIsDirectiveModalOpen(false)}
                className="rounded-lg border border-purple-400/30 px-2.5 py-1 text-xs text-slate-300 hover:bg-purple-500/20"
              >
                닫기
              </button>
            </div>
            <textarea
              rows={14}
              lang="ko"
              autoFocus
              value={commandText}
              onChange={(e) => setCommandText(e.target.value)}
              placeholder={`${displayTargetAgent?.name ?? 'GPT'}에게 전달할 지시 내용을 자세히 작성하세요...`}
              className="w-full resize-y rounded-xl border border-purple-400/30 bg-[#0b0817] p-3 text-sm leading-relaxed text-white placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
            />
            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsDirectiveModalOpen(false)}
                className="rounded-lg border border-purple-400/30 bg-[#1b1533] px-3.5 py-2 text-xs text-slate-200 hover:bg-[#241c44]"
              >
                취소
              </button>
              <button
                type="button"
                disabled={
                  !commandText.trim() && attachments.length === 0
                }
                onClick={() => {
                  const enriched = buildPromptWithAttachments(
                    commandText.trim(),
                    attachments
                  );
                  if (!enriched) return;
                  onDispatch({
                    commandText: enriched,
                    chatMode,
                    linkedTaskId: linkedTask?.id ?? null,
                    maxHops,
                  });
                  setCommandText('');
                  setAttachments([]);
                  setIsDirectiveModalOpen(false);
                }}
                className="rounded-lg border border-purple-400 bg-purple-600/90 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-40"
              >
                지시 전송
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
});

interface HandoffVerifyModalProps {
  isOpen: boolean;
  agents: AIAgentConfig[];
  isRunning: boolean;
  onClose: () => void;
  onVerifyHandoff: (params: {
    fromAiId: AIServiceId;
    toAiId: AIServiceId;
    messageText: string;
  }) => void;
}

export function HandoffVerifyModal({
  isOpen,
  agents,
  isRunning,
  onClose,
  onVerifyHandoff,
}: HandoffVerifyModalProps) {
  const [handoffFrom, setHandoffFrom] = useState<AIServiceId>('gemini');
  const [handoffTo, setHandoffTo] = useState<AIServiceId>('codex');
  const [handoffText, setHandoffText] = useState(
    '중앙 명령 분석 결과를 전달합니다. 개발팀 검토를 진행해 주세요.'
  );

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = handoffText.trim();
    if (!trimmed || isRunning) return;
    onVerifyHandoff({
      fromAiId: handoffFrom,
      toAiId: handoffTo,
      messageText: trimmed,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06040e]/85 p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="AI 간 메시지 전달 검증"
        className="w-full max-w-lg overflow-hidden rounded-xl border border-purple-400/45 bg-[#151028] text-[#ede9fe] shadow-[0_12px_40px_rgba(0,0,0,0.6)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-purple-400/25 bg-[#1c1535] px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-purple-100">
            <ArrowRightLeft className="h-4 w-4 text-purple-300" />
            <span>AI 간 메시지 전달 검증</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="전달 검증 창 닫기"
            className="rounded-md p-1 text-slate-300 hover:bg-purple-500/20 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 p-4 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300">송신 AI</span>
              <select
                value={handoffFrom}
                onChange={(e) => setHandoffFrom(e.target.value as AIServiceId)}
                disabled={isRunning}
                className="w-full rounded-lg border border-purple-400/30 bg-[#100c20] px-2.5 py-1.5 text-xs text-white"
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.rank})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300">수신 AI</span>
              <select
                value={handoffTo}
                onChange={(e) => setHandoffTo(e.target.value as AIServiceId)}
                disabled={isRunning}
                className="w-full rounded-lg border border-purple-400/30 bg-[#100c20] px-2.5 py-1.5 text-xs text-white"
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.rank})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] text-slate-300">전달할 메시지 내용</span>
            <textarea
              rows={3}
              value={handoffText}
              onChange={(e) => setHandoffText(e.target.value)}
              disabled={isRunning}
              className="w-full rounded-lg border border-purple-400/30 bg-[#100c20] p-2.5 text-xs text-white focus:border-purple-400 focus:outline-none"
            />
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-purple-400/30 bg-[#1b1533] px-3 py-1.5 text-xs text-slate-200 hover:bg-[#241c44] cursor-pointer"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={isRunning || handoffText.trim().length === 0}
              className="rounded-lg border border-purple-400 bg-purple-600/90 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-40 cursor-pointer"
            >
              전달 검증 실행
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
