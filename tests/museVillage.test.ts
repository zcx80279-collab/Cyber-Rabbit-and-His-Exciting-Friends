import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CHARACTER_POSE_MAP,
  MUSE_ALERT_SPOT,
  MUSE_REST_SPOT,
  MUSE_STROLL_SPOTS,
  getIllustrationPoseUrl,
  resolvePoseKind,
  targetFor,
  type OfficeCharacterId,
} from '../src/modules/controlCenter/components/VillageSprite.tsx';
import { resolveMuseAlert } from '../src/modules/controlCenter/components/museNotifications.ts';
import {
  CHARACTER_PLACE_POSES,
  MAX_CONCURRENT_MOVING,
  getAvailablePlacesForCharacter,
  getPlacePoseUrl,
  type PlaceId,
} from '../src/modules/controlCenter/components/placeMotion.ts';

test('2차 장소 모션 포즈 에셋이 모두 존재하고 WEBP 형식이다', () => {
  const chars = Object.keys(CHARACTER_PLACE_POSES) as OfficeCharacterId[];
  for (const id of chars) {
    const places = Object.keys(CHARACTER_PLACE_POSES[id]) as PlaceId[];
    for (const placeId of places) {
      const url = getPlacePoseUrl(id, placeId);
      assert.ok(url, `Missing place URL for ${id}/${placeId}`);
      const filePath = path.join('public', url);
      assert.ok(fs.existsSync(filePath), `Missing place asset: ${filePath}`);
      const buf = fs.readFileSync(filePath);
      assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF');
      assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP');
    }
  }
});

test('맞는 포즈가 없는 장소는 제외되고 예약된 장소는 중복 선택되지 않는다', () => {
  assert.equal(MAX_CONCURRENT_MOVING, 2);
  assert.equal(getPlacePoseUrl('tosuni', 'plant'), null);
  assert.equal(getPlacePoseUrl('antigravity', 'sofa'), null);
  assert.equal(getPlacePoseUrl('gpt', 'mailbox'), null);

  const tosuniPlaces = getAvailablePlacesForCharacter('tosuni', new Set());
  assert.deepEqual(tosuniPlaces.sort(), ['board', 'sofa']);

  const occupied = new Set<PlaceId>(['board']);
  assert.deepEqual(getAvailablePlacesForCharacter('tosuni', occupied), ['sofa']);
  assert.deepEqual(getAvailablePlacesForCharacter('antigravity', occupied), []);
});

test('일러스트 상태 포즈 에셋이 모두 존재하고 WEBP 형식이다', () => {
  const chars = Object.keys(CHARACTER_POSE_MAP) as OfficeCharacterId[];
  assert.equal(chars.length, 7);
  for (const id of chars) {
    for (const poseKind of ['idle', 'working', 'awaiting_ack', 'error', 'celebrate'] as const) {
      const url = getIllustrationPoseUrl(id, poseKind);
      const filePath = path.join('public', url);
      assert.ok(fs.existsSync(filePath), `Missing illustration asset: ${filePath}`);
      const buf = fs.readFileSync(filePath);
      assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF');
      assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP');
    }
  }
});

test('상태별 포즈 매핑이 지시문 표와 일치한다', () => {
  assert.equal(resolvePoseKind('idle', false), 'idle');
  assert.equal(resolvePoseKind('working', false), 'working');
  assert.equal(resolvePoseKind('awaiting_ack', false), 'awaiting_ack');
  assert.equal(resolvePoseKind('error', false), 'error');
  assert.equal(resolvePoseKind('idle', true), 'celebrate');

  assert.equal(getIllustrationPoseUrl('tosuni', 'working'), '/assets/dev-village/illustrations/tosuni/tosuni-16.webp');
  assert.equal(getIllustrationPoseUrl('gemini_work', 'error'), '/assets/dev-village/illustrations/gemini-work/gemini-work-16.webp');
  assert.equal(getIllustrationPoseUrl('antigravity', 'celebrate'), '/assets/dev-village/illustrations/antigravity/antigravity-24.webp');
  assert.equal(getIllustrationPoseUrl('muse', 'idle'), '/assets/dev-village/illustrations/muse/muse-16.webp');
  assert.equal(getIllustrationPoseUrl('gpt', 'awaiting_ack'), '/assets/dev-village/illustrations/gpt/gpt-15.webp');
});

