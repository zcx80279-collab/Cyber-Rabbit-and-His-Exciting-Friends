import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  NEON_RABBIT_CURSORS,
  NEON_RABBIT_CURSOR_SIZE_PX,
  buildCssCursorValue,
  getResizeCursorAxis,
} from '../src/utils/neonRabbitCursor.ts';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

test('all Neon Rabbit cursor assets exist in public/assets/cursor as 32x32 transparent SVGs', () => {
  const specs = Object.values(NEON_RABBIT_CURSORS);
  assert.equal(specs.length, 13, 'expected all 13 cursor states');

  const checkedFiles = new Set<string>();
  for (const spec of specs) {
    const assetPaths = [spec.assetPath, ...(spec.animationFrames ?? [])];
    for (const relPath of assetPaths) {
      if (checkedFiles.has(relPath)) continue;
      checkedFiles.add(relPath);

      assert.ok(relPath.startsWith('/assets/cursor/'), `asset should live under /assets/cursor/: ${relPath}`);
      const fullPath = path.join(PUBLIC_DIR, relPath.replace(/^\//, ''));
      assert.ok(fs.existsSync(fullPath), `missing cursor SVG file: ${relPath}`);

      const svg = fs.readFileSync(fullPath, 'utf8');
      assert.match(svg, /^<svg\s+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, `valid svg header: ${relPath}`);
      assert.match(
        svg,
        new RegExp(`width="${NEON_RABBIT_CURSOR_SIZE_PX}"\\s+height="${NEON_RABBIT_CURSOR_SIZE_PX}"\\s+viewBox="0 0 ${NEON_RABBIT_CURSOR_SIZE_PX} ${NEON_RABBIT_CURSOR_SIZE_PX}"`),
        `exact 32x32 viewBox: ${relPath}`
      );
      assert.match(svg, /fill="none"/, `transparent root fill: ${relPath}`);
      assert.doesNotMatch(svg, /<rect\b/i, `no opaque background rectangle in cursor SVG: ${relPath}`);
      assert.doesNotMatch(svg, /<image\b/i, `no embedded raster image inside cursor SVG: ${relPath}`);
    }
  }

  assert.equal(checkedFiles.size, 19, 'expected 13 base SVGs + 6 loading/progress animation frames');
});

test('hotspots align accurately with pointer tips and centered utility cursors', () => {
  for (const state of ['default', 'pointer', 'active'] as const) {
    const spec = NEON_RABBIT_CURSORS[state];
    assert.equal(spec.hotspotX, 2);
    assert.equal(spec.hotspotY, 2);
    const svg = fs.readFileSync(path.join(PUBLIC_DIR, spec.assetPath.replace(/^\//, '')), 'utf8');
    assert.ok(svg.includes('M2.5 2.5'), `${state} arrow tip should align with (2, 2) hotspot`);
    assert.ok(svg.includes('cx="22.2" cy="25.2"'), `${state} pink rabbit emblem should sit clear of click tip`);
  }

  for (const state of [
    'wait',
    'progress',
    'text',
    'crosshair',
    'move',
    'resize-ew',
    'resize-ns',
    'resize-nwse',
    'resize-nesw',
    'not-allowed',
  ] as const) {
    const spec = NEON_RABBIT_CURSORS[state];
    assert.equal(spec.hotspotX, 16, `${state} hotspotX should be centered at 16`);
    assert.equal(spec.hotspotY, 16, `${state} hotspotY should be centered at 16`);
  }

  assert.equal(getResizeCursorAxis('n'), 'ns');
  assert.equal(getResizeCursorAxis('s'), 'ns');
  assert.equal(getResizeCursorAxis('e'), 'ew');
  assert.equal(getResizeCursorAxis('w'), 'ew');
  assert.equal(getResizeCursorAxis('nw'), 'nwse');
  assert.equal(getResizeCursorAxis('se'), 'nwse');
  assert.equal(getResizeCursorAxis('ne'), 'nesw');
  assert.equal(getResizeCursorAxis('sw'), 'nesw');
});

test('neonRabbitCursor.css maps all cursor states with native system fallbacks and loading-only animation', () => {
  const css = fs.readFileSync(path.join(ROOT_DIR, 'src/styles/neonRabbitCursor.css'), 'utf8');

  for (const spec of Object.values(NEON_RABBIT_CURSORS)) {
    const expectedDecl = `${spec.cssVar}: ${buildCssCursorValue(spec)};`;
    assert.ok(css.includes(expectedDecl), `CSS variable declaration missing: ${expectedDecl}`);
  }

  // Control Center resizer, window resize drag lock, text selection, disabled, and loading selectors
  assert.ok(css.includes('.cc-resizer'), 'Control Center pane resizer should use Neon Rabbit EW resize cursor');
  assert.ok(css.includes('.cc-root.cc-resizing'), 'Control Center active resize lock should keep EW cursor');
  assert.ok(css.includes("html[data-cyber-resize='nwse']"), 'Window resize drag lock should cover diagonal NWSE');
  assert.ok(css.includes("html[data-cyber-resize='nesw']"), 'Window resize drag lock should cover diagonal NESW');
  assert.ok(css.includes("input[type='text']"), 'Text inputs should use Neon Rabbit I-beam cursor');
  assert.ok(css.includes('textarea'), 'Textarea should use Neon Rabbit I-beam cursor');
  assert.ok(css.includes('button:disabled'), 'Disabled buttons should use Neon Rabbit forbidden cursor');
  assert.ok(css.includes('@keyframes nrCursorWaitSpin'), 'Loading cursor should rotate only while loading');
  assert.ok(css.includes('@keyframes nrCursorProgressSpin'), 'Background work cursor should rotate only while busy');
  assert.ok(css.includes('.cyber-animations-off .cursor-wait'), 'Loading animation respects animations-off toggle');
  assert.ok(css.includes('.page-hidden .cursor-wait'), 'Loading animation pauses when page is hidden');
  assert.ok(css.includes('prefers-reduced-motion: reduce'), 'Loading animation respects reduced motion');
});

test('CyberTargetingCursor eliminates pointermove/rAF/useState and keeps click effect lightweight', () => {
  const componentSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/CyberTargetingCursor.tsx'), 'utf8');
  const codeWithoutComments = componentSrc
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(codeWithoutComments, /\bpointermove\b/, 'must not attach pointermove listener');
  assert.doesNotMatch(codeWithoutComments, /\bmousemove\b/, 'must not attach mousemove listener');
  assert.doesNotMatch(codeWithoutComments, /\brequestAnimationFrame\b/, 'must not run rAF cursor loop');
  assert.doesNotMatch(codeWithoutComments, /\buseState\b/, 'must not trigger React state updates on pointer events');
  assert.match(codeWithoutComments, /pointerdown/, 'brief click pulse triggers on pointerdown');
  assert.match(codeWithoutComments, /animationend/, 'brief click pulse cleans up immediately on animationend');
  assert.match(codeWithoutComments, /CLICK_PULSE_CLEANUP_MS\s*=\s*230/, 'fallback cleanup is short');
});

test('global CSS, main entry, resize hook, and standalone Electron updater window are wired cleanly', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/main.tsx'), 'utf8');
  assert.ok(
    mainSrc.indexOf("import './index.css';") < mainSrc.indexOf("import './styles/neonRabbitCursor.css';"),
    'neonRabbitCursor.css must be imported after index.css'
  );

  const indexCss = fs.readFileSync(path.join(ROOT_DIR, 'src/index.css'), 'utf8');
  assert.doesNotMatch(
    indexCss,
    /html,\s*body,\s*#root,\s*\*\s*\{\s*cursor:/,
    'legacy wildcard cursor override must be removed from index.css'
  );

  const resizeHookSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/hooks/useResizableWindow.tsx'), 'utf8');
  assert.ok(
    resizeHookSrc.includes('document.documentElement.dataset.cyberResize = resizeAxis;'),
    'useResizableWindow sets cyberResize attribute during drag'
  );
  assert.ok(
    resizeHookSrc.includes('delete document.documentElement.dataset.cyberResize;'),
    'useResizableWindow clears cyberResize attribute on finish'
  );

  const updaterHtml = fs.readFileSync(path.join(ROOT_DIR, 'desktop/updater-settings.html'), 'utf8');
  assert.ok(updaterHtml.includes("img-src 'self'"), 'updater-settings CSP allows local self-hosted cursor SVGs');
  const updaterCss = fs.readFileSync(path.join(ROOT_DIR, 'desktop/updater-settings.css'), 'utf8');
  assert.ok(updaterCss.includes('cursor-default.svg'), 'updater-settings window uses Neon Rabbit default cursor');
  assert.ok(updaterCss.includes('cursor-pointer.svg'), 'updater-settings window uses Neon Rabbit pointer cursor');
});
