import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';

const { isInsideOrEqualPath } = createRequire(import.meta.url)('../desktop/convenienceFiles.cjs');

test('folders under a drive root are inside that root', () => {
  const root = path.parse(process.cwd()).root;
  assert.equal(isInsideOrEqualPath(path.join(root, 'a', 'b'), root), true);
  assert.equal(isInsideOrEqualPath(root, root), true);
  assert.equal(isInsideOrEqualPath(path.join(root, 'ab'), path.join(root, 'a')), false);
  assert.equal(isInsideOrEqualPath(root, path.join(root, 'a')), false);
});
