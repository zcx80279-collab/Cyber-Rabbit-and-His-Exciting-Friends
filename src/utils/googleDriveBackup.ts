export const DRIVE_BACKUP_FOLDER_NAME = 'CyberRabbitOS_Backups';
export const DRIVE_BACKUP_FILE_NAME = 'cyber_rabbit_os_backup.json';
export const DIARY_CALENDAR_SYNC_FILE_NAME = 'diary_calendar_sync.json';
export const DRIVE_BACKUP_MIME_TYPE = 'application/json';
export const DRIVE_FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';

export interface DriveBackupFileItem {
  id: string;
  name: string;
  modifiedTime: string;
  size?: string;
  webViewLink?: string;
}

export interface DriveBrowseItem {
  id: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
  modifiedTime: string;
  size?: string;
  webViewLink?: string;
  parents?: string[];
  canMove?: boolean;
  canTrash?: boolean;
  canAddChildren?: boolean;
}

export interface DriveFolderOption {
  id: string;
  name: string;
  canAddChildren: boolean;
}

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

export function extractDriveFolderIdFromUrl(url?: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'drive.google.com') return null;
    const match = parsed.pathname.match(/\/folders\/([a-zA-Z0-9_-]+)/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function authHeaders(accessToken: string, extra?: Record<string, string>): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    ...extra,
  };
}

export function isDrivePermissionDeniedError(message: string): boolean {
  return /403|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficientPermissions|insufficient authentication scopes|DRIVE_API_DISABLED/i.test(
    message
  );
}

export function formatDriveApiErrorPayload(
  status: number,
  data: { error?: { message?: string; status?: string; errors?: Array<{ reason?: string; message?: string }> } } | null,
  fallback: string
): string {
  const rawMessage = data?.error?.message || fallback;
  const apiStatus = data?.error?.status || '';
  const reason = data?.error?.errors?.[0]?.reason || '';
  const combined = `${apiStatus} ${reason} ${rawMessage}`;

  if (
    status === 403 &&
    /ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficientPermissions|insufficient authentication scopes/i.test(
      combined
    )
  ) {
    return 'Google Drive 접근 권한이 승인되지 않았습니다. 다시 연결할 때 나타나는 Google 권한 화면에서 Google Drive 항목을 모두 체크해 허용해 주세요. [ACCESS_TOKEN_SCOPE_INSUFFICIENT] (HTTP 403)';
  }
  if (
    status === 403 &&
    /accessNotConfigured|SERVICE_DISABLED|has not been used in project|Drive API has not been used/i.test(
      combined
    )
  ) {
    return 'Google Cloud 프로젝트(gen-lang-client-0476966009)에서 Google Drive API가 활성화되어 있지 않습니다. Google Cloud Console에서 Google Drive API를 사용 설정해 주세요. [DRIVE_API_DISABLED] (HTTP 403)';
  }
  return `${rawMessage} (HTTP ${status})`;
}

async function parseDriveError(res: Response, fallback: string): Promise<Error> {
  try {
    const data = await res.json();
    return new Error(formatDriveApiErrorPayload(res.status, data, fallback));
  } catch {
    return new Error(`${fallback} (HTTP ${res.status})`);
  }
}

export function buildDriveDatedBackupName(now = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `cyber_rabbit_os_backup_${yyyy}${mm}${dd}_${hh}${min}.json`;
}

