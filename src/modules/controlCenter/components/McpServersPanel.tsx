import { memo, useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  Edit3,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  Trash2,
  Unplug,
  Wrench,
} from 'lucide-react';
import type { AIServiceId } from '../types/controlCenter.ts';
import {
  MCP_PHASE1_AGENTS,
  type McpMetricsReport,
  type McpServerUpsertInput,
  type McpServerView,
  type McpTransportType,
} from '../types/mcp.ts';

const AGENT_LABELS: Record<string, string> = {
  tosuni: '토순이',
  gpt: 'GPT',
  gemini: '제미나이',
  gemini_work: '제미나이 워크',
};

interface KeyValueDraft {
  key: string;
  value: string;
  maskedHint?: string;
  deleted?: boolean;
}

interface ServerFormState {
  editingId: string | null;
  id: string;
  name: string;
  description: string;
  transport: McpTransportType;
  command: string;
  argsText: string;
  cwd: string;
  url: string;
  allowedAgents: AIServiceId[];
  timeoutMs: number;
  idleTimeoutMs: number;
  cacheEnabled: boolean;
  cacheTtlMs: number;
  envRows: KeyValueDraft[];
  headerRows: KeyValueDraft[];
}

function createEmptyForm(): ServerFormState {
  return {
    editingId: null,
    id: '',
    name: '',
    description: '',
    transport: 'stdio',
    command: 'npx',
    argsText: '',
    cwd: '',
    url: '',
    allowedAgents: [...MCP_PHASE1_AGENTS],
    timeoutMs: 30_000,
    idleTimeoutMs: 15 * 60 * 1000,
    cacheEnabled: true,
    cacheTtlMs: 60_000,
    envRows: [],
    headerRows: [],
  };
}

function formatMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatSavingsPct(naive: number, actual: number): string {
  if (naive <= 0) return '-';
  const pct = Math.max(0, Math.min(100, ((naive - actual) / naive) * 100));
  return `${pct.toFixed(1)}%`;
}

