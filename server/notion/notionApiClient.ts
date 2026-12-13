import fs from 'node:fs/promises';
import path from 'node:path';
import {
  NOTION_API_VERSION,
  NOTION_FREE_PLAN_MAX_BYTES,
  NOTION_MULTI_PART_CHUNK_BYTES,
  NOTION_PAID_PLAN_MAX_BYTES,
  NOTION_SINGLE_PART_MAX_BYTES,
  type NotionDatabaseInspectResult,
  type NotionDataSourceInfo,
  type NotionEntryPayload,
  type NotionFileInput,
  type NotionPropertySchema,
  type NotionTargetPage,
  type NotionUpdateEntryPayload,
} from './types.ts';

const NOTION_API_BASE = 'https://api.notion.com/v1';

export type FetchLike = typeof fetch;

export interface NotionApiClientOptions {
  fetchImpl?: FetchLike;
  apiBase?: string;
}

export interface UploadedNotionFile {
  fileUploadId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  role: NotionFileInput['role'];
}

export function normalizeNotionId(raw: string): string {
  const cleaned = raw.trim();
  const uuidMatch = cleaned.match(
    /([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/
  );
  if (uuidMatch) return uuidMatch[1].toLowerCase();

  const hexMatches = cleaned.match(/[0-9a-fA-F]{32}/g);
  if (hexMatches && hexMatches.length > 0) {
    const hex = hexMatches[0].toLowerCase();
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return cleaned;
}

export function extractNotionUrlIds(urlOrId: string): { databaseId: string; viewId?: string } {
  const trimmed = urlOrId.trim();
  try {
    const parsed = new URL(trimmed);
    const vParam = parsed.searchParams.get('v');
    const pathIdMatch = parsed.pathname.match(/[0-9a-fA-F]{32}|[0-9a-fA-F-]{36}/);
    const databaseId = pathIdMatch ? normalizeNotionId(pathIdMatch[0]) : normalizeNotionId(trimmed);
    const viewId = vParam ? normalizeNotionId(vParam) : undefined;
    return { databaseId, viewId };
  } catch {
    return { databaseId: normalizeNotionId(trimmed) };
  }
}

export function guessMimeType(fileName: string, fallback = 'application/octet-stream'): string {
  const ext = path.extname(fileName).toLowerCase();
  const map: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
    '.zip': 'application/zip',
    '.rar': 'application/vnd.rar',
    '.7z': 'application/x-7z-compressed',
    '.txt': 'text/plain',
    '.md': 'text/markdown',
    '.json': 'application/json',
    '.psd': 'image/vnd.adobe.photoshop',
    '.tga': 'image/x-tga',
    '.dds': 'image/vnd.ms-dds',
    '.exr': 'image/x-exr',
    '.hdr': 'image/vnd.radiance',
    '.blend': 'application/octet-stream',
    '.fbx': 'application/octet-stream',
    '.obj': 'text/plain',
    '.glb': 'model/gltf-binary',
    '.gltf': 'model/gltf+json',
  };
  return map[ext] || fallback;
}

function extractPlainTitle(richTextArray: unknown): string {
  if (!Array.isArray(richTextArray)) return '';
  return richTextArray
    .map((item) => {
      if (item && typeof item === 'object' && 'plain_text' in item) {
        return String((item as { plain_text?: unknown }).plain_text || '');
      }
      return '';
    })
    .join('');
}

function parsePropertiesSchema(rawProps: unknown): {
  titlePropertyName: string;
  properties: Record<string, NotionPropertySchema>;
} {
  const properties: Record<string, NotionPropertySchema> = {};
  let titlePropertyName = '이름';
  if (!rawProps || typeof rawProps !== 'object') {
    return { titlePropertyName, properties };
  }
  const readOnlyTypes = new Set([
    'created_time',
    'last_edited_time',
    'created_by',
    'last_edited_by',
    'formula',
    'rollup',
    'unique_id',
  ]);

  for (const [key, value] of Object.entries(rawProps as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const prop = value as Record<string, unknown>;
    const type = String(prop.type || 'unknown');
    const name = typeof prop.name === 'string' && prop.name.trim() ? prop.name : key;
    if (type === 'title') {
      titlePropertyName = name;
    }

    let options: Array<{ name: string; color?: string }> | undefined;
    if (type === 'select' && prop.select && typeof prop.select === 'object') {
      const opts = (prop.select as { options?: unknown[] }).options;
      if (Array.isArray(opts)) {
        options = opts
          .filter((o): o is { name: string; color?: string } => Boolean(o && typeof o === 'object' && 'name' in o))
          .map((o) => ({ name: String(o.name), color: o.color ? String(o.color) : undefined }));
      }
    } else if (type === 'multi_select' && prop.multi_select && typeof prop.multi_select === 'object') {
      const opts = (prop.multi_select as { options?: unknown[] }).options;
      if (Array.isArray(opts)) {
        options = opts
          .filter((o): o is { name: string; color?: string } => Boolean(o && typeof o === 'object' && 'name' in o))
          .map((o) => ({ name: String(o.name), color: o.color ? String(o.color) : undefined }));
      }
    } else if (type === 'status' && prop.status && typeof prop.status === 'object') {
      const opts = (prop.status as { options?: unknown[] }).options;
      if (Array.isArray(opts)) {
        options = opts
          .filter((o): o is { name: string; color?: string } => Boolean(o && typeof o === 'object' && 'name' in o))
          .map((o) => ({ name: String(o.name), color: o.color ? String(o.color) : undefined }));
      }
    }

    properties[name] = {
      name,
      type,
      options,
      readOnly: readOnlyTypes.has(type),
    };
  }

  return { titlePropertyName, properties };
}

function splitParagraphBlocks(text: string): Array<Record<string, unknown>> {
  const blocks: Array<Record<string, unknown>> = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  for (const line of lines) {
    if (line.length === 0) {
      blocks.push({
        object: 'block',
        type: 'paragraph',
        paragraph: { rich_text: [] },
      });
      continue;
    }
    for (let i = 0; i < line.length; i += 1900) {
      const chunk = line.slice(i, i + 1900);
      blocks.push({
        object: 'block',
        type: 'paragraph',
        paragraph: {
          rich_text: [{ type: 'text', text: { content: chunk } }],
        },
      });
    }
  }
  return blocks;
}

export function buildNotionBodyChildren(params: {
  previewImages: UploadedNotionFile[];
  textureFiles: UploadedNotionFile[];
  attachments: UploadedNotionFile[];
  description?: string;
}): Array<Record<string, unknown>> {
  const children: Array<Record<string, unknown>> = [];

  // 1. Preview images ALWAYS at the very top (ensures Gallery cover: page_content_first preview)
  for (const img of params.previewImages) {
    children.push({
      object: 'block',
      type: 'image',
      image: {
        type: 'file_upload',
        file_upload: { id: img.fileUploadId },
      },
    });
  }

  // 2. Texture files & general attachments strictly below preview images
  for (const file of [...params.textureFiles, ...params.attachments]) {
    children.push({
      object: 'block',
      type: 'file',
      file: {
        type: 'file_upload',
        file_upload: { id: file.fileUploadId },
        name: file.fileName,
      },
    });
  }

  // 3. User-provided description preserved verbatim
  if (typeof params.description === 'string' && params.description.length > 0) {
    children.push(...splitParagraphBlocks(params.description));
  }

  return children;
}

export function buildNotionProperties(
  schema: NotionDataSourceInfo,
  input: {
    title?: string;
    date?: string;
    tags?: string[];
    properties?: Record<string, unknown>;
  },
  uploadedFiles: UploadedNotionFile[]
): Record<string, unknown> {
  const props: Record<string, unknown> = {};

  if (typeof input.title === 'string' && input.title.length > 0) {
    const titleKey = schema.titlePropertyName || '이름';
    props[titleKey] = {
      title: [{ type: 'text', text: { content: input.title } }],
    };
  }

  if (typeof input.date === 'string' && input.date.trim().length > 0) {
    const dateProp = Object.values(schema.properties).find((p) => p.type === 'date' && !p.readOnly);
    if (dateProp) {
      props[dateProp.name] = { date: { start: input.date.trim() } };
    }
  }

  if (Array.isArray(input.tags) && input.tags.length > 0) {
    const tagProp =
      schema.properties['태그']?.type === 'multi_select'
        ? schema.properties['태그']
        : Object.values(schema.properties).find((p) => p.type === 'multi_select' && !p.readOnly);
    if (tagProp) {
      props[tagProp.name] = {
        multi_select: input.tags
          .map((t) => String(t).trim())
          .filter(Boolean)
          .map((name) => ({ name })),
      };
    }
  }

  if (uploadedFiles.length > 0) {
    const filesProp =
      schema.properties['파일과 미디어']?.type === 'files'
        ? schema.properties['파일과 미디어']
        : Object.values(schema.properties).find((p) => p.type === 'files' && !p.readOnly);
    if (filesProp) {
      props[filesProp.name] = {
        files: uploadedFiles.map((f) => ({
          type: 'file_upload',
          name: f.fileName,
          file_upload: { id: f.fileUploadId },
        })),
      };
    }
  }

  if (input.properties && typeof input.properties === 'object') {
    for (const [propName, rawVal] of Object.entries(input.properties)) {
      const def = schema.properties[propName];
      if (!def || def.readOnly) continue;
      if (rawVal === undefined) continue;

      switch (def.type) {
        case 'title':
          if (typeof rawVal === 'string') {
            props[propName] = { title: [{ type: 'text', text: { content: rawVal } }] };
          }
          break;
        case 'rich_text':
          if (typeof rawVal === 'string') {
            props[propName] = { rich_text: [{ type: 'text', text: { content: rawVal } }] };
          }
          break;
        case 'select':
          props[propName] = rawVal ? { select: { name: String(rawVal) } } : { select: null };
          break;
        case 'status':
          if (rawVal) {
            props[propName] = { status: { name: String(rawVal) } };
          }
          break;
        case 'multi_select':
          if (Array.isArray(rawVal)) {
            props[propName] = {
              multi_select: rawVal
                .map((v) => String(v).trim())
                .filter(Boolean)
                .map((name) => ({ name })),
            };
          }
          break;
        case 'date':
          props[propName] = rawVal ? { date: { start: String(rawVal) } } : { date: null };
          break;
        case 'checkbox':
          props[propName] = { checkbox: Boolean(rawVal) };
          break;
        case 'number':
          props[propName] = { number: rawVal === null || rawVal === '' ? null : Number(rawVal) };
          break;
        case 'url':
          props[propName] = { url: rawVal ? String(rawVal) : null };
          break;
        case 'email':
          props[propName] = { email: rawVal ? String(rawVal) : null };
          break;
        case 'phone_number':
          props[propName] = { phone_number: rawVal ? String(rawVal) : null };
          break;
        default:
          break;
      }
    }
  }

  return props;
}

export class NotionApiClient {
  private readonly fetchImpl: FetchLike;
  private readonly apiBase: string;

  constructor(options?: NotionApiClientOptions) {
    this.fetchImpl = options?.fetchImpl || globalThis.fetch.bind(globalThis);
    this.apiBase = options?.apiBase || NOTION_API_BASE;
  }

  private async requestJson<T>(
    token: string,
    method: string,
    endpoint: string,
    body?: unknown
  ): Promise<T> {
    const res = await this.fetchImpl(`${this.apiBase}${endpoint}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Notion-Version': NOTION_API_VERSION,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    const text = await res.text();
    let json: unknown = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { message: text };
    }

    if (!res.ok) {
      const errObj = json as { code?: string; message?: string };
      const detail = errObj.message || `HTTP ${res.status}`;
      if (res.status === 413 || /size|limit|exceed/i.test(detail)) {
        throw new Error(
          `노션 파일 용량 제한을 초과했습니다 (Free 요금제 5MB / Plus 이상 5GB): ${detail}`
        );
      }
      throw new Error(`Notion API 오류 (${res.status}${errObj.code ? ` ${errObj.code}` : ''}): ${detail}`);
    }

    return json as T;
  }

  async checkConnection(token: string): Promise<{
    botName: string;
    workspaceName?: string;
  }> {
    const me = await this.requestJson<{
      name?: string;
      bot?: { workspace_name?: string };
    }>(token, 'GET', '/users/me');

    return {
      botName: me.name || 'Notion Integration',
      workspaceName: me.bot?.workspace_name,
    };
  }

  /**
   * Dynamically discovers all data sources (e.g. all semesters in 과제물) without hardcoding.
   */
  async inspectDatabase(token: string, rawDatabaseId: string): Promise<NotionDatabaseInspectResult> {
    const databaseId = normalizeNotionId(rawDatabaseId);
    const db = await this.requestJson<{
      id: string;
      url?: string;
      title?: unknown[];
      properties?: Record<string, unknown>;
      data_sources?: Array<{ id: string; name?: string }>;
    }>(token, 'GET', `/databases/${databaseId}`);

    const dbTitle = extractPlainTitle(db.title) || 'Notion Database';
    const dataSources: NotionDataSourceInfo[] = [];

    if (Array.isArray(db.data_sources) && db.data_sources.length > 0) {
      for (const dsRef of db.data_sources) {
        try {
          const ds = await this.requestJson<{
            id: string;
            name?: string;
            title?: unknown[];
            properties?: Record<string, unknown>;
          }>(token, 'GET', `/data_sources/${dsRef.id}`);
          const parsed = parsePropertiesSchema(ds.properties);
          const dsName =
            (typeof ds.name === 'string' && ds.name.trim()) ||
            extractPlainTitle(ds.title) ||
            dsRef.name ||
            dbTitle;
          dataSources.push({
            id: ds.id || dsRef.id,
            name: dsName,
            titlePropertyName: parsed.titlePropertyName,
            properties: parsed.properties,
          });
        } catch {
          dataSources.push({
            id: dsRef.id,
            name: dsRef.name || dbTitle,
            titlePropertyName: '이름',
            properties: {},
          });
        }
      }
    } else {
      const parsed = parsePropertiesSchema(db.properties);
      dataSources.push({
        id: db.id || databaseId,
        name: dbTitle,
        titlePropertyName: parsed.titlePropertyName,
        properties: parsed.properties,
      });
    }

    return {
      databaseId: db.id || databaseId,
      title: dbTitle,
      url: db.url,
      dataSources,
    };
  }

  async queryDatabaseItems(
    token: string,
    rawDatabaseId: string,
    options?: {
      dataSourceId?: string;
      pageSize?: number;
      filter?: Record<string, unknown>;
      sorts?: Array<Record<string, unknown>>;
    }
  ): Promise<{ results: Array<Record<string, unknown>>; hasMore: boolean }> {
    const databaseId = normalizeNotionId(rawDatabaseId);
    const body: Record<string, unknown> = {
      page_size: Math.min(Math.max(options?.pageSize || 30, 1), 100),
    };
    if (options?.filter) body.filter = options.filter;
    if (options?.sorts) body.sorts = options.sorts;

    // 현재 API 버전은 데이터베이스 직접 조회(/databases/{id}/query)가 없어 데이터 소스로 조회한다.
    let dataSourceId = options?.dataSourceId;
    if (!dataSourceId) {
      const db = await this.requestJson<{ data_sources?: Array<{ id: string }> }>(token, 'GET', `/databases/${databaseId}`);
      dataSourceId = db.data_sources?.[0]?.id;
      if (!dataSourceId) throw new Error('조회할 데이터 소스를 찾을 수 없습니다.');
    }
    const endpoint = `/data_sources/${normalizeNotionId(dataSourceId)}/query`;

    const res = await this.requestJson<{
      results?: Array<Record<string, unknown>>;
      has_more?: boolean;
    }>(token, 'POST', endpoint, body);

    return {
      results: Array.isArray(res.results) ? res.results : [],
      hasMore: Boolean(res.has_more),
    };
  }

  async resolveFileBuffer(file: NotionFileInput): Promise<{ buffer: Buffer; mimeType: string; fileName: string }> {
    const fileName = path.basename(file.fileName || (file.filePath ? path.basename(file.filePath) : 'upload.bin'));
    const mimeType = file.mimeType || guessMimeType(fileName);

    if (file.dataBase64) {
      const clean = file.dataBase64.replace(/^data:[^;]+;base64,/, '');
      return { buffer: Buffer.from(clean, 'base64'), mimeType, fileName };
    }
    if (file.filePath) {
      const buffer = await fs.readFile(file.filePath);
      return { buffer, mimeType, fileName };
    }
    throw new Error(`첨부 파일 데이터가 없습니다: ${fileName}`);
  }

  /**
   * Official Notion File Upload API (/v1/file_uploads) — no external paid server required.
   */
  async uploadFile(token: string, file: NotionFileInput): Promise<UploadedNotionFile> {
    const { buffer, mimeType, fileName } = await this.resolveFileBuffer(file);
    const sizeBytes = buffer.byteLength;

    if (sizeBytes === 0) {
      throw new Error(`빈 파일은 업로드할 수 없습니다: ${fileName}`);
    }
    if (sizeBytes > NOTION_PAID_PLAN_MAX_BYTES) {
      throw new Error(`파일 크기가 Notion 최대 제한(5GB)을 초과했습니다: ${fileName}`);
    }

    const isMultiPart = sizeBytes > NOTION_SINGLE_PART_MAX_BYTES;
    const numberOfParts = isMultiPart
      ? Math.ceil(sizeBytes / NOTION_MULTI_PART_CHUNK_BYTES)
      : 1;

    const createBody = isMultiPart
      ? {
          mode: 'multi_part',
          filename: fileName,
          content_type: mimeType,
          number_of_parts: numberOfParts,
        }
      : {
          mode: 'single_part',
          filename: fileName,
          content_type: mimeType,
        };

    const created = await this.requestJson<{ id: string }>(
      token,
      'POST',
      '/file_uploads',
      createBody
    );

    if (!created.id) {
      throw new Error(`Notion 파일 업로드 세션을 생성하지 못했습니다: ${fileName}`);
    }

    for (let partIndex = 0; partIndex < numberOfParts; partIndex += 1) {
      const start = partIndex * NOTION_MULTI_PART_CHUNK_BYTES;
      const end = isMultiPart
        ? Math.min(start + NOTION_MULTI_PART_CHUNK_BYTES, sizeBytes)
        : sizeBytes;
      const chunk = buffer.subarray(start, end);

      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(chunk)], { type: mimeType }), fileName);
      if (isMultiPart) {
        form.append('part_number', String(partIndex + 1));
      }

      const sendRes = await this.fetchImpl(`${this.apiBase}/file_uploads/${created.id}/send`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Notion-Version': NOTION_API_VERSION,
        },
        body: form,
      });

      if (!sendRes.ok) {
        const errText = await sendRes.text();
        if (sendRes.status === 413 || sizeBytes > NOTION_FREE_PLAN_MAX_BYTES) {
          throw new Error(
            `파일 업로드 실패 (${fileName}, ${(sizeBytes / (1024 * 1024)).toFixed(2)}MB) — Notion 요금제 용량 제한(Free 5MB)을 확인해 주세요: ${errText}`
          );
        }
        throw new Error(`파일 업로드 실패 (${sendRes.status}): ${errText}`);
      }
    }

    if (isMultiPart) {
      await this.requestJson(token, 'POST', `/file_uploads/${created.id}/complete`, {});
    }

    return {
      fileUploadId: created.id,
      fileName,
      mimeType,
      sizeBytes,
      role: file.role,
    };
  }

  async createEntry(
    token: string,
    target: NotionTargetPage,
    payload: NotionEntryPayload
  ): Promise<{
    pageId: string;
    url?: string;
    dataSourceId: string;
    dataSourceName: string;
    uploadedFiles: UploadedNotionFile[];
  }> {
    const inspected = await this.inspectDatabase(token, target.databaseId);
    const chosenDs =
      (payload.dataSourceId
        ? inspected.dataSources.find(
            (ds) => normalizeNotionId(ds.id) === normalizeNotionId(payload.dataSourceId!)
          )
        : undefined) || inspected.dataSources[0];

    if (!chosenDs) {
      throw new Error(`대상 데이터베이스의 스키마를 찾을 수 없습니다: ${target.label}`);
    }

    const uploadedPreviewImages: UploadedNotionFile[] = [];
    for (const img of payload.previewImages || []) {
      uploadedPreviewImages.push(await this.uploadFile(token, { ...img, role: 'preview_image' }));
    }

    const uploadedTextures: UploadedNotionFile[] = [];
    for (const tex of payload.textureFiles || []) {
      uploadedTextures.push(await this.uploadFile(token, { ...tex, role: 'texture_file' }));
    }

    const uploadedAttachments: UploadedNotionFile[] = [];
    for (const att of payload.attachments || []) {
      uploadedAttachments.push(await this.uploadFile(token, { ...att, role: 'attachment' }));
    }

    const allUploaded = [...uploadedPreviewImages, ...uploadedTextures, ...uploadedAttachments];

    const properties = buildNotionProperties(
      chosenDs,
      {
        title: payload.title,
        date: payload.date,
        tags: payload.tags,
        properties: payload.properties,
      },
      allUploaded
    );

    const children = buildNotionBodyChildren({
      previewImages: uploadedPreviewImages,
      textureFiles: uploadedTextures,
      attachments: uploadedAttachments,
      description: payload.description,
    });

    const isMultiSource =
      inspected.dataSources.length > 1 ||
      normalizeNotionId(chosenDs.id) !== normalizeNotionId(inspected.databaseId);

    const parent = isMultiSource
      ? { type: 'data_source_id', data_source_id: chosenDs.id }
      : { type: 'database_id', database_id: inspected.databaseId };

    const created = await this.requestJson<{ id: string; url?: string }>(token, 'POST', '/pages', {
      parent,
      properties,
      ...(children.length > 0 ? { children } : {}),
    });

    return {
      pageId: created.id,
      url: created.url,
      dataSourceId: chosenDs.id,
      dataSourceName: chosenDs.name,
      uploadedFiles: allUploaded,
    };
  }

  async updateEntry(
    token: string,
    target: NotionTargetPage | undefined,
    payload: NotionUpdateEntryPayload
  ): Promise<{ pageId: string; url?: string; uploadedFiles: UploadedNotionFile[] }> {
    const pageId = normalizeNotionId(payload.pageId);
    let schema: NotionDataSourceInfo = {
      id: target?.databaseId || '',
      name: target?.label || '',
      titlePropertyName: '이름',
      properties: {},
    };

    if (target) {
      const inspected = await this.inspectDatabase(token, target.databaseId);
      const matched =
        (payload.dataSourceId
          ? inspected.dataSources.find(
              (ds) => normalizeNotionId(ds.id) === normalizeNotionId(payload.dataSourceId!)
            )
          : undefined) || inspected.dataSources[0];
      if (matched) schema = matched;
    }

    const uploadedPreviewImages: UploadedNotionFile[] = [];
    for (const img of payload.previewImages || []) {
      uploadedPreviewImages.push(await this.uploadFile(token, { ...img, role: 'preview_image' }));
    }
    const uploadedTextures: UploadedNotionFile[] = [];
    for (const tex of payload.textureFiles || []) {
      uploadedTextures.push(await this.uploadFile(token, { ...tex, role: 'texture_file' }));
    }
    const uploadedAttachments: UploadedNotionFile[] = [];
    for (const att of payload.attachments || []) {
      uploadedAttachments.push(await this.uploadFile(token, { ...att, role: 'attachment' }));
    }

    const allUploaded = [...uploadedPreviewImages, ...uploadedTextures, ...uploadedAttachments];
    const properties = buildNotionProperties(
      schema,
      {
        title: payload.title,
        date: payload.date,
        tags: payload.tags,
        properties: payload.properties,
      },
      allUploaded
    );

    let updatedUrl: string | undefined;
    if (Object.keys(properties).length > 0) {
      const updated = await this.requestJson<{ id: string; url?: string }>(
        token,
        'PATCH',
        `/pages/${pageId}`,
        { properties }
      );
      updatedUrl = updated.url;
    }

    const children = buildNotionBodyChildren({
      previewImages: uploadedPreviewImages,
      textureFiles: uploadedTextures,
      attachments: uploadedAttachments,
      description: payload.appendDescription,
    });

    if (children.length > 0) {
      await this.requestJson(token, 'PATCH', `/blocks/${pageId}/children`, { children });
    }

    return {
      pageId,
      url: updatedUrl,
      uploadedFiles: allUploaded,
    };
  }
}
