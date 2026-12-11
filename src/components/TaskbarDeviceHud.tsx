import React, { memo, useEffect, useState } from 'react';
import { Zap } from 'lucide-react';
import {
  BatteryHudState,
  BatteryManagerLike,
  NetworkHudState,
  computeNetworkHudState,
  formatBatteryDuration,
  getBatteryApi,
  getNetworkConnection,
  normalizeBatterySnapshot,
} from '../utils/deviceHud';

export interface DeviceHudSnapshot {
  battery: BatteryHudState;
  network: NetworkHudState;
}

export function useDeviceHud(): DeviceHudSnapshot {
  const [battery, setBattery] = useState<BatteryHudState>(() =>
    normalizeBatterySnapshot({ supported: false })
  );
  const [network, setNetwork] = useState<NetworkHudState>(() =>
    computeNetworkHudState(
      typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
      getNetworkConnection()
    )
  );

  useEffect(() => {
    let active = true;
    let batteryManager: BatteryManagerLike | null = null;

    const syncBattery = (mgr: BatteryManagerLike) => {
      if (!active) return;
      setBattery(
        normalizeBatterySnapshot({
          supported: true,
          level: mgr.level,
          charging: mgr.charging,
          chargingTime: mgr.chargingTime,
          dischargingTime: mgr.dischargingTime,
        })
      );
    };

    const handleBatteryChange = () => {
      if (batteryManager) syncBattery(batteryManager);
    };

    const batteryApi = getBatteryApi();
    if (batteryApi) {
      void batteryApi()
        .then((mgr) => {
          if (!active) return;
          batteryManager = mgr;
          syncBattery(mgr);
          mgr.addEventListener('levelchange', handleBatteryChange);
          mgr.addEventListener('chargingchange', handleBatteryChange);
          mgr.addEventListener('chargingtimechange', handleBatteryChange);
          mgr.addEventListener('dischargingtimechange', handleBatteryChange);
        })
        .catch(() => {
          if (!active) return;
          setBattery(normalizeBatterySnapshot({ supported: false }));
        });
    }

    const syncNetwork = () => {
      if (!active) return;
      const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
      setNetwork(computeNetworkHudState(online, getNetworkConnection()));
    };

    syncNetwork();
    window.addEventListener('online', syncNetwork);
    window.addEventListener('offline', syncNetwork);

    const connection = getNetworkConnection();
    connection?.addEventListener?.('change', syncNetwork);

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      syncNetwork();
      if (batteryManager) syncBattery(batteryManager);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      window.removeEventListener('online', syncNetwork);
      window.removeEventListener('offline', syncNetwork);
      connection?.removeEventListener?.('change', syncNetwork);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (batteryManager) {
        batteryManager.removeEventListener('levelchange', handleBatteryChange);
        batteryManager.removeEventListener('chargingchange', handleBatteryChange);
        batteryManager.removeEventListener('chargingtimechange', handleBatteryChange);
        batteryManager.removeEventListener('dischargingtimechange', handleBatteryChange);
      }
    };
  }, []);

  return { battery, network };
}

