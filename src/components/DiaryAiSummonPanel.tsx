import React, { useRef, useState } from 'react';
import { Bot, Clock, Play, Plus, Send, Sparkles, Trash2 } from 'lucide-react';
import type { AIServiceId, ConnectorProbeResult } from '../modules/controlCenter/types/controlCenter';
import { DIARY_AGENT_LIST } from '../utils/diaryAgent';
import type { DiaryScheduleItem, ScheduleKind, ScheduleRepeat } from '../utils/diaryScheduler';

export interface DiaryChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  agentId?: AIServiceId;
  text: string;
  actionLogs?: Array<{ ok: boolean; text: string }>;
  timestamp: string;
}

interface DiaryAiSummonPanelProps {
  selectedAgent: AIServiceId;
  onSelectAgent: (agentId: AIServiceId) => void;
  connectorMap: Partial<Record<AIServiceId, ConnectorProbeResult>>;
  messages: DiaryChatMessage[];
  busy: boolean;
  onSendPrompt: (text: string) => void;
  onStop: () => void;
  onQuickAction: (kind: 'summarize' | 'notion' | 'scroll_down' | 'suspend_inactive') => void;
  schedules: DiaryScheduleItem[];
  onAddSchedule: (input: {
    title: string;
    kind: ScheduleKind;
    url?: string;
    prompt?: string;
    agentId: AIServiceId;
    scheduleType: ScheduleRepeat;
    time: string;
    intervalMinutes?: number;
  }) => void;
  onToggleSchedule: (id: string) => void;
  onRunScheduleNow: (item: DiaryScheduleItem) => void;
  onDeleteSchedule: (id: string) => void;
  compact?: boolean;
}

