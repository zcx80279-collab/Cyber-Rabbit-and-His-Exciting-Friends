import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CURRENT_PROGRAM_CATEGORY,
  CURRENT_PROGRAM_ID,
  CURRENT_PROGRAM_NAME,
  GoogleProgramLinkV2Manager,
  PROGRAM_LINK_V2_DEVICE_INFO_KEY,
  generateUniqueSixDigitCode,
  getOrCreateLocalDeviceIdentity,
  isValidSixDigitUniqueCode,
  mergeAccountBucketsV2,
} from '../src/utils/googleProgramLinkV2';
import {
  shouldExcludeIdbAppDataKey,
  shouldExcludeLocalStorageKey,
} from '../src/utils/localBackupSchema';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

test('6-digit unique code generator preserves leading zeros and prevents duplicates', () => {
  // Leading zero generation test: 0.004219 * 1000000 = 4219 -> "004219"
  const leadingZeroCode = generateUniqueSixDigitCode([], () => 0.004219);
  assert.equal(leadingZeroCode, '004219');
  assert.equal(isValidSixDigitUniqueCode(leadingZeroCode), true);

  // All zero test: 0 -> "000000"
  const allZeroCode = generateUniqueSixDigitCode([], () => 0);
  assert.equal(allZeroCode, '000000');
  assert.equal(isValidSixDigitUniqueCode(allZeroCode), true);

  // Duplicate prevention test: if "004219" is already used, must pick the next non-colliding code
  const seq = [0.004219, 0.004219, 0.081234];
  let idx = 0;
  const deduplicated = generateUniqueSixDigitCode(['004219'], () => seq[idx++] ?? 0.5);
  assert.equal(deduplicated, '081234');
  assert.notEqual(deduplicated, '004219');
});

test('first registration generates fixed 6-digit code and repeated registration or restart keeps the exact same code', async () => {
  const storage = new MemoryStorage();
  const rngValues = [0.039104, 0.777777, 0.888888];
  let callIdx = 0;

  const manager1 = new GoogleProgramLinkV2Manager({
    storage,
    enableDriveSync: false,
    randomFn: () => rngValues[callIdx++] ?? 0.5,
  });

  const account = { email: 'rabbit.user@gmail.com', uid: 'uid-rabbit-1' };

  // 1. First registration
  const firstReg = await manager1.registerCurrentProgram(account, {
    customDeviceName: '메인 Windows 데스크톱',
    syncDrive: false,
  });
  assert.equal(firstReg.createdNew, true);
  assert.equal(firstReg.entry.uniqueCode, '039104'); // leading zero preserved!
  assert.equal(firstReg.entry.programId, CURRENT_PROGRAM_ID);
  assert.equal(firstReg.entry.programCategory, CURRENT_PROGRAM_CATEGORY);
  assert.equal(firstReg.entry.programName, CURRENT_PROGRAM_NAME);
  assert.equal(firstReg.entry.deviceName, '메인 Windows 데스크톱');

  // 2. Repeated registration attempt (must NOT generate a new code)
  const secondReg = await manager1.registerCurrentProgram(account, {
    syncDrive: false,
  });
  assert.equal(secondReg.createdNew, false);
  assert.equal(secondReg.entry.uniqueCode, '039104');
  assert.equal(secondReg.entry.deviceId, firstReg.entry.deviceId);
  assert.equal(secondReg.entry.registeredAt, firstReg.entry.registeredAt);

  // 3. Simulated app restart / reboot with a fresh manager instance reading persistent storage
  const managerAfterRestart = new GoogleProgramLinkV2Manager({
    storage,
    enableDriveSync: false,
    randomFn: () => 0.999999,
  });

  const restoredReg = managerAfterRestart.getCurrentProgramRegistration(account.email);
  assert.ok(restoredReg);
  assert.equal(restoredReg.uniqueCode, '039104');
  assert.equal(restoredReg.deviceId, firstReg.entry.deviceId);

  const thirdRegAfterRestart = await managerAfterRestart.registerCurrentProgram(account, {
    syncDrive: false,
  });
  assert.equal(thirdRegAfterRestart.createdNew, false);
  assert.equal(thirdRegAfterRestart.entry.uniqueCode, '039104');
});

