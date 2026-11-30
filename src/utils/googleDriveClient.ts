import {
  CYBER_DIARY_DRIVE_FOLDER_NAME,
  RECOVERY_BACKUP_FOLDER_SEGMENTS,
} from './googleDriveBackupSchema';

export interface DriveBackupFileEntry {
  id: string;
  name: string;
  size: number;
  createdTime: string;
  modifiedTime: string;
  mimeType: string;
}

export interface DriveUploadResult {
  id: string;
  name: string;
  size: number;
  createdTime: string;
}

export class GoogleDriveAuthError extends Error {
  readonly status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = 'GoogleDriveAuthError';
    this.status = status;
  }
}

export class DriveFileNotFoundError extends Error {}

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';

async function parseDriveErrorMessage(res: Response): Promise<string> {
  try {
    const json = await res.json();
    const msg = json?.error?.message;
    if (typeof msg === 'string' && msg.trim()) {
      return `${msg} (HTTP ${res.status})`;
    }
  } catch {}
  return `Google Drive API 요청 실패 (HTTP ${res.status})`;
}

const DRIVE_FETCH_TIMEOUT_MS = 15000;
const DRIVE_SMALL_UPLOAD_TIMEOUT_MS = 60000;
const DRIVE_CHUNK_UPLOAD_TIMEOUT_MS = 120000;
const DRIVE_MULTIPART_MAX_BYTES = 4 * 1024 * 1024;
const DRIVE_RESUMABLE_CHUNK_BYTES = 8 * 1024 * 1024;

async function driveFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {},
  timeoutMs = DRIVE_FETCH_TIMEOUT_MS
): Promise<Response> {
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${accessToken}`);

  const controller = !init.signal && timeoutMs > 0 ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers,
      signal: init.signal ?? controller?.signal,
    });
  } catch (err) {
    if (controller && err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Google Drive 응답 시간이 초과되었어요. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (res.status === 401 || res.status === 403) {
    const errText = await parseDriveErrorMessage(res);
    throw new GoogleDriveAuthError(
      `Google Drive 인증이 만료되었거나 권한이 없어요: ${errText}`,
      res.status
    );
  }

  return res;
}

export interface EnsuredDriveFolderPath {
  id: string;
  name: string;
  path: string;
  parentFolderId?: string;
  parentFolderName?: string;
}

/**
 * Splits a folder path string (e.g. `'사이버 토끼 OS백업 > 사이버 토끼 OS 백업'`)
 * or segment array into clean non-empty folder names.
 */
export function parseDriveFolderPathSegments(
  folderNameOrPath: string | readonly string[]
): string[] {
  const rawList = Array.isArray(folderNameOrPath)
    ? folderNameOrPath
    : String(folderNameOrPath || '').split(/[>/]/);
  return rawList.map((segment) => String(segment || '').trim()).filter(Boolean);
}

/**
 * Finds an existing non-trashed folder by exact name under `parentId`, or creates it once
 * if absent. Never creates duplicate folders with the same name under the same parent.
 */
export async function findOrCreateDriveFolder(
  accessToken: string,
  folderName: string,
  parentId = 'root'
): Promise<{ id: string; name: string; created: boolean }> {
  const trimmedName = String(folderName || '').trim();
  if (!trimmedName) {
    throw new Error('Google Drive 폴더 이름이 비어 있어요.');
  }
  const safeParent = String(parentId || 'root').trim() || 'root';
  const escapedName = trimmedName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const escapedParent = safeParent.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = `mimeType='${FOLDER_MIME_TYPE}' and name='${escapedName}' and '${escapedParent}' in parents and trashed=false`;
  const listUrl = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(
    q
  )}&orderBy=createdTime asc&fields=files(id,name,createdTime)&spaces=drive&pageSize=10&supportsAllDrives=true&includeItemsFromAllDrives=true`;

  const listRes = await driveFetch(listUrl, accessToken, { method: 'GET' });
  if (!listRes.ok) {
    throw new Error(await parseDriveErrorMessage(listRes));
  }

  const listData = (await listRes.json()) as {
    files?: Array<{ id?: string; name?: string }>;
  };

  const existingFolder = listData.files?.find(
    (f) => typeof f?.id === 'string' && f.id.trim().length > 0
  );
  if (existingFolder?.id) {
    console.info('[GoogleDriveClient] Found existing Drive folder', {
      folderName: trimmedName,
      parentId: safeParent,
      folderId: existingFolder.id,
    });
    return {
      id: existingFolder.id,
      name: existingFolder.name || trimmedName,
      created: false,
    };
  }

  console.info('[GoogleDriveClient] Creating Drive folder', {
    folderName: trimmedName,
    parentId: safeParent,
  });
  const createUrl = `${DRIVE_API_BASE}/files?fields=id,name${
    safeParent !== 'root' ? '&supportsAllDrives=true' : ''
  }`;
  const createRes = await driveFetch(createUrl, accessToken, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify({
      name: trimmedName,
      mimeType: FOLDER_MIME_TYPE,
      parents: [safeParent],
    }),
  });

  if (!createRes.ok) {
    throw new Error(await parseDriveErrorMessage(createRes));
  }

  const created = (await createRes.json()) as { id?: string; name?: string };
  if (!created?.id || typeof created.id !== 'string') {
    throw new Error(`Google Drive에「${trimmedName}」폴더를 생성했으나 폴더 ID를 확인하지 못했어요.`);
  }

  console.info('[GoogleDriveClient] Created Drive folder', {
    folderName: created.name || trimmedName,
    parentId: safeParent,
    folderId: created.id,
  });
  return {
    id: created.id,
    name: created.name || trimmedName,
    created: true,
  };
}