export const DiaryAiSummonPanel: React.FC<DiaryAiSummonPanelProps> = ({
  selectedAgent,
  onSelectAgent,
  connectorMap,
  messages,
  busy,
  onSendPrompt,
  onStop,
  onQuickAction,
  schedules,
  onAddSchedule,
  onToggleSchedule,
  onRunScheduleNow,
  onDeleteSchedule,
  compact = false,
}) => {
  const [subTab, setSubTab] = useState<'chat' | 'schedule'>('chat');
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  // 예약 추가 폼 상태
  const [schTitle, setSchTitle] = useState('');
  const [schKind, setSchKind] = useState<ScheduleKind>('ai_prompt');
  const [schRepeat, setSchRepeat] = useState<ScheduleRepeat>('daily');
  const [schTime, setSchTime] = useState('09:00');
  const [schInterval, setSchInterval] = useState('30');
  const [schTarget, setSchTarget] = useState('');

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || busy) return;
    onSendPrompt(trimmed);
    setDraft('');
    requestAnimationFrame(() => {
      if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
    });
  };

  const handleAddSchedule = (event: React.FormEvent) => {
    event.preventDefault();
    const target = schTarget.trim();
    if (!target) return;
    onAddSchedule({
      title: schTitle.trim() || (schKind === 'open_url' ? '사이트 열기' : 'AI 예약 작업'),
      kind: schKind,
      url: schKind === 'open_url' ? target : undefined,
      prompt: schKind === 'ai_prompt' ? target : undefined,
      agentId: selectedAgent,
      scheduleType: schRepeat,
      time: schTime,
      intervalMinutes: schRepeat === 'interval' ? Number(schInterval) || 30 : undefined,
    });
    setSchTitle('');
    setSchTarget('');
  };

  const currentConnector = connectorMap[selectedAgent];
  const isConnected = currentConnector?.connectionStatus === '연결됨';

  return (
    <aside className={`db-ai-panel ${compact ? 'is-compact' : ''}`} aria-label="AI 소환 패널">
      <div className="db-ai-header">
        <div className="db-ai-header-top">
          <span className="db-ai-title">
            <Sparkles size={13} /> AI 소환
          </span>
          <div className="db-ai-subtabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'chat'}
              className={`db-ai-subtab ${subTab === 'chat' ? 'is-active' : ''}`}
              onClick={() => setSubTab('chat')}
            >
              <Bot size={11} /> 대화
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'schedule'}
              className={`db-ai-subtab ${subTab === 'schedule' ? 'is-active' : ''}`}
              onClick={() => setSubTab('schedule')}
            >
              <Clock size={11} /> 예약 ({schedules.filter((s) => s.enabled).length})
            </button>
          </div>
        </div>
        <div className="db-ai-agent-row">
          <span
            className={`db-dot ${isConnected ? 'is-on' : ''}`}
            title={currentConnector ? `${currentConnector.connectionStatus}` : '상태 확인 중'}
          />
          <select
            className="db-ai-select"
            aria-label="대화할 AI 에이전트 선택"
            value={selectedAgent}
            onChange={(e) => onSelectAgent(e.target.value as AIServiceId)}
          >
            {DIARY_AGENT_LIST.map((agent) => {
              const probe = connectorMap[agent.id];
              const status = probe?.connectionStatus ? ` · ${probe.connectionStatus}` : '';
              return (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                  {status}
                </option>
              );
            })}
          </select>
        </div>
      </div>

      {subTab === 'chat' ? (
        <>
          <div className="db-ai-chips">
            <button type="button" className="db-chip" disabled={busy} onClick={() => onQuickAction('summarize')}>
              화면 요약
            </button>
            <button type="button" className="db-chip" disabled={busy} onClick={() => onQuickAction('notion')}>
              노션 열기
            </button>
            <button type="button" className="db-chip" disabled={busy} onClick={() => onQuickAction('scroll_down')}>
              스크롤 ↓
            </button>
            <button type="button" className="db-chip" disabled={busy} onClick={() => onQuickAction('suspend_inactive')}>
              안 쓰는 탭 멈춤
            </button>
          </div>

          <div className="db-ai-messages" ref={listRef}>
            {messages.length === 0 && (
              <div className="db-ai-empty">
                <p>선택한 AI(GPT 등)와 대화하며 브라우저를 조작하거나 예약 작업을 등록할 수 있어요.</p>
                <p className="db-ai-hint">예: &quot;구글에서 오늘 날씨 검색해줘&quot;, &quot;매일 09:00에 노션 열어줘&quot;</p>
              </div>
            )}
            {messages.map((msg) => (
              <div key={msg.id} className={`db-ai-msg is-${msg.role}`}>
                <div className="db-ai-msg-meta">
                  <span>
                    {msg.role === 'user'
                      ? '나'
                      : msg.role === 'system'
                        ? '시스템'
                        : DIARY_AGENT_LIST.find((a) => a.id === msg.agentId)?.badge || 'AI'}
                  </span>
                  <span>{msg.timestamp}</span>
                </div>
                <div className="db-ai-msg-body">{msg.text}</div>
                {msg.actionLogs && msg.actionLogs.length > 0 && (
                  <div className="db-ai-actions">
                    {msg.actionLogs.map((log, idx) => (
                      <div key={idx} className={`db-ai-action-log ${log.ok ? 'is-ok' : 'is-err'}`}>
                        {log.ok ? '✓' : '✕'} {log.text}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <div className="db-ai-msg is-system">
                AI가 생각하고 브라우저를 확인하는 중…{' '}
                <button type="button" className="db-btn-xs" onClick={onStop}>
                  멈춤
                </button>
              </div>
            )}
          </div>

          <form className="db-ai-input-bar" onSubmit={handleSubmit}>
            <textarea
              className="db-ai-textarea"
              rows={2}
              value={draft}
              disabled={busy}
              placeholder="AI에게 지시하거나 물어보세요 (Enter 전송)"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit(e);
                }
              }}
            />
            <button type="submit" className="db-btn db-ai-send" disabled={busy || !draft.trim()} title="전송">
              <Send size={13} />
            </button>
          </form>
        </>
      ) : (
        <div className="db-sch-wrap">
          <form className="db-sch-form" onSubmit={handleAddSchedule}>
            <input
              className="db-sch-input"
              value={schTitle}
              placeholder="예약 이름 (예: 아침 노션 열기)"
              onChange={(e) => setSchTitle(e.target.value)}
            />
            <div className="db-sch-row">
              <select className="db-ai-select" value={schKind} onChange={(e) => setSchKind(e.target.value as ScheduleKind)}>
                <option value="ai_prompt">AI에게 지시</option>
                <option value="open_url">사이트 열기</option>
              </select>
              <select className="db-ai-select" value={schRepeat} onChange={(e) => setSchRepeat(e.target.value as ScheduleRepeat)}>
                <option value="daily">매일</option>
                <option value="once">1회</option>
                <option value="interval">매 N분</option>
              </select>
              {schRepeat === 'interval' ? (
                <input
                  className="db-sch-input"
                  style={{ width: 64 }}
                  type="number"
                  min={1}
                  max={1440}
                  value={schInterval}
                  aria-label="반복 간격(분)"
                  onChange={(e) => setSchInterval(e.target.value)}
                />
              ) : (
                <input
                  className="db-sch-input"
                  style={{ width: 82 }}
                  type="time"
                  value={schTime}
                  aria-label="실행 시각"
                  onChange={(e) => setSchTime(e.target.value)}
                />
              )}
            </div>
            <input
              className="db-sch-input"
              value={schTarget}
              placeholder={schKind === 'open_url' ? '열 사이트 주소 (예: https://www.notion.so/)' : 'AI에게 보낼 명령어'}
              onChange={(e) => setSchTarget(e.target.value)}
            />
            <button type="submit" className="db-btn is-on" disabled={!schTarget.trim()}>
              <Plus size={12} /> 예약 추가
            </button>
          </form>

          <div className="db-sch-list">
            {schedules.length === 0 && <div className="db-ai-empty">등록된 예약이 없어요.</div>}
            {schedules.map((item) => (
              <div key={item.id} className={`db-sch-card ${item.enabled ? '' : 'is-off'}`}>
                <div className="db-sch-card-top">
                  <label className="db-sch-check">
                    <input type="checkbox" checked={item.enabled} onChange={() => onToggleSchedule(item.id)} />
                    <strong>{item.title}</strong>
                  </label>
                  <div className="db-sch-card-btns">
                    <button type="button" className="db-btn-xs" title="지금 실행" onClick={() => onRunScheduleNow(item)}>
                      <Play size={11} />
                    </button>
                    <button type="button" className="db-btn-xs" title="삭제" onClick={() => onDeleteSchedule(item.id)}>
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
                <div className="db-sch-meta">
                  <span>
                    {item.scheduleType === 'interval'
                      ? `매 ${item.intervalMinutes || 30}분`
                      : `${item.scheduleType === 'daily' ? '매일' : '1회'} ${item.time}`}
                  </span>
                  <span>{item.kind === 'open_url' ? '사이트 열기' : `AI: ${DIARY_AGENT_LIST.find((a) => a.id === item.agentId)?.badge || item.agentId}`}</span>
                </div>
                <div className="db-sch-target">{item.kind === 'open_url' ? item.url : item.prompt}</div>
                {item.lastStatus && <div className="db-sch-status">최근: {item.lastStatus}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
};