test('program identification, device grouping, single-target-per-feature selection, change, verification, and unlinking', async () => {
  const storage = new MemoryStorage();
  const manager = new GoogleProgramLinkV2Manager({
    storage,
    enableDriveSync: false,
    randomFn: () => 0.051200,
  });

  const email = 'cyberrabbit@gmail.com';
  await manager.registerCurrentProgram({ email, uid: 'uid-1' }, { syncDrive: false });

  // Register two Diary devices and one LoveyDoveyTalk device under the same Google account
  const diaryTablet = manager.registerCompanionProgramByCode({
    accountEmail: email,
    programId: 'cyber_diary',
    uniqueCode: '007312',
    deviceName: '갤럭시 탭 다이어리',
    osPlatform: 'Android',
    deviceId: 'dev-and-tablet1',
  });
  const diaryPhone = manager.registerCompanionProgramByCode({
    accountEmail: email,
    programId: 'cyber_diary',
    uniqueCode: '482019',
    deviceName: '안드로이드 폰 다이어리',
    osPlatform: 'Android',
    deviceId: 'dev-and-phone2',
  });
  const talkPhone = manager.registerCompanionProgramByCode({
    accountEmail: email,
    programId: 'lovey_dovey_talk',
    uniqueCode: '093811',
    deviceName: '안드로이드 폰 러비러비톡',
    osPlatform: 'Android',
    deviceId: 'dev-and-phone2',
  });

  assert.equal(diaryTablet.programCategory, 'DIARY');
  assert.equal(talkPhone.programCategory, 'TALK');

  // Duplicate code across different programs in the same Google account must be rejected
  assert.throws(() => {
    manager.registerCompanionProgramByCode({
      accountEmail: email,
      programId: 'lovey_dovey_talk',
      uniqueCode: '007312',
      deviceName: '중복 코드 시도 기기',
      osPlatform: 'Windows',
    });
  }, /중복 번호는 사용할 수 없습니다/);

  // Device grouping check: dev-and-phone2 has both Diary and Talk programs
  const groups = manager.getRegisteredProgramsGroupedByDevice(email);
  assert.equal(groups.length, 3); // current OS device, tablet1, phone2
  const phone2Group = groups.find((g) => g.deviceId === 'dev-and-phone2');
  assert.ok(phone2Group);
  assert.equal(phone2Group.programs.length, 2);

  // Single target selection for 'diary': select tablet first
  const link1 = manager.selectLinkTarget({
    accountEmail: email,
    slot: 'diary',
    targetUniqueCode: '007312',
  });
  assert.equal(link1.targetUniqueCode, '007312');
  assert.equal(link1.targetDeviceName, '갤럭시 탭 다이어리');

  // Change 'diary' target to phone2: must replace the single target for 'diary'
  const link2 = manager.selectLinkTarget({
    accountEmail: email,
    slot: 'diary',
    targetUniqueCode: diaryPhone.uniqueCode,
  });
  assert.equal(link2.targetUniqueCode, '482019');
  assert.equal(link2.targetDeviceName, '안드로이드 폰 다이어리');

  const currentLinks = manager.getLinkedTargets(email);
  assert.equal(currentLinks.diary?.targetUniqueCode, '482019');

  // Link 'talk' slot to talkPhone
  const talkLink = manager.selectLinkTarget({
    accountEmail: email,
    slot: 'talk',
    targetUniqueCode: '093811',
  });
  assert.equal(talkLink.targetUniqueCode, '093811');

  // Verify connection status
  const verifyRes = await manager.verifyTargetConnection(email, 'diary', { syncDrive: false });
  assert.equal(verifyRes.ok, true);
  assert.equal(verifyRes.target?.targetUniqueCode, '482019');

  // Unlink 'diary'
  const unlinked = manager.unlinkTarget(email, 'diary');
  assert.equal(unlinked, true);
  assert.equal(manager.getLinkedTargets(email).diary, undefined);
  // 'talk' remains linked and persisted across restart
  const restartedManager = new GoogleProgramLinkV2Manager({
    storage,
    enableDriveSync: false,
  });
  assert.equal(restartedManager.getLinkedTargets(email).talk?.targetUniqueCode, '093811');
});

