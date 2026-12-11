import React, { useEffect, useRef, useState } from 'react';
import { createDefaultFolderWindowState, useWindowManager } from '../context/WindowManagerContext';
import { useDraggableWindow } from '../hooks/useDraggableWindow';
import { useResizableWindow } from '../hooks/useResizableWindow';
import { CyberFrameOrnaments, CyberWindowControls } from './CyberWindowFrame';
import { OSIcon } from './OSIconV4';
import {
  ALARM_CHANGED_EVENT,
  Alarm,
  AlarmRepeat,
  createAlarm,
  describeRepeat,
  loadAlarms,
  saveAlarms,
} from '../utils/alarmStorage';

const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];

const STYLES = `
.alarm-window {
  position: fixed; pointer-events: auto; display: flex; flex-direction: column;
  min-width: min(420px, calc(100vw - 12px)); min-height: 320px;
  max-width: calc(100vw - 12px); max-height: calc(100dvh - 64px);
  border: 1px solid #cb7efa; border-radius: 10px;
  background: radial-gradient(circle at 88% 12%, rgba(217,70,239,.14), transparent 36%), #12082b;
  color: #f8e9ff; overflow: hidden;
}
.al-titlebar { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 10px;
  border-bottom:1px solid rgba(203,126,250,.28); background:rgba(18,8,43,.92); cursor:grab; user-select:none; }
.al-title { display:flex; align-items:center; gap:8px; font-weight:700; }
.al-body { padding:12px; overflow:auto; display:flex; flex-direction:column; gap:12px; }
.al-form { display:flex; flex-wrap:wrap; gap:8px; align-items:center; padding:10px; border:1px solid rgba(203,126,250,.3); border-radius:8px; }
.al-form input[type=time], .al-form input[type=text], .al-form select {
  background:#1d0f40; color:#f8e9ff; border:1px solid rgba(203,126,250,.5); border-radius:6px; padding:4px 6px; }
.al-form input[type=text] { flex:1; min-width:120px; }
.al-days { display:flex; gap:4px; }
.al-day { border:1px solid rgba(203,126,250,.5); background:transparent; color:inherit; border-radius:6px; padding:2px 6px; cursor:pointer; }
.al-day.is-on { background:#cb7efa; color:#12082b; }
.al-btn { border:1px solid rgba(203,126,250,.6); background:rgba(203,126,250,.15); color:inherit; border-radius:6px; padding:4px 10px; cursor:pointer; }
.al-btn:hover { background:rgba(203,126,250,.3); }
.al-list { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:6px; }
.al-item { display:flex; align-items:center; gap:10px; padding:6px 8px; border:1px solid rgba(203,126,250,.25); border-radius:8px; }
.al-item.is-off { opacity:.5; }
.al-time { font-size:18px; font-weight:700; color:#00f3ff; }
.al-meta { flex:1; }
.al-empty { opacity:.7; text-align:center; padding:12px; }
`;

export const AlarmWindow: React.FC = () => {
  const { windows, closeWindow, bringToFront, getZIndex } = useWindowManager();
  const ref = useRef<HTMLElement>(null);
  const state = windows.alarm || createDefaultFolderWindowState('alarm', '알람');
  const drag = useDraggableWindow('alarm', ref);
  useResizableWindow('alarm', ref, { width: 420, height: 320 });

  const [alarms, setAlarms] = useState<Alarm[]>(() => loadAlarms());
  const [time, setTime] = useState('07:00');
  const [label, setLabel] = useState('');
  const [repeat, setRepeat] = useState<AlarmRepeat>('once');
  const [days, setDays] = useState<number[]>([]);

  useEffect(() => {
    const reload = () => setAlarms(loadAlarms());
    window.addEventListener(ALARM_CHANGED_EVENT, reload);
    return () => window.removeEventListener(ALARM_CHANGED_EVENT, reload);
  }, []);

  const commit = (next: Alarm[]) => {
    setAlarms(next);
    saveAlarms(next);
  };

  const add = () => {
    if (repeat === 'custom' && days.length === 0) return;
    commit([...alarms, createAlarm({ time, label: label.trim() || '알람', repeat, days })]);
    setLabel('');
  };

  const sorted = [...alarms].sort((a, b) => a.time.localeCompare(b.time));

  return (
    <section
      ref={ref}
      data-window-id="alarm"
      role="dialog"
      aria-label="알람"
      onPointerDownCapture={() => bringToFront('alarm')}
      className="alarm-window"
      style={{
        ...drag.windowStyle,
        left: state.position.x,
        top: state.position.y,
        width: state.size.width,
        height: state.size.height,
        zIndex: getZIndex('alarm'),
      }}
    >
      <style>{STYLES}</style>
      <CyberFrameOrnaments kind="archive" />
      <header {...drag.titleBarProps} className={`al-titlebar ${drag.titleBarProps.className || ''}`.trim()}>
        <div className="al-title">
          <OSIcon kind="diary" />
          <span>알람</span>
        </div>
        <div onPointerDown={(e) => e.stopPropagation()}>
          <CyberWindowControls windowId="alarm" windowLabel="알람" onClose={() => closeWindow('alarm')} />
        </div>
      </header>

      <div className="al-body">
        <div className="al-form">
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="시간" />
          <input type="text" value={label} maxLength={40} placeholder="알람 이름" onChange={(e) => setLabel(e.target.value)} />
          <select value={repeat} onChange={(e) => setRepeat(e.target.value as AlarmRepeat)} aria-label="반복">
            <option value="once">한 번</option>
            <option value="daily">매일</option>
            <option value="weekdays">평일</option>
            <option value="custom">요일 선택</option>
          </select>
          {repeat === 'custom' && (
            <div className="al-days">
              {DAY_NAMES.map((n, d) => (
                <button
                  key={d}
                  type="button"
                  className={`al-day ${days.includes(d) ? 'is-on' : ''}`}
                  onClick={() => setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]))}
                >
                  {n}
                </button>
              ))}
            </div>
          )}
          <button type="button" className="al-btn" onClick={add}>추가</button>
        </div>

        {sorted.length === 0 ? (
          <div className="al-empty">알람이 없습니다. 위에서 추가해 보세요.</div>
        ) : (
          <ul className="al-list">
            {sorted.map((a) => (
              <li key={a.id} className={`al-item ${a.enabled ? '' : 'is-off'}`}>
                <input
                  type="checkbox"
                  checked={a.enabled}
                  aria-label={`${a.label} 켜기/끄기`}
                  onChange={() => commit(alarms.map((x) => (x.id === a.id ? { ...x, enabled: !x.enabled, snoozedUntil: undefined } : x)))}
                />
                <span className="al-time">{a.time}</span>
                <span className="al-meta">{a.label} · {describeRepeat(a)}</span>
                <button type="button" className="al-btn" onClick={() => commit(alarms.filter((x) => x.id !== a.id))}>삭제</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};
