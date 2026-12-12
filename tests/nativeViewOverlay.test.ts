import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clipBoundsForRects } from '../src/utils/nativeViewOverlay.ts';

describe('clipBoundsForRects', () => {
  const stage = { x: 8, y: 110, width: 1264, height: 560 };

  it('returns original bounds when no overlays intersect', () => {
    const res = clipBoundsForRects(stage, [
      { left: 900, top: 680, right: 1270, bottom: 720, width: 370, height: 40 },
    ]);
    assert.deepEqual(res, stage);
  });

  it('clips around a bottom-right tray popover without hiding the entire browser', () => {
    // OS ACCOUNT // LIVE popover at bottom-right
    const popover = { left: 900, top: 440, right: 1270, bottom: 680, width: 370, height: 240 };
    const res = clipBoundsForRects(stage, [popover]);
    assert.ok(res !== null);
    // Left of popover: width = 896 - 8 = 888, height = 560 (area = 497,280)
    // Above popover: width = 1264, height = 436 - 110 = 326 (area = 412,064)
    assert.deepEqual(res, { x: 8, y: 110, width: 888, height: 560 });
  });

  it('clips around a bottom-left start menu to the right', () => {
    const startMenu = { left: 8, top: 260, right: 348, bottom: 680, width: 340, height: 420 };
    const res = clipBoundsForRects(stage, [startMenu]);
    assert.ok(res !== null);
    assert.deepEqual(res, { x: 352, y: 110, width: 920, height: 560 });
  });

  it('returns null when a full-screen modal leaves no usable space', () => {
    const modal = { left: 0, top: 0, right: 1280, bottom: 720, width: 1280, height: 720 };
    const res = clipBoundsForRects(stage, [modal]);
    assert.equal(res, null);
  });
});
