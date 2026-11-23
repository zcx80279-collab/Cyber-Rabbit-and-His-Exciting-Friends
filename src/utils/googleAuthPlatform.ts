import { Capacitor, registerPlugin } from '@capacitor/core';
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
  type UserCredential,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
] as const;

export const GOOGLE_DRIVE_SCOPE_SUMMARY = 'drive.file (앱 전용 백업 파일 접근)';

export type GoogleAuthPlatformKind = 'web-firebase' | 'windows-electron' | 'android-native';

export type GoogleConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reauth-required'
  | 'not-configured'
  | 'error';

export interface GoogleAccountProfile {
  email: string;
  displayName: string;
  photoUrl?: string;
}

export interface GoogleDriveAccessInfo {
  verified: boolean;
  verifiedAt?: string;
  driveUserEmail?: string;
  driveDisplayName?: string;
  storageLimitBytes?: number;
  storageUsageBytes?: number;
  scopeSummary: string;
  error?: string;
}

export interface GoogleAuthSnapshot {
  platform: GoogleAuthPlatformKind;
  clientConfigured: boolean;
  status: GoogleConnectionStatus;
  account: GoogleAccountProfile | null;
  driveAccess: GoogleDriveAccessInfo | null;
  lastError: string | null;
  needsReauth: boolean;
  setupGuideHint?: string;
}

export interface GoogleAuthActionResult extends GoogleAuthSnapshot {
  ok: boolean;
  canceled?: boolean;
}

export interface GoogleAuthPlatformDriver {
  readonly kind: GoogleAuthPlatformKind;
  getStatus: (options?: { verifyDrive?: boolean }) => Promise<GoogleAuthSnapshot>;
  signIn: () => Promise<GoogleAuthActionResult>;
  verifyDriveAccess: () => Promise<GoogleAuthActionResult>;
  disconnect: () => Promise<GoogleAuthActionResult>;
  cancelPendingSignIn?: () => Promise<void>;
  subscribeExternalState?: (listener: (snapshot: GoogleAuthSnapshot) => void) => () => void;
}

interface CapacitorGoogleAuthPlugin {
  getStatus(options?: { verifyDrive?: boolean }): Promise<GoogleAuthActionResult>;
  signIn(): Promise<GoogleAuthActionResult>;
  verifyDriveAccess(): Promise<GoogleAuthActionResult>;
  disconnect(): Promise<GoogleAuthActionResult>;
}

const AndroidGoogleAuth = registerPlugin<CapacitorGoogleAuthPlugin>('GoogleAuth');

const DRIVE_ABOUT_URL =
  'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink),storageQuota(limit,usage)';
const DRIVE_FILES_CHECK_URL =
  'https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id)';

// Strictly in-memory OAuth access token cache for Web Firebase Auth (never persisted to localStorage/sessionStorage).
let cachedWebAccessToken: string | null = null;

function mapFirebaseUserToProfile(user: User | null): GoogleAccountProfile | null {
  if (!user) return null;
  const email = String(user.email || '').trim();
  const displayName = String(
    user.displayName || (email ? email.split('@')[0] : '') || 'Google 사용자'
  ).trim();
  const photoUrl = String(user.photoURL || '').trim() || undefined;
  return { email, displayName, photoUrl };
}

function parseGoogleDriveHttpError(
  status: number,
  bodyJson: any,
  fallbackText: string
): { tokenExpired: boolean; message: string } {
  const reason = String(bodyJson?.error?.errors?.[0]?.reason || '');
  const apiMessage = String(bodyJson?.error?.message || fallbackText || '');

  if (status === 401) {
    return {
      tokenExpired: true,
      message: 'Google Drive 액세스 토큰이 만료되었거나 취소되었어요. 권한을 다시 확인해 주세요.',
    };
  }
  if (status === 403 && /accessNotConfigured|has not been used/i.test(`${reason} ${apiMessage}`)) {
    return {
      tokenExpired: false,
      message: 'Google Cloud Console에서 Google Drive API가 활성화되어 있지 않아요.',
    };
  }
  if (status === 403) {
    return {
      tokenExpired: true,
      message:
        'Google Drive 접근 권한(drive.file)이 허용되지 않았어요. 다시 로그인해 권한을 허용해 주세요.',
    };
  }
  return {
    tokenExpired: false,
    message: apiMessage || `Google Drive API 확인 중 오류가 발생했어요. (HTTP ${status})`,
  };
}