function NetworkSignalBars({ bars, online }: { bars: 0 | 1 | 2 | 3 | 4; online: boolean }) {
  const heights = [4, 7, 10, 13];
  return (
    <svg
      className="tray-hud-signal-svg"
      viewBox="0 0 18 14"
      fill="none"
      aria-hidden="true"
    >
      {heights.map((height, index) => {
        const active = online && bars >= index + 1;
        return (
          <rect
            key={height}
            x={1 + index * 4.2}
            y={14 - height}
            width="2.8"
            height={height}
            rx="0.7"
            className={active ? 'tray-hud-bar-active' : 'tray-hud-bar-dim'}
          />
        );
      })}
      {!online && (
        <path
          d="M2 12L16 2"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

function BatteryGauge({ battery }: { battery: BatteryHudState }) {
  const fillRatio = battery.supported && battery.percent !== null ? Math.max(0, Math.min(1, battery.percent / 100)) : 0;
  const fillWidth = Math.max(battery.supported && (battery.percent ?? 0) > 0 ? 1.5 : 0, fillRatio * 13);

  return (
    <svg
      className="tray-hud-battery-svg"
      viewBox="0 0 22 12"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="0.9"
        y="1.2"
        width="17.2"
        height="9.6"
        rx="1.8"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <rect x="19" y="3.8" width="2" height="4.4" rx="0.8" fill="currentColor" opacity="0.8" />
      {battery.supported ? (
        <rect
          x="3"
          y="3.1"
          width={fillWidth}
          height="5.8"
          rx="0.8"
          className="tray-hud-battery-fill"
        />
      ) : (
        <path
          d="M6.5 6H12.5"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
          opacity="0.65"
        />
      )}
      {battery.charging && (
        <path
          d="M10.4 2.1L7.3 6.3H9.8L8.8 9.9L12.1 5.6H9.6L10.4 2.1Z"
          className="tray-hud-battery-bolt"
        />
      )}
    </svg>
  );
}

interface TaskbarDeviceHudTriggerProps {
  hud: DeviceHudSnapshot;
  open: boolean;
  onToggle: () => void;
}

export const TaskbarDeviceHudTrigger = memo(function TaskbarDeviceHudTrigger({
  hud,
  open,
  onToggle,
}: TaskbarDeviceHudTriggerProps) {
  const { battery, network } = hud;
  const batteryText = battery.supported && battery.percent !== null ? `${battery.percent}%` : '--%';
  const batteryTitle = battery.supported
    ? `배터리 ${batteryText} (${battery.statusLabel})`
    : '배터리 정보 미지원';
  const networkTitle = network.online
    ? `네트워크 ${network.connectionTypeLabel} · 신호 ${network.qualityLabel}${network.downlinkMbps !== null ? ` · ${network.downlinkMbps} Mbps` : ''}`
    : '네트워크 오프라인';

  return (
    <button
      type="button"
      className="tray-device-hud"
      data-hud-open={open ? 'true' : 'false'}
      data-network-quality={network.quality}
      data-battery-severity={battery.severity}
      aria-expanded={open}
      aria-label={`${networkTitle}, ${batteryTitle}. 상세 정보 보기`}
      title={`${networkTitle} | ${batteryTitle}`}
      onClick={onToggle}
    >
      <span className="tray-hud-metric tray-hud-network" data-quality={network.quality}>
        <NetworkSignalBars bars={network.bars} online={network.online} />
        <span className="tray-hud-net-tag">{network.shortTag}</span>
      </span>
      <span className="tray-hud-sep" aria-hidden="true" />
      <span className="tray-hud-metric tray-hud-battery" data-severity={battery.severity}>
        <BatteryGauge battery={battery} />
        <span className="tray-hud-bat-value">{batteryText}</span>
      </span>
    </button>
  );
});

interface TaskbarDeviceHudPopoverProps {
  hud: DeviceHudSnapshot;
  popoverRef: React.RefObject<HTMLDivElement | null>;
  isPowerSaving?: boolean;
  onTogglePowerSaving?: () => void;
}

export const TaskbarDeviceHudPopover = memo(function TaskbarDeviceHudPopover({
  hud,
  popoverRef,
  isPowerSaving = false,
  onTogglePowerSaving,
}: TaskbarDeviceHudPopoverProps) {
  const { battery, network } = hud;
  const remainingDuration = battery.charging
    ? formatBatteryDuration(battery.chargingTimeSec)
    : formatBatteryDuration(battery.dischargingTimeSec);

  return (
    <div
      ref={popoverRef}
      className="tray-hud-popover"
      role="dialog"
      data-os-popover-open="true"
      aria-label="기기 배터리 및 네트워크 실시간 상태"
    >
      <div className="tray-hud-popover-section">
        <div className="tray-hud-popover-head">
          <span className="tray-hud-popover-title">네트워크 연결</span>
          <span className="tray-hud-popover-state" data-quality={network.quality}>
            {network.online ? `${network.qualityLabel} (${network.bars}/4)` : '오프라인'}
          </span>
        </div>
        <dl className="tray-hud-popover-grid">
          <div>
            <dt>유형</dt>
            <dd>{network.connectionTypeLabel}</dd>
          </div>
          <div>
            <dt>속도</dt>
            <dd>{network.downlinkMbps !== null ? `${network.downlinkMbps} Mbps` : '측정 미지원'}</dd>
          </div>
          <div>
            <dt>지연</dt>
            <dd>{network.rttMs !== null ? `${network.rttMs} ms` : '측정 미지원'}</dd>
          </div>
          {network.saveData && (
            <div>
              <dt>절약</dt>
              <dd>데이터 절약 켜짐</dd>
            </div>
          )}
        </dl>
      </div>

      <div className="tray-hud-popover-divider" aria-hidden="true" />

      <div className="tray-hud-popover-section">
        <div className="tray-hud-popover-head">
          <span className="tray-hud-popover-title">기기 배터리</span>
          <span className="tray-hud-popover-state" data-severity={battery.severity}>
            {battery.supported && battery.percent !== null ? `${battery.percent}%` : '미지원'}
          </span>
        </div>
        <dl className="tray-hud-popover-grid">
          <div>
            <dt>상태</dt>
            <dd>{battery.statusLabel}</dd>
          </div>
          {battery.supported && remainingDuration && (
            <div>
              <dt>{battery.charging ? '완충 예상' : '잔여 예상'}</dt>
              <dd>{remainingDuration}</dd>
            </div>
          )}
        </dl>
      </div>

      <div className="tray-hud-popover-divider" aria-hidden="true" />

      <div className="tray-hud-popover-section">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Zap className={`w-4 h-4 shrink-0 ${isPowerSaving ? 'text-amber-400 animate-pulse' : 'text-purple-300'}`} />
            <div className="min-w-0">
              <div className="text-xs font-bold text-white">절전 모드 전환</div>
              <div className="text-[10px] text-slate-400 truncate">
                {isPowerSaving ? '애니메이션·밝기·사운드 최소화 켜짐' : '일반 성능 모드'}
              </div>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={isPowerSaving}
            onClick={onTogglePowerSaving}
            className={`px-2.5 py-1 rounded border text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer shrink-0 ${
              isPowerSaving
                ? 'border-amber-400 bg-amber-500/25 text-amber-100 hover:bg-amber-500/40'
                : 'border-purple-400/40 bg-purple-600/20 text-purple-200 hover:bg-purple-600/35'
            }`}
          >
            {isPowerSaving ? '절전 해제' : '절전 모드 켜기'}
          </button>
        </div>
      </div>
    </div>
  );
});
