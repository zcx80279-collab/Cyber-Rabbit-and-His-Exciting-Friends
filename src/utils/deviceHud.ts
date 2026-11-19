export type BatterySeverity = 'charging' | 'normal' | 'low' | 'critical' | 'unavailable';

export interface BatteryManagerLike extends EventTarget {
  readonly charging: boolean;
  readonly chargingTime: number;
  readonly dischargingTime: number;
  readonly level: number;
}

export interface BatteryHudState {
  supported: boolean;
  percent: number | null;
  charging: boolean;
  chargingTimeSec: number | null;
  dischargingTimeSec: number | null;
  severity: BatterySeverity;
  statusLabel: string;
}

export type NetworkQuality = 'offline' | 'weak' | 'fair' | 'good' | 'excellent' | 'online';

export interface NetworkConnectionLike extends EventTarget {
  readonly effectiveType?: string;
  readonly type?: string;
  readonly downlink?: number;
  readonly rtt?: number;
  readonly saveData?: boolean;
}

export interface NetworkHudState {
  online: boolean;
  apiSupported: boolean;
  bars: 0 | 1 | 2 | 3 | 4;
  quality: NetworkQuality;
  qualityLabel: string;
  shortTag: string;
  connectionTypeLabel: string;
  effectiveType: string | null;
  downlinkMbps: number | null;
  rttMs: number | null;
  saveData: boolean;
}

interface NavigatorWithDeviceApis extends Navigator {
  getBattery?: () => Promise<BatteryManagerLike>;
  connection?: NetworkConnectionLike;
  mozConnection?: NetworkConnectionLike;
  webkitConnection?: NetworkConnectionLike;
}

export function getBatteryApi(): (() => Promise<BatteryManagerLike>) | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as NavigatorWithDeviceApis;
  return typeof nav.getBattery === 'function' ? nav.getBattery.bind(nav) : null;
}

export function getNetworkConnection(): NetworkConnectionLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as NavigatorWithDeviceApis;
  return nav.connection ?? nav.mozConnection ?? nav.webkitConnection ?? null;
}

export function sanitizeFiniteSeconds(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

export function formatBatteryDuration(seconds: number | null): string | null {
  if (seconds === null || seconds <= 0) return null;
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 1) return '1분 미만';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) return `${minutes}분`;
  if (minutes === 0) return `${hours}시간`;
  return `${hours}시간 ${minutes}분`;
}

export function normalizeBatterySnapshot(input: {
  supported: boolean;
  level?: number;
  charging?: boolean;
  chargingTime?: number;
  dischargingTime?: number;
}): BatteryHudState {
  if (!input.supported || typeof input.level !== 'number' || !Number.isFinite(input.level)) {
    return {
      supported: false,
      percent: null,
      charging: false,
      chargingTimeSec: null,
      dischargingTimeSec: null,
      severity: 'unavailable',
      statusLabel: '배터리 정보 미지원',
    };
  }

  const clampedLevel = Math.max(0, Math.min(1, input.level));
  const percent = Math.round(clampedLevel * 100);
  const charging = Boolean(input.charging);
  const chargingTimeSec = sanitizeFiniteSeconds(input.chargingTime);
  const dischargingTimeSec = sanitizeFiniteSeconds(input.dischargingTime);

  let severity: BatterySeverity = 'normal';
  let statusLabel = '배터리 사용 중';

  if (charging) {
    severity = 'charging';
    statusLabel = percent >= 100 ? '완충됨 (전원 연결)' : '충전 중';
  } else if (percent <= 10) {
    severity = 'critical';
    statusLabel = '배터리 매우 부족';
  } else if (percent <= 20) {
    severity = 'low';
    statusLabel = '배터리 부족';
  } else if (percent >= 100) {
    statusLabel = '완충됨';
  }

  return {
    supported: true,
    percent,
    charging,
    chargingTimeSec,
    dischargingTimeSec,
    severity,
    statusLabel,
  };
}

function resolveConnectionTypeLabel(type: string | undefined, effectiveType: string | null): string {
  switch (type) {
    case 'wifi':
      return 'Wi-Fi';
    case 'ethernet':
      return '유선 LAN';
    case 'cellular':
      return effectiveType ? `모바일 (${effectiveType.toUpperCase()})` : '모바일 데이터';
    case 'bluetooth':
      return '블루투스';
    case 'none':
      return '연결 없음';
    default:
      if (effectiveType) return effectiveType.toUpperCase();
      return '네트워크 연결됨';
  }
}

