import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  excludeConversationParticipant,
  extractActiveMentionQuery,
  filterMentionCandidates,
  getChiefAgent,
  mergeConversationParticipants,
  parseAgentMentions,
  resolveConversationDispatchPlan,
  resolvePrimaryConversationAgent,
} from '../src/modules/controlCenter/engine/callRoutingPolicy.ts';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import { resolveCommandAuthority } from '../src/modules/controlCenter/engine/governancePolicy.ts';
import type { RuntimeBridge } from '../src/modules/controlCenter/runtime/runtimeBridge.ts';
import {
  createInitialStore,
  type SharedStorageProvider,
} from '../src/modules/controlCenter/storage/sharedRepository.ts';
import type {
  AIServiceId,
  SharedControlStore,
} from '../src/modules/controlCenter/types/controlCenter.ts';

function createMemoryStorage(initial: SharedControlStore): SharedStorageProvider {
  let current = initial;
  return {
    async load() {
      return current;
    },
    async save(next) {
      current = next;
      return next;
    },
    async clear() {
      current = createInitialStore();
    },
  };
}

function createTrackingBridge(calledAgentIds: AIServiceId[]): RuntimeBridge {
  return {
    async getRuntimeInfo() {
      return {
        runtimeKind: 'web-preview',
        platform: 'linux',
        desktopBridgeAvailable: false,
        serverApiAvailable: true,
        appVersion: '1.0.1',
      };
    },
    async probeConnectors() {
      return {};
    },
    async executeConnector(req) {
      calledAgentIds.push(req.serviceId);
      return {
        ok: true,
        serviceId: req.serviceId,
        channelUsed: 'mock_channel',
        text: `${req.serviceId} 응답`,
        executedAt: new Date().toISOString(),
      };
    },
  };
}

test('Default conversation routes to GPT 부장 and clicking a left-roster employee starts solo conversation', () => {
  const store = createInitialStore();
  const chief = getChiefAgent(store.agents);
  assert.equal(chief?.id, 'gpt');

  // Default ('all' selection) -> GPT 부장
  const defaultSpeaker = resolvePrimaryConversationAgent(store.agents, {
    scope: 'all',
  });
  assert.equal(defaultSpeaker?.id, 'gpt');

  // Clicking Claude in left roster -> Claude solo conversation
  const soloClaude = resolvePrimaryConversationAgent(store.agents, {
    scope: 'agent',
    agentId: 'claude',
  });
  assert.equal(soloClaude?.id, 'claude');

  // Default call UI removes legacy buttons and keeps only '부장 호출'
  const cmdPanelSrc = fs.readFileSync(
    path.resolve('src/modules/controlCenter/components/CentralCommandPanel.tsx'),
    'utf-8'
  );
  assert.ok(cmdPanelSrc.includes('부장 호출'));
  assert.ok(cmdPanelSrc.includes('현재 대화 대상'));
  assert.ok(!cmdPanelSrc.includes('전체 호출'));
  assert.ok(!cmdPanelSrc.includes('개별 직원'));
  assert.ok(!cmdPanelSrc.includes('중앙 자동'));
});

test('@직원명 parser distinguishes @Gemini Work vs @Gemini, supports Korean aliases, and ignores email addresses', () => {
  const store = createInitialStore();

  assert.deepEqual(
    parseAgentMentions('@Gemini Work 자료 확인 부탁해 @Claude', store.agents)
      .mentionedAgentIds,
    ['gemini_work', 'claude']
  );

  assert.deepEqual(
    parseAgentMentions('@제미니 의견 주고 @안티그래비티 참고해', store.agents)
      .mentionedAgentIds,
    ['gemini', 'antigravity']
  );

  // Email address must NOT trigger mention
  assert.deepEqual(
    parseAgentMentions('user@gemini.com 으로 메일 보내줘', store.agents)
      .mentionedAgentIds,
    []
  );

  // Active autocomplete query detection & candidate filtering
  const q1 = extractActiveMentionQuery('안녕 @gem', 9);
  assert.deepEqual(q1, { startIndex: 3, query: 'gem' });
  const candidates = filterMentionCandidates(store.agents, 'gem').map(
    (a) => a.id
  );
  assert.deepEqual(candidates, ['gemini', 'gemini_work']);

  // Completed mention with trailing space closes autocomplete
  assert.equal(extractActiveMentionQuery('@Gemini 안녕', 10), null);
});

