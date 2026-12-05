import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPlanApprovalRequest } from '../src/modules/controlCenter/engine/chatModePolicy.ts';
import {
  findReportTask,
  isAwaitingPlanApproval,
} from '../src/modules/controlCenter/components/MailReportActions.tsx';
import type { TaskRecord } from '../src/modules/controlCenter/types/controlCenter.ts';

test('계획서 승인 요청은 완료 보고와 구분한다', () => {
  assert.equal(detectPlanApprovalRequest('## 업무 계획서\n1. 분석\n승인 부탁드립니다.'), true);
  assert.equal(detectPlanApprovalRequest('작업 계획입니다. 승인해 주시면 진행하겠습니다.'), true);
  assert.equal(detectPlanApprovalRequest('[업무 계획서 등록 완료] "개편" (승인 대기)'), true);
  assert.equal(detectPlanApprovalRequest('계획서대로 구현을 완료했습니다. 승인 부탁드립니다.'), false);
  assert.equal(detectPlanApprovalRequest('버그를 고쳤고 테스트가 통과했습니다.'), false);
});

test('우체통 보고서를 원본 업무와 연결한다', () => {
  const task = {
    id: 'task-a_1',
    status: 'NEEDS_USER_CONFIRMATION',
    finalReport: '업무 계획서(승인 요청) 입니다.',
  } as TaskRecord;
  assert.equal(findReportTask({ dedupeKey: 'report_task-a_1_1733400000000' }, [task]), task);
  assert.equal(findReportTask({ dedupeKey: undefined }, [task]), null);
  assert.equal(isAwaitingPlanApproval(task), true);
});
