import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CURRENT_PROGRAM_CATEGORY,
  CURRENT_PROGRAM_ID,
  CURRENT_PROGRAM_NAME,
  GoogleProgramLinkV2Manager,
  generateUniqueSixDigitCode,
  isValidSixDigitUniqueCode,
  mergeAccountBucketsV2,
} from '../src/utils/googleProgramLinkV2';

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
