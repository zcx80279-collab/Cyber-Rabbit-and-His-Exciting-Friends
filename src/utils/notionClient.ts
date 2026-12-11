export interface NotionTargetPageDto {
  id: string;
  key: string;
  label: string;
  url: string;
  databaseId: string;
  viewId?: string;
  kind: 'memories' | 'assignments' | 'custom';
  builtIn: boolean;
  createdAt: string;
}

export interface NotionPropertySchemaDto {
  name: string;
  type: string;
  options?: Array<{ name: string; color?: string }>;
  readOnly?: boolean;
}

export interface NotionDataSourceInfoDto {
  id: string;
  name: string;
  titlePropertyName: string;
  properties: Record<string, NotionPropertySchemaDto>;
}

export interface NotionDatabaseInspectDto {
  databaseId: string;
  title: string;
  url?: string;
  dataSources: NotionDataSourceInfoDto[];
}

export interface NotionConnectionStatusDto {
  configured: boolean;
  connected: boolean;
  storage: 'windows-dpapi';
  maskedToken?: string;
  botName?: string;
  workspaceName?: string;
  planFileLimitNote: string;
  checkedAt: string;
  error?: string;
}

export interface NotionSettingsDto {
  overduePolicy: 'auto_run' | 'manual_confirm';
  requireApprovalForAiWrite: boolean;
}

export interface NotionScheduledFileRefDto {
  fileName: string;
  mimeType: string;
  role: 'preview_image' | 'texture_file' | 'attachment';
  stagedPath: string;
  sizeBytes: number;
}

export interface NotionScheduledJobDto {
  id: string;
  idempotencyKey: string;
  targetId: string;
  targetLabel: string;
  dataSourceId?: string;
  dataSourceName?: string;
  title: string;
  description?: string;
  date?: string;
  tags?: string[];
  properties?: Record<string, unknown>;
  files: NotionScheduledFileRefDto[];
  scheduledFor: string;
  scheduledDateKey: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'canceled';
  requestedBy: string;
  createdAt: string;
  updatedAt: string;
  executedAt?: string;
  notionPageId?: string;
  notionPageUrl?: string;
  errorMessage?: string;
  retryCount: number;
}

export interface NotionUploadHistoryDto {
  id: string;
  jobId?: string;
  action: 'create' | 'update' | 'scheduled_create' | 'connection_check';
  targetId?: string;
  targetLabel?: string;
  dataSourceName?: string;
  title?: string;
  requestedBy: string;
  ok: boolean;
  notionPageId?: string;
  notionPageUrl?: string;
  fileCount: number;
  errorMessage?: string;
  createdAt: string;
}

export interface NotionUploadFilePayload {
  fileName: string;
  mimeType?: string;
  dataBase64: string;
  role: 'preview_image' | 'texture_file' | 'attachment';
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || `요청 실패 (HTTP ${res.status})`);
  }
  return data as T;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`파일을 읽지 못했습니다: ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export const notionApi = {
  getTokenStatus: () =>
    apiJson<{
      ok: true;
      status: { configured: boolean; storage: 'windows-dpapi'; maskedToken?: string };
      settings: NotionSettingsDto;
    }>('/api/notion/token/status'),

  checkConnection: () =>
    apiJson<{ ok: true; status: NotionConnectionStatusDto; settings: NotionSettingsDto }>(
      '/api/notion/status'
    ),

  saveToken: (token: string) =>
    apiJson<{
      ok: true;
      saved: { maskedToken: string; storage: 'windows-dpapi' };
      connection: NotionConnectionStatusDto;
    }>('/api/notion/token', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),

  clearToken: () => apiJson<{ ok: true }>('/api/notion/token', { method: 'DELETE' }),

  updateSettings: (patch: Partial<NotionSettingsDto>) =>
    apiJson<{ ok: true; settings: NotionSettingsDto }>('/api/notion/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  listTargets: () =>
    apiJson<{ ok: true; mainPageUrl: string; targets: NotionTargetPageDto[] }>(
      '/api/notion/targets'
    ),

  addTarget: (label: string, url: string) =>
    apiJson<{ ok: true; target: NotionTargetPageDto }>('/api/notion/targets', {
      method: 'POST',
      body: JSON.stringify({ label, url }),
    }),

  removeTarget: (id: string) =>
    apiJson<{ ok: true; removed: boolean }>(`/api/notion/targets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  inspectTarget: (id: string) =>
    apiJson<{ ok: true; schema: NotionDatabaseInspectDto }>(
      `/api/notion/targets/${encodeURIComponent(id)}/schema`
    ),

  createEntry: (payload: {
    targetId: string;
    dataSourceId?: string;
    title: string;
    description?: string;
    date?: string;
    tags?: string[];
    properties?: Record<string, unknown>;
    previewImages?: NotionUploadFilePayload[];
    textureFiles?: NotionUploadFilePayload[];
    attachments?: NotionUploadFilePayload[];
  }) =>
    apiJson<{
      ok: true;
      result: { pageId: string; url?: string; dataSourceName: string };
    }>('/api/notion/entries', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listSchedules: () =>
    apiJson<{ ok: true; jobs: NotionScheduledJobDto[] }>('/api/notion/schedules'),

  createSchedule: (payload: {
    targetId: string;
    dataSourceId?: string;
    dataSourceName?: string;
    title: string;
    description?: string;
    date?: string;
    tags?: string[];
    properties?: Record<string, unknown>;
    previewImages?: NotionUploadFilePayload[];
    textureFiles?: NotionUploadFilePayload[];
    attachments?: NotionUploadFilePayload[];
    scheduledFor: string;
  }) =>
    apiJson<{ ok: true; job: NotionScheduledJobDto }>('/api/notion/schedules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSchedule: (
    jobId: string,
    patch: { title?: string; description?: string; scheduledFor?: string; date?: string }
  ) =>
    apiJson<{ ok: true; job: NotionScheduledJobDto }>(
      `/api/notion/schedules/${encodeURIComponent(jobId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  cancelSchedule: (jobId: string) =>
    apiJson<{ ok: true; job: NotionScheduledJobDto }>(
      `/api/notion/schedules/${encodeURIComponent(jobId)}`,
      { method: 'DELETE' }
    ),

  runScheduleNow: (jobId: string) =>
    apiJson<{ ok: boolean; job: NotionScheduledJobDto }>(
      `/api/notion/schedules/${encodeURIComponent(jobId)}/run`,
      { method: 'POST' }
    ),

  listHistory: (limit = 50) =>
    apiJson<{ ok: true; history: NotionUploadHistoryDto[] }>(
      `/api/notion/history?limit=${limit}`
    ),
};

export async function fetchDiaryCalendar() {
  const data = await apiJson<{
    items: Array<{ id: string; date: string; title: string; content: string; completed: boolean }>;
  }>('/api/notion/diary-calendar', { cache: 'no-store' });
  return data.items;
}
