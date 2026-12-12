import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addBookmark,
  isBookmarked,
  normalizeBookmarkUrl,
  parseBookmarks,
  removeBookmark,
  removeBookmarkByUrl,
} from '../src/utils/diaryBookmarks.ts';
import {
  buildDiaryAgentSystemInstruction,
  buildMcpConfigForAgent,
  DIARY_AGENT_LIST,
  parseBrowserActions,
} from '../src/utils/diaryAgent.ts';
import {
  createSchedule,
  getDueSchedules,
  markScheduleRan,
  parseSchedules,
} from '../src/utils/diaryScheduler.ts';

test('diaryBookmarks saves, deduplicates, checks, and removes bookmarks', () => {
  assert.equal(normalizeBookmarkUrl('notion.so'), 'https://notion.so/');
  assert.equal(normalizeBookmarkUrl('javascript:alert(1)'), null);

  let list = parseBookmarks(null);
  assert.equal(list.length, 1);
  assert.equal(isBookmarked(list, 'https://www.notion.so/'), true);

  list = addBookmark(list, '깃허브', 'github.com');
  assert.equal(list.length, 2);
  assert.equal(isBookmarked(list, 'https://github.com/'), true);

  // duplicate ignored
  list = addBookmark(list, '깃허브 중복', 'https://github.com/');
  assert.equal(list.length, 2);

  list = removeBookmarkByUrl(list, 'github.com');
  assert.equal(list.length, 1);

  list = removeBookmark(list, list[0].id);
  assert.equal(list.length, 0);
});

test('diaryAgent includes GPT in agent list, parses browser-action blocks, and builds GPT MCP config', () => {
  assert.ok(DIARY_AGENT_LIST.some((a) => a.id === 'gpt'), 'GPT must be in DIARY_AGENT_LIST');
  assert.ok(DIARY_AGENT_LIST.some((a) => a.id === 'gemini'));
  assert.ok(DIARY_AGENT_LIST.some((a) => a.id === 'claude'));

  const reply = [
    '노션으로 이동하고 매일 9시 예약을 추가할게요.',
    '```browser-action',
    '{"action":"navigate","args":{"url":"https://www.notion.so/"}}',
    '```',
    '```browser-action',
    '{"action":"schedule","args":{"title":"아침 노션","kind":"open_url","url":"https://www.notion.so/","scheduleType":"daily","time":"09:00"}}',
    '```',
    '```browser-action',
    '{"action":"rm_rf","args":{}}',
    '```',
  ].join('\n');

  const parsed = parseBrowserActions(reply);
  assert.equal(parsed.displayText, '노션으로 이동하고 매일 9시 예약을 추가할게요.');
  assert.equal(parsed.actions.length, 2);
  assert.equal(parsed.actions[0].action, 'navigate');
  assert.equal(parsed.actions[1].action, 'schedule');

  const sys = buildDiaryAgentSystemInstruction({ tabsSummary: '[#1] 노션', snapshotText: '[1] button "저장"' });
  assert.match(sys, /browser-action/);
  assert.match(sys, /\[#1\] 노션/);

  const gptCfg = buildMcpConfigForAgent('gpt', { url: 'http://127.0.0.1:47833/mcp', token: 'tok' });
  assert.match(gptCfg.snippet, /\[mcp_servers\.cyber-rabbit-browser\]/);
  const stdCfg = buildMcpConfigForAgent('claude', { url: 'http://127.0.0.1:47833/mcp', token: 'tok' });
  assert.match(stdCfg.snippet, /"mcpServers"/);
});

test('diaryScheduler handles daily, once, and interval schedules without double firing', () => {
  const t0 = new Date(2026, 11, 12, 9, 0, 0);
  const daily = createSchedule({
    title: '아침 노션',
    kind: 'open_url',
    url: 'https://www.notion.so/',
    agentId: 'gpt',
    scheduleType: 'daily',
    time: '09:00',
  }, t0.getTime());
  const once = createSchedule({
    title: '1회 요약',
    kind: 'ai_prompt',
    prompt: '요약해줘',
    agentId: 'gpt',
    scheduleType: 'once',
    time: '09:00',
  }, t0.getTime());
  const interval = createSchedule({
    title: '30분 체크',
    kind: 'ai_prompt',
    prompt: '확인해줘',
    agentId: 'gpt',
    scheduleType: 'interval',
    intervalMinutes: 30,
  }, t0.getTime());

  let list = parseSchedules(JSON.stringify([daily, once, interval]));
  assert.equal(list.length, 3);

  const due0 = getDueSchedules(list, t0);
  assert.deepEqual(due0.map((s) => s.title).sort(), ['1회 요약', '아침 노션']);

  list = markScheduleRan(list, daily.id, t0, '완료');
  list = markScheduleRan(list, once.id, t0, '완료');

  // Same minute should not fire again; once should be disabled
  assert.equal(getDueSchedules(list, new Date(2026, 11, 12, 9, 0, 30)).length, 0);
  assert.equal(list.find((s) => s.id === once.id)?.enabled, false);

  // 30 minutes later: interval schedule is due
  const t30 = new Date(2026, 11, 12, 9, 30, 0);
  const due30 = getDueSchedules(list, t30);
  assert.equal(due30.length, 1);
  assert.equal(due30[0].id, interval.id);
});
