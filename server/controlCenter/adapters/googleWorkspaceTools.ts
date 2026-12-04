/**
 * Shared Google Drive & Google Workspace REST API helpers.
 * Requires a valid OAuth2 access token from the user's connected Google session.
 * Never invents credentials or uses paid third-party proxies.
 */

export interface GoogleToolResult<T = unknown> {
  ok: boolean;
  data?: T;
  errorCode?: 'GOOGLE_AUTH_REQUIRED' | 'GOOGLE_SCOPE_MISSING' | 'GOOGLE_API_ERROR';
  errorMessage?: string;
}

function requireToken(accessToken?: string | null): string | null {
  const token = (accessToken ?? '').trim();
  return token.length > 0 ? token : null;
}

async function googleFetchJson<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<GoogleToolResult<T>> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(init?.headers ?? {}),
      },
    });
    if (res.status === 401) {
      return {
        ok: false,
        errorCode: 'GOOGLE_AUTH_REQUIRED',
        errorMessage: 'Google OAuth 액세스 토큰이 만료되었거나 유효하지 않습니다. 다시 로그인해 주세요.',
      };
    }
    if (res.status === 403) {
      return {
        ok: false,
        errorCode: 'GOOGLE_SCOPE_MISSING',
        errorMessage: '해당 Google 서비스에 대한 OAuth 권한(scope)이 승인되지 않았습니다.',
      };
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return {
        ok: false,
        errorCode: 'GOOGLE_API_ERROR',
        errorMessage: `Google API 오류 (${res.status}): ${text.slice(0, 300)}`,
      };
    }
    if (res.status === 204) {
      return { ok: true, data: undefined as T };
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as T;
      return { ok: true, data };
    }
    const text = (await res.text()) as unknown as T;
    return { ok: true, data: text };
  } catch (err: unknown) {
    return {
      ok: false,
      errorCode: 'GOOGLE_API_ERROR',
      errorMessage: err instanceof Error ? err.message : 'Google API 네트워크 오류',
    };
  }
}

export async function listDriveFiles(
  accessToken?: string | null,
  query = 'trashed = false',
  pageSize = 20
): Promise<GoogleToolResult<{ files: Array<{ id: string; name: string; mimeType: string; modifiedTime?: string }> }>> {
  const token = requireToken(accessToken);
  if (!token) {
    return {
      ok: false,
      errorCode: 'GOOGLE_AUTH_REQUIRED',
      errorMessage: 'Google Drive 접근을 위해 Google OAuth 로그인이 필요합니다.',
    };
  }
  const params = new URLSearchParams({
    q: query,
    pageSize: String(Math.max(1, Math.min(100, pageSize))),
    fields: 'files(id,name,mimeType,modifiedTime)',
  });
  return googleFetchJson(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    token
  );
}

export async function readDriveFileText(
  accessToken: string | null | undefined,
  fileId: string
): Promise<GoogleToolResult<string>> {
  const token = requireToken(accessToken);
  if (!token) {
    return {
      ok: false,
      errorCode: 'GOOGLE_AUTH_REQUIRED',
      errorMessage: 'Google Drive 파일 열람을 위해 Google OAuth 로그인이 필요합니다.',
    };
  }
  return googleFetchJson<string>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    token
  );
}

export async function createDriveFolder(
  accessToken: string | null | undefined,
  name: string,
  parentId?: string
): Promise<GoogleToolResult<{ id: string; name: string }>> {
  const token = requireToken(accessToken);
  if (!token) {
    return {
      ok: false,
      errorCode: 'GOOGLE_AUTH_REQUIRED',
      errorMessage: 'Google Drive 폴더 생성을 위해 Google OAuth 로그인이 필요합니다.',
    };
  }
  const metadata: Record<string, unknown> = {
    name,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId) metadata.parents = [parentId];
  return googleFetchJson(
    'https://www.googleapis.com/drive/v3/files',
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(metadata),
    }
  );
}

export async function createDriveTextFile(
  accessToken: string | null | undefined,
  name: string,
  content: string,
  mimeType = 'text/plain',
  parentId?: string
): Promise<GoogleToolResult<{ id: string; name: string }>> {
  const token = requireToken(accessToken);
  if (!token) {
    return {
      ok: false,
      errorCode: 'GOOGLE_AUTH_REQUIRED',
      errorMessage: 'Google Drive 파일 생성을 위해 Google OAuth 로그인이 필요합니다.',
    };
  }
  const boundary = `cyberrabbit_${Date.now()}`;
  const metadata: Record<string, unknown> = { name, mimeType };
  if (parentId) metadata.parents = [parentId];
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: ${mimeType}; charset=UTF-8\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;
  return googleFetchJson(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    }
  );
}

export async function updateDriveTextFile(
  accessToken: string | null | undefined,
  fileId: string,
  content: string,
  mimeType = 'text/plain'
): Promise<GoogleToolResult<{ id: string; name: string }>> {
  const token = requireToken(accessToken);
  if (!token) {
    return {
      ok: false,
      errorCode: 'GOOGLE_AUTH_REQUIRED',
      errorMessage: 'Google Drive 파일 수정을 위해 Google OAuth 로그인이 필요합니다.',
    };
  }
  return googleFetchJson(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media`,
    token,
    {
      method: 'PATCH',
      headers: { 'Content-Type': `${mimeType}; charset=UTF-8` },
      body: content,
    }
  );
}

export async function deleteDriveFile(
  accessToken: string | null | undefined,
  fileId: string
): Promise<GoogleToolResult<void>> {
  const token = requireToken(accessToken);
  if (!token) {
    return {
      ok: false,
      errorCode: 'GOOGLE_AUTH_REQUIRED',
      errorMessage: 'Google Drive 파일 삭제를 위해 Google OAuth 로그인이 필요합니다.',
    };
  }
  return googleFetchJson(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    token,
    { method: 'DELETE' }
  );
}

export async function listGoogleCalendarEvents(
  accessToken: string | null | undefined,
  maxResults = 10
): Promise<GoogleToolResult<{ items?: Array<{ id: string; summary?: string; start?: { dateTime?: string; date?: string } }> }>> {
  const token = requireToken(accessToken);
  if (!token) {
    return {
      ok: false,
      errorCode: 'GOOGLE_AUTH_REQUIRED',
      errorMessage: 'Google Calendar 조회를 위해 Google OAuth 로그인이 필요합니다.',
    };
  }
  const params = new URLSearchParams({
    maxResults: String(Math.max(1, Math.min(50, maxResults))),
    singleEvents: 'true',
    orderBy: 'startTime',
    timeMin: new Date().toISOString(),
  });
  return googleFetchJson(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
    token
  );
}

export async function listGmailMessages(
  accessToken: string | null | undefined,
  maxResults = 10
): Promise<GoogleToolResult<{ messages?: Array<{ id: string; threadId: string }> }>> {
  const token = requireToken(accessToken);
  if (!token) {
    return {
      ok: false,
      errorCode: 'GOOGLE_AUTH_REQUIRED',
      errorMessage: 'Gmail 조회를 위해 Google OAuth 로그인 및 gmail.readonly 권한이 필요합니다.',
    };
  }
  const params = new URLSearchParams({
    maxResults: String(Math.max(1, Math.min(50, maxResults))),
  });
  return googleFetchJson(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params.toString()}`,
    token
  );
}
