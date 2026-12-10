import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { sanitizeSecretText } from '../controlCenter/security/secretSanitizer.ts';
import {
  NotionDpapiTokenStore,
  resolveNotionPrivateDir,
  type DpapiBackend,
} from './dpapiSecretStore.ts';
import {
  NotionApiClient,
  extractNotionUrlIds,
  guessMimeType,
  normalizeNotionId,
  type FetchLike,
} from './notionApiClient.ts';
import {
  INITIAL_NOTION_TARGETS,
  NOTION_MAIN_PAGE_URL,
  type NotionAiCommandInput,
  type NotionAiCommandResult,
  type NotionConnectionStatus,
  type NotionDatabaseInspectResult,
  type NotionEntryPayload,
  type NotionFileInput,
  type NotionScheduledFileRef,
  type NotionScheduledJob,
  type NotionTargetPage,
  type NotionUpdateEntryPayload,
  type NotionUploadHistoryEntry,
} from './types.ts';

export interface NotionWorkspaceSettings {
  overduePolicy: 'auto_run' | 'manual_confirm';
  requireApprovalForAiWrite: boolean;
}

const DEFAULT_SETTINGS: NotionWorkspaceSettings = {
  overduePolicy: 'auto_run',
  requireApprovalForAiWrite: true,
};

const PLAN_FILE_LIMIT_NOTE =
  'Notion Free 요금제: 파일당 최대 5MB / Plus·Business·Enterprise: 파일당 최대 5GB (20MB 초과는 멀티파트 자동 분할 업로드)';

function toDateKey(isoOrDate: string): string {
  const m = isoOrDate.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function computeJobIdempotencyKey(input: {
  targetId: string;
  dataSourceId?: string;
  title: string;
  scheduledFor: string;
  fileNames?: string[];
}): string {
  const normalized = JSON.stringify({
    targetId: input.targetId.trim(),
    dataSourceId: (input.dataSourceId || '').trim(),
    title: input.title.trim(),
    scheduledFor: input.scheduledFor.trim(),
    fileNames: [...(input.fileNames || [])].sort(),
  });
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 24);
}

export interface NotionServiceOptions {
  privateDir?: string | null;
  dpapiBackend?: DpapiBackend;
  fetchImpl?: FetchLike;
  apiBase?: string;
}

export class NotionWorkspaceService {
  private readonly baseDir: string;
  private readonly targetsPath: string;
  private readonly jobsPath: string;
  private readonly historyPath: string;
  private readonly settingsPath: string;
  private readonly stagedFilesDir: string;
  private readonly tokenStore: NotionDpapiTokenStore;
  private readonly apiClient: NotionApiClient;
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private isTickRunning = false;

  constructor(options?: NotionServiceOptions) {
    const privateRoot = resolveNotionPrivateDir(options?.privateDir);
    this.baseDir = path.join(privateRoot, 'notion');
    this.targetsPath = path.join(this.baseDir, 'targets.json');
    this.jobsPath = path.join(this.baseDir, 'scheduled-jobs.json');
    this.historyPath = path.join(this.baseDir, 'upload-history.json');
    this.settingsPath = path.join(this.baseDir, 'settings.json');
    this.stagedFilesDir = path.join(this.baseDir, 'staged-files');
    this.tokenStore = new NotionDpapiTokenStore({
      privateDir: privateRoot,
      backend: options?.dpapiBackend,
    });
    this.apiClient = new NotionApiClient({
      fetchImpl: options?.fetchImpl,
      apiBase: options?.apiBase,
    });
  }

  private async ensureDir(): Promise<void> {
    await fs.mkdir(this.baseDir, { recursive: true });
    await fs.mkdir(this.stagedFilesDir, { recursive: true });
  }

  private async readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private async writeJsonFile(filePath: string, data: unknown): Promise<void> {
    await this.ensureDir();
    await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
  }

  // ===== Token & Connection =====

  async saveToken(rawToken: string): Promise<{ maskedToken: string; storage: 'windows-dpapi' }> {
    return this.tokenStore.saveToken(rawToken);
  }

  async clearToken(): Promise<void> {
    await this.tokenStore.clearToken();
  }

  async getTokenStatus() {
    return this.tokenStore.getStatus();
  }

  private async requireToken(): Promise<string> {
    const token = await this.tokenStore.loadToken();
    if (!token) {
      throw new Error('Notion Integration Token이 설정되어 있지 않습니다. 설정에서 토큰을 등록해 주세요.');
    }
    return token;
  }

