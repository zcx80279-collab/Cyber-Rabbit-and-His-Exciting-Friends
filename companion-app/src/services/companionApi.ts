import type { CompanionSummary, MailboxMessage } from '../types/companion';
import type { CompanionAttachment } from '../utils/attachments';

export interface ApiActionResult {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

async function requestJson<T>(
  serverUrl: string,
  token: string,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const base = serverUrl.trim().replace(/\/+$/, '');
  if (!base) {
    throw new Error('PC Tailscale 서버 주소를 먼저 설정해 주세요.');
  }
  if (!token.trim()) {
    throw new Error('인증 토큰(CYBERRABBIT_COMPANION_TOKEN)을 먼저 입력해 주세요.');
  }

  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${token.trim()}`,
      ...(init.headers ?? {}),
    },
  });

  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { ok: false, error: text || `HTTP ${res.status}` };
  }

  if (!res.ok) {
    const errMsg =
      typeof (data as { error?: unknown })?.error === 'string'
        ? (data as { error: string }).error
        : `요청 실패 (${res.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}

export const companionApi = {
  testConnection(serverUrl: string, token: string) {
    return requestJson<{ appVersion: string; platform: string; runtimeKind: string }>(
      serverUrl,
      token,
      '/api/control-center/runtime'
    );
  },

  fetchSummary(serverUrl: string, token: string) {
    return requestJson<CompanionSummary>(
      serverUrl,
      token,
      '/api/control-center/companion/summary'
    );
  },

  refreshUsageLimit(serverUrl: string, token: string, employeeId: string) {
    return requestJson<ApiActionResult>(
      serverUrl,
      token,
      `/api/control-center/usage-limits/${encodeURIComponent(employeeId)}/refresh`,
      { method: 'POST' }
    );
  },

  approveWorkOrder(serverUrl: string, token: string, id: string) {
    return requestJson<ApiActionResult>(
      serverUrl,
      token,
      `/api/control-center/work-orders/${encodeURIComponent(id)}/approve`,
      { method: 'POST' }
    );
  },

  reviseWorkOrder(
    serverUrl: string,
    token: string,
    id: string,
    revisionRequest: string,
    attachments: CompanionAttachment[] = []
  ) {
    return requestJson<ApiActionResult>(
      serverUrl,
      token,
      `/api/control-center/work-orders/${encodeURIComponent(id)}/revise`,
      {
        method: 'POST',
        body: JSON.stringify({ revisionRequest, attachments }),
      }
    );
  },

  grantPermission(serverUrl: string, token: string, id: string) {
    return requestJson<ApiActionResult>(
      serverUrl,
      token,
      `/api/control-center/work-orders/${encodeURIComponent(id)}/permission/grant`,
      { method: 'POST' }
    );
  },

  denyPermission(serverUrl: string, token: string, id: string, reason: string) {
    return requestJson<ApiActionResult>(
      serverUrl,
      token,
      `/api/control-center/work-orders/${encodeURIComponent(id)}/permission/deny`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    );
  },

  answerWorkOrder(
    serverUrl: string,
    token: string,
    id: string,
    answer: string,
    attachments: CompanionAttachment[] = []
  ) {
    return requestJson<ApiActionResult>(
      serverUrl,
      token,
      `/api/control-center/work-orders/${encodeURIComponent(id)}/answer`,
      {
        method: 'POST',
        body: JSON.stringify({ answer, attachments }),
      }
    );
  },

  startWorkOrder(serverUrl: string, token: string, id: string) {
    return requestJson<ApiActionResult>(
      serverUrl,
      token,
      `/api/control-center/work-orders/${encodeURIComponent(id)}/start`,
      { method: 'POST' }
    );
  },

  restartWorkOrder(serverUrl: string, token: string, id: string) {
    return requestJson<ApiActionResult>(
      serverUrl,
      token,
      `/api/control-center/work-orders/${encodeURIComponent(id)}/restart`,
      { method: 'POST' }
    );
  },

  cancelWorkOrder(serverUrl: string, token: string, id: string) {
    return requestJson<ApiActionResult>(
      serverUrl,
      token,
      `/api/control-center/work-orders/${encodeURIComponent(id)}/cancel`,
      { method: 'POST' }
    );
  },

  createWorkOrder(
    serverUrl: string,
    token: string,
    payload: {
      title: string;
      instruction: string;
      assignee: string;
      project: string;
      queue?: boolean;
      attachments?: CompanionAttachment[];
    }
  ) {
    return requestJson<ApiActionResult>(
      serverUrl,
      token,
      '/api/control-center/work-orders',
      {
        method: 'POST',
        // waitForResult:false — 접수만 확인하고, 작업은 PC에서 계속 진행
        body: JSON.stringify({ ...payload, waitForResult: false }),
      }
    );
  },

  async fetchMailbox(serverUrl: string, token: string): Promise<MailboxMessage[]> {
    const res = await requestJson<{ messages?: MailboxMessage[] }>(
      serverUrl,
      token,
      '/api/control-center/mailbox'
    );
    return Array.isArray(res.messages) ? res.messages : [];
  },

  ackMailbox(serverUrl: string, token: string, id: string) {
    return requestJson<ApiActionResult>(
      serverUrl,
      token,
      `/api/control-center/mailbox/${encodeURIComponent(id)}/ack`,
      { method: 'POST' }
    );
  },

  approveMailbox(serverUrl: string, token: string, id: string) {
    return requestJson<ApiActionResult & { workOrderNote?: string }>(
      serverUrl,
      token,
      `/api/control-center/mailbox/${encodeURIComponent(id)}/approve`,
      { method: 'POST' }
    );
  },

  rejectMailbox(serverUrl: string, token: string, id: string) {
    return requestJson<ApiActionResult & { workOrderNote?: string }>(
      serverUrl,
      token,
      `/api/control-center/mailbox/${encodeURIComponent(id)}/reject`,
      { method: 'POST' }
    );
  },

  assignWorkOrder(serverUrl: string, token: string, payload: { title: string; instruction: string }) {
    return requestJson<ApiActionResult>(serverUrl, token, '/api/control-center/work-orders/assign', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  sendMail(
    serverUrl: string,
    token: string,
    payload: { to: string; kind: 'qa' | 'share'; subject: string; body: string }
  ) {
    return requestJson<ApiActionResult>(serverUrl, token, '/api/control-center/mailbox/send', {
      method: 'POST',
      body: JSON.stringify({ from: 'admin', ...payload }),
    });
  },

  deleteMailbox(serverUrl: string, token: string, id: string) {
    return requestJson<ApiActionResult>(serverUrl, token, `/api/control-center/mailbox/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

};
