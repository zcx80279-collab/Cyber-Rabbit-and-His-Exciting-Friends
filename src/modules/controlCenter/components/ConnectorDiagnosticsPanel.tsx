import { useState } from 'react';
import { LogIn, LogOut, RefreshCw, RotateCcw } from 'lucide-react';
import { isAgentPaidConnected, resolveAgentSelectedModel } from '../engine/chatModePolicy.ts';
import { defaultRuntimeBridge } from '../runtime/runtimeBridge.ts';
import type { AIAgentConfig, AIServiceId, RuntimeInfo } from '../types/controlCenter.ts';
import {
  AGENT_ICONS,
  DEPARTMENT_DISPLAY_NAMES,
  getConnectionTone,
} from './controlCenterAssets.ts';

interface ConnectorDiagnosticsPanelProps {
  agents: AIAgentConfig[];
  runtimeInfo: RuntimeInfo | null;
  probing: boolean;
  onRefreshProbe: () => void;
  selectedModelsByAgent?: Partial<Record<AIServiceId, string>>;
  onSelectAgentModel?: (agentId: AIServiceId, modelId: string) => void;
}

export function ConnectorDiagnosticsPanel({
  agents,
  runtimeInfo,
  probing,
  onRefreshProbe,
  selectedModelsByAgent,
  onSelectAgentModel,
}: ConnectorDiagnosticsPanelProps) {
  const [gptBusy, setGptBusy] = useState(false);
  const [gptNotice, setGptNotice] = useState<string | null>(null);

  const runGptAction = async (fn: () => Promise<void>, successMsg: string) => {
    setGptBusy(true);
    setGptNotice(null);
    try {
      await fn();
      setGptNotice(successMsg);
      onRefreshProbe();
    } catch (err) {
      setGptNotice(err instanceof Error ? err.message : '요청 처리에 실패했습니다.');
    } finally {
      setGptBusy(false);
    }
  };
  return (
    <section className="space-y-3 text-[#ede9fe]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-400/25 pb-2.5">
        <div>
          <h3 className="text-sm font-semibold text-purple-100">
            AI 서비스별 공식 연결 검증 및 환경 진단
          </h3>
          <div className="mt-0.5 font-mono text-[11px] text-slate-300">
            현재 실행 환경:{' '}
            {runtimeInfo
              ? `${runtimeInfo.runtimeKind === 'electron-desktop' ? 'Electron 데스크톱' : '웹 미리보기'} (${runtimeInfo.platform})`
              : '확인 중...'}
          </div>
        </div>
        <button
          type="button"
          onClick={onRefreshProbe}
          disabled={probing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/45 bg-purple-600/25 px-3 py-1.5 text-xs font-semibold text-purple-100 hover:bg-purple-600/40 disabled:opacity-50 whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${probing ? 'animate-spin' : ''}`} />
          <span>{probing ? '점검 중...' : '연결 상태 재점검'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {agents.map((agent) => {
          const probe = agent.probe;
          const connTone = getConnectionTone(agent.connectionStatus);
          const catalog = probe?.modelCatalog;
          const modelId = resolveAgentSelectedModel(agent, selectedModelsByAgent);
          const modelLabel = catalog?.models.find((m) => m.id === modelId)?.label;
          const canSelectModel = Boolean(
            onSelectAgentModel && catalog?.supportsRuntimeSelection && catalog.models.length > 0
          );

          return (
            <div
              key={agent.id}
              className="rounded-xl border border-purple-400/25 bg-[#120e24] p-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2 border-b border-purple-400/20 pb-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={AGENT_ICONS[agent.id]}
                    alt={`${agent.name} 아이콘`}
                    className="h-8 w-8 shrink-0 object-contain"
                    draggable={false}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold text-white truncate">
                      <span className="truncate">{agent.name}</span>
                      <span className="text-[11px] font-normal text-purple-300 shrink-0">
                        {agent.rank}
                      </span>
                      {isAgentPaidConnected(agent) && (
                        <span
                          title={
                            agent.probe?.accountTierLabel ??
                            '유료 계정으로 연결됨'
                          }
                          className="shrink-0 rounded border border-amber-400/50 bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-200 whitespace-nowrap"
                        >
                          유료
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {DEPARTMENT_DISPLAY_NAMES[agent.department]} · {agent.id}
                    </div>
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded border px-2 py-0.5 font-mono text-[11px] font-medium ${connTone.badge}`}
                >
                  {agent.connectionStatus}
                </span>
              </div>

              <div className="mt-2 rounded-lg border border-amber-400/25 bg-[#191430] p-2 text-[11px]">
                <label className="flex items-center justify-between gap-2">
                  <span className="shrink-0 font-semibold text-amber-200">작업 모델</span>
                  {canSelectModel ? (
                    <select
                      aria-label={`${agent.name} 작업 모델 선택`}
                      value={modelId ?? ''}
                      onChange={(e) => onSelectAgentModel?.(agent.id, e.target.value)}
                      className="min-w-0 max-w-[240px] rounded border border-amber-400/35 bg-[#100c20] px-2 py-1 font-mono text-[11px] text-amber-100 focus:border-amber-400 focus:outline-none cursor-pointer"
                    >
                      {catalog?.models.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-right font-mono text-slate-300">
                      {modelLabel ? `${modelLabel} (변경 불가)` : '확인 불가 (모델 선택 미지원)'}
                    </span>
                  )}
                </label>
                {catalog?.note && (
                  <div className="mt-1 text-[10.5px] text-slate-400">{catalog.note}</div>
                )}
              </div>

              <div className="mt-2 space-y-1 text-[11px] text-slate-200">
                <div>
                  <span className="text-slate-400">활성 채널: </span>
                  <span className="font-mono text-purple-100">
                    {probe?.activeChannel ?? '없음 (미연결)'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">진단 사유: </span>
                  <span>{probe?.reason ?? '점검 전'}</span>
                </div>
                <div className="text-slate-300">
                  <span className="text-slate-400">구독/인증 안내: </span>
                  <span>{probe?.subscriptionSupportNote ?? '-'}</span>
                </div>
                <div className="flex flex-wrap gap-3 pt-1 font-mono text-[10.5px] text-slate-400 tabular-nums">
                  <span>잔여 한도: {probe?.quota.remainingQuotaLabel ?? '확인 불가'}</span>
                  <span>초기화: {probe?.quota.resetTimeLabel ?? '확인 불가'}</span>
                  <span>세션 호출: {probe?.quota.sessionCallCount ?? 0}회</span>
                </div>
              </div>

              {probe && probe.officialMethods.length > 0 && (
                <div className="mt-2.5 border-t border-purple-400/15 pt-2">
                  <div className="mb-1.5 text-[11px] font-semibold text-purple-200">
                    공식 지원 연결 방식 점검
                  </div>
                  <ul className="space-y-1.5 text-[11px]">
                    {probe.officialMethods.map((m) => (
                      <li
                        key={m.method}
                        className="rounded-lg border border-purple-400/15 bg-[#191430] p-2"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono">
                          <span className="text-purple-100 truncate">
                            [{m.type}] {m.method}
                          </span>
                          <span
                            className={`shrink-0 font-semibold ${
                              m.availableNow ? 'text-emerald-300' : 'text-slate-400'
                            }`}
                          >
                            {m.availableNow ? '사용 가능' : '미감지/불가'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10.5px] text-slate-300">
                          인증: {m.authMode} — {m.note}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {agent.id === 'gpt' && (
                <div className="mt-2.5 border-t border-purple-400/15 pt-2 space-y-1.5">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={gptBusy || probing}
                      onClick={() =>
                        void runGptAction(
                          () => defaultRuntimeBridge.signInGpt(),
                          'ChatGPT 계정 인증을 완료했습니다.'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-purple-400/45 bg-purple-600/25 px-2.5 py-1 text-[11px] font-semibold text-purple-100 hover:bg-purple-600/40 disabled:opacity-50 cursor-pointer"
                    >
                      <LogIn className="h-3 w-3" />
                      <span>{gptBusy ? '진행 중...' : 'ChatGPT 로그인 / 재로그인'}</span>
                    </button>
                    {agent.connectionStatus === '연결됨' && (
                      <button
                        type="button"
                        disabled={gptBusy || probing}
                        onClick={() =>
                          void runGptAction(
                            () => defaultRuntimeBridge.signOutGpt(),
                            'ChatGPT 연결을 해제했습니다.'
                          )
                        }
                        className="inline-flex items-center gap-1 rounded border border-slate-500/45 bg-slate-800/70 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700/70 disabled:opacity-50 cursor-pointer"
                      >
                        <LogOut className="h-3 w-3" />
                        <span>로그아웃</span>
                      </button>
                    )}
                    {probe?.quota.isExhausted && (
                      <button
                        type="button"
                        disabled={gptBusy || probing}
                        onClick={() =>
                          void runGptAction(
                            () => defaultRuntimeBridge.resumeGptAfterLimit(),
                            '한도 차단 상태를 초기화했습니다.'
                          )
                        }
                        className="inline-flex items-center gap-1 rounded border border-amber-400/45 bg-amber-500/15 px-2.5 py-1 text-[11px] text-amber-200 hover:bg-amber-500/25 disabled:opacity-50 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>사용량 확인 후 재시도</span>
                      </button>
                    )}
                  </div>
                  {gptNotice && (
                    <div className="text-[11px] text-purple-200">{gptNotice}</div>
                  )}
                </div>
              )}

              {agent.id === 'gemini' && (
                <div className="mt-2.5 border-t border-purple-400/15 pt-2 space-y-1.5">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={gptBusy || probing}
                      onClick={() =>
                        void runGptAction(async () => {
                          const r = await defaultRuntimeBridge.checkGeminiQuota();
                          if (!r.ok) throw new Error(r.message);
                        }, 'Gemini 한도 정상 (응답 확인됨)')
                      }
                      className="inline-flex items-center gap-1 rounded border border-purple-400/45 bg-purple-600/25 px-2.5 py-1 text-[11px] font-semibold text-purple-100 hover:bg-purple-600/40 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className={`h-3 w-3 ${gptBusy ? 'animate-spin' : ''}`} />
                      <span>{gptBusy ? '확인 중...' : '한도 확인'}</span>
                    </button>
                    {probe?.quota.isExhausted && (
                      <button
                        type="button"
                        disabled={gptBusy || probing}
                        onClick={() =>
                          void runGptAction(
                            () => defaultRuntimeBridge.resumeGeminiAfterLimit(),
                            'Gemini 한도 차단 상태를 초기화했습니다.'
                          )
                        }
                        className="inline-flex items-center gap-1 rounded border border-amber-400/45 bg-amber-500/15 px-2.5 py-1 text-[11px] text-amber-200 hover:bg-amber-500/25 disabled:opacity-50 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>사용량 확인 후 재시도</span>
                      </button>
                    )}
                  </div>
                  {gptNotice && (
                    <div className="text-[11px] text-purple-200">{gptNotice}</div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