  async checkConnection(): Promise<NotionConnectionStatus> {
    const checkedAt = new Date().toISOString();
    const status = await this.tokenStore.getStatus();
    if (!status.configured) {
      return {
        configured: false,
        connected: false,
        storage: 'windows-dpapi',
        planFileLimitNote: PLAN_FILE_LIMIT_NOTE,
        checkedAt,
        error: 'Notion Integration Token이 등록되지 않았습니다.',
      };
    }

    try {
      const token = await this.requireToken();
      if (!/^(ntn|secret)_/.test(token)) {
        throw new Error(
          '저장된 키가 노션 키 형식이 아닙니다(노션 키는 "ntn_" 또는 "secret_"로 시작). 다른 서비스 키가 들어간 것 같으니 키를 삭제하고 노션 연동의 내부 연동 시크릿을 다시 넣어 주세요.'
        );
      }
      const me = await this.apiClient.checkConnection(token);
      await this.appendHistory({
        action: 'connection_check',
        requestedBy: 'user',
        ok: true,
        fileCount: 0,
      });
      return {
        configured: true,
        connected: true,
        storage: 'windows-dpapi',
        maskedToken: status.maskedToken,
        botName: me.botName,
        workspaceName: me.workspaceName,
        planFileLimitNote: PLAN_FILE_LIMIT_NOTE,
        checkedAt,
      };
    } catch (err: unknown) {
      const msg = sanitizeSecretText(err instanceof Error ? err.message : String(err));
      await this.appendHistory({
        action: 'connection_check',
        requestedBy: 'user',
        ok: false,
        fileCount: 0,
        errorMessage: msg,
      });
      return {
        configured: true,
        connected: false,
        storage: 'windows-dpapi',
        maskedToken: status.maskedToken,
        planFileLimitNote: PLAN_FILE_LIMIT_NOTE,
        checkedAt,
        error: msg,
      };
    }
  }

  // ===== Settings =====

  async getSettings(): Promise<NotionWorkspaceSettings> {
    const saved = await this.readJsonFile<Partial<NotionWorkspaceSettings>>(this.settingsPath, {});
    return {
      overduePolicy: saved.overduePolicy === 'manual_confirm' ? 'manual_confirm' : 'auto_run',
      requireApprovalForAiWrite:
        typeof saved.requireApprovalForAiWrite === 'boolean'
          ? saved.requireApprovalForAiWrite
          : DEFAULT_SETTINGS.requireApprovalForAiWrite,
    };
  }

  async updateSettings(patch: Partial<NotionWorkspaceSettings>): Promise<NotionWorkspaceSettings> {
    const current = await this.getSettings();
    const next: NotionWorkspaceSettings = {
      overduePolicy:
        patch.overduePolicy === 'manual_confirm' || patch.overduePolicy === 'auto_run'
          ? patch.overduePolicy
          : current.overduePolicy,
      requireApprovalForAiWrite:
        typeof patch.requireApprovalForAiWrite === 'boolean'
          ? patch.requireApprovalForAiWrite
          : current.requireApprovalForAiWrite,
    };
    await this.writeJsonFile(this.settingsPath, next);
    return next;
  }

  // ===== Target Pages Registry (Extensible) =====

  async listTargets(): Promise<{ mainPageUrl: string; targets: NotionTargetPage[] }> {
    const custom = await this.readJsonFile<NotionTargetPage[]>(this.targetsPath, []);
    const validCustom = Array.isArray(custom)
      ? custom.filter((t) => t && !t.builtIn && typeof t.id === 'string' && typeof t.url === 'string')
      : [];
    return {
      mainPageUrl: NOTION_MAIN_PAGE_URL,
      targets: [...INITIAL_NOTION_TARGETS, ...validCustom],
    };
  }

  async resolveTarget(idOrKey: string): Promise<NotionTargetPage | null> {
    const needle = idOrKey.trim().toLowerCase();
    const { targets } = await this.listTargets();
    return (
      targets.find(
        (t) =>
          t.id.toLowerCase() === needle ||
          t.key.toLowerCase() === needle ||
          t.label.toLowerCase() === needle ||
          normalizeNotionId(t.databaseId) === normalizeNotionId(idOrKey)
      ) || null
    );
  }

