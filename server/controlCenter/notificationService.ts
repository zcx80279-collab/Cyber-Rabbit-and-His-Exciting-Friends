import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  NotificationDeliveryLog,
  NotificationEventType,
  NotificationSettings,
} from '../../src/modules/controlCenter/types/controlCenter.ts';
import { maskSensitiveText, postToDesktopFeed } from './security/errorSanitizer.ts';

const execFileAsync = promisify(execFile);

const DEFAULT_SETTINGS: NotificationSettings = {
  windows: {
    enabled: true,
    soundEnabled: true,
    autoHideMs: 6000,
  },
  telegram: {
    enabled: false,
    botToken: '',
    chatId: '',
    connected: false,
    lastTestedAt: null,
  },
  gotify: {
    enabled: false,
    serverUrl: '',
    appToken: '',
    connected: false,
    lastTestedAt: null,
  },
  events: {
    PLAN_APPROVAL_REQUEST: false,
    TASK_HANDOFF: false,
    TASK_ALL_COMPLETED: true,
    ADHOC_APPROVAL_REQUEST: false,
    ANOMALY_OR_ERROR: true,
    TASK_PAUSED: false,
    SYSTEM_SHUTDOWN: false,
  },
  dedupeWindowMs: 30_000,
  updatedAt: new Date().toISOString(),
};

/**
 * Channel routing policy (Fixed to 2 core events: Error & Completion):
 * - ANOMALY_OR_ERROR: 진행 중 오류 상황
 * - TASK_ALL_COMPLETED: 업무 완료
 */
const TELEGRAM_EVENTS = new Set<NotificationEventType>([
  'TASK_ALL_COMPLETED',
  'ANOMALY_OR_ERROR',
]);

const GOTIFY_EVENTS = new Set<NotificationEventType>([
  'TASK_ALL_COMPLETED',
  'ANOMALY_OR_ERROR',
]);

const recentDedupeMap = new Map<string, number>();
const deliveryLogs: NotificationDeliveryLog[] = [];
const MAX_DELIVERY_LOGS = 200;

function getPrivateSettingsPath(): string {
  const baseDir =
    process.env.CYBERRABBIT_PRIVATE_DIR ||
    path.join(process.cwd(), '.private');
  return path.join(baseDir, 'notification-settings.json');
}

function recordLog(entry: NotificationDeliveryLog): void {
  deliveryLogs.unshift(entry);
  if (deliveryLogs.length > MAX_DELIVERY_LOGS) {
    deliveryLogs.length = MAX_DELIVERY_LOGS;
  }
}

export function getNotificationDeliveryLogs(): NotificationDeliveryLog[] {
  return [...deliveryLogs];
}

export function clearNotificationDedupeCache(): void {
  recentDedupeMap.clear();
}

