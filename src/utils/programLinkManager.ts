import {
  hasIndexedDb,
  hasLocalStorage,
  readIdbAppData,
  safeReadLocalJson,
  safeWriteLocalJson,
  writeIdbAppData,
} from './crossPlatformStorage';
import {
  extractAndSanitizeDiaryEntries,
  readDiaryEntriesSync,
  saveDiaryEntries,
  type DiaryEntry,
} from './diaryStorage';
import {
  isCapacitorAndroidRuntime,
  launchTabletOrPcShortcut,
} from './tabletAppLauncher';

export const PROGRAM_LINK_PROTOCOL_NAME = 'CyberRabbitProgramLink';
export const PROGRAM_LINK_PROTOCOL_VERSION = '1.0.0';

export const PROGRAM_LINK_REGISTRY_STORAGE_KEY = 'omnis_program_link_registry_v1';
export const PROGRAM_LINK_REGISTRY_IDB_KEY = 'program_link_registry_v1';

// Key contains 'auth_tokens' so shouldExcludeLocalStorageKey / shouldExcludeIdbAppDataKey
// automatically excludes sensitive session tokens from general backup files.
export const PROGRAM_LINK_AUTH_TOKENS_STORAGE_KEY = 'omnis_program_link_auth_tokens_v1';
export const PROGRAM_LINK_AUTH_TOKENS_IDB_KEY = 'program_link_auth_tokens_v1';

export const DEFAULT_OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const DEFAULT_REQUEST_TIMEOUT_MS = 8_000; // 8 seconds

export type ProgramId = 'cyber_rabbit_os' | 'diary' | 'lovey_talk' | (string & {});

export type DevicePlatform = 'windows' | 'android' | 'web' | 'tablet' | 'other';

export type ProgramLinkErrorCode =
  | 'AUTH_CODE_INVALID'
  | 'AUTH_CODE_EXPIRED'
  | 'AUTH_CODE_ALREADY_USED'
  | 'CONNECTION_REJECTED'
  | 'AUTH_INVALID_TOKEN'
  | 'TARGET_NOT_CONFIGURED'
  | 'TARGET_NOT_CONNECTED'
  | 'TARGET_MISMATCH'
  | 'FEATURE_NOT_SUPPORTED'
  | 'PERMISSION_DENIED'
  | 'DUPLICATE_REQUEST'
  | 'REQUEST_TIMEOUT'
  | 'REMOTE_LAUNCH_RESTRICTED'
  | 'VERSION_INCOMPATIBLE'
  | 'NETWORK_RELAY_UNAVAILABLE';

export type ConnectionLiveStatus =
  | 'CONNECTED'
  | 'OFFLINE'
  | 'DISCONNECTED'
  | 'CHECKING';

export type FeatureSlotId =
  | 'diary.launch'
  | 'diary.calendar.read'
  | 'lovey_talk.launch'
  | 'os.launch'
  | (string & {});

export type ProtocolActionFeatureId =
  | 'app.launch'
  | 'diary.calendar.read'
  | 'diary.entry.write'
  | 'diary.entry.delete'
  | 'lovey_talk.status.read'
  | 'system.ping'
  | (string & {});

export interface KnownProgramDefinition {
  id: ProgramId;
  name: string;
  defaultPackageOrUrl?: string;
}

export const KNOWN_PROGRAMS: Record<string, KnownProgramDefinition> = {
  cyber_rabbit_os: {
    id: 'cyber_rabbit_os',
    name: 'CyberRabbit OS',
  },
  diary: {
    id: 'diary',
    name: '다이어리',
    defaultPackageOrUrl: 'com.cyberrabbit.diary',
  },
  lovey_talk: {
    id: 'lovey_talk',
    name: '러비러비톡',
    defaultPackageOrUrl: 'com.cyberrabbit.loveytalk',
  },
};

export interface ProgramLinkFeatureSlotDefinition {
  slotId: FeatureSlotId;
  label: string;
  description: string;
  targetProgramId: ProgramId;
  targetProgramName: string;
  actionFeatureId: ProtocolActionFeatureId;
  requiresApproval: boolean;
}

export const PROGRAM_LINK_FEATURE_SLOTS: ProgramLinkFeatureSlotDefinition[] = [
  {
    slotId: 'diary.launch',
    label: '다이어리 실행',
    description: '지정된 기기의 다이어리 프로그램을 실행하거나 화면으로 호출합니다.',
    targetProgramId: 'diary',
    targetProgramName: '다이어리',
    actionFeatureId: 'app.launch',
    requiresApproval: false,
  },
  {
    slotId: 'diary.calendar.read',
    label: '다이어리 달력 데이터 조회',
    description: '지정된 기기의 다이어리에서 일정·달력 데이터를 읽기 전용으로 가져와 OS 달력에 반영합니다.',
    targetProgramId: 'diary',
    targetProgramName: '다이어리',
    actionFeatureId: 'diary.calendar.read',
    requiresApproval: false,
  },
  {
    slotId: 'lovey_talk.launch',
    label: '러비러비톡 실행',
    description: '지정된 기기의 러비러비톡 프로그램을 실행하거나 화면으로 호출합니다.',
    targetProgramId: 'lovey_talk',
    targetProgramName: '러비러비톡',
    actionFeatureId: 'app.launch',
    requiresApproval: false,
  },
];

export interface PeerEndpointInfo {
  programId: ProgramId;
  programName: string;
  deviceId: string;
  deviceName: string;
  platform: DevicePlatform;
  protocolVersion: string;
  supportedFeatures?: ProtocolActionFeatureId[];
}

export interface OneTimeAuthCodeState {
  code: string;
  formattedCode: string;
  issuer: PeerEndpointInfo;
  issuedAt: number;
  expiresAt: number;
  status: 'ACTIVE' | 'REQUESTED' | 'CONSUMED' | 'EXPIRED';
  requestId?: string;
}

export interface IncomingPairingRequest {
  requestId: string;
  code: string;
  issuer: PeerEndpointInfo;
  requester: PeerEndpointInfo;
  createdAt: number;
  expiresAt: number;
  transport: 'local' | 'relay';
}

export interface PairedProgramConnection {
  connectionId: string;
  remoteProgramId: ProgramId;
  remoteProgramName: string;
  remoteDeviceId: string;
  remoteDeviceName: string;
  remotePlatform: DevicePlatform;
  remoteProtocolVersion: string;
  pairedAt: number;
  lastVerifiedAt: number | null;
  status: ConnectionLiveStatus;
  transport: 'local' | 'relay';
  launchTargetHint?: string;
}

export interface ProgramLinkRegistryState {
  version: 1;
  programId: ProgramId;
  programName: string;
  deviceId: string;
  deviceName: string;
  platform: DevicePlatform;
  relayBaseUrl: string;
  connections: PairedProgramConnection[];
  featureTargets: Record<string, string | null>;
}

export interface ProgramLinkRequestEnvelope {
  protocol: string;
  version: string;
  requestId: string;
  idempotencyKey: string;
  connectionId: string;
  authToken: string;
  timestamp: number;
  timeoutMs: number;
  featureId: ProtocolActionFeatureId;
  requiresApproval?: boolean;
  source: PeerEndpointInfo;
  target: PeerEndpointInfo;
  payload?: Record<string, unknown>;
}

export interface ProgramLinkResponseEnvelope {
  protocol: string;
  version: string;
  requestId: string;
  idempotencyKey: string;
  connectionId: string;
  timestamp: number;
  status: 'SUCCESS' | 'ERROR';
  result?: unknown;
  error?: {
    code: ProgramLinkErrorCode;
    message: string;
  } | null;
}

export interface ProgramLaunchResult {
  ok: boolean;
  launchState?: 'LAUNCHED' | 'REQUEST_DELIVERED' | 'REMOTE_LAUNCH_RESTRICTED';
  connection?: PairedProgramConnection;
  errorCode?: ProgramLinkErrorCode;
  message: string;
  osPolicyNotice?: string;
}

export interface DiaryCalendarQueryResult {
  ok: boolean;
  entries?: DiaryEntry[];
  entryCount?: number;
  connection?: PairedProgramConnection;
  errorCode?: ProgramLinkErrorCode;
  message: string;
}

