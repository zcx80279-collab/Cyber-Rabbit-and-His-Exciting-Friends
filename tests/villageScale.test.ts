import test from 'node:test';
import assert from 'node:assert/strict';
import { characterWidthPct, scaledArtStyle } from '../src/modules/controlCenter/components/VillageSprite.tsx';

test('같은 자리에서는 모든 캐릭터가 같은 칸 너비를 쓰고, 앞쪽일수록 커진다', () => {
  assert.equal(characterWidthPct(55), 12.6);
  assert.ok(characterWidthPct(85) > characterWidthPct(61));
});

test('그림 크기를 바꿔도 발끝과 가로 중심은 그대로다', () => {
  const style = scaledArtStyle(0.9, 0.969);
  const num = (v: string) => Number.parseFloat(v);
  assert.ok(Math.abs(num(style.left) + num(style.width) / 2 - 50) < 1e-9);
  assert.ok(Math.abs(num(style.top) + num(style.height) * 0.969 - 96.9) < 1e-9);
});
