import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CHARACTER_POSE_MAP,
  getIllustrationPoseUrl,
  resolvePoseKind,
  targetFor,
  type OfficeCharacterId,
} from '../src/modules/controlCenter/components/VillageSprite.tsx';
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
  assert.equal(getIllustrationPoseUrl('gpt', 'awaiting_ack'), '/assets/dev-village/illustrations/gpt/gpt-15.webp');
});

test('기존 6명 및 신규 캐릭터 뮤즈의 자리·모드 동작이 유지된다', () => {
  const allIds = ['tosuni', 'gemini', 'claude', 'antigravity', 'gemini_work', 'gpt', 'muse'] as const;
  for (const id of allIds) {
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

test('7명 캐릭터의 4프레임 스프라이트 시트(*_pixel.webp)가 모두 존재하고 WEBP 형식이다', () => {
  const allIds = ['tosuni', 'gemini', 'claude', 'antigravity', 'gemini_work', 'gpt', 'muse'] as const;
  for (const id of allIds) {
    const filePath = path.join('public', 'assets', 'dev-village', `${id}_pixel.webp`);
    assert.ok(fs.existsSync(filePath), `Missing sprite sheet: ${filePath}`);
    const buf = fs.readFileSync(filePath);
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP');
  }
});

test('2인·3인 상호작용 포즈 9종(32프레임) 에셋이 모두 존재하고 WEBP 형식이며 전 프레임이 순서대로 재생된다', async () => {
  const {
    INTERACTION_SEQUENCES,
    getInteractionFrameIndex,
    pickInteractionForIdleCharacters,
    getExcludedPairCombinations,
  } = await import('../src/modules/controlCenter/components/pairInteraction.ts');

  assert.equal(INTERACTION_SEQUENCES.length, 9);
  const allFrames = INTERACTION_SEQUENCES.flatMap((seq) => seq.frames);
  assert.equal(allFrames.length, 32);

  for (const seq of INTERACTION_SEQUENCES) {
    for (const url of seq.frames) {
      const filePath = path.join('public', url);
      assert.ok(fs.existsSync(filePath), `Missing interaction asset: ${filePath}`);
      const buf = fs.readFileSync(filePath);
      assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF');
      assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP');
    }
    // 모든 프레임이 순서대로 선택되는지 확인
    const visited = new Set<number>();
    for (let i = 0; i < seq.frames.length; i += 1) {
      const idx = getInteractionFrameIndex(seq, i * seq.frameMs + 10);
      assert.equal(idx, i);
      visited.add(idx);
    }
    assert.equal(visited.size, seq.frames.length);
  }

  // 맞는 짝 포즈가 없는 조합은 선택되지 않는다
  assert.equal(pickInteractionForIdleCharacters(['tosuni', 'gpt']), null);
  assert.equal(pickInteractionForIdleCharacters(['gemini', 'claude']), null);

  // 맞는 짝(antigravity + muse)은 하이파이브/춤 중 선택된다
  const picked = pickInteractionForIdleCharacters(['antigravity', 'muse'], () => 0);
  assert.ok(picked);
  assert.equal(picked.id, 'glasses-muse-highfive');

  // 전체 7명 2인 조합 21쌍 중 전용 2인 포즈 6쌍 제외 15쌍 확인
  const excluded = getExcludedPairCombinations(['tosuni', 'gemini', 'gemini_work', 'claude', 'antigravity', 'gpt', 'muse']);
  assert.equal(excluded.length, 15);
});