function resolveShortTag(type: string | undefined, effectiveType: string | null, online: boolean): string {
  if (!online || type === 'none') return 'OFF';
  if (type === 'wifi') return 'Wi-Fi';
  if (type === 'ethernet') return 'LAN';
  if (type === 'cellular') {
    if (effectiveType === 'slow-2g') return '2G';
    if (effectiveType) return effectiveType.toUpperCase();
    return 'LTE';
  }
  if (effectiveType === 'slow-2g') return '2G';
  if (effectiveType) return effectiveType.toUpperCase();
  return 'NET';
}

export function computeNetworkHudState(
  online: boolean,
  connection: Pick<NetworkConnectionLike, 'effectiveType' | 'type' | 'downlink' | 'rtt' | 'saveData'> | null
): NetworkHudState {
  const type = typeof connection?.type === 'string' ? connection.type.toLowerCase() : undefined;
  const effectiveType =
    typeof connection?.effectiveType === 'string' && connection.effectiveType.trim()
      ? connection.effectiveType.trim().toLowerCase()
      : null;
  const downlinkMbps =
    typeof connection?.downlink === 'number' && Number.isFinite(connection.downlink) && connection.downlink >= 0
      ? Number(connection.downlink.toFixed(1))
      : null;
  const rttMs =
    typeof connection?.rtt === 'number' && Number.isFinite(connection.rtt) && connection.rtt >= 0
      ? Math.round(connection.rtt)
      : null;
  const saveData = Boolean(connection?.saveData);
  const apiSupported = Boolean(connection && (effectiveType || type || downlinkMbps !== null || rttMs !== null));

  if (!online || type === 'none') {
    return {
      online: false,
      apiSupported,
      bars: 0,
      quality: 'offline',
      qualityLabel: '오프라인',
      shortTag: 'OFF',
      connectionTypeLabel: '연결 없음',
      effectiveType,
      downlinkMbps: 0,
      rttMs,
      saveData,
    };
  }

  if (!apiSupported) {
    return {
      online: true,
      apiSupported: false,
      bars: 3,
      quality: 'online',
      qualityLabel: '온라인',
      shortTag: 'NET',
      connectionTypeLabel: '네트워크 연결됨',
      effectiveType: null,
      downlinkMbps: null,
      rttMs: null,
      saveData: false,
    };
  }

  let bars: 1 | 2 | 3 | 4 = 3;
  if (type === 'ethernet') {
    bars = rttMs !== null && rttMs > 250 ? 3 : 4;
  } else if (effectiveType === 'slow-2g') {
    bars = 1;
  } else if (effectiveType === '2g') {
    bars = downlinkMbps !== null && downlinkMbps >= 0.4 && (rttMs === null || rttMs < 600) ? 2 : 1;
  } else if (effectiveType === '3g') {
    if ((downlinkMbps !== null && downlinkMbps < 0.5) || (rttMs !== null && rttMs >= 650)) {
      bars = 1;
    } else if ((downlinkMbps !== null && downlinkMbps >= 2) && (rttMs === null || rttMs <= 220)) {
      bars = 3;
    } else {
      bars = 2;
    }
  } else if (effectiveType === '4g') {
    if ((downlinkMbps !== null && downlinkMbps < 0.5) || (rttMs !== null && rttMs >= 800)) {
      bars = 1;
    } else if ((downlinkMbps !== null && downlinkMbps < 2) || (rttMs !== null && rttMs > 300)) {
      bars = 2;
    } else if ((downlinkMbps !== null && downlinkMbps < 5) || (rttMs !== null && rttMs > 120)) {
      bars = 3;
    } else {
      bars = 4;
    }
  } else if (downlinkMbps !== null || rttMs !== null) {
    if ((downlinkMbps !== null && downlinkMbps < 0.5) || (rttMs !== null && rttMs >= 800)) {
      bars = 1;
    } else if ((downlinkMbps !== null && downlinkMbps < 2) || (rttMs !== null && rttMs > 300)) {
      bars = 2;
    } else if ((downlinkMbps !== null && downlinkMbps < 5) || (rttMs !== null && rttMs > 120)) {
      bars = 3;
    } else {
      bars = 4;
    }
  }

  const qualityMap: Record<1 | 2 | 3 | 4, { quality: NetworkQuality; label: string }> = {
    4: { quality: 'excellent', label: '매우 강함' },
    3: { quality: 'good', label: '양호' },
    2: { quality: 'fair', label: '보통' },
    1: { quality: 'weak', label: '약함' },
  };

  return {
    online: true,
    apiSupported: true,
    bars,
    quality: qualityMap[bars].quality,
    qualityLabel: qualityMap[bars].label,
    shortTag: resolveShortTag(type, effectiveType, true),
    connectionTypeLabel: resolveConnectionTypeLabel(type, effectiveType),
    effectiveType,
    downlinkMbps,
    rttMs,
    saveData,
  };
}
