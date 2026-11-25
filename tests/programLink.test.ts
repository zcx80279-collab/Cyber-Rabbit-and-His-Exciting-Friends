import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ProgramLinkManager,
  PROGRAM_LINK_AUTH_TOKENS_IDB_KEY,
  PROGRAM_LINK_AUTH_TOKENS_STORAGE_KEY,
  PROGRAM_LINK_REGISTRY_IDB_KEY,
  PROGRAM_LINK_REGISTRY_STORAGE_KEY,
  resetDefaultProgramLinkManagerForTests,
} from '../src/utils/programLinkManager';
import { ProgramLinkRelayHub } from '../server/programLinkRelay';
import {
  shouldExcludeIdbAppDataKey,
  shouldExcludeLocalStorageKey,
} from '../src/utils/localBackupSchema';
import { readDiaryEntriesSync, saveDiaryEntries } from '../src/utils/diaryStorage';

class MemoryLocalStorage implements Storage {
  private store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
}

function setupMockStorage(): MemoryLocalStorage {
  const storage = new MemoryLocalStorage();
  (globalThis as any).localStorage = storage;
  (globalThis as any).window = {
    localStorage: storage,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (globalThis as any).CustomEvent = class CustomEvent {
    type: string;
    detail: any;
    constructor(type: string, init?: { detail?: any }) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
  resetDefaultProgramLinkManagerForTests();
  return storage;
}

function createRelayMockFetch(hub: ProgramLinkRelayHub): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    const parsedUrl = new URL(urlStr, 'http://localhost:3000');
    const path = parsedUrl.pathname.replace(/^\/api\/program-link/, '');
    const body = init?.body ? JSON.parse(String(init.body)) : {};

    try {
      if (path === '/otp/register' && init?.method === 'POST') {
        const otp = hub.registerOtp(body);
        return new Response(JSON.stringify({ ok: true, otp }), { status: 200 });
      }
      if (path === '/otp/request' && init?.method === 'POST') {
        const request = hub.requestConnection(body);
        return new Response(JSON.stringify({ ok: true, request }), { status: 200 });
      }
      if (path === '/otp/pending' && (!init?.method || init.method === 'GET')) {
        const requestId = parsedUrl.searchParams.get('requestId');
        const issuerDeviceId = parsedUrl.searchParams.get('issuerDeviceId');
        if (requestId) {
          return new Response(
            JSON.stringify({ ok: true, request: hub.getPairingRequestStatus(requestId) }),
            { status: 200 }
          );
        }
        if (issuerDeviceId) {
          return new Response(
            JSON.stringify({ ok: true, requests: hub.getPendingForIssuer(issuerDeviceId) }),
            { status: 200 }
          );
        }
      }
      if (path === '/otp/decision' && init?.method === 'POST') {
        const request = hub.decidePairingRequest(body);
        return new Response(JSON.stringify({ ok: true, request }), { status: 200 });
      }
      if (path === '/session/sync' && init?.method === 'POST') {
        hub.registerExistingSession(body);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (path === '/heartbeat' && init?.method === 'POST') {
        const res = hub.heartbeat(body);
        return new Response(JSON.stringify(res), { status: 200 });
      }
      if (path === '/command' && init?.method === 'POST') {
        const res = hub.sendCommand(body);
        return new Response(JSON.stringify({ ok: true, ...res }), { status: 200 });
      }
      if (path === '/inbox' && (!init?.method || init.method === 'GET')) {
        const deviceId = parsedUrl.searchParams.get('deviceId') || '';
        return new Response(
          JSON.stringify({ ok: true, commands: hub.pullInbox(deviceId) }),
          { status: 200 }
        );
      }
      if (path === '/response' && init?.method === 'POST') {
        hub.submitResponse(body);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (path.startsWith('/response/') && (!init?.method || init.method === 'GET')) {
        const reqId = decodeURIComponent(path.slice('/response/'.length));
        return new Response(
          JSON.stringify({ ok: true, response: hub.getResponse(reqId) }),
          { status: 200 }
        );
      }
      if (path === '/disconnect' && init?.method === 'POST') {
        const disconnected = hub.disconnectSession(body);
        return new Response(JSON.stringify({ ok: true, disconnected }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    } catch (err: any) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: {
            code: err?.code || 'AUTH_CODE_INVALID',
            message: err?.message || 'Relay error',
          },
        }),
        { status: 400 }
      );
    }
  }) as typeof fetch;
}

