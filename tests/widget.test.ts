import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('desktop widget files exist in desktop and desktop-app stage', () => {
  const required = [
    'desktop/widgetWindow.cjs',
    'desktop/widget-preload.cjs',
    'desktop/widget.html',
    'desktop/widget.css',
    'desktop/widget.js',
  ];
  for (const rel of required) {
    assert.equal(fs.existsSync(path.resolve(rel)), true, `${rel} should exist`);
  }
});

test('widget.js handles state-transition notification deduplication and final completion check', () => {
  const src = fs.readFileSync(path.resolve('desktop/widget.js'), 'utf8');
  assert.match(src, /isFinalCompleted/);
  assert.match(src, /order\.status === 'approved' && Boolean\(order\.approvedAt \|\| order\.savedToArchive\)/);
  assert.match(src, /prevStateMap/);
  assert.match(src, /토순이 검수 중/);
  assert.match(src, /커밋·워크 실행/);
  assert.match(src, /중앙제어실 연결 대기 중/);
});
