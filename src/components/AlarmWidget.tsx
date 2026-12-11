import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useWindowManager } from '../context/WindowManagerContext';
import {
  ALARM_CHANGED_EVENT,
  ALARM_STORAGE_KEY,
  Alarm,
  describeRepeat,
  formatRemaining,
  getDueAlarms,
  getDesktopAlarmBridge,
  getNextAlarm,
  loadAlarms,
  markFired,
  sanitizeAlarms,
  saveAlarms,
  snoozeAlarm,
} from '../utils/alarmStorage';
import { playNotificationSound } from '../utils/cyberSoundManager';

const POS_KEY = 'omnis_alarm_widget_pos_v1';
const MAX_RING_MS = 2 * 60_000;

const WIDGET_STYLES = `
.alarm-widget {
  position: fixed;
  width: 210px;
  padding: 8px 10px;
  border: 1px solid #cb7efa;
  border-radius: 10px;
  background: rgba(18, 8, 43, 0.92);
  color: #f8e9ff;
  font-size: 12px;
  box-shadow: 0 4px 18px rgba(0, 0, 0, 0.45);
  user-select: none;
  touch-action: none;
}
.alarm-widget.is-ringing {
  border-color: #ff5fa2;
  animation: alarm-widget-blink 0.8s steps(2, end) infinite;
}
@keyframes alarm-widget-blink {
  0% { background: rgba(18, 8, 43, 0.92); box-shadow: 0 0 0 0 rgba(255, 95, 162, 0.0); }
  100% { background: rgba(120, 20, 80, 0.95); box-shadow: 0 0 16px 3px rgba(255, 95, 162, 0.7); }
}
.alarm-widget-head { display: flex; align-items: center; justify-content: space-between; cursor: grab; }
.alarm-widget-clock { font-size: 20px; font-weight: 700; letter-spacing: 1px; color: #00f3ff; }
.alarm-widget-btn {
  border: 1px solid rgba(203, 126, 250, 0.6);
  background: rgba(203, 126, 250, 0.15);
  color: inherit;
  border-radius: 6px;
  padding: 2px 8px;
  cursor: pointer;
  font-size: 12px;
}
.alarm-widget-btn:hover { background: rgba(203, 126, 250, 0.3); }
.alarm-widget-next { margin-top: 4px; opacity: 0.9; }
.alarm-widget-list { margin: 6px 0 0; padding: 0; list-style: none; max-height: 110px; overflow: auto; }
.alarm-widget-list li { display: flex; align-items: center; gap: 6px; padding: 2px 0; }
.alarm-widget-list li.is-off { opacity: 0.45; }
.alarm-widget-ring { margin-top: 6px; display: flex; flex-direction: column; gap: 4px; }
.alarm-widget-ring-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
`;

function loadPos(): { x: number; y: number } {
  try {
    const raw = localStorage.getItem(POS_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (Number.isFinite(p?.x) && Number.isFinite(p?.y)) return { x: p.x, y: p.y };
    }
  } catch {
    /* 기본 위치 사용 */
  }
  return { x: Math.max(8, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 226), y: 64 };
}

