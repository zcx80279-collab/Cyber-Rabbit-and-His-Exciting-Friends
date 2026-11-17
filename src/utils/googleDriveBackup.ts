export const DRIVE_BACKUP_FOLDER_NAME = 'CyberRabbitOS_Backups';
export const DRIVE_BACKUP_FILE_NAME = 'cyber_rabbit_os_backup.json';
export const DRIVE_BACKUP_MIME_TYPE = 'application/json';

export interface DriveBackupFileItem {
  id: string;
  name: string;
  modifiedTime: string;
  size?: string;
  webViewLink?: string;
}

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

function authHeaders(accessToken: string, extra?: Record<string, string>): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    ...extra,
  };
}

async function parseDriveError(res: Response, fallback: string): Promise<Error> {
  try {
    const data = await res.json();
    const message = data?.error?.message || fallback;
    return new Error(`${message} (HTTP ${res.status})`);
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
    `name = '${DRIVE_BACKUP_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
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
      mimeType: 'application/vnd.google-apps.folder',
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
    `'${folderId}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`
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