export function formatDriveFileSize(bytesStr?: string): string {
  const bytes = Number(bytesStr);
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function ensureDriveBackupFolder(accessToken: string): Promise<string> {
  const query = encodeURIComponent(
    `name = '${DRIVE_BACKUP_FOLDER_NAME}' and mimeType = '${DRIVE_FOLDER_MIME_TYPE}' and trashed = false`
  );
  const searchRes = await fetch(
    `${DRIVE_FILES_API}?q=${query}&fields=files(id,name)&spaces=drive&pageSize=1`,
    { headers: authHeaders(accessToken) }
  );
  if (!searchRes.ok) {
    throw await parseDriveError(searchRes, 'Google Drive 백업 폴더를 조회하지 못했습니다');
  }
  const searchData = await searchRes.json();
  if (Array.isArray(searchData.files) && searchData.files.length > 0 && searchData.files[0]?.id) {
    return String(searchData.files[0].id);
  }

  const createRes = await fetch(`${DRIVE_FILES_API}?fields=id,name`, {
    method: 'POST',
    headers: authHeaders(accessToken, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      name: DRIVE_BACKUP_FOLDER_NAME,
      mimeType: DRIVE_FOLDER_MIME_TYPE,
    }),
  });
  if (!createRes.ok) {
    throw await parseDriveError(createRes, 'Google Drive 백업 폴더를 생성하지 못했습니다');
  }
  const created = await createRes.json();
  return String(created.id);
}

export async function listGoogleDriveBackups(accessToken: string): Promise<DriveBackupFileItem[]> {
  const folderId = await ensureDriveBackupFolder(accessToken);
  const query = encodeURIComponent(
    `'${folderId}' in parents and mimeType != '${DRIVE_FOLDER_MIME_TYPE}' and trashed = false`
  );
  const res = await fetch(
    `${DRIVE_FILES_API}?q=${query}&fields=files(id,name,modifiedTime,size,webViewLink)&orderBy=modifiedTime desc&pageSize=20`,
    { headers: authHeaders(accessToken) }
  );
  if (!res.ok) {
    throw await parseDriveError(res, 'Google Drive 백업 파일 목록을 불러오지 못했습니다');
  }
  const data = await res.json();
  return Array.isArray(data.files) ? data.files : [];
}

export async function findDriveFileByName(
  accessToken: string,
  fileName: string
): Promise<DriveBackupFileItem | null> {
  const escaped = escapeDriveQueryValue(fileName);
  const query = encodeURIComponent(
    `name = '${escaped}' and mimeType != '${DRIVE_FOLDER_MIME_TYPE}' and trashed = false`
  );
  const res = await fetch(
    `${DRIVE_FILES_API}?q=${query}&fields=files(id,name,modifiedTime,size,webViewLink)&orderBy=modifiedTime desc&spaces=drive&pageSize=5`,
    { headers: authHeaders(accessToken) }
  );
  if (!res.ok) {
    throw await parseDriveError(res, `Google Drive에서 ${fileName} 파일을 찾지 못했습니다`);
  }
  const data = await res.json();
  const files = Array.isArray(data.files) ? (data.files as DriveBackupFileItem[]) : [];
  return files[0] ?? null;
}