test('mergeAccountBucketsV2 preserves earliest fixed uniqueCode for the same registrationKey', () => {
  const remoteBucket = {
    accountEmail: 'user@example.com',
    updatedAt: '2026-11-25T01:00:00.000Z',
    programs: [
      {
        registrationKey: 'user@example.com::cyberrabbit_os::dev-win-1',
        accountEmail: 'user@example.com',
        programId: 'cyberrabbit_os' as const,
        programCategory: 'OS' as const,
        programName: 'CyberRabbit OS',
        deviceId: 'dev-win-1',
        deviceName: '기존 PC',
        osPlatform: 'Windows' as const,
        uniqueCode: '001234',
        registeredAt: '2026-11-20T00:00:00.000Z',
        lastSeenAt: '2026-11-20T00:00:00.000Z',
      },
    ],
    linksBySource: {},
  };

  const localBucket = {
    accountEmail: 'user@example.com',
    updatedAt: '2026-11-25T02:00:00.000Z',
    programs: [
      {
        registrationKey: 'user@example.com::cyberrabbit_os::dev-win-1',
        accountEmail: 'user@example.com',
        programId: 'cyberrabbit_os' as const,
        programCategory: 'OS' as const,
        programName: 'CyberRabbit OS',
        deviceId: 'dev-win-1',
        deviceName: '이름 변경된 PC',
        osPlatform: 'Windows' as const,
        uniqueCode: '999999',
        registeredAt: '2026-11-25T02:00:00.000Z',
        lastSeenAt: '2026-11-25T02:00:00.000Z',
      },
    ],
    linksBySource: {},
  };

  const merged = mergeAccountBucketsV2(localBucket, remoteBucket);
  assert.equal(merged.programs.length, 1);
  // Original fixed uniqueCode '001234' is preserved while newer deviceName is kept
  assert.equal(merged.programs[0].uniqueCode, '001234');
  assert.equal(merged.programs[0].deviceName, '이름 변경된 PC');
});

test('removeConnectedDevice revokes both sides, prevents resurrection on merge, halts authorization, and allows 6-digit re-linking', async () => {
  const storage = new MemoryStorage();
  const manager = new GoogleProgramLinkV2Manager({
    storage,
    enableDriveSync: false,
    randomFn: () => 0.042819,
  });

  const email = 'mutual@example.com';
  const osReg = await manager.registerCurrentProgram(
    { email, uid: 'uid-mutual' },
    { customDeviceName: '메인 PC', syncDrive: false }
  );
  assert.equal(osReg.entry.uniqueCode, '042819');

  const diaryEntry = manager.registerCompanionProgramByCode({
    accountEmail: email,
    programId: 'cyber_diary',
    uniqueCode: '007312',
    deviceName: '갤럭시 탭 다이어리',
    osPlatform: 'Android',
    deviceId: 'dev-and-tab-diary',
  });

  manager.selectLinkTarget({
    accountEmail: email,
    slot: 'diary',
    targetUniqueCode: diaryEntry.uniqueCode,
  });

  // Active link should authorize diary sync & remote actions
  assert.equal(manager.isFeatureLinkAuthorized(email, 'diary').authorized, true);

  // Snapshot stale remote bucket BEFORE deletion to simulate stale cloud data
  const staleStoreBeforeDelete = JSON.parse(
    storage.getItem('cyberrabbit_program_link_v2_state') || '{}'
  );
  const staleBucketBeforeDelete = staleStoreBeforeDelete.accounts[email];
  // Confirm reverse link was also created for companion Diary
  assert.equal(
    staleBucketBeforeDelete.linksBySource['cyber_diary::dev-and-tab-diary']?.os_peer?.targetUniqueCode,
    '042819'
  );

  // Delete connected Diary device
  const delRes = await manager.removeConnectedDevice({
    accountEmail: email,
    registrationKey: diaryEntry.registrationKey,
    syncDrive: false,
  });
  assert.equal(delRes.ok, true);
  assert.deepEqual(delRes.revokedSlots, ['diary']);
  assert.equal(manager.getLinkedTargets(email).diary, undefined);
  assert.equal(manager.isFeatureLinkAuthorized(email, 'diary').authorized, false);
  assert.equal(manager.isFeatureLinkAuthorized(email, 'diary').status, 'revoked');

  // Verify both forward & reverse links were removed and revoked in persisted bucket
  const storeAfterDelete = JSON.parse(
    storage.getItem('cyberrabbit_program_link_v2_state') || '{}'
  );
  const bucketAfterDelete = storeAfterDelete.accounts[email];
  assert.equal(bucketAfterDelete.programs.some((p: any) => p.uniqueCode === '007312'), false);
  assert.equal(bucketAfterDelete.linksBySource['cyber_diary::dev-and-tab-diary'], undefined);
  assert.ok(bucketAfterDelete.removedPrograms[diaryEntry.registrationKey]);
  assert.ok(bucketAfterDelete.revokedLinks['cyber_diary::dev-and-tab-diary::os_peer']);

  // Merging with stale remote bucket MUST NOT resurrect the deleted device or revoked link!
  const mergedWithStale = mergeAccountBucketsV2(bucketAfterDelete, staleBucketBeforeDelete);
  assert.equal(mergedWithStale.programs.some((p) => p.uniqueCode === '007312'), false);
  assert.equal(mergedWithStale.linksBySource['cyber_diary::dev-and-tab-diary'], undefined);
  const osSourceKey = `cyberrabbit_os::${osReg.entry.deviceId}`;
  assert.equal(mergedWithStale.linksBySource[osSourceKey]?.diary, undefined);

  // Re-linking with the exact same 6-digit code MUST work cleanly and preserve 1-device-per-app policy
  const reRegistered = manager.registerCompanionProgramByCode({
    accountEmail: email,
    programId: 'cyber_diary',
    uniqueCode: '007312',
    deviceName: '갤럭시 탭 다이어리',
    osPlatform: 'Android',
    deviceId: 'dev-and-tab-diary',
  });
  assert.equal(reRegistered.uniqueCode, '007312');

  const reLinked = manager.selectLinkTarget({
    accountEmail: email,
    slot: 'diary',
    targetUniqueCode: '007312',
  });
  assert.equal(reLinked.targetUniqueCode, '007312');
  assert.equal(manager.isFeatureLinkAuthorized(email, 'diary').authorized, true);
});