  async addCustomTarget(input: { label: string; url: string }): Promise<NotionTargetPage> {
    const label = input.label.trim();
    const url = input.url.trim();
    if (!label) throw new Error('페이지 이름을 입력해 주세요.');
    if (!/^https:\/\/(app\.notion\.com|www\.notion\.so|notion\.so)\//i.test(url)) {
      throw new Error('올바른 Notion 페이지 URL(https://app.notion.com/... 또는 https://www.notion.so/...)을 입력해 주세요.');
    }
    const { databaseId, viewId } = extractNotionUrlIds(url);
    const { targets } = await this.listTargets();
    if (targets.some((t) => normalizeNotionId(t.databaseId) === normalizeNotionId(databaseId))) {
      throw new Error('이미 등록된 Notion 페이지입니다.');
    }

    const created: NotionTargetPage = {
      id: `target-custom-${crypto.randomBytes(4).toString('hex')}`,
      key: `custom-${crypto.randomBytes(3).toString('hex')}`,
      label,
      url,
      databaseId,
      viewId,
      kind: 'custom',
      builtIn: false,
      createdAt: new Date().toISOString(),
    };

    const customOnly = targets.filter((t) => !t.builtIn);
    await this.writeJsonFile(this.targetsPath, [...customOnly, created]);
    return created;
  }

  async removeCustomTarget(targetId: string): Promise<boolean> {
    const { targets } = await this.listTargets();
    const found = targets.find((t) => t.id === targetId);
    if (!found) return false;
    if (found.builtIn) {
      throw new Error('기본 연동 페이지(추억 한조각, 과제물)는 삭제할 수 없습니다.');
    }
    const nextCustom = targets.filter((t) => !t.builtIn && t.id !== targetId);
    await this.writeJsonFile(this.targetsPath, nextCustom);
    return true;
  }

  // ===== Database Schema / Query / CRUD =====

  async inspectTarget(targetId: string): Promise<NotionDatabaseInspectResult> {
    const target = await this.resolveTarget(targetId);
    if (!target) throw new Error(`허용되지 않거나 존재하지 않는 Notion 대상입니다: ${targetId}`);
    const token = await this.requireToken();
    return this.apiClient.inspectDatabase(token, target.databaseId);
  }

  async queryTargetItems(
    targetId: string,
    options?: { dataSourceId?: string; pageSize?: number }
  ) {
    const target = await this.resolveTarget(targetId);
    if (!target) throw new Error(`허용되지 않거나 존재하지 않는 Notion 대상입니다: ${targetId}`);
    const token = await this.requireToken();
    return this.apiClient.queryDatabaseItems(token, target.databaseId, options);
  }

  async createEntry(payload: NotionEntryPayload, requestedBy = 'user') {
    const target = await this.resolveTarget(payload.targetId);
    if (!target) throw new Error(`허용되지 않거나 존재하지 않는 Notion 대상입니다: ${payload.targetId}`);
    if (!payload.title || !payload.title.trim()) {
      throw new Error('등록할 제목을 입력해 주세요.');
    }

    const token = await this.requireToken();
    const fileCount =
      (payload.previewImages?.length || 0) +
      (payload.textureFiles?.length || 0) +
      (payload.attachments?.length || 0);

    try {
      const result = await this.apiClient.createEntry(token, target, payload);
      await this.appendHistory({
        action: 'create',
        targetId: target.id,
        targetLabel: target.label,
        dataSourceName: result.dataSourceName,
        title: payload.title,
        requestedBy,
        ok: true,
        notionPageId: result.pageId,
        notionPageUrl: result.url,
        fileCount: result.uploadedFiles.length,
      });
      return result;
    } catch (err: unknown) {
      const msg = sanitizeSecretText(err instanceof Error ? err.message : String(err));
      await this.appendHistory({
        action: 'create',
        targetId: target.id,
        targetLabel: target.label,
        title: payload.title,
        requestedBy,
        ok: false,
        fileCount,
        errorMessage: msg,
      });
      throw new Error(msg);
    }
  }

  async updateEntry(payload: NotionUpdateEntryPayload, requestedBy = 'user') {
    const target = payload.targetId ? await this.resolveTarget(payload.targetId) : null;
    if (payload.targetId && !target) {
      throw new Error(`허용되지 않거나 존재하지 않는 Notion 대상입니다: ${payload.targetId}`);
    }
    const token = await this.requireToken();
    const fileCount =
      (payload.previewImages?.length || 0) +
      (payload.textureFiles?.length || 0) +
      (payload.attachments?.length || 0);

    try {
      const result = await this.apiClient.updateEntry(token, target || undefined, payload);
      await this.appendHistory({
        action: 'update',
        targetId: target?.id,
        targetLabel: target?.label,
        title: payload.title,
        requestedBy,
        ok: true,
        notionPageId: result.pageId,
        notionPageUrl: result.url,
        fileCount: result.uploadedFiles.length,
      });
      return result;
    } catch (err: unknown) {
      const msg = sanitizeSecretText(err instanceof Error ? err.message : String(err));
      await this.appendHistory({
        action: 'update',
        targetId: target?.id,
        targetLabel: target?.label,
        title: payload.title,
        requestedBy,
        ok: false,
        fileCount,
        errorMessage: msg,
      });
      throw new Error(msg);
    }
  }