test('1. 일회용 인증번호(OTP) 생성, 유효시간 만료 및 재사용 차단 검증', async () => {
  setupMockStorage();
  let currentNow = 1_700_000_000_000;

  const osManager = new ProgramLinkManager({
    programId: 'cyber_rabbit_os',
    programName: 'CyberRabbit OS',
    deviceId: 'dev_os_1',
    deviceName: '메인 PC',
    storageNamespace: 'os1',
    nowFn: () => currentNow,
    fetchFn: undefined,
  });

  const diaryManager = new ProgramLinkManager({
    programId: 'diary',
    programName: '다이어리',
    deviceId: 'dev_diary_1',
    deviceName: '다이어리 앱',
    storageNamespace: 'diary1',
    nowFn: () => currentNow,
    fetchFn: undefined,
  });

  // 1-1. 만료 테스트
  const expiringOtp = await osManager.generateOneTimeAuthCode(5_000);
  assert.equal(expiringOtp.status, 'ACTIVE');

  // 6초 경과 후 만료 확인
  currentNow += 6_000;
  await assert.rejects(
    () => diaryManager.requestConnectionWithCode(expiringOtp.formattedCode, { timeoutMs: 500 }),
    (err: any) => err?.code === 'AUTH_CODE_EXPIRED'
  );

  // 1-2. 정상 인증번호 발급 및 1회 사용 후 재사용 차단 확인
  const validOtp = await osManager.generateOneTimeAuthCode(60_000);
  const requestPromise = diaryManager.requestConnectionWithCode(validOtp.code, { timeoutMs: 2000 });

  const incoming = osManager.getIncomingRequests();
  assert.equal(incoming.length, 1);
  await osManager.acceptIncomingRequest(incoming[0].requestId);
  const pairedConn = await requestPromise;
  assert.equal(pairedConn.remoteProgramId, 'cyber_rabbit_os');

  // 이미 사용된 인증번호로 재요청 시 AUTH_CODE_ALREADY_USED 반환
  await assert.rejects(
    () => diaryManager.requestConnectionWithCode(validOtp.code, { timeoutMs: 500 }),
    (err: any) => err?.code === 'AUTH_CODE_ALREADY_USED'
  );

  osManager.destroy();
  diaryManager.destroy();
});

test('2. 연결 요청 거절(Reject) 시 연결 미성립 및 인증번호 즉시 폐기 검증', async () => {
  setupMockStorage();

  const osManager = new ProgramLinkManager({
    programId: 'cyber_rabbit_os',
    programName: 'CyberRabbit OS',
    deviceId: 'dev_os_reject',
    deviceName: '메인 PC',
    storageNamespace: 'os_rej',
  });

  const diaryManager = new ProgramLinkManager({
    programId: 'diary',
    programName: '다이어리',
    deviceId: 'dev_diary_reject',
    deviceName: '태블릿 다이어리',
    storageNamespace: 'diary_rej',
  });

  const otp = await osManager.generateOneTimeAuthCode();
  const reqPromise = diaryManager.requestConnectionWithCode(otp.formattedCode, { timeoutMs: 2000 });

  const incoming = osManager.getIncomingRequests();
  assert.equal(incoming.length, 1);
  await osManager.rejectIncomingRequest(incoming[0].requestId);

  await assert.rejects(
    () => reqPromise,
    (err: any) => err?.code === 'CONNECTION_REJECTED'
  );

  assert.equal(osManager.getState().connections.length, 0);
  assert.equal(diaryManager.getState().connections.length, 0);

  // 거절된 인증번호 재사용 불가
  await assert.rejects(
    () => diaryManager.requestConnectionWithCode(otp.formattedCode, { timeoutMs: 500 }),
    (err: any) => err?.code === 'AUTH_CODE_ALREADY_USED'
  );

  osManager.destroy();
  diaryManager.destroy();
});