/**
 * Ensures a nested Google Drive folder path exists (e.g. `['사이버 토끼 OS백업', '사이버 토끼 OS 백업']`),
 * reusing existing folders at every level so duplicate folders are never created.
 */
export async function ensureDriveFolderPath(
  accessToken: string,
  folderNameOrPath: string | readonly string[],
  rootParentId = 'root'
): Promise<EnsuredDriveFolderPath> {
  const segments = parseDriveFolderPathSegments(folderNameOrPath);
  if (segments.length === 0) {
    throw new Error('유효한 Google Drive 폴더 경로를 입력해 주세요.');
  }

  let currentParentId = rootParentId || 'root';
  let parentFolderId: string | undefined;
  let parentFolderName: string | undefined;
  let currentId = '';
  let currentName = '';
  const resolvedNames: string[] = [];

  for (const segment of segments) {
    const folder = await findOrCreateDriveFolder(accessToken, segment, currentParentId);
    if (currentId) {
      parentFolderId = currentId;
      parentFolderName = currentName;
    }
    currentId = folder.id;
    currentName = folder.name;
    currentParentId = folder.id;
    resolvedNames.push(folder.name);
  }

  return {
    id: currentId,
    name: currentName,
    path: resolvedNames.join(' > '),
    ...(parentFolderId ? { parentFolderId } : {}),
    ...(parentFolderName ? { parentFolderName } : {}),
  };
}

/**
 * Finds or creates the recovery backup folder path (`사이버 토끼 OS백업 > 사이버 토끼 OS 백업`)
 * in Google Drive without creating duplicate folders.
 */
export async function ensureCyberDiaryBackupFolder(
  accessToken: string,
  folderNameOrPath: string | readonly string[] = RECOVERY_BACKUP_FOLDER_SEGMENTS
): Promise<string> {
  const targetPath = folderNameOrPath || CYBER_DIARY_DRIVE_FOLDER_NAME;
  const ensured = await ensureDriveFolderPath(accessToken, targetPath, 'root');
  return ensured.id;
}

/**
 * Uploads a JSON backup payload into the specified Google Drive folder using
 * multipart/related upload and strictly verifies the returned file ID.
 */