export async function listDriveFolderContents(
  accessToken: string,
  folderId = 'root',
  options?: { foldersOnly?: boolean }
): Promise<DriveBrowseItem[]> {
  const safeParent = escapeDriveQueryValue(folderId || 'root');
  const folderFilter = options?.foldersOnly
    ? ` and mimeType = '${DRIVE_FOLDER_MIME_TYPE}'`
    : '';
  const query = encodeURIComponent(
    `'${safeParent}' in parents and trashed = false${folderFilter}`
  );
  const fields = encodeURIComponent(
    'files(id,name,mimeType,modifiedTime,size,webViewLink,parents,capabilities(canMoveItemWithinDrive,canTrash,canAddChildren))'
  );
  const res = await fetch(
    `${DRIVE_FILES_API}?q=${query}&fields=${fields}&orderBy=folder,modifiedTime desc&spaces=drive&pageSize=100`,
    { headers: authHeaders(accessToken) }
  );
  if (!res.ok) {
    throw await parseDriveError(res, 'Google Drive 폴더 목록을 불러오지 못했습니다');
  }
  const data = await res.json();
  const rawFiles = Array.isArray(data.files) ? data.files : [];
  const items: DriveBrowseItem[] = rawFiles
    .filter((f: any) => f && typeof f.id === 'string' && typeof f.name === 'string')
    .map((f: any) => ({
      id: String(f.id),
      name: String(f.name),
      mimeType: String(f.mimeType || 'application/octet-stream'),
      isFolder: f.mimeType === DRIVE_FOLDER_MIME_TYPE,
      modifiedTime: String(f.modifiedTime || ''),
      size: typeof f.size === 'string' ? f.size : undefined,
      webViewLink: typeof f.webViewLink === 'string' ? f.webViewLink : undefined,
      parents: Array.isArray(f.parents) ? f.parents.map(String) : undefined,
      canMove:
        typeof f.capabilities?.canMoveItemWithinDrive === 'boolean'
          ? f.capabilities.canMoveItemWithinDrive
          : undefined,
      canTrash:
        typeof f.capabilities?.canTrash === 'boolean'
          ? f.capabilities.canTrash
          : undefined,
      canAddChildren:
        typeof f.capabilities?.canAddChildren === 'boolean'
          ? f.capabilities.canAddChildren
          : undefined,
    }));

  return items.sort((a, b) => {
    if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
    if (a.isFolder) return a.name.localeCompare(b.name, 'ko');
    return (b.modifiedTime || '').localeCompare(a.modifiedTime || '') || a.name.localeCompare(b.name, 'ko');
  });
}

export async function listDriveDestinationFolders(
  accessToken: string,
  options?: { excludeFolderId?: string }
): Promise<DriveFolderOption[]> {
  const query = encodeURIComponent(`mimeType = '${DRIVE_FOLDER_MIME_TYPE}' and trashed = false`);
  const fields = encodeURIComponent('files(id,name,capabilities(canAddChildren))');
  const res = await fetch(
    `${DRIVE_FILES_API}?q=${query}&fields=${fields}&orderBy=name&spaces=drive&pageSize=100`,
    { headers: authHeaders(accessToken) }
  );
  if (!res.ok) {
    throw await parseDriveError(res, 'Google Drive 대상 폴더 목록을 불러오지 못했습니다');
  }
  const data = await res.json();
  const raw = Array.isArray(data.files) ? data.files : [];
  const folders: DriveFolderOption[] = [{ id: 'root', name: '내 드라이브 (최상위)', canAddChildren: true }];
  const seen = new Set<string>(['root']);

  for (const f of raw) {
    if (!f || typeof f.id !== 'string' || typeof f.name !== 'string') continue;
    if (options?.excludeFolderId && f.id === options.excludeFolderId) continue;
    if (seen.has(f.id)) continue;
    const canAddChildren = f.capabilities?.canAddChildren !== false;
    if (!canAddChildren) continue;
    seen.add(f.id);
    folders.push({ id: f.id, name: f.name, canAddChildren });
  }
  return folders;
}

