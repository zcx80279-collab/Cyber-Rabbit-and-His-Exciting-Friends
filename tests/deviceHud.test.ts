import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNetworkHudState,
  formatBatteryDuration,
  normalizeBatterySnapshot,
} from '../src/utils/deviceHud.ts';

test('normalizeBatterySnapshot handles charging, normal, low, critical, and unsupported states', () => {
  const unsupported = normalizeBatterySnapshot({ supported: false });
  assert.equal(unsupported.supported, false);
  assert.equal(unsupported.percent, null);
  assert.equal(unsupported.severity, 'unavailable');

  const charging = normalizeBatterySnapshot({
    supported: true,
    level: 0.64,
    charging: true,
    chargingTime: 2700,
    dischargingTime: Infinity,
  });
  assert.equal(charging.percent, 64);
  assert.equal(charging.severity, 'charging');
  assert.equal(charging.chargingTimeSec, 2700);
  assert.equal(charging.dischargingTimeSec, null);

  const low = normalizeBatterySnapshot({ supported: true, level: 0.18, charging: false });
  assert.equal(low.percent, 18);
  assert.equal(low.severity, 'low');

  const critical = normalizeBatterySnapshot({ supported: true, level: 0.08, charging: false });
  assert.equal(critical.percent, 8);
  assert.equal(critical.severity, 'critical');
});

test('formatBatteryDuration renders clean Korean durations and omits invalid values', () => {
  assert.equal(formatBatteryDuration(null), null);
  assert.equal(formatBatteryDuration(0), null);
  assert.equal(formatBatteryDuration(20), '1분 미만');
  assert.equal(formatBatteryDuration(2700), '45분');
  assert.equal(formatBatteryDuration(3600), '1시간');
  assert.equal(formatBatteryDuration(5400), '1시간 30분');
});

test('computeNetworkHudState scores offline, Wi-Fi/4G, degraded 4G, 3G, 2G, and fallback browsers accurately', () => {
  const offline = computeNetworkHudState(false, { effectiveType: '4g', type: 'wifi', downlink: 10, rtt: 50 });
  assert.equal(offline.online, false);
  assert.equal(offline.bars, 0);
  assert.equal(offline.shortTag, 'OFF');
  assert.equal(offline.quality, 'offline');

  const strongWifi = computeNetworkHudState(true, { effectiveType: '4g', type: 'wifi', downlink: 10, rtt: 50 });
  assert.equal(strongWifi.bars, 4);
  assert.equal(strongWifi.shortTag, 'Wi-Fi');
  assert.equal(strongWifi.quality, 'excellent');

  const degraded4g = computeNetworkHudState(true, { effectiveType: '4g', type: 'cellular', downlink: 3.2, rtt: 180 });
  assert.equal(degraded4g.bars, 3);
  assert.equal(degraded4g.shortTag, '4G');
  assert.equal(degraded4g.quality, 'good');

  const medium3g = computeNetworkHudState(true, { effectiveType: '3g', type: 'cellular', downlink: 1.1, rtt: 320 });
  assert.equal(medium3g.bars, 2);
  assert.equal(medium3g.shortTag, '3G');
  assert.equal(medium3g.quality, 'fair');

  const slow2g = computeNetworkHudState(true, { effectiveType: 'slow-2g', type: 'cellular', downlink: 0.1, rtt: 1400 });
  assert.equal(slow2g.bars, 1);
  assert.equal(slow2g.shortTag, '2G');
  assert.equal(slow2g.quality, 'weak');

  const fallbackOnline = computeNetworkHudState(true, null);
  assert.equal(fallbackOnline.online, true);
  assert.equal(fallbackOnline.apiSupported, false);
  assert.equal(fallbackOnline.bars, 3);
  assert.equal(fallbackOnline.shortTag, 'NET');
});