export async function verifyGoogleDriveApiWithToken(
  accessToken: string,
  fetchFn: typeof fetch = fetch
): Promise<
  | { ok: true; driveAccess: GoogleDriveAccessInfo; accountHint?: Partial<GoogleAccountProfile> }
  | { ok: false; tokenExpired: boolean; error: string }
> {
  try {
    const aboutRes = await fetchFn(DRIVE_ABOUT_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!aboutRes.ok) {
      let errJson: any = null;
      try {
        errJson = await aboutRes.json();
      } catch {}
      const parsed = parseGoogleDriveHttpError(aboutRes.status, errJson, aboutRes.statusText);
      return { ok: false, tokenExpired: parsed.tokenExpired, error: parsed.message };
    }

    const about = await aboutRes.json();
    const filesRes = await fetchFn(DRIVE_FILES_CHECK_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!filesRes.ok) {
      let errJson: any = null;
      try {
        errJson = await filesRes.json();
      } catch {}
      const parsed = parseGoogleDriveHttpError(filesRes.status, errJson, filesRes.statusText);
      return { ok: false, tokenExpired: parsed.tokenExpired, error: parsed.message };
    }

    const limitNum = Number(about?.storageQuota?.limit);
    const usageNum = Number(about?.storageQuota?.usage);

    return {
      ok: true,
      accountHint: {
        email: about?.user?.emailAddress || undefined,
        displayName: about?.user?.displayName || undefined,
        photoUrl: about?.user?.photoLink || undefined,
      },
      driveAccess: {
        verified: true,
        verifiedAt: new Date().toISOString(),
        driveUserEmail: about?.user?.emailAddress || undefined,
        driveDisplayName: about?.user?.displayName || undefined,
        storageLimitBytes: Number.isFinite(limitNum) && limitNum > 0 ? limitNum : undefined,
        storageUsageBytes: Number.isFinite(usageNum) && usageNum >= 0 ? usageNum : undefined,
        scopeSummary: GOOGLE_DRIVE_SCOPE_SUMMARY,
      },
    };
  } catch (err: any) {
    return {
      ok: false,
      tokenExpired: false,
      error: err?.message || '네트워크 오류로 Google Drive API 접근을 확인하지 못했어요.',
    };
  }
}

function mapFirebaseAuthError(err: any): { canceled: boolean; message: string } {
  const code = String(err?.code || '');
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return { canceled: true, message: 'Google 로그인이 취소되었어요.' };
  }
  if (code === 'auth/popup-blocked') {
    return {
      canceled: false,
      message: '브라우저에서 로그인 팝업이 차단되었어요. 팝업 허용 후 다시 시도해 주세요.',
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      canceled: false,
      message: '네트워크 연결 오류로 Google 로그인을 완료하지 못했어요.',
    };
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      canceled: false,
      message: '현재 실행 도메인이 Firebase 승인 도메인에 등록되지 않았어요. 프로젝트 설정을 확인해 주세요.',
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      canceled: false,
      message: 'Firebase Authentication에서 Google 로그인 제공업체가 활성화되어 있지 않아요.',
    };
  }
  if (code === 'auth/user-token-expired' || code === 'auth/requires-recent-login') {
    return {
      canceled: false,
      message: 'Google 인증 세션이 만료되었어요. 다시 로그인해 주세요.',
    };
  }
  return {
    canceled: false,
    message: err?.message || 'Google 로그인 처리 중 오류가 발생했어요.',
  };
}