test('individual deletion of legacy/unused devices (including same-name older version) isolates other connected devices and user data', async () => {
  const storage = new MemoryStorage();
  // Seed user data to prove complete separation between device deletion and user data
  const diaryUserData = JSON.stringify({
    entries: [{ id: 'sch-1', date: '2026-11-26', title: '중요한 개인 일정', category: 'schedule' }],
  });
  const archiveUserData = JSON.stringify([{ id: 'arc-1', title: '아카이브 기록' }]);
  storage.setItem('omnis_diary_entries_v1', diaryUserData);
  storage.setItem('cyberrabbit_archive_entries_v1', archiveUserData);

  const manager = new GoogleProgramLinkV2Manager({
    storage,
    enableDriveSync: false,
    osPlatformOverride: 'Android',
    randomFn: () => 0.042819,
  });

  const email = 'cleanup@example.com';
  const currentOs = await manager.registerCurrentProgram(
    { email, uid: 'uid-cleanup' },
    { customDeviceName: '내 갤럭시 탭 S9', syncDrive: false }
  );

  // Older previous-version OS registration sharing the EXACT same deviceName but a different deviceId
  const legacyOs = manager.registerCompanionProgramByCode({
    accountEmail: email,
    programId: 'cyberrabbit_os',
    uniqueCode: '112233',
    deviceName: '내 갤럭시 탭 S9',
    osPlatform: 'Android',
    deviceId: 'dev-and-legacy-old-apk',
  });

  // Currently active Diary and Talk devices
  const activeDiary = manager.registerCompanionProgramByCode({
    accountEmail: email,
    programId: 'cyber_diary',
    uniqueCode: '007312',
    deviceName: '메인 다이어리 폰',
    osPlatform: 'Android',
    deviceId: 'dev-and-active-diary',
  });
  const activeTalk = manager.registerCompanionProgramByCode({
    accountEmail: email,
    programId: 'lovey_dovey_talk',
    uniqueCode: '093811',
    deviceName: '러비러비톡 태블릿',
    osPlatform: 'Android',
    deviceId: 'dev-and-active-talk',
  });

  // Unused uninstalled Diary device (offline / app deleted)
  const unusedUninstalledDiary = manager.registerCompanionProgramByCode({
    accountEmail: email,
    programId: 'cyber_diary',
    uniqueCode: '554433',
    deviceName: '삭제된 구형 폰',
    osPlatform: 'Android',
    deviceId: 'dev-and-uninstalled-old',
  });

  manager.selectLinkTarget({ accountEmail: email, slot: 'diary', targetUniqueCode: activeDiary.uniqueCode });
  manager.selectLinkTarget({ accountEmail: email, slot: 'talk', targetUniqueCode: activeTalk.uniqueCode });

  // 1. Delete legacy duplicate OS registration individually (by registrationKey)
  const delLegacy = await manager.removeConnectedDevice({
    accountEmail: email,
    registrationKey: legacyOs.registrationKey,
    syncDrive: false,
  });
  assert.equal(delLegacy.ok, true);
  assert.equal(delLegacy.removedPrograms.length, 1);
  assert.equal(delLegacy.removedPrograms[0].deviceId, 'dev-and-legacy-old-apk');

  // 2. Delete unused/uninstalled Diary device while offline
  const delUnused = await manager.removeConnectedDevice({
    accountEmail: email,
    registrationKey: unusedUninstalledDiary.registrationKey,
    syncDrive: false,
  });
  assert.equal(delUnused.ok, true);
  assert.equal(delUnused.removedPrograms.length, 1);
  assert.equal(delUnused.removedPrograms[0].uniqueCode, '554433');

  // Verify ONLY selected legacy & unused devices were removed; current OS + active Diary + active Talk remain 100% intact
  const remaining = manager.getRegisteredPrograms(email);
  assert.equal(remaining.some((p) => p.deviceId === 'dev-and-legacy-old-apk'), false);
  assert.equal(remaining.some((p) => p.deviceId === 'dev-and-uninstalled-old'), false);
  assert.equal(remaining.some((p) => p.deviceId === currentOs.entry.deviceId), true);
  assert.equal(remaining.some((p) => p.uniqueCode === '007312'), true);
  assert.equal(remaining.some((p) => p.uniqueCode === '093811'), true);

  assert.equal(manager.isFeatureLinkAuthorized(email, 'diary').authorized, true);
  assert.equal(manager.isFeatureLinkAuthorized(email, 'talk').authorized, true);
  assert.equal(manager.getLinkedTargets(email).diary?.targetUniqueCode, '007312');
  assert.equal(manager.getLinkedTargets(email).talk?.targetUniqueCode, '093811');

  // Verify offline deletion queued pendingDriveSync for automatic cloud flush on reconnection
  const persisted = JSON.parse(storage.getItem('cyberrabbit_program_link_v2_state') || '{}');
  assert.equal(persisted.accounts[email].pendingDriveSync, true);

  // Verify user data is 100% untouched (complete separation from device deletion)
  assert.equal(storage.getItem('omnis_diary_entries_v1'), diaryUserData);
  assert.equal(storage.getItem('cyberrabbit_archive_entries_v1'), archiveUserData);
});