export async function uploadBackupJsonMultipart(options: {
  accessToken: string;
  folderId: string;
  fileName: string;
  jsonContent: string | string[];
  fileId?: string;
  properties?: Record<string, string>;
}): Promise<DriveUploadResult> {
  const { accessToken, folderId, fileName, jsonContent } = options;

  const boundary = `cyberdiary_multipart_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 10)}`;

  const metadata = {
    name: fileName,
    mimeType: 'application/json',
    parents: [folderId],
    ...(options.fileId ? {id: options.fileId} : {}),
    ...(options.properties ? {properties: options.properties} : {}),
  };

  const preamble =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n`;

  const epilogue = `\r\n--${boundary}--`;

  const jsonParts = Array.isArray(jsonContent) ? jsonContent : [jsonContent];
  const jsonLength = jsonParts.reduce((sum, p) => sum + p.length, 0);

  const multipartBlob = new Blob([preamble, ...jsonParts, epilogue], {
    type: `multipart/related; boundary=${boundary}`,
  });

  console.info('[GoogleDriveClient] Starting multipart upload', {
    folderId,
    fileName,
    jsonBytes: jsonLength,
    multipartBytes: multipartBlob.size,
  });

  const jsonBlob = new Blob(jsonParts, { type: 'application/json; charset=UTF-8' });
  type UploadedDriveFile = {
    id?: string;
    name?: string;
    size?: string | number;
    createdTime?: string;
    modifiedTime?: string;
  };
  let uploaded: UploadedDriveFile | null = null;

  if (jsonBlob.size <= DRIVE_MULTIPART_MAX_BYTES) {
    const uploadUrl = `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart${options.fileId ? '&supportsAllDrives=true' : ''}&fields=id,name,size,createdTime,modifiedTime`;

    const uploadRes = await driveFetch(
      uploadUrl,
      accessToken,
      {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBlob,
      },
      DRIVE_SMALL_UPLOAD_TIMEOUT_MS
    );

    if (!uploadRes.ok) {
      throw new Error(await parseDriveErrorMessage(uploadRes));
    }

    uploaded = (await uploadRes.json()) as typeof uploaded;
  } else {
    const initUrl = `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable${options.fileId ? '&supportsAllDrives=true' : ''}&fields=id,name,size,createdTime,modifiedTime`;
    const initRes = await driveFetch(
      initUrl,
      accessToken,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Length': String(jsonBlob.size),
        },
        body: JSON.stringify(metadata),
      },
      DRIVE_SMALL_UPLOAD_TIMEOUT_MS
    );

    if (!initRes.ok) {
      throw new Error(await parseDriveErrorMessage(initRes));
    }

    const sessionUri = initRes.headers.get('Location') || initRes.headers.get('location');
    if (!sessionUri) {
      throw new Error('Google Drive 분할 업로드 세션을 시작하지 못했어요.');
    }

    let offset = 0;
    while (offset < jsonBlob.size) {
      const end = Math.min(offset + DRIVE_RESUMABLE_CHUNK_BYTES, jsonBlob.size);
      const chunk = jsonBlob.slice(offset, end);
      const chunkRes = await driveFetch(
        sessionUri,
        accessToken,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json; charset=UTF-8',
            'Content-Range': `bytes ${offset}-${end - 1}/${jsonBlob.size}`,
          },
          body: chunk,
        },
        DRIVE_CHUNK_UPLOAD_TIMEOUT_MS
      );

      if (chunkRes.status === 308) {
        offset = end;
        continue;
      }

      if (!chunkRes.ok) {
        throw new Error(await parseDriveErrorMessage(chunkRes));
      }

      uploaded = (await chunkRes.json()) as typeof uploaded;
      offset = end;
    }
  }

  const uploadedFile = uploaded as UploadedDriveFile | null;
  if (!uploadedFile?.id || typeof uploadedFile.id !== 'string' || !uploadedFile.id.trim()) {
    throw new Error('Google Drive 업로드 응답에서 유효한 파일 ID가 검증되지 않았어요.');
  }

  console.info('[GoogleDriveClient] Upload response received, verifying file ID metadata', {
    fileId: uploadedFile.id,
    fileName: uploadedFile.name || fileName,
  });

  // Secondary metadata verification check to guarantee the file exists in Drive
  const verifyUrl = `${DRIVE_API_BASE}/files/${encodeURIComponent(
    uploadedFile.id
  )}?${options.fileId ? 'supportsAllDrives=true&' : ''}fields=id,name,size,createdTime,trashed`;
  const verifyRes = await driveFetch(verifyUrl, accessToken, { method: 'GET' });
  if (!verifyRes.ok) {
    throw new Error('업로드된 백업 파일 검증 요청에 실패했어요.');
  }
  const verified = (await verifyRes.json()) as {
    id?: string;
    name?: string;
    size?: string | number;
    createdTime?: string;
    trashed?: boolean;
  };

  if (!verified?.id || verified.id !== uploadedFile.id || verified.trashed) {
    throw new Error('Google Drive에서 업로드된 백업 파일의 무결성을 확인하지 못했어요.');
  }

  const resolvedSize = Number(verified.size ?? uploadedFile.size ?? multipartBlob.size) || multipartBlob.size;

  console.info('[GoogleDriveClient] Verified uploaded Drive file', {
    fileId: verified.id,
    fileName: verified.name || uploadedFile.name || fileName,
    size: resolvedSize,
    createdTime: verified.createdTime || uploadedFile.createdTime,
  });

  return {
    id: verified.id,
    name: verified.name || uploadedFile.name || fileName,
    size: resolvedSize,
    createdTime: verified.createdTime || uploadedFile.createdTime || new Date().toISOString(),
  };
}

/**
 * Updates an existing Google Drive JSON file in place (PATCH uploadType=media)
 * so shared registry / calendar sync files remain a single canonical file.
 */
export async function updateDriveJsonFile(options: {
  accessToken: string;
  fileId: string;
  jsonContent: string;
}): Promise<DriveUploadResult> {
  const { accessToken, fileId, jsonContent } = options;
  const uploadUrl = `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(
    fileId
  )}?uploadType=media&fields=id,name,size,createdTime,modifiedTime`;

  const uploadRes = await driveFetch(uploadUrl, accessToken, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: jsonContent,
  });

  if (!uploadRes.ok) {
    const message = await parseDriveErrorMessage(uploadRes);
    if (uploadRes.status === 404) throw new DriveFileNotFoundError(message);
    throw new Error(message);
  }

  const updated = (await uploadRes.json()) as {
    id?: string;
    name?: string;
    size?: string | number;
    createdTime?: string;
    modifiedTime?: string;
  };

  if (!updated?.id || typeof updated.id !== 'string') {
    throw new Error('Google Drive 파일 업데이트 응답에서 유효한 파일 ID를 확인하지 못했어요.');
  }

  return {
    id: updated.id,
    name: updated.name || fileId,
    size: Number(updated.size) || jsonContent.length,
    createdTime: updated.modifiedTime || updated.createdTime || new Date().toISOString(),
  };
}

/**
 * Lists backup JSON files inside the `CyberDiary Backup` folder sorted newest first.
 */
export async function listDriveBackupFiles(
  accessToken: string,
  folderId?: string
): Promise<{ folderId: string; files: DriveBackupFileEntry[] }> {
  const resolvedFolderId = folderId || (await ensureCyberDiaryBackupFolder(accessToken));
  const escapedFolderId = resolvedFolderId.replace(/'/g, "\\'");
  const q = `'${escapedFolderId}' in parents and trashed=false and (mimeType='application/json' or name contains 'CyberDiary_Backup_' or name contains '.json')`;
  const url = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(
    q
  )}&orderBy=createdTime desc&pageSize=50&fields=files(id,name,size,createdTime,modifiedTime,mimeType)&spaces=drive`;

  const res = await driveFetch(url, accessToken, { method: 'GET' });
  if (!res.ok) {
    throw new Error(await parseDriveErrorMessage(res));
  }

  const data = (await res.json()) as {
    files?: Array<{
      id?: string;
      name?: string;
      size?: string | number;
      createdTime?: string;
      modifiedTime?: string;
      mimeType?: string;
    }>;
  };

  const files: DriveBackupFileEntry[] = (data.files || [])
    .filter((f) => typeof f?.id === 'string' && f.id.trim().length > 0)
    .map((f) => ({
      id: f.id!,
      name: f.name || 'CyberDiary_Backup.json',
      size: Number(f.size) || 0,
      createdTime: f.createdTime || f.modifiedTime || new Date().toISOString(),
      modifiedTime: f.modifiedTime || f.createdTime || new Date().toISOString(),
      mimeType: f.mimeType || 'application/json',
    }));

  console.info('[GoogleDriveClient] Listed backup files', {
    folderId: resolvedFolderId,
    fileCount: files.length,
  });

  return { folderId: resolvedFolderId, files };
}