export interface WebFirebaseDriverDeps {
  getAuthInstance?: () => Auth;
  createProvider?: (promptMode?: 'select_account' | 'consent') => GoogleAuthProvider;
  signInWithPopupFn?: (auth: Auth, provider: GoogleAuthProvider) => Promise<UserCredential>;
  reauthenticateWithPopupFn?: (user: User, provider: GoogleAuthProvider) => Promise<UserCredential>;
  extractAccessToken?: (credential: UserCredential) => string | null;
  onAuthStateChangedFn?: typeof onAuthStateChanged;
  signOutFn?: typeof signOut;
  fetchFn?: typeof fetch;
  tokenStore?: {
    get: () => string | null;
    set: (token: string | null) => void;
  };
}

function ensureDefaultFirebaseAuth(): Auth {
  const app: FirebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  return getAuth(app);
}

export function buildDefaultGoogleProvider(
  promptMode: 'select_account' | 'consent' = 'select_account'
) {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: promptMode === 'consent' ? 'consent select_account' : 'select_account',
    include_granted_scopes: 'true',
  });
  return provider;
}

export function createWebFirebaseDriver(deps: WebFirebaseDriverDeps = {}): GoogleAuthPlatformDriver {
  const getAuthInstance = deps.getAuthInstance ?? ensureDefaultFirebaseAuth;
  const createProvider = deps.createProvider ?? buildDefaultGoogleProvider;
  const signInWithPopupFn = deps.signInWithPopupFn ?? signInWithPopup;
  const reauthenticateWithPopupFn = deps.reauthenticateWithPopupFn ?? reauthenticateWithPopup;
  const extractAccessToken =
    deps.extractAccessToken ??
    ((cred: UserCredential) => GoogleAuthProvider.credentialFromResult(cred)?.accessToken || null);
  const onAuthStateChangedFn = deps.onAuthStateChangedFn ?? onAuthStateChanged;
  const signOutFn = deps.signOutFn ?? signOut;
  const fetchFn = deps.fetchFn ?? fetch;
  const tokenStore = deps.tokenStore ?? {
    get: () => cachedWebAccessToken,
    set: (token: string | null) => {
      cachedWebAccessToken = token;
    },
  };

  let isSigningIn = false;

  async function waitForInitialAuthUser(auth: Auth): Promise<User | null> {
    if (typeof (auth as any).authStateReady === 'function') {
      await (auth as any).authStateReady();
      return auth.currentUser;
    }
    return new Promise<User | null>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(auth.currentUser);
        }
      }, 2500);
      const unsub = onAuthStateChangedFn(auth, (user) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          unsub();
          resolve(user);
        }
      });
    });
  }

  function buildSnapshotFromUser(
    user: User | null,
    override?: Partial<GoogleAuthSnapshot>
  ): GoogleAuthSnapshot {
    const account = mapFirebaseUserToProfile(user);
    const hasToken = Boolean(tokenStore.get());
    if (!account) {
      return {
        platform: 'web-firebase',
        clientConfigured: Boolean(firebaseConfig?.apiKey && firebaseConfig?.projectId),
        status: 'disconnected',
        account: null,
        driveAccess: null,
        lastError: null,
        needsReauth: false,
        ...override,
      };
    }
    return {
      platform: 'web-firebase',
      clientConfigured: true,
      status: hasToken ? 'connected' : 'reauth-required',
      account,
      driveAccess: hasToken
        ? null
        : {
            verified: false,
            scopeSummary: GOOGLE_DRIVE_SCOPE_SUMMARY,
            error: '앱 재실행으로 Drive 액세스 토큰이 초기화되었어요. 아래 버튼으로 Drive 권한을 다시 확인해 주세요.',
          },
      lastError: null,
      needsReauth: !hasToken,
      ...override,
    };
  }

  async function runDriveCheckWithToken(
    user: User,
    accessToken: string
  ): Promise<GoogleAuthActionResult> {
    const check = await verifyGoogleDriveApiWithToken(accessToken, fetchFn);
    if (!check.ok) {
      if (check.tokenExpired) {
        tokenStore.set(null);
      }
      return {
        ok: false,
        ...buildSnapshotFromUser(user, {
          status: check.tokenExpired ? 'reauth-required' : 'error',
          needsReauth: check.tokenExpired,
          lastError: check.error,
          driveAccess: {
            verified: false,
            scopeSummary: GOOGLE_DRIVE_SCOPE_SUMMARY,
            error: check.error,
          },
        }),
      };
    }

    const baseProfile = mapFirebaseUserToProfile(user)!;
    const mergedAccount: GoogleAccountProfile = {
      email: baseProfile.email || check.accountHint?.email || '',
      displayName: baseProfile.displayName || check.accountHint?.displayName || 'Google 사용자',
      photoUrl: baseProfile.photoUrl || check.accountHint?.photoUrl,
    };

    return {
      ok: true,
      platform: 'web-firebase',
      clientConfigured: true,
      status: 'connected',
      account: mergedAccount,
      driveAccess: check.driveAccess,
      lastError: null,
      needsReauth: false,
    };
  }

  return {
    kind: 'web-firebase',
    async getStatus(options) {
      try {
        const auth = getAuthInstance();
        const user = await waitForInitialAuthUser(auth);
        if (!user) {
          tokenStore.set(null);
          return buildSnapshotFromUser(null);
        }
        const token = tokenStore.get();
        if (!token) {
          return buildSnapshotFromUser(user);
        }
        if (options?.verifyDrive) {
          return await runDriveCheckWithToken(user, token);
        }
        return buildSnapshotFromUser(user);
      } catch (err: any) {
        return {
          platform: 'web-firebase',
          clientConfigured: Boolean(firebaseConfig?.apiKey),
          status: 'error',
          account: null,
          driveAccess: null,
          lastError: err?.message || 'Google 연결 상태를 확인하지 못했어요.',
          needsReauth: false,
        };
      }
    },
    async signIn() {
      const auth = getAuthInstance();
      isSigningIn = true;
      try {
        const provider = createProvider('select_account');
        const cred = await signInWithPopupFn(auth, provider);
        const token = extractAccessToken(cred);
        if (!token) {
          return {
            ok: false,
            ...buildSnapshotFromUser(cred.user, {
              status: 'reauth-required',
              needsReauth: true,
              lastError: 'Google Drive 액세스 토큰을 받지 못했어요. 권한 허용 후 다시 시도해 주세요.',
              driveAccess: {
                verified: false,
                scopeSummary: GOOGLE_DRIVE_SCOPE_SUMMARY,
                error: '액세스 토큰을 받지 못했어요.',
              },
            }),
          };
        }
        tokenStore.set(token);
        return await runDriveCheckWithToken(cred.user, token);
      } catch (err: any) {
        const mapped = mapFirebaseAuthError(err);
        const base = buildSnapshotFromUser(auth.currentUser);
        return {
          ok: false,
          canceled: mapped.canceled,
          ...base,
          status: mapped.canceled ? base.status : auth.currentUser ? base.status : 'error',
          lastError: mapped.message,
        };
      } finally {
        isSigningIn = false;
      }
    },
    async verifyDriveAccess() {
      const auth = getAuthInstance();
      const user = await waitForInitialAuthUser(auth);
      const existingToken = tokenStore.get();

      if (user && existingToken) {
        const checked = await runDriveCheckWithToken(user, existingToken);
        if (checked.ok || !checked.needsReauth) {
          return checked;
        }
      }

      isSigningIn = true;
      try {
        const provider = createProvider('consent');
        const cred = user
          ? await reauthenticateWithPopupFn(user, provider)
          : await signInWithPopupFn(auth, provider);
        const freshToken = extractAccessToken(cred);
        if (!freshToken) {
          return {
            ok: false,
            ...buildSnapshotFromUser(cred.user, {
              status: 'reauth-required',
              needsReauth: true,
              lastError: 'Google Drive 액세스 토큰을 갱신하지 못했어요. 다시 시도해 주세요.',
            }),
          };
        }
        tokenStore.set(freshToken);
        return await runDriveCheckWithToken(cred.user, freshToken);
      } catch (err: any) {
        const mapped = mapFirebaseAuthError(err);
        const base = buildSnapshotFromUser(auth.currentUser);
        return {
          ok: false,
          canceled: mapped.canceled,
          ...base,
          lastError: mapped.message,
        };
      } finally {
        isSigningIn = false;
      }
    },
    async disconnect() {
      const auth = getAuthInstance();
      tokenStore.set(null);
      await signOutFn(auth);
      return {
        ok: true,
        platform: 'web-firebase',
        clientConfigured: true,
        status: 'disconnected',
        account: null,
        driveAccess: null,
        lastError: null,
        needsReauth: false,
      };
    },
    subscribeExternalState(listener) {
      try {
        const auth = getAuthInstance();
        return onAuthStateChangedFn(auth, (user) => {
          if (isSigningIn) return;
          if (!user) {
            tokenStore.set(null);
            listener(buildSnapshotFromUser(null));
          } else {
            listener(buildSnapshotFromUser(user));
          }
        });
      } catch {
        return () => {};
      }
    },
  };
}