export async function moveDriveItem(
  accessToken: string,
  item: Pick<DriveBrowseItem, 'id' | 'name' | 'parents' | 'isFolder' | 'canMove'>,
  targetFolderId: string
): Promise<{ id: string; parents: string[] }> {
  if (!targetFolderId) {
    throw new Error('이동할 대상 Google Drive 폴더를 선택해 주세요.');
  }
  if (item.id === targetFolderId) {
    throw new Error('폴더를 자기 자신 안으로 이동할 수 없습니다.');
  }
  if (item.canMove === false) {
    throw new Error('이 Google Drive 항목은 읽기 전용이거나 이동 권한이 없어 이동할 수 없습니다.');
  }

  let currentParents = Array.isArray(item.parents) ? item.parents.filter(Boolean) : [];
  if (currentParents.length === 0) {
    const metaRes = await fetch(
      `${DRIVE_FILES_API}/${encodeURIComponent(item.id)}?fields=id,parents`,
      { headers: authHeaders(accessToken) }
    );
    if (metaRes.ok) {
      const meta = await metaRes.json();
      if (Array.isArray(meta?.parents)) {
        currentParents = meta.parents.map(String).filter(Boolean);
      }
    }
  }

  if (currentParents.includes(targetFolderId)) {
    throw new Error('이미 선택한 폴더에 있는 항목입니다.');
  }

  const params = new URLSearchParams({
    addParents: targetFolderId,
    fields: 'id,name,parents',
  });
  if (currentParents.length > 0) {
    params.set('removeParents', currentParents.join(','));
  }

  const res = await fetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(item.id)}?${params.toString()}`,
    {
      method: 'PATCH',
      headers: authHeaders(accessToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({}),
    }
  );
  if (!res.ok) {
    if (res.status === 403 || res.status === 404) {
      throw new Error(
        `Google Drive 권한 제한으로 「${item.name}」을(를) 이동하지 못했습니다 (HTTP ${res.status}). 현재 권한(drive.file)은 사이버 토끼 OS가 생성·업로드한 항목만 이동할 수 있으며, 기존 Drive 파일 이동에는 전체 Drive 쓰기 권한(drive)이 필요합니다.`
      );
    }
    throw await parseDriveError(res, `Google Drive 항목(「${item.name}」)을 이동하지 못했습니다`);
  }
  const updated = await res.json();
  return {
    id: String(updated?.id || item.id),
    parents: Array.isArray(updated?.parents) ? updated.parents.map(String) : [targetFolderId],
  };
}

export async function trashDriveItem(
  accessToken: string,
  item: Pick<DriveBrowseItem, 'id' | 'name' | 'canTrash'>
): Promise<void> {
  if (item.canTrash === false) {
    throw new Error('이 Google Drive 항목은 휴지통으로 이동할 권한이 없습니다.');
  }
  const res = await fetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(item.id)}?fields=id,trashed`,
    {
      method: 'PATCH',
      headers: authHeaders(accessToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ trashed: true }),
    }
  );
  if (!res.ok) {
    if (res.status === 403 || res.status === 404) {
      throw new Error(
        `Google Drive 권한 제한으로 「${item.name}」을(를) 휴지통으로 이동하지 못했습니다 (HTTP ${res.status}). 현재 권한(drive.file)은 사이버 토끼 OS가 생성·업로드한 항목만 삭제할 수 있습니다.`
      );
    }
    throw await parseDriveError(res, `Google Drive 항목(「${item.name}」)을 휴지통으로 이동하지 못했습니다`);
  }
  const updated = await res.json().catch(() => null);
  if (updated && updated.trashed !== true) {
    throw new Error(`「${item.name}」 항목의 휴지통 이동을 확인하지 못했습니다.`);
  }
}

export async function uploadFileToDriveFolder(
  accessToken: string,
  file: File,
  parentFolderId = 'root'
): Promise<DriveBrowseItem> {
  const metadata = {
    name: file.name,
    ...(parentFolderId && parentFolderId !== 'root' ? { parents: [parentFolderId] } : {}),
  };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', file);

  const res = await fetch(
    `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink`,
    {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: form,
    }
  );
  if (!res.ok) {
    throw await parseDriveError(res, `${file.name} 파일을 Google Drive에 업로드하지 못했습니다`);
  }
  const data = await res.json();
  return {
    id: String(data.id),
    name: String(data.name || file.name),
    mimeType: String(data.mimeType || file.type || 'application/octet-stream'),
    isFolder: data.mimeType === DRIVE_FOLDER_MIME_TYPE,
    modifiedTime: String(data.modifiedTime || new Date().toISOString()),
    size: typeof data.size === 'string' ? data.size : undefined,
    webViewLink: typeof data.webViewLink === 'string' ? data.webViewLink : undefined,
  };
}

