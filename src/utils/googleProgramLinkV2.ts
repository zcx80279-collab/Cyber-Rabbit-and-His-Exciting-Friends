import { ensureGoogleDriveAccessToken, withGoogleDriveTokenRetry } from './googleDriveAuth';
import {
  DriveFileNotFoundError,
  downloadDriveBackupFileContent,
  ensureCyberDiaryBackupFolder,
  listDriveBackupFiles,
  updateDriveJsonFile,
  uploadBackupJsonMultipart,
} from './googleDriveClient';
import { detectGoogleAuthDriver } from './googleAuthPlatform';
import {
  loadNativeProgramLinkSnapshot,
  saveNativeProgramLinkSnapshot,
} from './tabletAppLauncher';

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
export const PROGRAM_LINK_V2_DEVICE_IDB_KEY = 'cyberrabbit_program_link_v2_device' as const;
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
  /** 사용자가 직접 지정한 기기 이름 여부 (APK 업데이트·동기화 시 기본값 덮어쓰기 방지) */
  deviceNameCustomized?: boolean;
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
  /** 삭제된 기기를 사용자가 6자리 고유번호 등으로 명시적 재등록한 시각 */
  reRegisteredAt?: string;
}

export type ProgramLinkConnectionStatus =
  | 'verified'
  | 'connected-local'
  | 'unlinked'
  | 'revoked'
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

export interface RemovedProgramRecordV2 {
  registrationKey: string;
  programId: RabbitProgramId;
  deviceId: string;
  uniqueCode: string;
  removedAt: string;
  removedByProgramId?: RabbitProgramId;
  removedByDeviceId?: string;
}