type LocalBusMessage =
  | {
      type: 'OTP_REGISTER';
      otp: OneTimeAuthCodeState;
    }
  | {
      type: 'PAIRING_REQUEST';
      request: IncomingPairingRequest;
    }
  | {
      type: 'PAIRING_DECISION';
      requestId: string;
      code: string;
      accepted: boolean;
      issuer: PeerEndpointInfo;
      requester: PeerEndpointInfo;
      connectionId?: string;
      authToken?: string;
      errorCode?: ProgramLinkErrorCode;
      message?: string;
    }
  | {
      type: 'COMMAND_REQUEST';
      envelope: ProgramLinkRequestEnvelope;
    }
  | {
      type: 'COMMAND_RESPONSE';
      response: ProgramLinkResponseEnvelope;
    }
  | {
      type: 'SESSION_DISCONNECT';
      connectionId: string;
      byDeviceId: string;
    };

// In-process shared memory bus so multiple ProgramLinkManager instances in the same browser tab
// or Node test environment communicate with zero latency alongside BroadcastChannel across tabs.
const inProcessListeners = new Set<(msg: LocalBusMessage) => void>();
const sharedLocalOtps = new Map<string, OneTimeAuthCodeState>();

function emitToInProcessBus(msg: LocalBusMessage): void {
  for (const listener of Array.from(inProcessListeners)) {
    try {
      listener(msg);
    } catch {
      // Ignore listener errors
    }
  }
}

export function normalizeOtpCode(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[\s\-_]/g, '')
    .trim();
}

export function formatOtpCode(code: string): string {
  const clean = normalizeOtpCode(code);
  if (clean.length === 6) {
    return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  }
  return clean;
}

export function isCompatibleProtocolVersion(version: string): boolean {
  const major = String(version || '').trim().split('.')[0];
  return major === '1';
}

function randomHex(bytes = 6): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint8Array(bytes);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  let out = '';
  for (let i = 0; i < bytes * 2; i++) {
    out += Math.floor(Math.random() * 16).toString(16);
  }
  return out;
}

function generateSixCharOtp(): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint8Array(6);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => alphabet[b % alphabet.length]).join('');
  }
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

export function detectCurrentPlatform(): DevicePlatform {
  if (isCapacitorAndroidRuntime()) {
    return 'android';
  }
  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return 'android';
    if (/Windows/i.test(ua)) return 'windows';
    if (/iPad|Tablet/i.test(ua)) return 'tablet';
  }
  return 'web';
}

export function getDefaultDeviceName(programName: string, platform: DevicePlatform): string {
  const platformLabel =
    platform === 'android'
      ? 'Android'
      : platform === 'windows'
      ? 'Windows PC'
      : platform === 'tablet'
      ? '태블릿'
      : '웹/PC';
  return `${programName} (${platformLabel})`;
}

export type FeatureRequestHandler = (
  payload: Record<string, unknown> | undefined,
  envelope: ProgramLinkRequestEnvelope
) => Promise<unknown> | unknown;

export type SensitiveApprovalCallback = (
  envelope: ProgramLinkRequestEnvelope
) => Promise<boolean> | boolean;

export interface ProgramLinkManagerOptions {
  programId?: ProgramId;
  programName?: string;
  deviceId?: string;
  deviceName?: string;
  platform?: DevicePlatform;
  relayBaseUrl?: string;
  storageNamespace?: string;
  nowFn?: () => number;
  fetchFn?: typeof fetch;
  enableBroadcastChannel?: boolean;
  customHandlers?: Partial<Record<ProtocolActionFeatureId, FeatureRequestHandler>>;
  onApprovalRequired?: SensitiveApprovalCallback;
  allowBackgroundRemoteLaunch?: boolean;
}

export class ProgramLinkManager {
  private registryKey: string;
  private registryIdbKey: string;
  private tokenStorageKey: string;
  private tokenIdbKey: string;

  private state: ProgramLinkRegistryState;
  private authTokens: Record<string, string> = {};
  private activeOtp: OneTimeAuthCodeState | null = null;
  private incomingRequests = new Map<string, IncomingPairingRequest>();

  private nowFn: () => number;
  private fetchFn: typeof fetch | null;
  private broadcastChannel: BroadcastChannel | null = null;
  private inProcessListener: (msg: LocalBusMessage) => void;
  private stateListeners = new Set<() => void>();

  private pendingPairingWaiters = new Map<
    string,
    {
      resolve: (conn: PairedProgramConnection) => void;
      reject: (err: { code: ProgramLinkErrorCode; message: string }) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  private pendingCommandWaiters = new Map<
    string,
    {
      resolve: (res: ProgramLinkResponseEnvelope) => void;
      reject: (err: { code: ProgramLinkErrorCode; message: string }) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  private inFlightFeatureRequests = new Set<string>();
  private processedIdempotencyKeys = new Map<string, number>();
  private customHandlers: Partial<Record<ProtocolActionFeatureId, FeatureRequestHandler>>;
  private onApprovalRequired?: SensitiveApprovalCallback;
  private allowBackgroundRemoteLaunch: boolean;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: ProgramLinkManagerOptions = {}) {
    const ns = options.storageNamespace ? `_${options.storageNamespace}` : '';
    this.registryKey = `${PROGRAM_LINK_REGISTRY_STORAGE_KEY}${ns}`;
    this.registryIdbKey = `${PROGRAM_LINK_REGISTRY_IDB_KEY}${ns}`;
    this.tokenStorageKey = `${PROGRAM_LINK_AUTH_TOKENS_STORAGE_KEY}${ns}`;
    this.tokenIdbKey = `${PROGRAM_LINK_AUTH_TOKENS_IDB_KEY}${ns}`;

    this.nowFn = options.nowFn || (() => Date.now());
    this.fetchFn =
      options.fetchFn !== undefined
        ? options.fetchFn
        : typeof fetch === 'function'
        ? fetch.bind(globalThis)
        : null;

    this.customHandlers = { ...(options.customHandlers || {}) };
    this.onApprovalRequired = options.onApprovalRequired;
    this.allowBackgroundRemoteLaunch = options.allowBackgroundRemoteLaunch ?? true;

    const programId = options.programId || 'cyber_rabbit_os';
    const programName = options.programName || KNOWN_PROGRAMS[programId]?.name || programId;
    const platform = options.platform || detectCurrentPlatform();

    const loadedState = this.loadRegistrySync();
    const loadedTokens = this.loadTokensSync();
    this.authTokens = loadedTokens;

    const defaultFeatureTargets: Record<string, string | null> = {};
    for (const slot of PROGRAM_LINK_FEATURE_SLOTS) {
      defaultFeatureTargets[slot.slotId] = null;
    }

    const deviceId =
      options.deviceId ||
      loadedState?.deviceId ||
      `dev_${programId}_${randomHex(6)}`;

    const deviceName =
      options.deviceName ||
      loadedState?.deviceName ||
      getDefaultDeviceName(programName, platform);

    const restoredConnections: PairedProgramConnection[] = Array.isArray(loadedState?.connections)
      ? loadedState.connections.map((conn) => {
          const hasToken = Boolean(this.authTokens[conn.connectionId]);
          return {
            ...conn,
            status: hasToken && conn.status !== 'DISCONNECTED' ? conn.status : 'DISCONNECTED',
          };
        })
      : [];

    const restoredFeatureTargets: Record<string, string | null> = {
      ...defaultFeatureTargets,
      ...(loadedState?.featureTargets || {}),
    };

    // Clean up any feature target pointing to a non-existent or disconnected connection
    for (const [slotId, connId] of Object.entries(restoredFeatureTargets)) {
      if (!connId) continue;
      const found = restoredConnections.find((c) => c.connectionId === connId && c.status !== 'DISCONNECTED');
      if (!found) {
        restoredFeatureTargets[slotId] = null;
      }
    }

    this.state = {
      version: 1,
      programId,
      programName,
      deviceId,
      deviceName,
      platform,
      relayBaseUrl: options.relayBaseUrl ?? loadedState?.relayBaseUrl ?? '/api/program-link',
      connections: restoredConnections,
      featureTargets: restoredFeatureTargets,
    };

    this.persistSync();

    this.inProcessListener = (msg: LocalBusMessage) => {
      this.handleLocalBusMessage(msg);
    };
    inProcessListeners.add(this.inProcessListener);

    if (options.enableBroadcastChannel !== false && typeof BroadcastChannel !== 'undefined') {
      try {
        this.broadcastChannel = new BroadcastChannel('cyber_rabbit_program_link_v1');
        this.broadcastChannel.onmessage = (event: MessageEvent<LocalBusMessage>) => {
          if (event?.data) {
            this.handleLocalBusMessage(event.data);
          }
        };
      } catch {
        this.broadcastChannel = null;
      }
    }
  }

  private loadRegistrySync(): Partial<ProgramLinkRegistryState> | null {
    if (!hasLocalStorage()) return null;
    const raw = safeReadLocalJson<Partial<ProgramLinkRegistryState>>(this.registryKey);
    return raw && typeof raw === 'object' ? raw : null;
  }

  private loadTokensSync(): Record<string, string> {
    if (!hasLocalStorage()) return {};
    const raw = safeReadLocalJson<Record<string, string>>(this.tokenStorageKey);
    if (!raw || typeof raw !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === 'string' && v.trim()) {
        out[k] = v.trim();
      }
    }
    return out;
  }

