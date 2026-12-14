import {
  isInsideDir,
  mirrorStoreToVaults,
  resolveVaultDir,
  storageGuideFor,
} from './vaultService.ts';
import type { Express } from 'express';
import { listBoardSkills } from './adapters/gptSkills.ts';
import type {
  AIServiceId,
  RuntimeInfo,
} from '../../src/modules/controlCenter/types/controlCenter.ts';
import { getGeminiKey, getTosuniKey } from '../geminiTools.ts';
import { generateImageWithTosuni } from './adapters/tosuniAdapter.ts';
import { defaultReleaseGate, executeRelease, forceRelease, planRelease, PROJECT_CHOICES, PROJECTS, rememberTosuniKey, verifyRelease } from './releaseFlow.ts';
import {
  captureWorkspaceDiff,
  isWindowsCDrivePath,
  resolveSafeWorkspaceDirSync,
  resolveSafeWorkspaceDir,
} from './pipelineWorkspaceService.ts';
import { saveImageAttachments } from './attachmentFiles.ts';
import { resolveAgyWorkspace } from './adapters/antigravityAdapter.ts';
import { createGeminiMailClassifier } from './mailClassifier.ts';
import {
  rememberMailboxGeminiKey,
} from './mailAutoApprover.ts';
import {
  checkGeminiQuota,
  resumeGeminiAfterLimit,
} from './adapters/geminiAdapter.ts';
import {
  resumeGptAfterLimit,
  signInGpt,
  signOutGpt,
} from './adapters/gptAdapter.ts';
import {
  executeConnectorById,
  probeAllConnectors,
} from './adapters/connectorRegistry.ts';
import {
  getAllConnectorRuntimeStates,
  resetConnectorErrorState,
} from './adapters/connectorState.ts';
import { registerBuiltInConnectors } from './adapters/registerBuiltInConnectors.ts';
import { executeControlCenterNotionTool, isOsNotionToolName } from './adapters/osNotionTools.ts';
import {
  ackMailboxMessage,
  approveMailboxMessage,
  deleteMailboxMessage,
  getMailboxTestMode,
  listMailboxMessages,
  rejectMailboxMessage,
  sendMailboxMessage,
  settleMailboxForWorkOrder,
  setMailboxTestMode,
  type MailboxMessageKind,
} from './mailboxService.ts';
import {
  approveWorkOrder,
  cancelWorkOrderDelivery,
  createAndDispatchWorkOrder,
  denyWorkOrderPermission,
  dispatchWorkLetter,
  getWorkOrder,
  grantWorkOrderPermission,
  listApprovedWorkArchive,
  listWorkOrders,
  requestCrossReview,
  restartWorkOrder,
} from './workOrderService.ts';
import { appendRawRecord } from './rawRecordService.ts';
import {
  classifyPendingRecords,
  createGeminiMemoryGenerator,
} from './memoryClassifierService.ts';
import { getActiveCodingService } from './adapters/connectorRegistry.ts';
import {
  safeServerLog,
  sanitizeUserError,
} from './security/errorSanitizer.ts';
import { sanitizeSecretPayload } from './security/secretSanitizer.ts';
import { toCompanionWorkOrder } from './companionView.ts';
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
  getClaudeUsageLimitStatus,
  refreshClaudeUsageNow,
  startClaudeUsageAutoRefresh,
  stopClaudeUsageAutoRefresh,
} from './claudeUsageService.ts';
import {
  getAntigravityUsageLimitStatus,
  refreshAntigravityUsageNow,
  startAntigravityUsageAutoRefresh,
  stopAntigravityUsageAutoRefresh,
} from './antigravityUsageService.ts';
import {
  dispatchNotification,
  getNotificationDeliveryLogs,
  maskNotificationSettings,
  readNotificationSettings,
  saveNotificationSettings,
} from './notificationService.ts';
import {
  saveReportAndBackup,
  verifyBackupFile,
} from './workBackupService.ts';
import { execFile } from 'node:child_process';
import type { ChatAttachment, NotificationEventType } from '../../src/modules/controlCenter/types/controlCenter.ts';
import { buildPromptWithAttachments } from '../../src/modules/controlCenter/engine/attachmentHelper.ts';

function recordDecision(taskId: string, title: string | undefined, text: string): void {
  appendRawRecord({ kind: 'decision', source: 'work_order', taskId, title, text });
}

/**
 * 쌓인 원본 기록이 있으면 1차 분류를 뒤에서 실행합니다.
 * 개발 업무가 실행 중이면 건너뛰고, 응답을 기다리게 하지 않습니다.
 */
function scheduleMemoryClassification(geminiKey: string): void {
  if (!geminiKey || getActiveCodingService()) return;
  if (listWorkOrders().some((o) => o.status === 'in_progress')) return;
  void classifyPendingRecords(createGeminiMemoryGenerator(geminiKey));
}

