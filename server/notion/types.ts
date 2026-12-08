export const NOTION_MAIN_PAGE_URL =
  'https://app.notion.com/p/78ea59ff403e4cbd95605883f5506a3c';

export const NOTION_API_VERSION = '2025-09-03';
export const NOTION_FREE_PLAN_MAX_BYTES = 5 * 1024 * 1024; // 5MB
export const NOTION_SINGLE_PART_MAX_BYTES = 20 * 1024 * 1024; // 20MB
export const NOTION_MULTI_PART_CHUNK_BYTES = 10 * 1024 * 1024; // 10MB
export const NOTION_PAID_PLAN_MAX_BYTES = 5 * 1024 * 1024 * 1024; // 5GB

export type NotionTargetKind = 'memories' | 'assignments' | 'custom';

export interface NotionTargetPage {
  id: string;
  key: string;
  label: string;
  url: string;
  databaseId: string;
  viewId?: string;
  kind: NotionTargetKind;
  builtIn: boolean;
  createdAt: string;
}

export const INITIAL_NOTION_TARGETS: readonly NotionTargetPage[] = [
  {
    id: 'target-memories',
    key: 'memories',
    label: '추억 한조각',
    url: 'https://app.notion.com/p/42b51981716b80349d8bd3d4b987c7fc?v=42b51981716b80cfa4cb000cdee06419',
    databaseId: '42b51981-716b-8034-9d8b-d3d4b987c7fc',
    viewId: '42b51981-716b-80cf-a4cb-000cdee06419',
    kind: 'memories',
    builtIn: true,
    createdAt: '2026-12-08T00:00:00.000Z',
  },
  {
    id: 'target-assignments',
    key: 'assignments',
    label: '과제물',
    url: 'https://app.notion.com/p/3d151981716b80adaf29ec766ae9f825?v=3d151981716b8030a30b000c8a350e3d',
    databaseId: '3d151981-716b-80ad-af29-ec766ae9f825',
    viewId: '3d151981-716b-8030-a30b-000c8a350e3d',
    kind: 'assignments',
    builtIn: true,
    createdAt: '2026-12-08T00:00:00.000Z',
  },
];

export interface NotionPropertyOption {
  name: string;
  color?: string;
}

export interface NotionPropertySchema {
  name: string;
  type: string;
  options?: NotionPropertyOption[];
  readOnly?: boolean;
}

export interface NotionDataSourceInfo {
  id: string;
  name: string;
  titlePropertyName: string;
  properties: Record<string, NotionPropertySchema>;
}

export interface NotionDatabaseInspectResult {
  databaseId: string;
  title: string;
  url?: string;
  dataSources: NotionDataSourceInfo[];
}

export interface NotionFileInput {
  fileName: string;
  mimeType?: string;
  /** Local file path on disk (for OS desktop / AI requests) */
  filePath?: string;
  /** Base64 encoded content (for browser upload / staged snapshot) */
  dataBase64?: string;
  role: 'preview_image' | 'texture_file' | 'attachment';
}

export interface NotionEntryPayload {
  targetId: string;
  dataSourceId?: string;
  title: string;
  description?: string;
  date?: string;
  tags?: string[];
  /** Generic property overrides: { [propertyName]: string | string[] | boolean | null } */
  properties?: Record<string, unknown>;
  previewImages?: NotionFileInput[];
  textureFiles?: NotionFileInput[];
  attachments?: NotionFileInput[];
}

export interface NotionUpdateEntryPayload {
  pageId: string;
  targetId?: string;
  dataSourceId?: string;
  title?: string;
  date?: string;
  tags?: string[];
  properties?: Record<string, unknown>;
  appendDescription?: string;
  previewImages?: NotionFileInput[];
  textureFiles?: NotionFileInput[];
  attachments?: NotionFileInput[];
}

export type NotionJobStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'canceled';

export interface NotionScheduledFileRef {
  fileName: string;
  mimeType: string;
  role: 'preview_image' | 'texture_file' | 'attachment';
  stagedPath: string;
  sizeBytes: number;
}

export interface NotionScheduledJob {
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
  files: NotionScheduledFileRef[];
  scheduledFor: string; // ISO-8601 datetime or YYYY-MM-DDTHH:mm:ss
  scheduledDateKey: string; // YYYY-MM-DD
  status: NotionJobStatus;
  requestedBy: string; // 'user' | AI agent id
  createdAt: string;
  updatedAt: string;
  executedAt?: string;
  notionPageId?: string;
  notionPageUrl?: string;
  errorMessage?: string;
  retryCount: number;
}

export interface NotionUploadHistoryEntry {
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

export interface NotionConnectionStatus {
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

export interface NotionAiCommandInput {
  agentId: string;
  action: 'list' | 'inspect' | 'create' | 'update' | 'schedule' | 'cancel_schedule' | 'list_schedules';
  targetId: string;
  dataSourceId?: string;
  pageId?: string;
  jobId?: string;
  title?: string;
  description?: string;
  date?: string;
  tags?: string[];
  properties?: Record<string, unknown>;
  previewImages?: NotionFileInput[];
  textureFiles?: NotionFileInput[];
  attachments?: NotionFileInput[];
  scheduledFor?: string;
  /** True only when user/approval workflow explicitly authorized write */
  approved?: boolean;
  workOrderId?: string;
}

export interface NotionAiCommandResult {
  ok: boolean;
  status: 'executed' | 'scheduled' | 'pending_approval' | 'denied' | 'error';
  agentId: string;
  action: NotionAiCommandInput['action'];
  targetId: string;
  message: string;
  data?: unknown;
  errorCode?: string;
}
