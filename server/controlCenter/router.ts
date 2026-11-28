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

  /**
   * [후속 담당자 연동 가이드 — AI 직원 한도 조회 (Usage Limits) 확장]
   * ----------------------------------------------------------------------------
   * 현재 `codex` 직원은 `codexUsageService.ts`를 통해 로컬 JSON 및 Windows 작업 스케줄러
   * (5분 주기 자동 갱신)와 연동되어 있습니다.
   *
   * 후속 담당자가 `gpt`, `gemini`, `antigravity`, `gemini_work` 직원의 백그라운드 한도 조회를
   * 추가할 때는:
   * 1. 각 직원별 한도 조회 서비스(`get*UsageLimitStatus`, `start*AutoUpdater`, `stop*AutoUpdater`)를
   *    `EmployeeUsageLimitStatus` 규격(`src/modules/controlCenter/types/usageLimits.ts`)으로 구현합니다.
   * 2. 아래 `GET /api/control-center/usage-limits`의 `employees` 맵에 해당 직원 키를 추가하면
   *    프런트엔드 `useEmployeeUsageLimits()`(30초 주기 폴링)와 `ControlCenterWindow`의
   *    `buildControlCenterDataReference()`가 별도 UI 수정 없이 즉시 한도 상태를 반영합니다.
   * 3. 아래 `POST /api/control-center/usage-limits/:employeeId/start` 및 `/stop`의 `switch (employeeId)`에
   *    해당 직원의 스케줄러 시작/중지 함수를 연결합니다.
   */
  app.get('/api/control-center/usage-limits', async (_req, res) => {
    try {
      const codex = await getCodexUsageLimitStatus();
      res.json({
        employees: {
          codex,
          // [미구현 후속 연동 위치]
          // gpt: await getGptUsageLimitStatus(),
          // gemini: await getGeminiUsageLimitStatus(),
          // antigravity: await getAntigravityUsageLimitStatus(),
          // gemini_work: await getGeminiWorkUsageLimitStatus(),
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

  app.post('/api/control-center/usage-limits/:employeeId/start', async (req, res) => {
    const employeeId = req.params.employeeId as AIServiceId;
    if (!ALLOWED_SERVICES.has(employeeId)) {
      res.status(400).json({
        errorCode: 'INVALID_SERVICE',
        error: '허용되지 않은 AI 서비스 ID입니다.',
      });
      return;
    }

    try {
      const body = req.body as { intervalMinutes?: unknown } | undefined;
      const rawInterval = Number(body?.intervalMinutes ?? 5);
      const intervalMinutes = Number.isFinite(rawInterval)
        ? Math.max(1, Math.min(60, Math.round(rawInterval)))
        : 5;

      switch (employeeId) {
        case 'codex': {
          const codex = await startCodexAutoUpdater(intervalMinutes);
          res.json({ employee: codex });
          return;
        }
        default: {
          // [미구현 안내] codex 외 직원(gpt, gemini, antigravity, gemini_work)의 자동 한도 갱신 스케줄러 연결 위치
          res.status(501).json({
            errorCode: 'USAGE_UPDATER_NOT_INTEGRATED',
            error: `${employeeId} 직원의 자동 한도 갱신 스케줄러는 후속 연동 예정입니다.`,
          });
          return;
        }
      }
    } catch (err: unknown) {
      safeServerLog(`control-center/usage-limits/${employeeId}/start`, err);
      res.status(500).json({
        errorCode: 'USAGE_UPDATER_START_FAILED',
        error: sanitizeUserError('자동 갱신 시작에 실패했습니다.'),
      });
    }
  });

  app.post('/api/control-center/usage-limits/:employeeId/stop', async (req, res) => {
    const employeeId = req.params.employeeId as AIServiceId;
    if (!ALLOWED_SERVICES.has(employeeId)) {
      res.status(400).json({
        errorCode: 'INVALID_SERVICE',
        error: '허용되지 않은 AI 서비스 ID입니다.',
      });
      return;
    }

    try {
      switch (employeeId) {
        case 'codex': {
          const codex = await stopCodexAutoUpdater();
          res.json({ employee: codex });
          return;
        }
        default: {
          res.status(501).json({
            errorCode: 'USAGE_UPDATER_NOT_INTEGRATED',
            error: `${employeeId} 직원의 자동 한도 갱신 스케줄러는 후속 연동 예정입니다.`,
          });
          return;
        }
      }
    } catch (err: unknown) {
      safeServerLog(`control-center/usage-limits/${employeeId}/stop`, err);
      res.status(500).json({
        errorCode: 'USAGE_UPDATER_STOP_FAILED',
        error: sanitizeUserError('자동 갱신 중지에 실패했습니다.'),
      });
    }
  });
}

