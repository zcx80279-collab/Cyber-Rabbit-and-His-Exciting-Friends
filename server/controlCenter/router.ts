import type { Express } from 'express';
import type {
  AIServiceId,
  RuntimeInfo,
} from '../../src/modules/controlCenter/types/controlCenter.ts';
import { getGeminiKey } from '../geminiTools.ts';
import {
  executeAntigravityConnector,
  probeAntigravityConnector,
} from './adapters/antigravityAdapter.ts';
import {
  executeCodexConnector,
  probeCodexConnector,
} from './adapters/codexAdapter.ts';
import {
  checkGeminiQuota,
  executeGeminiConnector,
  probeGeminiConnector,
  resumeGeminiAfterLimit,
} from './adapters/geminiAdapter.ts';
import {
  executeGeminiWorkConnector,
  probeGeminiWorkConnector,
} from './adapters/geminiWorkAdapter.ts';
import {
  executeGptConnector,
  probeGptConnector,
  resumeGptAfterLimit,
  signInGpt,
  signOutGpt,
} from './adapters/gptAdapter.ts';
import {
  safeServerLog,
  sanitizeUserError,
} from './security/errorSanitizer.ts';
import {
  ALLOWED_SERVICES,
  validateExecuteConnectorRequest,
  validateSharedControlStore,
} from './security/validators.ts';
import {
  clearLocalStore,
  readLocalStore,
  writeLocalStore,
} from './storage/localFileStore.ts';
import {
  getCodexUsageLimitStatus,
  startCodexAutoUpdater,
  stopCodexAutoUpdater,
} from './codexUsageService.ts';