test('기존 6명 캐릭터의 자리·모드 동작이 그대로 유지된다', () => {
  const existingIds = ['tosuni', 'gemini', 'claude', 'antigravity', 'gemini_work', 'gpt'] as const;
  for (const id of existingIds) {
    const work = targetFor(id, 'working');
    assert.equal(work.mode, 'typing');
    assert.ok(work.spot, `${id} desk spot missing`);

    const rest = targetFor(id, 'idle');
    assert.equal(rest.mode, 'read');
    assert.ok(rest.spot, `${id} rest spot missing`);

    const ack = targetFor(id, 'awaiting_ack');
    assert.equal(ack.mode, 'alert');
    assert.equal(ack.spot, null);
  }
});

test('Muse는 평소 휴식/산책 자리에서 독서하고 알림 시에만 앞으로 나오며 기존 자리와 겹치지 않는다', () => {
  const idle = targetFor('muse', 'idle', 0, false);
  assert.equal(idle.mode, 'read');
  assert.deepEqual(idle.spot, MUSE_REST_SPOT);

  const alert = targetFor('muse', 'awaiting_ack');
  assert.equal(alert.mode, 'alert');
  assert.deepEqual(alert.spot, MUSE_ALERT_SPOT);

  const existingSpots = [
    ...(['tosuni', 'gemini', 'claude', 'antigravity', 'gemini_work', 'gpt'] as const).map(
      (id) => targetFor(id, 'working').spot!
    ),
    ...(['tosuni', 'gemini', 'claude', 'antigravity', 'gemini_work', 'gpt'] as const).map(
      (id) => targetFor(id, 'idle').spot!
    ),
  ];

  for (const museSpot of [...MUSE_STROLL_SPOTS, MUSE_ALERT_SPOT]) {
    for (const other of existingSpots) {
      const dist = Math.hypot(museSpot.x - other.x, museSpot.y - other.y);
      assert.ok(dist >= 4, `Muse spot (${museSpot.x},${museSpot.y}) too close to (${other.x},${other.y})`);
    }
  }
});

test('Muse 알림 상태 계산 및 중복 알림 방지 동작을 검증한다', () => {
  const quiet = resolveMuseAlert({
    workOrders: [],
    mailbox: [],
    tasks: [],
    runtimeStates: {},
    dismissedKey: null,
  });
  assert.equal(quiet.active, false);
  assert.equal(quiet.phase, 'idle');
  assert.equal(quiet.speechBubble, null);

  const perm = resolveMuseAlert({
    workOrders: [{ id: 'wo-1', status: 'pending_permission' }],
    mailbox: [],
    tasks: [],
    runtimeStates: {},
    dismissedKey: null,
  });
  assert.equal(perm.active, true);
  assert.equal(perm.phase, 'awaiting_ack');
  assert.equal(perm.speechBubble, '권한 수락할 게 있어요');

  // 같은 알림 키를 닫으면 반복해서 띄우지 않는다
  const deduped = resolveMuseAlert({
    workOrders: [{ id: 'wo-1', status: 'pending_permission' }],
    mailbox: [],
    tasks: [],
    runtimeStates: {},
    dismissedKey: perm.key,
  });
  assert.equal(deduped.active, false);
  assert.equal(deduped.speechBubble, null);

  // 새로운 권한 요청이 오면 다시 알린다
  const nextPerm = resolveMuseAlert({
    workOrders: [
      { id: 'wo-1', status: 'pending_permission' },
      { id: 'wo-2', status: 'pending_permission' },
    ],
    mailbox: [],
    tasks: [],
    runtimeStates: {},
    dismissedKey: perm.key,
  });
  assert.equal(nextPerm.active, true);
  assert.equal(nextPerm.speechBubble, '권한 수락할 게 있어요');
});