test('3. 연결 정보 영구 저장, 재시작 후 자동 복원 및 민감 인증 토큰 백업 분리 검증', async () => {
  const storage = setupMockStorage();

  // 민감 토큰 키는 일반 백업 대상에서 자동 제외되고, 일반 연동 레지스트리는 백업에 포함되는지 확인
  assert.equal(shouldExcludeLocalStorageKey(PROGRAM_LINK_AUTH_TOKENS_STORAGE_KEY), true);
  assert.equal(shouldExcludeIdbAppDataKey(PROGRAM_LINK_AUTH_TOKENS_IDB_KEY), true);
  assert.equal(shouldExcludeLocalStorageKey(PROGRAM_LINK_REGISTRY_STORAGE_KEY), false);
  assert.equal(shouldExcludeIdbAppDataKey(PROGRAM_LINK_REGISTRY_IDB_KEY), false);

  const osManager1 = new ProgramLinkManager({
    programId: 'cyber_rabbit_os',
    programName: 'CyberRabbit OS',
    deviceId: 'dev_os_persist',
    deviceName: '데스크톱 OS',
    storageNamespace: 'os_persist',
  });

  const diaryManager1 = new ProgramLinkManager({
    programId: 'diary',
    programName: '다이어리',
    deviceId: 'dev_diary_persist',
    deviceName: '다이어리 PC',
    storageNamespace: 'diary_persist',
  });

  const otp = await diaryManager1.generateOneTimeAuthCode();
  const connectPromise = osManager1.requestConnectionWithCode(otp.code, { timeoutMs: 2000 });
  const incoming = diaryManager1.getIncomingRequests();
  await diaryManager1.acceptIncomingRequest(incoming[0].requestId);
  await connectPromise;

  // 저장소에 레지스트리와 토큰이 분리 저장되었는지 확인
  const savedRegistryRaw = storage.getItem(`${PROGRAM_LINK_REGISTRY_STORAGE_KEY}_os_persist`);
  const savedTokensRaw = storage.getItem(`${PROGRAM_LINK_AUTH_TOKENS_STORAGE_KEY}_os_persist`);
  assert.ok(savedRegistryRaw);
  assert.ok(savedTokensRaw);
  assert.equal(savedRegistryRaw.includes('pltok_'), false, '일반 레지스트리에 민감 토큰이 포함되면 안 됩니다.');
  assert.equal(savedTokensRaw.includes('pltok_'), true, '전용 보안 토큰 저장소에 토큰이 저장되어야 합니다.');

  // 인스턴스 종료 후 재시작(재부팅 시뮬레이션)
  osManager1.destroy();
  diaryManager1.destroy();

  const osManagerRestarted = new ProgramLinkManager({
    programId: 'cyber_rabbit_os',
    programName: 'CyberRabbit OS',
    storageNamespace: 'os_persist',
  });
  const diaryManagerRestarted = new ProgramLinkManager({
    programId: 'diary',
    programName: '다이어리',
    storageNamespace: 'diary_persist',
  });

  const restoredConnections = osManagerRestarted.getState().connections;
  assert.equal(restoredConnections.length, 1);
  assert.equal(restoredConnections[0].remoteProgramId, 'diary');
  assert.equal(restoredConnections[0].remoteDeviceName, '다이어리 PC');

  // 인증번호 재입력 없이 즉시 상태 확인(Ping) 및 통신 가능 검증
  const liveStatus = await osManagerRestarted.checkConnectionStatus(
    restoredConnections[0].connectionId
  );
  assert.equal(liveStatus, 'CONNECTED');

  osManagerRestarted.destroy();
  diaryManagerRestarted.destroy();
});

