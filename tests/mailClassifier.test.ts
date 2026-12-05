import test from 'node:test';
import assert from 'node:assert/strict';
import { createGeminiMailClassifier, parseClassification } from '../server/controlCenter/mailClassifier.ts';
import { dispatchWorkLetter, resolveAutoAssignee } from '../server/controlCenter/workOrderService.ts';

test('API 키가 없으면 분류기를 만들지 않는다', () => {
  assert.equal(createGeminiMailClassifier(''), undefined);
});

test('후보 밖 담당자나 잘못된 응답은 버린다', () => {
  assert.equal(parseClassification('{"assignee":"gpt","priority":"urgent"}', ['claude']), null);
  assert.equal(parseClassification('not json', ['claude']), null);
  assert.equal(parseClassification('{"assignee":"claude","priority":"low"}', ['claude'])?.priority, 'low');
});

test('분류 결과로 배정하고, 실패하면 규칙 배정으로 돌아간다', async () => {
  const probeAvailability = async () => ({ claude: { available: true }, antigravity: { available: true } });
  const input = { title: '버그 수정', instruction: '코드 버그를 수정해 주세요' };
  const byAi = await dispatchWorkLetter(input, {
    probeAvailability,
    classify: async () => ({ assignee: 'claude', priority: 'urgent', reason: 'r' }),
  });
  assert.equal(byAi.assignee, 'claude');
  assert.equal(byAi.priority, 'urgent');
  const fallback = await dispatchWorkLetter(input, { probeAvailability, classify: async () => null });
  assert.ok(fallback.ok);
  assert.equal(fallback.priority, undefined);
});

test('기본 순서는 작업 가능한 AI만 고르고, 없으면 배정하지 않는다', () => {
  const input = { title: '버그 수정', instruction: '코드 버그를 수정해 주세요' };
  const next = resolveAutoAssignee({
    ...input,
    availability: { claude: { available: false }, antigravity: { available: true } },
  });
  assert.equal(next.assignee, 'antigravity');
  assert.equal(resolveAutoAssignee({ ...input, availability: {} }).assignee, null);
  const google = resolveAutoAssignee({
    title: '구글 캘린더 정리',
    instruction: '일정을 정리해 주세요',
    availability: { claude: { available: true }, gemini_work: { available: true } },
  });
  assert.equal(google.assignee, 'gemini_work');
});