export async function readNotificationSettings(): Promise<NotificationSettings> {
  try {
    const raw = await fs.readFile(getPrivateSettingsPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<NotificationSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      windows: { ...DEFAULT_SETTINGS.windows, ...(parsed.windows ?? {}) },
      telegram: { ...DEFAULT_SETTINGS.telegram, ...(parsed.telegram ?? {}) },
      gotify: { ...DEFAULT_SETTINGS.gotify, ...(parsed.gotify ?? {}) },
      events: { ...DEFAULT_SETTINGS.events, ...(parsed.events ?? {}) },
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveNotificationSettings(
  patch: Partial<NotificationSettings>
): Promise<NotificationSettings> {
  const current = await readNotificationSettings();
  const next: NotificationSettings = {
    ...current,
    ...patch,
    windows: { ...current.windows, ...(patch.windows ?? {}) },
    telegram: {
      ...current.telegram,
      ...(patch.telegram ?? {}),
      botToken:
        patch.telegram?.botToken === '***'
          ? current.telegram.botToken
          : (patch.telegram?.botToken ?? current.telegram.botToken),
    },
    gotify: {
      ...current.gotify,
      ...(patch.gotify ?? {}),
      appToken:
        patch.gotify?.appToken === '***'
          ? current.gotify.appToken
          : (patch.gotify?.appToken ?? current.gotify.appToken),
    },
    events: { ...current.events, ...(patch.events ?? {}) },
    updatedAt: new Date().toISOString(),
  };

  const filePath = getPrivateSettingsPath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

/**
 * Returns settings safe for UI display (secrets masked).
 */
export function maskNotificationSettings(settings: NotificationSettings): NotificationSettings {
  return {
    ...settings,
    telegram: {
      ...settings.telegram,
      botToken: settings.telegram.botToken ? '***' : '',
    },
    gotify: {
      ...settings.gotify,
      appToken: settings.gotify.appToken ? '***' : '',
    },
  };
}

const FEED_LEVEL: Record<NotificationEventType, 'info' | 'success' | 'warn' | 'error'> = {
  PLAN_APPROVAL_REQUEST: 'warn',
  ADHOC_APPROVAL_REQUEST: 'warn',
  TASK_HANDOFF: 'info',
  TASK_ALL_COMPLETED: 'success',
  ANOMALY_OR_ERROR: 'error',
  TASK_PAUSED: 'warn',
  SYSTEM_SHUTDOWN: 'info',
};

async function sendWindowsNotification(
  title: string,
  body: string,
  soundEnabled: boolean
): Promise<{ ok: boolean; error?: string }> {
  const desktopNotify = (globalThis as Record<string, unknown>).__cyberRabbitWindowsNotify as
    | ((opts: { title: string; body: string; silent: boolean }) => void)
    | undefined;

  if (typeof desktopNotify === 'function') {
    try {
      desktopNotify({ title, body, silent: !soundEnabled });
      return { ok: true };
    } catch (err: unknown) {
      return { ok: false, error: err instanceof Error ? err.message : 'Electron 알림 실패' };
    }
  }

  if (process.platform !== 'win32') {
    return { ok: true };
  }

  // 앱 밖(개발 서버 등)에서는 윈도우 토스트 알림을 PowerShell로 직접 띄운다.
  // 예전 풍선 알림은 바로 지워져서 윈도우 10/11에서 거의 안 보였다.
  const clean = (text: string, max: number) =>
    text
      .replace(/[\r\n]+/g, ' ')
      .slice(0, max)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/['"`$]/g, ' ');
  const safeTitle = clean(title, 100);
  const safeBody = clean(body, 240);
  const soundCmd = soundEnabled ? '[System.Media.SystemSounds]::Asterisk.Play();' : '';
  const psScript =
    `${soundCmd} ` +
    `[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null; ` +
    `[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null; ` +
    `$xml = New-Object Windows.Data.Xml.Dom.XmlDocument; ` +
    `$xml.LoadXml('<toast><visual><binding template="ToastGeneric"><text>${safeTitle}</text><text>${safeBody}</text></binding></visual></toast>'); ` +
    `$toast = [Windows.UI.Notifications.ToastNotification]::new($xml); ` +
    `[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show($toast)`;

  try {
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      timeout: 8000,
    });
    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Windows 알림 발송 실패' };
  }
}

async function sendTelegramMessage(
  botToken: string,
  chatId: string,
  title: string,
  body: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanToken = botToken.trim();
  const cleanChatId = chatId.trim();
  if (!cleanToken || !cleanChatId) {
    return { ok: false, error: 'Telegram Bot Token 또는 Chat ID가 설정되지 않았습니다.' };
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(cleanToken)}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: cleanChatId,
        text: `[CyberRabbit OS] ${title}\n\n${body}`,
      }),
    });
    if (!res.ok) {
      let detail = '';
      try {
        const errJson = (await res.json()) as { error_code?: number; description?: string };
        if (errJson?.description) {
          detail = errJson.error_code
            ? ` (${errJson.error_code}: ${errJson.description})`
            : ` (${errJson.description})`;
        }
      } catch {
        // ignore JSON parse failure
      }
      return { ok: false, error: `Telegram API HTTP ${res.status}${detail}` };
    }
    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Telegram 전송 실패' };
  }
}

