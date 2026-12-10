import type { Express } from 'express';
import type { McpServerUpsertInput } from '../../src/modules/controlCenter/types/mcp.ts';
import { safeServerLog, sanitizeUserError } from '../controlCenter/security/errorSanitizer.ts';
import { defaultMcpClientManager, type McpClientManager } from './mcpClientManager.ts';

export function installMcpRoutes(
  app: Express,
  manager: McpClientManager = defaultMcpClientManager
): void {
  const registry = manager.getRegistry();
  const cache = manager.getCache();
  const metrics = manager.getMetrics();

  app.get('/api/control-center/mcp/servers', async (_req, res) => {
    try {
      const servers = await manager.listServerViews();
      res.json({ ok: true, servers });
    } catch (err: unknown) {
      safeServerLog('control-center/mcp/servers:list', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('MCP 서버 목록을 불러오지 못했습니다.') });
    }
  });

  app.post('/api/control-center/mcp/servers', async (req, res) => {
    try {
      const input = (req.body ?? {}) as McpServerUpsertInput;
      const saved = await registry.upsertServer(input);
      cache.invalidateServer(saved.id);
      const servers = await manager.listServerViews();
      const view = servers.find((s) => s.id === saved.id) ?? null;
      res.status(201).json({ ok: true, server: view });
    } catch (err: unknown) {
      safeServerLog('control-center/mcp/servers:create', err);
      res.status(400).json({
        ok: false,
        error: sanitizeUserError(err instanceof Error ? err.message : 'MCP 서버 저장에 실패했습니다.'),
      });
    }
  });

  app.put('/api/control-center/mcp/servers/:id', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const input = { ...((req.body ?? {}) as McpServerUpsertInput), id };
      await manager.disconnectServer(id);
      const saved = await registry.upsertServer(input);
      cache.invalidateServer(saved.id);
      const servers = await manager.listServerViews();
      const view = servers.find((s) => s.id === saved.id) ?? null;
      res.json({ ok: true, server: view });
    } catch (err: unknown) {
      safeServerLog('control-center/mcp/servers:update', err);
      res.status(400).json({
        ok: false,
        error: sanitizeUserError(err instanceof Error ? err.message : 'MCP 서버 수정에 실패했습니다.'),
      });
    }
  });

  app.patch('/api/control-center/mcp/servers/:id/toggle', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const enabled = Boolean((req.body as { enabled?: unknown })?.enabled);
      const updated = await registry.setServerEnabled(id, enabled);
      if (!enabled) {
        await manager.disconnectServer(id);
        cache.invalidateServer(id);
      }
      const servers = await manager.listServerViews();
      const view = servers.find((s) => s.id === updated.id) ?? null;
      res.json({ ok: true, server: view });
    } catch (err: unknown) {
      safeServerLog('control-center/mcp/servers:toggle', err);
      res.status(400).json({
        ok: false,
        error: sanitizeUserError(err instanceof Error ? err.message : 'MCP 서버 상태 변경에 실패했습니다.'),
      });
    }
  });

  app.delete('/api/control-center/mcp/servers/:id', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      await manager.disconnectServer(id);
      cache.invalidateServer(id);
      const deleted = await registry.deleteServer(id);
      if (!deleted) {
        res.status(404).json({ ok: false, error: '해당 MCP 서버를 찾을 수 없습니다.' });
        return;
      }
      res.json({ ok: true, deletedId: id });
    } catch (err: unknown) {
      safeServerLog('control-center/mcp/servers:delete', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('MCP 서버 삭제에 실패했습니다.') });
    }
  });

  app.post('/api/control-center/mcp/servers/:id/connect', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const runtime = await manager.connectServer(id);
      res.json({ ok: true, runtime });
    } catch (err: unknown) {
      safeServerLog('control-center/mcp/servers:connect', err);
      res.status(502).json({
        ok: false,
        error: sanitizeUserError(err instanceof Error ? err.message : 'MCP 서버 연결에 실패했습니다.'),
      });
    }
  });

  app.post('/api/control-center/mcp/servers/:id/disconnect', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      await manager.disconnectServer(id);
      res.json({ ok: true });
    } catch (err: unknown) {
      safeServerLog('control-center/mcp/servers:disconnect', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('MCP 서버 연결 해제에 실패했습니다.') });
    }
  });

  app.post('/api/control-center/mcp/cache/clear', (_req, res) => {
    cache.clear();
    res.json({ ok: true, cacheStats: cache.getStats() });
  });

  app.get('/api/control-center/mcp/metrics', async (_req, res) => {
    try {
      const report = await metrics.getReport(manager.getActiveChildPids());
      res.json({ ok: true, report });
    } catch (err: unknown) {
      safeServerLog('control-center/mcp/metrics:get', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('MCP 성능 지표를 불러오지 못했습니다.') });
    }
  });

  app.post('/api/control-center/mcp/metrics/reset', async (_req, res) => {
    try {
      await metrics.reset();
      const report = await metrics.getReport(manager.getActiveChildPids());
      res.json({ ok: true, report });
    } catch (err: unknown) {
      safeServerLog('control-center/mcp/metrics:reset', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('MCP 지표 초기화에 실패했습니다.') });
    }
  });
}
