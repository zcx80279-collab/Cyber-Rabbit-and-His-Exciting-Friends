import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AIServiceId } from '../../src/modules/controlCenter/types/controlCenter.ts';
import { evaluateAgentTaskPermission } from '../../src/modules/controlCenter/engine/aiRolePermissions.ts';
import {
  getAllConnectorRuntimeStates,
  markConnectorAck,
  markConnectorAwaitingAck,
} from './adapters/connectorState.ts';
import { dispatchNotification } from './notificationService.ts';

export type MailboxMessageKind = 'qa' | 'share' | 'result' | 'task_assign' | 'file_op';
export type MailboxStatus = 'delivered' | 'pending_approval' | 'approved' | 'rejected' | 'acked';

export interface MailboxMessage {
  id: string;
  from: AIServiceId | 'admin';
  to: AIServiceId | 'admin';
  kind: MailboxMessageKind;
  subject: string;
  body: string;
  requiresAdminApproval: boolean;
  status: MailboxStatus;
  createdAt: string;
  updatedAt: string;
  ackedAt: string | null;
  dedupeKey?: string;
  workOrderId?: string;
}

export interface SendMailboxInput {
  from: AIServiceId | 'admin';
  to: AIServiceId | 'admin';
  kind: MailboxMessageKind;
  subject: string;
  body: string;
  dedupeKey?: string;
  workOrderId?: string;
}

const APPROVAL_REQUIRED_KINDS = new Set<MailboxMessageKind>(['task_assign', 'file_op']);
const MAX_MAILBOX_ITEMS = 200;

let mailboxItems: MailboxMessage[] = [];
let fullPermissionTestMode = false;
let storePath: string | null = null;
let storeLoaded = false;

/**
 * PC 앱이 명시적으로 켤 때만 우체통을 파일로 보관한다.
 * 환경 변수만으로 켜지 않아야 테스트나 하위 프로세스가 실제 사용자 우체통을 건드리지 않는다.
 */
export function enableMailboxPersistence(dir: string | null): void {
  storePath = dir ? path.resolve(dir, 'dot-mailbox.json') : null;
  storeLoaded = false;
}

function ensureLoaded(): void {
  const file = storePath;
  if (!file || storeLoaded) return;
  storeLoaded = true;
  if (!fs.existsSync(file)) return;
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf-8'));
    if (!Array.isArray(parsed)) throw new Error('mailbox store is not an array');
    mailboxItems = (parsed as MailboxMessage[])
      .filter((m) => m && typeof m.id === 'string' && typeof m.status === 'string')
      .slice(0, MAX_MAILBOX_ITEMS);
  } catch (err) {
    console.error('[mailbox] 저장 파일을 읽지 못해 따로 보관합니다.', err);
    try {
      fs.renameSync(file, `${file}.corrupt-${Date.now()}`);
    } catch {
      // 보관에 실패해도 우체통은 빈 상태로 계속 동작한다.
    }
  }
}

function persist(): void {
  const file = storePath;
  if (!file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(mailboxItems), 'utf-8');
    fs.renameSync(`${file}.tmp`, file);
  } catch (err) {
    console.error('[mailbox] 우체통 저장에 실패했습니다.', err);
  }
}

export function setMailboxTestMode(enabled: boolean): boolean {
  fullPermissionTestMode = enabled;
  return fullPermissionTestMode;
}

export function getMailboxTestMode(): boolean {
  return fullPermissionTestMode;
}

export function requiresApprovalForKind(kind: MailboxMessageKind, from: AIServiceId | 'admin'): boolean {
  if (fullPermissionTestMode) return false;
  if (from === 'admin') return false;
  return APPROVAL_REQUIRED_KINDS.has(kind);
}