  private persistSync(): void {
    if (hasLocalStorage()) {
      safeWriteLocalJson(this.registryKey, this.state);
      safeWriteLocalJson(this.tokenStorageKey, this.authTokens);
    }
    if (hasIndexedDb()) {
      void writeIdbAppData(this.registryIdbKey, this.state).catch(() => {});
      void writeIdbAppData(this.tokenIdbKey, this.authTokens).catch(() => {});
    }
  }

  async hydrateFromPersistentStorage(): Promise<void> {
    if (!hasIndexedDb()) return;
    try {
      const [idbRegistry, idbTokens] = await Promise.all([
        readIdbAppData<ProgramLinkRegistryState>(this.registryIdbKey),
        readIdbAppData<Record<string, string>>(this.tokenIdbKey),
      ]);
      if (idbTokens && typeof idbTokens === 'object') {
        this.authTokens = { ...idbTokens, ...this.authTokens };
      }
      if (idbRegistry && typeof idbRegistry === 'object' && Array.isArray(idbRegistry.connections)) {
        if (this.state.connections.length === 0 && idbRegistry.connections.length > 0) {
          this.state = {
            ...this.state,
            deviceId: idbRegistry.deviceId || this.state.deviceId,
            deviceName: idbRegistry.deviceName || this.state.deviceName,
            relayBaseUrl: idbRegistry.relayBaseUrl || this.state.relayBaseUrl,
            connections: idbRegistry.connections.map((conn) => ({
              ...conn,
              status: this.authTokens[conn.connectionId] ? conn.status : 'DISCONNECTED',
            })),
            featureTargets: {
              ...this.state.featureTargets,
              ...(idbRegistry.featureTargets || {}),
            },
          };
          this.persistSync();
          this.notifyListeners();
        }
      }
    } catch {
      // Ignore IDB hydration error
    }
  }

  startRelayPolling(intervalMs = 2500): void {
    this.stopRelayPolling();
    this.pollTimer = setInterval(() => {
      void this.pollRelayOnce();
    }, intervalMs);
  }

  stopRelayPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  destroy(): void {
    this.stopRelayPolling();
    inProcessListeners.delete(this.inProcessListener);
    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.close();
      } catch {
        // Ignore close error
      }
      this.broadcastChannel = null;
    }
    for (const waiter of this.pendingPairingWaiters.values()) {
      clearTimeout(waiter.timer);
    }
    this.pendingPairingWaiters.clear();
    for (const waiter of this.pendingCommandWaiters.values()) {
      clearTimeout(waiter.timer);
    }
    this.pendingCommandWaiters.clear();
  }

  subscribe(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  private notifyListeners(): void {
    for (const listener of Array.from(this.stateListeners)) {
      try {
        listener();
      } catch {
        // Ignore
      }
    }
  }

  getLocalEndpoint(): PeerEndpointInfo {
    const supported: ProtocolActionFeatureId[] = ['system.ping', 'app.launch'];
    if (this.state.programId === 'diary' || this.customHandlers['diary.calendar.read']) {
      supported.push('diary.calendar.read');
    }
    for (const key of Object.keys(this.customHandlers) as ProtocolActionFeatureId[]) {
      if (!supported.includes(key)) {
        supported.push(key);
      }
    }
    return {
      programId: this.state.programId,
      programName: this.state.programName,
      deviceId: this.state.deviceId,
      deviceName: this.state.deviceName,
      platform: this.state.platform,
      protocolVersion: PROGRAM_LINK_PROTOCOL_VERSION,
      supportedFeatures: supported,
    };
  }

  getState(): ProgramLinkRegistryState {
    return {
      ...this.state,
      connections: this.state.connections.map((c) => ({ ...c })),
      featureTargets: { ...this.state.featureTargets },
    };
  }

  getActiveOtp(): OneTimeAuthCodeState | null {
    if (!this.activeOtp) return null;
    if (this.activeOtp.status === 'ACTIVE' && this.nowFn() > this.activeOtp.expiresAt) {
      this.activeOtp = {
        ...this.activeOtp,
        status: 'EXPIRED',
      };
    }
    return { ...this.activeOtp };
  }

  getIncomingRequests(): IncomingPairingRequest[] {
    const now = this.nowFn();
    const valid: IncomingPairingRequest[] = [];
    for (const [id, req] of this.incomingRequests.entries()) {
      if (now > req.expiresAt) {
        this.incomingRequests.delete(id);
      } else {
        valid.push({ ...req });
      }
    }
    return valid;
  }

  setDeviceName(name: string): void {
    const trimmed = name.trim();
    if (!trimmed) return;
    this.state.deviceName = trimmed;
    this.persistSync();
    this.notifyListeners();
  }

  setRelayBaseUrl(url: string): void {
    const trimmed = url.trim() || '/api/program-link';
    this.state.relayBaseUrl = trimmed.replace(/\/+$/, '');
    this.persistSync();
    this.notifyListeners();
  }

  registerFeatureHandler(featureId: ProtocolActionFeatureId, handler: FeatureRequestHandler): void {
    this.customHandlers[featureId] = handler;
  }

  private emitLocalBus(msg: LocalBusMessage): void {
    emitToInProcessBus(msg);
    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.postMessage(msg);
      } catch {
        // Ignore postMessage failure
      }
    }
  }

  private async callRelay<T = any>(path: string, init?: RequestInit): Promise<T | null> {
    if (!this.fetchFn || !this.state.relayBaseUrl) return null;
    try {
      const url = `${this.state.relayBaseUrl}${path}`;
      const res = await this.fetchFn(url, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(init?.headers || {}),
        },
      });
      const json = await res.json().catch(() => null);
      return json as T;
    } catch {
      return null;
    }
  }

  // --- 1. One-Time Auth Code Generation ---
  async generateOneTimeAuthCode(ttlMs = DEFAULT_OTP_TTL_MS): Promise<OneTimeAuthCodeState> {
    // Invalidate any previous active OTP from this manager
    if (this.activeOtp) {
      const prevClean = normalizeOtpCode(this.activeOtp.code);
      const prevShared = sharedLocalOtps.get(prevClean);
      if (prevShared && prevShared.issuer.deviceId === this.state.deviceId) {
        prevShared.status = 'CONSUMED';
      }
    }

    const rawCode = generateSixCharOtp();
    const now = this.nowFn();
    const otp: OneTimeAuthCodeState = {
      code: rawCode,
      formattedCode: formatOtpCode(rawCode),
      issuer: this.getLocalEndpoint(),
      issuedAt: now,
      expiresAt: now + Math.max(1000, ttlMs),
      status: 'ACTIVE',
    };

    this.activeOtp = otp;
    sharedLocalOtps.set(rawCode, { ...otp });
    this.emitLocalBus({ type: 'OTP_REGISTER', otp });

    await this.callRelay('/otp/register', {
      method: 'POST',
      body: JSON.stringify(otp),
    });

    this.notifyListeners();
    return { ...otp };
  }

  // --- 2. One-Time Auth Code Input & Connection Request ---
  async requestConnectionWithCode(
    inputCode: string,
    options: { timeoutMs?: number } = {}
  ): Promise<PairedProgramConnection> {
    const cleanCode = normalizeOtpCode(inputCode);
    if (!cleanCode || cleanCode.length < 4) {
      throw {
        code: 'AUTH_CODE_INVALID' as ProgramLinkErrorCode,
        message: '올바른 일회용 인증번호를 입력해 주세요.',
      };
    }

    const now = this.nowFn();
    const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    const requester = this.getLocalEndpoint();

    // Check local bus first
    const localOtp = sharedLocalOtps.get(cleanCode);
    if (localOtp) {
      if (localOtp.issuer.deviceId === this.state.deviceId) {
        throw {
          code: 'TARGET_MISMATCH' as ProgramLinkErrorCode,
          message: '현재 기기에서 발급한 인증번호는 자기 자신에게 입력할 수 없습니다.',
        };
      }
      if (!isCompatibleProtocolVersion(localOtp.issuer.protocolVersion)) {
        throw {
          code: 'VERSION_INCOMPATIBLE' as ProgramLinkErrorCode,
          message: '상대 프로그램의 프로토콜 버전이 호환되지 않습니다.',
        };
      }
      if (localOtp.status === 'EXPIRED' || now > localOtp.expiresAt) {
        localOtp.status = 'EXPIRED';
        throw {
          code: 'AUTH_CODE_EXPIRED' as ProgramLinkErrorCode,
          message: '인증번호 유효시간이 만료되었습니다. 새 인증번호를 발급받아 주세요.',
        };
      }
      if (localOtp.status !== 'ACTIVE') {
        throw {
          code: 'AUTH_CODE_ALREADY_USED' as ProgramLinkErrorCode,
          message: '이미 사용되었거나 연결 요청이 진행 중인 일회용 인증번호입니다.',
        };
      }

      const requestId = `pair_req_${now}_${randomHex(4)}`;
      localOtp.status = 'REQUESTED';
      localOtp.requestId = requestId;

      const reqObj: IncomingPairingRequest = {
        requestId,
        code: cleanCode,
        issuer: localOtp.issuer,
        requester,
        createdAt: now,
        expiresAt: localOtp.expiresAt,
        transport: 'local',
      };

      return new Promise<PairedProgramConnection>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pendingPairingWaiters.delete(requestId);
          reject({
            code: 'REQUEST_TIMEOUT',
            message: '상대 프로그램에서 제한시간 내에 연결 요청을 수락하지 않았습니다.',
          });
        }, timeoutMs);

        this.pendingPairingWaiters.set(requestId, { resolve, reject, timer });
        this.emitLocalBus({ type: 'PAIRING_REQUEST', request: reqObj });
      });
    }

    // Fallback to HTTP Relay for cross-device / cross-network pairing
    const relayRes = await this.callRelay<{
      ok: boolean;
      request?: {
        requestId: string;
        code: string;
        issuer: PeerEndpointInfo;
        requester: PeerEndpointInfo;
        expiresAt: number;
      };
      error?: { code: ProgramLinkErrorCode; message: string };
    }>('/otp/request', {
      method: 'POST',
      body: JSON.stringify({
        code: cleanCode,
        requester,
      }),
    });

    if (!relayRes) {
      throw {
        code: 'NETWORK_RELAY_UNAVAILABLE' as ProgramLinkErrorCode,
        message: '인증번호를 확인할 수 없습니다. 동일 기기가 아닌 경우 중계 서버 연결 상태를 확인해 주세요.',
      };
    }

    if (!relayRes.ok || !relayRes.request) {
      throw {
        code: (relayRes.error?.code || 'AUTH_CODE_INVALID') as ProgramLinkErrorCode,
        message: relayRes.error?.message || '인증번호 검증에 실패했습니다.',
      };
    }

    const requestId = relayRes.request.requestId;
    const deadline = this.nowFn() + timeoutMs;

    while (this.nowFn() < deadline) {
      const pollRes = await this.callRelay<{
        ok: boolean;
        request?: {
          requestId: string;
          status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED';
          issuer: PeerEndpointInfo;
          connectionId?: string;
          authToken?: string;
        };
      }>(`/otp/pending?requestId=${encodeURIComponent(requestId)}`, {
        method: 'GET',
      });

      const statusObj = pollRes?.request;
      if (statusObj) {
        if (statusObj.status === 'ACCEPTED' && statusObj.connectionId && statusObj.authToken) {
          return this.saveAcceptedConnection({
            connectionId: statusObj.connectionId,
            authToken: statusObj.authToken,
            remotePeer: statusObj.issuer,
            transport: 'relay',
          });
        }
        if (statusObj.status === 'REJECTED') {
          throw {
            code: 'CONNECTION_REJECTED' as ProgramLinkErrorCode,
            message: '상대 프로그램에서 연결 요청을 거절했습니다.',
          };
        }
        if (statusObj.status === 'EXPIRED') {
          throw {
            code: 'AUTH_CODE_EXPIRED' as ProgramLinkErrorCode,
            message: '인증번호 유효시간이 만료되었습니다.',
          };
        }
      }

      await new Promise((r) => setTimeout(r, 250));
    }

    throw {
      code: 'REQUEST_TIMEOUT' as ProgramLinkErrorCode,
      message: '상대 프로그램의 연결 수락 대기 시간이 초과되었습니다.',
    };
  }

  // --- 3. Accept / Reject Incoming Connection Request ---
  async acceptIncomingRequest(requestId: string): Promise<PairedProgramConnection> {
    const req = this.incomingRequests.get(requestId);
    if (!req) {
      throw {
        code: 'AUTH_CODE_INVALID' as ProgramLinkErrorCode,
        message: '대기 중인 연결 요청을 찾을 수 없습니다.',
      };
    }

    const now = this.nowFn();
    if (now > req.expiresAt) {
      this.incomingRequests.delete(requestId);
      if (this.activeOtp && this.activeOtp.code === req.code) {
        this.activeOtp.status = 'EXPIRED';
      }
      this.notifyListeners();
      throw {
        code: 'AUTH_CODE_EXPIRED' as ProgramLinkErrorCode,
        message: '연결 요청의 인증번호 유효시간이 만료되었습니다.',
      };
    }

    this.incomingRequests.delete(requestId);
    const sharedOtp = sharedLocalOtps.get(req.code);
    if (sharedOtp) {
      sharedOtp.status = 'CONSUMED';
    }
    if (this.activeOtp && normalizeOtpCode(this.activeOtp.code) === req.code) {
      this.activeOtp.status = 'CONSUMED';
    }

    const connectionId = `conn_${now}_${randomHex(5)}`;
    const authToken = `pltok_${randomHex(20)}`;

    if (req.transport === 'relay') {
      const decisionRes = await this.callRelay<{
        ok: boolean;
        request?: { connectionId?: string; authToken?: string };
        error?: { code: ProgramLinkErrorCode; message: string };
      }>('/otp/decision', {
        method: 'POST',
        body: JSON.stringify({
          requestId,
          issuerDeviceId: this.state.deviceId,
          accept: true,
          connectionId,
          authToken,
        }),
      });
      if (decisionRes && !decisionRes.ok) {
        throw {
          code: decisionRes.error?.code || 'AUTH_CODE_INVALID',
          message: decisionRes.error?.message || '연결 수락 처리에 실패했습니다.',
        };
      }
    }

    const saved = this.saveAcceptedConnection({
      connectionId,
      authToken,
      remotePeer: req.requester,
      transport: req.transport,
    });

    this.emitLocalBus({
      type: 'PAIRING_DECISION',
      requestId,
      code: req.code,
      accepted: true,
      issuer: this.getLocalEndpoint(),
      requester: req.requester,
      connectionId,
      authToken,
    });

    return saved;
  }

  async rejectIncomingRequest(requestId: string): Promise<void> {
    const req = this.incomingRequests.get(requestId);
    if (!req) return;

    this.incomingRequests.delete(requestId);
    const sharedOtp = sharedLocalOtps.get(req.code);
    if (sharedOtp) {
      sharedOtp.status = 'CONSUMED';
    }
    if (this.activeOtp && normalizeOtpCode(this.activeOtp.code) === req.code) {
      this.activeOtp.status = 'CONSUMED';
    }

    if (req.transport === 'relay') {
      await this.callRelay('/otp/decision', {
        method: 'POST',
        body: JSON.stringify({
          requestId,
          issuerDeviceId: this.state.deviceId,
          accept: false,
        }),
      });
    }

    this.emitLocalBus({
      type: 'PAIRING_DECISION',
      requestId,
      code: req.code,
      accepted: false,
      issuer: this.getLocalEndpoint(),
      requester: req.requester,
      errorCode: 'CONNECTION_REJECTED',
      message: '상대 프로그램에서 연결 요청을 거절했습니다.',
    });

    this.notifyListeners();
  }

  private saveAcceptedConnection(params: {
    connectionId: string;
    authToken: string;
    remotePeer: PeerEndpointInfo;
    transport: 'local' | 'relay';
  }): PairedProgramConnection {
    const now = this.nowFn();
    // Replace any existing connection with the exact same remoteProgramId + remoteDeviceId
    const existingIdx = this.state.connections.findIndex(
      (c) =>
        c.remoteProgramId === params.remotePeer.programId &&
        c.remoteDeviceId === params.remotePeer.deviceId
    );

    let replacedOldConnectionId: string | null = null;
    if (existingIdx >= 0) {
      replacedOldConnectionId = this.state.connections[existingIdx].connectionId;
      delete this.authTokens[replacedOldConnectionId];
      this.state.connections.splice(existingIdx, 1);
    }

    const newConn: PairedProgramConnection = {
      connectionId: params.connectionId,
      remoteProgramId: params.remotePeer.programId,
      remoteProgramName: params.remotePeer.programName,
      remoteDeviceId: params.remotePeer.deviceId,
      remoteDeviceName: params.remotePeer.deviceName,
      remotePlatform: params.remotePeer.platform,
      remoteProtocolVersion: params.remotePeer.protocolVersion,
      pairedAt: now,
      lastVerifiedAt: now,
      status: 'CONNECTED',
      transport: params.transport,
      launchTargetHint: KNOWN_PROGRAMS[params.remotePeer.programId]?.defaultPackageOrUrl,
    };

    this.authTokens[params.connectionId] = params.authToken;
    this.state.connections.push(newConn);

    // Update feature targets:
    // 1. If a feature pointed to the old replaced connectionId for the same device, update it to the new connectionId.
    // 2. If a feature for this programId currently has NO target (null), automatically assign this first device.
    //    If a feature ALREADY has another device assigned, DO NOT overwrite it (prevents duplicate/unintended target hijack).
    for (const slot of PROGRAM_LINK_FEATURE_SLOTS) {
      if (slot.targetProgramId !== params.remotePeer.programId) continue;
      const currentTarget = this.state.featureTargets[slot.slotId];
      if (replacedOldConnectionId && currentTarget === replacedOldConnectionId) {
        this.state.featureTargets[slot.slotId] = newConn.connectionId;
      } else if (!currentTarget) {
        this.state.featureTargets[slot.slotId] = newConn.connectionId;
      }
    }

    this.persistSync();
    this.notifyListeners();
    return { ...newConn };
  }

  // --- 4. Per-Feature Single Target Device Management ---
  setFeatureTarget(featureSlotId: FeatureSlotId, connectionId: string | null): void {
    const slotDef = PROGRAM_LINK_FEATURE_SLOTS.find((s) => s.slotId === featureSlotId);
    if (connectionId === null || connectionId === '') {
      this.state.featureTargets[featureSlotId] = null;
      this.persistSync();
      this.notifyListeners();
      return;
    }

    const conn = this.state.connections.find((c) => c.connectionId === connectionId);
    if (!conn) {
      throw {
        code: 'TARGET_NOT_CONFIGURED' as ProgramLinkErrorCode,
        message: '선택한 연결 대상을 찾을 수 없습니다.',
      };
    }
    if (conn.status === 'DISCONNECTED' || !this.authTokens[conn.connectionId]) {
      throw {
        code: 'TARGET_NOT_CONNECTED' as ProgramLinkErrorCode,
        message: '해제된 연결은 기능 대상으로 지정할 수 없습니다.',
      };
    }
    if (slotDef && conn.remoteProgramId !== slotDef.targetProgramId) {
      throw {
        code: 'TARGET_MISMATCH' as ProgramLinkErrorCode,
        message: `${slotDef.label} 기능에는 ${slotDef.targetProgramName} 프로그램만 지정할 수 있습니다.`,
      };
    }

    // Atomically assign single target connectionId to this feature slot
    this.state.featureTargets[featureSlotId] = conn.connectionId;
    this.persistSync();
    this.notifyListeners();
  }

  getFeatureTargetConnection(featureSlotId: FeatureSlotId): PairedProgramConnection | null {
    const targetConnId = this.state.featureTargets[featureSlotId];
    if (!targetConnId) return null;
    const found = this.state.connections.find((c) => c.connectionId === targetConnId);
    if (!found || found.status === 'DISCONNECTED') return null;
    return { ...found };
  }

  // --- 5. Connection Status Check (Real Transport Verification) ---
  async checkConnectionStatus(
    connectionId: string,
    options: { timeoutMs?: number } = {}
  ): Promise<ConnectionLiveStatus> {
    const conn = this.state.connections.find((c) => c.connectionId === connectionId);
    if (!conn) return 'DISCONNECTED';

    const token = this.authTokens[connectionId];
    if (!token || conn.status === 'DISCONNECTED') {
      conn.status = 'DISCONNECTED';
      this.persistSync();
      this.notifyListeners();
      return 'DISCONNECTED';
    }

    try {
      const response = await this.sendFeatureCommand({
        connectionId,
        featureId: 'system.ping',
        payload: { pingAt: this.nowFn() },
        timeoutMs: options.timeoutMs ?? 2500,
      });

      if (response.status === 'SUCCESS') {
        conn.status = 'CONNECTED';
        conn.lastVerifiedAt = this.nowFn();
        this.persistSync();
        this.notifyListeners();
        return 'CONNECTED';
      }

      if (response.error?.code === 'AUTH_INVALID_TOKEN') {
        this.markConnectionDisconnectedLocally(connectionId);
        return 'DISCONNECTED';
      }
    } catch (err: any) {
      if (err?.code === 'AUTH_INVALID_TOKEN') {
        this.markConnectionDisconnectedLocally(connectionId);
        return 'DISCONNECTED';
      }
    }

    // Also check relay heartbeat presence if command timed out
    const hbRes = await this.callRelay<{
      ok: boolean;
      sessionStatus?: 'CONNECTED' | 'OFFLINE' | 'DISCONNECTED';
      peerLastSeenAt?: number | null;
      errorCode?: ProgramLinkErrorCode;
    }>('/heartbeat', {
      method: 'POST',
      body: JSON.stringify({
        endpoint: this.getLocalEndpoint(),
        connectionId,
        authToken: token,
      }),
    });

    if (hbRes?.sessionStatus === 'DISCONNECTED' || hbRes?.errorCode === 'AUTH_INVALID_TOKEN') {
      this.markConnectionDisconnectedLocally(connectionId);
      return 'DISCONNECTED';
    }

    if (hbRes?.ok && hbRes.sessionStatus === 'CONNECTED') {
      conn.status = 'CONNECTED';
      conn.lastVerifiedAt = hbRes.peerLastSeenAt || this.nowFn();
      this.persistSync();
      this.notifyListeners();
      return 'CONNECTED';
    }

    conn.status = 'OFFLINE';
    this.persistSync();
    this.notifyListeners();
    return 'OFFLINE';
  }

  async checkAllConnectionsStatus(timeoutMs = 2000): Promise<Record<string, ConnectionLiveStatus>> {
    const results: Record<string, ConnectionLiveStatus> = {};
    for (const conn of this.state.connections) {
      results[conn.connectionId] = await this.checkConnectionStatus(conn.connectionId, { timeoutMs });
    }
    return results;
  }

  // --- 6. Disconnection ---
  async disconnectConnection(connectionId: string): Promise<boolean> {
    const idx = this.state.connections.findIndex((c) => c.connectionId === connectionId);
    if (idx < 0) return false;

    const token = this.authTokens[connectionId];
    this.state.connections.splice(idx, 1);
    delete this.authTokens[connectionId];

    for (const [slotId, targetId] of Object.entries(this.state.featureTargets)) {
      if (targetId === connectionId) {
        this.state.featureTargets[slotId] = null;
      }
    }

    this.persistSync();
    this.notifyListeners();

    this.emitLocalBus({
      type: 'SESSION_DISCONNECT',
      connectionId,
      byDeviceId: this.state.deviceId,
    });

    await this.callRelay('/disconnect', {
      method: 'POST',
      body: JSON.stringify({
        connectionId,
        authToken: token,
        deviceId: this.state.deviceId,
      }),
    });

    return true;
  }

  private markConnectionDisconnectedLocally(connectionId: string): void {
    const idx = this.state.connections.findIndex((c) => c.connectionId === connectionId);
    if (idx >= 0) {
      this.state.connections.splice(idx, 1);
    }
    delete this.authTokens[connectionId];
    for (const [slotId, targetId] of Object.entries(this.state.featureTargets)) {
      if (targetId === connectionId) {
        this.state.featureTargets[slotId] = null;
      }
    }
    this.persistSync();
    this.notifyListeners();
  }

  // --- 7. Generic Feature Command Invocation ---
  async sendFeatureCommand(params: {
    connectionId: string;
    featureId: ProtocolActionFeatureId;
    payload?: Record<string, unknown>;
    idempotencyKey?: string;
    requiresApproval?: boolean;
    timeoutMs?: number;
  }): Promise<ProgramLinkResponseEnvelope> {
    const conn = this.state.connections.find((c) => c.connectionId === params.connectionId);
    if (!conn) {
      throw {
        code: 'TARGET_NOT_CONFIGURED' as ProgramLinkErrorCode,
        message: '연결 대상을 찾을 수 없습니다.',
      };
    }

    const authToken = this.authTokens[conn.connectionId];
    if (!authToken || conn.status === 'DISCONNECTED') {
      throw {
        code: 'AUTH_INVALID_TOKEN' as ProgramLinkErrorCode,
        message: '연결이 해제되었거나 인증 토큰이 유효하지 않습니다.',
      };
    }

    if (!isCompatibleProtocolVersion(conn.remoteProtocolVersion)) {
      throw {
        code: 'VERSION_INCOMPATIBLE' as ProgramLinkErrorCode,
        message: '연결된 프로그램의 버전이 호환되지 않습니다.',
      };
    }

    const inFlightKey = `${conn.connectionId}:${params.featureId}`;
    if (params.featureId !== 'system.ping' && this.inFlightFeatureRequests.has(inFlightKey)) {
      throw {
        code: 'DUPLICATE_REQUEST' as ProgramLinkErrorCode,
        message: '동일한 기능 요청이 이미 처리 중입니다.',
      };
    }

    const now = this.nowFn();
    const requestId = `req_${now}_${randomHex(5)}`;
    const idempotencyKey =
      params.idempotencyKey || `idem_${params.featureId}_${conn.connectionId}_${now}_${randomHex(3)}`;
    const timeoutMs = params.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

    const envelope: ProgramLinkRequestEnvelope = {
      protocol: PROGRAM_LINK_PROTOCOL_NAME,
      version: PROGRAM_LINK_PROTOCOL_VERSION,
      requestId,
      idempotencyKey,
      connectionId: conn.connectionId,
      authToken,
      timestamp: now,
      timeoutMs,
      featureId: params.featureId,
      requiresApproval: params.requiresApproval,
      source: this.getLocalEndpoint(),
      target: {
        programId: conn.remoteProgramId,
        programName: conn.remoteProgramName,
        deviceId: conn.remoteDeviceId,
        deviceName: conn.remoteDeviceName,
        platform: conn.remotePlatform,
        protocolVersion: conn.remoteProtocolVersion,
      },
      payload: params.payload,
    };

    if (params.featureId !== 'system.ping') {
      this.inFlightFeatureRequests.add(inFlightKey);
    }

    try {
      return await new Promise<ProgramLinkResponseEnvelope>((resolve, reject) => {
        let settled = false;
        const finishResolve = (res: ProgramLinkResponseEnvelope) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          this.pendingCommandWaiters.delete(requestId);
          resolve(res);
        };
        const finishReject = (err: { code: ProgramLinkErrorCode; message: string }) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          this.pendingCommandWaiters.delete(requestId);
          reject(err);
        };

        const timer = setTimeout(() => {
          finishReject({
            code: 'REQUEST_TIMEOUT',
            message: `연결된 ${conn.remoteProgramName} (${conn.remoteDeviceName})로부터 응답 시간이 초과되었습니다.`,
          });
        }, timeoutMs);

        this.pendingCommandWaiters.set(requestId, {
          resolve: finishResolve,
          reject: finishReject,
          timer,
        });

        // 1. Emit over local bus (instant if peer is on same device/browser)
        this.emitLocalBus({ type: 'COMMAND_REQUEST', envelope });

        // 2. If relay transport or local didn't immediately resolve, also dispatch to HTTP relay
        if (conn.transport === 'relay' || this.fetchFn) {
          void (async () => {
            if (settled) return;
            await this.callRelay('/session/sync', {
              method: 'POST',
              body: JSON.stringify({
                connectionId: conn.connectionId,
                authToken,
                peerA: envelope.source,
                peerB: envelope.target,
              }),
            });
            const cmdRes = await this.callRelay<{
              ok: boolean;
              error?: { code: ProgramLinkErrorCode; message: string };
            }>('/command', {
              method: 'POST',
              body: JSON.stringify(envelope),
            });
            if (cmdRes && !cmdRes.ok && cmdRes.error) {
              if (cmdRes.error.code === 'AUTH_INVALID_TOKEN' || cmdRes.error.code === 'DUPLICATE_REQUEST') {
                finishReject(cmdRes.error);
                return;
              }
            }
            // Poll relay response until settled
            while (!settled) {
              const poll = await this.callRelay<{
                ok: boolean;
                response?: ProgramLinkResponseEnvelope | null;
              }>(`/response/${encodeURIComponent(requestId)}`, {
                method: 'GET',
              });
              if (poll?.response) {
                finishResolve(poll.response);
                return;
              }
              await new Promise((r) => setTimeout(r, 150));
            }
          })();
        }
      });
    } finally {
      this.inFlightFeatureRequests.delete(inFlightKey);
    }
  }

  // --- 8. Common Feature 1: Program Launch Request ---
  async requestConnectedProgramLaunch(
    featureSlotId: 'diary.launch' | 'lovey_talk.launch' | 'os.launch' | FeatureSlotId
  ): Promise<ProgramLaunchResult> {
    const conn = this.getFeatureTargetConnection(featureSlotId);
    if (!conn) {
      return {
        ok: false,
        errorCode: 'TARGET_NOT_CONFIGURED',
        message: '해당 실행 기능에 지정된 연결 대상 기기가 없습니다. 먼저 연결 대상을 지정해 주세요.',
      };
    }

    try {
      const response = await this.sendFeatureCommand({
        connectionId: conn.connectionId,
        featureId: 'app.launch',
        payload: {
          requestedByProgram: this.state.programName,
          requestedByDevice: this.state.deviceName,
          featureSlotId,
        },
      });

      if (response.status === 'ERROR' || !response.result) {
        const errCode = response.error?.code || 'TARGET_NOT_CONNECTED';
        if (errCode === 'REMOTE_LAUNCH_RESTRICTED') {
          return {
            ok: false,
            launchState: 'REMOTE_LAUNCH_RESTRICTED',
            connection: conn,
            errorCode: 'REMOTE_LAUNCH_RESTRICTED',
            message:
              response.error?.message ||
              `${conn.remoteProgramName} (${conn.remoteDeviceName})의 운영체제 백그라운드 실행 제한으로 인해 자동 화면 전환이 제한되었습니다.`,
            osPolicyNotice: response.error?.message,
          };
        }
        return {
          ok: false,
          connection: conn,
          errorCode: errCode,
          message: response.error?.message || `${conn.remoteProgramName} 실행 요청에 실패했습니다.`,
        };
      }

      const resObj = response.result as {
        launchState?: 'LAUNCHED' | 'REQUEST_DELIVERED' | 'REMOTE_LAUNCH_RESTRICTED';
        osPolicyNotice?: string;
      };
      const launchState = resObj.launchState || 'LAUNCHED';

      conn.status = 'CONNECTED';
      conn.lastVerifiedAt = this.nowFn();
      this.persistSync();
      this.notifyListeners();

      if (launchState === 'REMOTE_LAUNCH_RESTRICTED') {
        return {
          ok: false,
          launchState: 'REMOTE_LAUNCH_RESTRICTED',
          connection: conn,
          errorCode: 'REMOTE_LAUNCH_RESTRICTED',
          message:
            resObj.osPolicyNotice ||
            `${conn.remoteProgramName} (${conn.remoteDeviceName}) 기기에 실행 요청이 도달했으나 OS 정책으로 인해 백그라운드 자동 실행이 제한되었습니다.`,
          osPolicyNotice: resObj.osPolicyNotice,
        };
      }

      if (launchState === 'REQUEST_DELIVERED') {
        return {
          ok: true,
          launchState: 'REQUEST_DELIVERED',
          connection: conn,
          message: `${conn.remoteProgramName} (${conn.remoteDeviceName}) 기기로 실행 요청을 전달했습니다.`,
          osPolicyNotice: resObj.osPolicyNotice,
        };
      }

      return {
        ok: true,
        launchState: 'LAUNCHED',
        connection: conn,
        message: `${conn.remoteProgramName} (${conn.remoteDeviceName}) 프로그램 실행이 확인되었습니다.`,
      };
    } catch (err: any) {
      const code: ProgramLinkErrorCode = err?.code || 'TARGET_NOT_CONNECTED';

      // If on native Android and target is an Android package on the same device, attempt native package launch
      if (isCapacitorAndroidRuntime() && conn.launchTargetHint) {
        const outcome = await launchTabletOrPcShortcut({
          name: conn.remoteProgramName,
          target: conn.launchTargetHint,
          onOpenInternalShortcut: () => {},
        });
        if (outcome.ok) {
          return {
            ok: true,
            launchState: 'LAUNCHED',
            connection: conn,
            message: `${conn.remoteProgramName} 앱을 기기에서 직접 실행했습니다.`,
          };
        }
      }

      conn.status = code === 'AUTH_INVALID_TOKEN' ? 'DISCONNECTED' : 'OFFLINE';
      this.persistSync();
      this.notifyListeners();

      return {
        ok: false,
        connection: conn,
        errorCode: code,
        message:
          code === 'REQUEST_TIMEOUT'
            ? `${conn.remoteProgramName} (${conn.remoteDeviceName}) 기기가 실행 중이 아니거나 응답하지 않습니다. 원격 기기가 꺼져 있거나 앱이 종료된 경우 OS 보안 정책상 원격 강제 기동은 지원되지 않습니다.`
            : err?.message || `${conn.remoteProgramName} 실행 요청에 실패했습니다.`,
      };
    }
  }

  // --- 9. Common Feature 2: Diary Calendar Data Read Integration ---
  async fetchConnectedDiaryCalendarData(): Promise<DiaryCalendarQueryResult> {
    const conn = this.getFeatureTargetConnection('diary.calendar.read');
    if (!conn) {
      return {
        ok: false,
        errorCode: 'TARGET_NOT_CONFIGURED',
        message: '다이어리 달력 데이터 조회 기능의 연결 대상 기기가 지정되지 않았습니다.',
      };
    }

    if (conn.remoteProgramId !== 'diary') {
      return {
        ok: false,
        connection: conn,
        errorCode: 'TARGET_MISMATCH',
        message: '지정된 연결 대상이 다이어리 프로그램이 아닙니다.',
      };
    }

    try {
      const response = await this.sendFeatureCommand({
        connectionId: conn.connectionId,
        featureId: 'diary.calendar.read',
        payload: {
          requestedAt: this.nowFn(),
          readOnly: true,
        },
      });

      if (response.status === 'ERROR') {
        const errCode = response.error?.code || 'TARGET_NOT_CONNECTED';
        if (errCode === 'AUTH_INVALID_TOKEN') {
          this.markConnectionDisconnectedLocally(conn.connectionId);
        }
        return {
          ok: false,
          connection: conn,
          errorCode: errCode,
          message: response.error?.message || '다이어리 달력 데이터를 가져오지 못했습니다.',
        };
      }

      const sanitizedEntries = extractAndSanitizeDiaryEntries(response.result);
      await saveDiaryEntries(sanitizedEntries);

      conn.status = 'CONNECTED';
      conn.lastVerifiedAt = this.nowFn();
      this.persistSync();
      this.notifyListeners();

      return {
        ok: true,
        entries: sanitizedEntries,
        entryCount: sanitizedEntries.length,
        connection: conn,
        message: `${conn.remoteProgramName} (${conn.remoteDeviceName})에서 일정 데이터 ${sanitizedEntries.length}건을 불러와 달력에 반영했습니다.`,
      };
    } catch (err: any) {
      const code: ProgramLinkErrorCode = err?.code || 'TARGET_NOT_CONNECTED';
      if (code === 'AUTH_INVALID_TOKEN') {
        this.markConnectionDisconnectedLocally(conn.connectionId);
      } else {
        const target = this.state.connections.find((c) => c.connectionId === conn.connectionId);
        if (target) {
          target.status = 'OFFLINE';
          this.persistSync();
          this.notifyListeners();
        }
      }

      return {
        ok: false,
        connection: conn,
        errorCode: code,
        message: err?.message || '연결된 다이어리에서 달력 데이터를 조회하는 중 오류가 발생했습니다.',
      };
    }
  }

  // --- 10. Incoming Bus & Relay Message Processing ---
  private handleLocalBusMessage(msg: LocalBusMessage): void {
    switch (msg.type) {
      case 'OTP_REGISTER': {
        const clean = normalizeOtpCode(msg.otp.code);
        sharedLocalOtps.set(clean, { ...msg.otp });
        break;
      }
      case 'PAIRING_REQUEST': {
        const req = msg.request;
        if (req.issuer.deviceId !== this.state.deviceId) return;
        if (!this.activeOtp || normalizeOtpCode(this.activeOtp.code) !== req.code) return;
        const now = this.nowFn();
        if (now > this.activeOtp.expiresAt || this.activeOtp.status === 'CONSUMED') return;

        this.activeOtp.status = 'REQUESTED';
        this.activeOtp.requestId = req.requestId;
        this.incomingRequests.set(req.requestId, req);
        this.notifyListeners();
        break;
      }
      case 'PAIRING_DECISION': {
        if (msg.requester.deviceId !== this.state.deviceId) return;
        const waiter = this.pendingPairingWaiters.get(msg.requestId);
        if (!waiter) return;
        clearTimeout(waiter.timer);
        this.pendingPairingWaiters.delete(msg.requestId);

        if (msg.accepted && msg.connectionId && msg.authToken) {
          const saved = this.saveAcceptedConnection({
            connectionId: msg.connectionId,
            authToken: msg.authToken,
            remotePeer: msg.issuer,
            transport: 'local',
          });
          waiter.resolve(saved);
        } else {
          waiter.reject({
            code: msg.errorCode || 'CONNECTION_REJECTED',
            message: msg.message || '상대 프로그램에서 연결 요청을 거절했습니다.',
          });
        }
        break;
      }
      case 'COMMAND_REQUEST': {
        const env = msg.envelope;
        if (env.target.deviceId !== this.state.deviceId) return;
        void this.processIncomingCommand(env, 'local');
        break;
      }
      case 'COMMAND_RESPONSE': {
        const res = msg.response;
        const waiter = this.pendingCommandWaiters.get(res.requestId);
        if (!waiter) return;
        waiter.resolve(res);
        break;
      }
      case 'SESSION_DISCONNECT': {
        if (msg.byDeviceId === this.state.deviceId) return;
        const hasConn = this.state.connections.some((c) => c.connectionId === msg.connectionId);
        if (hasConn) {
          this.markConnectionDisconnectedLocally(msg.connectionId);
        }
        break;
      }
    }
  }

  async pollRelayOnce(): Promise<void> {
    if (!this.fetchFn) return;

    // 1. Send heartbeat
    await this.callRelay('/heartbeat', {
      method: 'POST',
      body: JSON.stringify({
        endpoint: this.getLocalEndpoint(),
      }),
    });

    // 2. If we have an active OTP, check for incoming pairing requests on the relay
    if (this.activeOtp && (this.activeOtp.status === 'ACTIVE' || this.activeOtp.status === 'REQUESTED')) {
      const pendingRes = await this.callRelay<{
        ok: boolean;
        requests?: Array<{
          requestId: string;
          code: string;
          issuer: PeerEndpointInfo;
          requester: PeerEndpointInfo;
          createdAt: number;
          expiresAt: number;
        }>;
      }>(`/otp/pending?issuerDeviceId=${encodeURIComponent(this.state.deviceId)}`, {
        method: 'GET',
      });

      if (pendingRes?.ok && Array.isArray(pendingRes.requests)) {
        let added = false;
        for (const r of pendingRes.requests) {
          if (!this.incomingRequests.has(r.requestId)) {
            this.incomingRequests.set(r.requestId, {
              ...r,
              transport: 'relay',
            });
            added = true;
          }
        }
        if (added) {
          this.notifyListeners();
        }
      }
    }

    // 3. Pull any incoming feature commands targeting this deviceId
    const inboxRes = await this.callRelay<{
      ok: boolean;
      commands?: ProgramLinkRequestEnvelope[];
    }>(`/inbox?deviceId=${encodeURIComponent(this.state.deviceId)}`, {
      method: 'GET',
    });

    if (inboxRes?.ok && Array.isArray(inboxRes.commands)) {
      for (const cmd of inboxRes.commands) {
        await this.processIncomingCommand(cmd, 'relay');
      }
    }
  }

  private async processIncomingCommand(
    envelope: ProgramLinkRequestEnvelope,
    transport: 'local' | 'relay'
  ): Promise<void> {
    const sendReply = async (response: ProgramLinkResponseEnvelope) => {
      if (transport === 'local') {
        this.emitLocalBus({ type: 'COMMAND_RESPONSE', response });
      } else {
        await this.callRelay('/response', {
          method: 'POST',
          body: JSON.stringify(response),
        });
      }
    };

    const now = this.nowFn();

    if (
      envelope.protocol !== PROGRAM_LINK_PROTOCOL_NAME ||
      !isCompatibleProtocolVersion(envelope.version)
    ) {
      await sendReply({
        protocol: PROGRAM_LINK_PROTOCOL_NAME,
        version: PROGRAM_LINK_PROTOCOL_VERSION,
        requestId: envelope.requestId,
        idempotencyKey: envelope.idempotencyKey,
        connectionId: envelope.connectionId,
        timestamp: now,
        status: 'ERROR',
        error: {
          code: 'VERSION_INCOMPATIBLE',
          message: '호환되지 않는 프로토콜 버전입니다.',
        },
      });
      return;
    }

    if (
      envelope.target.deviceId !== this.state.deviceId ||
      envelope.target.programId !== this.state.programId
    ) {
      await sendReply({
        protocol: PROGRAM_LINK_PROTOCOL_NAME,
        version: PROGRAM_LINK_PROTOCOL_VERSION,
        requestId: envelope.requestId,
        idempotencyKey: envelope.idempotencyKey,
        connectionId: envelope.connectionId,
        timestamp: now,
        status: 'ERROR',
        error: {
          code: 'TARGET_MISMATCH',
          message: '요청 대상 기기 또는 프로그램 식별자가 일치하지 않습니다.',
        },
      });
      return;
    }

    const conn = this.state.connections.find((c) => c.connectionId === envelope.connectionId);
    const localToken = this.authTokens[envelope.connectionId];
    if (!conn || conn.status === 'DISCONNECTED' || !localToken || localToken !== envelope.authToken) {
      await sendReply({
        protocol: PROGRAM_LINK_PROTOCOL_NAME,
        version: PROGRAM_LINK_PROTOCOL_VERSION,
        requestId: envelope.requestId,
        idempotencyKey: envelope.idempotencyKey,
        connectionId: envelope.connectionId,
        timestamp: now,
        status: 'ERROR',
        error: {
          code: 'AUTH_INVALID_TOKEN',
          message: '인증 토큰이 유효하지 않거나 해제된 연결입니다.',
        },
      });
      return;
    }

    // Deduplicate idempotencyKey within 5-minute window
    const dedupKey = `${envelope.connectionId}:${envelope.idempotencyKey || envelope.requestId}`;
    const lastProcessed = this.processedIdempotencyKeys.get(dedupKey);
    if (lastProcessed && now - lastProcessed < 5 * 60 * 1000) {
      await sendReply({
        protocol: PROGRAM_LINK_PROTOCOL_NAME,
        version: PROGRAM_LINK_PROTOCOL_VERSION,
        requestId: envelope.requestId,
        idempotencyKey: envelope.idempotencyKey,
        connectionId: envelope.connectionId,
        timestamp: now,
        status: 'ERROR',
        error: {
          code: 'DUPLICATE_REQUEST',
          message: '중복된 요청이 감지되어 차단되었습니다.',
        },
      });
      return;
    }
    this.processedIdempotencyKeys.set(dedupKey, now);

    // Update connection verified timestamp
    conn.status = 'CONNECTED';
    conn.lastVerifiedAt = now;

    // Sensitive operation approval check (write / delete / requiresApproval)
    const isSensitiveFeature =
      Boolean(envelope.requiresApproval) ||
      envelope.featureId === 'diary.entry.write' ||
      envelope.featureId === 'diary.entry.delete';

    if (isSensitiveFeature) {
      const approved = this.onApprovalRequired ? await this.onApprovalRequired(envelope) : false;
      if (!approved) {
        await sendReply({
          protocol: PROGRAM_LINK_PROTOCOL_NAME,
          version: PROGRAM_LINK_PROTOCOL_VERSION,
          requestId: envelope.requestId,
          idempotencyKey: envelope.idempotencyKey,
          connectionId: envelope.connectionId,
          timestamp: this.nowFn(),
          status: 'ERROR',
          error: {
            code: 'PERMISSION_DENIED',
            message: '데이터 수정·삭제 등 민감한 작업에 대한 사용자 승인이 거부되었습니다.',
          },
        });
        return;
      }
    }

    try {
      // Built-in handlers + customHandlers
      if (envelope.featureId === 'system.ping') {
        await sendReply({
          protocol: PROGRAM_LINK_PROTOCOL_NAME,
          version: PROGRAM_LINK_PROTOCOL_VERSION,
          requestId: envelope.requestId,
          idempotencyKey: envelope.idempotencyKey,
          connectionId: envelope.connectionId,
          timestamp: this.nowFn(),
          status: 'SUCCESS',
          result: {
            pongAt: this.nowFn(),
            endpoint: this.getLocalEndpoint(),
          },
          error: null,
        });
        return;
      }

      const customHandler = this.customHandlers[envelope.featureId];
      if (customHandler) {
        const result = await customHandler(envelope.payload, envelope);
        await sendReply({
          protocol: PROGRAM_LINK_PROTOCOL_NAME,
          version: PROGRAM_LINK_PROTOCOL_VERSION,
          requestId: envelope.requestId,
          idempotencyKey: envelope.idempotencyKey,
          connectionId: envelope.connectionId,
          timestamp: this.nowFn(),
          status: 'SUCCESS',
          result,
          error: null,
        });
        return;
      }

      if (envelope.featureId === 'app.launch') {
        if (!this.allowBackgroundRemoteLaunch) {
          await sendReply({
            protocol: PROGRAM_LINK_PROTOCOL_NAME,
            version: PROGRAM_LINK_PROTOCOL_VERSION,
            requestId: envelope.requestId,
            idempotencyKey: envelope.idempotencyKey,
            connectionId: envelope.connectionId,
            timestamp: this.nowFn(),
            status: 'SUCCESS',
            result: {
              launchState: 'REMOTE_LAUNCH_RESTRICTED',
              platform: this.state.platform,
              osPolicyNotice: '대상 기기의 운영체제 백그라운드 화면 전환 제한 정책으로 인해 실행 알림만 전달되었습니다.',
            },
            error: null,
          });
          return;
        }

        if (typeof window !== 'undefined' && typeof window.focus === 'function') {
          try {
            window.focus();
          } catch {
            // Ignore focus error
          }
        }

        await sendReply({
          protocol: PROGRAM_LINK_PROTOCOL_NAME,
          version: PROGRAM_LINK_PROTOCOL_VERSION,
          requestId: envelope.requestId,
          idempotencyKey: envelope.idempotencyKey,
          connectionId: envelope.connectionId,
          timestamp: this.nowFn(),
          status: 'SUCCESS',
          result: {
            launchState: 'LAUNCHED',
            platform: this.state.platform,
          },
          error: null,
        });
        return;
      }

      if (envelope.featureId === 'diary.calendar.read' && this.state.programId === 'diary') {
        const entries = readDiaryEntriesSync();
        await sendReply({
          protocol: PROGRAM_LINK_PROTOCOL_NAME,
          version: PROGRAM_LINK_PROTOCOL_VERSION,
          requestId: envelope.requestId,
          idempotencyKey: envelope.idempotencyKey,
          connectionId: envelope.connectionId,
          timestamp: this.nowFn(),
          status: 'SUCCESS',
          result: {
            entries,
            exportedAt: this.nowFn(),
          },
          error: null,
        });
        return;
      }

      await sendReply({
        protocol: PROGRAM_LINK_PROTOCOL_NAME,
        version: PROGRAM_LINK_PROTOCOL_VERSION,
        requestId: envelope.requestId,
        idempotencyKey: envelope.idempotencyKey,
        connectionId: envelope.connectionId,
        timestamp: this.nowFn(),
        status: 'ERROR',
        error: {
          code: 'FEATURE_NOT_SUPPORTED',
          message: `${this.state.programName}에서 지원하지 않는 기능(${envelope.featureId})입니다.`,
        },
      });
    } catch (err: any) {
      await sendReply({
        protocol: PROGRAM_LINK_PROTOCOL_NAME,
        version: PROGRAM_LINK_PROTOCOL_VERSION,
        requestId: envelope.requestId,
        idempotencyKey: envelope.idempotencyKey,
        connectionId: envelope.connectionId,
        timestamp: this.nowFn(),
        status: 'ERROR',
        error: {
          code: (err?.code || 'FEATURE_NOT_SUPPORTED') as ProgramLinkErrorCode,
          message: err?.message || '기능 실행 중 오류가 발생했습니다.',
        },
      });
    }
  }
}

let defaultOsProgramLinkManager: ProgramLinkManager | null = null;

export function getProgramLinkManager(): ProgramLinkManager {
  if (!defaultOsProgramLinkManager) {
    defaultOsProgramLinkManager = new ProgramLinkManager({
      programId: 'cyber_rabbit_os',
      programName: 'CyberRabbit OS',
    });
  }
  return defaultOsProgramLinkManager;
}

export function resetDefaultProgramLinkManagerForTests(): void {
  if (defaultOsProgramLinkManager) {
    defaultOsProgramLinkManager.destroy();
    defaultOsProgramLinkManager = null;
  }
  sharedLocalOtps.clear();
}
