import type { Express } from 'express';
import { safeServerLog, sanitizeUserError } from '../controlCenter/security/errorSanitizer.ts';
import { sanitizeSecretText } from '../controlCenter/security/secretSanitizer.ts';
import { getSharedNotionService, type NotionWorkspaceService } from './notionService.ts';
import type {
  NotionAiCommandInput,
  NotionEntryPayload,
  NotionUpdateEntryPayload,
} from './types.ts';
import { readDiaryCalendar } from './diaryCalendarFile.ts';

export function installNotionRoutes(
  app: Express,
  serviceOverride?: NotionWorkspaceService
): NotionWorkspaceService {
  const service = serviceOverride || getSharedNotionService();

  app.get('/api/notion/diary-calendar', async (_req, res) => {
    try {
      res.json({ ok: true, items: await readDiaryCalendar() });
    } catch (err: unknown) {
      safeServerLog('notion/diary-calendar', err);
      res.status(500).json({
        ok: false,
        error: '다이어리 달력 파일(diary_calendar_sync.json)을 읽지 못했습니다. Google Drive 실행 상태를 확인해 주세요.',
      });
    }
  });

  app.get('/api/notion/status', async (_req, res) => {
    try {
      const status = await service.checkConnection();
      const settings = await service.getSettings();
      res.json({ ok: true, status, settings });
    } catch (err: unknown) {
      safeServerLog('notion/status', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('노션 연결 상태 확인에 실패했습니다.') });
    }
  });

  app.get('/api/notion/token/status', async (_req, res) => {
    try {
      const status = await service.getTokenStatus();
      const settings = await service.getSettings();
      res.json({ ok: true, status, settings });
    } catch (err: unknown) {
      safeServerLog('notion/token/status', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('토큰 상태 확인에 실패했습니다.') });
    }
  });

  app.post('/api/notion/token', async (req, res) => {
    try {
      const token = typeof req.body?.token === 'string' ? req.body.token : '';
      const saved = await service.saveToken(token);
      const connection = await service.checkConnection();
      res.json({ ok: true, saved, connection });
    } catch (err: unknown) {
      safeServerLog('notion/token/save', err);
      res.status(400).json({
        ok: false,
        error: sanitizeSecretText(err instanceof Error ? err.message : '토큰 저장에 실패했습니다.'),
      });
    }
  });

  app.delete('/api/notion/token', async (_req, res) => {
    try {
      await service.clearToken();
      res.json({ ok: true });
    } catch (err: unknown) {
      safeServerLog('notion/token/delete', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('토큰 삭제에 실패했습니다.') });
    }
  });

  app.patch('/api/notion/settings', async (req, res) => {
    try {
      const settings = await service.updateSettings(req.body || {});
      res.json({ ok: true, settings });
    } catch (err: unknown) {
      safeServerLog('notion/settings', err);
      res.status(400).json({ ok: false, error: sanitizeUserError('설정 저장에 실패했습니다.') });
    }
  });

  app.get('/api/notion/targets', async (_req, res) => {
    try {
      const data = await service.listTargets();
      res.json({ ok: true, ...data });
    } catch (err: unknown) {
      safeServerLog('notion/targets', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('연동 대상 목록 조회에 실패했습니다.') });
    }
  });

  app.post('/api/notion/targets', async (req, res) => {
    try {
      const created = await service.addCustomTarget({
        label: String(req.body?.label || ''),
        url: String(req.body?.url || ''),
      });
      res.json({ ok: true, target: created });
    } catch (err: unknown) {
      safeServerLog('notion/targets/add', err);
      res.status(400).json({
        ok: false,
        error: sanitizeSecretText(err instanceof Error ? err.message : '대상 페이지 추가에 실패했습니다.'),
      });
    }
  });

  app.delete('/api/notion/targets/:id', async (req, res) => {
    try {
      const removed = await service.removeCustomTarget(req.params.id);
      res.json({ ok: true, removed });
    } catch (err: unknown) {
      safeServerLog('notion/targets/delete', err);
      res.status(400).json({
        ok: false,
        error: sanitizeSecretText(err instanceof Error ? err.message : '대상 페이지 삭제에 실패했습니다.'),
      });
    }
  });

  app.get('/api/notion/targets/:id/schema', async (req, res) => {
    try {
      const schema = await service.inspectTarget(req.params.id);
      res.json({ ok: true, schema });
    } catch (err: unknown) {
      safeServerLog('notion/targets/schema', err);
      res.status(400).json({
        ok: false,
        error: sanitizeSecretText(err instanceof Error ? err.message : '데이터베이스 구조 조회에 실패했습니다.'),
      });
    }
  });

  app.get('/api/notion/targets/:id/items', async (req, res) => {
    try {
      const dataSourceId =
        typeof req.query.dataSourceId === 'string' && req.query.dataSourceId.trim()
          ? req.query.dataSourceId.trim()
          : undefined;
      const pageSize = req.query.pageSize ? Number(req.query.pageSize) : 30;
      const data = await service.queryTargetItems(req.params.id, { dataSourceId, pageSize });
      res.json({ ok: true, ...data });
    } catch (err: unknown) {
      safeServerLog('notion/targets/items', err);
      res.status(400).json({
        ok: false,
        error: sanitizeSecretText(err instanceof Error ? err.message : '항목 조회에 실패했습니다.'),
      });
    }
  });

  app.post('/api/notion/entries', async (req, res) => {
    try {
      const payload = req.body as NotionEntryPayload;
      const result = await service.createEntry(payload, 'user');
      res.json({ ok: true, result });
    } catch (err: unknown) {
      safeServerLog('notion/entries/create', err);
      res.status(400).json({
        ok: false,
        error: sanitizeSecretText(err instanceof Error ? err.message : '노션 등록에 실패했습니다.'),
      });
    }
  });

  app.patch('/api/notion/entries/:pageId', async (req, res) => {
    try {
      const payload: NotionUpdateEntryPayload = {
        ...(req.body as Omit<NotionUpdateEntryPayload, 'pageId'>),
        pageId: req.params.pageId,
      };
      const result = await service.updateEntry(payload, 'user');
      res.json({ ok: true, result });
    } catch (err: unknown) {
      safeServerLog('notion/entries/update', err);
      res.status(400).json({
        ok: false,
        error: sanitizeSecretText(err instanceof Error ? err.message : '노션 수정에 실패했습니다.'),
      });
    }
  });

  // ===== Scheduled Jobs =====

  app.get('/api/notion/schedules', async (_req, res) => {
    try {
      const jobs = await service.listScheduledJobs();
      res.json({ ok: true, jobs });
    } catch (err: unknown) {
      safeServerLog('notion/schedules/list', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('예약 목록 조회에 실패했습니다.') });
    }
  });

  app.post('/api/notion/schedules', async (req, res) => {
    try {
      const job = await service.scheduleEntry(req.body, 'user');
      res.json({ ok: true, job });
    } catch (err: unknown) {
      safeServerLog('notion/schedules/create', err);
      res.status(400).json({
        ok: false,
        error: sanitizeSecretText(err instanceof Error ? err.message : '예약 등록에 실패했습니다.'),
      });
    }
  });

  app.patch('/api/notion/schedules/:id', async (req, res) => {
    try {
      const job = await service.updateScheduledJob(req.params.id, req.body || {});
      res.json({ ok: true, job });
    } catch (err: unknown) {
      safeServerLog('notion/schedules/update', err);
      res.status(400).json({
        ok: false,
        error: sanitizeSecretText(err instanceof Error ? err.message : '예약 수정에 실패했습니다.'),
      });
    }
  });

  app.delete('/api/notion/schedules/:id', async (req, res) => {
    try {
      const job = await service.cancelScheduledJob(req.params.id);
      res.json({ ok: true, job });
    } catch (err: unknown) {
      safeServerLog('notion/schedules/cancel', err);
      res.status(400).json({
        ok: false,
        error: sanitizeSecretText(err instanceof Error ? err.message : '예약 취소에 실패했습니다.'),
      });
    }
  });

  app.post('/api/notion/schedules/:id/run', async (req, res) => {
    try {
      const job = await service.executeScheduledJobById(req.params.id);
      res.json({ ok: job.status === 'completed', job });
    } catch (err: unknown) {
      safeServerLog('notion/schedules/run', err);
      res.status(400).json({
        ok: false,
        error: sanitizeSecretText(err instanceof Error ? err.message : '예약 실행에 실패했습니다.'),
      });
    }
  });

  // ===== Upload History =====

  app.get('/api/notion/history', async (req, res) => {
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      const history = await service.listHistory(limit);
      res.json({ ok: true, history });
    } catch (err: unknown) {
      safeServerLog('notion/history', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('업로드 이력 조회에 실패했습니다.') });
    }
  });

  // ===== Control Center AI Common Bridge =====

  app.post('/api/notion/ai/execute', async (req, res) => {
    try {
      const input = req.body as NotionAiCommandInput;
      const result = await service.executeAiCommand(input);
      const statusCode = result.ok
        ? 200
        : result.status === 'denied'
          ? 403
          : result.status === 'pending_approval'
            ? 202
            : 400;
      res.status(statusCode).json(result);
    } catch (err: unknown) {
      safeServerLog('notion/ai/execute', err);
      res.status(500).json({
        ok: false,
        status: 'error',
        errorCode: 'INTERNAL_ERROR',
        message: sanitizeUserError('AI 노션 명령 처리 중 오류가 발생했습니다.'),
      });
    }
  });

  return service;
}