export function sendMailboxMessage(input: SendMailboxInput): {
  message: MailboxMessage;
  deduplicated: boolean;
  blockedByPermission?: boolean;
  blockedReason?: string;
} {
  ensureLoaded();
  if (input.dedupeKey) {
    const existing = mailboxItems.find((m) => m.dedupeKey === input.dedupeKey);
    if (existing) {
      return { message: existing, deduplicated: true };
    }
  }

  const now = new Date().toISOString();

  // Dot rule: never assign a task or file operation to an AI that lacks permission
  if (
    (input.kind === 'task_assign' || input.kind === 'file_op') &&
    input.to !== 'admin'
  ) {
    const perm = evaluateAgentTaskPermission({
      serviceId: input.to,
      prompt: `${input.subject}\n${input.body}`,
    });
    if (!perm.allowed) {
      const blockedMessage: MailboxMessage = {
        id: `mail_${crypto.randomBytes(6).toString('hex')}`,
        from: input.from,
        to: input.to,
        kind: input.kind,
        subject: input.subject.trim().slice(0, 120),
        body: input.body.trim().slice(0, 4000),
        requiresAdminApproval: false,
        status: 'rejected',
        createdAt: now,
        updatedAt: now,
        ackedAt: null,
        dedupeKey: input.dedupeKey,
      };
      mailboxItems.unshift(blockedMessage);
      if (mailboxItems.length > MAX_MAILBOX_ITEMS) {
        mailboxItems = mailboxItems.slice(0, MAX_MAILBOX_ITEMS);
      }
      persist();
      return {
        message: blockedMessage,
        deduplicated: false,
        blockedByPermission: true,
        blockedReason: perm.reason,
      };
    }
  }

  const needsApproval = requiresApprovalForKind(input.kind, input.from);
  const message: MailboxMessage = {
    id: `mail_${crypto.randomBytes(6).toString('hex')}`,
    from: input.from,
    to: input.to,
    kind: input.kind,
    subject: input.subject.trim().slice(0, 120),
    body: input.body.trim().slice(0, 4000),
    requiresAdminApproval: needsApproval,
    status: needsApproval ? 'pending_approval' : 'delivered',
    createdAt: now,
    updatedAt: now,
    ackedAt: null,
    dedupeKey: input.dedupeKey,
    workOrderId: input.workOrderId,
  };

  mailboxItems.unshift(message);
  if (mailboxItems.length > MAX_MAILBOX_ITEMS) {
    mailboxItems = mailboxItems.slice(0, MAX_MAILBOX_ITEMS);
  }
  persist();

  if (!needsApproval && message.to !== 'admin') {
    markConnectorAwaitingAck(message.to, message.id);
  }

  return { message, deduplicated: false };
}

export function listMailboxMessages(filter?: {
  status?: MailboxStatus;
  to?: AIServiceId | 'admin';
}): MailboxMessage[] {
  ensureLoaded();
  return mailboxItems.filter((item) => {
    if (filter?.status && item.status !== filter.status) return false;
    if (filter?.to && item.to !== filter.to) return false;
    return true;
  });
}

/** 접수된 지시서를 Dot이 담당 AI에게 배달할 때 수신자를 갱신한다. */
export function readdressMailboxMessage(
  id: string,
  to: AIServiceId,
  subject: string
): MailboxMessage | null {
  ensureLoaded();
  const item = mailboxItems.find((m) => m.id === id);
  if (!item) return null;
  item.to = to;
  item.subject = subject.trim().slice(0, 120);
  item.status = 'delivered';
  item.updatedAt = new Date().toISOString();
  persist();
  markConnectorAwaitingAck(to, item.id);
  return item;
}

export function approveMailboxMessage(id: string): MailboxMessage | null {
  ensureLoaded();
  const item = mailboxItems.find((m) => m.id === id);
  if (!item || item.status !== 'pending_approval') return null;
  item.status = 'approved';
  item.updatedAt = new Date().toISOString();
  persist();
  if (item.to !== 'admin') {
    markConnectorAwaitingAck(item.to, item.id);
  }
  return item;
}

export function rejectMailboxMessage(id: string): MailboxMessage | null {
  ensureLoaded();
  const item = mailboxItems.find((m) => m.id === id);
  if (!item || item.status !== 'pending_approval') return null;
  item.status = 'rejected';
  item.updatedAt = new Date().toISOString();
  persist();
  return item;
}

export function ackMailboxMessage(id: string): MailboxMessage | null {
  ensureLoaded();
  const item = mailboxItems.find((m) => m.id === id);
  if (!item) return null;
  const now = new Date().toISOString();
  item.status = 'acked';
  item.ackedAt = now;
  item.updatedAt = now;
  persist();
  if (item.to !== 'admin') {
    markConnectorAck(item.to, item.id);
  }
  return item;
}

