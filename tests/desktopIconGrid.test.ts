import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DESKTOP_ICON_GRID_CONFIG,
  clampDragPosition,
  computeDesktopIconGridDimensions,
  doIconBoxesOverlap,
  resolveDesktopIconGridLayout,
  sanitizeIconPosition,
} from '../src/utils/desktopIconGrid';

function assertNoOverlaps(positions: Record<string, { x: number; y: number }>) {
  const entries = Object.entries(positions);
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const [idA, boxA] = entries[i];
      const [idB, boxB] = entries[j];
      assert.equal(
        doIconBoxesOverlap(boxA, boxB),
        false,
        `Icons "${idA}" (${boxA.x},${boxA.y}) and "${idB}" (${boxB.x},${boxB.y}) must not overlap`
      );
    }
  }
}

test('default desktop icons align cleanly to grid cells 0,0 and 1,0 on standard desktop', () => {
  const layout = resolveDesktopIconGridLayout(
    [
      { id: 'desktop-icon-main-os', preferredPosition: { x: 18, y: 18 }, order: 0 },
      { id: 'desktop-icon-settings', preferredPosition: { x: 112, y: 18 }, order: 1 },
    ],
    { width: 1280, height: 800 }
  );

  assert.deepEqual(layout['desktop-icon-main-os'], { x: 18, y: 18 });
  assert.deepEqual(layout['desktop-icon-settings'], { x: 112, y: 18 });
  assertNoOverlaps(layout);
});

test('resizing window narrower wraps right-edge icons to next grid row without overlap and restores when widened', () => {
  const items = [
    { id: 'desktop-icon-main-os', preferredPosition: { x: 18, y: 18 }, order: 0 },
    { id: 'desktop-icon-settings', preferredPosition: { x: 112, y: 18 }, order: 1 },
  ];

  // Narrow viewport (< 206px only fits 1 column)
  const narrowDims = computeDesktopIconGridDimensions({ width: 180, height: 600 });
  assert.equal(narrowDims.cols, 1);

  const narrowLayout = resolveDesktopIconGridLayout(items, { width: 180, height: 600 });
  assert.deepEqual(narrowLayout['desktop-icon-main-os'], { x: 18, y: 18 });
  assert.deepEqual(narrowLayout['desktop-icon-settings'], { x: 18, y: 122 });
  assertNoOverlaps(narrowLayout);

  // Widening window back restores preferred horizontal grid alignment
  const wideLayout = resolveDesktopIconGridLayout(items, { width: 1280, height: 800 });
  assert.deepEqual(wideLayout['desktop-icon-main-os'], { x: 18, y: 18 });
  assert.deepEqual(wideLayout['desktop-icon-settings'], { x: 112, y: 18 });
  assertNoOverlaps(wideLayout);
});

test('shrinking window vertically or toward right edge prevents clamping collisions and respects taskbar clearance', () => {
  // User placed both icons near the right edge on a 1280px screen
  const rightEdgeItems = [
    { id: 'a', preferredPosition: { x: 1052, y: 18 }, order: 0 },
    { id: 'b', preferredPosition: { x: 1146, y: 18 }, order: 1 },
    { id: 'c', preferredPosition: { x: 1146, y: 122 }, order: 2 },
  ];

  const compactLayout = resolveDesktopIconGridLayout(rightEdgeItems, { width: 375, height: 420 });
  assertNoOverlaps(compactLayout);
  for (const pos of Object.values(compactLayout)) {
    assert.ok(pos.x + DESKTOP_ICON_GRID_CONFIG.iconWidth <= 375);
    assert.ok(
      pos.y + DESKTOP_ICON_GRID_CONFIG.iconHeight <=
        420 - DESKTOP_ICON_GRID_CONFIG.bottomClearance
    );
  }

  // User stacked icons vertically then shrank window height to 1 row
  const stackedItems = [
    { id: 'top', preferredPosition: { x: 18, y: 18 }, order: 0 },
    { id: 'bottom', preferredPosition: { x: 18, y: 226 }, order: 1 },
  ];
  const shortLayout = resolveDesktopIconGridLayout(stackedItems, { width: 800, height: 190 });
  assert.deepEqual(shortLayout.top, { x: 18, y: 18 });
  assert.deepEqual(shortLayout.bottom, { x: 112, y: 18 });
  assertNoOverlaps(shortLayout);
});

test('overlapping stored coordinates snap to distinct grid cells and drag priority lets dropped icon claim target slot', () => {
  const overlapping = [
    { id: 'desktop-icon-main-os', preferredPosition: { x: 24, y: 25 }, order: 0 },
    { id: 'desktop-icon-settings', preferredPosition: { x: 30, y: 31 }, order: 1 },
  ];

  const resolved = resolveDesktopIconGridLayout(overlapping, { width: 1024, height: 768 });
  assert.deepEqual(resolved['desktop-icon-main-os'], { x: 18, y: 18 });
  assert.notDeepEqual(resolved['desktop-icon-settings'], { x: 18, y: 18 });
  assertNoOverlaps(resolved);

  // Dragging settings icon onto main-os cell (18,18) with priorityId gives settings that cell and moves main-os cleanly
  const afterDrop = resolveDesktopIconGridLayout(overlapping, { width: 1024, height: 768 }, {
    priorityId: 'desktop-icon-settings',
  });
  assert.deepEqual(afterDrop['desktop-icon-settings'], { x: 18, y: 18 });
  assertNoOverlaps(afterDrop);
});

test('extreme small container and invalid coordinates still produce safe, non-overlapping positions', () => {
  assert.deepEqual(sanitizeIconPosition(null, { x: 18, y: 18 }), { x: 18, y: 18 });
  assert.deepEqual(sanitizeIconPosition({ x: Number.NaN, y: 'bad' }, { x: 112, y: 18 }), {
    x: 112,
    y: 18,
  });

  const tinyLayout = resolveDesktopIconGridLayout(
    [
      { id: 'desktop-icon-main-os', preferredPosition: { x: 18, y: 18 }, order: 0 },
      { id: 'desktop-icon-settings', preferredPosition: { x: 18, y: 18 }, order: 1 },
    ],
    { width: 120, height: 140 }
  );
  assertNoOverlaps(tinyLayout);

  const clamped = clampDragPosition({ x: -50, y: 9999 }, { width: 500, height: 400 });
  assert.equal(clamped.x, 0);
  assert.ok(clamped.y <= 400 - DESKTOP_ICON_GRID_CONFIG.bottomClearance - DESKTOP_ICON_GRID_CONFIG.iconHeight);
});
