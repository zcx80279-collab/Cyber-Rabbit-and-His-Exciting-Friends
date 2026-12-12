import type { AIServiceId } from '../modules/controlCenter/types/controlCenter';

export type ScheduleKind = 'open_url' | 'ai_prompt';
export type ScheduleRepeat = 'once' | 'daily' | 'interval';

export interface DiaryScheduleItem {
  id: string;
  title: string;
  enabled: boolean;
  kind: ScheduleKind;
  url?: string;
  prompt?: string;
  agentId: AIServiceId;
  scheduleType: ScheduleRepeat;
  time: string; // HH:mm
  intervalMinutes?: number;
  nextRunAt?: number;
  lastRunAt?: number;
  lastRunKey?: string;
  lastStatus?: string;
}

export const SCHEDULES_KEY = 'cyber-rabbit-diary-schedules-v1';

const VALID_AGENTS = new Set<AIServiceId>(['gpt', 'gemini', 'claude', 'tosuni', 'antigravity', 'gemini_work']);

export function formatMinuteKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export function normalizeTimeString(raw: string): string {
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(String(raw || '').trim());
  if (!match) return '09:00';
  const h = Math.max(0, Math.min(23, Number(match[1])));
  const m = Math.max(0, Math.min(59, Number(match[2])));
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseSchedules(raw: string | null): DiaryScheduleItem[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list
      .filter((item) => item && typeof item === 'object' && typeof item.id === 'string')
      .map((item) => ({
        id: String(item.id),
        title: String(item.title || '예약 작업').slice(0, 60),
        enabled: item.enabled !== false,
        kind: item.kind === 'open_url' ? 'open_url' : 'ai_prompt',
        url: typeof item.url === 'string' ? item.url : undefined,
        prompt: typeof item.prompt === 'string' ? item.prompt : undefined,
        agentId: VALID_AGENTS.has(item.agentId) ? item.agentId : 'gpt',
        scheduleType: item.scheduleType === 'daily' || item.scheduleType === 'interval' ? item.scheduleType : 'once',
        time: normalizeTimeString(item.time),
        intervalMinutes: Number.isFinite(Number(item.intervalMinutes)) ? Math.max(1, Math.min(1440, Math.round(Number(item.intervalMinutes)))) : undefined,
        nextRunAt: Number.isFinite(Number(item.nextRunAt)) ? Number(item.nextRunAt) : undefined,
        lastRunAt: Number.isFinite(Number(item.lastRunAt)) ? Number(item.lastRunAt) : undefined,
        lastRunKey: typeof item.lastRunKey === 'string' ? item.lastRunKey : undefined,
        lastStatus: typeof item.lastStatus === 'string' ? item.lastStatus : undefined,
      }));
  } catch {
    return [];
  }
}

export function createSchedule(
  input: {
    title: string;
    kind: ScheduleKind;
    url?: string;
    prompt?: string;
    agentId?: AIServiceId;
    scheduleType: ScheduleRepeat;
    time?: string;
    intervalMinutes?: number;
  },
  nowMs = Date.now()
): DiaryScheduleItem {
  const time = normalizeTimeString(input.time || '09:00');
  const intervalMinutes =
    input.scheduleType === 'interval'
      ? Math.max(1, Math.min(1440, Math.round(Number(input.intervalMinutes) || 30)))
      : undefined;
  const nextRunAt =
    input.scheduleType === 'interval'
      ? nowMs + (intervalMinutes || 30) * 60_000
      : undefined;

  return {
    id: `sch-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: String(input.title || '').trim().slice(0, 60) || (input.kind === 'open_url' ? '사이트 열기' : 'AI 예약 실행'),
    enabled: true,
    kind: input.kind,
    url: input.url ? String(input.url).trim() : undefined,
    prompt: input.prompt ? String(input.prompt).trim() : undefined,
    agentId: input.agentId && VALID_AGENTS.has(input.agentId) ? input.agentId : 'gpt',
    scheduleType: input.scheduleType,
    time,
    intervalMinutes,
    nextRunAt,
  };
}

export function getDueSchedules(list: DiaryScheduleItem[], now = new Date()): DiaryScheduleItem[] {
  const nowMs = now.getTime();
  const minuteKey = formatMinuteKey(now);
  const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  return list.filter((item) => {
    if (!item.enabled) return false;
    if (item.scheduleType === 'interval') {
      const target = item.nextRunAt ?? (item.lastRunAt ? item.lastRunAt + (item.intervalMinutes || 30) * 60_000 : nowMs + 60_000);
      return nowMs >= target;
    }
    if (item.lastRunKey === minuteKey) return false;
    return item.time === currentHHMM;
  });
}

export function markScheduleRan(
  list: DiaryScheduleItem[],
  id: string,
  now = new Date(),
  status = '완료'
): DiaryScheduleItem[] {
  const nowMs = now.getTime();
  const minuteKey = formatMinuteKey(now);
  return list.map((item) => {
    if (item.id !== id) return item;
    if (item.scheduleType === 'once') {
      return { ...item, enabled: false, lastRunAt: nowMs, lastRunKey: minuteKey, lastStatus: status };
    }
    if (item.scheduleType === 'interval') {
      const step = (item.intervalMinutes || 30) * 60_000;
      return { ...item, lastRunAt: nowMs, lastRunKey: minuteKey, nextRunAt: nowMs + step, lastStatus: status };
    }
    return { ...item, lastRunAt: nowMs, lastRunKey: minuteKey, lastStatus: status };
  });
}