export interface RevokedLinkRecordV2 {
  sourceKey: string;
  slot: ProgramLinkFeatureSlot;
  targetProgramId?: RabbitProgramId;
  targetDeviceId?: string;
  targetUniqueCode?: string;
  revokedAt: string;
  revokedByProgramId?: RabbitProgramId;
  revokedByDeviceId?: string;
  reason?: 'unlinked' | 'device-deleted' | 'target-replaced';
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
  /** 삭제된 등록 기기/프로그램의 툼스톤 (재동기화 시 부활 방지) */
  removedPrograms?: Record<string, RemovedProgramRecordV2>;
  /** 양방향 연결 해제/삭제 권한 회수 기록 (key: `${sourceKey}::${slot}`) */
  revokedLinks?: Record<string, RevokedLinkRecordV2>;
  /** 오프라인 상태에서 발생한 삭제/변경을 온라인 복구 시 Drive에 자동 반영하기 위한 로컬 플래그 */
  pendingDriveSync?: boolean;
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

export interface RemoveConnectedDeviceResultV2 {
  ok: boolean;
  removedPrograms: RegisteredProgramEntryV2[];
  revokedSlots: ProgramLinkFeatureSlot[];
  driveSync?: DriveRegistrySyncResult;
  message: string;
}

export interface FeatureLinkAuthorizationStatusV2 {
  authorized: boolean;
  status: ProgramLinkConnectionStatus;
  target: LinkedFeatureTargetV2 | null;
  currentRegistration: RegisteredProgramEntryV2 | null;
  reason?: string;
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

export function buildRevokedLinkKey(sourceKey: string, slot: ProgramLinkFeatureSlot): string {
  return `${sourceKey}::${slot}`;
}

export function resolveReverseFeatureSlot(
  sourceProgramId: RabbitProgramId,
  targetProgramId: RabbitProgramId
): ProgramLinkFeatureSlot {
  if (targetProgramId === 'cyberrabbit_os') {
    if (sourceProgramId === 'cyber_diary') return 'diary';
    if (sourceProgramId === 'lovey_dovey_talk') return 'talk';
    return 'os_peer';
  }
  // Companion programs (cyber_diary, lovey_dovey_talk) link back to OS using 'os_peer'
  return 'os_peer';
}

function parseIsoMs(iso: string | undefined): number {
  if (!iso || typeof iso !== 'string') return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nextMonotonicIso(afterIso?: string): string {
  const nowMs = Date.now();
  const prevMs = parseIsoMs(afterIso);
  return new Date(Math.max(nowMs, prevMs + 1)).toISOString();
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

const DEFAULT_DEVICE_NAMES = new Set<string>([
  'Windows 데스크톱 PC',
  'Android 디바이스',
  'Web 브라우저 환경',
]);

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

export function isDefaultDeviceName(name: string | null | undefined): boolean {
  const trimmed = (name || '').trim();
  if (!trimmed) return true;
  return DEFAULT_DEVICE_NAMES.has(trimmed);
}

/**
 * 기존 등록된 사용자 기기 이름을 우선 보존한다.
 * - 기존 이름이 사용자 지정 이름이고 들어오는 이름이 플랫폼 기본값이면 기존 이름을 절대 덮어쓰지 않는다.
 * - 기존 이름이 플랫폼 기본값이고 들어오는 이름이 사용자 지정 이름이면 사용자 지정 이름을 채택한다.
 */
export function choosePreferredDeviceName(
  existingName: string,
  incomingName: string,
  incomingIsNewer: boolean
): string {
  const cleanExisting = existingName.trim();
  const cleanIncoming = incomingName.trim();
  if (!cleanIncoming) return cleanExisting;
  if (!cleanExisting) return cleanIncoming;

  const existingIsDefault = isDefaultDeviceName(cleanExisting);
  const incomingIsDefault = isDefaultDeviceName(cleanIncoming);

  if (!existingIsDefault && incomingIsDefault) {
    return cleanExisting;
  }
  if (existingIsDefault && !incomingIsDefault) {
    return cleanIncoming;
  }
  return incomingIsNewer ? cleanIncoming : cleanExisting;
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

export function parseLocalDeviceIdentity(
  raw: unknown,
  fallbackPlatform: RabbitOsPlatform = detectCurrentOsPlatform()
): LocalDeviceIdentityV2 | null {
  if (!raw) return null;
  let parsed: Partial<LocalDeviceIdentityV2> | null = null;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw) as Partial<LocalDeviceIdentityV2>;
    } catch {
      return null;
    }
  } else if (typeof raw === 'object') {
    parsed = raw as Partial<LocalDeviceIdentityV2>;
  }
  if (
    !parsed ||
    typeof parsed.deviceId !== 'string' ||
    parsed.deviceId.trim().length === 0 ||
    typeof parsed.deviceName !== 'string' ||
    parsed.deviceName.trim().length === 0
  ) {
    return null;
  }

  const validPlatform: RabbitOsPlatform =
    parsed.osPlatform === 'Windows' ||
    parsed.osPlatform === 'Android' ||
    parsed.osPlatform === 'Web'
      ? parsed.osPlatform
      : fallbackPlatform;
  const deviceName = parsed.deviceName.trim();
  const deviceNameCustomized =
    typeof parsed.deviceNameCustomized === 'boolean'
      ? parsed.deviceNameCustomized
      : !isDefaultDeviceName(deviceName);

  return {
    deviceId: parsed.deviceId.trim(),
    deviceName,
    osPlatform: validPlatform,
    createdAt:
      typeof parsed.createdAt === 'string' && parsed.createdAt
        ? parsed.createdAt
        : new Date().toISOString(),
    deviceNameCustomized,
  };
}

function readLocalDeviceIdentityOnly(
  storage?: Storage,
  fallbackPlatform: RabbitOsPlatform = detectCurrentOsPlatform()
): LocalDeviceIdentityV2 | null {
  const targetStorage =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!targetStorage) return null;
  try {
    const raw = targetStorage.getItem(PROGRAM_LINK_V2_DEVICE_INFO_KEY);
    return parseLocalDeviceIdentity(raw, fallbackPlatform);
  } catch {
    return null;
  }
}

function writeLocalDeviceIdentity(identity: LocalDeviceIdentityV2, storage?: Storage): void {
  const targetStorage =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (targetStorage) {
    try {
      targetStorage.setItem(PROGRAM_LINK_V2_DEVICE_INFO_KEY, JSON.stringify(identity));
    } catch {
      // Ignore quota errors
    }
  }
}

/**
 * 설치 기기 식별자 및 기기 이름 조회·영구 보존
 * - 기기 고유 식별자(deviceId)는 기기 이름(deviceName)과 완전히 분리하여 관리한다.
 */
export function getOrCreateLocalDeviceIdentity(
  storage?: Storage,
  osPlatformOverride?: RabbitOsPlatform
): LocalDeviceIdentityV2 {
  const targetStorage =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  const osPlatform = osPlatformOverride ?? detectCurrentOsPlatform();

  const existing = readLocalDeviceIdentityOnly(targetStorage, osPlatform);
  if (existing && existing.osPlatform === osPlatform) {
    return existing;
  }

  const created: LocalDeviceIdentityV2 = {
    deviceId: generateDeviceId(osPlatform),
    deviceName: getDefaultDeviceName(osPlatform),
    osPlatform,
    createdAt: new Date().toISOString(),
    deviceNameCustomized: false,
  };

  writeLocalDeviceIdentity(created, targetStorage);
  return created;
}

export function updateLocalDeviceName(
  nextDeviceName: string,
  storage?: Storage,
  osPlatformOverride?: RabbitOsPlatform
): LocalDeviceIdentityV2 {
  const targetStorage =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  const current = getOrCreateLocalDeviceIdentity(targetStorage, osPlatformOverride);
  const trimmed = nextDeviceName.trim();
  const updated: LocalDeviceIdentityV2 = {
    ...current,
    // deviceId는 기기 이름 변경 시 절대 변하지 않음
    deviceName: trimmed || current.deviceName,
    deviceNameCustomized: trimmed ? !isDefaultDeviceName(trimmed) : current.deviceNameCustomized,
  };
  writeLocalDeviceIdentity(updated, targetStorage);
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
    ...(typeof obj.reRegisteredAt === 'string' && obj.reRegisteredAt
      ? { reRegisteredAt: obj.reRegisteredAt }
      : {}),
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

      const removedPrograms: Record<string, RemovedProgramRecordV2> = {};
      if (bucket.removedPrograms && typeof bucket.removedPrograms === 'object') {
        for (const [regKey, rawRemoved] of Object.entries(bucket.removedPrograms)) {
          if (!rawRemoved || typeof rawRemoved !== 'object') continue;
          const r = rawRemoved as Partial<RemovedProgramRecordV2>;
          if (
            isValidProgramId(r.programId) &&
            typeof r.deviceId === 'string' &&
            r.deviceId.trim() &&
            isValidSixDigitUniqueCode(r.uniqueCode) &&
            typeof r.removedAt === 'string' &&
            r.removedAt
          ) {
            const cleanRegKey = buildRegistrationKey(accountEmail, r.programId, r.deviceId);
            removedPrograms[cleanRegKey || regKey] = {
              registrationKey: cleanRegKey || regKey,
              programId: r.programId,
              deviceId: r.deviceId.trim(),
              uniqueCode: r.uniqueCode,
              removedAt: r.removedAt,
              removedByProgramId: isValidProgramId(r.removedByProgramId) ? r.removedByProgramId : undefined,
              removedByDeviceId:
                typeof r.removedByDeviceId === 'string' && r.removedByDeviceId.trim()
                  ? r.removedByDeviceId.trim()
                  : undefined,
            };
          }
        }
      }

      const revokedLinks: Record<string, RevokedLinkRecordV2> = {};
      if (bucket.revokedLinks && typeof bucket.revokedLinks === 'object') {
        for (const [revKey, rawRevoked] of Object.entries(bucket.revokedLinks)) {
          if (!rawRevoked || typeof rawRevoked !== 'object') continue;
          const rv = rawRevoked as Partial<RevokedLinkRecordV2>;
          if (
            typeof rv.sourceKey === 'string' &&
            rv.sourceKey.trim() &&
            (rv.slot === 'diary' || rv.slot === 'talk' || rv.slot === 'os_peer') &&
            typeof rv.revokedAt === 'string' &&
            rv.revokedAt
          ) {
            const cleanRevKey = buildRevokedLinkKey(rv.sourceKey.trim(), rv.slot);
            revokedLinks[cleanRevKey || revKey] = {
              sourceKey: rv.sourceKey.trim(),
              slot: rv.slot,
              targetProgramId: isValidProgramId(rv.targetProgramId) ? rv.targetProgramId : undefined,
              targetDeviceId:
                typeof rv.targetDeviceId === 'string' && rv.targetDeviceId.trim()
                  ? rv.targetDeviceId.trim()
                  : undefined,
              targetUniqueCode: isValidSixDigitUniqueCode(rv.targetUniqueCode)
                ? rv.targetUniqueCode
                : undefined,
              revokedAt: rv.revokedAt,
              revokedByProgramId: isValidProgramId(rv.revokedByProgramId) ? rv.revokedByProgramId : undefined,
              revokedByDeviceId:
                typeof rv.revokedByDeviceId === 'string' && rv.revokedByDeviceId.trim()
                  ? rv.revokedByDeviceId.trim()
                  : undefined,
              reason:
                rv.reason === 'unlinked' ||
                rv.reason === 'device-deleted' ||
                rv.reason === 'target-replaced'
                  ? rv.reason
                  : undefined,
            };
          }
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
        removedPrograms,
        revokedLinks,
        ...(bucket.pendingDriveSync ? { pendingDriveSync: true } : {}),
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

function findMatchingRemovedRecord(
  removedPrograms: Record<string, RemovedProgramRecordV2>,
  criteria: { registrationKey?: string; programId: RabbitProgramId; uniqueCode?: string }
): RemovedProgramRecordV2 | null {
  let latest: RemovedProgramRecordV2 | null = null;
  if (criteria.registrationKey && removedPrograms[criteria.registrationKey]) {
    latest = removedPrograms[criteria.registrationKey];
  }
  if (criteria.uniqueCode) {
    for (const record of Object.values(removedPrograms)) {
      if (record.programId === criteria.programId && record.uniqueCode === criteria.uniqueCode) {
        if (!latest || parseIsoMs(record.removedAt) > parseIsoMs(latest.removedAt)) {
          latest = record;
        }
      }
    }
  }
  return latest;
}

/**
 * 두 개의 AccountProgramLinkBucketV2(로컬과 Google Drive 레지스트리)를 안전하게 병합한다.
 * - 최초 등록된 고유번호(uniqueCode)는 절대 변경하지 않는다(registeredAt이 앞선 기존 등록 우선).
 * - 동일 고유번호 충돌 시 먼저 등록된 항목이 고유번호를 유지한다.
 * - 기존에 등록된 사용자 지정 기기 이름은 플랫폼 기본값으로 절대 덮어쓰지 않는다.
 * - 삭제된 기기(removedPrograms)는 수동 재등록(reRegisteredAt/registeredAt > removedAt)이 없는 한
 *   단순 lastSeenAt·시계 오차·구버전 동기화 데이터로 절대 부활하지 않는다.
 */
export function mergeAccountBucketsV2(
  localBucket: AccountProgramLinkBucketV2,
  remoteBucket: AccountProgramLinkBucketV2
): AccountProgramLinkBucketV2 {
  const accountEmail = localBucket.accountEmail || remoteBucket.accountEmail;

  // 1. 삭제된 기기/프로그램 툼스톤 병합 (최신 removedAt 우선)
  const mergedRemovedPrograms: Record<string, RemovedProgramRecordV2> = {};
  for (const sourceRemoved of [remoteBucket.removedPrograms, localBucket.removedPrograms]) {
    if (!sourceRemoved) continue;
    for (const [regKey, record] of Object.entries(sourceRemoved)) {
      const cleanRegKey = buildRegistrationKey(accountEmail, record.programId, record.deviceId) || regKey;
      const existing = mergedRemovedPrograms[cleanRegKey];
      if (!existing || parseIsoMs(record.removedAt) >= parseIsoMs(existing.removedAt)) {
        mergedRemovedPrograms[cleanRegKey] = {
          ...record,
          registrationKey: cleanRegKey,
        };
      }
    }
  }

  // 2. 연결 해제/권한 회수 툼스톤 병합 (최신 revokedAt 우선)
  const mergedRevokedLinks: Record<string, RevokedLinkRecordV2> = {};
  for (const sourceRevoked of [remoteBucket.revokedLinks, localBucket.revokedLinks]) {
    if (!sourceRevoked) continue;
    for (const [revKey, record] of Object.entries(sourceRevoked)) {
      const existing = mergedRevokedLinks[revKey];
      if (!existing || parseIsoMs(record.revokedAt) >= parseIsoMs(existing.revokedAt)) {
        mergedRevokedLinks[revKey] = { ...record };
      }
    }
  }

  // 3. 등록 프로그램 병합 (삭제 툼스톤이 더 최신이면 부활시키지 않음)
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
      const isNewerSeen = parseIsoMs(clean.lastSeenAt) > parseIsoMs(existing.lastSeenAt);
      const latestReRegIso =
        parseIsoMs(clean.reRegisteredAt) > parseIsoMs(existing.reRegisteredAt)
          ? clean.reRegisteredAt
          : existing.reRegisteredAt;
      byRegKey.set(clean.registrationKey, {
        ...existing,
        deviceName: choosePreferredDeviceName(existing.deviceName, clean.deviceName, isNewerSeen),
        lastSeenAt: isNewerSeen ? clean.lastSeenAt : existing.lastSeenAt,
        ...(latestReRegIso ? { reRegisteredAt: latestReRegIso } : {}),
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

  // 삭제 툼스톤 적용: 수동 재등록(reRegisteredAt / registeredAt)이 removedAt보다 최신이 아닌 한 영구 제거 유지
  // (단순 lastSeenAt·오프라인 구버전 스냅샷·시계 오차로 인한 부활 원천 차단)
  const activePrograms: RegisteredProgramEntryV2[] = [];
  for (const entry of byRegKey.values()) {
    const removed = findMatchingRemovedRecord(mergedRemovedPrograms, {
      registrationKey: entry.registrationKey,
      programId: entry.programId,
      uniqueCode: entry.uniqueCode,
    });
    if (removed) {
      const explicitRegistrationMs = Math.max(
        parseIsoMs(entry.registeredAt),
        parseIsoMs(entry.reRegisteredAt)
      );
      if (parseIsoMs(removed.removedAt) >= explicitRegistrationMs) {
        continue;
      }
    }
    activePrograms.push(entry);
  }

  // 4. 연동 슬롯 병합 (최신 linkedAt 우선 + revokedLinks/removedPrograms 필터링)
  const allSourceKeys = new Set<string>([
    ...Object.keys(remoteBucket.linksBySource || {}),
    ...Object.keys(localBucket.linksBySource || {}),
  ]);
  const mergedLinksBySource: Record<
    string,
    Partial<Record<ProgramLinkFeatureSlot, LinkedFeatureTargetV2>>
  > = {};

  for (const sourceKey of allSourceKeys) {
    const [sourceProgRaw, sourceDevRaw] = sourceKey.split('::');
    const sourceRegKey =
      isValidProgramId(sourceProgRaw) && sourceDevRaw
        ? buildRegistrationKey(accountEmail, sourceProgRaw, sourceDevRaw)
        : undefined;
    const sourceRemoved = sourceRegKey ? mergedRemovedPrograms[sourceRegKey] : undefined;

    const cleanSlotMap: Partial<Record<ProgramLinkFeatureSlot, LinkedFeatureTargetV2>> = {};
    for (const slot of ['diary', 'talk', 'os_peer'] as ProgramLinkFeatureSlot[]) {
      const localLink = localBucket.linksBySource?.[sourceKey]?.[slot];
      const remoteLink = remoteBucket.linksBySource?.[sourceKey]?.[slot];
      if (!localLink && !remoteLink) continue;

      let chosen: LinkedFeatureTargetV2;
      if (localLink && remoteLink) {
        chosen =
          parseIsoMs(localLink.linkedAt) >= parseIsoMs(remoteLink.linkedAt)
            ? localLink
            : remoteLink;
      } else {
        chosen = (localLink || remoteLink)!;
      }

      const chosenLinkedMs = parseIsoMs(chosen.linkedAt);

      if (sourceRemoved && parseIsoMs(sourceRemoved.removedAt) >= chosenLinkedMs) {
        continue;
      }

      // 슬롯 자체의 연결 해제/삭제 툼스톤 확인
      const revKey = buildRevokedLinkKey(sourceKey, slot);
      const revoked = mergedRevokedLinks[revKey];
      if (revoked && parseIsoMs(revoked.revokedAt) >= chosenLinkedMs) {
        continue;
      }

      // 대상 프로그램이 삭제된 경우에도 연결 제외 (registrationKey + uniqueCode 양쪽 검증)
      const targetRegKey = buildRegistrationKey(
        accountEmail || chosen.accountEmail,
        chosen.targetProgramId,
        chosen.targetDeviceId
      );
      const targetRemoved = findMatchingRemovedRecord(mergedRemovedPrograms, {
        registrationKey: targetRegKey,
        programId: chosen.targetProgramId,
        uniqueCode: chosen.targetUniqueCode,
      });
      if (targetRemoved && parseIsoMs(targetRemoved.removedAt) >= chosenLinkedMs) {
        continue;
      }

      cleanSlotMap[slot] = chosen;
    }

    if (Object.keys(cleanSlotMap).length > 0) {
      mergedLinksBySource[sourceKey] = cleanSlotMap;
    }
  }

  const pendingDriveSync = Boolean(localBucket.pendingDriveSync || remoteBucket.pendingDriveSync);

  return {
    accountEmail,
    accountUid: localBucket.accountUid || remoteBucket.accountUid,
    updatedAt: new Date().toISOString(),
    programs: activePrograms,
    linksBySource: mergedLinksBySource,
    removedPrograms: mergedRemovedPrograms,
    revokedLinks: mergedRevokedLinks,
    ...(pendingDriveSync ? { pendingDriveSync: true } : {}),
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

async function saveDeviceIdentityToIndexedDb(identity: LocalDeviceIdentityV2): Promise<void> {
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
          tx.objectStore('appData').put(identity, PROGRAM_LINK_V2_DEVICE_IDB_KEY);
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

async function loadDeviceIdentityFromIndexedDb(
  fallbackPlatform: RabbitOsPlatform
): Promise<LocalDeviceIdentityV2 | null> {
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
          const getReq = tx.objectStore('appData').get(PROGRAM_LINK_V2_DEVICE_IDB_KEY);
          getReq.onsuccess = () => {
            const val = getReq.result;
            db.close();
            resolve(parseLocalDeviceIdentity(val, fallbackPlatform));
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

export interface ProgramLinkNativePersistenceBridge {
  loadSnapshot: () => Promise<{
    identityPayload: string | null;
    registryPayload: string | null;
  } | null>;
  saveSnapshot: (options: {
    identityPayload?: string;
    registryPayload?: string;
  }) => Promise<boolean>;
}

const defaultNativePersistenceBridge: ProgramLinkNativePersistenceBridge = {
  loadSnapshot: () => loadNativeProgramLinkSnapshot(),
  saveSnapshot: (options) => saveNativeProgramLinkSnapshot(options),
};

export interface GoogleProgramLinkV2ManagerOptions {
  storage?: Storage;
  randomFn?: () => number;
  enableDriveSync?: boolean;
  nativeBridge?: ProgramLinkNativePersistenceBridge | null;
  osPlatformOverride?: RabbitOsPlatform;
}

function collectActiveOsRegistrations(
  store: ProgramLinkV2PersistentStore
): RegisteredProgramEntryV2[] {
  const result: RegisteredProgramEntryV2[] = [];
  for (const bucket of Object.values(store.accounts)) {
    if (!bucket || !Array.isArray(bucket.programs)) continue;
    const removedMap = bucket.removedPrograms || {};
    for (const prog of bucket.programs) {
      if (prog.programId !== CURRENT_PROGRAM_ID) continue;
      const removed = findMatchingRemovedRecord(removedMap, {
        registrationKey: prog.registrationKey,
        programId: prog.programId,
        uniqueCode: prog.uniqueCode,
      });
      if (removed) {
        const explicitMs = Math.max(parseIsoMs(prog.registeredAt), parseIsoMs(prog.reRegisteredAt));
        if (parseIsoMs(removed.removedAt) >= explicitMs) continue;
      }
      result.push(prog);
    }
  }
  return result;
}

function resolveCanonicalDeviceIdentity(params: {
  localCandidate: LocalDeviceIdentityV2 | null;
  idbCandidate: LocalDeviceIdentityV2 | null;
  nativeCandidate: LocalDeviceIdentityV2 | null;
  mergedStore: ProgramLinkV2PersistentStore;
  hadLocalIdentityAtBoot: boolean;
  osPlatform: RabbitOsPlatform;
}): LocalDeviceIdentityV2 | null {
  const {
    localCandidate,
    idbCandidate,
    nativeCandidate,
    mergedStore,
    hadLocalIdentityAtBoot,
    osPlatform,
  } = params;

  const activeOsRegs = collectActiveOsRegistrations(mergedStore);
  const regByDeviceId = new Map<string, RegisteredProgramEntryV2>();
  for (const reg of activeOsRegs) {
    const existing = regByDeviceId.get(reg.deviceId);
    if (!existing || parseIsoMs(reg.registeredAt) < parseIsoMs(existing.registeredAt)) {
      regByDeviceId.set(reg.deviceId, reg);
    }
  }

  // 우선순위 1: 로컬·IDB·네이티브 중 실제 활성 OS 등록 기록이 존재하는 기기 식별자 채택
  // (APK 업데이트로 localStorage가 초기화되어 새 임시 deviceId가 생겼더라도 기존 등록 기기 식별자 복원)
  const rawCandidates = [nativeCandidate, idbCandidate, localCandidate].filter(
    (c): c is LocalDeviceIdentityV2 => Boolean(c)
  );

  const registeredCandidates = rawCandidates.filter((c) => regByDeviceId.has(c.deviceId));
  let chosen: LocalDeviceIdentityV2 | null = null;

  if (registeredCandidates.length > 0) {
    // 가장 먼저 등록된(원본) 기기 식별자 선택
    registeredCandidates.sort((a, b) => {
      const regA = regByDeviceId.get(a.deviceId)!;
      const regB = regByDeviceId.get(b.deviceId)!;
      return parseIsoMs(regA.registeredAt) - parseIsoMs(regB.registeredAt);
    });
    chosen = { ...registeredCandidates[0] };
  } else if (rawCandidates.length > 0) {
    // 등록 전 상태라면 네이티브/IDB/로컬 중 가장 먼저 생성된 영속 식별자 유지
    const sorted = [...rawCandidates].sort((a, b) => {
      // localStorage가 부팅 시 비어있었다면 네이티브/IDB를 우선
      if (!hadLocalIdentityAtBoot) {
        const aIsLocalOnly = localCandidate && a.deviceId === localCandidate.deviceId && a !== nativeCandidate && a !== idbCandidate;
        const bIsLocalOnly = localCandidate && b.deviceId === localCandidate.deviceId && b !== nativeCandidate && b !== idbCandidate;
        if (aIsLocalOnly && !bIsLocalOnly) return 1;
        if (!aIsLocalOnly && bIsLocalOnly) return -1;
      }
      return parseIsoMs(a.createdAt) - parseIsoMs(b.createdAt);
    });
    chosen = { ...sorted[0] };
  }

  // 우선순위 2 (구버전 APK 마이그레이션 안전망):
  // 부팅 시 localStorage가 비어 있었고 별도 identity 키도 없으나,
  // 로컬 IDB/네이티브 레지스트리에 현재 OS 플랫폼용 활성 OS 등록이 명확히 존재하는 경우 기존 기기 식별자·이름 복구
  if (
    !hadLocalIdentityAtBoot &&
    (!chosen || !regByDeviceId.has(chosen.deviceId)) &&
    !nativeCandidate &&
    !idbCandidate &&
    activeOsRegs.length > 0
  ) {
    const samePlatformRegs = activeOsRegs.filter((r) => r.osPlatform === osPlatform);
    if (samePlatformRegs.length === 1) {
      const recovered = samePlatformRegs[0];
      chosen = {
        deviceId: recovered.deviceId,
        deviceName: recovered.deviceName,
        osPlatform: recovered.osPlatform,
        createdAt: recovered.registeredAt,
        deviceNameCustomized: !isDefaultDeviceName(recovered.deviceName),
      };
    }
  }

  if (!chosen) return null;

  // 동일 deviceId를 공유하는 모든 계층(로컬·IDB·네이티브·등록 레코드)에서 기존 사용자 지정 기기 이름 보존
  let bestName = chosen.deviceName;
  let bestCustomized = Boolean(chosen.deviceNameCustomized || !isDefaultDeviceName(bestName));

  for (const cand of rawCandidates) {
    if (cand.deviceId !== chosen.deviceId) continue;
    bestName = choosePreferredDeviceName(bestName, cand.deviceName, false);
    if (!isDefaultDeviceName(cand.deviceName) || cand.deviceNameCustomized) {
      bestCustomized = true;
    }
  }

  const matchedReg = regByDeviceId.get(chosen.deviceId);
  if (matchedReg) {
    bestName = choosePreferredDeviceName(bestName, matchedReg.deviceName, false);
    if (!isDefaultDeviceName(matchedReg.deviceName)) {
      bestCustomized = true;
    }
  }

  return {
    ...chosen,
    deviceName: bestName,
    deviceNameCustomized: bestCustomized,
  };
}

export class GoogleProgramLinkV2Manager {
  private storage?: Storage;
  private randomFn?: () => number;
  private enableDriveSync: boolean;
  private nativeBridge: ProgramLinkNativePersistenceBridge | null;
  private osPlatformOverride?: RabbitOsPlatform;
  private store: ProgramLinkV2PersistentStore;
  private identityCache: LocalDeviceIdentityV2 | null = null;
  private hadLocalIdentityAtBoot: boolean;
  private hydrationPromise: Promise<void> | null = null;
  private hydrated = false;
  private listeners = new Set<() => void>();

  constructor(options: GoogleProgramLinkV2ManagerOptions = {}) {
    this.storage =
      options.storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    this.randomFn = options.randomFn;
    this.enableDriveSync = options.enableDriveSync ?? true;
    this.nativeBridge =
      options.nativeBridge !== undefined
        ? options.nativeBridge
        : options.storage !== undefined
          ? null
          : defaultNativePersistenceBridge;
    this.osPlatformOverride = options.osPlatformOverride;
    this.hadLocalIdentityAtBoot = Boolean(
      readLocalDeviceIdentityOnly(
        this.storage,
        this.osPlatformOverride ?? detectCurrentOsPlatform()
      )
    );
    this.store = this.readFromLocalStorage();
  }

  private resolveOsPlatform(): RabbitOsPlatform {
    return this.osPlatformOverride ?? detectCurrentOsPlatform();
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

  private persistIdentity(identity: LocalDeviceIdentityV2, forceDurableWrite = false): void {
    this.identityCache = identity;
    writeLocalDeviceIdentity(identity, this.storage);
    if (!this.hydrated && !forceDurableWrite) {
      return;
    }
    void saveDeviceIdentityToIndexedDb(identity);
    if (this.nativeBridge) {
      void this.nativeBridge
        .saveSnapshot({ identityPayload: JSON.stringify(identity) })
        .catch(() => false);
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
    if (this.hydrated) {
      void saveStoreToIndexedDb(this.store);
      if (this.nativeBridge) {
        const identityPayload = this.identityCache
          ? JSON.stringify(this.identityCache)
          : undefined;
        void this.nativeBridge
          .saveSnapshot({
            ...(identityPayload ? { identityPayload } : {}),
            registryPayload: serialized,
          })
          .catch(() => false);
      }
    }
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
   * 등록/동기화/삭제 전 영속 저장소 복원이 완료되었는지 보장한다.
   * (APK 업데이트 직후 비동기 복원보다 먼저 새 deviceId가 발급되는 경쟁 상태 방지)
   */
  async ensureHydrated(): Promise<void> {
    if (this.hydrated) return;
    if (!this.hydrationPromise) {
      this.hydrationPromise = this.hydrateFromPersistentStorage();
    }
    await this.hydrationPromise;
  }

  /**
   * 앱 재실행·기기 재부팅·APK 업데이트 후 localStorage + IndexedDB + Android 네이티브 SharedPreferences를
   * 상호 복원·병합하여 기존 기기 식별자(deviceId), 기기 이름(deviceName), 고정 고유번호, 삭제 툼스톤을 유지한다.
   */
  async hydrateFromPersistentStorage(): Promise<void> {
    const task = (async () => {
      const osPlatform = this.resolveOsPlatform();
      const localStore = this.readFromLocalStorage();
      const localIdentity =
        readLocalDeviceIdentityOnly(this.storage, osPlatform) || this.identityCache;

      const [idbStore, idbIdentity, nativeSnapshot] = await Promise.all([
        loadStoreFromIndexedDb(),
        loadDeviceIdentityFromIndexedDb(osPlatform),
        this.nativeBridge ? this.nativeBridge.loadSnapshot().catch(() => null) : Promise.resolve(null),
      ]);

      const nativeStore = nativeSnapshot?.registryPayload
        ? parseProgramLinkV2Store(nativeSnapshot.registryPayload)
        : null;
      const nativeIdentity = nativeSnapshot?.identityPayload
        ? parseLocalDeviceIdentity(nativeSnapshot.identityPayload, osPlatform)
        : null;

      // 3계층(localStorage + IndexedDB + Native SharedPreferences) 레지스트리 병합
      for (const extraStore of [idbStore, nativeStore]) {
        if (!extraStore) continue;
        for (const [accKey, extraBucket] of Object.entries(extraStore.accounts)) {
          const currentBucket = localStore.accounts[accKey];
          localStore.accounts[accKey] = currentBucket
            ? mergeAccountBucketsV2(currentBucket, extraBucket)
            : extraBucket;
        }
      }

      const canonicalIdentity = resolveCanonicalDeviceIdentity({
        localCandidate: localIdentity,
        idbCandidate: idbIdentity,
        nativeCandidate: nativeIdentity,
        mergedStore: localStore,
        hadLocalIdentityAtBoot: this.hadLocalIdentityAtBoot,
        osPlatform,
      });

      this.store = localStore;
      this.hydrated = true;
      if (canonicalIdentity) {
        this.persistIdentity(canonicalIdentity, true);
      }
      this.persistStore();

      if (this.enableDriveSync) {
        void this.flushPendingDriveSync();
      }
    })();

    this.hydrationPromise = task;
    await task;
  }

  getDeviceIdentity(): LocalDeviceIdentityV2 {
    const osPlatform = this.resolveOsPlatform();
    const existing = readLocalDeviceIdentityOnly(this.storage, osPlatform);
    if (existing) {
      this.identityCache = existing;
      return existing;
    }
    if (this.identityCache) {
      writeLocalDeviceIdentity(this.identityCache, this.storage);
      return this.identityCache;
    }
    const created = getOrCreateLocalDeviceIdentity(this.storage, osPlatform);
    // 복원 완료 전에는 영속 계층(IDB/Android SharedPreferences)을 임시 ID로 덮어쓰지 않음
    this.persistIdentity(created, false);
    return created;
  }

  renameCurrentDevice(nextDeviceName: string, accountEmail?: string | null): LocalDeviceIdentityV2 {
    const updated = updateLocalDeviceName(
      nextDeviceName,
      this.storage,
      this.resolveOsPlatform()
    );
    this.persistIdentity(updated);
    if (accountEmail && accountEmail.trim()) {
      const bucket = this.ensureAccountBucket(accountEmail);
      const regKey = buildRegistrationKey(accountEmail, CURRENT_PROGRAM_ID, updated.deviceId);
      const existing = bucket.programs.find((p) => p.registrationKey === regKey);
      if (existing) {
        existing.deviceName = updated.deviceName;
        existing.lastSeenAt = new Date().toISOString();
        bucket.updatedAt = new Date().toISOString();
        bucket.pendingDriveSync = true;
        this.persistStore();
        if (this.enableDriveSync) {
          void this.syncAccountRegistryWithGoogleDrive(accountEmail);
        }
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
      if (!existing.removedPrograms) existing.removedPrograms = {};
      if (!existing.revokedLinks) existing.revokedLinks = {};
      return existing;
    }
    const created: AccountProgramLinkBucketV2 = {
      accountEmail: accountEmail.trim(),
      accountUid,
      updatedAt: new Date().toISOString(),
      programs: [],
      linksBySource: {},
      removedPrograms: {},
      revokedLinks: {},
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
   * - 등록 전 반드시 영속 저장소(localStorage · IndexedDB · Android SharedPreferences) 복원을 완료하여
   *   APK 업데이트 직후 중복 기기가 생성되지 않도록 방지한다.
   * - 최초 등록 시: 앞자리 0을 허용하는 중복 없는 6자리 숫자 고유번호 자동 생성 후 고정
   * - 이미 등록된 경우: 새 번호를 생성하지 않고 기존 고정 고유번호 및 기존 기기 이름을 그대로 유지
   */
  async registerCurrentProgram(
    account: { email: string; displayName?: string; uid?: string },
    options?: { customDeviceName?: string; syncDrive?: boolean }
  ): Promise<RegisterProgramResultV2> {
    const email = account?.email?.trim();
    if (!email) {
      throw new Error('Google 계정이 연결되어 있어야 프로그램을 등록할 수 있습니다.');
    }

    await this.ensureHydrated();

    const explicitCustomName = options?.customDeviceName?.trim();
    if (explicitCustomName) {
      const currentBeforeRename = this.getDeviceIdentity();
      // 사용자가 기존에 커스텀 기기 이름을 지정해 둔 상태에서 기본 플랫폼 이름이 넘어온 경우 덮어쓰지 않음
      const preferred = choosePreferredDeviceName(
        currentBeforeRename.deviceName,
        explicitCustomName,
        true
      );
      if (preferred !== currentBeforeRename.deviceName) {
        const updatedId = updateLocalDeviceName(
          preferred,
          this.storage,
          this.resolveOsPlatform()
        );
        this.persistIdentity(updatedId);
      }
    }

    let device = this.getDeviceIdentity();
    const bucket = this.ensureAccountBucket(email, account.uid);
    let regKey = buildRegistrationKey(email, CURRENT_PROGRAM_ID, device.deviceId);

    let existing = bucket.programs.find((p) => p.registrationKey === regKey);
    if (!existing) {
      // 로컬 저장소 초기화 등으로 deviceId가 달라진 경우, 동일 프로그램·플랫폼의 기존 등록 기기를 우선 복원한다.
      const matchedByPlatform = bucket.programs
        .filter((p) => p.programId === CURRENT_PROGRAM_ID && p.osPlatform === device.osPlatform)
        .sort((a, b) => (b.lastSeenAt || '').localeCompare(a.lastSeenAt || ''))[0];
      if (matchedByPlatform) {
        const restoredIdentity: LocalDeviceIdentityV2 = {
          ...device,
          deviceId: matchedByPlatform.deviceId,
          deviceName: matchedByPlatform.deviceName || device.deviceName,
        };
        device = restoredIdentity;
        this.persistIdentity(restoredIdentity, true);
        regKey = matchedByPlatform.registrationKey;
        existing = matchedByPlatform;
      }
    }
    const prevRemoved = bucket.removedPrograms?.[regKey];
    const now = nextMonotonicIso(prevRemoved?.removedAt);
    const wasPreviouslyRemoved = Boolean(prevRemoved);
    if (bucket.removedPrograms?.[regKey]) {
      delete bucket.removedPrograms[regKey];
    }

    let entry: RegisteredProgramEntryV2;
    let createdNew = false;

    if (existing) {
      // 이미 등록된 경우 기존 6자리 고유번호와 기존 사용자 지정 기기 이름을 유지하며 새 번호를 절대 생성하지 않음
      const resolvedDeviceName = choosePreferredDeviceName(
        existing.deviceName,
        device.deviceName,
        Boolean(explicitCustomName)
      );
      existing.deviceName = resolvedDeviceName;
      existing.osPlatform = device.osPlatform;
      existing.lastSeenAt = now;
      if (wasPreviouslyRemoved) {
        existing.reRegisteredAt = now;
      }
      if (resolvedDeviceName !== device.deviceName) {
        this.persistIdentity({
          ...device,
          deviceName: resolvedDeviceName,
          deviceNameCustomized: !isDefaultDeviceName(resolvedDeviceName),
        });
      }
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
        ...(wasPreviouslyRemoved ? { reRegisteredAt: now } : {}),
      };
      bucket.programs.push(entry);
      bucket.updatedAt = now;
      createdNew = true;
    }

    this.persistIdentity(this.getDeviceIdentity());
    this.persistStore();

    let driveSync: DriveRegistrySyncResult | undefined;
    if ((options?.syncDrive ?? true) && this.enableDriveSync) {
      driveSync = await this.syncAccountRegistryWithGoogleDrive(email);
      // Drive 병합 후에도 현재 기기의 등록 엔트리를 최신 상태로 재조회하고 기존 기기 이름 반영
      const refreshed = this.getCurrentProgramRegistration(email);
      if (refreshed) {
        entry = refreshed;
        const currentIdentity = this.getDeviceIdentity();
        const bestName = choosePreferredDeviceName(
          currentIdentity.deviceName,
          refreshed.deviceName,
          false
        );
        if (bestName !== currentIdentity.deviceName) {
          this.persistIdentity({
            ...currentIdentity,
            deviceName: bestName,
            deviceNameCustomized: !isDefaultDeviceName(bestName),
          });
        }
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
      const prevRemoved = bucket.removedPrograms?.[existingByCode.registrationKey];
      const now = nextMonotonicIso(prevRemoved?.removedAt);
      if (bucket.removedPrograms?.[existingByCode.registrationKey]) {
        delete bucket.removedPrograms[existingByCode.registrationKey];
      }
      existingByCode.deviceName = choosePreferredDeviceName(existingByCode.deviceName, deviceName, true);
      existingByCode.osPlatform = params.osPlatform;
      existingByCode.lastSeenAt = now;
      if (prevRemoved) {
        existingByCode.reRegisteredAt = now;
      }
      bucket.updatedAt = now;
      this.persistStore();
      return { ...existingByCode };
    }

    const deviceId =
      params.deviceId && params.deviceId.trim()
        ? params.deviceId.trim()
        : `dev-${params.osPlatform.toLowerCase()}-${cleanCode}`;
    const regKey = buildRegistrationKey(email, params.programId, deviceId);

    // 이전에 삭제된 기기라도 6자리 고유번호로 재등록 시 툼스톤보다 최신 시각(reRegisteredAt)으로 재활성화 허용
    let latestRemovedAt: string | undefined = bucket.removedPrograms?.[regKey]?.removedAt;
    if (bucket.removedPrograms) {
      for (const [k, rem] of Object.entries(bucket.removedPrograms)) {
        if (rem.uniqueCode === cleanCode && rem.programId === params.programId) {
          if (!latestRemovedAt || parseIsoMs(rem.removedAt) > parseIsoMs(latestRemovedAt)) {
            latestRemovedAt = rem.removedAt;
          }
          delete bucket.removedPrograms[k];
        }
      }
      delete bucket.removedPrograms[regKey];
    }

    const now = nextMonotonicIso(latestRemovedAt);
    const wasPreviouslyRemoved = Boolean(latestRemovedAt);

    const existingByKey = bucket.programs.find((p) => p.registrationKey === regKey);
    if (existingByKey) {
      // 이미 등록된 기기+프로그램이면 기존 고정 고유번호를 유지 (절대 새 번호로 덮어쓰지 않음)
      existingByKey.deviceName = choosePreferredDeviceName(existingByKey.deviceName, deviceName, true);
      existingByKey.osPlatform = params.osPlatform;
      existingByKey.lastSeenAt = now;
      if (wasPreviouslyRemoved) {
        existingByKey.reRegisteredAt = now;
      }
      bucket.updatedAt = now;
      this.persistStore();
      return { ...existingByKey };
    }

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
      ...(wasPreviouslyRemoved ? { reRegisteredAt: now } : {}),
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
    if (!bucket.revokedLinks) {
      bucket.revokedLinks = {};
    }

    const prevLink = bucket.linksBySource[sourceKey][params.slot];
    const targetSourceKey = buildSourceLinkKey(targetProgram.programId, targetProgram.deviceId);
    const reverseSlot = resolveReverseFeatureSlot(CURRENT_PROGRAM_ID, targetProgram.programId);

    // 이전 연결 대상이 있었고 다른 기기로 교체하는 경우, 기존 상대 프로그램의 역방향 연결 권한도 해제
    const forwardRevKey = buildRevokedLinkKey(sourceKey, params.slot);
    const reverseRevKey = buildRevokedLinkKey(targetSourceKey, reverseSlot);
    const afterIso = [
      bucket.revokedLinks[forwardRevKey]?.revokedAt,
      bucket.revokedLinks[reverseRevKey]?.revokedAt,
      prevLink?.linkedAt,
    ].reduce<string | undefined>(
      (acc, cur) => (parseIsoMs(cur) > parseIsoMs(acc) ? cur : acc),
      undefined
    );
    const now = nextMonotonicIso(afterIso);

    if (
      prevLink &&
      (prevLink.targetDeviceId !== targetProgram.deviceId ||
        prevLink.targetUniqueCode !== targetProgram.uniqueCode)
    ) {
      const oldTargetSourceKey = buildSourceLinkKey(
        prevLink.targetProgramId,
        prevLink.targetDeviceId
      );
      const oldReverseSlot = resolveReverseFeatureSlot(
        CURRENT_PROGRAM_ID,
        prevLink.targetProgramId
      );
      if (bucket.linksBySource[oldTargetSourceKey]?.[oldReverseSlot]) {
        delete bucket.linksBySource[oldTargetSourceKey]![oldReverseSlot];
      }
      bucket.revokedLinks[buildRevokedLinkKey(oldTargetSourceKey, oldReverseSlot)] = {
        sourceKey: oldTargetSourceKey,
        slot: oldReverseSlot,
        targetProgramId: CURRENT_PROGRAM_ID,
        targetDeviceId: currentDevice.deviceId,
        revokedAt: now,
        revokedByProgramId: CURRENT_PROGRAM_ID,
        revokedByDeviceId: currentDevice.deviceId,
        reason: 'target-replaced',
      };
    }

    // 새 연결 시 기존 해제/삭제 툼스톤을 최신 linkedAt으로 대체
    delete bucket.revokedLinks[forwardRevKey];
    delete bucket.revokedLinks[reverseRevKey];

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

    // 양방향 동기화·권한 확인을 위해 현재 OS가 등록되어 있다면 상대 프로그램의 역방향 연결 정보도 기록
    const currentReg = this.getCurrentProgramRegistration(email);
    if (currentReg) {
      if (!bucket.linksBySource[targetSourceKey]) {
        bucket.linksBySource[targetSourceKey] = {};
      }
      bucket.linksBySource[targetSourceKey][reverseSlot] = {
        slot: reverseSlot,
        targetProgramId: currentReg.programId,
        targetCategory: currentReg.programCategory,
        targetProgramName: currentReg.programName,
        targetDeviceId: currentReg.deviceId,
        targetDeviceName: currentReg.deviceName,
        targetOsPlatform: currentReg.osPlatform,
        targetUniqueCode: currentReg.uniqueCode,
        accountEmail: email,
        linkedAt: now,
        lastVerifiedAt: now,
        connectionStatus: 'verified',
        statusMessage: `${currentReg.deviceName} · ${currentReg.programName} ([#${currentReg.uniqueCode}]) 단일 대상 연결됨`,
      };
    }

    bucket.updatedAt = now;
    this.persistStore();

    if (this.enableDriveSync) {
      void this.syncAccountRegistryWithGoogleDrive(email);
    }

    return linked;
  }

  /**
   * 연동 기능의 대상 기기 양방향 연결 해제 및 권한 회수
   * - 기존 사용자 데이터·일정·기록은 절대 삭제하지 않는다.
   * - 양쪽 프로그램의 연결 정보를 모두 해제하고 툼스톤을 기록하여 재동기화 시 부활을 방지한다.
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
    const currentLink = slotMap?.[slot];
    if (!slotMap || !currentLink) return false;

    if (!bucket.revokedLinks) {
      bucket.revokedLinks = {};
    }

    const now = nextMonotonicIso(currentLink.linkedAt);

    // 1. 현재 프로그램(OS) 측 연결 해제 + 권한 회수 기록
    delete slotMap[slot];
    bucket.revokedLinks[buildRevokedLinkKey(sourceKey, slot)] = {
      sourceKey,
      slot,
      targetProgramId: currentLink.targetProgramId,
      targetDeviceId: currentLink.targetDeviceId,
      targetUniqueCode: currentLink.targetUniqueCode,
      revokedAt: now,
      revokedByProgramId: CURRENT_PROGRAM_ID,
      revokedByDeviceId: currentDevice.deviceId,
      reason: 'unlinked',
    };

    // 2. 상대 프로그램(예: 사이버 다이어리) 측 역방향 연결 해제 + 권한 회수 기록
    const targetSourceKey = buildSourceLinkKey(
      currentLink.targetProgramId,
      currentLink.targetDeviceId
    );
    const reverseSlot = resolveReverseFeatureSlot(CURRENT_PROGRAM_ID, currentLink.targetProgramId);
    if (bucket.linksBySource[targetSourceKey]?.[reverseSlot]) {
      delete bucket.linksBySource[targetSourceKey]![reverseSlot];
    }
    bucket.revokedLinks[buildRevokedLinkKey(targetSourceKey, reverseSlot)] = {
      sourceKey: targetSourceKey,
      slot: reverseSlot,
      targetProgramId: CURRENT_PROGRAM_ID,
      targetDeviceId: currentDevice.deviceId,
      revokedAt: now,
      revokedByProgramId: CURRENT_PROGRAM_ID,
      revokedByDeviceId: currentDevice.deviceId,
      reason: 'unlinked',
    };

    bucket.updatedAt = now;
    this.persistStore();

    if (this.enableDriveSync) {
      void this.syncAccountRegistryWithGoogleDrive(email);
    }

    return true;
  }

  /**
   * 연결 기기 목록에서 특정 등록 프로그램 또는 기기를 개별 삭제한다.
   * - 상대 기기가 오프라인이거나 기존 앱이 삭제된 상태에서도 즉시 등록 정보를 삭제한다.
   * - 사용자가 선택한 대상만 정확히 삭제하며, 다른 기기의 연결 상태에는 전혀 영향을 주지 않는다.
   * - 삭제된 기기는 영구 툼스톤(removedPrograms)으로 기록되어 재동기화 시 목록에 다시 나타나지 않는다.
   * - 기기 등록 정보 삭제와 사용자 데이터(일정·기록·아카이브)는 완전히 분리되어 데이터는 보존된다.
   */
  async removeConnectedDevice(params: {
    accountEmail: string;
    registrationKey?: string;
    uniqueCode?: string;
    deviceId?: string;
    syncDrive?: boolean;
  }): Promise<RemoveConnectedDeviceResultV2> {
    const email = params.accountEmail?.trim();
    if (!email) {
      return {
        ok: false,
        removedPrograms: [],
        revokedSlots: [],
        message: 'Google 계정이 연결되어 있지 않습니다.',
      };
    }

    await this.ensureHydrated();

    const key = normalizeAccountKey(email);
    const bucket = this.store.accounts[key];
    if (!bucket) {
      return {
        ok: false,
        removedPrograms: [],
        revokedSlots: [],
        message: '해당 계정의 연동 레지스트리를 찾을 수 없습니다.',
      };
    }

    const currentDevice = this.getDeviceIdentity();
    const selfRegKey = buildRegistrationKey(email, CURRENT_PROGRAM_ID, currentDevice.deviceId);
    const cleanRegKey = params.registrationKey?.trim();
    const cleanCode = params.uniqueCode?.trim();
    const cleanDeviceId = params.deviceId?.trim();

    // 선택한 기기/프로그램만 엄격히 격리 매칭 (다른 기기에 절대 영향 없음)
    const targetsToRemove = bucket.programs.filter((prog) => {
      if (prog.registrationKey === selfRegKey) return false;
      if (cleanRegKey) {
        return prog.registrationKey === cleanRegKey;
      }
      if (cleanCode) {
        return prog.uniqueCode === cleanCode;
      }
      if (cleanDeviceId) {
        return prog.deviceId === cleanDeviceId;
      }
      return false;
    });

    if (targetsToRemove.length === 0) {
      return {
        ok: false,
        removedPrograms: [],
        revokedSlots: [],
        message: '삭제할 연결 기기 정보를 찾을 수 없거나 현재 실행 중인 OS 자체는 삭제할 수 없습니다.',
      };
    }

    if (!bucket.removedPrograms) bucket.removedPrograms = {};
    if (!bucket.revokedLinks) bucket.revokedLinks = {};

    const latestRefIso = targetsToRemove.reduce<string | undefined>((acc, prog) => {
      const candidate =
        parseIsoMs(prog.lastSeenAt) >= parseIsoMs(prog.registeredAt)
          ? prog.lastSeenAt
          : prog.registeredAt;
      return parseIsoMs(candidate) > parseIsoMs(acc) ? candidate : acc;
    }, bucket.updatedAt);

    const now = nextMonotonicIso(latestRefIso);
    const removedRegKeys = new Set(targetsToRemove.map((p) => p.registrationKey));
    const removedSourceKeys = new Set(
      targetsToRemove.map((p) => buildSourceLinkKey(p.programId, p.deviceId))
    );
    const removedCodes = new Set(targetsToRemove.map((p) => p.uniqueCode));
    const revokedSlotsSet = new Set<ProgramLinkFeatureSlot>();

    // 1. 대상 프로그램 제거 및 삭제 툼스톤 기록
    bucket.programs = bucket.programs.filter((p) => !removedRegKeys.has(p.registrationKey));
    for (const prog of targetsToRemove) {
      bucket.removedPrograms[prog.registrationKey] = {
        registrationKey: prog.registrationKey,
        programId: prog.programId,
        deviceId: prog.deviceId,
        uniqueCode: prog.uniqueCode,
        removedAt: now,
        removedByProgramId: CURRENT_PROGRAM_ID,
        removedByDeviceId: currentDevice.deviceId,
      };
    }

    // 2. 양쪽 프로그램의 모든 연결 정보 해제 및 권한 회수 툼스톤 기록
    const currentOsSourceKey = buildSourceLinkKey(CURRENT_PROGRAM_ID, currentDevice.deviceId);
    for (const [sourceKey, slotMap] of Object.entries(bucket.linksBySource)) {
      if (!slotMap) continue;
      const sourceIsRemoved = removedSourceKeys.has(sourceKey);

      for (const slot of ['diary', 'talk', 'os_peer'] as ProgramLinkFeatureSlot[]) {
        const link = slotMap[slot];
        if (!link) continue;
        const targetSourceKey = buildSourceLinkKey(link.targetProgramId, link.targetDeviceId);
        const targetIsRemoved =
          removedSourceKeys.has(targetSourceKey) || removedCodes.has(link.targetUniqueCode);

        if (sourceIsRemoved || targetIsRemoved) {
          delete slotMap[slot];
          if (sourceKey === currentOsSourceKey) {
            revokedSlotsSet.add(slot);
          }
          const revTime = nextMonotonicIso(
            parseIsoMs(link.linkedAt) > parseIsoMs(now) ? link.linkedAt : now
          );
          bucket.revokedLinks[buildRevokedLinkKey(sourceKey, slot)] = {
            sourceKey,
            slot,
            targetProgramId: link.targetProgramId,
            targetDeviceId: link.targetDeviceId,
            targetUniqueCode: link.targetUniqueCode,
            revokedAt: revTime,
            revokedByProgramId: CURRENT_PROGRAM_ID,
            revokedByDeviceId: currentDevice.deviceId,
            reason: 'device-deleted',
          };
        }
      }

      if (Object.keys(slotMap).length === 0) {
        delete bucket.linksBySource[sourceKey];
      }
    }

    // 명시적으로 삭제된 대상의 역방향 슬롯에도 회수 툼스톤을 보장
    for (const prog of targetsToRemove) {
      const targetSourceKey = buildSourceLinkKey(prog.programId, prog.deviceId);
      const reverseSlot = resolveReverseFeatureSlot(CURRENT_PROGRAM_ID, prog.programId);
      const reverseRevKey = buildRevokedLinkKey(targetSourceKey, reverseSlot);
      if (!bucket.revokedLinks[reverseRevKey]) {
        bucket.revokedLinks[reverseRevKey] = {
          sourceKey: targetSourceKey,
          slot: reverseSlot,
          targetProgramId: CURRENT_PROGRAM_ID,
          targetDeviceId: currentDevice.deviceId,
          revokedAt: now,
          revokedByProgramId: CURRENT_PROGRAM_ID,
          revokedByDeviceId: currentDevice.deviceId,
          reason: 'device-deleted',
        };
      }
    }

    bucket.updatedAt = now;
    bucket.pendingDriveSync = true;
    this.persistStore();

    let driveSync: DriveRegistrySyncResult | undefined;
    if ((params.syncDrive ?? true) && this.enableDriveSync) {
      driveSync = await this.syncAccountRegistryWithGoogleDrive(email);
    }

    const revokedSlots = Array.from(revokedSlotsSet);
    const label =
      targetsToRemove.length === 1
        ? `${targetsToRemove[0].deviceName} · ${targetsToRemove[0].programName} (#${targetsToRemove[0].uniqueCode})`
        : `${targetsToRemove[0].deviceName} (${targetsToRemove.length}개 프로그램)`;

    return {
      ok: true,
      removedPrograms: targetsToRemove,
      revokedSlots,
      driveSync,
      message: `[${label}] 기기 등록 정보가 삭제되었습니다. 다른 기기 연결 상태와 기존 사용자 데이터는 그대로 유지되며, 삭제된 기기는 목록에 다시 나타나지 않습니다.`,
    };
  }

  /**
   * 원격 실행 및 양방향 달력 동기화 전, 해당 기능 슬롯의 연동 권한이 유효한지 엄격히 검증한다.
   */
  isFeatureLinkAuthorized(
    accountEmail: string | null | undefined,
    slot: ProgramLinkFeatureSlot
  ): FeatureLinkAuthorizationStatusV2 {
    if (!accountEmail || !accountEmail.trim()) {
      return {
        authorized: false,
        status: 'account-disconnected',
        target: null,
        currentRegistration: null,
        reason: 'Google 계정이 연결되어 있지 않습니다.',
      };
    }

    const email = accountEmail.trim();
    const key = normalizeAccountKey(email);
    const bucket = this.store.accounts[key];
    const currentDevice = this.getDeviceIdentity();
    const currentRegistration = this.getCurrentProgramRegistration(email);

    if (!bucket) {
      return {
        authorized: false,
        status: 'unlinked',
        target: null,
        currentRegistration,
        reason: '등록된 연동 정보가 없습니다.',
      };
    }

    const sourceKey = buildSourceLinkKey(CURRENT_PROGRAM_ID, currentDevice.deviceId);
    const currentLink = bucket.linksBySource[sourceKey]?.[slot] || null;

    if (!currentLink) {
      const revoked = bucket.revokedLinks?.[buildRevokedLinkKey(sourceKey, slot)];
      return {
        authorized: false,
        status: revoked ? 'revoked' : 'unlinked',
        target: null,
        currentRegistration,
        reason: revoked
          ? '양쪽 프로그램의 연결이 해제되어 원격 실행 및 동기화가 중단되었습니다.'
          : '연결된 대상 기기가 없습니다.',
      };
    }

    const revoked = bucket.revokedLinks?.[buildRevokedLinkKey(sourceKey, slot)];
    if (revoked && parseIsoMs(revoked.revokedAt) >= parseIsoMs(currentLink.linkedAt)) {
      return {
        authorized: false,
        status: 'revoked',
        target: null,
        currentRegistration,
        reason: '연동 권한이 해제되어 원격 실행 및 동기화가 중단되었습니다.',
      };
    }

    const matchedProgram = bucket.programs.find(
      (p) =>
        p.uniqueCode === currentLink.targetUniqueCode &&
        p.programId === currentLink.targetProgramId &&
        p.deviceId === currentLink.targetDeviceId
    );

    if (!matchedProgram) {
      return {
        authorized: false,
        status: 'target-missing',
        target: currentLink,
        currentRegistration,
        reason: '연결된 대상 기기가 삭제되었거나 레지스트리에서 찾을 수 없습니다.',
      };
    }

    const targetRegKey = buildRegistrationKey(
      email,
      matchedProgram.programId,
      matchedProgram.deviceId
    );
    const removed = bucket.removedPrograms?.[targetRegKey];
    if (removed && parseIsoMs(removed.removedAt) >= parseIsoMs(currentLink.linkedAt)) {
      return {
        authorized: false,
        status: 'revoked',
        target: null,
        currentRegistration,
        reason: '대상 기기가 삭제되어 연동 권한이 해제되었습니다.',
      };
    }

    return {
      authorized: true,
      status: currentLink.connectionStatus === 'verified' ? 'verified' : 'connected-local',
      target: currentLink,
      currentRegistration,
    };
  }

  /**
   * 연동 기능별 연결 상태 확인 (Google 계정 일치, 6자리 고유번호 유효성, 권한 회수 여부, Drive 레지스트리 동기화 상태 확인)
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
      const revoked = bucket.revokedLinks?.[buildRevokedLinkKey(sourceKey, slot)];
      return {
        slot,
        ok: false,
        status: revoked ? 'revoked' : 'unlinked',
        verifiedAt,
        message: revoked
          ? '상대 프로그램 또는 현재 기기에서 연결이 해제되어 동기화가 중단되었습니다.'
          : '연결된 대상 기기가 없습니다.',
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
   * 오프라인 상태에서 삭제되거나 변경된 계정의 레지스트리를 온라인 복구 시 Drive에 자동 반영한다.
   */
  async flushPendingDriveSync(accountEmail?: string): Promise<void> {
    if (!this.enableDriveSync) return;
    await this.ensureHydrated();
    const targetEmails = accountEmail?.trim()
      ? [accountEmail.trim()]
      : Object.values(this.store.accounts)
          .filter((b) => b.pendingDriveSync)
          .map((b) => b.accountEmail);
    for (const email of targetEmails) {
      const bucket = this.store.accounts[normalizeAccountKey(email)];
      if (!bucket?.pendingDriveSync) continue;
      await this.syncAccountRegistryWithGoogleDrive(email);
    }
  }

  /**
   * 기존 Google Drive API (drive.file) 서비스를 재사용하여
   * `CyberRabbit ProgramLink V2/CyberRabbit_ProgramLink_Registry_v2.json` 파일을 읽고 병합·업데이트한다.
   */
  async syncAccountRegistryWithGoogleDrive(accountEmail: string): Promise<DriveRegistrySyncResult> {
    const email = accountEmail.trim();
    if (!email) {
      return {
        synced: false,
        message: '연결된 Google 계정이 없습니다.',
      };
    }

    await this.ensureHydrated();

    let initialToken: string | null = null;
    try {
      initialToken = await ensureGoogleDriveAccessToken({ interactive: false });
    } catch {
      initialToken = null;
    }

    if (!initialToken) {
      return {
        synced: false,
        message: '로컬 저장소에 자동 저장되었습니다. (Drive API 토큰 활성화 시 클라우드 레지스트리와 자동 동기화됩니다)',
      };
    }

    try {
      const uploaded = await withGoogleDriveTokenRetry(
        { interactive: false, account: email },
        async (accessToken) => {
          const folderId = await ensureCyberDiaryBackupFolder(
            accessToken,
            PROGRAM_LINK_V2_DRIVE_FOLDER_NAME
          );
          const listed = await listDriveBackupFiles(accessToken, folderId);
          const registryFiles = listed.files
            .filter((f) => f.name === PROGRAM_LINK_V2_DRIVE_FILE_NAME)
            .sort((a, b) => parseIsoMs(b.modifiedTime) - parseIsoMs(a.modifiedTime));

          const localBucket = this.ensureAccountBucket(email);
          let existingFileId: string | undefined;

          if (registryFiles.length > 0) {
            const latestFile = registryFiles[0];
            existingFileId = latestFile.id;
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

          const bucketForUpload = { ...this.ensureAccountBucket(email) };
          delete bucketForUpload.pendingDriveSync;

          const payloadToUpload: ProgramLinkV2PersistentStore = {
            format: PROGRAM_LINK_V2_FORMAT,
            version: PROGRAM_LINK_V2_SCHEMA_VERSION,
            updatedAt: new Date().toISOString(),
            accounts: {
              [normalizeAccountKey(email)]: bucketForUpload,
            },
          };
          const jsonContent = JSON.stringify(payloadToUpload, null, 2);

          if (existingFileId) {
            try {
              return await updateDriveJsonFile({
                accessToken,
                fileId: existingFileId,
                jsonContent,
              });
            } catch (patchErr) {
              if (!(patchErr instanceof DriveFileNotFoundError)) {
                throw patchErr;
              }
            }
          }

          return await uploadBackupJsonMultipart({
            accessToken,
            folderId,
            fileName: PROGRAM_LINK_V2_DRIVE_FILE_NAME,
            jsonContent,
          });
        }
      );

      if (!uploaded) {
        return {
          synced: false,
          message: '로컬 저장소에 자동 저장되었습니다. (Drive API 토큰 활성화 시 클라우드 레지스트리와 자동 동기화됩니다)',
        };
      }

      const normKey = normalizeAccountKey(email);
      if (this.store.accounts[normKey]?.pendingDriveSync) {
        delete this.store.accounts[normKey].pendingDriveSync;
        this.persistStore();
      }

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
let onlineFlushListenerRegistered = false;

export function getGoogleProgramLinkV2Manager(): GoogleProgramLinkV2Manager {
  if (!singletonProgramLinkV2Manager) {
    singletonProgramLinkV2Manager = new GoogleProgramLinkV2Manager();
    void singletonProgramLinkV2Manager.hydrateFromPersistentStorage();
    if (typeof window !== 'undefined' && !onlineFlushListenerRegistered) {
      onlineFlushListenerRegistered = true;
      window.addEventListener('online', () => {
        void singletonProgramLinkV2Manager?.flushPendingDriveSync();
      });
    }
  }
  return singletonProgramLinkV2Manager;
}