test('deleted device NEVER reappears on merge even with future lastSeenAt clock skew or stale cloud snapshots', () => {
  const email = 'tombstone@example.com';
  const removedAt = '2026-11-25T10:00:00.000Z';

  const localBucket = {
    accountEmail: email,
    updatedAt: removedAt,
    programs: [],
    linksBySource: {},
    removedPrograms: {
      [`${email}::cyber_diary::dev-and-old-phone`]: {
        registrationKey: `${email}::cyber_diary::dev-and-old-phone`,
        programId: 'cyber_diary' as const,
        deviceId: 'dev-and-old-phone',
        uniqueCode: '654321',
        removedAt,
      },
    },
    revokedLinks: {},
  };

  // Remote Drive still holds the deleted device with a FAR-FUTURE lastSeenAt (clock skew / stale old app)
  const staleRemoteWithClockSkew = {
    accountEmail: email,
    updatedAt: '2035-01-01T00:00:00.000Z',
    programs: [
      {
        registrationKey: `${email}::cyber_diary::dev-and-old-phone`,
        accountEmail: email,
        programId: 'cyber_diary' as const,
        programCategory: 'DIARY' as const,
        programName: '사이버 다이어리',
        deviceId: 'dev-and-old-phone',
        deviceName: '오프라인 구형 폰',
        osPlatform: 'Android' as const,
        uniqueCode: '654321',
        registeredAt: '2026-11-01T00:00:00.000Z',
        lastSeenAt: '2035-01-01T00:00:00.000Z',
      },
    ],
    linksBySource: {},
  };

  const merged = mergeAccountBucketsV2(localBucket, staleRemoteWithClockSkew);
  assert.equal(merged.programs.length, 0);
  assert.equal(merged.programs.some((p) => p.uniqueCode === '654321'), false);
});

