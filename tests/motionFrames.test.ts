import test from 'node:test';
import assert from 'node:assert/strict';
import { motionFrameStyle, motionFrames } from '../src/modules/controlCenter/components/motionFrames.tsx';

const url = (n: string) => `/assets/dev-village/illustrations/muse/muse-${n}.webp`;

test('뮤즈 동작은 원본 시트의 같은 열 4장을 차례로 보여준다', () => {
  assert.deepEqual(motionFrames(url('01')), ['01', '07', '13', '19'].map(url));
  assert.deepEqual(motionFrames(url('20')), ['02', '08', '14', '20'].map(url));
  assert.deepEqual(motionFrames(url('10')), ['04', '10', '16', '22'].map(url));
});

test('다른 직원도 같은 열 4장을 보여준다', () => {
  const gpt = (n: string) => `/assets/dev-village/illustrations/gpt/gpt-${n}.webp`;
  assert.deepEqual(motionFrames(gpt('17')), ['05', '11', '17', '23'].map(gpt));
});

test('토순이 찻잔과 머그컵은 2장씩 따로 돈다', () => {
  const tosuni = (n: string) => `/assets/dev-village/illustrations/tosuni/tosuni-${n}.webp`;
  for (const n of ['05', '11']) assert.deepEqual(motionFrames(tosuni(n)), ['05', '11'].map(tosuni));
  for (const n of ['17', '23']) assert.deepEqual(motionFrames(tosuni(n)), ['17', '23'].map(tosuni));
  assert.equal(motionFrames(tosuni('16')).length, 4);
});

test('장마다 배율을 바꿔도 발끝은 같은 높이에 있다', () => {
  for (let n = 1; n <= 24; n += 1) {
    const style = motionFrameStyle(url(String(n).padStart(2, '0')), 0.96);
    const bottom = Number.parseFloat(style.top) + Number.parseFloat(style.height) * 0.93;
    assert.ok(bottom > 85 && bottom < 100);
  }
});
