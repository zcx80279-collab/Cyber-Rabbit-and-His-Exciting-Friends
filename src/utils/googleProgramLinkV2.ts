import { ensureGoogleDriveAccessToken } from './googleDriveAuth';
import {
  downloadDriveBackupFileContent,
  ensureCyberDiaryBackupFolder,
  listDriveBackupFiles,
  uploadBackupJsonMultipart,
} from './googleDriveClient';
import { detectGoogleAuthDriver } from './googleAuthPlatform';

/**
 * CyberRabbit Ecosystem Program Link V2
 * Google 계정 기반 고정 6자리 고유번호 프로그램 등록 · 기기 식별 · 단일 대상 연결 관리 모듈
 */

export const PROGRAM_LINK_V2_SCHEMA_VERSION = 2 as const;
export const PROGRAM_LINK_V2_FORMAT = 'cyberrabbit-google-program-link-v2' as const;

export const PROGRAM_LINK_V2_DRIVE_FOLDER_NAME = 'CyberRabbit ProgramLink V2' as const;
export const PROGRAM_LINK_V2_DRIVE_FILE_NAME = 'CyberRabbit_ProgramLink_Registry_v2.json' as const;

export const PROGRAM_LINK_V2_LOCAL_STORAGE_KEY = 'cyberrabbit_program_link_v2_state' as const;
export const PROGRAM_LINK_V2_DEVICE_INFO_KEY = 'cyberrabbit_program_link_v2_device' as const;
export const PROGRAM_LINK_V2_IDB_APPDATA_KEY = 'cyberrabbit_program_link_v2_state' as const;
export const PROGRAM_LINK_V2_CHANGED_EVENT = 'cyberrabbit-program-link-v2-changed' as const;

export type RabbitProgramId = 'cyberrabbit_os' | 'cyber_diary' | 'lovey_dovey_talk';
export type RabbitProgramCategory = 'OS' | 'DIARY' | 'TALK';
export type RabbitOsPlatform = 'Windows' | 'Android' | 'Web';
export type ProgramLinkFeatureSlot = 'diary' | 'talk' | 'os_peer';

export interface RabbitProgramCatalogItem {
  programId: RabbitProgramId;
  category: RabbitProgramCategory;
  categoryKorean: 'OS' | '다이어리' | '러비러비톡';
  programName: string;
  description: string;
}

export const RABBIT_PROGRAM_CATALOG: Record<RabbitProgramId, RabbitProgramCatalogItem> = {
  cyberrabbit_os: {
    programId: 'cyberrabbit_os',
    category: 'OS',
    categoryKorean: 'OS',
    programName: 'CyberRabbit OS',
    description: '사이버 토끼 메인 데스크톱 · 모바일 OS 허브',
  },
  cyber_diary: {
    programId: 'cyber_diary',
    category: 'DIARY',
    categoryKorean: '다이어리',
    programName: '사이버 다이어리',
    description: '일정 · 달력 · 다이어리 기록 연동 프로그램',
  },
  lovey_dovey_talk: {
    programId: 'lovey_dovey_talk',
    category: 'TALK',
    categoryKorean: '러비러비톡',
    programName: '러비러비톡',
    description: '캐릭터 대화 · 메신저 연동 프로그램',
  },
};

export interface ProgramLinkFeatureSlotMeta {
  slot: ProgramLinkFeatureSlot;
  label: string;
  targetProgramId: RabbitProgramId;
  targetCategory: RabbitProgramCategory;
  targetCategoryKorean: 'OS' | '다이어리' | '러비러비톡';
  description: string;
}

export const PROGRAM_LINK_FEATURE_SLOTS: Record<ProgramLinkFeatureSlot, ProgramLinkFeatureSlotMeta> = {
  diary: {
    slot: 'diary',
    label: '다이어리 연동',
    targetProgramId: 'cyber_diary',
    targetCategory: 'DIARY',
    targetCategoryKorean: '다이어리',
    description: '일정·달력 데이터를 연동할 사이버 다이어리 기기 (단일 기기만 지정 가능)',
  },
  talk: {
    slot: 'talk',
    label: '러비러비톡 연동',
    targetProgramId: 'lovey_dovey_talk',
    targetCategory: 'TALK',
    targetCategoryKorean: '러비러비톡',
    description: '프로필·대화를 연동할 러비러비톡 기기 (단일 기기만 지정 가능)',
  },
  os_peer: {
    slot: 'os_peer',
    label: '서브 OS 기기 연동',
    targetProgramId: 'cyberrabbit_os',
    targetCategory: 'OS',
    targetCategoryKorean: 'OS',
    description: '다른 기기에 설치된 CyberRabbit OS와의 기기 간 연동 (단일 기기만 지정 가능)',
  },
};

/** 현재 실행 중인 프로그램은 CyberRabbit OS로 명확히 식별됨 */
export const CURRENT_PROGRAM_ID: RabbitProgramId = 'cyberrabbit_os';
export const CURRENT_PROGRAM_CATEGORY: RabbitProgramCategory = 'OS';
export const CURRENT_PROGRAM_NAME = 'CyberRabbit OS';

export interface LocalDeviceIdentityV2 {
  deviceId: string;
  deviceName: string;
  osPlatform: RabbitOsPlatform;
  createdAt: string;
}

export interface RegisteredProgramEntryV2 {
  registrationKey: string;
  accountEmail: string;
  accountUid?: string;
  programId: RabbitProgramId;
  programCategory: RabbitProgramCategory;
  programName: string;
  deviceId: string;
  deviceName: string;
  osPlatform: RabbitOsPlatform;
  /** 앞자리 0을 허용하는 숫자 6자리 고정 고유번호 (예: "042819") */
  uniqueCode: string;
  registeredAt: string;
  lastSeenAt: string;
}

export type ProgramLinkConnectionStatus =
  | 'verified'
  | 'connected-local'
  | 'unlinked'
  | 'account-disconnected'
  | 'target-missing';