/**
 * Downloads a backup JSON file's raw text from Google Drive by file ID.
 */
export async function downloadDriveBackupFileContent(
  accessToken: string,
  fileId: string,
  shared = false
): Promise<string> {
  console.info('[GoogleDriveClient] Downloading backup file content', { fileId });
  const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media${shared ? '&supportsAllDrives=true' : ''}`;
  const res = await driveFetch(url, accessToken, { method: 'GET' });
  if (!res.ok) {
    const message = await parseDriveErrorMessage(res);
    if (res.status === 404) throw new DriveFileNotFoundError(message);
    throw new Error(message);
  }
  const content = await res.text();
  console.info('[GoogleDriveClient] Downloaded backup file content', {
    fileId,
    contentLength: content.length,
  });
  return content;
}

/**
 * Deletes a specific backup file from Google Drive (requires explicit user confirmation in UI before calling).
 */
export async function deleteDriveBackupFile(
  accessToken: string,
  fileId: string
): Promise<void> {
  console.info('[GoogleDriveClient] Deleting Drive backup file', { fileId });
  const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`;
  const res = await driveFetch(url, accessToken, { method: 'DELETE' });
  if (!res.ok && res.status !== 204) {
    throw new Error(await parseDriveErrorMessage(res));
  }
  console.info('[GoogleDriveClient] Deleted Drive backup file', { fileId });
}

