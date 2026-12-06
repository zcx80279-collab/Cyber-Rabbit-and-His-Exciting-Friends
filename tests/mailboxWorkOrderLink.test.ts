import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  listMailboxMessages,
  sendMailboxMessage,
  settleMailboxForWorkOrder,
  resetMailboxStore,
} from '../server/controlCenter/mailboxService.ts';
import {
  createAndDispatchWorkOrder,
  enableWorkOrderPersistence,
  flushWorkOrders,
  getWorkOrder,
  listWorkOrders,
  resetWorkOrderStore,
} from '../server/controlCenter/workOrderService.ts';

test('settleMailboxForWorkOrder only touches pending letters of that work order', () => {
  resetMailboxStore();
  const a = sendMailboxMessage({ from: 'claude', to: 'admin', kind: 'file_op', subject: 'a', body: 'a', workOrderId: 'w1' }).message;
  const b = sendMailboxMessage({ from: 'claude', to: 'admin', kind: 'file_op', subject: 'b', body: 'b', workOrderId: 'w2' }).message;
  assert.equal(a.status, 'pending_approval');
  assert.equal(settleMailboxForWorkOrder('w1', 'approved'), 1);
  const items = listMailboxMessages();
  assert.equal(items.find((m) => m.id === a.id)?.status, 'approved');
  assert.equal(items.find((m) => m.id === b.id)?.status, 'pending_approval');
  assert.equal(settleMailboxForWorkOrder('w1', 'rejected'), 0);
});

test('work orders survive a restart; unfinished ones come back as interrupted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wo-store-'));
  try {
    resetWorkOrderStore();
    enableWorkOrderPersistence(dir);
    const { order } = await createAndDispatchWorkOrder(
      { title: '점검', instruction: '코드 점검', assignee: 'claude', deferDelivery: true },
      { probeAvailability: async () => ({ claude: { available: true } }) }
    );
    assert.equal(order.status, 'pending_delivery');
    flushWorkOrders();
    assert.ok(fs.existsSync(path.join(dir, 'work-orders.json')));

    resetWorkOrderStore(); // 앱을 껐다 켠 것과 같다
    assert.equal(listWorkOrders().length, 0);
    enableWorkOrderPersistence(dir);
    const restored = getWorkOrder(order.id);
    assert.ok(restored, 'order is restored from disk');
    assert.equal(restored.status, 'interrupted');
    assert.match(restored.failureReason ?? '', /중단/);
  } finally {
    enableWorkOrderPersistence(null);
    resetWorkOrderStore();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

async function withServer(run: (base: string) => Promise<void>) {
  const { createServer } = await import('node:http');
  const { createCompanionApp } = await import('../server/controlCenter/security/companionAuth.ts');
  const { installControlCenterRoutes } = await import('../server/controlCenter/router.ts');
  const app = createCompanionApp({ companionToken: 'link-test-token-123456' });
  installControlCenterRoutes(app);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as import('node:net').AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const AUTH = { Authorization: 'Bearer link-test-token-123456' };

async function makeOrder() {
  resetWorkOrderStore();
  resetMailboxStore();
  const { order } = await createAndDispatchWorkOrder(
    { title: '점검', instruction: '코드 점검', assignee: 'claude', deferDelivery: true },
    { probeAvailability: async () => ({ claude: { available: true } }) }
  );
  return order;
}

test('mailbox [반려] on a permission letter also denies the linked work order', async () => {
  const order = await makeOrder();
  order.status = 'pending_permission';
  order.pendingPermission = { reason: '명령 실행 필요', requestedAt: new Date().toISOString() };
  const letter = sendMailboxMessage({ from: 'claude', to: 'admin', kind: 'file_op', subject: '[권한 승인 필요] 점검', body: 'x', workOrderId: order.id }).message;

  await withServer(async (base) => {
    const res = await fetch(`${base}/api/control-center/mailbox/${letter.id}/reject`, { method: 'POST', headers: AUTH });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { workOrderNote?: string };
    assert.match(body.workOrderNote ?? '', /거부/);
  });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(getWorkOrder(order.id)?.status, 'interrupted');
  assert.equal(listMailboxMessages().find((m) => m.id === letter.id)?.status, 'rejected');
});

test('mailbox [승인] on a final-report letter approves the linked work order', async () => {
  const order = await makeOrder();
  order.status = 'pending_approval';
  const letter = sendMailboxMessage({ from: 'claude', to: 'admin', kind: 'file_op', subject: '[보고] 점검', body: 'x', workOrderId: order.id }).message;

  await withServer(async (base) => {
    const res = await fetch(`${base}/api/control-center/mailbox/${letter.id}/approve`, { method: 'POST', headers: AUTH });
    assert.equal(res.status, 200);
  });
  assert.equal(getWorkOrder(order.id)?.status, 'approved');
});

test('mailbox [승인] on a letter whose work order is gone says so instead of failing silently', async () => {
  resetWorkOrderStore();
  resetMailboxStore();
  const letter = sendMailboxMessage({ from: 'claude', to: 'admin', kind: 'file_op', subject: '[권한 승인 필요] 사라짐', body: 'x', workOrderId: 'work_gone' }).message;
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/control-center/mailbox/${letter.id}/approve`, { method: 'POST', headers: AUTH });
    const body = (await res.json()) as { workOrderNote?: string };
    assert.equal(res.status, 200);
    assert.match(body.workOrderNote ?? '', /남아 있지 않아/);
  });
});

test('phone can write and delete mailbox letters, but not touch the test-mode switch', async () => {
  resetMailboxStore();
  await withServer(async (base) => {
    const send = await fetch(`${base}/api/control-center/mailbox/send`, {
      method: 'POST',
      headers: { ...AUTH, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'admin', to: 'claude', kind: 'qa', subject: '질문', body: '상태 알려줘' }),
    });
    assert.equal(send.status, 200);
    const { message } = (await send.json()) as { message: { id: string } };
    assert.ok(listMailboxMessages().some((m) => m.id === message.id));

    const del = await fetch(`${base}/api/control-center/mailbox/${message.id}`, { method: 'DELETE', headers: AUTH });
    assert.equal(del.status, 200);
    assert.equal(listMailboxMessages().some((m) => m.id === message.id), false);

    const testMode = await fetch(`${base}/api/control-center/mailbox/test-mode`, {
      method: 'POST',
      headers: { ...AUTH, 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal(testMode.status, 403);
  });
});
