import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {
  clearNotificationDedupeCache,
  dispatchNotification,
} from '../server/controlCenter/notificationService.ts';
import { postToDesktopFeed, safeServerLog } from '../server/controlCenter/security/errorSanitizer.ts';

type Posted = { level?: string; source?: string; title: string; body?: string };

async function withFeed(run: (posted: Posted[]) => Promise<void> | void) {
  const posted: Posted[] = [];
  const g = globalThis as Record<string, unknown>;
  const previousHook = g.__cyberRabbitFeedPost;
  const previousDir = process.env.CYBERRABBIT_PRIVATE_DIR;
  const originalError = console.error;
  process.env.CYBERRABBIT_PRIVATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'feed-server-'));
  g.__cyberRabbitFeedPost = (item: Posted) => posted.push(item);
  console.error = () => {};
  clearNotificationDedupeCache();
  try {
    await run(posted);
  } finally {
    console.error = originalError;
    g.__cyberRabbitFeedPost = previousHook;
    if (previousDir === undefined) delete process.env.CYBERRABBIT_PRIVATE_DIR;
    else process.env.CYBERRABBIT_PRIVATE_DIR = previousDir;
  }
}

test('중앙통제실 알림이 바탕화면 알림창으로 올라간다', () =>
  withFeed(async (posted) => {
    await dispatchNotification({
      eventType: 'TASK_ALL_COMPLETED',
      title: '작업 완료',
      body: '3단계까지 끝났어요',
      skipWindowsExec: true,
    });
    await dispatchNotification({
      eventType: 'ANOMALY_OR_ERROR',
      title: '이상 감지',
      body: '응답 없음',
      skipWindowsExec: true,
    });
    assert.equal(posted.length, 2);
    assert.deepEqual(
      posted.map((p) => [p.level, p.source, p.title]),
      [
        ['success', '중앙통제실', '작업 완료'],
        ['error', '중앙통제실', '이상 감지'],
      ]
    );
  }));

test('같은 알림이 중복 방지 시간 안에 또 와도 알림창에는 한 번만 올라간다', () =>
  withFeed(async (posted) => {
    const params = { eventType: 'TASK_PAUSED' as const, title: '일시 정지', body: 'x', dedupeKey: 'feed-dedupe', skipWindowsExec: true };
    await dispatchNotification(params);
    await dispatchNotification(params);
    assert.equal(posted.length, 1);
  }));

test('서버 오류 기록은 비밀값을 가린 채 알림창으로 올라간다', () =>
  withFeed((posted) => {
    safeServerLog('backup', new Error('실패 token=abc123secret 경로 C:\\Users\\me\\data.json'));
    assert.equal(posted.length, 1);
    assert.equal(posted[0].level, 'error');
    assert.equal(posted[0].title, 'backup 오류');
    assert.ok(!posted[0].body?.includes('abc123secret'));
    assert.ok(!posted[0].body?.includes('C:\\Users'));
  }));

test('알림창이 없는 환경(브라우저/서버)에서는 조용히 넘어간다', () => {
  const g = globalThis as Record<string, unknown>;
  const previous = g.__cyberRabbitFeedPost;
  delete g.__cyberRabbitFeedPost;
  try {
    assert.doesNotThrow(() => postToDesktopFeed({ title: '없어도 괜찮음' }));
    g.__cyberRabbitFeedPost = () => { throw new Error('알림창 고장'); };
    assert.doesNotThrow(() => postToDesktopFeed({ title: '알림창이 고장나도 원래 작업은 계속' }));
  } finally {
    g.__cyberRabbitFeedPost = previous;
  }
});