  // ===== Scheduled Uploads =====

  async listScheduledJobs(): Promise<NotionScheduledJob[]> {
    const jobs = await this.readJsonFile<NotionScheduledJob[]>(this.jobsPath, []);
    return Array.isArray(jobs)
      ? [...jobs].sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor))
      : [];
  }

  private async saveScheduledJobs(jobs: NotionScheduledJob[]): Promise<void> {
    await this.writeJsonFile(this.jobsPath, jobs);
  }

  private async stageFilesForJob(
    jobId: string,
    inputs: NotionFileInput[]
  ): Promise<NotionScheduledFileRef[]> {
    if (inputs.length === 0) return [];
    const jobDir = path.join(this.stagedFilesDir, jobId);
    await fs.mkdir(jobDir, { recursive: true });
    const staged: NotionScheduledFileRef[] = [];

    for (let i = 0; i < inputs.length; i += 1) {
      const item = inputs[i];
      const { buffer, mimeType, fileName } = await this.apiClient.resolveFileBuffer(item);
      const safeName = `${String(i + 1).padStart(2, '0')}_${fileName.replace(/[<>:"/\\|?*]/g, '_')}`;
      const stagedPath = path.join(jobDir, safeName);
      await fs.writeFile(stagedPath, buffer);
      staged.push({
        fileName,
        mimeType: mimeType || guessMimeType(fileName),
        role: item.role,
        stagedPath,
        sizeBytes: buffer.byteLength,
      });
    }
    return staged;
  }

  async scheduleEntry(
    input: NotionEntryPayload & { scheduledFor: string; dataSourceName?: string },
    requestedBy = 'user'
  ): Promise<NotionScheduledJob> {
    const target = await this.resolveTarget(input.targetId);
    if (!target) throw new Error(`허용되지 않거나 존재하지 않는 Notion 대상입니다: ${input.targetId}`);
    if (!input.title || !input.title.trim()) {
      throw new Error('예약 등록할 제목을 입력해 주세요.');
    }
    if (!input.scheduledFor || Number.isNaN(new Date(input.scheduledFor).getTime())) {
      throw new Error('올바른 예약 날짜/시각을 지정해 주세요.');
    }

    const allFiles: NotionFileInput[] = [
      ...(input.previewImages || []).map((f) => ({ ...f, role: 'preview_image' as const })),
      ...(input.textureFiles || []).map((f) => ({ ...f, role: 'texture_file' as const })),
      ...(input.attachments || []).map((f) => ({ ...f, role: 'attachment' as const })),
    ];

    const idempotencyKey = computeJobIdempotencyKey({
      targetId: target.id,
      dataSourceId: input.dataSourceId,
      title: input.title,
      scheduledFor: input.scheduledFor,
      fileNames: allFiles.map((f) => f.fileName),
    });

    const jobs = await this.listScheduledJobs();
    const duplicate = jobs.find(
      (j) =>
        j.idempotencyKey === idempotencyKey &&
        (j.status === 'pending' || j.status === 'running' || j.status === 'completed')
    );
    if (duplicate) {
      throw new Error(
        `동일한 예약 작업이 이미 등록되어 있습니다 (${duplicate.title} / ${duplicate.scheduledFor}, 상태: ${duplicate.status}).`
      );
    }

    const jobId = `njob-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const stagedFiles = await this.stageFilesForJob(jobId, allFiles);
    const nowIso = new Date().toISOString();

    const job: NotionScheduledJob = {
      id: jobId,
      idempotencyKey,
      targetId: target.id,
      targetLabel: target.label,
      dataSourceId: input.dataSourceId,
      dataSourceName: input.dataSourceName,
      title: input.title,
      description: input.description,
      date: input.date || toDateKey(input.scheduledFor),
      tags: input.tags,
      properties: input.properties,
      files: stagedFiles,
      scheduledFor: input.scheduledFor,
      scheduledDateKey: toDateKey(input.scheduledFor),
      status: 'pending',
      requestedBy,
      createdAt: nowIso,
      updatedAt: nowIso,
      retryCount: 0,
    };

    await this.saveScheduledJobs([...jobs, job]);
    return job;
  }

  async updateScheduledJob(
    jobId: string,
    patch: {
      title?: string;
      description?: string;
      date?: string;
      tags?: string[];
      properties?: Record<string, unknown>;
      scheduledFor?: string;
      dataSourceId?: string;
      dataSourceName?: string;
    }
  ): Promise<NotionScheduledJob> {
    const jobs = await this.listScheduledJobs();
    const idx = jobs.findIndex((j) => j.id === jobId);
    if (idx < 0) throw new Error('예약 작업을 찾을 수 없습니다.');
    const existing = jobs[idx];
    if (existing.status === 'running' || existing.status === 'completed') {
      throw new Error('이미 실행 중이거나 완료된 예약 작업은 수정할 수 없습니다.');
    }

    const nextScheduledFor = patch.scheduledFor || existing.scheduledFor;
    if (Number.isNaN(new Date(nextScheduledFor).getTime())) {
      throw new Error('올바른 예약 날짜/시각을 지정해 주세요.');
    }

    const nextTitle = patch.title !== undefined ? patch.title : existing.title;
    const nextDataSourceId =
      patch.dataSourceId !== undefined ? patch.dataSourceId : existing.dataSourceId;
    const nextKey = computeJobIdempotencyKey({
      targetId: existing.targetId,
      dataSourceId: nextDataSourceId,
      title: nextTitle,
      scheduledFor: nextScheduledFor,
      fileNames: existing.files.map((f) => f.fileName),
    });

    const dup = jobs.find(
      (j) =>
        j.id !== jobId &&
        j.idempotencyKey === nextKey &&
        (j.status === 'pending' || j.status === 'running' || j.status === 'completed')
    );
    if (dup) {
      throw new Error('수정하려는 내용과 동일한 예약 작업이 이미 존재합니다.');
    }

    const updated: NotionScheduledJob = {
      ...existing,
      idempotencyKey: nextKey,
      title: nextTitle,
      description: patch.description !== undefined ? patch.description : existing.description,
      date: patch.date !== undefined ? patch.date : existing.date,
      tags: patch.tags !== undefined ? patch.tags : existing.tags,
      properties: patch.properties !== undefined ? patch.properties : existing.properties,
      dataSourceId: nextDataSourceId,
      dataSourceName:
        patch.dataSourceName !== undefined ? patch.dataSourceName : existing.dataSourceName,
      scheduledFor: nextScheduledFor,
      scheduledDateKey: toDateKey(nextScheduledFor),
      status: existing.status === 'failed' ? 'pending' : existing.status,
      errorMessage: existing.status === 'failed' ? undefined : existing.errorMessage,
      updatedAt: new Date().toISOString(),
    };

    const nextJobs = [...jobs];
    nextJobs[idx] = updated;
    await this.saveScheduledJobs(nextJobs);
    return updated;
  }

  async cancelScheduledJob(jobId: string): Promise<NotionScheduledJob> {
    const jobs = await this.listScheduledJobs();
    const idx = jobs.findIndex((j) => j.id === jobId);
    if (idx < 0) throw new Error('예약 작업을 찾을 수 없습니다.');
    const existing = jobs[idx];
    if (existing.status === 'running') {
      throw new Error('현재 실행 중인 작업은 취소할 수 없습니다.');
    }

    const updated: NotionScheduledJob = {
      ...existing,
      status: 'canceled',
      updatedAt: new Date().toISOString(),
    };
    const nextJobs = [...jobs];
    nextJobs[idx] = updated;
    await this.saveScheduledJobs(nextJobs);

    // Clean up staged files best-effort
    await fs.rm(path.join(this.stagedFilesDir, jobId), { recursive: true, force: true }).catch(() => {});
    return updated;
  }

  async executeScheduledJobById(jobId: string): Promise<NotionScheduledJob> {
    const jobs = await this.listScheduledJobs();
    const idx = jobs.findIndex((j) => j.id === jobId);
    if (idx < 0) throw new Error('예약 작업을 찾을 수 없습니다.');
    const job = jobs[idx];
    if (job.status === 'completed') return job;
    if (job.status === 'running') {
      throw new Error('이미 실행 중인 예약 작업입니다.');
    }

    // Mark running immediately to prevent duplicate concurrent execution
    const runningJob: NotionScheduledJob = {
      ...job,
      status: 'running',
      errorMessage: undefined,
      updatedAt: new Date().toISOString(),
    };
    jobs[idx] = runningJob;
    await this.saveScheduledJobs(jobs);

    try {
      const target = await this.resolveTarget(job.targetId);
      if (!target) throw new Error(`허용되지 않거나 삭제된 대상 페이지입니다: ${job.targetId}`);
      const token = await this.requireToken();

      const previewImages: NotionFileInput[] = [];
      const textureFiles: NotionFileInput[] = [];
      const attachments: NotionFileInput[] = [];

      for (const f of job.files) {
        const inputFile: NotionFileInput = {
          fileName: f.fileName,
          mimeType: f.mimeType,
          filePath: f.stagedPath,
          role: f.role,
        };
        if (f.role === 'preview_image') previewImages.push(inputFile);
        else if (f.role === 'texture_file') textureFiles.push(inputFile);
        else attachments.push(inputFile);
      }

      const result = await this.apiClient.createEntry(token, target, {
        targetId: target.id,
        dataSourceId: job.dataSourceId,
        title: job.title,
        description: job.description,
        date: job.date,
        tags: job.tags,
        properties: job.properties,
        previewImages,
        textureFiles,
        attachments,
      });

      const finishedAt = new Date().toISOString();
      const latestJobs = await this.listScheduledJobs();
      const latestIdx = latestJobs.findIndex((j) => j.id === jobId);
      const completedJob: NotionScheduledJob = {
        ...(latestIdx >= 0 ? latestJobs[latestIdx] : runningJob),
        status: 'completed',
        executedAt: finishedAt,
        updatedAt: finishedAt,
        notionPageId: result.pageId,
        notionPageUrl: result.url,
        dataSourceName: result.dataSourceName || job.dataSourceName,
        errorMessage: undefined,
      };
      if (latestIdx >= 0) {
        latestJobs[latestIdx] = completedJob;
        await this.saveScheduledJobs(latestJobs);
      }

      await this.appendHistory({
        jobId,
        action: 'scheduled_create',
        targetId: target.id,
        targetLabel: target.label,
        dataSourceName: result.dataSourceName,
        title: job.title,
        requestedBy: job.requestedBy,
        ok: true,
        notionPageId: result.pageId,
        notionPageUrl: result.url,
        fileCount: result.uploadedFiles.length,
      });

      await fs.rm(path.join(this.stagedFilesDir, jobId), { recursive: true, force: true }).catch(() => {});
      return completedJob;
    } catch (err: unknown) {
      const msg = sanitizeSecretText(err instanceof Error ? err.message : String(err));
      const failedAt = new Date().toISOString();
      const latestJobs = await this.listScheduledJobs();
      const latestIdx = latestJobs.findIndex((j) => j.id === jobId);
      const failedJob: NotionScheduledJob = {
        ...(latestIdx >= 0 ? latestJobs[latestIdx] : runningJob),
        status: 'failed',
        updatedAt: failedAt,
        errorMessage: msg,
        retryCount: (job.retryCount || 0) + 1,
      };
      if (latestIdx >= 0) {
        latestJobs[latestIdx] = failedJob;
        await this.saveScheduledJobs(latestJobs);
      }

      await this.appendHistory({
        jobId,
        action: 'scheduled_create',
        targetId: job.targetId,
        targetLabel: job.targetLabel,
        dataSourceName: job.dataSourceName,
        title: job.title,
        requestedBy: job.requestedBy,
        ok: false,
        fileCount: job.files.length,
        errorMessage: msg,
      });

      return failedJob;
    }
  }

  async runDueScheduledJobs(now = new Date()): Promise<NotionScheduledJob[]> {
    if (this.isTickRunning) return [];
    this.isTickRunning = true;
    const processed: NotionScheduledJob[] = [];
    try {
      const jobs = await this.listScheduledJobs();
      const nowMs = now.getTime();
      const due = jobs.filter((j) => {
        if (j.status !== 'pending') return false;
        const ts = new Date(j.scheduledFor).getTime();
        return !Number.isNaN(ts) && ts <= nowMs;
      });

      for (const job of due) {
        const result = await this.executeScheduledJobById(job.id);
        processed.push(result);
      }
    } finally {
      this.isTickRunning = false;
    }
    return processed;
  }

  startScheduler(intervalMs = 30_000): void {
    if (this.schedulerTimer) return;
    // Check overdue policy on startup
    void (async () => {
      try {
        const settings = await this.getSettings();
        if (settings.overduePolicy === 'auto_run') {
          await this.runDueScheduledJobs();
        }
      } catch {
        // Best-effort background tick
      }
    })();

    this.schedulerTimer = setInterval(() => {
      void (async () => {
        try {
          const settings = await this.getSettings();
          if (settings.overduePolicy === 'auto_run') {
            await this.runDueScheduledJobs();
          }
        } catch {
          // Best-effort background tick
        }
      })();
    }, intervalMs);
    this.schedulerTimer.unref?.();
  }

  stopScheduler(): void {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  // ===== Upload History =====

  async listHistory(limit = 50): Promise<NotionUploadHistoryEntry[]> {
    const items = await this.readJsonFile<NotionUploadHistoryEntry[]>(this.historyPath, []);
    if (!Array.isArray(items)) return [];
    return items.slice(0, Math.max(1, Math.min(limit, 200)));
  }

  private async appendHistory(
    entry: Omit<NotionUploadHistoryEntry, 'id' | 'createdAt'>
  ): Promise<NotionUploadHistoryEntry> {
    const full: NotionUploadHistoryEntry = {
      ...entry,
      id: `nhist-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      createdAt: new Date().toISOString(),
    };
    const prev = await this.readJsonFile<NotionUploadHistoryEntry[]>(this.historyPath, []);
    const next = [full, ...(Array.isArray(prev) ? prev : [])].slice(0, 200);
    await this.writeJsonFile(this.historyPath, next);
    return full;
  }

  // ===== Control Center AI Common Bridge =====

  async executeAiCommand(input: NotionAiCommandInput): Promise<NotionAiCommandResult> {
    const agentId = (input.agentId || '').trim();
    if (!agentId) {
      return {
        ok: false,
        status: 'denied',
        agentId: 'unknown',
        action: input.action,
        targetId: input.targetId,
        errorCode: 'MISSING_AGENT_ID',
        message: '요청한 중앙통제실 AI 식별자(agentId)가 없습니다.',
      };
    }

    // List schedules does not require a specific target
    if (input.action === 'list_schedules') {
      const jobs = await this.listScheduledJobs();
      return {
        ok: true,
        status: 'executed',
        agentId,
        action: input.action,
        targetId: input.targetId || 'all',
        message: `예약 작업 ${jobs.length}건을 조회했습니다.`,
        data: { jobs },
      };
    }

    // 1. OS permission check: target MUST be in user-approved target registry (no unauthorized page expansion)
    const target = await this.resolveTarget(input.targetId);
    if (!target) {
      return {
        ok: false,
        status: 'denied',
        agentId,
        action: input.action,
        targetId: input.targetId,
        errorCode: 'TARGET_NOT_ALLOWED',
        message: `승인되지 않은 노션 페이지(${input.targetId})에는 접근할 수 없습니다. 사용자 승인 없이 대상 페이지를 확대할 수 없습니다.`,
      };
    }

    // 2. Read-only actions
    if (input.action === 'inspect') {
      try {
        const schema = await this.inspectTarget(target.id);
        return {
          ok: true,
          status: 'executed',
          agentId,
          action: input.action,
          targetId: target.id,
          message: `${target.label} 데이터베이스 구조(${schema.dataSources.length}개 데이터 소스)를 조회했습니다.`,
          data: schema,
        };
      } catch (err: unknown) {
        return {
          ok: false,
          status: 'error',
          agentId,
          action: input.action,
          targetId: target.id,
          errorCode: 'NOTION_API_ERROR',
          message: sanitizeSecretText(err instanceof Error ? err.message : String(err)),
        };
      }
    }

    if (input.action === 'list') {
      try {
        const res = await this.queryTargetItems(target.id, { dataSourceId: input.dataSourceId });
        return {
          ok: true,
          status: 'executed',
          agentId,
          action: input.action,
          targetId: target.id,
          message: `${target.label} 항목 ${res.results.length}건을 조회했습니다.`,
          data: res,
        };
      } catch (err: unknown) {
        return {
          ok: false,
          status: 'error',
          agentId,
          action: input.action,
          targetId: target.id,
          errorCode: 'NOTION_API_ERROR',
          message: sanitizeSecretText(err instanceof Error ? err.message : String(err)),
        };
      }
    }

    // 3. Write / schedule actions — enforce Control Center approval rule
    const settings = await this.getSettings();
    if (settings.requireApprovalForAiWrite && !input.approved) {
      return {
        ok: false,
        status: 'pending_approval',
        agentId,
        action: input.action,
        targetId: target.id,
        errorCode: 'APPROVAL_REQUIRED',
        message: `중앙통제실 승인 규칙에 따라 AI(${agentId})의 노션 쓰기/예약 요청(${target.label})은 사용자 승인이 필요합니다.`,
      };
    }

    try {
      if (input.action === 'schedule') {
        if (!input.title || !input.scheduledFor) {
          return {
            ok: false,
            status: 'error',
            agentId,
            action: input.action,
            targetId: target.id,
            errorCode: 'INVALID_PARAMS',
            message: '예약 등록에는 title과 scheduledFor(예약 시각)가 필요합니다.',
          };
        }
        const job = await this.scheduleEntry(
          {
            targetId: target.id,
            dataSourceId: input.dataSourceId,
            title: input.title,
            description: input.description,
            date: input.date,
            tags: input.tags,
            properties: input.properties,
            previewImages: input.previewImages,
            textureFiles: input.textureFiles,
            attachments: input.attachments,
            scheduledFor: input.scheduledFor,
          },
          agentId
        );
        return {
          ok: true,
          status: 'scheduled',
          agentId,
          action: input.action,
          targetId: target.id,
          message: `${target.label}에 예약 업로드(${job.scheduledFor})를 등록했습니다.`,
          data: { job },
        };
      }

      if (input.action === 'cancel_schedule') {
        if (!input.jobId) {
          return {
            ok: false,
            status: 'error',
            agentId,
            action: input.action,
            targetId: target.id,
            errorCode: 'INVALID_PARAMS',
            message: '취소할 예약 작업 ID(jobId)가 필요합니다.',
          };
        }
        const canceled = await this.cancelScheduledJob(input.jobId);
        return {
          ok: true,
          status: 'executed',
          agentId,
          action: input.action,
          targetId: target.id,
          message: `예약 작업(${canceled.title})을 취소했습니다.`,
          data: { job: canceled },
        };
      }

      if (input.action === 'create') {
        if (!input.title) {
          return {
            ok: false,
            status: 'error',
            agentId,
            action: input.action,
            targetId: target.id,
            errorCode: 'INVALID_PARAMS',
            message: '등록할 제목(title)이 필요합니다.',
          };
        }
        const created = await this.createEntry(
          {
            targetId: target.id,
            dataSourceId: input.dataSourceId,
            title: input.title,
            description: input.description,
            date: input.date,
            tags: input.tags,
            properties: input.properties,
            previewImages: input.previewImages,
            textureFiles: input.textureFiles,
            attachments: input.attachments,
          },
          agentId
        );
        return {
          ok: true,
          status: 'executed',
          agentId,
          action: input.action,
          targetId: target.id,
          message: `${target.label}에 "${input.title}" 항목을 등록했습니다.`,
          data: created,
        };
      }

      if (input.action === 'update') {
        if (!input.pageId) {
          return {
            ok: false,
            status: 'error',
            agentId,
            action: input.action,
            targetId: target.id,
            errorCode: 'INVALID_PARAMS',
            message: '수정할 노션 페이지 ID(pageId)가 필요합니다.',
          };
        }
        const updated = await this.updateEntry(
          {
            pageId: input.pageId,
            targetId: target.id,
            dataSourceId: input.dataSourceId,
            title: input.title,
            date: input.date,
            tags: input.tags,
            properties: input.properties,
            appendDescription: input.description,
            previewImages: input.previewImages,
            textureFiles: input.textureFiles,
            attachments: input.attachments,
          },
          agentId
        );
        return {
          ok: true,
          status: 'executed',
          agentId,
          action: input.action,
          targetId: target.id,
          message: `${target.label} 항목(${input.pageId})을 수정했습니다.`,
          data: updated,
        };
      }

      return {
        ok: false,
        status: 'error',
        agentId,
        action: input.action,
        targetId: target.id,
        errorCode: 'UNSUPPORTED_ACTION',
        message: `지원하지 않는 노션 작업입니다: ${input.action}`,
      };
    } catch (err: unknown) {
      return {
        ok: false,
        status: 'error',
        agentId,
        action: input.action,
        targetId: target.id,
        errorCode: 'EXECUTION_FAILED',
        message: sanitizeSecretText(err instanceof Error ? err.message : String(err)),
      };
    }
  }
}

let sharedNotionService: NotionWorkspaceService | null = null;

export function getSharedNotionService(options?: NotionServiceOptions): NotionWorkspaceService {
  if (!sharedNotionService) {
    sharedNotionService = new NotionWorkspaceService(options);
  }
  return sharedNotionService;
}

export function resetSharedNotionServiceForTest(service?: NotionWorkspaceService | null): void {
  if (sharedNotionService) {
    sharedNotionService.stopScheduler();
  }
  sharedNotionService = service ?? null;
}