const WebAlarmWidget: React.FC = () => {
  const { openWindow } = useWindowManager();
  const [alarms, setAlarms] = useState<Alarm[]>(() => loadAlarms());
  const [now, setNow] = useState(() => new Date());
  const [ringingIds, setRingingIds] = useState<string[]>([]);
  const [pos, setPos] = useState(loadPos);
  const alarmsRef = useRef(alarms);
  const ringStartRef = useRef<number | null>(null);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);

  useEffect(() => {
    alarmsRef.current = alarms;
  }, [alarms]);

  // 다른 곳(편집 창)에서 바뀐 알람 반영
  useEffect(() => {
    const reload = () => setAlarms(loadAlarms());
    const onStorage = (e: StorageEvent) => {
      if (e.key === ALARM_STORAGE_KEY) reload();
    };
    window.addEventListener(ALARM_CHANGED_EVENT, reload);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(ALARM_CHANGED_EVENT, reload);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const update = useCallback((next: Alarm[]) => {
    alarmsRef.current = next;
    setAlarms(next);
    saveAlarms(next);
  }, []);

  // 15초마다 시계 갱신 + 울릴 알람 확인
  useEffect(() => {
    const tick = () => {
      const t = new Date();
      setNow(t);
      const due = getDueAlarms(alarmsRef.current, t);
      if (due.length > 0) {
        const ids = due.map((a) => a.id);
        update(markFired(alarmsRef.current, ids, t));
        setRingingIds((prev) => Array.from(new Set([...prev, ...ids])));
        if (ringStartRef.current === null) ringStartRef.current = Date.now();
      }
    };
    tick();
    const timer = window.setInterval(tick, 15_000);
    return () => window.clearInterval(timer);
  }, [update]);

  // 울리는 동안 소리 반복 (최대 2분)
  useEffect(() => {
    if (ringingIds.length === 0) {
      ringStartRef.current = null;
      return;
    }
    const ring = () => {
      if (ringStartRef.current !== null && Date.now() - ringStartRef.current > MAX_RING_MS) {
        setRingingIds([]);
        return;
      }
      playNotificationSound(3);
    };
    ring();
    const timer = window.setInterval(ring, 2000);
    return () => window.clearInterval(timer);
  }, [ringingIds.length]);

  const stop = (id: string) => setRingingIds((prev) => prev.filter((x) => x !== id));
  const snooze = (id: string) => {
    update(snoozeAlarm(alarmsRef.current, id, new Date()));
    stop(id);
  };
  const toggle = (id: string) =>
    update(alarmsRef.current.map((a) => (a.id === id ? { ...a, enabled: !a.enabled, snoozedUntil: undefined } : a)));

  const onDragStart = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragRef.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onDragMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const x = Math.min(Math.max(0, e.clientX - dragRef.current.dx), window.innerWidth - 80);
    const y = Math.min(Math.max(0, e.clientY - dragRef.current.dy), window.innerHeight - 60);
    setPos({ x, y });
  };
  const onDragEnd = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      localStorage.setItem(POS_KEY, JSON.stringify(pos));
    } catch {
      /* 무시 */
    }
  };

  const next = getNextAlarm(alarms, now);
  const ringing = alarms.filter((a) => ringingIds.includes(a.id));
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  return (
    <aside
      className={`alarm-widget ${ringing.length > 0 ? 'is-ringing' : ''}`}
      style={{ left: pos.x, top: pos.y, zIndex: 45 }}
      aria-label="알람 위젯"
      aria-live="polite"
    >
      <style>{WIDGET_STYLES}</style>
      <div
        className="alarm-widget-head"
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
      >
        <span className="alarm-widget-clock">{clock}</span>
        <button type="button" className="alarm-widget-btn" onClick={() => openWindow('alarm')} title="알람 편집">
          ⏰ 편집
        </button>
      </div>

      {ringing.length > 0 ? (
        <div className="alarm-widget-ring">
          {ringing.map((a) => (
            <div key={a.id} className="alarm-widget-ring-row">
              <strong>{a.label || '알람'}</strong>
              <span>
                <button type="button" className="alarm-widget-btn" onClick={() => snooze(a.id)}>5분 후</button>{' '}
                <button type="button" className="alarm-widget-btn" onClick={() => stop(a.id)}>끄기</button>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="alarm-widget-next">
          {next
            ? `다음: ${next.alarm.label || '알람'} · ${formatRemaining(next.at.getTime() - now.getTime())}`
            : '예정된 알람 없음'}
        </div>
      )}

      {alarms.length > 0 && (
        <ul className="alarm-widget-list">
          {alarms.map((a) => (
            <li key={a.id} className={a.enabled ? '' : 'is-off'}>
              <input type="checkbox" checked={a.enabled} onChange={() => toggle(a.id)} aria-label={`${a.label} 켜기/끄기`} />
              <span>{a.time}</span>
              <span style={{ opacity: 0.7 }}>{a.label} · {describeRepeat(a)}</span>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
};

/**
 * 데스크톱 앱에서는 바탕화면 위젯(별도 창)이 알람을 울린다.
 * 여기서는 OS 화면의 저장값과 데스크톱 쪽 알람을 맞추기만 하고 아무것도 그리지 않는다.
 */
const DesktopAlarmBridge: React.FC = () => {
  const { openWindow } = useWindowManager();

  useEffect(() => {
    const bridge = getDesktopAlarmBridge();
    if (!bridge) return;
    let cancelled = false;
    void bridge
      .get()
      .then(({ exists, alarms }) => {
        if (cancelled) return;
        if (exists) {
          saveAlarms(sanitizeAlarms(alarms), { push: false });
        } else {
          const local = loadAlarms();
          if (local.length > 0) void bridge.sync(local).catch(() => {});
        }
      })
      .catch(() => {});
    const offChanged = bridge.onChanged((list) => saveAlarms(sanitizeAlarms(list), { push: false }));
    const offOpen = bridge.onOpenWindow(() => openWindow('alarm'));
    return () => {
      cancelled = true;
      offChanged();
      offOpen();
    };
  }, [openWindow]);

  return null;
};

export const AlarmWidget: React.FC = () => (getDesktopAlarmBridge() ? <DesktopAlarmBridge /> : <WebAlarmWidget />);