const inFlightWorkOrderActions = new Set<string>();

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

  app.get('/api/control-center/skills', (_req, res) => {
    res.json({ ok: true, skills: listBoardSkills() });
  });

  app.get('/api/control-center/companion/summary', async (_req, res) => {
    try {
      const store = await readLocalStore().catch(() => null);
      const runtimeStates = getAllConnectorRuntimeStates();
      const activeCodingService = getActiveCodingService();
      const usageLimits = {
        claude: getClaudeUsageLimitStatus(),
        antigravity: getAntigravityUsageLimitStatus(),
      };
      const workOrders = listWorkOrders();
      const mailboxMessages = listMailboxMessages();

      const activeStatuses = new Set(['in_progress', 'restarting', 'revising', 'cross_reviewing', 'pending_delivery']);
      const pendingApprovalStatuses = new Set(['pending_approval', 'pending_permission']);
      const errorStatuses = new Set(['failed', 'interrupted']);

      const counts = {
        inProgress: workOrders.filter((o) => activeStatuses.has(o.status)).length,
        pendingApproval: workOrders.filter((o) => pendingApprovalStatuses.has(o.status)).length,
        error: workOrders.filter((o) => errorStatuses.has(o.status)).length,
        completed: workOrders.filter((o) => o.status === 'approved').length,
        total: workOrders.length,
      };

      const registeredAgents = Array.isArray(store?.agents) && store.agents.length > 0
        ? store.agents.map((a) => ({
            id: a.id as AIServiceId,
            displayName: a.name || a.id,
            departmentId: a.department || 'development',
            rank: a.rank || '일반사원',
            connectionStatus: a.connectionStatus,
          }))
        : [
            { id: 'claude' as AIServiceId, displayName: 'Claude', departmentId: 'development', rank: '팀장', connectionStatus: '연결됨' },
            { id: 'antigravity' as AIServiceId, displayName: 'Antigravity', departmentId: 'development', rank: '일반사원', connectionStatus: '연결됨' },
            { id: 'gemini_work' as AIServiceId, displayName: '제미나이 워크', departmentId: 'development', rank: '일반사원', connectionStatus: '연결됨' },
            { id: 'gemini' as AIServiceId, displayName: 'Gemini', departmentId: 'general_chat', rank: '부장', connectionStatus: '연결됨' },
          ];

      const employees = registeredAgents.map((agent) => {
        const id = agent.id;
        const runtime = runtimeStates[id] ?? null;
        const usage = id === 'claude'
          ? usageLimits.claude
          : id === 'antigravity'
            ? usageLimits.antigravity
            : null;
        const activeOrders = workOrders.filter(
          (o) => o.currentAssignee === id && activeStatuses.has(o.status)
        );
        const status: 'working' | 'error' | 'idle' =
          activeOrders.length > 0 || activeCodingService === id || (runtime?.activeTaskCount ?? 0) > 0
            ? 'working'
            : runtime?.workPhase === 'error' || agent.connectionStatus === '오류'
              ? 'error'
              : 'idle';

        return {
          id,
          displayName: agent.displayName,
          departmentId: agent.departmentId,
          rank: agent.rank,
          status,
          isCodingLocked: activeCodingService === id,
          activeWorkCount: activeOrders.length,
          runtimeError: runtime?.workPhase === 'error' ? (runtime.lastErrorAt || '오류 발생') : null,
          usageLimit: usage,
        };
      });

      const mailboxUnreadCount = mailboxMessages.filter(
        (m) => m.status === 'pending_approval' || (m.status === 'delivered' && !m.ackedAt)
      ).length;

      res.json(
        sanitizeSecretPayload({
          ok: true,
          serverTime: new Date().toISOString(),
          appVersion: '1.0.1',
          activeCodingService,
          counts,
          employees,
          workOrders: workOrders.map(toCompanionWorkOrder),
          mailboxUnreadCount,
          mailboxRecentCount: mailboxMessages.length,
        })
      );
    } catch (err: unknown) {
      safeServerLog('control-center/companion/summary', err);
      res.status(500).json({
        ok: false,
        error: sanitizeUserError('요약 정보를 불러오지 못했습니다.'),
      });
    }
  });

  registerBuiltInConnectors();

  app.get('/api/control-center/connectors/status', async (req, res) => {
    try {
      const geminiKey = getGeminiKey(req);
      scheduleMemoryClassification(geminiKey);
      const forceRefresh = req.query.force === '1' || req.query.force === 'true';
      rememberTosuniKey(getTosuniKey(req));
      const results = await probeAllConnectors({
        geminiKey,
        tosuniKey: getTosuniKey(req),
        forceRefresh,
      });
      const connectors = Object.fromEntries(
        results.map((item) => [item.serviceId, item])
      );
      res.json({
        connectors,
        runtimeStates: getAllConnectorRuntimeStates(),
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
      const rawAttachments = Array.isArray((req.body as { attachments?: unknown })?.attachments)
        ? ((req.body as { attachments: ChatAttachment[] }).attachments)
        : undefined;
      let enrichedPayload = validated.payload;
      if (rawAttachments?.length) {
        // 화면에서 이미 붙인 첨부 목록은 다시 붙이지 않습니다.
        let prompt = validated.payload.prompt.includes('[사용자 첨부 자료 목록]')
          ? validated.payload.prompt
          : buildPromptWithAttachments(validated.payload.prompt, rawAttachments);
        if (serviceId === 'claude' || serviceId === 'antigravity') {
          const savedStore = await readLocalStore();
          const workspace =
            (serviceId === 'antigravity' ? resolveAgyWorkspace() : null) ??
            resolveSafeWorkspaceDirSync(savedStore?.codingWorkspacePolicy, process.env, savedStore?.storageVaults);
          prompt += saveImageAttachments(rawAttachments, workspace);
        }
        enrichedPayload = { ...validated.payload, prompt, attachments: rawAttachments };
      }

      appendRawRecord({ kind: 'request', source: 'connector', agent: serviceId, text: validated.payload.prompt });
      const guide = storageGuideFor(serviceId, (await readLocalStore())?.storageVaults);
      const guidedPayload = guide
        ? {
            ...enrichedPayload,
            systemInstruction: [enrichedPayload.systemInstruction, guide].filter(Boolean).join('\n\n'),
          }
        : enrichedPayload;
      const result = await executeConnectorById(serviceId, guidedPayload, {
        geminiKey: getGeminiKey(req),
        tosuniKey: getTosuniKey(req),
      });
      appendRawRecord({
        kind: 'report',
        source: 'connector',
        agent: serviceId,
        ok: result.ok,
        errorCode: result.errorCode,
        text: (result.ok ? result.text : result.errorMessage || result.text) || '보고 없음: AI가 빈 응답을 보냈습니다.',
      });
      res.json(result);
      scheduleMemoryClassification(getGeminiKey(req));
    } catch (err: unknown) {
      safeServerLog(`control-center/connectors/${serviceId}/execute`, err);
      appendRawRecord({
        kind: 'report',
        source: 'connector',
        agent: serviceId,
        ok: false,
        errorCode: 'EXECUTION_FAILED',
        text: `실행 실패: ${err instanceof Error ? err.message : '서버 실행 중 오류'}`,
      });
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

  app.get('/api/control-center/mailbox', (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    res.json({
      ok: true,
      testMode: getMailboxTestMode(),
      messages: listMailboxMessages({
        status: status as Parameters<typeof listMailboxMessages>[0] extends { status?: infer S } ? S : never,
        to: to as AIServiceId | 'admin' | undefined,
      }),
    });
  });

  app.post('/api/control-center/mailbox/test-mode', (req, res) => {
    const enabled = Boolean((req.body as { enabled?: unknown } | undefined)?.enabled);
    res.json({ ok: true, testMode: setMailboxTestMode(enabled) });
  });

  app.post('/api/control-center/records/instruction', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    appendRawRecord({
      kind: 'instruction',
      source: 'work_order',
      taskId: typeof body.taskId === 'string' ? body.taskId.slice(0, 80) : undefined,
      text: String(body.text || ''),
    });
    res.json({ ok: true });
  });

  app.post('/api/control-center/mailbox/send', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const from = String(body.from || 'admin') as AIServiceId | 'admin';
    const to = String(body.to || 'admin') as AIServiceId | 'admin';
    const kind = String(body.kind || 'qa') as MailboxMessageKind;
    const subject = String(body.subject || '');
    const text = String(body.body || '');
    const dedupeKey = typeof body.dedupeKey === 'string' ? body.dedupeKey : undefined;

    if (!subject.trim() && !text.trim()) {
      res.status(400).json({ ok: false, error: '메시지 내용을 입력해 주세요.' });
      return;
    }

    const { message, deduplicated, blockedByPermission, blockedReason } = sendMailboxMessage({
      from,
      to,
      kind,
      subject: subject || '(제목 없음)',
      body: text,
      dedupeKey,
    });
    if (blockedByPermission) {
      res.status(403).json({
        ok: false,
        errorCode: 'PERMISSION_DENIED',
        error: blockedReason || '권한이 없는 AI에게 업무를 배정할 수 없습니다.',
        message,
        deduplicated,
      });
      return;
    }
    if (from === 'admin' && kind === 'task_assign' && !deduplicated) {
      appendRawRecord({ kind: 'instruction', source: 'work_order', title: subject, agent: to, text });
    }
    const geminiKey = getGeminiKey(req);
    rememberMailboxGeminiKey(geminiKey);
    res.json({ ok: true, message, deduplicated });
  });

  // 업무에 연결된 편지의 [허락]/[거부]는 편지 상태만 바꾸지 않고 그 업무도 실제로 진행시킨다.
  app.post('/api/control-center/mailbox/:id/approve', (req, res) => {
    const existing = listMailboxMessages().find((m) => m.id === req.params.id);
    const orderId = existing?.workOrderId;
    const lockKey = orderId ? `${orderId}:permission` : '';
    if (lockKey && inFlightWorkOrderActions.has(lockKey)) {
      res.status(409).json({ ok: false, error: '이미 처리 중인 업무입니다.' });
      return;
    }
    const updated = approveMailboxMessage(req.params.id);
    if (!updated) {
      res.status(404).json({ ok: false, error: '승인 대기 중인 메시지를 찾을 수 없습니다.' });
      return;
    }
    const target = orderId ? getWorkOrder(orderId) : undefined;
    let workOrderNote: string | undefined;
    if (orderId && !target) {
      workOrderNote = '연결된 업무가 PC에 남아 있지 않아 편지 상태만 바꿨습니다.';
    } else if (target?.status === 'pending_permission') {
      recordDecision(target.id, target.title, '권한 허락 (우체통)');
      inFlightWorkOrderActions.add(lockKey);
      // 허락하면 작업이 이어서 실행되므로 끝나기를 기다리지 않고 바로 응답한다.
      void grantWorkOrderPermission(target.id)
        .catch((err: unknown) => safeServerLog('control-center/mailbox/approve', err))
        .finally(() => inFlightWorkOrderActions.delete(lockKey));
      workOrderNote = '권한을 허락했고 업무를 이어서 진행합니다.';
    } else if (target?.status === 'pending_approval') {
      const result = approveWorkOrder(target.id);
      if (result.ok) recordDecision(target.id, target.title, '최종 승인 (우체통)');
      workOrderNote = result.ok ? '업무를 최종 승인했습니다.' : result.error;
    }
    res.json({ ok: true, message: updated, workOrderNote });
  });

  app.post('/api/control-center/mailbox/:id/reject', (req, res) => {
    const existing = listMailboxMessages().find((m) => m.id === req.params.id);
    const orderId = existing?.workOrderId;
    const lockKey = orderId ? `${orderId}:permission` : '';
    if (lockKey && inFlightWorkOrderActions.has(lockKey)) {
      res.status(409).json({ ok: false, error: '이미 처리 중인 업무입니다.' });
      return;
    }
    const updated = rejectMailboxMessage(req.params.id);
    if (!updated) {
      res.status(404).json({ ok: false, error: '승인 대기 중인 메시지를 찾을 수 없습니다.' });
      return;
    }
    const target = orderId ? getWorkOrder(orderId) : undefined;
    let workOrderNote: string | undefined;
    if (orderId && !target) {
      workOrderNote = '연결된 업무가 PC에 남아 있지 않아 편지 상태만 바꿨습니다.';
    } else if (target?.status === 'pending_permission') {
      recordDecision(target.id, target.title, '권한 거부 (우체통)');
      inFlightWorkOrderActions.add(lockKey);
      void denyWorkOrderPermission(target.id, '우체통에서 반려했습니다.')
        .catch((err: unknown) => safeServerLog('control-center/mailbox/reject', err))
        .finally(() => inFlightWorkOrderActions.delete(lockKey));
      workOrderNote = '권한을 거부했고 업무를 중단했습니다.';
    }
    res.json({ ok: true, message: updated, workOrderNote });
  });

  app.post('/api/control-center/mailbox/:id/ack', (req, res) => {
    const updated = ackMailboxMessage(req.params.id);
    if (!updated) {
      res.status(404).json({ ok: false, error: '메시지를 찾을 수 없습니다.' });
      return;
    }
    res.json({ ok: true, message: updated });
  });

  app.delete('/api/control-center/mailbox/:id', (req, res) => {
    const deleted = deleteMailboxMessage(req.params.id);
    res.status(deleted ? 200 : 404).json({
      ok: deleted,
      error: deleted ? undefined : '메시지를 찾을 수 없습니다.',
    });
  });

  // PC 업무 지시 목록의 토순이 단계: 검수·명령, 빌드 확인
  app.post('/api/control-center/tosuni/review', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const project = PROJECTS[body.project as keyof typeof PROJECTS];
    const assignee = String(body.assignee || '') as AIServiceId;
    if (!project || !ALLOWED_SERVICES.has(assignee)) {
      res.status(400).json({ ok: false, error: '작업 대상 또는 담당자가 올바르지 않습니다.' });
      return;
    }
    rememberTosuniKey(getTosuniKey(req));
    try {
      const planned = await planRelease(defaultReleaseGate, {
        project,
        assignee,
        instruction: String(body.instruction || ''),
        report: String(body.report || ''),
      });
      res.json({ ok: true, ...planned });
    } catch (err: unknown) {
      safeServerLog('control-center/tosuni/review', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('토순이 검수 중 오류가 발생했습니다.') });
    }
  });

  app.post('/api/control-center/tosuni/execute', async (req, res) => {
    try {
      const result = await executeRelease(defaultReleaseGate, String(req.body?.id || ''));
      res.json({ ok: true, result });
    } catch (err: unknown) {
      safeServerLog('control-center/tosuni/execute', err);
      const reason = err instanceof Error && /[가-힣]/.test(err.message) && !err.message.startsWith('Command failed')
        ? err.message
        : '저장하거나 배포를 시작하지 못했습니다.';
      res.status(500).json({ ok: false, error: reason });
    }
  });

  app.post('/api/control-center/tosuni/force', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const id = body.project as keyof typeof PROJECTS;
    if (!PROJECTS[id]) {
      res.status(400).json({ ok: false, error: '작업 대상이 올바르지 않습니다.' });
      return;
    }
    try {
      const forced = await forceRelease(defaultReleaseGate, id);
      res.json({ ok: true, ...forced });
    } catch (err: unknown) {
      safeServerLog('control-center/tosuni/force', err);
      const reason = err instanceof Error && /[가-힣]/.test(err.message) && !err.message.startsWith('Command failed')
        ? err.message
        : '강제 커밋·워크를 실행하지 못했습니다.';
      res.status(500).json({ ok: false, error: reason });
    }
  });

  app.post('/api/control-center/tosuni/verify', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const id = body.project as keyof typeof PROJECTS;
    const version = typeof body.version === 'string' && /^\d+\.\d+\.\d+$/.test(body.version) ? body.version : null;
    if (!PROJECTS[id]) {
      res.status(400).json({ ok: false, error: '작업 대상이 올바르지 않습니다.' });
      return;
    }
    try {
      const checked = await verifyRelease(
        defaultReleaseGate,
        {
          project: id,
          version,
          issuedAt: String(body.issuedAt || ''),
          headBefore: typeof body.headBefore === 'string' ? body.headBefore : null,
        },
        1
      );
      res.json({ ok: true, ...checked });
    } catch (err: unknown) {
      safeServerLog('control-center/tosuni/verify', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('빌드 확인 중 오류가 발생했습니다.') });
    }
  });

  // 개발팀에서 이미지가 필요할 때 토순이 전용 API 키로 이미지 생성 요청
  app.post('/api/control-center/tosuni/generate-image', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const prompt = typeof body.prompt === 'string' ? body.prompt : '';
    const outputPath = typeof body.outputPath === 'string' ? body.outputPath : undefined;
    const aspectRatio = typeof body.aspectRatio === 'string' ? body.aspectRatio : undefined;
    const model = typeof body.model === 'string' ? body.model : undefined;
    const requestedBy = typeof body.requestedBy === 'string' ? body.requestedBy : 'dev_team';
    const tosuniKey = getTosuniKey(req);
    rememberTosuniKey(tosuniKey);
    try {
      const result = await generateImageWithTosuni(
        { prompt, outputPath, aspectRatio, model, requestedBy },
        tosuniKey
      );
      if (!result.ok) {
        const status =
          result.errorCode === 'INVALID_REQUEST'
            ? 400
            : result.errorCode === 'QUOTA_EXHAUSTED'
              ? 429
              : result.errorCode === 'NOT_CONNECTED'
                ? 503
                : 500;
        res.status(status).json(result);
        return;
      }
      res.json(result);
    } catch (err: unknown) {
      safeServerLog('control-center/tosuni/generate-image', err);
      res.status(500).json({
        ok: false,
        serviceId: 'tosuni',
        errorCode: 'EXECUTION_FAILED',
        errorMessage: sanitizeUserError('토순이 이미지 생성 중 오류가 발생했습니다.'),
      });
    }
  });

  // 업무 지시 처리 (권한 허락 · 최종 승인 · 교차 검증)
  app.get('/api/control-center/work-orders', (_req, res) => {
    res.json({
      ok: true,
      orders: listWorkOrders(),
      approvedArchive: listApprovedWorkArchive(),
    });
  });

  // 작업자 미지정 업무 지시서 접수 → 담당 AI 자동 배정 → 배달 기록
  app.post('/api/control-center/work-orders/assign', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = String(body.title || '').trim();
    const instruction = String(body.instruction || '').trim();
    if (!instruction) {
      res.status(400).json({ ok: false, error: '지시사항 내용을 입력해 주세요.' });
      return;
    }
    appendRawRecord({ kind: 'instruction', source: 'work_order', title, text: instruction });
    try {
      const geminiKey = getGeminiKey(req);
      rememberMailboxGeminiKey(geminiKey);
      const result = await dispatchWorkLetter(
        { title, instruction },
        { classify: createGeminiMailClassifier(geminiKey) }
      );
      res.json(result);
    } catch (err: unknown) {
      safeServerLog('control-center/work-orders/assign', err);
      res.status(500).json({
        ok: false,
        error: sanitizeUserError('업무 지시서 접수 중 오류가 발생했습니다.'),
      });
    }
  });

  app.post('/api/control-center/work-orders', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = String(body.title || '').trim();
    const instruction = String(body.instruction || '').trim();
    const assignee = String(body.assignee || '').trim() as AIServiceId;

    if (!title && !instruction) {
      res.status(400).json({ ok: false, error: '업무 제목 또는 지시 내용을 입력해 주세요.' });
      return;
    }
    if (!ALLOWED_SERVICES.has(assignee)) {
      res.status(400).json({ ok: false, error: '작업자를 선택해 주세요.' });
      return;
    }

    appendRawRecord({
      kind: 'instruction',
      source: 'work_order',
      title,
      agent: assignee,
      text: instruction || title,
    });
    const geminiKey = getGeminiKey(req);
    rememberMailboxGeminiKey(geminiKey);
    rememberTosuniKey(getTosuniKey(req));
    const job = createAndDispatchWorkOrder(
      {
        title: title || instruction.slice(0, 40),
        instruction: instruction || title,
        assignee,
        project: PROJECT_CHOICES.find((p) => p === body.project),
        model: typeof body.model === 'string' && body.model ? body.model.slice(0, 120) : undefined,
        priority: (['urgent', 'normal', 'low'] as const).find((p) => p === body.priority),
        attachments: Array.isArray(body.attachments) ? (body.attachments as ChatAttachment[]).slice(0, 10) : undefined,
      }
    );
    if (body.waitForResult === false) {
      // 우체통 접수만 확인하고 즉시 응답, 작업은 백그라운드에서 진행
      job.catch((err: unknown) => safeServerLog('control-center/work-orders', err));
      res.json({ ok: true, accepted: true });
      return;
    }
    try {
      res.json(await job);
    } catch (err: unknown) {
      safeServerLog('control-center/work-orders', err);
      res.status(500).json({
        ok: false,
        error: sanitizeUserError('업무 접수 및 배달 중 오류가 발생했습니다.'),
      });
    }
  });

  app.post('/api/control-center/work-orders/:id/cancel', (req, res) => {
    const lockKey = `${req.params.id}:cancel`;
    if (inFlightWorkOrderActions.has(lockKey)) {
      res.status(409).json({ ok: false, error: '이미 취소 처리 중인 업무입니다.' });
      return;
    }
    inFlightWorkOrderActions.add(lockKey);
    try {
      const result = cancelWorkOrderDelivery(req.params.id);
      res.status(result.ok ? 200 : 400).json(result);
    } finally {
      inFlightWorkOrderActions.delete(lockKey);
    }
  });

  app.post('/api/control-center/work-orders/:id/restart', async (req, res) => {
    const lockKey = `${req.params.id}:restart`;
    if (inFlightWorkOrderActions.has(lockKey)) {
      res.status(409).json({ ok: false, error: '이미 재시작 처리 중인 업무입니다.' });
      return;
    }
    const existing = getWorkOrder(req.params.id);
    if (existing && (existing.status === 'restarting' || existing.status === 'in_progress')) {
      res.status(409).json({ ok: false, error: '이미 실행 또는 재시작 중인 업무입니다.' });
      return;
    }
    inFlightWorkOrderActions.add(lockKey);
    try {
      const result = await restartWorkOrder(req.params.id);
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err: unknown) {
      safeServerLog('control-center/work-orders/restart', err);
      res.status(500).json({
        ok: false,
        error: sanitizeUserError('업무 재시작 중 오류가 발생했습니다.'),
      });
    } finally {
      inFlightWorkOrderActions.delete(lockKey);
    }
  });

  app.post('/api/control-center/work-orders/:id/approve', (req, res) => {
    const lockKey = `${req.params.id}:approve`;
    if (inFlightWorkOrderActions.has(lockKey)) {
      res.status(409).json({ ok: false, error: '이미 승인 처리 중인 업무입니다.' });
      return;
    }
    const existing = getWorkOrder(req.params.id);
    if (existing?.status === 'approved') {
      res.status(409).json({ ok: false, error: '이미 최종 승인된 업무입니다.' });
      return;
    }
    inFlightWorkOrderActions.add(lockKey);
    try {
      const result = approveWorkOrder(req.params.id);
      if (result.ok) {
        recordDecision(req.params.id, result.order?.title, '최종 승인');
        settleMailboxForWorkOrder(req.params.id, 'approved');
      }
      res.status(result.ok ? 200 : 400).json(result);
    } finally {
      inFlightWorkOrderActions.delete(lockKey);
    }
  });

  app.post('/api/control-center/work-orders/:id/permission/grant', async (req, res) => {
    const lockKey = `${req.params.id}:permission`;
    if (inFlightWorkOrderActions.has(lockKey)) {
      res.status(409).json({ ok: false, error: '이미 권한 처리 중인 업무입니다.' });
      return;
    }
    inFlightWorkOrderActions.add(lockKey);
    try {
      const target = getWorkOrder(req.params.id);
      if (target?.status === 'pending_permission') recordDecision(target.id, target.title, '권한 허락');
      const result = await grantWorkOrderPermission(req.params.id);
      if (result.ok) settleMailboxForWorkOrder(req.params.id, 'approved');
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err: unknown) {
      safeServerLog('control-center/work-orders/permission/grant', err);
      res.status(500).json({
        ok: false,
        error: sanitizeUserError('권한 허락 처리 중 오류가 발생했습니다.'),
      });
    } finally {
      inFlightWorkOrderActions.delete(lockKey);
    }
  });

  app.post('/api/control-center/work-orders/:id/permission/deny', async (req, res) => {
    const lockKey = `${req.params.id}:permission`;
    if (inFlightWorkOrderActions.has(lockKey)) {
      res.status(409).json({ ok: false, error: '이미 권한 처리 중인 업무입니다.' });
      return;
    }
    inFlightWorkOrderActions.add(lockKey);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const reason = typeof body.reason === 'string' ? body.reason.trim() : undefined;
    try {
      const target = getWorkOrder(req.params.id);
      if (target?.status === 'pending_permission') {
        recordDecision(target.id, target.title, `권한 거부 ${reason ?? ''}`.trim());
      }
      const result = await denyWorkOrderPermission(req.params.id, reason);
      if (result.ok) settleMailboxForWorkOrder(req.params.id, 'rejected');
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err: unknown) {
      safeServerLog('control-center/work-orders/permission/deny', err);
      res.status(500).json({
        ok: false,
        error: sanitizeUserError('권한 거부 처리 중 오류가 발생했습니다.'),
      });
    } finally {
      inFlightWorkOrderActions.delete(lockKey);
    }
  });

  app.post('/api/control-center/work-orders/:id/revise', async (req, res) => {
    const lockKey = `${req.params.id}:revise`;
    if (inFlightWorkOrderActions.has(lockKey)) {
      res.status(409).json({ ok: false, error: '이미 수정 요청 처리 중인 업무입니다.' });
      return;
    }
    inFlightWorkOrderActions.add(lockKey);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const revisionRequest = String(body.revisionRequest || '').trim();
    const reviewers = Array.isArray(body.reviewers)
      ? body.reviewers.filter((r): r is AIServiceId => typeof r === 'string' && ALLOWED_SERVICES.has(r as AIServiceId))
      : [];
    const target = getWorkOrder(req.params.id);
    if (target?.status === 'pending_approval') {
      appendRawRecord({
        kind: 'instruction',
        source: 'work_order',
        taskId: target.id,
        title: target.title,
        text: revisionRequest,
      });
    }
    try {
      const result = await requestCrossReview(req.params.id, {
        revisionRequest,
        reviewers,
      });
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err: unknown) {
      safeServerLog('control-center/work-orders/revise', err);
      res.status(500).json({
        ok: false,
        error: sanitizeUserError('수정 및 교차 검증 요청 중 오류가 발생했습니다.'),
      });
    } finally {
      inFlightWorkOrderActions.delete(lockKey);
    }
  });

  app.post('/api/control-center/connectors/reset-error', (req, res) => {
    const rawId = (req.body as { serviceId?: unknown } | undefined)?.serviceId;
    const serviceId =
      typeof rawId === 'string' && ALLOWED_SERVICES.has(rawId as AIServiceId)
        ? (rawId as AIServiceId)
        : undefined;
    resetConnectorErrorState(serviceId);
    res.json({
      ok: true,
      runtimeStates: getAllConnectorRuntimeStates(),
    });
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
      const result = await checkGeminiQuota();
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
      mirrorStoreToVaults(saved);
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
   * `claude` 직원은 `claudeUsageService.ts`가 Claude Code CLI의 `rate_limit_event`
   * (5시간·주간 사용률)를 기록하며, `POST /:employeeId/refresh`로 즉시 확인할 수 있습니다.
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
      res.json({
        employees: {
          claude: getClaudeUsageLimitStatus(),
          antigravity: getAntigravityUsageLimitStatus(),
          // [미구현 후속 연동 위치]
          // gpt: await getGptUsageLimitStatus(),
          // gemini: await getGeminiUsageLimitStatus(),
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

  app.post('/api/control-center/usage-limits/:employeeId/refresh', async (req, res) => {
    const employeeId = req.params.employeeId as AIServiceId;
    if (employeeId !== 'claude' && employeeId !== 'antigravity') {
      res.status(501).json({
        errorCode: 'USAGE_REFRESH_NOT_INTEGRATED',
        error: `${employeeId} 직원의 즉시 한도 확인은 지원하지 않습니다.`,
      });
      return;
    }
    try {
      const employee =
        employeeId === 'antigravity'
          ? await refreshAntigravityUsageNow()
          : await refreshClaudeUsageNow();
      res.json({ employee });
    } catch (err: unknown) {
      safeServerLog(`control-center/usage-limits/${employeeId}/refresh`, err);
      res.status(500).json({
        errorCode: 'USAGE_REFRESH_FAILED',
        error: sanitizeUserError(`${employeeId === 'antigravity' ? 'Antigravity' : 'Claude'} 한도 확인에 실패했습니다.`),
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
        case 'claude': {
          const claude = await startClaudeUsageAutoRefresh(intervalMinutes);
          res.json({ employee: claude });
          return;
        }
        case 'antigravity': {
          const antigravity = await startAntigravityUsageAutoRefresh(intervalMinutes);
          res.json({ employee: antigravity });
          return;
        }
        default: {
          // [미구현 안내] gpt, gemini, gemini_work 직원의 자동 한도 갱신 스케줄러 연결 위치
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
        case 'claude': {
          res.json({ employee: stopClaudeUsageAutoRefresh() });
          return;
        }
        case 'antigravity': {
          res.json({ employee: stopAntigravityUsageAutoRefresh() });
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

  // --- Notification Management & Dispatch (Windows / Telegram / Gotify) ---
  app.get('/api/control-center/notifications/settings', async (_req, res) => {
    try {
      const settings = await readNotificationSettings();
      res.json({
        settings: maskNotificationSettings(settings),
        logs: getNotificationDeliveryLogs().slice(0, 50),
      });
    } catch (err: unknown) {
      safeServerLog('control-center/notifications/settings/get', err);
      res.status(500).json({ error: sanitizeUserError('알림 설정을 불러오지 못했습니다.') });
    }
  });

  app.post('/api/control-center/notifications/settings', async (req, res) => {
    try {
      const saved = await saveNotificationSettings(req.body ?? {});
      res.json({ ok: true, settings: maskNotificationSettings(saved) });
    } catch (err: unknown) {
      safeServerLog('control-center/notifications/settings/save', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('알림 설정 저장에 실패했습니다.') });
    }
  });

  app.post('/api/control-center/notifications/dispatch', async (req, res) => {
    try {
      const body = req.body as {
        eventType?: NotificationEventType;
        title?: string;
        body?: string;
        dedupeKey?: string;
      };
      if (!body?.eventType || !body?.title) {
        res.status(400).json({ ok: false, error: 'eventType과 title이 필요합니다.' });
        return;
      }
      const result = await dispatchNotification({
        eventType: body.eventType,
        title: String(body.title),
        body: String(body.body ?? ''),
        dedupeKey: body.dedupeKey,
      });
      res.json({ ok: true, ...result });
    } catch (err: unknown) {
      safeServerLog('control-center/notifications/dispatch', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('알림 발송에 실패했습니다.') });
    }
  });

  app.post('/api/control-center/notifications/test', async (req, res) => {
    try {
      const body = req.body as { channel?: 'windows' | 'telegram' | 'gotify' };
      const channel = body?.channel ?? 'windows';
      const result = await dispatchNotification({
        eventType: 'PLAN_APPROVAL_REQUEST',
        title: 'CyberRabbit OS 테스트 알림',
        body: `${channel.toUpperCase()} 채널 연결 테스트 알림입니다.`,
        forceChannels: [channel],
      });
      res.json({ ok: result.results.every((r) => r.ok), ...result });
    } catch (err: unknown) {
      safeServerLog('control-center/notifications/test', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('테스트 알림 발송에 실패했습니다.') });
    }
  });

  // --- Step Report & Backup ---
  app.post('/api/control-center/work/report-backup', async (req, res) => {
    try {
      const body = req.body as {
        taskId?: string;
        stepNumber?: number;
        reportMarkdown?: string;
        taskSnapshot?: unknown;
        reportsDir?: string;
        backupDir?: string;
      };
      if (!body?.taskId || !body?.reportMarkdown) {
        res.status(400).json({ ok: false, error: 'taskId와 reportMarkdown이 필요합니다.' });
        return;
      }
      const vaults = (await readLocalStore())?.storageVaults;
      const outside = (
        [
          [body.reportsDir, 'progress_reports'],
          [body.backupDir, 'backup'],
        ] as const
      ).some(([dir, kind]) => dir && !isInsideDir(resolveVaultDir(kind, vaults), dir));
      if (outside) {
        res.status(400).json({ ok: false, error: '통합저장소 보관소 밖에는 저장할 수 없습니다.' });
        return;
      }
      const saved = await saveReportAndBackup({
        vaults,
        taskId: body.taskId,
        stepNumber: body.stepNumber,
        reportMarkdown: body.reportMarkdown,
        taskSnapshot: body.taskSnapshot ?? {},
        reportsDir: body.reportsDir,
        backupDir: body.backupDir,
      });
      if (!saved.ok) {
        await dispatchNotification({
          eventType: 'ANOMALY_OR_ERROR',
          title: '백업 실패 알림',
          body: `작업(${body.taskId}) 백업 중 오류 발생: ${saved.error ?? '알 수 없는 오류'}`,
          dedupeKey: `backup-fail-${body.taskId}`,
        });
      }
      res.json(saved);
    } catch (err: unknown) {
      safeServerLog('control-center/work/report-backup', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('보고서 및 백업 저장에 실패했습니다.') });
    }
  });

  app.post('/api/control-center/work/verify-backup', async (req, res) => {
    const body = req.body as { backupPath?: string };
    if (!body?.backupPath) {
      res.status(400).json({ ok: false, error: 'backupPath가 필요합니다.' });
      return;
    }
    const result = await verifyBackupFile(body.backupPath);
    res.json(result);
  });

  // --- Remote PC Shutdown (Tablet / Admin Confirmed Only) ---
  app.get('/api/control-center/system/shutdown-preflight', async (_req, res) => {
    try {
      const store = await readLocalStore();
      const activeTasks = (store?.tasks ?? []).filter(
        (t) => t.status === 'IN_PROGRESS' || t.status === 'ANALYZING' || t.status === 'DELEGATED'
      );
      const unbackedActiveTasks = activeTasks.filter((t) => !t.lastBackupPath);
      res.json({
        ok: true,
        hasActiveTasks: activeTasks.length > 0,
        activeTaskCount: activeTasks.length,
        activeTaskIds: activeTasks.map((t) => t.id),
        unbackedActiveCount: unbackedActiveTasks.length,
        canShutdownImmediately: activeTasks.length === 0,
      });
    } catch (err: unknown) {
      safeServerLog('control-center/system/shutdown-preflight', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('종료 사전 점검에 실패했습니다.') });
    }
  });

  app.post('/api/control-center/system/shutdown', async (req, res) => {
    const body = req.body as {
      adminConfirmed?: boolean;
      forceWithActiveTasks?: boolean;
      dryRun?: boolean;
    };

    if (body?.adminConfirmed !== true) {
      res.status(403).json({
        ok: false,
        error: '관리자의 직접 승인 없이는 PC를 종료할 수 없습니다.',
      });
      return;
    }

    try {
      const store = await readLocalStore();
      const activeTasks = (store?.tasks ?? []).filter(
        (t) => t.status === 'IN_PROGRESS' || t.status === 'ANALYZING' || t.status === 'DELEGATED'
      );
      if (activeTasks.length > 0 && !body.forceWithActiveTasks) {
        res.status(409).json({
          ok: false,
          error: '진행 중인 업무가 있습니다. 보류 및 백업 절차를 먼저 완료해 주세요.',
          activeTaskIds: activeTasks.map((t) => t.id),
        });
        return;
      }

      // Mark Antigravity agent as off-duty ('퇴근') in store before shutdown
      if (store && Array.isArray(store.agents)) {
        const updatedAgents = store.agents.map((a) =>
          a.id === 'antigravity' ? { ...a, workStatus: '퇴근' as const } : a
        );
        await writeLocalStore({ ...store, agents: updatedAgents, lastSavedAt: new Date().toISOString() });
      }

      await dispatchNotification({
        eventType: 'SYSTEM_SHUTDOWN',
        title: 'PC 원격 종료 승인됨',
        body: body.dryRun
          ? 'PC 원격 종료 테스트(dryRun)가 정상 검증되었습니다.'
          : '관리자 승인으로 15초 후 PC가 종료됩니다. 안티그래비티 퇴근 상태가 반영되었습니다.',
        skipWindowsExec: Boolean(body.dryRun),
      });

      if (!body.dryRun && process.platform === 'win32') {
        execFile('shutdown', ['/s', '/t', '15', '/c', 'CyberRabbit OS 관리자 원격 종료 승인']);
      }

      res.json({
        ok: true,
        scheduled: !body.dryRun,
        antigravityOffDuty: true,
        delaySeconds: 15,
      });
    } catch (err: unknown) {
      safeServerLog('control-center/system/shutdown', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('PC 종료 처리 중 오류가 발생했습니다.') });
    }
  });

  // 중앙통제실 AI 공통 노션 연동 브리지 (토큰 비노출 · 승인/허용 페이지 검증)
  app.post('/api/control-center/notion/command', async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const agentId = typeof body.agentId === 'string' ? body.agentId.trim() : '';
      const toolName = typeof body.toolName === 'string' ? body.toolName.trim() : '';
      const args = (body.args && typeof body.args === 'object' ? body.args : body) as Record<string, unknown>;
      if (!agentId || !isOsNotionToolName(toolName)) {
        res.status(400).json({
          ok: false,
          status: 'error',
          errorCode: 'INVALID_REQUEST',
          message: '유효한 agentId와 os_notion_* toolName이 필요합니다.',
        });
        return;
      }
      const result = await executeControlCenterNotionTool(agentId, toolName, args);
      const code = result.ok ? 200 : result.status === 'denied' ? 403 : result.status === 'pending_approval' ? 202 : 400;
      res.status(code).json(result);
    } catch (err: unknown) {
      safeServerLog('control-center/notion/command', err);
      res.status(500).json({ ok: false, status: 'error', error: sanitizeUserError('중앙통제실 노션 명령 처리에 실패했습니다.') });
    }
  });

  // 모듈형 파이프라인 작업 폴더 상태 조회 (C 드라이브 배제 확인용)
  app.get('/api/control-center/pipeline/workspace-info', async (_req, res) => {
    try {
      const workspaceDir = await resolveSafeWorkspaceDir();
      res.json({
        ok: true,
        workspaceDir,
        isCDrive: isWindowsCDrivePath(workspaceDir),
      });
    } catch (err: unknown) {
      safeServerLog('control-center/pipeline/workspace-info', err);
      res.status(500).json({ ok: false, error: sanitizeUserError('작업 폴더 정보를 확인하지 못했습니다.') });
    }
  });

  // 2순위/다음 타자 인계용 실시간 git status / diff 스냅샷 추출
  app.post('/api/control-center/pipeline/workspace-diff', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const projectId = PROJECT_CHOICES.find((p) => p === body.projectId);
      const diff = await captureWorkspaceDiff({ projectId });
      res.json(diff);
    } catch (err: unknown) {
      safeServerLog('control-center/pipeline/workspace-diff', err);
      res.status(500).json({ ok: false, repoDir: null, summary: '' });
    }
  });
}

