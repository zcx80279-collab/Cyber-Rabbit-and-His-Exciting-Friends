import assert from 'node:assert/strict';
import test from 'node:test';
import { requestsPermission } from '../src/modules/controlCenter/engine/centralEngine.ts';

test('a completed report mentioning an earlier permission problem is not a request', () => {
  assert.equal(requestsPermission('- **결과:** 완료\n- 이전에는 쓰기 권한 승인 문제로 차단됨'), false);
  assert.equal(requestsPermission('- **결과**: 완료\n- 권한 필요 없음'), false);
});

test('real requests and the server denial marker are detected', () => {
  assert.equal(requestsPermission('- 결과: 보류\n추가 권한이 필요합니다'), true);
  assert.equal(requestsPermission('- 결과: 완료\n\n[추가 권한 필요] 파일 쓰기가 거부되었습니다.'), true);
});
