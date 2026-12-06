import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Mail, RefreshCw, Settings } from 'lucide-react';
import { OverviewTab } from './components/OverviewTab';
import { WorkReportModal } from './components/WorkReportModal';
import { ComposeModal, type ComposePayload } from './components/ComposeModal';
import { MailboxTab } from './components/MailboxTab';
import { SettingsTab } from './components/SettingsTab';
import { companionApi } from './services/companionApi';
import {
  loadCompanionSettings,
  loadCompanionToken,
  saveCompanionSettings,
  saveCompanionToken,
} from './services/secureTokenStorage';
import type {
  CompanionSettings,
  CompanionSummary,
  MailboxMessage,
  WorkOrder,
} from './types/companion';

type TabId = 'overview' | 'mailbox' | 'settings';

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('mailbox');
  const [settings, setSettings] = useState<CompanionSettings>(() => loadCompanionSettings());
  const [token, setToken] = useState<string>('');
  const [tokenLoaded, setTokenLoaded] = useState(false);

  const [summary, setSummary] = useState<CompanionSummary | null>(null);
  const [mailbox, setMailbox] = useState<MailboxMessage[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [refreshingUsageId, setRefreshingUsageId] = useState<string | null>(null);
  const [isForeground, setIsForeground] = useState(true);

  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [autoApprove, setAutoApprove] = useState<boolean | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const prevCountsRef = useRef<CompanionSummary['counts'] | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  // Load the saved token from this browser
  useEffect(() => {
    void loadCompanionToken().then((loaded) => {
      setToken(loaded);
      setTokenLoaded(true);
      if (!settings.serverUrl || !loaded) {
        setActiveTab('settings');
      }
    });
  }, [settings.serverUrl]);

  // Track foreground/background state to stop polling in background
  useEffect(() => {
    const onVisibility = () => {
      setIsForeground(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const syncAll = useCallback(
    async (_includeMailbox = false) => {
      if (!settings.serverUrl.trim() || !token.trim()) {
        setIsConnected(false);
        return;
      }
      setSyncing(true);
      try {
        const nextSummary = await companionApi.fetchSummary(settings.serverUrl, token);
        const prev = prevCountsRef.current;
        if (prev) {
          if (nextSummary.counts.pendingApproval > prev.pendingApproval) {
            showToast('새로운 승인/권한 확인 요청이 도착했습니다.');
          } else if (nextSummary.counts.error > prev.error) {
            showToast('작업 오류가 발생했습니다. 업무 탭을 확인해 주세요.');
          } else if (nextSummary.counts.completed > prev.completed) {
            showToast('작업이 최종 완료되었습니다.');
          }
        }
        prevCountsRef.current = nextSummary.counts;
        setSummary(nextSummary);
        setIsConnected(true);
        setSyncError(null);
        setLastSyncedAt(new Date().toLocaleTimeString('ko-KR', { hour12: false }));

        // 우체통이 중심 화면이므로 탭과 상관없이 항상 함께 갱신한다.
        const msgs = await companionApi.fetchMailbox(settings.serverUrl, token);
        setMailbox(msgs);
        void companionApi
          .getAutoApprove(settings.serverUrl, token)
          .then((r) => setAutoApprove(r.enabled === true))
          .catch(() => {});
      } catch (err) {
        setIsConnected(false);
        setSyncError(err instanceof Error ? err.message : 'PC 서버에 연결할 수 없습니다.');
      } finally {
        setSyncing(false);
      }
    },
    [settings.serverUrl, token, activeTab, showToast]
  );

  // Foreground-only polling (10s / 15s / manual)
  useEffect(() => {
    if (!tokenLoaded || !isForeground || !settings.serverUrl || !token) return;

    void syncAll(activeTab === 'mailbox');

    if (settings.pollingIntervalSec === 0) return;
    const timer = window.setInterval(() => {
      void syncAll(activeTab === 'mailbox');
    }, settings.pollingIntervalSec * 1000);

    return () => window.clearInterval(timer);
  }, [tokenLoaded, isForeground, settings.serverUrl, settings.pollingIntervalSec, token, activeTab, syncAll]);

  const runAction = async (fn: () => Promise<unknown>, successMessage: string) => {
    if (!isConnected || actionBusy) return;
    setActionBusy(true);
    try {
      const result = await fn();
      const note = (result as { workOrderNote?: unknown } | null)?.workOrderNote;
      showToast(typeof note === 'string' && note ? note : successMessage);
      await syncAll(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '요청 처리 중 오류가 발생했습니다.');
    } finally {
      setActionBusy(false);
    }
  };

  const selectedOrder: WorkOrder | null =
    summary?.workOrders.find((o) => o.id === selectedOrderId) ?? null;

  return (
    <div className="min-h-dvh flex flex-col bg-[#0b0814] text-slate-100">
      {/* 상단 상태 헤더 */}
      <header className="safe-top sticky top-0 z-30 border-b border-white/10 bg-[#0b0814]/90 px-4 py-3 backdrop-blur-md">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-base font-bold tracking-tight text-white">사이버 토끼 모니터</h1>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs">
              <span
                className={`h-2 w-2 rounded-full ${
                  isConnected ? 'bg-emerald-400' : 'bg-rose-400'
                }`}
              />
              <span className={isConnected ? 'text-emerald-300' : 'text-rose-300'}>
                {isConnected ? 'PC 연결됨' : '연결 끊김'}
              </span>
              {lastSyncedAt && (
                <span className="text-[11px] text-slate-500">· {lastSyncedAt}</span>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={syncing || !settings.serverUrl || !token}
            onClick={() => void syncAll(true)}
            className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-200 active:scale-95 disabled:opacity-40"
            aria-label="새로고침"
          >
            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {syncError && !isConnected && activeTab !== 'settings' && (
          <div className="mt-2 rounded-xl border border-rose-500/30 bg-rose-950/30 px-3 py-1.5 text-[11px] text-rose-200">
            {syncError}
          </div>
        )}
      </header>

      {/* 토스트 알림 */}
      {toast && (
        <div className="fixed top-20 left-4 right-4 z-50 mx-auto max-w-md rounded-xl border border-fuchsia-400/40 bg-[#1a1030]/95 px-3.5 py-2.5 text-xs font-medium text-fuchsia-100 shadow-lg backdrop-blur">
          {toast}
        </div>
      )}

      {/* 메인 콘텐츠 */}
      <main className="mx-auto w-full max-w-lg flex-1 px-4 py-4 pb-24">
        {activeTab === 'overview' && (
          <OverviewTab
            summary={summary}
            isConnected={isConnected}
            refreshingUsageId={refreshingUsageId}
            onRefreshUsage={async (employeeId) => {
              if (!isConnected || refreshingUsageId) return;
              setRefreshingUsageId(employeeId);
              try {
                await companionApi.refreshUsageLimit(settings.serverUrl, token, employeeId);
                showToast(`${employeeId} 사용량을 갱신했습니다.`);
                await syncAll(false);
              } catch (err) {
                showToast(err instanceof Error ? err.message : '사용량 갱신 실패');
              } finally {
                setRefreshingUsageId(null);
              }
            }}
            onSelectWorkOrder={(order) => setSelectedOrderId(order.id)}
          />
        )}

        {activeTab === 'mailbox' && (
          <MailboxTab
            messages={mailbox}
            workOrders={summary?.workOrders ?? []}
            onOpenOrder={(order) => setSelectedOrderId(order.id)}
            isConnected={isConnected}
            busy={actionBusy}
            autoApprove={autoApprove}
            onToggleAutoApprove={(next) =>
              runAction(
                async () => {
                  const r = await companionApi.setAutoApprove(settings.serverUrl, token, next);
                  setAutoApprove(r.enabled === true);
                },
                next ? '우체통 AI 자동 승인을 켰습니다.' : '우체통 AI 자동 승인을 껐습니다.'
              )
            }
            onCompose={() => setComposeOpen(true)}
            onDelete={(id) =>
              runAction(() => companionApi.deleteMailbox(settings.serverUrl, token, id), '편지를 삭제했습니다.')
            }
            onRestart={(orderId) =>
              runAction(
                () => companionApi.restartWorkOrder(settings.serverUrl, token, orderId),
                '업무를 다시 시작했습니다.'
              )
            }
            onComplete={(msg) =>
              runAction(async () => {
                if (msg.workOrderId) {
                  await companionApi.approveWorkOrder(settings.serverUrl, token, msg.workOrderId);
                }
                await companionApi.ackMailbox(settings.serverUrl, token, msg.id);
              }, '업무를 완료 처리했습니다.')
            }
            onAck={(id) =>
              runAction(() => companionApi.ackMailbox(settings.serverUrl, token, id), '메시지를 확인 처리했습니다.')
            }
            onApprove={(id) =>
              runAction(() => companionApi.approveMailbox(settings.serverUrl, token, id), '우체통 요청을 승인했습니다.')
            }
            onReject={(id) =>
              runAction(() => companionApi.rejectMailbox(settings.serverUrl, token, id), '우체통 요청을 반려했습니다.')
            }
          />
        )}

        {activeTab === 'settings' && (
          <SettingsTab
            settings={settings}
            token={token}
            onSave={async (nextSettings, nextToken) => {
              const saved = saveCompanionSettings(nextSettings);
              await saveCompanionToken(nextToken);
              setSettings(saved);
              setToken(nextToken.trim());
            }}
            onTestConnection={async (url, tok) => {
              const info = await companionApi.testConnection(url, tok);
              return `연결 성공 (v${info.appVersion} · ${info.platform})`;
            }}
          />
        )}
      </main>

      {/* 하단 3탭 내비게이션 */}
      <nav className="safe-bottom fixed bottom-0 left-0 right-0 z-30 border-t border-white/10 bg-[#0f0a1d]/95 backdrop-blur-md">
        <div className="mx-auto grid max-w-lg grid-cols-3">
          {[
            { id: 'mailbox' as const, label: '우체통', icon: Mail, badge: summary?.mailboxUnreadCount || 0 },
            { id: 'overview' as const, label: '현황', icon: Activity, badge: summary?.counts.pendingApproval || 0 },
            { id: 'settings' as const, label: '설정', icon: Settings, badge: 0 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex flex-col items-center justify-center py-2.5 text-[11px] font-medium transition ${
                  active ? 'text-fuchsia-300' : 'text-slate-400'
                }`}
              >
                <div className="relative">
                  <Icon className="h-5 w-5" />
                  {tab.badge > 0 && (
                    <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-fuchsia-500 px-1 text-[9px] font-bold text-white">
                      {tab.badge > 99 ? '99+' : tab.badge}
                    </span>
                  )}
                </div>
                <span className="mt-1">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* 보고서 열람 & 원격 제어 모달 */}
      <WorkReportModal
        order={selectedOrder}
        isConnected={isConnected}
        busy={actionBusy}
        onClose={() => setSelectedOrderId(null)}
        onApprove={(id) =>
          runAction(
            () => companionApi.approveWorkOrder(settings.serverUrl, token, id),
            '업무를 최종 승인했습니다.'
          )
        }
        onRevise={(id, revisionRequest) =>
          runAction(
            () => companionApi.reviseWorkOrder(settings.serverUrl, token, id, revisionRequest),
            '수정 요청을 전달했습니다.'
          )
        }
        onGrantPermission={(id) =>
          runAction(
            () => companionApi.grantPermission(settings.serverUrl, token, id),
            '권한을 승인했습니다.'
          )
        }
        onDenyPermission={(id, reason) =>
          runAction(
            () => companionApi.denyPermission(settings.serverUrl, token, id, reason),
            '권한을 거부했습니다.'
          )
        }
        onRestart={(id) =>
          runAction(
            () => companionApi.restartWorkOrder(settings.serverUrl, token, id),
            '업무 재시작을 요청했습니다.'
          )
        }
        onCancel={(id) =>
          runAction(
            () => companionApi.cancelWorkOrder(settings.serverUrl, token, id),
            '업무를 취소했습니다.'
          )
        }
      />

      {/* 편지 쓰기 모달 */}
      <ComposeModal
        open={composeOpen}
        employees={summary?.employees ?? []}
        busy={actionBusy}
        onClose={() => setComposeOpen(false)}
        onSubmit={async (payload: ComposePayload) => {
          if (!isConnected || actionBusy) return false;
          setActionBusy(true);
          try {
            const base = { serverUrl: settings.serverUrl, token };
            if (payload.kind === 'task') {
              const title = payload.subject || payload.body.slice(0, 40);
              if (payload.to) {
                await companionApi.createWorkOrder(base.serverUrl, base.token, {
                  title,
                  instruction: payload.body,
                  assignee: payload.to,
                });
              } else {
                await companionApi.assignWorkOrder(base.serverUrl, base.token, { title, instruction: payload.body });
              }
              showToast('업무 지시를 우체통에 접수했습니다.');
            } else {
              await companionApi.sendMail(base.serverUrl, base.token, {
                to: payload.to,
                kind: payload.kind,
                subject: payload.subject,
                body: payload.body,
              });
              showToast('편지를 보냈습니다.');
            }
            await syncAll(true);
            return true;
          } catch (err) {
            showToast(err instanceof Error ? err.message : '편지를 보내지 못했습니다.');
            return false;
          } finally {
            setActionBusy(false);
          }
        }}
      />
    </div>
  );
}

export default App;
