import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type {
  AIModelOption,
  ConnectorProbeResult,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
  QuotaInfo,
} from '../../../src/modules/controlCenter/types/controlCenter.ts';
import { safeServerLog, sanitizeUserError } from '../security/errorSanitizer.ts';

const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
let sessionCallCount = 0;
let lastUpdatedAt: string | null = null;
let autoStartPromise: Promise<boolean> | null = null;

function getOllamaBaseUrl(): string {
  return (process.env.OLLAMA_BASE_URL || DEFAULT_OLLAMA_BASE_URL).trim().replace(/\/+$/, '');
}

function findOllamaBinary(): string | null {
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || '';
    const candidate = localAppData
      ? path.join(localAppData, 'Programs', 'Ollama', 'ollama.exe')
      : '';
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return 'ollama';
}

async function isOllamaReachable(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(1500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureOllamaRunning(): Promise<boolean> {
  const baseUrl = getOllamaBaseUrl();
  if (await isOllamaReachable(baseUrl)) {
    return true;
  }
  if (autoStartPromise) {
    return autoStartPromise;
  }
  autoStartPromise = (async () => {
    try {
      const bin = findOllamaBinary();
      if (!bin) return false;
      const defaultModelsDir = path.join(os.homedir(), '.ollama', 'models');
      const env = { ...process.env };
      if (!env.OLLAMA_MODELS || /^D:\\OllamaModels$/i.test(env.OLLAMA_MODELS)) {
        env.OLLAMA_MODELS = defaultModelsDir;
      }
      const child = spawn(bin, ['serve'], {
        env,
        stdio: 'ignore',
        windowsHide: true,
      });
      const spawned = await new Promise<boolean>((resolve) => {
        child.once('spawn', () => resolve(true));
        child.once('error', (err) => {
          const code = (err as NodeJS.ErrnoException)?.code;
          if (code !== 'ENOENT') {
            safeServerLog('ollamaAdapter/autoStart', err);
          }
          resolve(false);
        });
      });
      if (!spawned) {
        return false;
      }
      try {
        child.unref();
      } catch {
        // Ignore unref failures
      }

      for (let i = 0; i < 8; i += 1) {
        await new Promise((r) => setTimeout(r, 400));
        if (await isOllamaReachable(baseUrl)) {
          return true;
        }
      }
      return false;
    } catch (err) {
      safeServerLog('ollamaAdapter/autoStart', err);
      return false;
    } finally {
      autoStartPromise = null;
    }
  })();
  return autoStartPromise;
}

function buildOllamaQuota(): QuotaInfo {
  return {
    remainingQuotaLabel: '로컬 무제한 (Ollama)',
    resetTimeLabel: '제한 없음',
    isExhausted: false,
    isApproachingLimit: false,
    source: 'not_exposed',
    sessionCallCount,
    lastUpdatedAt,
  };
}

export async function probeOllamaConnector(): Promise<ConnectorProbeResult> {
  const baseUrl = getOllamaBaseUrl();
  const now = new Date().toISOString();
  await ensureOllamaRunning();
  try {
    const res = await fetch(`${baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      models?: Array<{ name?: string; model?: string }>;
    };
    const models: AIModelOption[] = (data.models ?? [])
      .map((m) => {
        const id = (m.name || m.model || '').trim();
        return id ? { id, label: id } : null;
      })
      .filter((m): m is AIModelOption => Boolean(m));

    return {
      serviceId: 'ollama',
      connectionStatus: '연결됨',
      activeChannel: `Ollama (${baseUrl})`,
      accountTier: 'free',
      accountTierLabel: '로컬 Ollama (무료)',
      modelCatalog: {
        source: 'live',
        models,
        defaultModelId: models[0]?.id ?? null,
        supportsRuntimeSelection: models.length > 0,
        note:
          models.length > 0
            ? `로컬 Ollama 모델 ${models.length}개 감지됨 (Gemma 포함)`
            : 'Ollama가 실행 중이지만 설치된 모델이 없습니다. (예: ollama pull gemma3)',
      },
      officialMethods: [
        {
          method: 'Ollama Local REST API',
          type: 'REST_API',
          authMode: '로컬 서버 (API 키 불필요)',
          supportedInCurrentRuntime: true,
          availableNow: true,
          note: `Ollama 로컬 서버 연결됨 (${baseUrl})`,
        },
      ],
      subscriptionSupportNote: '로컬 PC에서 실행되는 무료 오픈소스 LLM(Ollama / Gemma 등)입니다.',
      requiresPaidApproval: false,
      reason: `Ollama 로컬 서버 연결됨 (${models.length}개 모델)`,
      quota: buildOllamaQuota(),
      probedAt: now,
    };
  } catch {
    return {
      serviceId: 'ollama',
      connectionStatus: '미연결',
      activeChannel: null,
      accountTier: 'unknown',
      modelCatalog: {
        source: 'unavailable',
        models: [],
        defaultModelId: null,
        supportsRuntimeSelection: false,
        note: 'Ollama 서버(http://127.0.0.1:11434)가 실행 중이지 않습니다.',
      },
      officialMethods: [
        {
          method: 'Ollama Local REST API',
          type: 'REST_API',
          authMode: '로컬 서버 (API 키 불필요)',
          supportedInCurrentRuntime: true,
          availableNow: false,
          note: 'Ollama를 실행하면 자동으로 연결됩니다.',
        },
      ],
      subscriptionSupportNote: '로컬 PC에서 실행되는 무료 오픈소스 LLM(Ollama / Gemma 등)입니다.',
      requiresPaidApproval: false,
      reason: 'Ollama 로컬 서버 미실행',
      quota: buildOllamaQuota(),
      probedAt: now,
    };
  }
}

export async function executeOllamaConnector(
  req: ExecuteConnectorRequest
): Promise<ExecuteConnectorResponse> {
  const now = new Date().toISOString();
  const baseUrl = getOllamaBaseUrl();
  const model = req.model?.trim() || 'gemma3:4b';
  await ensureOllamaRunning();

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
  if (req.systemInstruction) {
    messages.push({ role: 'system', content: req.systemInstruction });
  }
  if (req.contextMessages && req.contextMessages.length > 0) {
    const history = req.contextMessages.map((m) => `- ${m.from}: ${m.content}`).join('\n');
    messages.push({ role: 'user', content: `[이전 기록]\n${history}` });
  }
  messages.push({ role: 'user', content: req.prompt });

  try {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
      }),
      signal: AbortSignal.timeout(120000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        serviceId: req.serviceId,
        channelUsed: null,
        text: '',
        errorCode: 'EXECUTION_FAILED',
        errorMessage: sanitizeUserError(`Ollama 실행 실패 (HTTP ${res.status}): ${errText}`),
        quotaUpdate: buildOllamaQuota(),
        executedAt: now,
      };
    }
    const data = (await res.json()) as { message?: { content?: string } };
    const text = (data.message?.content || '').trim();
    sessionCallCount += 1;
    lastUpdatedAt = new Date().toISOString();
    return {
      ok: true,
      serviceId: req.serviceId,
      channelUsed: `Ollama (${model})`,
      text: text || '(빈 응답)',
      modelUsed: model,
      quotaUpdate: buildOllamaQuota(),
      executedAt: now,
    };
  } catch (err: unknown) {
    safeServerLog('ollamaAdapter', err);
    const rawMsg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      serviceId: req.serviceId,
      channelUsed: null,
      text: '',
      errorCode: 'EXECUTION_FAILED',
      errorMessage: sanitizeUserError(`Ollama 연결 실패: ${rawMsg}`),
      quotaUpdate: buildOllamaQuota(),
      executedAt: now,
    };
  }
}
