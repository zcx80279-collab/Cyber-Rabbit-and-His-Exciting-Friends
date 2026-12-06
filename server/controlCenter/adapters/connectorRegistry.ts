import { evaluateAgentTaskPermission } from '../../../src/modules/controlCenter/engine/aiRolePermissions.ts';
import type {
  AIServiceId,
  ConnectorProbeResult,
  ExecuteConnectorRequest,
  ExecuteConnectorResponse,
} from '../../../src/modules/controlCenter/types/controlCenter.ts';
import {
  getAllConnectorRuntimeStates,
  markConnectorError,
  markConnectorIdle,
  markConnectorWorking,
} from './connectorState.ts';

export const CODING_SERVICES = new Set<AIServiceId>([
  'gpt',
  'antigravity',
  'gemini_work',
  'claude',
  'cezar',
]);

export function getActiveCodingService(): AIServiceId | null {
  const states = getAllConnectorRuntimeStates();
  for (const serviceId of CODING_SERVICES) {
    const state = states[serviceId];
    if (state && state.activeTaskCount > 0) {
      return serviceId;
    }
  }
  return null;
}

export interface ConnectorProbeContext {
  geminiKey?: string;
  /** 토순이 전용 유료 키 (우체통 키와 별개) */
  tosuniKey?: string;
  forceRefresh?: boolean;
}

export interface ConnectorExecuteContext {
  geminiKey?: string;
  /** 토순이 전용 유료 키 (우체통 키와 별개) */
  tosuniKey?: string;
  messageId?: string;
}

export interface AIConnector {
  readonly serviceId: AIServiceId;
  probe(context?: ConnectorProbeContext): Promise<ConnectorProbeResult>;
  execute(
    request: ExecuteConnectorRequest,
    context?: ConnectorExecuteContext
  ): Promise<ExecuteConnectorResponse>;
}

const registry = new Map<AIServiceId, AIConnector>();
const probeCache = new Map<AIServiceId, { result: ConnectorProbeResult; cachedAt: number }>();
const inFlightProbes = new Map<AIServiceId, Promise<ConnectorProbeResult>>();

const DEFAULT_PROBE_TTL_MS = 15_000;

export function registerConnector(connector: AIConnector): void {
  registry.set(connector.serviceId, connector);
}

export function getConnector(serviceId: AIServiceId): AIConnector | undefined {
  return registry.get(serviceId);
}

export function listConnectors(): AIConnector[] {
  return Array.from(registry.values());
}

export function clearProbeCache(serviceId?: AIServiceId): void {
  if (serviceId) {
    probeCache.delete(serviceId);
  } else {
    probeCache.clear();
  }
}

export async function probeConnectorWithCache(
  connector: AIConnector,
  context?: ConnectorProbeContext,
  ttlMs = DEFAULT_PROBE_TTL_MS
): Promise<ConnectorProbeResult> {
  if (!context?.forceRefresh && ttlMs > 0) {
    const cached = probeCache.get(connector.serviceId);
    const hasNewKey =
      cached?.result.connectionStatus !== '연결됨' &&
      ((Boolean(context?.geminiKey) &&
        (connector.serviceId === 'gemini' || connector.serviceId === 'gemini_work')) ||
        (Boolean(context?.tosuniKey) && connector.serviceId === 'tosuni'));
    if (cached && !hasNewKey && Date.now() - cached.cachedAt < ttlMs) {
      return cached.result;
    }
  }

  const existing = inFlightProbes.get(connector.serviceId);
  if (existing) {
    return existing;
  }

  const promise = connector
    .probe(context)
    .then((result) => {
      probeCache.set(connector.serviceId, { result, cachedAt: Date.now() });
      return result;
    })
    .finally(() => {
      inFlightProbes.delete(connector.serviceId);
    });

  inFlightProbes.set(connector.serviceId, promise);
  return promise;
}

export async function probeAllConnectors(
  context?: ConnectorProbeContext,
  ttlMs = DEFAULT_PROBE_TTL_MS
): Promise<ConnectorProbeResult[]> {
  const connectors = listConnectors();
  return Promise.all(
    connectors.map((connector) => probeConnectorWithCache(connector, context, ttlMs))
  );
}

export async function executeConnectorById(
  serviceId: AIServiceId,
  request: ExecuteConnectorRequest,
  context?: ConnectorExecuteContext
): Promise<ExecuteConnectorResponse> {
  const connector = registry.get(serviceId);
  if (!connector) {
    throw new Error(`Unsupported service: ${serviceId}`);
  }

  const permissionCheck = evaluateAgentTaskPermission({
    serviceId,
    prompt: request.prompt,
    contextMessages: request.contextMessages,
  });
  if (!permissionCheck.allowed) {
    return {
      ok: false,
      serviceId,
      channelUsed: null,
      text: '',
      errorCode: 'PERMISSION_DENIED',
      errorMessage: permissionCheck.reason ?? `${serviceId} 권한 제한으로 실행이 차단되었습니다.`,
      executedAt: new Date().toISOString(),
    };
  }

  if (CODING_SERVICES.has(serviceId)) {
    const activeCoder = getActiveCodingService();
    if (activeCoder) {
      return {
        ok: false,
        serviceId,
        channelUsed: null,
        text: '',
        errorCode: 'EXECUTION_FAILED',
        errorMessage: `동시 코딩 금지 락: 현재 '${activeCoder}'가 작업 중입니다. 완료 후 다시 시도해 주세요.`,
        executedAt: new Date().toISOString(),
      };
    }
  }

  markConnectorWorking(serviceId, context?.messageId);
  try {
    const response = await connector.execute(request, context);
    if (response.ok) {
      markConnectorIdle(serviceId, context?.messageId);
    } else {
      markConnectorError(serviceId);
    }
    return response;
  } catch (error) {
    markConnectorError(serviceId);
    throw error;
  }
}