const SHARED_FOLDER_FIELDS = 'id,name,mimeType,trashed,parents,capabilities(canAddChildren,canListChildren)';
const SHARED_TARGET_FIELDS =
  'id,name,mimeType,trashed,parents,modifiedTime,webViewLink,capabilities(canAddChildren,canListChildren,canDownload,canEdit)';

export const SHARED_WORK_ROOT_FOLDER_NAME = '매직토끼의 두근두근 데이터' as const;
export const SHARED_WORK_OS_FOLDER_NAME = '사이버 토끼 OS' as const;
export const SHARED_WORK_OS_FOLDER_SEGMENTS = [
  SHARED_WORK_ROOT_FOLDER_NAME,
  SHARED_WORK_OS_FOLDER_NAME,
] as const;
export const SHARED_WORK_OS_FOLDER_PATH =
  `${SHARED_WORK_ROOT_FOLDER_NAME} > ${SHARED_WORK_OS_FOLDER_NAME}` as const;

export const SHARED_DEFAULT_FOLDER_NAME = SHARED_WORK_OS_FOLDER_PATH;

export type SharedDriveTargetKind = 'folder' | 'file';

export type SharedDriveFolder = {
  id: string;
  name: string;
  path?: string;
  parentFolderId?: string;
  parentFolderName?: string;
  mimeType: string;
  trashed?: boolean;
  parents?: string[];
  capabilities?: { canAddChildren?: boolean; canListChildren?: boolean };
};

export type SharedDriveTargetInfo = {
  id: string;
  name: string;
  path?: string;
  kind: SharedDriveTargetKind;
  mimeType: string;
  parentFolderId?: string;
  parentFolderName?: string;
  canRead: boolean;
  canWrite: boolean;
  trashed?: boolean;
  modifiedTime?: string;
  webViewLink?: string;
};

export type SharedDriveFileEntry = {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  modifiedTime?: string;
  size?: number;
  properties?: Record<string, string>;
};

export function parseGoogleDriveId(input: string): string | null {
  const trimmed = String(input || '').trim();
  if (!trimmed) return null;
  if (/^[\w-]+$/.test(trimmed)) return trimmed;

  const extractFromPath = (path: string, searchParams?: URLSearchParams): string | null => {
    const folderMatch = path.match(/\/folders\/([\w-]+)/);
    if (folderMatch?.[1]) return folderMatch[1];
    const fileMatch = path.match(/\/file\/d\/([\w-]+)/);
    if (fileMatch?.[1]) return fileMatch[1];
    const genericDocMatch = path.match(/\/d\/([\w-]+)/);
    if (genericDocMatch?.[1]) return genericDocMatch[1];
    const queryId = searchParams?.get('id');
    if (queryId && /^[\w-]+$/.test(queryId)) return queryId;
    return null;
  };

  try {
    const url = new URL(trimmed);
    const parsed = extractFromPath(url.pathname, url.searchParams);
    if (parsed) return parsed;
  } catch {
    // Allow partial links pasted without protocol
    const folderMatch = trimmed.match(/folders\/([\w-]+)/);
    if (folderMatch?.[1]) return folderMatch[1];
    const fileMatch = trimmed.match(/file\/d\/([\w-]+)/);
    if (fileMatch?.[1]) return fileMatch[1];
    const queryMatch = trimmed.match(/[?&]id=([\w-]+)/);
    if (queryMatch?.[1]) return queryMatch[1];
  }
  return null;
}

