import { getGeminiApiKey } from '../../../utils/geminiApiKeyStorage.ts';
import { getTosuniApiKey } from '../../../utils/tosuniApiKeyStorage.ts';
import type {
  AIServiceId,
  ConnectorProbeResult,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
  RuntimeInfo,
  SharedControlStore,
} from '../types/controlCenter.ts';

export interface RuntimeBridge {
  isDesktop: () => boolean;
  getRuntimeInfo: () => Promise<RuntimeInfo>;
  probeConnectors: () => Promise<{
    connectors: Record<AIServiceId, ConnectorProbeResult>;
    probedAt: string;
  }>;
  executeConnector: (
    request: ExecuteConnectorRequest,
    signal?: AbortSignal
  ) => Promise<ExecuteConnectorResponse>;
  loadStore: () => Promise<SharedControlStore | null>;
  saveStore: (store: SharedControlStore) => Promise<SharedControlStore>;
  clearStore: () => Promise<void>;
  signInGpt: () => Promise<void>;
  signOutGpt: () => Promise<void>;
  resumeGptAfterLimit: () => Promise<void>;
  checkGeminiQuota: () => Promise<{ ok: boolean; exhausted: boolean; message: string }>;
  resumeGeminiAfterLimit: () => Promise<void>;
}

const REMOTE_PC_URL_STORAGE_KEY = 'cyberrabbit_remote_pc_url';

export function isAndroidRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { getPlatform?: () => string; isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.getPlatform?.() === 'android') return true;
  if (cap?.isNativePlatform?.() && /android/i.test(navigator.userAgent)) return true;
  return false;
}

export function getRemotePcBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(REMOTE_PC_URL_STORAGE_KEY) || '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function setRemotePcBaseUrl(url: string): string {
  const normalized = url.trim().replace(/\/+$/, '');
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.localStorage.setItem(REMOTE_PC_URL_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(REMOTE_PC_URL_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }
  return normalized;
}

function buildApiUrl(apiPath: string): string {
  if (isAndroidRuntime()) {
    const base = getRemotePcBaseUrl();
    if (!base) {
      throw new Error('PC 원격 연결 주소가 설정되지 않았습니다.');
    }
    return `${base}${apiPath}`;
  }
  return apiPath;
}

export const defaultRuntimeBridge: RuntimeBridge = {
  isDesktop() {
    return typeof window !== 'undefined' && Boolean((window as unknown as { cyberRabbitDesktop?: unknown }).cyberRabbitDesktop);
  },

  async getRuntimeInfo() {
    const res = await fetch(buildApiUrl('/api/control-center/runtime'), { credentials: 'same-origin' });
    if (!res.ok) {
      throw new Error(`런타임 정보 조회 실패 (${res.status})`);
    }
    return (await res.json()) as RuntimeInfo;
  },

  async probeConnectors() {
    const geminiKey = getGeminiApiKey();
    const tosuniKey = getTosuniApiKey();
    const res = await fetch(buildApiUrl('/api/control-center/connectors/status'), {
      credentials: 'same-origin',
      headers:
        geminiKey || tosuniKey
          ? {
              ...(geminiKey ? { 'x-gemini-api-key': geminiKey } : {}),
              ...(tosuniKey ? { 'x-tosuni-api-key': tosuniKey } : {}),
            }
          : undefined,
    });
    if (!res.ok) {
      throw new Error(`커넥터 상태 점검 실패 (${res.status})`);
    }
    return (await res.json()) as {
      connectors: Record<AIServiceId, ConnectorProbeResult>;
      probedAt: string;
    };
  },

  async executeConnector(request, signal) {
    const geminiKey = getGeminiApiKey();
    const tosuniKey = getTosuniApiKey();
    const res = await fetch(buildApiUrl(`/api/control-center/connectors/${request.serviceId}/execute`), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(geminiKey ? { 'x-gemini-api-key': geminiKey } : {}),
        ...(tosuniKey ? { 'x-tosuni-api-key': tosuniKey } : {}),
      },
      body: JSON.stringify(request),
      credentials: 'same-origin',
      signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        serviceId: request.serviceId,
        channelUsed: null,
        text: '',
        errorCode: 'EXECUTION_FAILED',
        errorMessage: `요청 처리에 실패했습니다. (HTTP ${res.status})`,
        executedAt: new Date().toISOString(),
      };
    }
    return (await res.json()) as ExecuteConnectorResponse;
  },

  async loadStore() {
    const res = await fetch(buildApiUrl('/api/control-center/storage'), { credentials: 'same-origin' });
    if (!res.ok) {
      throw new Error(`공용 저장소 로드 실패 (${res.status})`);
    }
    const data = (await res.json()) as { store: SharedControlStore | null };
    return data.store;
  },

  async saveStore(store) {
    const res = await fetch(buildApiUrl('/api/control-center/storage'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ store }),
      credentials: 'same-origin',
    });
    if (!res.ok) {
      throw new Error(`공용 저장소 저장 실패 (${res.status})`);
    }
    const data = (await res.json()) as { store: SharedControlStore };
    return data.store;
  },

  async clearStore() {
    const res = await fetch('/api/control-center/storage', {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    if (!res.ok) {
      throw new Error(`공용 저장소 초기화 실패 (${res.status})`);
    }
  },

  async signInGpt() {
    const res = await fetch('/api/control-center/connectors/gpt/sign-in', {
      method: 'POST',
      credentials: 'same-origin',
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `ChatGPT 로그인 실패 (${res.status})`);
    }
  },

  async signOutGpt() {
    const res = await fetch('/api/control-center/connectors/gpt/sign-out', {
      method: 'POST',
      credentials: 'same-origin',
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `ChatGPT 로그아웃 실패 (${res.status})`);
    }
  },

  async resumeGptAfterLimit() {
    const res = await fetch('/api/control-center/connectors/gpt/resume-after-limit', {
      method: 'POST',
      credentials: 'same-origin',
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `한도 상태 초기화 실패 (${res.status})`);
    }
  },

  async checkGeminiQuota() {
    const res = await fetch('/api/control-center/connectors/gemini/check-quota', {
      method: 'POST',
      credentials: 'same-origin',
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      exhausted?: boolean;
      message?: string;
    };
    if (!res.ok) {
      throw new Error(data.message || `Gemini 한도 확인 실패 (${res.status})`);
    }
    return {
      ok: Boolean(data.ok),
      exhausted: Boolean(data.exhausted),
      message: data.message || (data.ok ? '한도 정상' : '한도 초과'),
    };
  },

  async resumeGeminiAfterLimit() {
    const res = await fetch('/api/control-center/connectors/gemini/resume-after-limit', {
      method: 'POST',
      credentials: 'same-origin',
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Gemini 한도 상태 초기화 실패 (${res.status})`);
    }
  },
};