export interface LinkedFeatureTargetV2 {
  slot: ProgramLinkFeatureSlot;
  targetProgramId: RabbitProgramId;
  targetCategory: RabbitProgramCategory;
  targetProgramName: string;
  targetDeviceId: string;
  targetDeviceName: string;
  targetOsPlatform: RabbitOsPlatform;
  targetUniqueCode: string;
  accountEmail: string;
  linkedAt: string;
  lastVerifiedAt: string;
  connectionStatus: ProgramLinkConnectionStatus;
  statusMessage: string;
}

export interface AccountProgramLinkBucketV2 {
  accountEmail: string;
  accountUid?: string;
  updatedAt: string;
  programs: RegisteredProgramEntryV2[];
  /**
   * 기기+프로그램별 연동 기능 단일 대상 매핑
   * key: `${sourceProgramId}::${sourceDeviceId}`
   */
  linksBySource: Record<string, Partial<Record<ProgramLinkFeatureSlot, LinkedFeatureTargetV2>>>;
}

export interface ProgramLinkV2PersistentStore {
  format: typeof PROGRAM_LINK_V2_FORMAT;
  version: typeof PROGRAM_LINK_V2_SCHEMA_VERSION;
  updatedAt: string;
  accounts: Record<string, AccountProgramLinkBucketV2>;
}

export interface DriveRegistrySyncResult {
  synced: boolean;
  driveFileId?: string;
  syncedAt?: string;
  message: string;
}

export interface RegisterProgramResultV2 {
  entry: RegisteredProgramEntryV2;
  createdNew: boolean;
  driveSync?: DriveRegistrySyncResult;
}

export interface VerifyConnectionResultV2 {
  slot: ProgramLinkFeatureSlot;
  ok: boolean;
  status: ProgramLinkConnectionStatus;
  verifiedAt: string;
  message: string;
  target: LinkedFeatureTargetV2 | null;
}

const SIX_DIGIT_CODE_REGEX = /^\d{6}$/;

/**
 * 앞자리 0을 포함한 숫자 6자리 고유번호 유효성 검사
 */
export function isValidSixDigitUniqueCode(code: unknown): code is string {
  return typeof code === 'string' && SIX_DIGIT_CODE_REGEX.test(code);
}

/**
 * 중복되지 않는 숫자 6자리 고유번호 생성 (000000 ~ 999999, 앞자리 0 허용)
 */
export function generateUniqueSixDigitCode(
  existingCodes: Iterable<string>,
  randomFn?: () => number
): string {
  const used = new Set<string>();
  for (const code of existingCodes) {
    if (isValidSixDigitUniqueCode(code)) {
      used.add(code);
    }
  }

  const pickRandomInt = (): number => {
    if (randomFn) {
      const r = randomFn();
      const clamped = Number.isFinite(r) ? Math.max(0, Math.min(0.999999, r)) : 0;
      return Math.floor(clamped * 1000000);
    }
    if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
      const arr = new Uint32Array(1);
      globalThis.crypto.getRandomValues(arr);
      return arr[0] % 1000000;
    }
    return Math.floor(Math.random() * 1000000);
  };

  for (let attempt = 0; attempt < 2000; attempt++) {
    const candidate = String(pickRandomInt()).padStart(6, '0');
    if (!used.has(candidate)) {
      return candidate;
    }
  }

  // Fallback linear scan if RNG collided repeatedly
  for (let i = 0; i < 1000000; i++) {
    const candidate = String(i).padStart(6, '0');
    if (!used.has(candidate)) {
      return candidate;
    }
  }

  throw new Error('사용 가능한 6자리 고유번호가 모두 소진되었습니다.');
}

export function normalizeAccountKey(email: string): string {
  return email.trim().toLowerCase();
}

export function buildRegistrationKey(
  accountEmail: string,
  programId: RabbitProgramId,
  deviceId: string
): string {
  return `${normalizeAccountKey(accountEmail)}::${programId}::${deviceId.trim()}`;
}

export function buildSourceLinkKey(programId: RabbitProgramId, deviceId: string): string {
  return `${programId}::${deviceId.trim()}`;
}

/**
 * 현재 실행 환경의 운영체제(Windows / Android / Web) 감지
 */
export function detectCurrentOsPlatform(): RabbitOsPlatform {
  const kind = detectGoogleAuthDriver().kind;
  if (kind === 'windows-electron') return 'Windows';
  if (kind === 'android-native') return 'Android';

  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return 'Android';
    if (/Windows/i.test(ua) && typeof window !== 'undefined' && (window as any).magicRabbitDesktop) {
      return 'Windows';
    }
  }
  return 'Web';
}

function getDefaultDeviceName(platform: RabbitOsPlatform): string {
  switch (platform) {
    case 'Windows':
      return 'Windows 데스크톱 PC';
    case 'Android':
      return 'Android 디바이스';
    default:
      return 'Web 브라우저 환경';
  }
}

