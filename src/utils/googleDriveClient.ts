import { CYBER_DIARY_DRIVE_FOLDER_NAME } from './googleDriveBackupSchema';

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

async function driveFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${accessToken}`);

  const controller = !init.signal ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), DRIVE_FETCH_TIMEOUT_MS) : null;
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

/**
 * Finds or creates the top-level `CyberDiary Backup` folder in Google Drive.
 */
export async function ensureCyberDiaryBackupFolder(
  accessToken: string,
  folderName: string = CYBER_DIARY_DRIVE_FOLDER_NAME
): Promise<string> {
  const escapedName = folderName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = `mimeType='${FOLDER_MIME_TYPE}' and name='${escapedName}' and 'root' in parents and trashed=false`;
  const listUrl = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(
    q
  )}&fields=files(id,name,createdTime)&spaces=drive&pageSize=10`;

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
      folderName,
      folderId: existingFolder.id,
    });
    return existingFolder.id;
  }

  // Create top-level folder in 'root'
  console.info('[GoogleDriveClient] Creating top-level Drive folder in root', { folderName });
  const createUrl = `${DRIVE_API_BASE}/files?fields=id,name`;
  const createRes = await driveFetch(createUrl, accessToken, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: FOLDER_MIME_TYPE,
      parents: ['root'],
    }),
  });

  if (!createRes.ok) {
    throw new Error(await parseDriveErrorMessage(createRes));
  }

  const created = (await createRes.json()) as { id?: string; name?: string };
  if (!created?.id || typeof created.id !== 'string') {
    throw new Error('Google Drive에 CyberDiary Backup 폴더를 생성했으나 폴더 ID를 확인하지 못했어요.');
  }

  console.info('[GoogleDriveClient] Created Drive folder', {
    folderName: created.name || folderName,
    folderId: created.id,
  });
  return created.id;
}

/**
 * Uploads a JSON backup payload into the specified Google Drive folder using
 * multipart/related upload and strictly verifies the returned file ID.
 */
export async function uploadBackupJsonMultipart(options: {
  accessToken: string;
  folderId: string;
  fileName: string;
  jsonContent: string;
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

  const multipartBlob = new Blob([preamble, jsonContent, epilogue], {
    type: `multipart/related; boundary=${boundary}`,
  });

  console.info('[GoogleDriveClient] Starting multipart upload', {
    folderId,
    fileName,
    jsonBytes: jsonContent.length,
    multipartBytes: multipartBlob.size,
  });

  const uploadUrl = `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart${options.fileId ? '&supportsAllDrives=true' : ''}&fields=id,name,size,createdTime,modifiedTime`;

  const uploadRes = await driveFetch(uploadUrl, accessToken, {
    method: 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBlob,
  });

  if (!uploadRes.ok) {
    throw new Error(await parseDriveErrorMessage(uploadRes));
  }

  const uploaded = (await uploadRes.json()) as {
    id?: string;
    name?: string;
    size?: string | number;
    createdTime?: string;
    modifiedTime?: string;
  };

  if (!uploaded?.id || typeof uploaded.id !== 'string' || !uploaded.id.trim()) {
    throw new Error('Google Drive 업로드 응답에서 유효한 파일 ID가 검증되지 않았어요.');
  }

  console.info('[GoogleDriveClient] Upload response received, verifying file ID metadata', {
    fileId: uploaded.id,
    fileName: uploaded.name || fileName,
  });

  // Secondary metadata verification check to guarantee the file exists in Drive
  const verifyUrl = `${DRIVE_API_BASE}/files/${encodeURIComponent(
    uploaded.id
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

  if (!verified?.id || verified.id !== uploaded.id || verified.trashed) {
    throw new Error('Google Drive에서 업로드된 백업 파일의 무결성을 확인하지 못했어요.');
  }

  const resolvedSize = Number(verified.size ?? uploaded.size ?? multipartBlob.size) || multipartBlob.size;

  console.info('[GoogleDriveClient] Verified uploaded Drive file', {
    fileId: verified.id,
    fileName: verified.name || uploaded.name || fileName,
    size: resolvedSize,
    createdTime: verified.createdTime || uploaded.createdTime,
  });

  return {
    id: verified.id,
    name: verified.name || uploaded.name || fileName,
    size: resolvedSize,
    createdTime: verified.createdTime || uploaded.createdTime || new Date().toISOString(),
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

const SHARED_FOLDER_FIELDS = 'id,name,mimeType,trashed,capabilities(canAddChildren,canListChildren)';
const SHARED_TARGET_FIELDS =
  'id,name,mimeType,trashed,parents,modifiedTime,webViewLink,capabilities(canAddChildren,canListChildren,canDownload,canEdit)';

export const SHARED_DEFAULT_FOLDER_NAME = 'CyberRabbit Shared';

export type SharedDriveTargetKind = 'folder' | 'file';

export type SharedDriveFolder = {
  id: string;
  name: string;
  mimeType: string;
  trashed?: boolean;
  capabilities?: { canAddChildren?: boolean; canListChildren?: boolean };
};

export type SharedDriveTargetInfo = {
  id: string;
  name: string;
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

export async function createSharedDriveFolder(
  token: string,
  folderName: string = SHARED_DEFAULT_FOLDER_NAME,
  parentId = 'root'
): Promise<SharedDriveFolder> {
  const trimmedName = String(folderName || '').trim();
  if (!trimmedName) {
    throw new Error('생성할 Google Drive 공동 폴더 이름을 입력해 주세요.');
  }
  const createUrl = `${DRIVE_API_BASE}/files?supportsAllDrives=true&fields=${SHARED_FOLDER_FIELDS}`;
  const res = await driveFetch(createUrl, token, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify({
      name: trimmedName,
      mimeType: FOLDER_MIME_TYPE,
      parents: [parentId || 'root'],
    }),
  });
  if (!res.ok) {
    throw new Error(await parseDriveErrorMessage(res));
  }
  const created = (await res.json()) as SharedDriveFolder;
  if (!created?.id || typeof created.id !== 'string') {
    throw new Error('Google Drive에 공동 폴더를 생성했으나 폴더 ID를 확인하지 못했어요.');
  }
  return checkSharedDriveFolder(token, created.id, true);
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
  if (
    folder.id !== id ||
    folder.trashed ||
    folder.mimeType !== FOLDER_MIME_TYPE ||
    !folder.capabilities?.canListChildren ||
    (writable && !folder.capabilities.canAddChildren)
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
    if (
      !item.capabilities?.canListChildren ||
      (writable && !item.capabilities?.canAddChildren)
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
    return {
      id: item.id,
      name: item.name || 'Google Drive 폴더',
      kind: 'folder',
      mimeType: FOLDER_MIME_TYPE,
      canRead: true,
      canWrite: Boolean(item.capabilities?.canAddChildren),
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
  let parentWritable = false;

  const firstParent = Array.isArray(item.parents) ? item.parents[0] : undefined;
  if (firstParent && /^[\w-]+$/.test(firstParent)) {
    try {
      const parent = await readDriveJson<SharedDriveFolder>(
        token,
        `files/${encodeURIComponent(firstParent)}?supportsAllDrives=true&fields=${SHARED_FOLDER_FIELDS}`
      );
      if (
        parent?.id === firstParent &&
        !parent.trashed &&
        parent.mimeType === FOLDER_MIME_TYPE &&
        parent.capabilities?.canListChildren
      ) {
        parentFolderId = parent.id;
        parentFolderName = parent.name;
        parentWritable = Boolean(parent.capabilities?.canAddChildren);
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

  return {
    id: item.id,
    name: item.name || 'Google Drive 파일',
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