test('4 & 6 & 7. 동일 기기 내 CyberRabbit OS <-> 다이어리 달력 데이터 조회 및 프로그램 실행 요청 검증', async () => {
  setupMockStorage();
  await saveDiaryEntries([]);

  const osManager = new ProgramLinkManager({
    programId: 'cyber_rabbit_os',
    programName: 'CyberRabbit OS',
    deviceId: 'dev_os_local',
    deviceName: 'CyberRabbit 데스크톱',
    storageNamespace: 'os_local',
  });

  const remoteDiaryEntries = [
    {
      id: 'remote-schedule-1',
      date: '2026-11-25',
      time: '14:00',
      title: '사이버 토끼 V1 연동 점검 회의',
      content: '다이어리 달력 데이터 연동 테스트',
      category: 'schedule',
    },
    {
      id: 'remote-schedule-2',
      date: '2026-11-26',
      time: '18:30',
      title: '원고 마감 일정',
      content: '아카이브 최종 검수',
      category: 'milestone',
    },
  ];

  let diaryLaunchedCount = 0;
  const diaryManager = new ProgramLinkManager({
    programId: 'diary',
    programName: '다이어리',
    deviceId: 'dev_diary_local',
    deviceName: '로컬 다이어리',
    storageNamespace: 'diary_local',
    customHandlers: {
      'diary.calendar.read': async () => ({
        entries: remoteDiaryEntries,
        exportedAt: Date.now(),
      }),
      'app.launch': async () => {
        diaryLaunchedCount += 1;
        return {
          launchState: 'LAUNCHED',
          platform: 'web',
        };
      },
    },
  });

  // 페어링
  const otp = await osManager.generateOneTimeAuthCode();
  const reqPromise = diaryManager.requestConnectionWithCode(otp.code);
  const incoming = osManager.getIncomingRequests();
  await osManager.acceptIncomingRequest(incoming[0].requestId);
  await reqPromise;

  // 6. 다이어리 달력 데이터 조회 테스트
  const calendarRes = await osManager.fetchConnectedDiaryCalendarData();
  assert.equal(calendarRes.ok, true);
  assert.equal(calendarRes.entryCount, 2);

  // OS 달력 저장소(readDiaryEntriesSync)에 실제로 반영되었는지 확인
  const osCalendarEntries = readDiaryEntriesSync();
  assert.equal(osCalendarEntries.length, 2);
  assert.equal(
    osCalendarEntries.some((e) => e.title === '사이버 토끼 V1 연동 점검 회의'),
    true
  );

  // 7. 연결된 다이어리 실행 요청 테스트
  const launchRes = await osManager.requestConnectedProgramLaunch('diary.launch');
  assert.equal(launchRes.ok, true);
  assert.equal(launchRes.launchState, 'LAUNCHED');
  assert.equal(diaryLaunchedCount, 1);

  osManager.destroy();
  diaryManager.destroy();
});

test('5. 다른 기기 및 다른 네트워크 간 Relay 서버 경유 연결, 달력 조회 및 OS 실행 제한 구분 검증', async () => {
  setupMockStorage();
  const relayHub = new ProgramLinkRelayHub();
  const mockFetch = createRelayMockFetch(relayHub);

  // 로컬 BroadcastChannel/인프로세스 버스를 거치지 않고 순수 Relay HTTP 통신만 수행하도록 시뮬레이션
  const pcOsManager = new ProgramLinkManager({
    programId: 'cyber_rabbit_os',
    programName: 'CyberRabbit OS',
    deviceId: 'dev_pc_os_relay',
    deviceName: '집 데스크톱 PC',
    platform: 'windows',
    storageNamespace: 'pc_os_relay',
    fetchFn: mockFetch,
    enableBroadcastChannel: false,
  });

  const mobileDiaryManager = new ProgramLinkManager({
    programId: 'diary',
    programName: '다이어리',
    deviceId: 'dev_mobile_diary_relay',
    deviceName: '외출용 모바일 다이어리',
    platform: 'android',
    storageNamespace: 'mobile_diary_relay',
    fetchFn: mockFetch,
    enableBroadcastChannel: false,
    allowBackgroundRemoteLaunch: false, // 모바일 OS 백그라운드 자동 실행 제한 시뮬레이션
    customHandlers: {
      'diary.calendar.read': async () => ({
        entries: [
          {
            id: 'mobile-entry-1',
            date: '2026-12-01',
            title: '모바일 외부 네트워크 일정',
            content: '릴레이 서버 경유 조회 성공',
            category: 'schedule',
          },
        ],
      }),
    },
  });

  // 인프로세스 버스 차단 후 순수 Relay 폴링으로 연결 검증
  const otp = await pcOsManager.generateOneTimeAuthCode();
  // sharedLocalOtps를 비워 mobileDiaryManager가 반드시 HTTP Relay(/otp/request)를 타도록 강제
  resetDefaultProgramLinkManagerForTests();

  const pairPromise = mobileDiaryManager.requestConnectionWithCode(otp.formattedCode, {
    timeoutMs: 3000,
  });

  // PC OS가 Relay를 폴링하여 연결 요청 수신 및 수락
  await new Promise((r) => setTimeout(r, 100));
  await pcOsManager.pollRelayOnce();
  const incoming = pcOsManager.getIncomingRequests();
  assert.equal(incoming.length, 1);
  assert.equal(incoming[0].transport, 'relay');

  await pcOsManager.acceptIncomingRequest(incoming[0].requestId);
  const mobilePairedConn = await pairPromise;
  assert.equal(mobilePairedConn.transport, 'relay');

  // 모바일 다이어리가 주기적으로 Relay 인박스를 폴링하는 환경 시뮬레이션
  const pollInterval = setInterval(() => {
    void mobileDiaryManager.pollRelayOnce();
  }, 60);

  try {
    const calRes = await pcOsManager.fetchConnectedDiaryCalendarData();
    assert.equal(calRes.ok, true);
    assert.equal(calRes.entryCount, 1);
    assert.equal(calRes.entries?.[0].title, '모바일 외부 네트워크 일정');

    // 모바일 OS 백그라운드 자동 실행 제한 시 요청 전달과 실제 실행 제한(REMOTE_LAUNCH_RESTRICTED) 구분 확인
    const launchRes = await pcOsManager.requestConnectedProgramLaunch('diary.launch');
    assert.equal(launchRes.ok, false);
    assert.equal(launchRes.launchState, 'REMOTE_LAUNCH_RESTRICTED');
    assert.equal(launchRes.errorCode, 'REMOTE_LAUNCH_RESTRICTED');
  } finally {
    clearInterval(pollInterval);
    pcOsManager.destroy();
    mobileDiaryManager.destroy();
  }
});