function generateDeviceId(platform: RabbitOsPlatform): string {
  const prefix = platform === 'Windows' ? 'win' : platform === 'Android' ? 'and' : 'web';
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return `dev-${prefix}-${globalThis.crypto.randomUUID().slice(0, 12)}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36).slice(-4);
  return `dev-${prefix}-${ts}${rand}`;
}

/**
 * 설치 기기 식별자 및 기기 이름 조회·영구 보존
 */
export function getOrCreateLocalDeviceIdentity(storage?: Storage): LocalDeviceIdentityV2 {
  const targetStorage =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  const osPlatform = detectCurrentOsPlatform();

  if (targetStorage) {
    try {
      const raw = targetStorage.getItem(PROGRAM_LINK_V2_DEVICE_INFO_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<LocalDeviceIdentityV2>;
        if (
          parsed &&
          typeof parsed.deviceId === 'string' &&
          parsed.deviceId.trim().length > 0 &&
          typeof parsed.deviceName === 'string' &&
          parsed.deviceName.trim().length > 0
        ) {
          const validPlatform: RabbitOsPlatform =
            parsed.osPlatform === 'Windows' ||
            parsed.osPlatform === 'Android' ||
            parsed.osPlatform === 'Web'
              ? parsed.osPlatform
              : osPlatform;
          return {
            deviceId: parsed.deviceId.trim(),
            deviceName: parsed.deviceName.trim(),
            osPlatform: validPlatform,
            createdAt:
              typeof parsed.createdAt === 'string' && parsed.createdAt
                ? parsed.createdAt
                : new Date().toISOString(),
          };
        }
      }
    } catch {
      // Fall through to create a fresh device identity
    }
  }

  const created: LocalDeviceIdentityV2 = {
    deviceId: generateDeviceId(osPlatform),
    deviceName: getDefaultDeviceName(osPlatform),
    osPlatform,
    createdAt: new Date().toISOString(),
  };

  if (targetStorage) {
    try {
      targetStorage.setItem(PROGRAM_LINK_V2_DEVICE_INFO_KEY, JSON.stringify(created));
    } catch {
      // Ignore quota errors
    }
  }

  return created;
}

export function updateLocalDeviceName(
  nextDeviceName: string,
  storage?: Storage
): LocalDeviceIdentityV2 {
  const targetStorage =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  const current = getOrCreateLocalDeviceIdentity(targetStorage);
  const trimmed = nextDeviceName.trim();
  const updated: LocalDeviceIdentityV2 = {
    ...current,
    deviceName: trimmed || current.deviceName,
  };
  if (targetStorage) {
    try {
      targetStorage.setItem(PROGRAM_LINK_V2_DEVICE_INFO_KEY, JSON.stringify(updated));
    } catch {}
  }
  return updated;
}

function createEmptyStore(): ProgramLinkV2PersistentStore {
  return {
    format: PROGRAM_LINK_V2_FORMAT,
    version: PROGRAM_LINK_V2_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    accounts: {},
  };
}

function isValidProgramId(value: unknown): value is RabbitProgramId {
  return value === 'cyberrabbit_os' || value === 'cyber_diary' || value === 'lovey_dovey_talk';
}

function isValidOsPlatform(value: unknown): value is RabbitOsPlatform {
  return value === 'Windows' || value === 'Android' || value === 'Web';
}

function sanitizeRegisteredProgramEntry(raw: unknown): RegisteredProgramEntryV2 | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.accountEmail !== 'string' || !obj.accountEmail.trim()) return null;
  if (!isValidProgramId(obj.programId)) return null;
  if (typeof obj.deviceId !== 'string' || !obj.deviceId.trim()) return null;
  if (!isValidSixDigitUniqueCode(obj.uniqueCode)) return null;

  const catalog = RABBIT_PROGRAM_CATALOG[obj.programId];
  const osPlatform: RabbitOsPlatform = isValidOsPlatform(obj.osPlatform)
    ? obj.osPlatform
    : 'Web';
  const accountEmail = obj.accountEmail.trim();
  const deviceId = obj.deviceId.trim();
  const deviceName =
    typeof obj.deviceName === 'string' && obj.deviceName.trim()
      ? obj.deviceName.trim()
      : getDefaultDeviceName(osPlatform);

  return {
    registrationKey: buildRegistrationKey(accountEmail, obj.programId, deviceId),
    accountEmail,
    accountUid: typeof obj.accountUid === 'string' ? obj.accountUid : undefined,
    programId: obj.programId,
    programCategory: catalog.category,
    programName: catalog.programName,
    deviceId,
    deviceName,
    osPlatform,
    uniqueCode: obj.uniqueCode,
    registeredAt:
      typeof obj.registeredAt === 'string' && obj.registeredAt
        ? obj.registeredAt
        : new Date().toISOString(),
    lastSeenAt:
      typeof obj.lastSeenAt === 'string' && obj.lastSeenAt
        ? obj.lastSeenAt
        : new Date().toISOString(),
  };
}

export function parseProgramLinkV2Store(rawJson: string | null | undefined): ProgramLinkV2PersistentStore {
  if (!rawJson || typeof rawJson !== 'string') {
    return createEmptyStore();
  }
  try {
    const parsed = JSON.parse(rawJson) as Partial<ProgramLinkV2PersistentStore>;
    if (!parsed || typeof parsed !== 'object' || !parsed.accounts || typeof parsed.accounts !== 'object') {
      return createEmptyStore();
    }

    const accounts: Record<string, AccountProgramLinkBucketV2> = {};
    for (const [key, rawBucket] of Object.entries(parsed.accounts)) {
      if (!rawBucket || typeof rawBucket !== 'object') continue;
      const bucket = rawBucket as AccountProgramLinkBucketV2;
      const accountEmail =
        typeof bucket.accountEmail === 'string' && bucket.accountEmail.trim()
          ? bucket.accountEmail.trim()
          : key;
      const normKey = normalizeAccountKey(accountEmail);
      if (!normKey) continue;

      const rawPrograms = Array.isArray(bucket.programs) ? bucket.programs : [];
      const programs: RegisteredProgramEntryV2[] = [];
      const seenRegKeys = new Set<string>();
      const seenCodes = new Set<string>();

      for (const item of rawPrograms) {
        const clean = sanitizeRegisteredProgramEntry(item);
        if (!clean) continue;
        if (seenRegKeys.has(clean.registrationKey)) continue;
        if (seenCodes.has(clean.uniqueCode)) continue;
        seenRegKeys.add(clean.registrationKey);
        seenCodes.add(clean.uniqueCode);
        programs.push(clean);
      }

      const linksBySource: Record<string, Partial<Record<ProgramLinkFeatureSlot, LinkedFeatureTargetV2>>> = {};
      if (bucket.linksBySource && typeof bucket.linksBySource === 'object') {
        for (const [sourceKey, slotMap] of Object.entries(bucket.linksBySource)) {
          if (!slotMap || typeof slotMap !== 'object') continue;
          const cleanSlotMap: Partial<Record<ProgramLinkFeatureSlot, LinkedFeatureTargetV2>> = {};
          for (const slot of ['diary', 'talk', 'os_peer'] as ProgramLinkFeatureSlot[]) {
            const candidate = (slotMap as Record<string, unknown>)[slot];
            if (!candidate || typeof candidate !== 'object') continue;
            const c = candidate as LinkedFeatureTargetV2;
            if (
              isValidProgramId(c.targetProgramId) &&
              typeof c.targetDeviceId === 'string' &&
              c.targetDeviceId.trim() &&
              isValidSixDigitUniqueCode(c.targetUniqueCode)
            ) {
              const targetCatalog = RABBIT_PROGRAM_CATALOG[c.targetProgramId];
              cleanSlotMap[slot] = {
                slot,
                targetProgramId: c.targetProgramId,
                targetCategory: targetCatalog.category,
                targetProgramName: targetCatalog.programName,
                targetDeviceId: c.targetDeviceId.trim(),
                targetDeviceName:
                  typeof c.targetDeviceName === 'string' && c.targetDeviceName.trim()
                    ? c.targetDeviceName.trim()
                    : c.targetDeviceId.trim(),
                targetOsPlatform: isValidOsPlatform(c.targetOsPlatform) ? c.targetOsPlatform : 'Web',
                targetUniqueCode: c.targetUniqueCode,
                accountEmail: accountEmail,
                linkedAt: typeof c.linkedAt === 'string' ? c.linkedAt : new Date().toISOString(),
                lastVerifiedAt:
                  typeof c.lastVerifiedAt === 'string' ? c.lastVerifiedAt : new Date().toISOString(),
                connectionStatus: c.connectionStatus || 'connected-local',
                statusMessage:
                  typeof c.statusMessage === 'string' ? c.statusMessage : '연결 정보가 저장되었습니다.',
              };
            }
          }
          linksBySource[sourceKey] = cleanSlotMap;
        }
      }

      accounts[normKey] = {
        accountEmail,
        accountUid: typeof bucket.accountUid === 'string' ? bucket.accountUid : undefined,
        updatedAt:
          typeof bucket.updatedAt === 'string' && bucket.updatedAt
            ? bucket.updatedAt
            : new Date().toISOString(),
        programs,
        linksBySource,
      };
    }

    return {
      format: PROGRAM_LINK_V2_FORMAT,
      version: PROGRAM_LINK_V2_SCHEMA_VERSION,
      updatedAt:
        typeof parsed.updatedAt === 'string' && parsed.updatedAt
          ? parsed.updatedAt
          : new Date().toISOString(),
      accounts,
    };
  } catch {
    return createEmptyStore();
  }
}

/**
 * 두 개의 AccountProgramLinkBucketV2(로컬과 Google Drive 레지스트리)를 안전하게 병합한다.
 * - 최초 등록된 고유번호(uniqueCode)는 절대 변경하지 않는다(registeredAt이 앞선 기존 등록 우선).
 * - 동일 고유번호 충돌 시 먼저 등록된 항목이 고유번호를 유지한다.
 */
export function mergeAccountBucketsV2(
  localBucket: AccountProgramLinkBucketV2,
  remoteBucket: AccountProgramLinkBucketV2
): AccountProgramLinkBucketV2 {
  const byRegKey = new Map<string, RegisteredProgramEntryV2>();
  const usedCodes = new Set<string>();

  const allEntries = [...remoteBucket.programs, ...localBucket.programs].sort((a, b) =>
    a.registeredAt.localeCompare(b.registeredAt)
  );

  for (const entry of allEntries) {
    const clean = sanitizeRegisteredProgramEntry(entry);
    if (!clean) continue;
    const existing = byRegKey.get(clean.registrationKey);
    if (existing) {
      // 최초 등록된 6자리 고유번호와 registeredAt은 고정 유지하고 기기 이름 및 lastSeenAt만 최신화
      const isNewerSeen = clean.lastSeenAt > existing.lastSeenAt;
      byRegKey.set(clean.registrationKey, {
        ...existing,
        deviceName: isNewerSeen ? clean.deviceName : existing.deviceName,
        lastSeenAt: isNewerSeen ? clean.lastSeenAt : existing.lastSeenAt,
      });
    } else {
      let finalCode = clean.uniqueCode;
      if (usedCodes.has(finalCode)) {
        finalCode = generateUniqueSixDigitCode(usedCodes);
      }
      usedCodes.add(finalCode);
      byRegKey.set(clean.registrationKey, {
        ...clean,
        uniqueCode: finalCode,
      });
    }
  }

  const mergedLinksBySource: Record<
    string,
    Partial<Record<ProgramLinkFeatureSlot, LinkedFeatureTargetV2>>
  > = {
    ...remoteBucket.linksBySource,
    ...localBucket.linksBySource,
  };

  for (const sourceKey of Object.keys(mergedLinksBySource)) {
    mergedLinksBySource[sourceKey] = {
      ...(remoteBucket.linksBySource[sourceKey] || {}),
      ...(localBucket.linksBySource[sourceKey] || {}),
    };
  }

  return {
    accountEmail: localBucket.accountEmail || remoteBucket.accountEmail,
    accountUid: localBucket.accountUid || remoteBucket.accountUid,
    updatedAt: new Date().toISOString(),
    programs: Array.from(byRegKey.values()),
    linksBySource: mergedLinksBySource,
  };
}

async function saveStoreToIndexedDb(store: ProgramLinkV2PersistentStore): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open('OmnisLoreDB', 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('images')) db.createObjectStore('images');
        if (!db.objectStoreNames.contains('appData')) db.createObjectStore('appData');
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          if (!db.objectStoreNames.contains('appData')) {
            db.close();
            resolve();
            return;
          }
          const tx = db.transaction('appData', 'readwrite');
          tx.objectStore('appData').put(store, PROGRAM_LINK_V2_IDB_APPDATA_KEY);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
        } catch {
          db.close();
          resolve();
        }
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function loadStoreFromIndexedDb(): Promise<ProgramLinkV2PersistentStore | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open('OmnisLoreDB', 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('images')) db.createObjectStore('images');
        if (!db.objectStoreNames.contains('appData')) db.createObjectStore('appData');
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          if (!db.objectStoreNames.contains('appData')) {
            db.close();
            resolve(null);
            return;
          }
          const tx = db.transaction('appData', 'readonly');
          const getReq = tx.objectStore('appData').get(PROGRAM_LINK_V2_IDB_APPDATA_KEY);
          getReq.onsuccess = () => {
            const val = getReq.result;
            db.close();
            if (!val) {
              resolve(null);
              return;
            }
            const serialized = typeof val === 'string' ? val : JSON.stringify(val);
            resolve(parseProgramLinkV2Store(serialized));
          };
          getReq.onerror = () => {
            db.close();
            resolve(null);
          };
        } catch {
          db.close();
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export interface GoogleProgramLinkV2ManagerOptions {
  storage?: Storage;
  randomFn?: () => number;
  enableDriveSync?: boolean;
}

export class GoogleProgramLinkV2Manager {
  private storage?: Storage;
  private randomFn?: () => number;
  private enableDriveSync: boolean;
  private store: ProgramLinkV2PersistentStore;
  private listeners = new Set<() => void>();

  constructor(options: GoogleProgramLinkV2ManagerOptions = {}) {
    this.storage =
      options.storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    this.randomFn = options.randomFn;
    this.enableDriveSync = options.enableDriveSync ?? true;
    this.store = this.readFromLocalStorage();
  }

  private readFromLocalStorage(): ProgramLinkV2PersistentStore {
    if (!this.storage) return createEmptyStore();
    try {
      const raw = this.storage.getItem(PROGRAM_LINK_V2_LOCAL_STORAGE_KEY);
      return parseProgramLinkV2Store(raw);
    } catch {
      return createEmptyStore();
    }
  }

  private persistStore(): void {
    this.store.updatedAt = new Date().toISOString();
    const serialized = JSON.stringify(this.store);
    if (this.storage) {
      try {
        this.storage.setItem(PROGRAM_LINK_V2_LOCAL_STORAGE_KEY, serialized);
      } catch (err) {
        console.warn('[ProgramLinkV2] Failed to save to localStorage:', err);
      }
    }
    void saveStoreToIndexedDb(this.store);
    this.notifyListeners();
  }

  private notifyListeners(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {}
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(PROGRAM_LINK_V2_CHANGED_EVENT));
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * 앱 재실행 또는 기기 재부팅 후 IndexedDB와 localStorage를 상호 복원하여 고유번호 영속성 보장
   */
  async hydrateFromPersistentStorage(): Promise<void> {
    const localStore = this.readFromLocalStorage();
    const idbStore = await loadStoreFromIndexedDb();

    if (idbStore) {
      for (const [accKey, idbBucket] of Object.entries(idbStore.accounts)) {
        const localBucket = localStore.accounts[accKey];
        localStore.accounts[accKey] = localBucket
          ? mergeAccountBucketsV2(localBucket, idbBucket)
          : idbBucket;
      }
    }

    this.store = localStore;
    this.persistStore();
  }

  getDeviceIdentity(): LocalDeviceIdentityV2 {
    return getOrCreateLocalDeviceIdentity(this.storage);
  }

  renameCurrentDevice(nextDeviceName: string, accountEmail?: string | null): LocalDeviceIdentityV2 {
    const updated = updateLocalDeviceName(nextDeviceName, this.storage);
    if (accountEmail && accountEmail.trim()) {
      const bucket = this.ensureAccountBucket(accountEmail);
      const regKey = buildRegistrationKey(accountEmail, CURRENT_PROGRAM_ID, updated.deviceId);
      const existing = bucket.programs.find((p) => p.registrationKey === regKey);
      if (existing) {
        existing.deviceName = updated.deviceName;
        existing.lastSeenAt = new Date().toISOString();
        bucket.updatedAt = new Date().toISOString();
        this.persistStore();
      }
    }
    return updated;
  }

  private ensureAccountBucket(
    accountEmail: string,
    accountUid?: string
  ): AccountProgramLinkBucketV2 {
    const key = normalizeAccountKey(accountEmail);
    if (!key) {
      throw new Error('유효한 Google 계정 이메일이 필요합니다.');
    }
    const existing = this.store.accounts[key];
    if (existing) {
      if (accountUid && !existing.accountUid) {
        existing.accountUid = accountUid;
      }
      return existing;
    }
    const created: AccountProgramLinkBucketV2 = {
      accountEmail: accountEmail.trim(),
      accountUid,
      updatedAt: new Date().toISOString(),
      programs: [],
      linksBySource: {},
    };
    this.store.accounts[key] = created;
    return created;
  }

  /**
   * 현재 프로그램(CyberRabbit OS)의 등록 정보를 조회한다 (미등록 시 null 반환, 번호를 새로 생성하지 않음).
   */
  getCurrentProgramRegistration(accountEmail: string | null | undefined): RegisteredProgramEntryV2 | null {
    if (!accountEmail || !accountEmail.trim()) return null;
    const key = normalizeAccountKey(accountEmail);
    const bucket = this.store.accounts[key];
    if (!bucket) return null;
    const device = this.getDeviceIdentity();
    const regKey = buildRegistrationKey(accountEmail, CURRENT_PROGRAM_ID, device.deviceId);
    return bucket.programs.find((p) => p.registrationKey === regKey) || null;
  }

  /**
   * 현재 프로그램(CyberRabbit OS)을 Google 계정에 등록한다.
   * - 최초 등록 시: 앞자리 0을 허용하는 중복 없는 6자리 숫자 고유번호 자동 생성 후 고정
   * - 이미 등록된 경우: 새 번호를 생성하지 않고 기존 고정 고유번호를 그대로 반환
   */
  async registerCurrentProgram(
    account: { email: string; displayName?: string; uid?: string },
    options?: { customDeviceName?: string; syncDrive?: boolean }
  ): Promise<RegisterProgramResultV2> {
    const email = account?.email?.trim();
    if (!email) {
      throw new Error('Google 계정이 연결되어 있어야 프로그램을 등록할 수 있습니다.');
    }

    if (options?.customDeviceName && options.customDeviceName.trim()) {
      updateLocalDeviceName(options.customDeviceName.trim(), this.storage);
    }

    const device = this.getDeviceIdentity();
    const bucket = this.ensureAccountBucket(email, account.uid);
    const regKey = buildRegistrationKey(email, CURRENT_PROGRAM_ID, device.deviceId);

    const existing = bucket.programs.find((p) => p.registrationKey === regKey);
    const now = new Date().toISOString();

    let entry: RegisteredProgramEntryV2;
    let createdNew = false;

    if (existing) {
      // 이미 등록된 경우 기존 6자리 고유번호를 영구 유지하며 새 번호를 절대 생성하지 않음
      existing.deviceName = device.deviceName;
      existing.osPlatform = device.osPlatform;
      existing.lastSeenAt = now;
      bucket.updatedAt = now;
      entry = { ...existing };
      createdNew = false;
    } else {
      const existingCodes = bucket.programs.map((p) => p.uniqueCode);
      const uniqueCode = generateUniqueSixDigitCode(existingCodes, this.randomFn);
      const catalog = RABBIT_PROGRAM_CATALOG[CURRENT_PROGRAM_ID];

      entry = {
        registrationKey: regKey,
        accountEmail: email,
        accountUid: account.uid,
        programId: CURRENT_PROGRAM_ID,
        programCategory: catalog.category,
        programName: catalog.programName,
        deviceId: device.deviceId,
        deviceName: device.deviceName,
        osPlatform: device.osPlatform,
        uniqueCode,
        registeredAt: now,
        lastSeenAt: now,
      };
      bucket.programs.push(entry);
      bucket.updatedAt = now;
      createdNew = true;
    }

    this.persistStore();

    let driveSync: DriveRegistrySyncResult | undefined;
    if ((options?.syncDrive ?? true) && this.enableDriveSync) {
      driveSync = await this.syncAccountRegistryWithGoogleDrive(email);
      // Drive 병합 후에도 현재 기기의 등록 엔트리를 최신 상태로 재조회
      const refreshed = this.getCurrentProgramRegistration(email);
      if (refreshed) {
        entry = refreshed;
      }
    }

    return {
      entry,
      createdNew,
      driveSync,
    };
  }

  /**
   * 동일 Google 계정에 등록된 외부/타 기기 프로그램(다이어리, 러비러비톡, 서브 OS)을
   * 해당 프로그램에서 발급된 고정 6자리 고유번호로 레지스트리에 등록·동기화한다.
   */
  registerCompanionProgramByCode(params: {
    accountEmail: string;
    programId: RabbitProgramId;
    uniqueCode: string;
    deviceName: string;
    osPlatform: RabbitOsPlatform;
    deviceId?: string;
  }): RegisteredProgramEntryV2 {
    const email = params.accountEmail.trim();
    if (!email) {
      throw new Error('Google 계정 이메일이 필요합니다.');
    }
    const cleanCode = params.uniqueCode.trim();
    if (!isValidSixDigitUniqueCode(cleanCode)) {
      throw new Error('고유번호는 앞자리 0을 포함한 숫자 6자리여야 합니다. (예: 042819)');
    }
    const deviceName = params.deviceName.trim();
    if (!deviceName) {
      throw new Error('대상 기기 이름을 입력해 주세요.');
    }

    const bucket = this.ensureAccountBucket(email);
    const catalog = RABBIT_PROGRAM_CATALOG[params.programId];

    // 이미 동일한 고유번호로 등록된 항목이 있는지 확인
    const existingByCode = bucket.programs.find((p) => p.uniqueCode === cleanCode);
    if (existingByCode) {
      if (existingByCode.programId !== params.programId) {
        throw new Error(
          `고유번호 [${cleanCode}]는 이미 [${existingByCode.programName} · ${existingByCode.deviceName}]에 할당되어 있습니다. 중복 번호는 사용할 수 없습니다.`
        );
      }
      // 동일 프로그램인 경우 기기명/최신 시각 갱신 후 기존 고정 번호 그대로 유지
      existingByCode.deviceName = deviceName;
      existingByCode.osPlatform = params.osPlatform;
      existingByCode.lastSeenAt = new Date().toISOString();
      bucket.updatedAt = new Date().toISOString();
      this.persistStore();
      return { ...existingByCode };
    }

    const deviceId =
      params.deviceId && params.deviceId.trim()
        ? params.deviceId.trim()
        : `dev-${params.osPlatform.toLowerCase()}-${cleanCode}`;
    const regKey = buildRegistrationKey(email, params.programId, deviceId);

    const existingByKey = bucket.programs.find((p) => p.registrationKey === regKey);
    if (existingByKey) {
      // 이미 등록된 기기+프로그램이면 기존 고정 고유번호를 유지 (절대 새 번호로 덮어쓰지 않음)
      existingByKey.deviceName = deviceName;
      existingByKey.osPlatform = params.osPlatform;
      existingByKey.lastSeenAt = new Date().toISOString();
      bucket.updatedAt = new Date().toISOString();
      this.persistStore();
      return { ...existingByKey };
    }

    const now = new Date().toISOString();
    const created: RegisteredProgramEntryV2 = {
      registrationKey: regKey,
      accountEmail: email,
      programId: params.programId,
      programCategory: catalog.category,
      programName: catalog.programName,
      deviceId,
      deviceName,
      osPlatform: params.osPlatform,
      uniqueCode: cleanCode,
      registeredAt: now,
      lastSeenAt: now,
    };

    bucket.programs.push(created);
    bucket.updatedAt = now;
    this.persistStore();
    return created;
  }

  /**
   * Google 계정에 등록된 모든 프로그램 목록 조회
   */
  getRegisteredPrograms(accountEmail: string | null | undefined): RegisteredProgramEntryV2[] {
    if (!accountEmail || !accountEmail.trim()) return [];
    const key = normalizeAccountKey(accountEmail);
    const bucket = this.store.accounts[key];
    if (!bucket) return [];
    return [...bucket.programs].sort((a, b) => a.registeredAt.localeCompare(b.registeredAt));
  }

  /**
   * 기기별로 그룹화된 등록 프로그램 목록 조회
   */
  getRegisteredProgramsGroupedByDevice(accountEmail: string | null | undefined): Array<{
    deviceId: string;
    deviceName: string;
    osPlatform: RabbitOsPlatform;
    isCurrentDevice: boolean;
    programs: RegisteredProgramEntryV2[];
  }> {
    const programs = this.getRegisteredPrograms(accountEmail);
    const currentDevice = this.getDeviceIdentity();
    const groups = new Map<
      string,
      {
        deviceId: string;
        deviceName: string;
        osPlatform: RabbitOsPlatform;
        isCurrentDevice: boolean;
        programs: RegisteredProgramEntryV2[];
      }
    >();

    for (const prog of programs) {
      const existing = groups.get(prog.deviceId);
      if (existing) {
        existing.programs.push(prog);
      } else {
        groups.set(prog.deviceId, {
          deviceId: prog.deviceId,
          deviceName: prog.deviceName,
          osPlatform: prog.osPlatform,
          isCurrentDevice: prog.deviceId === currentDevice.deviceId,
          programs: [prog],
        });
      }
    }

    return Array.from(groups.values()).sort((a, b) => {
      if (a.isCurrentDevice && !b.isCurrentDevice) return -1;
      if (!a.isCurrentDevice && b.isCurrentDevice) return 1;
      return a.deviceName.localeCompare(b.deviceName, 'ko');
    });
  }

  /**
   * 현재 CyberRabbit OS 기기의 연동 기능별(다이어리 / 러비러비톡 / 서브 OS) 연결 대상 조회
   */
  getLinkedTargets(
    accountEmail: string | null | undefined
  ): Partial<Record<ProgramLinkFeatureSlot, LinkedFeatureTargetV2>> {
    if (!accountEmail || !accountEmail.trim()) return {};
    const key = normalizeAccountKey(accountEmail);
    const bucket = this.store.accounts[key];
    if (!bucket) return {};
    const device = this.getDeviceIdentity();
    const sourceKey = buildSourceLinkKey(CURRENT_PROGRAM_ID, device.deviceId);
    return { ...(bucket.linksBySource[sourceKey] || {}) };
  }

  /**
   * 연동 기능별 연결 대상 선택 (연동 기능별 대상 기기는 오직 하나만 지정 가능)
   * 이미 다른 기기가 지정되어 있던 경우 새로 선택한 기기로 자동 변경(교체)되고 즉시 자동 저장된다.
   */
  selectLinkTarget(params: {
    accountEmail: string;
    slot: ProgramLinkFeatureSlot;
    targetUniqueCode: string;
  }): LinkedFeatureTargetV2 {
    const email = params.accountEmail.trim();
    if (!email) {
      throw new Error('Google 계정이 연결되어 있어야 연결 대상을 선택할 수 있습니다.');
    }

    const bucket = this.ensureAccountBucket(email);
    const slotMeta = PROGRAM_LINK_FEATURE_SLOTS[params.slot];
    if (!slotMeta) {
      throw new Error('유효하지 않은 연동 기능 슬롯입니다.');
    }

    const targetProgram = bucket.programs.find(
      (p) => p.uniqueCode === params.targetUniqueCode.trim()
    );
    if (!targetProgram) {
      throw new Error('선택한 고유번호에 해당하는 등록 프로그램을 찾을 수 없습니다.');
    }

    if (targetProgram.programId !== slotMeta.targetProgramId) {
      throw new Error(
        `[${slotMeta.label}]에는 [${slotMeta.targetCategoryKorean}] 프로그램만 연결할 수 있습니다.`
      );
    }

    const currentDevice = this.getDeviceIdentity();
    if (
      params.slot === 'os_peer' &&
      targetProgram.deviceId === currentDevice.deviceId &&
      targetProgram.programId === CURRENT_PROGRAM_ID
    ) {
      throw new Error('현재 실행 중인 자기 자신의 OS 기기는 서브 OS 대상으로 연결할 수 없습니다.');
    }

    const sourceKey = buildSourceLinkKey(CURRENT_PROGRAM_ID, currentDevice.deviceId);
    if (!bucket.linksBySource[sourceKey]) {
      bucket.linksBySource[sourceKey] = {};
    }

    const now = new Date().toISOString();
    const linked: LinkedFeatureTargetV2 = {
      slot: params.slot,
      targetProgramId: targetProgram.programId,
      targetCategory: targetProgram.programCategory,
      targetProgramName: targetProgram.programName,
      targetDeviceId: targetProgram.deviceId,
      targetDeviceName: targetProgram.deviceName,
      targetOsPlatform: targetProgram.osPlatform,
      targetUniqueCode: targetProgram.uniqueCode,
      accountEmail: email,
      linkedAt: now,
      lastVerifiedAt: now,
      connectionStatus: 'verified',
      statusMessage: `${targetProgram.deviceName} · ${targetProgram.programName} ([#${targetProgram.uniqueCode}]) 단일 대상 연결됨`,
    };

    // 연동 기능별 대상 기기는 하나만 지정: 해당 slot의 기존 연결을 새 단일 대상으로 교체
    bucket.linksBySource[sourceKey][params.slot] = linked;
    bucket.updatedAt = now;
    this.persistStore();

    if (this.enableDriveSync) {
      void this.syncAccountRegistryWithGoogleDrive(email);
    }

    return linked;
  }

  /**
   * 연동 기능의 대상 기기 연결 해제
   */
  unlinkTarget(accountEmail: string, slot: ProgramLinkFeatureSlot): boolean {
    const email = accountEmail.trim();
    if (!email) return false;
    const key = normalizeAccountKey(email);
    const bucket = this.store.accounts[key];
    if (!bucket) return false;

    const currentDevice = this.getDeviceIdentity();
    const sourceKey = buildSourceLinkKey(CURRENT_PROGRAM_ID, currentDevice.deviceId);
    const slotMap = bucket.linksBySource[sourceKey];
    if (!slotMap || !slotMap[slot]) return false;

    delete slotMap[slot];
    bucket.updatedAt = new Date().toISOString();
    this.persistStore();

    if (this.enableDriveSync) {
      void this.syncAccountRegistryWithGoogleDrive(email);
    }

    return true;
  }

  /**
   * 연동 기능별 연결 상태 확인 (Google 계정 일치, 6자리 고유번호 유효성, Drive 레지스트리 동기화 상태 확인)
   */
  async verifyTargetConnection(
    accountEmail: string | null | undefined,
    slot: ProgramLinkFeatureSlot,
    options?: { syncDrive?: boolean }
  ): Promise<VerifyConnectionResultV2> {
    const verifiedAt = new Date().toISOString();
    if (!accountEmail || !accountEmail.trim()) {
      return {
        slot,
        ok: false,
        status: 'account-disconnected',
        verifiedAt,
        message: 'Google 계정이 연결되어 있지 않습니다.',
        target: null,
      };
    }

    const email = accountEmail.trim();
    let driveSynced = false;
    if ((options?.syncDrive ?? true) && this.enableDriveSync) {
      const syncRes = await this.syncAccountRegistryWithGoogleDrive(email);
      driveSynced = syncRes.synced;
    }

    const bucket = this.ensureAccountBucket(email);
    const currentDevice = this.getDeviceIdentity();
    const sourceKey = buildSourceLinkKey(CURRENT_PROGRAM_ID, currentDevice.deviceId);
    const currentLink = bucket.linksBySource[sourceKey]?.[slot];

    if (!currentLink) {
      return {
        slot,
        ok: false,
        status: 'unlinked',
        verifiedAt,
        message: '연결된 대상 기기가 없습니다.',
        target: null,
      };
    }

    const matchedProgram = bucket.programs.find(
      (p) =>
        p.uniqueCode === currentLink.targetUniqueCode &&
        p.programId === currentLink.targetProgramId &&
        p.deviceId === currentLink.targetDeviceId
    );

    if (!matchedProgram) {
      const updatedLink: LinkedFeatureTargetV2 = {
        ...currentLink,
        lastVerifiedAt: verifiedAt,
        connectionStatus: 'target-missing',
        statusMessage: `고유번호 [#${currentLink.targetUniqueCode}] 대상 프로그램을 레지스트리에서 찾을 수 없습니다.`,
      };
      bucket.linksBySource[sourceKey]![slot] = updatedLink;
      this.persistStore();
      return {
        slot,
        ok: false,
        status: 'target-missing',
        verifiedAt,
        message: updatedLink.statusMessage,
        target: updatedLink,
      };
    }

    const status: ProgramLinkConnectionStatus = driveSynced ? 'verified' : 'connected-local';
    const message = driveSynced
      ? `정상 연결 확인됨 (Google Drive 레지스트리 동기화 완료 · #${matchedProgram.uniqueCode})`
      : `정상 연결 확인됨 (로컬 레지스트리 보존됨 · #${matchedProgram.uniqueCode})`;

    const updatedLink: LinkedFeatureTargetV2 = {
      ...currentLink,
      targetDeviceName: matchedProgram.deviceName,
      targetOsPlatform: matchedProgram.osPlatform,
      lastVerifiedAt: verifiedAt,
      connectionStatus: status,
      statusMessage: message,
    };

    bucket.linksBySource[sourceKey]![slot] = updatedLink;
    bucket.updatedAt = verifiedAt;
    this.persistStore();

    return {
      slot,
      ok: true,
      status,
      verifiedAt,
      message,
      target: updatedLink,
    };
  }

  /**
   * 기존 Google Drive API (drive.file) 서비스를 재사용하여
   * `CyberRabbit ProgramLink V2/CyberRabbit_ProgramLink_Registry_v2.json` 파일을 읽고 병합·업로드한다.
   */
  async syncAccountRegistryWithGoogleDrive(accountEmail: string): Promise<DriveRegistrySyncResult> {
    const email = accountEmail.trim();
    if (!email) {
      return {
        synced: false,
        message: '연결된 Google 계정이 없습니다.',
      };
    }

    let accessToken: string | null = null;
    try {
      accessToken = await ensureGoogleDriveAccessToken({ interactive: false });
    } catch {
      accessToken = null;
    }

    if (!accessToken) {
      return {
        synced: false,
        message: '로컬 저장소에 자동 저장되었습니다. (Drive API 토큰 활성화 시 클라우드 레지스트리와 자동 동기화됩니다)',
      };
    }

    try {
      const folderId = await ensureCyberDiaryBackupFolder(
        accessToken,
        PROGRAM_LINK_V2_DRIVE_FOLDER_NAME
      );
      const listed = await listDriveBackupFiles(accessToken, folderId);
      const registryFiles = listed.files.filter(
        (f) => f.name === PROGRAM_LINK_V2_DRIVE_FILE_NAME
      );

      const localBucket = this.ensureAccountBucket(email);

      if (registryFiles.length > 0) {
        const latestFile = registryFiles[0];
        try {
          const remoteRaw = await downloadDriveBackupFileContent(accessToken, latestFile.id);
          const remoteStore = parseProgramLinkV2Store(remoteRaw);
          const normKey = normalizeAccountKey(email);
          const remoteBucket = remoteStore.accounts[normKey];
          if (remoteBucket) {
            this.store.accounts[normKey] = mergeAccountBucketsV2(localBucket, remoteBucket);
            this.persistStore();
          }
        } catch (readErr) {
          console.warn('[ProgramLinkV2] Could not parse existing Drive registry, uploading current:', readErr);
        }
      }

      const payloadToUpload: ProgramLinkV2PersistentStore = {
        format: PROGRAM_LINK_V2_FORMAT,
        version: PROGRAM_LINK_V2_SCHEMA_VERSION,
        updatedAt: new Date().toISOString(),
        accounts: {
          [normalizeAccountKey(email)]: this.ensureAccountBucket(email),
        },
      };

      const uploaded = await uploadBackupJsonMultipart({
        accessToken,
        folderId,
        fileName: PROGRAM_LINK_V2_DRIVE_FILE_NAME,
        jsonContent: JSON.stringify(payloadToUpload, null, 2),
      });

      const syncedAt = new Date().toISOString();
      return {
        synced: true,
        driveFileId: uploaded.id,
        syncedAt,
        message: 'Google 계정 프로그램 연동 레지스트리(V2) 동기화가 완료되었습니다.',
      };
    } catch (err: any) {
      return {
        synced: false,
        message: `로컬 저장소에 저장됨 (Drive 동기화 대기: ${err?.message || '연결 확인 필요'})`,
      };
    }
  }
}

let singletonProgramLinkV2Manager: GoogleProgramLinkV2Manager | null = null;

export function getGoogleProgramLinkV2Manager(): GoogleProgramLinkV2Manager {
  if (!singletonProgramLinkV2Manager) {
    singletonProgramLinkV2Manager = new GoogleProgramLinkV2Manager();
    void singletonProgramLinkV2Manager.hydrateFromPersistentStorage();
  }
  return singletonProgramLinkV2Manager;
}