export async function downloadDriveFileBlob(
  accessToken: string,
  item: Pick<DriveBrowseItem, 'id' | 'name' | 'mimeType'>
): Promise<{ blob: Blob; fileName: string; openedExternalUrl?: string }> {
  if (item.mimeType.startsWith('application/vnd.google-apps.')) {
    const exportMap: Record<string, { mime: string; ext: string }> = {
      'application/vnd.google-apps.document': { mime: 'application/pdf', ext: '.pdf' },
      'application/vnd.google-apps.spreadsheet': {
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ext: '.xlsx',
      },
      'application/vnd.google-apps.presentation': { mime: 'application/pdf', ext: '.pdf' },
    };
    const target = exportMap[item.mimeType];
    if (!target) {
      return {
        blob: new Blob(),
        fileName: item.name,
        openedExternalUrl: `https://drive.google.com/file/d/${encodeURIComponent(item.id)}/view`,
      };
    }
    const res = await fetch(
      `${DRIVE_FILES_API}/${encodeURIComponent(item.id)}/export?mimeType=${encodeURIComponent(target.mime)}`,
      { headers: authHeaders(accessToken) }
    );
    if (!res.ok) {
      throw await parseDriveError(res, 'Google 문서 파일을 내보내지 못했습니다');
    }
    return {
      blob: await res.blob(),
      fileName: item.name.endsWith(target.ext) ? item.name : `${item.name}${target.ext}`,
    };
  }

  const res = await fetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(item.id)}?alt=media`,
    { headers: authHeaders(accessToken) }
  );
  if (!res.ok) {
    throw await parseDriveError(res, 'Google Drive에서 파일을 다운로드하지 못했습니다');
  }
  return {
    blob: await res.blob(),
    fileName: item.name,
  };
}

export async function uploadGoogleDriveBackup(
  accessToken: string,
  blob: Blob,
  options?: { overwriteFileId?: string; fileName?: string }
): Promise<DriveBackupFileItem> {
  const folderId = await ensureDriveBackupFolder(accessToken);
  const fileName = options?.fileName || DRIVE_BACKUP_FILE_NAME;
  const overwriteId = options?.overwriteFileId;

  const metadata: Record<string, unknown> = {
    name: fileName,
    mimeType: DRIVE_BACKUP_MIME_TYPE,
    ...(overwriteId ? {} : { parents: [folderId] }),
  };

  const boundary = `cyberrabbit_drive_boundary_${Date.now()}`;
  const jsonText = await blob.text();
  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${DRIVE_BACKUP_MIME_TYPE}; charset=UTF-8`,
    '',
    jsonText,
    `--${boundary}--`,
  ].join('\r\n');

  const url = overwriteId
    ? `${DRIVE_UPLOAD_API}/${encodeURIComponent(overwriteId)}?uploadType=multipart&fields=id,name,modifiedTime,size,webViewLink`
    : `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,modifiedTime,size,webViewLink`;

  const res = await fetch(url, {
    method: overwriteId ? 'PATCH' : 'POST',
    headers: authHeaders(accessToken, {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    }),
    body: multipartBody,
  });

  if (!res.ok) {
    throw await parseDriveError(res, 'Google Drive에 백업 파일을 업로드하지 못했습니다');
  }
  return (await res.json()) as DriveBackupFileItem;
}

export async function downloadGoogleDriveBackup(
  accessToken: string,
  fileId: string
): Promise<Blob> {
  const res = await fetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?alt=media`,
    { headers: authHeaders(accessToken) }
  );
  if (!res.ok) {
    throw await parseDriveError(res, 'Google Drive에서 백업 파일을 다운로드하지 못했습니다');
  }
  const text = await res.text();
  return new Blob([text], { type: DRIVE_BACKUP_MIME_TYPE });
}

export async function deleteGoogleDriveBackup(
  accessToken: string,
  fileId: string
): Promise<void> {
  const res = await fetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}`,
    {
      method: 'DELETE',
      headers: authHeaders(accessToken),
    }
  );
  if (!res.ok) {
    throw await parseDriveError(res, 'Google Drive 백업 파일을 삭제하지 못했습니다');
  }
}
