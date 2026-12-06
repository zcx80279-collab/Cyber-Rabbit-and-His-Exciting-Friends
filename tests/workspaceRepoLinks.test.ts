import assert from 'node:assert/strict';
import test from 'node:test';
import { CentralControlEngine } from '../src/modules/controlCenter/engine/centralEngine.ts';
import type { RuntimeBridge } from '../src/modules/controlCenter/runtime/runtimeBridge.ts';
import {
  createInitialStore,
  createSharedRepository,
} from '../src/modules/controlCenter/storage/sharedRepository.ts';
import type { SharedControlStore } from '../src/modules/controlCenter/types/controlCenter.ts';

function createBridge(state: { persisted: SharedControlStore | null }): RuntimeBridge {
  return {
    isDesktop: () => false,
    getRuntimeInfo: async () => ({
      runtimeKind: 'web-preview',
      platform: 'linux',
      desktopBridgeAvailable: false,
      serverApiAvailable: true,
      appVersion: '1.0.0',
    }),
    probeConnectors: async () => ({ connectors: {} as never, probedAt: new Date().toISOString() }),
    executeConnector: async (req) => ({
      ok: true,
      serviceId: req.serviceId,
      channelUsed: null,
      text: '',
      executedAt: new Date().toISOString(),
    }),
    loadStore: async () => state.persisted,
    saveStore: async (s) => {
      state.persisted = { ...s, lastSavedAt: new Date().toISOString() };
      return state.persisted;
    },
    clearStore: async () => {
      state.persisted = null;
    },
    signInGpt: async () => {},
    signOutGpt: async () => {},
    resumeGptAfterLimit: async () => {},
    checkGeminiQuota: async () => ({ ok: true, exhausted: false, message: 'ok' }),
    resumeGeminiAfterLimit: async () => {},
  };
}

test('작업 저장소 링크는 엔진을 거쳐 저장되고, 다시 불러와도(패치·재시작) 남아 있다', async () => {
  const state: { persisted: SharedControlStore | null } = { persisted: null };
  const bridge = createBridge(state);
  const repo = createSharedRepository(bridge);

  const engine = new CentralControlEngine({
    initialStore: createInitialStore(),
    storage: repo,
    bridge,
    onStoreChange: () => {},
  });

  const links = {
    diaryPrivateUrl: 'https://github.com/example/diary',
    loveyDoveyTalkPublicUrl: 'https://github.com/example/lovey',
    cyberFriendsPublicUrl: 'https://github.com/example/friends',
  };
  await engine.saveWorkspaceRepoLinks(links);

  assert.deepEqual(engine.getStore().workspaceRepoLinks, links);
  assert.deepEqual(state.persisted?.workspaceRepoLinks, links);

  // 앱을 껐다 켠 것처럼 저장된 데이터를 다시 읽는다.
  const reloaded = await createSharedRepository(bridge).load();
  assert.deepEqual(reloaded.workspaceRepoLinks, links);
});