test('Inviting and excluding participants preserves existing participants and never escalates command authority', () => {
  const store = createInitialStore();

  // Start solo with Claude, invite Gemini, then mention Antigravity
  const withGemini = mergeConversationParticipants('claude', [], ['gemini']);
  assert.deepEqual(withGemini, ['claude', 'gemini']);

  const withAntigravity = mergeConversationParticipants(
    'claude',
    ['gemini'],
    ['antigravity']
  );
  assert.deepEqual(withAntigravity, ['claude', 'gemini', 'antigravity']);

  // Excluding Gemini leaves Claude & Antigravity intact
  const excluded = excludeConversationParticipant({
    targetToExclude: 'gemini',
    primaryId: 'claude',
    invitedIds: ['gemini', 'antigravity'],
    chiefId: 'gpt',
  });
  assert.equal(excluded.nextPrimaryId, 'claude');
  assert.deepEqual(excluded.nextInvitedIds, ['antigravity']);

  // Excluding primary promotes next invited or returns to chief
  const excludedPrimary = excludeConversationParticipant({
    targetToExclude: 'claude',
    primaryId: 'claude',
    invitedIds: ['antigravity'],
    chiefId: 'gpt',
  });
  assert.equal(excludedPrimary.nextPrimaryId, 'antigravity');
  assert.deepEqual(excludedPrimary.nextInvitedIds, []);

  // Authority rule: inviting regular employees never grants command authority
  for (const agent of store.agents) {
    if (agent.id === 'gpt') {
      assert.equal(resolveCommandAuthority(agent), true);
    } else {
      assert.equal(resolveCommandAuthority(agent), false);
    }
  }
});

test('Token-saving dispatch calls ONLY @mentioned employee or primary target—never all invited participants—and preserves history on exclude', async () => {
  const store = createInitialStore();
  store.agents = store.agents.map((a) => ({
    ...a,
    connectionStatus: '연결됨',
    workStatus: '근무 중',
  }));

  const calledIds: AIServiceId[] = [];
  const engine = new CentralControlEngine({
    initialStore: store,
    storage: createMemoryStorage(store),
    bridge: createTrackingBridge(calledIds),
    onStoreChange: () => {},
  });

  // Scenario A: Group chat with 'gpt' + invited 'claude' & 'gemini', NO @mention -> all group participants respond!
  const planWithoutMention = resolveConversationDispatchPlan({
    agents: store.agents,
    chatMode: 'chat',
    primaryTargetId: 'gpt',
    invitedAgentIds: ['claude', 'gemini'],
    commandText: '현재 진행 상황 정리해줘',
  });
  assert.deepEqual(planWithoutMention.explicitTargetAgentIds, [
    'gpt',
    'claude',
    'gemini',
  ]);
  assert.deepEqual(planWithoutMention.nextParticipantIds, [
    'gpt',
    'claude',
    'gemini',
  ]);

  await engine.dispatchCommand({
    commandText: '현재 진행 상황 정리해줘',
    targetMode: planWithoutMention.targetMode,
    targetAiId: planWithoutMention.targetAiId,
    chatMode: 'chat',
    maxHops: 4,
    userApprovedExecution: true,
    explicitTargetAgentIds: planWithoutMention.explicitTargetAgentIds,
    participantAgentIds: planWithoutMention.nextParticipantIds,
  });
  assert.deepEqual(calledIds, ['gpt', 'claude', 'gemini']);

  // Scenario B: Solo conversation with 'claude', invite 'gemini', mention '@Gemini' -> ONLY 'gemini' is called, conversationOwnerId='claude'
  calledIds.length = 0;
  const planWithMention = resolveConversationDispatchPlan({
    agents: store.agents,
    chatMode: 'chat',
    primaryTargetId: 'claude',
    invitedAgentIds: ['gemini'],
    commandText: '@Gemini 이 부분 검토 의견 부탁해',
  });
  assert.deepEqual(planWithMention.explicitTargetAgentIds, ['gemini']);
  assert.deepEqual(planWithMention.mentionedAgentIds, ['gemini']);
  assert.deepEqual(planWithMention.nextParticipantIds, ['claude', 'gemini']);

  await engine.dispatchCommand({
    commandText: '@Gemini 이 부분 검토 의견 부탁해',
    targetMode: planWithMention.targetMode,
    targetAiId: planWithMention.targetAiId,
    chatMode: 'chat',
    maxHops: 4,
    userApprovedExecution: true,
    explicitTargetAgentIds: planWithMention.explicitTargetAgentIds,
    participantAgentIds: planWithMention.nextParticipantIds,
    conversationOwnerId: 'claude',
    mentionedAgentIds: planWithMention.mentionedAgentIds,
  });
  assert.deepEqual(calledIds, ['gemini']);

  // Existing messages remain preserved and carry conversationOwnerId for non-destructive filtering
  const savedMessages = engine.getStore().messages;
  assert.ok(savedMessages.length >= 4);
  const geminiReply = savedMessages.find(
    (m) => m.fromId === 'gemini' && m.messageType === 'AI_RESPONSE' && m.conversationOwnerId === 'claude'
  );
  assert.equal(geminiReply?.conversationOwnerId, 'claude');
  assert.deepEqual(geminiReply?.mentionedAgentIds, ['gemini']);
  // Chat mode never registers tasks
  assert.equal(engine.getStore().tasks.length, 0);
});
