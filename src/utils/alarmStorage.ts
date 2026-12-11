export type AlarmRepeat = 'once' | 'daily' | 'weekdays' | 'custom';

export interface Alarm {
  id: string;
  label: string;
  /** HH:mm (24h) */
  time: string;
  repeat: AlarmRepeat;
  /** 0=일 ... 6=토. repeat==='custom'일 때만 사용 */
  days: number[];
  enabled: boolean;
  /** 스누즈로 다시 울릴 시각(ms). 없으면 undefined */
  snoozedUntil?: number;
  /** 마지막으로 울린 분 키 (YYYY-MM-DD HH:mm). 같은 분 중복 발사 방지 */
  lastFiredKey?: string;
}

export const ALARM_STORAGE_KEY = 'omnis_alarms_v1';
export const ALARM_CHANGED_EVENT = 'omnis-alarms-changed';
export const DEFAULT_SNOOZE_MINUTES = 5;

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const REPEATS: AlarmRepeat[] = ['once', 'daily', 'weekdays', 'custom'];

const pad = (n: number) => String(n).padStart(2, '0');

export function getMinuteKey(now: Date): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function createAlarm(partial: Partial<Alarm> = {}): Alarm {
  return sanitizeAlarms([
    {
      id: partial.id || `alarm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      label: partial.label ?? '알람',
      time: partial.time ?? '07:00',
      repeat: partial.repeat ?? 'once',
      days: partial.days ?? [],
      enabled: partial.enabled ?? true,
    },
  ])[0];
}

export function sanitizeAlarms(input: unknown): Alarm[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: Alarm[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== 'string' || !r.id || seen.has(r.id)) continue;
    if (typeof r.time !== 'string' || !TIME_RE.test(r.time)) continue;
    const repeat = REPEATS.includes(r.repeat as AlarmRepeat) ? (r.repeat as AlarmRepeat) : 'once';
    const days = Array.isArray(r.days)
      ? Array.from(new Set(r.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))).sort()
      : [];
    seen.add(r.id);
    out.push({
      id: r.id,
      label: typeof r.label === 'string' ? r.label.slice(0, 40) : '알람',
      time: r.time,
      repeat: repeat === 'custom' && days.length === 0 ? 'once' : repeat,
      days,
      enabled: r.enabled !== false,
      snoozedUntil: typeof r.snoozedUntil === 'number' && Number.isFinite(r.snoozedUntil) ? r.snoozedUntil : undefined,
      lastFiredKey: typeof r.lastFiredKey === 'string' ? r.lastFiredKey : undefined,
    });
  }
  return out;
}

export function loadAlarms(): Alarm[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(ALARM_STORAGE_KEY);
    return raw ? sanitizeAlarms(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

/** 데스크톱 앱(Electron)에서만 있는 알람 브리지: 바탕화면 위젯이 알람을 울린다 */
export function getDesktopAlarmBridge() {
  return typeof window !== 'undefined' ? window.cyberRabbitDesktop?.alarms : undefined;
}

/**
 * 알람을 저장한다. 데스크톱 앱이면 바탕화면 위젯에도 알린다.
 * 데스크톱 쪽에서 바뀐 값을 받아 적을 때는 push:false 로 호출해 되돌려 보내지 않는다.
 */
export function saveAlarms(alarms: Alarm[], options: { push?: boolean } = {}): void {
  const clean = sanitizeAlarms(alarms);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ALARM_STORAGE_KEY, JSON.stringify(clean));
      if (typeof window !== 'undefined') window.dispatchEvent(new Event(ALARM_CHANGED_EVENT));
    }
  } catch {
    /* 저장 실패는 무시 (용량/권한) */
  }
  if (options.push !== false) {
    void getDesktopAlarmBridge()?.sync(clean).catch(() => {});
  }
}

function matchesDay(alarm: Alarm, day: number): boolean {
  switch (alarm.repeat) {
    case 'daily':
    case 'once':
      return true;
    case 'weekdays':
      return day >= 1 && day <= 5;
    case 'custom':
      return alarm.days.includes(day);
  }
}

/** 지금 울려야 하는 알람 목록 (순수 함수) */
export function getDueAlarms(alarms: Alarm[], now: Date): Alarm[] {
  const key = getMinuteKey(now);
  const hhmm = key.slice(11);
  return alarms.filter((a) => {
    if (!a.enabled) return false;
    if (a.snoozedUntil !== undefined) return now.getTime() >= a.snoozedUntil;
    return a.time === hhmm && matchesDay(a, now.getDay()) && a.lastFiredKey !== key;
  });
}

/** 울린 알람을 기록한다. 한 번짜리는 자동으로 끈다. */
export function markFired(alarms: Alarm[], ids: string[], now: Date): Alarm[] {
  const key = getMinuteKey(now);
  return alarms.map((a) => {
    if (!ids.includes(a.id)) return a;
    const next: Alarm = { ...a, snoozedUntil: undefined, lastFiredKey: key };
    if (a.repeat === 'once') next.enabled = false;
    return next;
  });
}

export function snoozeAlarm(alarms: Alarm[], id: string, now: Date, minutes = DEFAULT_SNOOZE_MINUTES): Alarm[] {
  return alarms.map((a) =>
    a.id === id ? { ...a, enabled: true, snoozedUntil: now.getTime() + minutes * 60_000 } : a,
  );
}

/** 가장 가까운 다음 알람과 울릴 시각 */
export function getNextAlarm(alarms: Alarm[], now: Date): { alarm: Alarm; at: Date } | null {
  let best: { alarm: Alarm; at: Date } | null = null;
  for (const a of alarms) {
    if (!a.enabled) continue;
    let at: Date | null = null;
    if (a.snoozedUntil !== undefined) {
      at = new Date(a.snoozedUntil);
    } else {
      const [h, m] = a.time.split(':').map(Number);
      for (let offset = 0; offset <= 7 && !at; offset++) {
        const cand = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, h, m, 0, 0);
        if (cand.getTime() > now.getTime() && matchesDay(a, cand.getDay())) at = cand;
      }
    }
    if (at && (!best || at.getTime() < best.at.getTime())) best = { alarm: a, at };
  }
  return best;
}

export function formatRemaining(ms: number): string {
  const totalMin = Math.max(0, Math.ceil(ms / 60_000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return `${h}시간 ${m}분 후`;
  return `${m}분 후`;
}

export function describeRepeat(a: Alarm): string {
  const names = ['일', '월', '화', '수', '목', '금', '토'];
  switch (a.repeat) {
    case 'once': return '한 번';
    case 'daily': return '매일';
    case 'weekdays': return '평일';
    case 'custom': return a.days.map((d) => names[d]).join('·');
  }
}