export function createElectronGoogleAuthDriver(
  bridge: NonNullable<Window['cyberRabbitDesktop']>['googleAuth'] = window.cyberRabbitDesktop?.googleAuth
): GoogleAuthPlatformDriver {
  if (!bridge) {
    throw new Error('Windows 데스크톱 Google OAuth 브리지를 사용할 수 없어요.');
  }
  return {
    kind: 'windows-electron',
    getStatus: (options) => bridge.getStatus(options),
    signIn: async () => {
      const res = await bridge.signIn();
      return {
        ok: Boolean(res.ok ?? (res.status === 'connected')),
        ...res,
      };
    },
    verifyDriveAccess: async () => {
      const res = await bridge.verifyDriveAccess();
      return {
        ok: Boolean(res.ok ?? (res.status === 'connected' && res.driveAccess?.verified)),
        ...res,
      };
    },
    disconnect: async () => {
      const res = await bridge.disconnect();
      return {
        ok: Boolean(res.ok ?? true),
        ...res,
      };
    },
    cancelPendingSignIn: async () => {
      await bridge.cancelSignIn().catch(() => {});
    },
  };
}

export function createAndroidGoogleAuthDriver(
  plugin: CapacitorGoogleAuthPlugin = AndroidGoogleAuth
): GoogleAuthPlatformDriver {
  return {
    kind: 'android-native',
    getStatus: (options) => plugin.getStatus(options),
    signIn: () => plugin.signIn(),
    verifyDriveAccess: () => plugin.verifyDriveAccess(),
    disconnect: () => plugin.disconnect(),
  };
}

export function detectGoogleAuthDriver(): GoogleAuthPlatformDriver {
  if (typeof window !== 'undefined' && window.cyberRabbitDesktop?.googleAuth) {
    return createElectronGoogleAuthDriver(window.cyberRabbitDesktop.googleAuth);
  }
  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      return createAndroidGoogleAuthDriver();
    }
  } catch {
    // Non-Capacitor runtime
  }
  return createWebFirebaseDriver();
}

export function getGoogleAuthPlatformLabel(kind: GoogleAuthPlatformKind): string {
  if (kind === 'windows-electron') return 'Windows (시스템 브라우저 OAuth + PKCE)';
  if (kind === 'android-native') return 'Android (Google Play 네이티브 인증)';
  return '웹 미리보기 (Firebase Google OAuth)';
}
