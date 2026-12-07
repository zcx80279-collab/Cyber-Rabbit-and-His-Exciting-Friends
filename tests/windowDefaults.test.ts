import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

// windows.<id> 로 직접 읽는 창이 기본 목록에서 빠지면 앱이 시작하자마자 죽는다.
test('every window read as windows.<id> has a default state', () => {
  const context = readFileSync('src/context/WindowManagerContext.tsx', 'utf8');
  const missing: string[] = [];
  for (const file of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(file)) continue;
    for (const [, id] of readFileSync(`src/${file}`, 'utf8').matchAll(/\bwindows\.([a-z_]+)\.\w/g)) {
      if (!new RegExp(`^  ${id}: `, 'm').test(context)) missing.push(`${file}: ${id}`);
    }
  }
  assert.deepEqual(missing, []);
});