test('APK update preserves unique deviceId, custom deviceName, fixed 6-digit code, and links without creating duplicate devices', async () => {
  // Simulated Android native SharedPreferences that survives APK updates even if WebView localStorage is reset
  const nativePrefs = {
    identityPayload: null as string | null,
    registryPayload: null as string | null,
  };
  const nativeBridge = {
    loadSnapshot: async () =>
      nativePrefs.identityPayload || nativePrefs.registryPayload
        ? {
            identityPayload: nativePrefs.identityPayload,
            registryPayload: nativePrefs.registryPayload,
          }
        : null,
    saveSnapshot: async (opts: { identityPayload?: string; registryPayload?: string }) => {
      if (opts.identityPayload !== undefined) nativePrefs.identityPayload = opts.identityPayload;
      if (opts.registryPayload !== undefined) nativePrefs.registryPayload = opts.registryPayload;
      return true;
    },
  };

  const email = 'apkupdate@example.com';

  // --- Before APK update (v1.0.0) ---
  const storageBeforeUpdate = new MemoryStorage();
  const managerBefore = new GoogleProgramLinkV2Manager({
    storage: storageBeforeUpdate,
    enableDriveSync: false,
    nativeBridge,
    osPlatformOverride: 'Android',
    randomFn: () => 0.012345,
  });

  const regBefore = await managerBefore.registerCurrentProgram(
    { email, uid: 'uid-apk' },
    { customDeviceName: '내 갤럭시 탭 울트라', syncDrive: false }
  );
  assert.equal(regBefore.createdNew, true);
  assert.equal(regBefore.entry.uniqueCode, '012345');
  assert.equal(regBefore.entry.deviceName, '내 갤럭시 탭 울트라');

  // Verify deviceId stays identical when renaming deviceName (unique ID separate from display name)
  const renamed = managerBefore.renameCurrentDevice('태블릿 작업실 메인', email);
  assert.equal(renamed.deviceId, regBefore.entry.deviceId);
  assert.equal(renamed.deviceName, '태블릿 작업실 메인');
  assert.equal(managerBefore.getCurrentProgramRegistration(email)?.uniqueCode, '012345');

  // Link a Diary companion before APK update
  managerBefore.registerCompanionProgramByCode({
    accountEmail: email,
    programId: 'cyber_diary',
    uniqueCode: '007312',
    deviceName: '사이버 다이어리 폰',
    osPlatform: 'Android',
    deviceId: 'dev-and-diary-phone',
  });
  managerBefore.selectLinkTarget({ accountEmail: email, slot: 'diary', targetUniqueCode: '007312' });

  // --- Simulated APK Update (v1.0.1): WebView localStorage is completely wiped! ---
  const freshStorageAfterApkUpdate = new MemoryStorage();
  const managerAfterUpdate = new GoogleProgramLinkV2Manager({
    storage: freshStorageAfterApkUpdate,
    enableDriveSync: false,
    nativeBridge,
    osPlatformOverride: 'Android',
    randomFn: () => 0.999999,
  });

  // Even if UI calls getDeviceIdentity() synchronously before async hydration completes,
  // calling registerCurrentProgram() MUST await ensureHydrated() and restore the original deviceId!
  const tempPreHydrationIdentity = managerAfterUpdate.getDeviceIdentity();
  assert.notEqual(tempPreHydrationIdentity.deviceId, regBefore.entry.deviceId);

  const regAfterUpdate = await managerAfterUpdate.registerCurrentProgram(
    { email, uid: 'uid-apk' },
    { customDeviceName: 'Android 디바이스', syncDrive: false }
  );

  // Exact original deviceId, fixed 6-digit code, custom deviceName, and active Diary link MUST be preserved!
  assert.equal(regAfterUpdate.createdNew, false);
  assert.equal(regAfterUpdate.entry.deviceId, regBefore.entry.deviceId);
  assert.equal(regAfterUpdate.entry.uniqueCode, '012345');
  assert.equal(regAfterUpdate.entry.deviceName, '태블릿 작업실 메인');
  assert.equal(managerAfterUpdate.getDeviceIdentity().deviceId, regBefore.entry.deviceId);
  assert.equal(managerAfterUpdate.getDeviceIdentity().deviceName, '태블릿 작업실 메인');

  // ZERO duplicate OS device registrations!
  const osRegistrations = managerAfterUpdate
    .getRegisteredPrograms(email)
    .filter((p) => p.programId === 'cyberrabbit_os');
  assert.equal(osRegistrations.length, 1);

  // Active Diary link survives APK update intact!
  assert.equal(managerAfterUpdate.getLinkedTargets(email).diary?.targetUniqueCode, '007312');
  assert.equal(managerAfterUpdate.isFeatureLinkAuthorized(email, 'diary').authorized, true);
});