test('8 & 9 & 10. 동일 기능 다중 기기 중복 호출 방지, 기능별 연결 대상 변경 및 연결 해제 후 접근 차단 검증', async () => {
  setupMockStorage();

  const osManager = new ProgramLinkManager({
    programId: 'cyber_rabbit_os',
    programName: 'CyberRabbit OS',
    deviceId: 'dev_os_multi',
    deviceName: '메인 OS',
    storageNamespace: 'os_multi',
  });

  let pcDiaryQueryCount = 0;
  const pcDiary = new ProgramLinkManager({
    programId: 'diary',
    programName: '다이어리',
    deviceId: 'dev_diary_pc',
    deviceName: 'PC 다이어리',
    storageNamespace: 'diary_pc',
    customHandlers: {
      'diary.calendar.read': async () => {
        pcDiaryQueryCount += 1;
        return {
          entries: [{ id: 'pc-1', date: '2026-11-25', title: 'PC 다이어리 일정', content: '' }],
        };
      },
    },
  });

  let tabletDiaryQueryCount = 0;
  const tabletDiary = new ProgramLinkManager({
    programId: 'diary',
    programName: '다이어리',
    deviceId: 'dev_diary_tablet',
    deviceName: '태블릿 다이어리',
    storageNamespace: 'diary_tablet',
    customHandlers: {
      'diary.calendar.read': async () => {
        tabletDiaryQueryCount += 1;
        return {
          entries: [{ id: 'tab-1', date: '2026-11-25', title: '태블릿 다이어리 일정', content: '' }],
        };
      },
    },
  });

  // 1) PC 다이어리 연결
  const otp1 = await osManager.generateOneTimeAuthCode();
  const p1 = pcDiary.requestConnectionWithCode(otp1.code);
  await osManager.acceptIncomingRequest(osManager.getIncomingRequests()[0].requestId);
  await p1;

  // 2) 태블릿 다이어리 추가 연결
  const otp2 = await osManager.generateOneTimeAuthCode();
  const p2 = tabletDiary.requestConnectionWithCode(otp2.code);
  await osManager.acceptIncomingRequest(osManager.getIncomingRequests()[0].requestId);
  await p2;

  const conns = osManager.getState().connections;
  assert.equal(conns.length, 2, '2대의 다이어리 기기가 모두 연결 목록에 등록되어야 합니다.');

  const pcConn = conns.find((c) => c.remoteDeviceId === 'dev_diary_pc')!;
  const tabletConn = conns.find((c) => c.remoteDeviceId === 'dev_diary_tablet')!;

  // 8. 최초 연결된 PC 다이어리가 기본 대상으로 지정되어 있으며, 태블릿 다이어리가 추가 연결되어도 기존 대상을 덮어쓰지 않고 단일 대상만 호출함
  assert.equal(
    osManager.getFeatureTargetConnection('diary.calendar.read')?.connectionId,
    pcConn.connectionId
  );

  const res1 = await osManager.fetchConnectedDiaryCalendarData();
  assert.equal(res1.ok, true);
  assert.equal(pcDiaryQueryCount, 1);
  assert.equal(tabletDiaryQueryCount, 0, '지정되지 않은 태블릿 다이어리로 중복 요청이 전송되면 안 됩니다.');
  assert.equal(res1.entries?.[0].title, 'PC 다이어리 일정');

  // 9. 기능별 연결 대상을 '태블릿 다이어리'로 변경 후 조회 시 태블릿 다이어리로만 요청이 전달됨
  osManager.setFeatureTarget('diary.calendar.read', tabletConn.connectionId);
  assert.equal(
    osManager.getFeatureTargetConnection('diary.calendar.read')?.connectionId,
    tabletConn.connectionId
  );

  const res2 = await osManager.fetchConnectedDiaryCalendarData();
  assert.equal(res2.ok, true);
  assert.equal(pcDiaryQueryCount, 1, '대상 변경 후 이전 PC 다이어리로 요청이 전송되면 안 됩니다.');
  assert.equal(tabletDiaryQueryCount, 1, '변경된 태블릿 다이어리로만 요청이 전송되어야 합니다.');
  assert.equal(res2.entries?.[0].title, '태블릿 다이어리 일정');

  // 10. 태블릿 다이어리 연결 해제 시 기능 대상에서 즉시 제거되고 이후 접근이 차단됨
  await osManager.disconnectConnection(tabletConn.connectionId);
  assert.equal(osManager.getFeatureTargetConnection('diary.calendar.read'), null);

  const resAfterDisconnect = await osManager.fetchConnectedDiaryCalendarData();
  assert.equal(resAfterDisconnect.ok, false);
  assert.equal(resAfterDisconnect.errorCode, 'TARGET_NOT_CONFIGURED');

  osManager.destroy();
  pcDiary.destroy();
  tabletDiary.destroy();
});