export const McpServersPanel = memo(function McpServersPanel() {
  const [servers, setServers] = useState<McpServerView[]>([]);
  const [metrics, setMetrics] = useState<McpMetricsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [expandedServerId, setExpandedServerId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<ServerFormState>(createEmptyForm);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [srvRes, metRes] = await Promise.all([
        fetch('/api/control-center/mcp/servers', { credentials: 'same-origin' }),
        fetch('/api/control-center/mcp/metrics', { credentials: 'same-origin' }),
      ]);
      const srvJson = await srvRes.json();
      const metJson = await metRes.json();
      if (srvJson?.ok && Array.isArray(srvJson.servers)) {
        setServers(srvJson.servers);
      }
      if (metJson?.ok && metJson.report) {
        setMetrics(metJson.report);
      }
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'MCP 정보를 불러오지 못했습니다.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openNewForm = (preset?: 'filesystem' | 'fetch' | 'memory' | 'github' | 'notion') => {
    const base = createEmptyForm();
    if (preset === 'filesystem') {
      base.id = 'filesystem';
      base.name = '로컬 파일시스템';
      base.description = '지정 폴더의 파일 읽기·목록 조회';
      base.command = 'npx';
      base.argsText = '-y\n@modelcontextprotocol/server-filesystem\nD:\\OS 중앙통제실';
    } else if (preset === 'fetch') {
      base.id = 'fetch';
      base.name = '웹 Fetch';
      base.description = '공식 Anthropic 웹 페이지 Fetch 서버 (uvx)';
      base.command = 'uvx';
      base.argsText = 'mcp-server-fetch';
    } else if (preset === 'memory') {
      base.id = 'memory';
      base.name = '지식 그래프 메모리';
      base.description = '로컬 지식 그래프 메모 저장·조회';
      base.command = 'npx';
      base.argsText = '-y\n@modelcontextprotocol/server-memory';
    } else if (preset === 'github') {
      base.id = 'github';
      base.name = 'GitHub (공식 원격)';
      base.description = 'GitHub 공식 원격 MCP 서버 (Streamable HTTP · PAT 인증)';
      base.transport = 'streamable-http';
      base.url = 'https://api.githubcopilot.com/mcp/';
      base.command = '';
      base.argsText = '';
      base.allowedAgents = ['gpt'];
      base.headerRows = [{ key: 'Authorization', value: 'Bearer ' }];
    } else if (preset === 'notion') {
      base.id = 'notion';
      base.name = 'Notion';
      base.description = '공식 Notion 페이지·데이터베이스·개발일지 검색 및 조회';
      base.command = 'npx';
      base.argsText = '-y\n@notionhq/notion-mcp-server';
      base.allowedAgents = ['tosuni', 'gpt', 'gemini', 'gemini_work'];
      base.envRows = [{ key: 'NOTION_TOKEN', value: '' }];
    }
    setForm(base);
    setShowForm(true);
    setMessage(null);
  };

  const openEditForm = (srv: McpServerView) => {
    setForm({
      editingId: srv.id,
      id: srv.id,
      name: srv.name,
      description: srv.description,
      transport: srv.transport,
      command: srv.command || '',
      argsText: (srv.args || []).join('\n'),
      cwd: srv.cwd || '',
      url: srv.url || '',
      allowedAgents: [...srv.allowedAgents],
      timeoutMs: srv.timeoutMs,
      idleTimeoutMs: srv.idleTimeoutMs,
      cacheEnabled: srv.cacheEnabled,
      cacheTtlMs: srv.cacheTtlMs,
      envRows: Object.entries(srv.maskedEnv || {}).map(([key, maskedHint]) => ({
        key,
        value: '',
        maskedHint,
      })),
      headerRows: Object.entries(srv.maskedHeaders || {}).map(([key, maskedHint]) => ({
        key,
        value: '',
        maskedHint,
      })),
    });
    setShowForm(true);
    setMessage(null);
  };

  const handleSaveForm = async () => {
    setBusyId('__form__');
    setMessage(null);
    try {
      const env: Record<string, string | null> = {};
      for (const row of form.envRows) {
        const k = row.key.trim();
        if (!k) continue;
        if (row.deleted) env[k] = null;
        else if (row.value.trim()) env[k] = row.value.trim();
      }
      const headers: Record<string, string | null> = {};
      for (const row of form.headerRows) {
        const k = row.key.trim();
        if (!k) continue;
        if (row.deleted) headers[k] = null;
        else if (row.value.trim()) headers[k] = row.value.trim();
      }

      const payload: McpServerUpsertInput = {
        id: form.id.trim() || undefined,
        name: form.name.trim(),
        description: form.description.trim(),
        transport: form.transport,
        command: form.transport === 'stdio' ? form.command.trim() : undefined,
        args:
          form.transport === 'stdio'
            ? form.argsText
                .split(/\r?\n/)
                .map((s) => s.trim())
                .filter(Boolean)
            : undefined,
        cwd: form.transport === 'stdio' ? form.cwd.trim() || undefined : undefined,
        url: form.transport !== 'stdio' ? form.url.trim() : undefined,
        allowedAgents: form.allowedAgents,
        timeoutMs: form.timeoutMs,
        idleTimeoutMs: form.idleTimeoutMs,
        cacheEnabled: form.cacheEnabled,
        cacheTtlMs: form.cacheTtlMs,
        env,
        headers,
      };

      const endpoint = form.editingId
        ? `/api/control-center/mcp/servers/${encodeURIComponent(form.editingId)}`
        : '/api/control-center/mcp/servers';
      const method = form.editingId ? 'PUT' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || 'MCP 서버 저장에 실패했습니다.');
      }
      setShowForm(false);
      setMessage({ type: 'ok', text: `MCP 서버 '${payload.name}' 저장 완료 (시크릿 DPAPI 암호화 적용)` });
      await loadAll();
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'MCP 서버 저장 실패',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggle = async (srv: McpServerView) => {
    setBusyId(srv.id);
    setMessage(null);
    try {
      const res = await fetch(`/api/control-center/mcp/servers/${encodeURIComponent(srv.id)}/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ enabled: !srv.enabled }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.error || '상태 변경 실패');
      await loadAll();
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : '상태 변경 실패' });
    } finally {
      setBusyId(null);
    }
  };

  const handleConnect = async (srv: McpServerView) => {
    setBusyId(srv.id);
    setMessage(null);
    try {
      const res = await fetch(`/api/control-center/mcp/servers/${encodeURIComponent(srv.id)}/connect`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.error || 'MCP 연결 실패');
      setMessage({
        type: 'ok',
        text: `'${srv.name}' 연결 성공 — 도구 ${json.runtime?.toolsCount ?? 0}개 탐색됨`,
      });
      setExpandedServerId(srv.id);
      await loadAll();
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'MCP 연결 실패' });
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnect = async (srv: McpServerView) => {
    setBusyId(srv.id);
    try {
      await fetch(`/api/control-center/mcp/servers/${encodeURIComponent(srv.id)}/disconnect`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      setMessage({ type: 'ok', text: `'${srv.name}' 연결 해제 및 자식 프로세스 정리 완료` });
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (srv: McpServerView) => {
    setBusyId(srv.id);
    try {
      const res = await fetch(`/api/control-center/mcp/servers/${encodeURIComponent(srv.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.error || '삭제 실패');
      setMessage({ type: 'ok', text: `'${srv.name}' 삭제 완료` });
      await loadAll();
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : '삭제 실패' });
    } finally {
      setBusyId(null);
    }
  };

  const handleClearCache = async () => {
    setBusyId('__cache__');
    try {
      await fetch('/api/control-center/mcp/cache/clear', {
        method: 'POST',
        credentials: 'same-origin',
      });
      setMessage({ type: 'ok', text: 'MCP 도구 응답 캐시를 비웠습니다.' });
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleResetMetrics = async () => {
    setBusyId('__metrics__');
    try {
      await fetch('/api/control-center/mcp/metrics/reset', {
        method: 'POST',
        credentials: 'same-origin',
      });
      setMessage({ type: 'ok', text: '토큰·리소스 비교 기준치를 새로 설정했습니다.' });
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const toggleAllowedAgent = (agentId: AIServiceId) => {
    setForm((prev) => {
      const exists = prev.allowedAgents.includes(agentId);
      return {
        ...prev,
        allowedAgents: exists
          ? prev.allowedAgents.filter((a) => a !== agentId)
          : [...prev.allowedAgents, agentId],
      };
    });
  };

  return (
    <section className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-purple-400/20 pb-2.5">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-purple-100">
            <Wrench className="h-4 w-4 text-purple-300" />
            <span>MCP 서버 관리 (단일 인프로세스 엔진)</span>
          </h3>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
            토순이 · GPT · 제미나이 · 제미나이 워크가 외부 MCP 서버 도구를 사용합니다. 지연 연결·LRU 캐시(lazy-tool), 업무별 자동 선별(justbetter-mcp), 연속 실행(slop-mcp)이 추가 프록시 없이 통합 동작합니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-lg border border-purple-400/35 bg-[#1b1433] px-2.5 py-1.5 text-[11px] text-purple-100 hover:bg-purple-600/25 cursor-pointer"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            <span>새로고침</span>
          </button>
          <button
            type="button"
            onClick={() => openNewForm()}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/45 bg-emerald-500/20 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-100 hover:bg-emerald-500/30 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>MCP 서버 추가</span>
          </button>
        </div>
      </div>

      {message && (
        <div
          className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
            message.type === 'ok'
              ? 'border-emerald-400/40 bg-emerald-500/12 text-emerald-200'
              : 'border-rose-400/45 bg-rose-500/15 text-rose-200'
          }`}
        >
          <span>{message.text}</span>
          <button
            type="button"
            onClick={() => setMessage(null)}
            className="text-[11px] opacity-75 hover:opacity-100 cursor-pointer"
          >
            닫기
          </button>
        </div>
      )}

      {/* Before/After Token & Resource Comparison Card */}
      {metrics && (
        <div className="rounded-xl border border-purple-400/25 bg-[#17122d] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-purple-100">
              <Cpu className="h-3.5 w-3.5 text-cyan-300" />
              <span>도입 전후 비교 — AI별 토큰 & CPU·메모리</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleClearCache()}
                disabled={busyId === '__cache__'}
                className="inline-flex items-center gap-1 rounded border border-purple-400/30 bg-[#1f173b] px-2 py-1 text-[10.5px] text-purple-200 hover:bg-purple-600/25 cursor-pointer"
              >
                <Database className="h-3 w-3" />
                <span>캐시 비우기 ({metrics.cacheStats.size})</span>
              </button>
              <button
                type="button"
                onClick={() => void handleResetMetrics()}
                disabled={busyId === '__metrics__'}
                className="inline-flex items-center gap-1 rounded border border-purple-400/30 bg-[#1f173b] px-2 py-1 text-[10.5px] text-purple-200 hover:bg-purple-600/25 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>기준치 초기화</span>
              </button>
            </div>
          </div>

          {/* CPU & Memory Before/After */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
            <div className="rounded-lg border border-purple-400/20 bg-[#120d24] p-2.5">
              <div className="text-[10px] text-slate-400">도입 전 기준치 (Baseline)</div>
              <div className="mt-1 font-semibold text-slate-200">
                RSS {formatMb(metrics.baseline?.nodeRssBytes ?? 0)}
              </div>
              <div className="text-[10px] text-slate-400">
                Heap {formatMb(metrics.baseline?.nodeHeapUsedBytes ?? 0)} · 자식 0개
              </div>
            </div>
            <div className="rounded-lg border border-cyan-400/25 bg-[#120d24] p-2.5">
              <div className="text-[10px] text-cyan-300">
                현재 본체 ({metrics.current.phase === 'active' ? 'MCP 활성' : '대기 · Lazy'})
              </div>
              <div className="mt-1 font-semibold text-cyan-100">
                RSS {formatMb(metrics.current.nodeRssBytes)}
              </div>
              <div className="text-[10px] text-slate-400">
                Heap {formatMb(metrics.current.nodeHeapUsedBytes)} · CPU{' '}
                {metrics.current.nodeCpuUserMs + metrics.current.nodeCpuSystemMs}ms
              </div>
            </div>
            <div className="rounded-lg border border-emerald-400/25 bg-[#120d24] p-2.5">
              <div className="text-[10px] text-emerald-300">활성 MCP 자식 프로세스</div>
              <div className="mt-1 font-semibold text-emerald-100">
                {metrics.current.activeChildCount}개 · {formatMb(metrics.current.childRssBytes)}
              </div>
              <div className="text-[10px] text-slate-400">
                캐시 적중률 {(metrics.cacheStats.hitRate * 100).toFixed(0)}% (Hit {metrics.cacheStats.hits} / Miss {metrics.cacheStats.misses})
              </div>
            </div>
          </div>

          {/* Per-AI Token Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead>
                <tr className="border-b border-purple-400/20 text-[10px] text-slate-400">
                  <th className="py-1.5 pr-2">AI</th>
                  <th className="py-1.5 px-2">호출 (MCP)</th>
                  <th className="py-1.5 px-2">총 토큰</th>
                  <th className="py-1.5 px-2">전체 주입 가정 vs 선별</th>
                  <th className="py-1.5 px-2">스키마 절감</th>
                  <th className="py-1.5 pl-2">캐시·연속실행 절감</th>
                </tr>
              </thead>
              <tbody>
                {MCP_PHASE1_AGENTS.map((agentId) => {
                  const m = metrics.agents[agentId];
                  const savedExtra = (m?.cacheSavedTokens ?? 0) + (m?.chainSavedTokens ?? 0);
                  return (
                    <tr key={agentId} className="border-b border-purple-400/10 text-slate-200">
                      <td className="py-1.5 pr-2 font-semibold text-purple-100">
                        {AGENT_LABELS[agentId] || agentId}
                      </td>
                      <td className="py-1.5 px-2">
                        {m?.callCount ?? 0} ({m?.mcpEnabledCallCount ?? 0})
                      </td>
                      <td className="py-1.5 px-2">
                        {(m?.totalTokens ?? 0).toLocaleString()}
                        <span className="ml-1 text-[9.5px] text-slate-400">
                          {m?.measurementMode === 'exact' ? '실측' : '추정'}
                        </span>
                      </td>
                      <td className="py-1.5 px-2">
                        {(m?.naiveAllToolsSchemaTokens ?? 0).toLocaleString()} →{' '}
                        <span className="text-emerald-300 font-medium">
                          {(m?.selectedSchemaTokens ?? 0).toLocaleString()}
                        </span>
                      </td>
                      <td className="py-1.5 px-2 text-emerald-300 font-semibold">
                        {formatSavingsPct(
                          m?.naiveAllToolsSchemaTokens ?? 0,
                          m?.selectedSchemaTokens ?? 0
                        )}
                      </td>
                      <td className="py-1.5 pl-2 text-cyan-200">
                        {savedExtra > 0 ? `-${savedExtra.toLocaleString()} tok` : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add/Edit Server Form */}
      {showForm && (
        <div className="rounded-xl border border-purple-400/40 bg-[#1a1333] p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-purple-100">
              {form.editingId ? `MCP 서버 수정 (${form.editingId})` : '새 MCP 서버 등록'}
            </div>
            {!form.editingId && (
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => openNewForm('filesystem')}
                  className="rounded border border-purple-400/30 bg-[#130e24] px-2 py-0.5 text-[10.5px] text-purple-200 hover:bg-purple-600/25 cursor-pointer"
                >
                  프리셋: Filesystem
                </button>
                <button
                  type="button"
                  onClick={() => openNewForm('fetch')}
                  className="rounded border border-purple-400/30 bg-[#130e24] px-2 py-0.5 text-[10.5px] text-purple-200 hover:bg-purple-600/25 cursor-pointer"
                >
                  프리셋: Fetch
                </button>
                <button
                  type="button"
                  onClick={() => openNewForm('memory')}
                  className="rounded border border-purple-400/30 bg-[#130e24] px-2 py-0.5 text-[10.5px] text-purple-200 hover:bg-purple-600/25 cursor-pointer"
                >
                  프리셋: Memory
                </button>
                <button
                  type="button"
                  onClick={() => openNewForm('github')}
                  className="rounded border border-cyan-400/35 bg-[#130e24] px-2 py-0.5 text-[10.5px] text-cyan-200 hover:bg-cyan-600/25 cursor-pointer"
                >
                  프리셋: GitHub
                </button>
                <button
                  type="button"
                  onClick={() => openNewForm('notion')}
                  className="rounded border border-emerald-400/35 bg-[#130e24] px-2 py-0.5 text-[10.5px] text-emerald-200 hover:bg-emerald-600/25 cursor-pointer"
                >
                  프리셋: Notion
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-300">서버 이름 *</span>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="예: 로컬 파일시스템"
                className="w-full rounded-lg border border-purple-400/30 bg-[#120d24] px-2.5 py-1.5 text-xs text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-300">서버 ID (영문·숫자)</span>
              <input
                type="text"
                value={form.id}
                disabled={Boolean(form.editingId)}
                onChange={(e) => setForm((p) => ({ ...p, id: e.target.value }))}
                placeholder="예: filesystem (비우면 자동 생성)"
                className="w-full rounded-lg border border-purple-400/30 bg-[#120d24] px-2.5 py-1.5 text-xs text-white disabled:opacity-60"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-300">전송 방식 (Transport)</span>
              <select
                value={form.transport}
                onChange={(e) =>
                  setForm((p) => ({ ...p, transport: e.target.value as McpTransportType }))
                }
                className="w-full rounded-lg border border-purple-400/30 bg-[#120d24] px-2.5 py-1.5 text-xs text-white"
              >
                <option value="stdio">로컬 Stdio (npx / node / python)</option>
                <option value="streamable-http">원격 Streamable HTTP</option>
                <option value="sse">원격 SSE (레거시)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-300">설명</span>
              <input
                type="text"
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="도구 용도 간단 설명"
                className="w-full rounded-lg border border-purple-400/30 bg-[#120d24] px-2.5 py-1.5 text-xs text-white"
              />
            </label>
          </div>

          {form.transport === 'stdio' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-300">실행 명령어 (command) *</span>
                <input
                  type="text"
                  value={form.command}
                  onChange={(e) => setForm((p) => ({ ...p, command: e.target.value }))}
                  placeholder="npx, node, python, uvx"
                  className="w-full rounded-lg border border-purple-400/30 bg-[#120d24] px-2.5 py-1.5 text-xs text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-300">작업 폴더 (선택)</span>
                <input
                  type="text"
                  value={form.cwd}
                  onChange={(e) => setForm((p) => ({ ...p, cwd: e.target.value }))}
                  placeholder="비우면 기본 작업 경로"
                  className="w-full rounded-lg border border-purple-400/30 bg-[#120d24] px-2.5 py-1.5 text-xs text-white"
                />
              </label>
              <label className="sm:col-span-2 space-y-1">
                <span className="text-[11px] text-slate-300">실행 인자 (줄바꿈으로 구분)</span>
                <textarea
                  rows={3}
                  value={form.argsText}
                  onChange={(e) => setForm((p) => ({ ...p, argsText: e.target.value }))}
                  placeholder={'-y\n@modelcontextprotocol/server-filesystem\nD:\\OS 중앙통제실'}
                  className="w-full rounded-lg border border-purple-400/30 bg-[#120d24] px-2.5 py-1.5 font-mono text-[11px] text-white"
                />
              </label>
            </div>
          ) : (
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300">서버 URL (http:// 또는 https://) *</span>
              <input
                type="url"
                value={form.url}
                onChange={(e) => setForm((p) => ({ ...p, url: e.target.value }))}
                placeholder="https://example.com/mcp"
                className="w-full rounded-lg border border-purple-400/30 bg-[#120d24] px-2.5 py-1.5 text-xs text-white"
              />
            </label>
          )}

          {/* Encrypted Env or Headers */}
          <div className="space-y-1.5 rounded-lg border border-purple-400/20 bg-[#120d24] p-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 text-[11px] font-medium text-purple-200">
                <Shield className="h-3 w-3 text-emerald-300" />
                {form.transport === 'stdio'
                  ? '암호화 환경변수 (Windows DPAPI 저장)'
                  : '암호화 HTTP 헤더 (Windows DPAPI 저장)'}
              </span>
              <button
                type="button"
                onClick={() =>
                  setForm((p) =>
                    p.transport === 'stdio'
                      ? { ...p, envRows: [...p.envRows, { key: '', value: '' }] }
                      : { ...p, headerRows: [...p.headerRows, { key: '', value: '' }] }
                  )
                }
                className="rounded border border-purple-400/30 px-2 py-0.5 text-[10.5px] text-purple-200 hover:bg-purple-600/25 cursor-pointer"
              >
                + 항목 추가
              </button>
            </div>
            {(form.transport === 'stdio' ? form.envRows : form.headerRows).map((row, idx) =>
              row.deleted ? null : (
                <div key={idx} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={row.key}
                    onChange={(e) => {
                      const val = e.target.value;
                      setForm((p) => {
                        const list = p.transport === 'stdio' ? [...p.envRows] : [...p.headerRows];
                        list[idx] = { ...list[idx], key: val };
                        return p.transport === 'stdio' ? { ...p, envRows: list } : { ...p, headerRows: list };
                      });
                    }}
                    placeholder={form.transport === 'stdio' ? 'API_KEY' : 'Authorization'}
                    className="w-1/3 rounded border border-purple-400/25 bg-[#1a1333] px-2 py-1 text-[11px] text-white"
                  />
                  <input
                    type="password"
                    value={row.value}
                    onChange={(e) => {
                      const val = e.target.value;
                      setForm((p) => {
                        const list = p.transport === 'stdio' ? [...p.envRows] : [...p.headerRows];
                        list[idx] = { ...list[idx], value: val };
                        return p.transport === 'stdio' ? { ...p, envRows: list } : { ...p, headerRows: list };
                      });
                    }}
                    placeholder={row.maskedHint ? `저장됨 (${row.maskedHint}) — 변경 시에만 입력` : '비밀 값 입력'}
                    className="flex-1 rounded border border-purple-400/25 bg-[#1a1333] px-2 py-1 text-[11px] text-white"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setForm((p) => {
                        const list = p.transport === 'stdio' ? [...p.envRows] : [...p.headerRows];
                        list[idx] = { ...list[idx], deleted: true };
                        return p.transport === 'stdio' ? { ...p, envRows: list } : { ...p, headerRows: list };
                      })
                    }
                    className="rounded border border-rose-400/30 px-2 py-1 text-[10.5px] text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                  >
                    제거
                  </button>
                </div>
              )
            )}
          </div>

          {/* Allowed AI Agents + Cache Settings */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-slate-300">허용 AI:</span>
              {MCP_PHASE1_AGENTS.map((agentId) => (
                <label key={agentId} className="inline-flex items-center gap-1 text-[11px] text-purple-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.allowedAgents.includes(agentId)}
                    onChange={() => toggleAllowedAgent(agentId)}
                  />
                  <span>{AGENT_LABELS[agentId]}</span>
                </label>
              ))}
            </div>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={form.cacheEnabled}
                onChange={(e) => setForm((p) => ({ ...p, cacheEnabled: e.target.checked }))}
              />
              <span>읽기 도구 응답 캐시 사용 (60초)</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-purple-400/20">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-purple-400/30 px-3 py-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
            >
              취소
            </button>
            <button
              type="button"
              disabled={busyId === '__form__'}
              onClick={() => void handleSaveForm()}
              className="rounded-lg border border-emerald-400/50 bg-emerald-500/25 px-3.5 py-1.5 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/35 cursor-pointer"
            >
              {busyId === '__form__' ? '저장 중...' : '저장'}
            </button>
          </div>
        </div>
      )}

      {/* Server List */}
      <div className="space-y-2.5">
        {servers.length === 0 && !loading ? (
          <div className="rounded-xl border border-dashed border-purple-400/30 bg-[#17122d]/60 p-6 text-center text-xs text-slate-300">
            등록된 MCP 서버가 없습니다. 상단의 <strong>MCP 서버 추가</strong> 버튼을 눌러 로컬 Stdio 또는 원격 HTTP MCP 서버를 연결해 보세요.
          </div>
        ) : (
          servers.map((srv) => {
            const expanded = expandedServerId === srv.id;
            const isBusy = busyId === srv.id;
            const stateBadge =
              srv.runtime.state === 'connected'
                ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                : srv.runtime.state === 'error'
                  ? 'border-rose-400/45 bg-rose-500/15 text-rose-200'
                  : 'border-slate-500/40 bg-slate-700/25 text-slate-300';
            const stateLabel =
              srv.runtime.state === 'connected'
                ? '연결됨'
                : srv.runtime.state === 'error'
                  ? '오류'
                  : '대기 (Lazy)';

            return (
              <div
                key={srv.id}
                className="rounded-xl border border-purple-400/25 bg-[#17122d] p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-xs text-purple-50">{srv.name}</span>
                      <span className="rounded border border-purple-400/25 bg-purple-500/10 px-1.5 py-0.5 font-mono text-[10px] text-purple-200">
                        {srv.id}
                      </span>
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${stateBadge}`}>
                        {stateLabel}
                      </span>
                      <span className="rounded border border-purple-400/20 bg-[#120d24] px-1.5 py-0.5 text-[10px] text-slate-300">
                        {srv.transport}
                      </span>
                      {srv.runtime.toolsCount > 0 && (
                        <span className="rounded border border-cyan-400/30 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] text-cyan-200">
                          도구 {srv.runtime.toolsCount}개{srv.runtime.fromCatalogCache ? ' (캐시)' : ''}
                        </span>
                      )}
                    </div>
                    {srv.description && (
                      <p className="text-[11px] text-slate-300">{srv.description}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-slate-400">
                      <span>
                        허용 AI:{' '}
                        {srv.allowedAgents.length > 0
                          ? srv.allowedAgents.map((a) => AGENT_LABELS[a] || a).join(', ')
                          : '없음'}
                      </span>
                      <span>·</span>
                      <span>{srv.cacheEnabled ? 'LRU 캐시 ON' : '캐시 OFF'}</span>
                      {srv.runtime.pid && (
                        <>
                          <span>·</span>
                          <span>PID {srv.runtime.pid}</span>
                        </>
                      )}
                    </div>
                    {srv.runtime.lastError && (
                      <div className="rounded border border-rose-400/35 bg-rose-500/10 px-2 py-1 text-[10.5px] text-rose-200">
                        최근 오류: {srv.runtime.lastError}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggle(srv)}
                      className={`rounded-lg border px-2 py-1 text-[10.5px] font-semibold cursor-pointer ${
                        srv.enabled
                          ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-100'
                          : 'border-slate-500/40 bg-slate-700/30 text-slate-300'
                      }`}
                    >
                      {srv.enabled ? '활성' : '비활성'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleConnect(srv)}
                      className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-2 py-1 text-[10.5px] text-cyan-100 hover:bg-cyan-500/25 cursor-pointer"
                    >
                      <Plug className="h-3 w-3" />
                      <span>{isBusy ? '처리 중...' : '연결 테스트'}</span>
                    </button>
                    {srv.runtime.state === 'connected' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDisconnect(srv)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/15 px-2 py-1 text-[10.5px] text-amber-100 hover:bg-amber-500/25 cursor-pointer"
                      >
                        <Unplug className="h-3 w-3" />
                        <span>해제</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditForm(srv)}
                      className="rounded-lg border border-purple-400/30 p-1 text-slate-300 hover:text-white cursor-pointer"
                      title="수정"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDelete(srv)}
                      className="rounded-lg border border-rose-400/30 p-1 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                      title="삭제"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {srv.runtime.tools.length > 0 && (
                  <div className="pt-1 border-t border-purple-400/15">
                    <button
                      type="button"
                      onClick={() => setExpandedServerId(expanded ? null : srv.id)}
                      className="inline-flex items-center gap-1 text-[11px] text-purple-200 hover:text-white cursor-pointer"
                    >
                      {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      <span>도구 목록 {expanded ? '접기' : `보기 (${srv.runtime.tools.length}개)`}</span>
                    </button>
                    {expanded && (
                      <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {srv.runtime.tools.map((tool) => (
                          <div
                            key={tool.fullName}
                            className="rounded-lg border border-purple-400/15 bg-[#120d24] p-2 text-[10.5px]"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono font-semibold text-purple-100">{tool.name}</span>
                              <span
                                className={`rounded px-1 text-[9.5px] ${
                                  tool.isMutation
                                    ? 'bg-amber-500/20 text-amber-200'
                                    : 'bg-emerald-500/15 text-emerald-200'
                                }`}
                              >
                                {tool.isMutation ? '쓰기(캐시제외)' : '읽기(캐시)'}
                              </span>
                            </div>
                            {tool.description && (
                              <p className="mt-0.5 text-[10px] text-slate-400 line-clamp-2">
                                {tool.description}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
});