test('mergeAccountBucketsV2 preserves existing custom deviceName against newer generic platform default name', () => {
  const email = 'devicename@example.com';
  const existingCustomBucket = {
    accountEmail: email,
    updatedAt: '2026-11-20T00:00:00.000Z',
    programs: [
      {
        registrationKey: `${email}::cyberrabbit_os::dev-and-tab1`,
        accountEmail: email,
        programId: 'cyberrabbit_os' as const,
        programCategory: 'OS' as const,
        programName: 'CyberRabbit OS',
        deviceId: 'dev-and-tab1',
        deviceName: '거실 갤럭시 탭',
        osPlatform: 'Android' as const,
        uniqueCode: '042819',
        registeredAt: '2026-11-20T00:00:00.000Z',
        lastSeenAt: '2026-11-20T00:00:00.000Z',
      },
    ],
    linksBySource: {},
  };

  const newerDefaultBucket = {
    accountEmail: email,
    updatedAt: '2026-11-25T12:00:00.000Z',
    programs: [
      {
        registrationKey: `${email}::cyberrabbit_os::dev-and-tab1`,
        accountEmail: email,
        programId: 'cyberrabbit_os' as const,
        programCategory: 'OS' as const,
        programName: 'CyberRabbit OS',
        deviceId: 'dev-and-tab1',
        deviceName: 'Android 디바이스',
        osPlatform: 'Android' as const,
        uniqueCode: '042819',
        registeredAt: '2026-11-20T00:00:00.000Z',
        lastSeenAt: '2026-11-25T12:00:00.000Z',
      },
    ],
    linksBySource: {},
  };

  const merged = mergeAccountBucketsV2(newerDefaultBucket, existingCustomBucket);
  assert.equal(merged.programs.length, 1);
  assert.equal(merged.programs[0].deviceName, '거실 갤럭시 탭');
});



test('device identity is excluded from backups and regenerated when OS platform mismatches', () => {
  assert.equal(shouldExcludeLocalStorageKey(PROGRAM_LINK_V2_DEVICE_INFO_KEY), true);
  assert.equal(shouldExcludeIdbAppDataKey(PROGRAM_LINK_V2_DEVICE_INFO_KEY), true);

  const storage = new MemoryStorage();
  const winIdentity = getOrCreateLocalDeviceIdentity(storage, 'Windows');
  assert.equal(winIdentity.osPlatform, 'Windows');
  assert.ok(winIdentity.deviceId.startsWith('dev-win-'));

  // If a Windows device identity was previously restored onto an Android device,
  // Android must generate its own distinct deviceId instead of reusing the Windows ID.
  const androidIdentity = getOrCreateLocalDeviceIdentity(storage, 'Android');
  assert.equal(androidIdentity.osPlatform, 'Android');
  assert.ok(androidIdentity.deviceId.startsWith('dev-and-'));
  assert.notEqual(androidIdentity.deviceId, winIdentity.deviceId);
});