async function sendGotifyMessage(
  serverUrl: string,
  appToken: string,
  title: string,
  body: string,
  priority = 5
): Promise<{ ok: boolean; error?: string }> {
  if (!serverUrl || !appToken) {
    return { ok: false, error: 'Gotify 서버 주소 또는 앱 토큰이 설정되지 않았습니다.' };
  }
  try {
    const cleanUrl = serverUrl.replace(/\/+$/, '');
    const res = await fetch(`${cleanUrl}/message?token=${encodeURIComponent(appToken)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: `[CyberRabbit OS] ${title}`, message: body, priority }),
    });
    if (!res.ok) {
      return { ok: false, error: `Gotify API HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Gotify 전송 실패' };
  }
}

export interface DispatchNotificationParams {
  eventType: NotificationEventType;
  title: string;
  body: string;
  dedupeKey?: string;
  forceChannels?: Array<'windows' | 'telegram' | 'gotify'>;
  skipWindowsExec?: boolean;
}

export async function dispatchNotification(
  params: DispatchNotificationParams
): Promise<{ deduped: boolean; results: NotificationDeliveryLog[] }> {
  const settings = await readNotificationSettings();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  // 데스크톱 앱이면 바탕화면 알림창에는 이벤트 설정과 상관없이 모두 쌓는다. (아래 설정은 외부 채널용)
  // 같은 알림이 중복 방지 시간 안에 또 오면 한 번만 올린다.
  const feedKey = `feed::${params.dedupeKey || `${params.eventType}::${params.title}`}`;
  const lastFeed = recentDedupeMap.get(feedKey);
  if (params.forceChannels || !lastFeed || now - lastFeed >= settings.dedupeWindowMs) {
    recentDedupeMap.set(feedKey, now);
    postToDesktopFeed({
      level: FEED_LEVEL[params.eventType] ?? 'info',
      source: '중앙통제실',
      title: params.title,
      body: maskSensitiveText(params.body),
    });
  }

  if (!params.forceChannels && settings.events[params.eventType] === false) {
    return { deduped: false, results: [] };
  }

  const key = params.dedupeKey || `${params.eventType}::${params.title}`;
  const lastSent = recentDedupeMap.get(key);
  if (!params.forceChannels && lastSent && now - lastSent < settings.dedupeWindowMs) {
    const log: NotificationDeliveryLog = {
      id: `notif-dedupe-${now}`,
      eventType: params.eventType,
      channel: 'windows',
      title: params.title,
      ok: true,
      deduped: true,
      sentAt: nowIso,
    };
    recordLog(log);
    return { deduped: true, results: [log] };
  }
  recentDedupeMap.set(key, now);

  const results: NotificationDeliveryLog[] = [];
  const shouldSend = (ch: 'windows' | 'telegram' | 'gotify'): boolean => {
    if (params.forceChannels) return params.forceChannels.includes(ch);
    if (ch === 'windows') return settings.windows.enabled;
    if (ch === 'telegram') return settings.telegram.enabled && TELEGRAM_EVENTS.has(params.eventType);
    if (ch === 'gotify') return settings.gotify.enabled && GOTIFY_EVENTS.has(params.eventType);
    return false;
  };

  if (shouldSend('windows')) {
    const r = params.skipWindowsExec
      ? { ok: true }
      : await sendWindowsNotification(params.title, params.body, settings.windows.soundEnabled);
    const log: NotificationDeliveryLog = {
      id: `notif-win-${Date.now()}`,
      eventType: params.eventType,
      channel: 'windows',
      title: params.title,
      ok: r.ok,
      errorMessage: r.error,
      sentAt: nowIso,
    };
    recordLog(log);
    results.push(log);
  }

  if (shouldSend('telegram')) {
    const r = await sendTelegramMessage(
      settings.telegram.botToken || '',
      settings.telegram.chatId || '',
      params.title,
      params.body
    );
    const log: NotificationDeliveryLog = {
      id: `notif-tg-${Date.now()}`,
      eventType: params.eventType,
      channel: 'telegram',
      title: params.title,
      ok: r.ok,
      errorMessage: r.error,
      sentAt: nowIso,
    };
    recordLog(log);
    results.push(log);
  }

  if (shouldSend('gotify')) {
    const priority = params.eventType === 'ANOMALY_OR_ERROR' ? 8 : 5;
    const r = await sendGotifyMessage(
      settings.gotify.serverUrl || '',
      settings.gotify.appToken || '',
      params.title,
      params.body,
      priority
    );
    const log: NotificationDeliveryLog = {
      id: `notif-gotify-${Date.now()}`,
      eventType: params.eventType,
      channel: 'gotify',
      title: params.title,
      ok: r.ok,
      errorMessage: r.error,
      sentAt: nowIso,
    };
    recordLog(log);
    results.push(log);
  }

  return { deduped: false, results };
}