export function deliverPendingWithDot(): {
  deliveredCount: number;
  pendingApprovalCount: number;
  summary: string;
} {
  const now = new Date().toISOString();
  let deliveredCount = 0;
  let pendingApprovalCount = 0;
  const subjects: string[] = [];
  ensureLoaded();

  for (const item of mailboxItems) {
    if (item.status === 'pending_approval') {
      // Preserve user approval procedure: Dot never auto-approves pending_approval items
      pendingApprovalCount += 1;
      continue;
    }
    if (item.status === 'delivered' || item.status === 'approved') {
      item.status = 'acked';
      item.ackedAt = now;
      item.updatedAt = now;
      if (item.to !== 'admin') {
        markConnectorAck(item.to, item.id);
      }
      deliveredCount += 1;
      subjects.push(`[${item.from}→${item.to}] ${item.subject}`);
    }
  }

  if (deliveredCount > 0) persist();

  const pendingNote =
    pendingApprovalCount > 0
      ? ` (사용자 승인 대기 ${pendingApprovalCount}건 유지)`
      : '';

  return {
    deliveredCount,
    pendingApprovalCount,
    summary:
      deliveredCount > 0
        ? `Dot 우체부가 ${deliveredCount}건의 편지를 배달·수신확인 완료했습니다: ${subjects.slice(0, 3).join(', ')}${pendingNote}`
        : `Dot 우체부: 새로 배달할 편지가 없습니다.${pendingNote}`,
  };
}

export interface DotCollectedDeliverable {
  id: string;
  sourceAi: AIServiceId;
  title: string;
  filePath?: string;
  summary: string;
  collectedAt: string;
}

let collectedDeliverables: DotCollectedDeliverable[] = [];

export function getDotProgressSummary(): {
  activeAgents: AIServiceId[];
  awaitingAckAgents: AIServiceId[];
  pendingApprovalCount: number;
  deliveredCount: number;
  completedReportsCount: number;
  collectedDeliverablesCount: number;
} {
  ensureLoaded();
  const states = getAllConnectorRuntimeStates();
  const activeAgents: AIServiceId[] = [];
  const awaitingAckAgents: AIServiceId[] = [];
  for (const [id, st] of Object.entries(states)) {
    if (st.activeTaskCount > 0) activeAgents.push(id as AIServiceId);
    if (st.workPhase === 'awaiting_ack') awaitingAckAgents.push(id as AIServiceId);
  }
  return {
    activeAgents,
    awaitingAckAgents,
    pendingApprovalCount: mailboxItems.filter((m) => m.status === 'pending_approval').length,
    deliveredCount: mailboxItems.filter((m) => m.status === 'delivered' || m.status === 'approved').length,
    completedReportsCount: mailboxItems.filter((m) => m.kind === 'result').length,
    collectedDeliverablesCount: collectedDeliverables.length,
  };
}

export function collectDeliverableWithDot(input: {
  sourceAi: AIServiceId;
  title: string;
  filePath?: string;
  summary: string;
}): DotCollectedDeliverable {
  const entry: DotCollectedDeliverable = {
    id: `deliv_${crypto.randomBytes(6).toString('hex')}`,
    sourceAi: input.sourceAi,
    title: input.title.trim().slice(0, 120),
    filePath: input.filePath?.trim(),
    summary: input.summary.trim().slice(0, 2000),
    collectedAt: new Date().toISOString(),
  };
  collectedDeliverables.unshift(entry);
  if (collectedDeliverables.length > MAX_MAILBOX_ITEMS) {
    collectedDeliverables = collectedDeliverables.slice(0, MAX_MAILBOX_ITEMS);
  }
  return entry;
}

export function listDotDeliverables(): DotCollectedDeliverable[] {
  return [...collectedDeliverables];
}

export async function notifyUserViaDot(params: {
  eventType: 'TASK_ALL_COMPLETED' | 'ANOMALY_OR_ERROR';
  title: string;
  body: string;
  dedupeKey?: string;
}) {
  return dispatchNotification({
    eventType: params.eventType,
    title: `[Dot] ${params.title}`,
    body: params.body,
    dedupeKey: params.dedupeKey,
  });
}

export function deleteMailboxMessage(id: string): boolean {
  ensureLoaded();
  const idx = mailboxItems.findIndex((m) => m.id === id);
  if (idx === -1) return false;
  mailboxItems.splice(idx, 1);
  persist();
  return true;
}

/** 메모리 상태만 초기화한다. 저장 파일은 남고 다음 접근 때 다시 읽는다. */
export function resetMailboxStore(): void {
  storeLoaded = false;
  mailboxItems = [];
  collectedDeliverables = [];
  fullPermissionTestMode = false;
}
