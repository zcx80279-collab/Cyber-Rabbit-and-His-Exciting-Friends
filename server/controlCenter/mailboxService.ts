import crypto from 'node:crypto';
import type { AIServiceId } from '../../src/modules/controlCenter/types/controlCenter.ts';
import {
  markConnectorAck,
  markConnectorAwaitingAck,
} from './adapters/connectorState.ts';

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
}

export interface SendMailboxInput {
  from: AIServiceId | 'admin';
  to: AIServiceId | 'admin';
  kind: MailboxMessageKind;
  subject: string;
  body: string;
  dedupeKey?: string;
}

const APPROVAL_REQUIRED_KINDS = new Set<MailboxMessageKind>(['task_assign', 'file_op']);
const MAX_MAILBOX_ITEMS = 200;

let mailboxItems: MailboxMessage[] = [];

export function requiresApprovalForKind(kind: MailboxMessageKind, from: AIServiceId | 'admin'): boolean {
  if (from === 'admin') return false;
  return APPROVAL_REQUIRED_KINDS.has(kind);
}

export function sendMailboxMessage(input: SendMailboxInput): {
  message: MailboxMessage;
  deduplicated: boolean;
} {
  if (input.dedupeKey) {
    const existing = mailboxItems.find((m) => m.dedupeKey === input.dedupeKey);
    if (existing) {
      return { message: existing, deduplicated: true };
    }
  }

  const now = new Date().toISOString();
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
  };

  mailboxItems.unshift(message);
  if (mailboxItems.length > MAX_MAILBOX_ITEMS) {
    mailboxItems = mailboxItems.slice(0, MAX_MAILBOX_ITEMS);
  }

  if (!needsApproval && message.to !== 'admin') {
    markConnectorAwaitingAck(message.to, message.id);
  }

  return { message, deduplicated: false };
}

export function listMailboxMessages(filter?: {
  status?: MailboxStatus;
  to?: AIServiceId | 'admin';
}): MailboxMessage[] {
  return mailboxItems.filter((item) => {
    if (filter?.status && item.status !== filter.status) return false;
    if (filter?.to && item.to !== filter.to) return false;
    return true;
  });
}

export function approveMailboxMessage(id: string): MailboxMessage | null {
  const item = mailboxItems.find((m) => m.id === id);
  if (!item || item.status !== 'pending_approval') return null;
  item.status = 'approved';
  item.updatedAt = new Date().toISOString();
  if (item.to !== 'admin') {
    markConnectorAwaitingAck(item.to, item.id);
  }
  return item;
}

export function rejectMailboxMessage(id: string): MailboxMessage | null {
  const item = mailboxItems.find((m) => m.id === id);
  if (!item || item.status !== 'pending_approval') return null;
  item.status = 'rejected';
  item.updatedAt = new Date().toISOString();
  return item;
}

export function ackMailboxMessage(id: string): MailboxMessage | null {
  const item = mailboxItems.find((m) => m.id === id);
  if (!item) return null;
  const now = new Date().toISOString();
  item.status = 'acked';
  item.ackedAt = now;
  item.updatedAt = now;
  if (item.to !== 'admin') {
    markConnectorAck(item.to, item.id);
  }
  return item;
}

export function resetMailboxStore(): void {
  mailboxItems = [];
}