async function readDriveJson<T>(token: string, resource: string): Promise<T> {
  const response = await driveFetch(`${DRIVE_API_BASE}/${resource}`, token);
  if (!response.ok) throw new Error(await parseDriveErrorMessage(response));
  return response.json() as Promise<T>;
}

async function listDriveEntries<T>(
  token: string,
  q: string,
  fields: string,
  maxPages = 2
): Promise<T[]> {
  const query = new URLSearchParams({
    q,
    fields: `nextPageToken,files(${fields})`,
    orderBy: 'modifiedTime desc',
    pageSize: '100',
    spaces: 'drive',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  const files: T[] = [];
  let next: string | undefined;
  let pageCount = 0;
  do {
    if (next) query.set('pageToken', next);
    const page = await readDriveJson<{ files?: T[]; nextPageToken?: string }>(token, `files?${query}`);
    files.push(...(page.files ?? []));
    next = page.nextPageToken;
    pageCount += 1;
  } while (next && pageCount < maxPages);
  return files;
}

export function listSharedDriveFolders(token: string): Promise<SharedDriveFolder[]> {
  return listDriveEntries(token, `mimeType='${FOLDER_MIME_TYPE}' and trashed=false`, SHARED_FOLDER_FIELDS);
}

export function listSharedDriveJsonFiles(
  token: string,
  folderId?: string
): Promise<SharedDriveFileEntry[]> {
  const parentFilter = folderId
    ? (() => {
        if (!/^[\w-]+$/.test(folderId)) throw new Error('올바른 Google Drive 폴더 ID가 아니에요.');
        return `'${folderId}' in parents and `;
      })()
    : '';
  const q = `${parentFilter}trashed=false and mimeType!='${FOLDER_MIME_TYPE}' and (mimeType='application/json' or name contains '.json')`;
  return listDriveEntries<SharedDriveFileEntry>(
    token,
    q,
    'id,name,mimeType,parents,modifiedTime,size,properties'
  );
}

/**
 * Walks parent folders up to Drive root (bounded) to build a human-readable Drive path
 * such as `매직토끼의 두근두근 데이터 > 사이버 토끼 OS`.
 */
export async function resolveDriveFolderPath(
  token: string,
  itemName: string,
  initialParents?: string[],
  maxDepth = 8
): Promise<{ path: string; parentFolderId?: string; parentFolderName?: string }> {
  const segments: string[] = [String(itemName || '').trim() || 'Google Drive 폴더'];
  const visited = new Set<string>();
  let currentParentId = Array.isArray(initialParents) ? initialParents[0] : undefined;
  let directParentId: string | undefined;
  let directParentName: string | undefined;

  for (let depth = 0; depth < maxDepth && currentParentId; depth += 1) {
    if (
      currentParentId === 'root' ||
      !/^[\w-]+$/.test(currentParentId) ||
      visited.has(currentParentId)
    ) {
      break;
    }
    visited.add(currentParentId);
    try {
      const parent = await readDriveJson<{
        id?: string;
        name?: string;
        mimeType?: string;
        trashed?: boolean;
        parents?: string[];
      }>(
        token,
        `files/${encodeURIComponent(currentParentId)}?supportsAllDrives=true&fields=id,name,mimeType,trashed,parents`
      );
      if (!parent?.id || parent.trashed || parent.mimeType !== FOLDER_MIME_TYPE) {
        break;
      }
      const parentName = String(parent.name || '').trim();
      if (!parentName || parentName === 'My Drive' || parentName === '내 드라이브') {
        break;
      }
      if (depth === 0) {
        directParentId = parent.id;
        directParentName = parentName;
      }
      segments.unshift(parentName);
      currentParentId = Array.isArray(parent.parents) ? parent.parents[0] : undefined;
    } catch {
      break;
    }
  }

  return {
    path: segments.join(' > '),
    ...(directParentId ? { parentFolderId: directParentId } : {}),
    ...(directParentName ? { parentFolderName: directParentName } : {}),
  };
}

export async function createSharedDriveFolder(
  token: string,
  folderName: string = SHARED_DEFAULT_FOLDER_NAME,
  parentId = 'root'
): Promise<SharedDriveFolder> {
  const trimmedName = String(folderName || '').trim();
  if (!trimmedName) {
    throw new Error('생성할 Google Drive 공동 폴더 이름을 입력해 주세요.');
  }
  const ensured = await ensureDriveFolderPath(token, trimmedName, parentId || 'root');
  const checked = await checkSharedDriveFolder(token, ensured.id, true);
  return {
    ...checked,
    path: ensured.path,
    ...(ensured.parentFolderId ? { parentFolderId: ensured.parentFolderId } : {}),
    ...(ensured.parentFolderName ? { parentFolderName: ensured.parentFolderName } : {}),
  };
}

export async function checkSharedDriveFolder(
  token: string,
  id: string,
  writable: boolean
): Promise<SharedDriveFolder> {
  if (!/^[\w-]+$/.test(id)) throw new Error('올바른 Google Drive 폴더 ID를 선택해 주세요.');
  const folder = await readDriveJson<SharedDriveFolder>(
    token,
    `files/${id}?supportsAllDrives=true&fields=${SHARED_FOLDER_FIELDS}`
  );
  const canList = folder.capabilities ? folder.capabilities.canListChildren !== false : true;
  const canAdd = folder.capabilities ? folder.capabilities.canAddChildren !== false : true;
  if (
    folder.id !== id ||
    folder.trashed ||
    folder.mimeType !== FOLDER_MIME_TYPE ||
    !canList ||
    (writable && !canAdd)
  ) {
    throw new Error('선택한 폴더의 읽기 또는 쓰기 권한을 확인할 수 없어요.');
  }
  await readDriveJson(
    token,
    `files?${new URLSearchParams({
      q: `'${id}' in parents and trashed=false`,
      pageSize: '1',
      fields: 'files(id)',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    })}`
  );
  return folder;
}

export async function checkSharedDriveTarget(
  token: string,
  idOrUrl: string,
  writable: boolean
): Promise<SharedDriveTargetInfo> {
  const id = parseGoogleDriveId(idOrUrl);
  if (!id) {
    throw new Error('올바른 Google Drive 파일·폴더 ID 또는 공유 링크를 입력해 주세요.');
  }

  const item = await readDriveJson<{
    id?: string;
    name?: string;
    mimeType?: string;
    trashed?: boolean;
    parents?: string[];
    modifiedTime?: string;
    webViewLink?: string;
    capabilities?: {
      canAddChildren?: boolean;
      canListChildren?: boolean;
      canDownload?: boolean;
      canEdit?: boolean;
    };
  }>(token, `files/${encodeURIComponent(id)}?supportsAllDrives=true&fields=${SHARED_TARGET_FIELDS}`);

  if (!item?.id || item.id !== id || item.trashed) {
    throw new Error('휴지통에 있거나 접근할 수 없는 Google Drive 항목이에요.');
  }

  if (item.mimeType === FOLDER_MIME_TYPE) {
    const canList = item.capabilities ? item.capabilities.canListChildren !== false : true;
    const canAdd = item.capabilities ? item.capabilities.canAddChildren !== false : true;
    if (!canList || (writable && !canAdd)) {
      throw new Error('선택한 폴더의 읽기 또는 쓰기 권한을 확인할 수 없어요.');
    }
    await readDriveJson(
      token,
      `files?${new URLSearchParams({
        q: `'${id}' in parents and trashed=false`,
        pageSize: '1',
        fields: 'files(id)',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
      })}`
    );
    const resolvedPath = await resolveDriveFolderPath(
      token,
      item.name || 'Google Drive 폴더',
      item.parents
    );
    return {
      id: item.id,
      name: item.name || 'Google Drive 폴더',
      path: resolvedPath.path,
      ...(resolvedPath.parentFolderId ? { parentFolderId: resolvedPath.parentFolderId } : {}),
      ...(resolvedPath.parentFolderName ? { parentFolderName: resolvedPath.parentFolderName } : {}),
      kind: 'folder',
      mimeType: FOLDER_MIME_TYPE,
      canRead: true,
      canWrite: canAdd,
      trashed: Boolean(item.trashed),
      modifiedTime: item.modifiedTime,
      webViewLink: item.webViewLink,
    };
  }

  if (item.capabilities?.canDownload === false) {
    throw new Error('선택한 Google Drive 파일의 읽기 권한이 없어요.');
  }

  let parentFolderId: string | undefined;
  let parentFolderName: string | undefined;
  let parentFolderPath: string | undefined;
  let parentWritable = false;

  const firstParent = Array.isArray(item.parents) ? item.parents[0] : undefined;
  if (firstParent && /^[\w-]+$/.test(firstParent)) {
    try {
      const parent = await readDriveJson<SharedDriveFolder>(
        token,
        `files/${encodeURIComponent(firstParent)}?supportsAllDrives=true&fields=${SHARED_FOLDER_FIELDS}`
      );
      const parentCanList = parent?.capabilities ? parent.capabilities.canListChildren !== false : true;
      const parentCanAdd = parent?.capabilities ? parent.capabilities.canAddChildren !== false : true;
      if (
        parent?.id === firstParent &&
        !parent.trashed &&
        parent.mimeType === FOLDER_MIME_TYPE &&
        parentCanList
      ) {
        parentFolderId = parent.id;
        parentFolderName = parent.name;
        parentWritable = parentCanAdd;
        const resolvedParentPath = await resolveDriveFolderPath(
          token,
          parent.name || 'Google Drive 폴더',
          parent.parents
        );
        parentFolderPath = resolvedParentPath.path;
      }
    } catch {
      // Parent folder may not be visible under drive.file when only the file was opened/shared
    }
  }

  if (writable && (!parentFolderId || !parentWritable)) {
    throw new Error(
      '선택한 파일이 속한 폴더에 누적 저장(쓰기) 권한이 없어요. 폴더를 지정하거나 새 공동 폴더를 만들어 주세요.'
    );
  }

  const fileName = item.name || 'Google Drive 파일';
  return {
    id: item.id,
    name: fileName,
    path: parentFolderPath ? `${parentFolderPath} > ${fileName}` : fileName,
    kind: 'file',
    mimeType: item.mimeType || 'application/json',
    parentFolderId,
    parentFolderName,
    canRead: true,
    canWrite: parentWritable,
    trashed: Boolean(item.trashed),
    modifiedTime: item.modifiedTime,
    webViewLink: item.webViewLink,
  };
}

export type SharedDriveFile = { id: string; name: string; properties?: Record<string, string> };

export function listSharedDriveFiles(token: string, folderId: string): Promise<SharedDriveFile[]> {
  if (!/^[\w-]+$/.test(folderId)) throw new Error('올바른 Google Drive 폴더 ID가 아니에요.');
  return listDriveEntries(
    token,
    `'${folderId}' in parents and trashed=false and properties has { key='cyberRabbitShared' and value='1' }`,
    'id,name,properties'
  );
}

export async function reserveSharedDriveFileId(token: string): Promise<string> {
  const { ids } = await readDriveJson<{ ids?: string[] }>(
    token,
    'files/generateIds?count=1&space=drive&type=files'
  );
  if (!ids?.[0]) throw new Error('Google Drive 파일 ID를 발급받지 못했어요.');
  return ids[0];
}

export type DriveStorageStatFileEntry = {
  id: string;
  name: string;
  mimeType: string;
  size?: number;
  createdTime?: string;
  modifiedTime?: string;
  viewedByMeTime?: string;
  parents?: string[];
};

export function listDriveFolderFilesForStats(
  token: string,
  folderId: string
): Promise<DriveStorageStatFileEntry[]> {
  if (!/^[\w-]+$/.test(folderId)) throw new Error('올바른 Google Drive 폴더 ID가 아니에요.');
  return listDriveEntries<DriveStorageStatFileEntry>(
    token,
    `'${folderId}' in parents and trashed=false and mimeType!='${FOLDER_MIME_TYPE}'`,
    'id,name,mimeType,size,createdTime,modifiedTime,viewedByMeTime,parents'
  );
}