test('11. 인증번호 숫자 6자리 형식 통일, 영문·하이픈·특수문자 거부 및 앞자리 0 보존 검증', async () => {
  setupMockStorage();
  const relayHub = new ProgramLinkRelayHub();
  const mockFetch = createRelayMockFetch(relayHub);

  const osManager = new ProgramLinkManager({
    programId: 'cyber_rabbit_os',
    programName: 'CyberRabbit OS',
    deviceId: 'dev_os_num_otp',
    deviceName: 'OS 데스크톱',
    storageNamespace: 'os_num_otp',
    fetchFn: mockFetch,
    enableBroadcastChannel: false,
  });

  const diaryManager = new ProgramLinkManager({
    programId: 'diary',
    programName: '다이어리',
    deviceId: 'dev_diary_num_otp',
    deviceName: '모바일 다이어리',
    storageNamespace: 'diary_num_otp',
    fetchFn: mockFetch,
    enableBroadcastChannel: false,
  });

  // 11-1. 생성되는 인증번호는 항상 하이픈/영문/특수문자 없는 숫자 6자리여야 함
  for (let i = 0; i < 20; i++) {
    const generated = await osManager.generateOneTimeAuthCode();
    assert.match(generated.code, /^\d{6}$/, 'code는 숫자 6자리여야 합니다.');
    assert.equal(generated.formattedCode, generated.code, 'formattedCode에도 하이픈이 포함되면 안 됩니다.');
  }

  // 11-2. 영문, 하이픈, 특수문자, 6자리 미만/초과 입력 시 AUTH_CODE_INVALID 반환
  for (const invalidCode of ['482-910', 'A82910', '48291!', '48291', '4829101', '']) {
    await assert.rejects(
      () => diaryManager.requestConnectionWithCode(invalidCode, { timeoutMs: 500 }),
      (err: any) => err?.code === 'AUTH_CODE_INVALID'
    );
  }

  // 11-3. 앞자리가 0인 숫자 6자리 인증번호(예: 004829) 등록 및 연결 요청/수락 정상 처리 확인
  const leadingZeroOtp = '004829';
  const now = Date.now();
  relayHub.registerOtp({
    code: leadingZeroOtp,
    formattedCode: leadingZeroOtp,
    issuer: diaryManager.getLocalEndpoint(),
    issuedAt: now,
    expiresAt: now + 300_000,
  });

  const pairingReq = relayHub.requestConnection({
    code: leadingZeroOtp,
    requester: osManager.getLocalEndpoint(),
  });
  assert.equal(pairingReq.code, '004829');
  assert.equal(pairingReq.status, 'PENDING');

  const accepted = relayHub.decidePairingRequest({
    requestId: pairingReq.requestId,
    issuerDeviceId: diaryManager.getLocalEndpoint().deviceId,
    accept: true,
  });
  assert.equal(accepted.status, 'ACCEPTED');
  assert.ok(accepted.connectionId);
  assert.ok(accepted.authToken);

  osManager.destroy();
  diaryManager.destroy();
});