export function installControlCenterRoutes(app: Express): void {
  app.get('/api/control-center/runtime', (_req, res) => {
    const info: RuntimeInfo = {
      runtimeKind: process.env.CYBERRABBIT_DESKTOP === '1' ? 'electron-desktop' : 'web-preview',
      platform: process.platform,
      desktopBridgeAvailable: false,
      serverApiAvailable: true,
      appVersion: '1.0.1',
    };
    res.json(info);
  });

  app.get('/api/control-center/connectors/status', async (req, res) => {
    try {
      const geminiKey = getGeminiKey(req);
      const [gpt, gemini, codex, antigravity, gemini_work] = await Promise.all([
        probeGptConnector(),
        probeGeminiConnector(geminiKey),
        probeCodexConnector(),
        probeAntigravityConnector(),
        probeGeminiWorkConnector(),
      ]);
      res.json({
        connectors: { gpt, gemini, codex, antigravity, gemini_work },
        probedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      safeServerLog('control-center/connectors/status', err);
      res.status(500).json({
        errorCode: 'PROBE_FAILED',
        error: sanitizeUserError('커넥터 상태 점검에 실패했습니다.'),
      });
    }
  });

  app.post('/api/control-center/connectors/:id/execute', async (req, res) => {
    const serviceId = req.params.id as AIServiceId;
    if (!ALLOWED_SERVICES.has(serviceId)) {
      res.status(400).json({
        errorCode: 'INVALID_SERVICE',
        error: '허용되지 않은 AI 서비스 ID입니다.',
      });
      return;
    }

    const validated = validateExecuteConnectorRequest(req.body, serviceId);
    if (!validated.ok) {
      res.status(400).json({
        errorCode: 'INVALID_REQUEST',
        error: validated.errorMessage,
      });
      return;
    }

    try {
      let result;
      switch (serviceId) {
        case 'gpt':
          result = await executeGptConnector(validated.payload);
          break;
        case 'gemini':
          result = await executeGeminiConnector(validated.payload, getGeminiKey(req));
          break;
        case 'codex':
          result = await executeCodexConnector(validated.payload);
          break;
        case 'antigravity':
          result = await executeAntigravityConnector(validated.payload);
          break;
        case 'gemini_work':
          result = await executeGeminiWorkConnector(validated.payload);
          break;
      }
      res.json(result);
    } catch (err: unknown) {
      safeServerLog(`control-center/connectors/${serviceId}/execute`, err);
      res.status(500).json({
        ok: false,
        serviceId,
        channelUsed: null,
        text: '',
        errorCode: 'EXECUTION_FAILED',
        errorMessage: sanitizeUserError('서버 실행 중 오류가 발생했습니다.'),
        executedAt: new Date().toISOString(),
      });
    }
  });

  app.post('/api/control-center/connectors/gpt/sign-in', async (_req, res) => {
    try {
      const session = await signInGpt();
      res.json({ ok: true, session });
    } catch (err: unknown) {
      safeServerLog('control-center/connectors/gpt/sign-in', err);
      res.status(500).json({
        ok: false,
        error: sanitizeUserError(err instanceof Error ? err.message : 'ChatGPT 로그인에 실패했습니다.'),
      });
    }
  });

  app.post('/api/control-center/connectors/gpt/sign-out', async (_req, res) => {
    try {
      const session = await signOutGpt();
      res.json({ ok: true, session });
    } catch (err: unknown) {
      safeServerLog('control-center/connectors/gpt/sign-out', err);
      res.status(500).json({
        ok: false,
        error: sanitizeUserError(err instanceof Error ? err.message : 'ChatGPT 로그아웃에 실패했습니다.'),
      });
    }
  });

  app.post('/api/control-center/connectors/gpt/resume-after-limit', (_req, res) => {
    try {
      resumeGptAfterLimit();
      res.json({ ok: true });
    } catch (err: unknown) {
      safeServerLog('control-center/connectors/gpt/resume-after-limit', err);
      res.status(500).json({
        ok: false,
        error: sanitizeUserError(err instanceof Error ? err.message : '한도 상태 초기화에 실패했습니다.'),
      });
    }
  });

  app.post('/api/control-center/connectors/gemini/check-quota', async (req, res) => {
    try {
      const result = await checkGeminiQuota(getGeminiKey(req));
      res.json(result);
    } catch (err: unknown) {
      safeServerLog('control-center/connectors/gemini/check-quota', err);
      res.status(500).json({
        ok: false,
        exhausted: false,
        message: sanitizeUserError(err instanceof Error ? err.message : 'Gemini 한도 확인에 실패했습니다.'),
      });
    }
  });

  app.post('/api/control-center/connectors/gemini/resume-after-limit', (_req, res) => {
    try {
      resumeGeminiAfterLimit();
      res.json({ ok: true });
    } catch (err: unknown) {
      safeServerLog('control-center/connectors/gemini/resume-after-limit', err);
      res.status(500).json({
        ok: false,
        error: sanitizeUserError(err instanceof Error ? err.message : 'Gemini 한도 상태 초기화에 실패했습니다.'),
      });
    }
  });

  app.get('/api/control-center/storage', async (_req, res) => {
    try {
      const store = await readLocalStore();
      res.json({ store });
    } catch (err: unknown) {
      safeServerLog('control-center/storage/read', err);
      res.status(500).json({
        errorCode: 'STORAGE_READ_FAILED',
        error: sanitizeUserError('공용 저장소 읽기에 실패했습니다.'),
      });
    }
  });

  app.post('/api/control-center/storage', async (req, res) => {
    const body = req.body as { store?: unknown } | undefined;
    const validated = validateSharedControlStore(body?.store);
    if (!validated.ok) {
      res.status(400).json({
        errorCode: 'INVALID_STORE',
        error: validated.errorMessage,
      });
      return;
    }

    try {
      const saved = await writeLocalStore(validated.store);
      res.json({ store: saved });
    } catch (err: unknown) {
      safeServerLog('control-center/storage/write', err);
      res.status(500).json({
        errorCode: 'STORAGE_WRITE_FAILED',
        error: sanitizeUserError('공용 저장소 저장에 실패했습니다.'),
      });
    }
  });

  app.delete('/api/control-center/storage', async (_req, res) => {
    try {
      await clearLocalStore();
      res.json({ ok: true });
    } catch (err: unknown) {
      safeServerLog('control-center/storage/clear', err);
      res.status(500).json({
        errorCode: 'STORAGE_CLEAR_FAILED',
        error: sanitizeUserError('공용 저장소 초기화에 실패했습니다.'),
      });
    }
  });

  app.get('/api/control-center/usage-limits', async (_req, res) => {
    try {
      const codex = await getCodexUsageLimitStatus();
      res.json({
        employees: {
          codex,
        },
        checkedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      safeServerLog('control-center/usage-limits/get', err);
      res.status(500).json({
        errorCode: 'USAGE_LIMITS_READ_FAILED',
        error: sanitizeUserError('직원 한도 정보를 불러오지 못했습니다.'),
      });
    }
  });

  app.post('/api/control-center/usage-limits/codex/start', async (req, res) => {
    try {
      const body = req.body as { intervalMinutes?: unknown } | undefined;
      const intervalMinutes = Number(body?.intervalMinutes ?? 5);
      const codex = await startCodexAutoUpdater(intervalMinutes);
      res.json({ employee: codex });
    } catch (err: unknown) {
      safeServerLog('control-center/usage-limits/codex/start', err);
      res.status(500).json({
        errorCode: 'CODEX_UPDATER_START_FAILED',
        error: sanitizeUserError('Codex 자동 갱신 시작에 실패했습니다.'),
      });
    }
  });

  app.post('/api/control-center/usage-limits/codex/stop', async (_req, res) => {
    try {
      const codex = await stopCodexAutoUpdater();
      res.json({ employee: codex });
    } catch (err: unknown) {
      safeServerLog('control-center/usage-limits/codex/stop', err);
      res.status(500).json({
        errorCode: 'CODEX_UPDATER_STOP_FAILED',
        error: sanitizeUserError('Codex 자동 갱신 중지에 실패했습니다.'),
      });
    }
  });
}
