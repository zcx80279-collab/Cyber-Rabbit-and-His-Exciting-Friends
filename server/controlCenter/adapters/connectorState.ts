import type { AIServiceId } from '../../../src/modules/controlCenter/types/controlCenter.ts';

export type ConnectorWorkPhase = 'idle' | 'working' | 'awaiting_ack' | 'error';

export interface ConnectorRuntimeState {
  serviceId: AIServiceId;
  workPhase: ConnectorWorkPhase;
  activeTaskCount: number;
  lastActivityAt: string | null;
  lastMessageId: string | null;
  lastAckAt: string | null;
  lastErrorAt: string | null;
}

const runtimeStates = new Map<AIServiceId, ConnectorRuntimeState>();

function ensureState(serviceId: AIServiceId): ConnectorRuntimeState {
  let state = runtimeStates.get(serviceId);
  if (!state) {
    state = {
      serviceId,
      workPhase: 'idle',
      activeTaskCount: 0,
      lastActivityAt: null,
      lastMessageId: null,
      lastAckAt: null,
      lastErrorAt: null,
    };
    runtimeStates.set(serviceId, state);
  }
  return state;
}

export function markConnectorWorking(serviceId: AIServiceId, messageId?: string): void {
  const state = ensureState(serviceId);
  const now = new Date().toISOString();
  state.activeTaskCount += 1;
  state.workPhase = 'working';
  state.lastActivityAt = now;
  if (messageId) {
    state.lastMessageId = messageId;
  }
}

export function markConnectorIdle(serviceId: AIServiceId, messageId?: string): void {
  const state = ensureState(serviceId);
  const now = new Date().toISOString();
  state.activeTaskCount = Math.max(0, state.activeTaskCount - 1);
  state.workPhase = state.activeTaskCount > 0 ? 'working' : 'idle';
  state.lastActivityAt = now;
  if (messageId) {
    state.lastMessageId = messageId;
    state.lastAckAt = now;
  }
}

export function markConnectorAwaitingAck(serviceId: AIServiceId, messageId: string): void {
  const state = ensureState(serviceId);
  state.workPhase = 'awaiting_ack';
  state.lastMessageId = messageId;
  state.lastActivityAt = new Date().toISOString();
}

export function markConnectorAck(serviceId: AIServiceId, messageId: string): void {
  const state = ensureState(serviceId);
  const now = new Date().toISOString();
  state.lastMessageId = messageId;
  state.lastAckAt = now;
  state.lastActivityAt = now;
  if (state.workPhase === 'awaiting_ack') {
    state.workPhase = state.activeTaskCount > 0 ? 'working' : 'idle';
  }
}

export function markConnectorError(serviceId: AIServiceId): void {
  const state = ensureState(serviceId);
  const now = new Date().toISOString();
  state.activeTaskCount = Math.max(0, state.activeTaskCount - 1);
  state.workPhase = state.activeTaskCount > 0 ? 'working' : 'error';
  state.lastErrorAt = now;
  state.lastActivityAt = now;
}

export function getConnectorRuntimeState(serviceId: AIServiceId): ConnectorRuntimeState {
  return { ...ensureState(serviceId) };
}

export function getAllConnectorRuntimeStates(): Record<string, ConnectorRuntimeState> {
  const result: Record<string, ConnectorRuntimeState> = {};
  for (const [id, state] of runtimeStates.entries()) {
    result[id] = { ...state };
  }
  return result;
}

export function resetConnectorErrorState(serviceId?: AIServiceId): void {
  if (serviceId) {
    const state = runtimeStates.get(serviceId);
    if (state && state.workPhase === 'error') {
      state.workPhase = state.activeTaskCount > 0 ? 'working' : 'idle';
      state.lastActivityAt = new Date().toISOString();
    }
    return;
  }
  const now = new Date().toISOString();
  for (const state of runtimeStates.values()) {
    if (state.workPhase === 'error') {
      state.workPhase = state.activeTaskCount > 0 ? 'working' : 'idle';
      state.lastActivityAt = now;
    }
  }
}

export function resetConnectorRuntimeStates(): void {
  runtimeStates.clear();
}
