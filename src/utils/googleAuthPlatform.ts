import { Capacitor, registerPlugin } from '@capacitor/core';
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  onIdTokenChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
  type UserCredential,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import capacitorConfig from '../../capacitor.config.json';
import {
  getGoogleAuthTokenVault,
  type GoogleAuthTokenVault,
  type SecureVaultPlatform,
} from './googleAuthTokenVault';

export const GOOGLE_DRIVE_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
] as const;

export const GOOGLE_DRIVE_SCOPE_SUMMARY = 'drive.file (앱 전용 백업 파일), calendar.readonly (일정 보기)';

const GOOGLE_OAUTH_CLIENT_ID_PATTERN = /^\d+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i;
const FIREBASE_AUTH_DOMAIN_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const APP_ID_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i;
const MOBILE_PREMATURE_POPUP_CLOSE_MS = 1200;

export interface WebGoogleOAuthPreflightResult {
  valid: boolean;
  issues: string[];
  oAuthClientId: string;
  authDomain: string;
  redirectUri: string;
  scopes: string[];
}

export interface MobileFirebaseAuthValidationInput {
  config?: {
    apiKey?: string;
    projectId?: string;
    authDomain?: string;
    oAuthClientId?: string;
    messagingSenderId?: string;
  };
  scopes?: readonly string[];
  appId?: string;
  androidScheme?: string;
  mobileRedirectUri?: string;
  runtimeOrigin?: string;
  isNativeAndroid?: boolean;
  isMobileBrowser?: boolean;
}

export interface MobileRedirectUriCheckResult {
  valid: boolean;
  kind?: 'firebase-https-handler' | 'reversed-client-scheme' | 'app-id-scheme';
  reason?: string;
}

export interface MobileFirebaseAuthValidationResult {
  valid: boolean;
  issues: string[];
  warnings: string[];
  oAuthClientId: string;
  scopes: {
    all: string[];
    hasOpenId: boolean;
    hasEmail: boolean;
    hasProfile: boolean;
    hasDriveFile: boolean;
    missingRequired: string[];
  };
  redirectUri: {
    firebaseHandlerUri: string;
    expectedReversedClientSchemeUri: string;
    expectedAppSchemeUri: string;
    effectiveMobileRedirectUri: string;
    matchedKind?: 'firebase-https-handler' | 'reversed-client-scheme' | 'app-id-scheme';
    isValidMobileRedirectUri: boolean;
    usesHttpsCapacitorScheme: boolean;
    usesNativeAndroidAuth: boolean;
  };
}

export function normalizeGoogleOAuthClientId(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
  if (!cleaned || /^MY_/i.test(cleaned)) return '';
  return cleaned;
}

export function isValidGoogleOAuthClientId(raw: unknown): boolean {
  const normalized = normalizeGoogleOAuthClientId(raw);
  return GOOGLE_OAUTH_CLIENT_ID_PATTERN.test(normalized);
}

export function deriveReversedGoogleClientRedirectUri(oAuthClientId: unknown): string {
  const normalized = normalizeGoogleOAuthClientId(oAuthClientId);
  if (!GOOGLE_OAUTH_CLIENT_ID_PATTERN.test(normalized)) {
    return '';
  }
  const clientPrefix = normalized.replace(/\.apps\.googleusercontent\.com$/i, '');
  return `com.googleusercontent.apps.${clientPrefix}:/oauth2redirect`;
}

export function validateMobileRedirectUri(
  redirectUri: string,
  context: {
    authDomain: string;
    oAuthClientId: string;
    appId: string;
  }
): MobileRedirectUriCheckResult {
  const candidate = String(redirectUri || '').trim();
  if (!candidate) {
    return { valid: false, reason: '모바일 Redirect URI가 비어 있어요.' };
  }
  if (/^(javascript|data|file|http):/i.test(candidate)) {
    return {
      valid: false,
      reason: `안전하지 않거나 모바일 OAuth에서 허용되지 않는 Redirect URI 스킴이에요: ${candidate}`,
    };
  }

  const normalizedDomain = String(context.authDomain || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .toLowerCase();
  const expectedHttpsHandler = normalizedDomain ? `https://${normalizedDomain}/__/auth/handler` : '';
  const reversedPrefix = deriveReversedGoogleClientRedirectUri(context.oAuthClientId).replace(
    /\/oauth2redirect$/i,
    ''
  );
  const normalizedAppId = String(context.appId || '').trim().toLowerCase();

  if (expectedHttpsHandler && candidate.toLowerCase() === expectedHttpsHandler) {
    return { valid: true, kind: 'firebase-https-handler' };
  }

  if (reversedPrefix) {
    const expectedSchemePrefix = `${reversedPrefix.toLowerCase()}/`;
    if (candidate.toLowerCase().startsWith(expectedSchemePrefix) && candidate.length > expectedSchemePrefix.length) {
      return { valid: true, kind: 'reversed-client-scheme' };
    }
  }

  if (normalizedAppId && APP_ID_PATTERN.test(normalizedAppId)) {
    const appSchemePrefix = `${normalizedAppId}:/`;
    if (candidate.toLowerCase().startsWith(appSchemePrefix) && candidate.length > appSchemePrefix.length) {
      return { valid: true, kind: 'app-id-scheme' };
    }
  }

  return {
    valid: false,
    reason: `모바일 Redirect URI(${candidate})가 Firebase authDomain 핸들러 또는 oAuthClientId/앱 ID 기반 스킴과 일치하지 않아요.`,
  };
}

export function isMobileBrowserRuntime(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = String(navigator.userAgent || '');
  return /Android|iPhone|iPad|iPod|Mobile|SamsungBrowser|KAKAOTALK|NAVER|Instagram|FBAN|FBAV/i.test(ua);
}

export function validateWebGoogleOAuthPreflight(options?: {
  config?: {
    apiKey?: string;
    projectId?: string;
    authDomain?: string;
    oAuthClientId?: string;
    messagingSenderId?: string;
  };
  scopes?: readonly string[];
  origin?: string;
}): WebGoogleOAuthPreflightResult {
  const cfg = options?.config ?? (firebaseConfig as {
    apiKey?: string;
    projectId?: string;
    authDomain?: string;
    oAuthClientId?: string;
    messagingSenderId?: string;
  });
  const issues: string[] = [];

  const apiKey = String(cfg?.apiKey || '').trim();
  const projectId = String(cfg?.projectId || '').trim();
  const authDomain = String(cfg?.authDomain || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '');
  const oAuthClientId = normalizeGoogleOAuthClientId(cfg?.oAuthClientId);
  const senderId = String(cfg?.messagingSenderId || '').trim();

  if (!apiKey || /^MY_/i.test(apiKey)) {
    issues.push('Firebase apiKey가 설정되어 있지 않아요.');
  }
  if (!projectId || projectId === 'remixed-project-id' || /^MY_/i.test(projectId)) {
    issues.push('Firebase projectId가 올바르게 구성되지 않았어요.');
  }
  if (!authDomain || !FIREBASE_AUTH_DOMAIN_PATTERN.test(authDomain)) {
    issues.push('Firebase authDomain(OAuth 리다이렉트 도메인)이 올바르지 않아요.');
  }
  if (!oAuthClientId || !GOOGLE_OAUTH_CLIENT_ID_PATTERN.test(oAuthClientId)) {
    issues.push('firebase-applet-config.json의 oAuthClientId 형식이 유효하지 않아요.');
  } else if (senderId && /^\d+$/.test(senderId) && !oAuthClientId.startsWith(`${senderId}-`)) {
    issues.push('oAuthClientId의 프로젝트 번호가 Firebase 프로젝트(messagingSenderId)와 일치하지 않아요.');
  }

  const rawScopes = options?.scopes ?? GOOGLE_DRIVE_SCOPES;
  const scopes = Array.from(
    new Set(rawScopes.map((s) => String(s || '').trim()).filter(Boolean))
  );
  for (const required of GOOGLE_DRIVE_SCOPES) {
    if (!scopes.includes(required)) {
      issues.push(`필수 OAuth scope(${required})가 누락되었어요.`);
    }
  }

  const effectiveOrigin =
    options?.origin ??
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '');
  if (effectiveOrigin && effectiveOrigin !== 'null' && !/^https?:\/\//i.test(effectiveOrigin)) {
    issues.push(`현재 실행 주소(${effectiveOrigin})에서는 웹 OAuth 리다이렉트를 완료할 수 없어요.`);
  }

  const redirectUri = authDomain ? `https://${authDomain}/__/auth/handler` : '';

  return {
    valid: issues.length === 0,
    issues,
    oAuthClientId,
    authDomain,
    redirectUri,
    scopes,
  };
}

/**
 * Audits Firebase Auth configuration for mobile environments (Capacitor Android & mobile web):
 * - Verifies oAuthClientId format and Firebase messagingSenderId project alignment
 * - Verifies explicit inclusion of 'email' and 'profile' scopes (plus 'openid' and 'drive.file')
 * - Verifies Firebase HTTPS handler URI, reversed oAuthClientId mobile redirect scheme,
 *   Capacitor androidScheme ('https'), and runtime origin compatibility.
 */
export function validateMobileFirebaseAuthConfig(
  input?: MobileFirebaseAuthValidationInput
): MobileFirebaseAuthValidationResult {
  const cfg = input?.config ?? (firebaseConfig as {
    apiKey?: string;
    projectId?: string;
    authDomain?: string;
    oAuthClientId?: string;
    messagingSenderId?: string;
  });
  const capCfg = capacitorConfig as {
    appId?: string;
    server?: { androidScheme?: string };
  };

  const issues: string[] = [];
  const warnings: string[] = [];

  const authDomain = String(cfg?.authDomain || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '');
  const oAuthClientId = normalizeGoogleOAuthClientId(cfg?.oAuthClientId);
  const senderId = String(cfg?.messagingSenderId || '').trim();
  const appId = String(input?.appId ?? capCfg?.appId ?? '').trim();
  const androidScheme = String(input?.androidScheme ?? capCfg?.server?.androidScheme ?? '')
    .trim()
    .toLowerCase();

  if (!oAuthClientId || !GOOGLE_OAUTH_CLIENT_ID_PATTERN.test(oAuthClientId)) {
    issues.push('모바일 Firebase Auth 설정에 유효한 oAuthClientId가 누락되었어요.');
  } else if (senderId && /^\d+$/.test(senderId) && !oAuthClientId.startsWith(`${senderId}-`)) {
    issues.push('oAuthClientId의 프로젝트 번호가 Firebase messagingSenderId와 일치하지 않아요.');
  }

  if (!authDomain || !FIREBASE_AUTH_DOMAIN_PATTERN.test(authDomain)) {
    issues.push('Firebase authDomain이 유효하지 않아 모바일 Redirect URI를 구성할 수 없어요.');
  }

  const rawScopes = input?.scopes ?? GOOGLE_DRIVE_SCOPES;
  const normalizedScopes = Array.from(
    new Set(rawScopes.map((s) => String(s || '').trim()).filter(Boolean))
  );
  const hasOpenId = normalizedScopes.includes('openid');
  const hasEmail = normalizedScopes.includes('email');
  const hasProfile = normalizedScopes.includes('profile');
  const hasDriveFile = normalizedScopes.includes('https://www.googleapis.com/auth/drive.file');

  const missingRequired: string[] = [];
  if (!hasOpenId) missingRequired.push('openid');
  if (!hasEmail) missingRequired.push('email');
  if (!hasProfile) missingRequired.push('profile');
  if (!hasDriveFile) missingRequired.push('https://www.googleapis.com/auth/drive.file');

  if (!hasEmail) {
    issues.push("Firebase Google Auth scopes에 'email'이 명시적으로 포함되지 않았어요.");
  }
  if (!hasProfile) {
    issues.push("Firebase Google Auth scopes에 'profile'이 명시적으로 포함되지 않았어요.");
  }
  if (!hasOpenId) {
    issues.push("Firebase Google Auth scopes에 'openid'가 포함되지 않았어요.");
  }
  if (!hasDriveFile) {
    issues.push("Firebase Google Auth scopes에 'https://www.googleapis.com/auth/drive.file'이 포함되지 않았어요.");
  }

  let detectedNativeAndroid = false;
  if (typeof input?.isNativeAndroid === 'boolean') {
    detectedNativeAndroid = input.isNativeAndroid;
  } else {
    try {
      detectedNativeAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
    } catch {
      detectedNativeAndroid = false;
    }
  }
  const isMobileBrowser =
    typeof input?.isMobileBrowser === 'boolean' ? input.isMobileBrowser : isMobileBrowserRuntime();

  const firebaseHandlerUri = authDomain ? `https://${authDomain}/__/auth/handler` : '';
  const expectedReversedClientSchemeUri = deriveReversedGoogleClientRedirectUri(oAuthClientId);
  const expectedAppSchemeUri = appId && APP_ID_PATTERN.test(appId) ? `${appId}:/oauth2redirect` : '';

  if (!appId || !APP_ID_PATTERN.test(appId)) {
    issues.push('Capacitor 모바일 앱 ID(appId)가 올바른 역방향 도메인 형식이 아니에요.');
  }

  const usesHttpsCapacitorScheme = androidScheme === 'https';
  if (!usesHttpsCapacitorScheme) {
    issues.push(
      `capacitor.config.json의 server.androidScheme이 'https'가 아니에요 (현재: '${androidScheme || '미설정'}'). Android WebView OAuth 호환성을 위해 'https'로 설정해야 해요.`
    );
  }

  const effectiveMobileRedirectUri =
    String(input?.mobileRedirectUri || '').trim() ||
    (detectedNativeAndroid
      ? expectedReversedClientSchemeUri || firebaseHandlerUri
      : firebaseHandlerUri);

  const redirectCheck = validateMobileRedirectUri(effectiveMobileRedirectUri, {
    authDomain,
    oAuthClientId,
    appId,
  });
  if (!redirectCheck.valid) {
    issues.push(redirectCheck.reason || '모바일 앱용 Redirect URI 검증에 실패했어요.');
  }

  const runtimeOrigin =
    input?.runtimeOrigin ??
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '');
  if (runtimeOrigin && runtimeOrigin !== 'null') {
    if (!detectedNativeAndroid && !/^https?:\/\//i.test(runtimeOrigin)) {
      issues.push(
        `모바일 웹 실행 주소(${runtimeOrigin})가 HTTP(S)가 아니므로 Firebase OAuth Redirect URI를 처리할 수 없어요.`
      );
    } else if (isMobileBrowser && /^http:\/\//i.test(runtimeOrigin) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(runtimeOrigin)) {
      warnings.push(
        `모바일 브라우저가 비암호화 HTTP(${runtimeOrigin})에서 실행 중이에요. Google OAuth 리다이렉트는 HTTPS 도메인에서 실행해야 안정적이에요.`
      );
    }
  }

  return {
    valid: issues.length === 0,
    issues,
    warnings,
    oAuthClientId,
    scopes: {
      all: normalizedScopes,
      hasOpenId,
      hasEmail,
      hasProfile,
      hasDriveFile,
      missingRequired,
    },
    redirectUri: {
      firebaseHandlerUri,
      expectedReversedClientSchemeUri,
      expectedAppSchemeUri,
      effectiveMobileRedirectUri,
      matchedKind: redirectCheck.kind,
      isValidMobileRedirectUri: redirectCheck.valid,
      usesHttpsCapacitorScheme,
      usesNativeAndroidAuth: detectedNativeAndroid,
    },
  };
}

export function verifyMobileFirebaseAuthOnStartup(
  input?: MobileFirebaseAuthValidationInput
): MobileFirebaseAuthValidationResult {
  const result = validateMobileFirebaseAuthConfig(input);
  if (!result.valid) {
    console.error('[GoogleAuth][mobile-config-check] 모바일 Firebase Auth 구성 오류 발견:', {
      issues: result.issues,
      oAuthClientIdConfigured: Boolean(result.oAuthClientId),
      scopes: result.scopes,
      redirectUri: result.redirectUri,
    });
  } else if (result.warnings.length > 0) {
    console.warn('[GoogleAuth][mobile-config-check] 모바일 Firebase Auth 구성 경고:', {
      warnings: result.warnings,
      redirectUri: result.redirectUri,
    });
  }
  return result;
}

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

export type GoogleAuthErrorCode =
  | 'CANCELED'
  | 'APP_RETURN_FAILED'
  | 'DEVELOPER_ERROR'
  | 'PLAY_SERVICES_UNAVAILABLE'
  | 'NETWORK_ERROR'
  | 'TOKEN_EXPIRED'
  | 'CLIENT_SECRET_REQUIRED'
  | 'AUTH_FAILED';

export interface GoogleAuthDiagnosticInfo {
  packageName?: string;
  signingSha1?: string;
  webClientId?: string;
  rawErrorCode?: string;
  rawErrorMessage?: string;
}

export type GoogleOAuthClientIdSource = 'env' | 'user-file' | 'bundled' | 'none';

export interface GoogleAuthSnapshot {
  platform: GoogleAuthPlatformKind;
  clientConfigured: boolean;
  status: GoogleConnectionStatus;
  account: GoogleAccountProfile | null;
  driveAccess: GoogleDriveAccessInfo | null;
  lastError: string | null;
  needsReauth: boolean;
  configuredClientId?: string;
  clientIdSource?: GoogleOAuthClientIdSource;
  configFilePath?: string;
  hasEnvClientIdOverride?: boolean;
  errorCode?: GoogleAuthErrorCode;
  returnFailed?: boolean;
  setupGuideHint?: string;
  diagnosticInfo?: GoogleAuthDiagnosticInfo;
}

export interface GoogleAuthActionResult extends GoogleAuthSnapshot {
  ok: boolean;
  canceled?: boolean;
  rawErrorCode?: string;
  rawErrorMessage?: string;
}

export function extractFirebaseAuthErrorDetails(err: unknown): {
  errorCode: string;
  errorMessage: string;
  errorName: string;
} {
  const e = err as Record<string, any> | null | undefined;
  const errorCode = String(
    e?.code || e?.rawErrorCode || e?.errorCode || e?.error || e?.type || 'unknown'
  );
  const errorMessage = String(
    e?.message ||
      e?.rawErrorMessage ||
      e?.error_description ||
      e?.statusMessage ||
      (typeof err === 'string' ? err : '') ||
      'Unknown authentication error'
  );
  const errorName = String(
    e?.name || (err instanceof Error ? err.constructor.name : 'Error')
  );
  return { errorCode, errorMessage, errorName };
}

export function logGoogleAuthDiagnostic(params: {
  platform: GoogleAuthPlatformKind;
  stage: string;
  canceled?: boolean;
  errorCode: string;
  errorMessage: string;
  mappedErrorCode?: GoogleAuthErrorCode;
  userMessage?: string;
  elapsedMs?: number;
  isMobile?: boolean;
  extra?: Record<string, unknown>;
}): void {
  const payload: Record<string, unknown> = {
    platform: params.platform,
    stage: params.stage,
    canceled: Boolean(params.canceled),
    errorCode: params.errorCode,
    errorMessage: params.errorMessage,
  };
  if (params.mappedErrorCode) payload.mappedErrorCode = params.mappedErrorCode;
  if (params.userMessage) payload.userMessage = params.userMessage;
  if (typeof params.elapsedMs === 'number') payload.elapsedMs = params.elapsedMs;
  if (typeof params.isMobile === 'boolean') payload.isMobile = params.isMobile;
  if (params.extra) {
    for (const [key, value] of Object.entries(params.extra)) {
      if (/token|secret|password|authorization/i.test(key)) continue;
      payload[key] = value;
    }
  }
  const heading = params.canceled
    ? `[GoogleAuth][${params.stage}] 로그인이 취소되었습니다 | errorCode=${params.errorCode} | errorMessage=${params.errorMessage}`
    : `[GoogleAuth][${params.stage}] Google 로그인 실패 | errorCode=${params.errorCode} | errorMessage=${params.errorMessage}`;
  console.error(heading, payload);
}

export interface GoogleAuthPlatformDriver {
  readonly kind: GoogleAuthPlatformKind;
  getStatus: (options?: { verifyDrive?: boolean }) => Promise<GoogleAuthSnapshot>;
  signIn: () => Promise<GoogleAuthActionResult>;
  verifyDriveAccess: () => Promise<GoogleAuthActionResult>;
  disconnect: () => Promise<GoogleAuthActionResult>;
  cancelPendingSignIn?: () => Promise<void>;
  saveDesktopClientId?: (clientId: string) => Promise<GoogleAuthActionResult>;
  clearDesktopClientId?: () => Promise<GoogleAuthActionResult>;
  subscribeExternalState?: (listener: (snapshot: GoogleAuthSnapshot) => void) => () => void;
}

export interface VaultTokenEnvelope {
  accessToken: string;
  expiresAt: number;
}

type RawNativeAuthPayload = GoogleAuthActionResult & {
  vaultToken?: VaultTokenEnvelope;
};

interface CapacitorGoogleAuthPlugin {
  getStatus(options?: { verifyDrive?: boolean }): Promise<RawNativeAuthPayload>;
  signIn(): Promise<RawNativeAuthPayload>;
  verifyDriveAccess(): Promise<RawNativeAuthPayload>;
  disconnect(): Promise<RawNativeAuthPayload>;
  cancelSignIn?(): Promise<{ canceled: boolean }>;
  hydrateToken?(options: { accessToken: string; expiresAt: number }): Promise<{ hydrated: boolean }>;
}

const AndroidGoogleAuth = registerPlugin<CapacitorGoogleAuthPlugin>('GoogleAuth');

const DRIVE_ABOUT_URL =
  'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink),storageQuota(limit,usage)';
const DRIVE_FILES_CHECK_URL =
  'https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id)';

// Strictly in-memory OAuth access token cache for Web Firebase Auth (never persisted to localStorage/sessionStorage).
let cachedWebAccessToken: string | null = null;
let cachedWebAccessTokenExpiresAt = 0;
const webAccessTokenListeners = new Set<(token: string | null, expiresAt: number) => void>();

export function getCachedWebAccessToken(): { accessToken: string; expiresAt: number } | null {
  if (!cachedWebAccessToken) return null;
  if (cachedWebAccessTokenExpiresAt > 0 && Date.now() >= cachedWebAccessTokenExpiresAt - 30_000) {
    return null;
  }
  return {
    accessToken: cachedWebAccessToken,
    expiresAt: cachedWebAccessTokenExpiresAt || Date.now() + 50 * 60 * 1000,
  };
}

export function setCachedWebAccessToken(token: string | null, expiresInMs = 55 * 60 * 1000): void {
  const normalized = typeof token === 'string' && token.trim() ? token.trim() : null;
  cachedWebAccessToken = normalized;
  cachedWebAccessTokenExpiresAt = normalized ? Date.now() + expiresInMs : 0;
  for (const listener of webAccessTokenListeners) {
    try {
      listener(cachedWebAccessToken, cachedWebAccessTokenExpiresAt);
    } catch {}
  }
}

export function subscribeWebAccessToken(
  listener: (token: string | null, expiresAt: number) => void
): () => void {
  webAccessTokenListeners.add(listener);
  return () => {
    webAccessTokenListeners.delete(listener);
  };
}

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
  createProvider?: (
    promptMode?: 'select_account' | 'consent',
    options?: { loginHint?: string }
  ) => GoogleAuthProvider;
  signInWithPopupFn?: (auth: Auth, provider: GoogleAuthProvider) => Promise<UserCredential>;
  reauthenticateWithPopupFn?: (user: User, provider: GoogleAuthProvider) => Promise<UserCredential>;
  getRedirectResultFn?: (auth: Auth) => Promise<UserCredential | null>;
  extractAccessToken?: (credential: UserCredential) => string | null;
  onAuthStateChangedFn?: typeof onAuthStateChanged;
  onIdTokenChangedFn?: typeof onIdTokenChanged;
  signOutFn?: typeof signOut;
  fetchFn?: typeof fetch;
  isMobileRuntime?: () => boolean;
  preflightValidator?: () => WebGoogleOAuthPreflightResult;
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
  promptMode: 'select_account' | 'consent' = 'select_account',
  options?: { loginHint?: string }
) {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  const params: Record<string, string> = {
    prompt: promptMode === 'consent' ? 'consent select_account' : 'select_account',
    include_granted_scopes: 'true',
  };
  const loginHint = String(options?.loginHint || '').trim();
  if (loginHint && loginHint.includes('@')) {
    params.login_hint = loginHint;
  }
  provider.setCustomParameters(params);
  return provider;
}

export function createWebFirebaseDriver(deps: WebFirebaseDriverDeps = {}): GoogleAuthPlatformDriver {
  const getAuthInstance = deps.getAuthInstance ?? ensureDefaultFirebaseAuth;
  const createProvider = deps.createProvider ?? buildDefaultGoogleProvider;
  const signInWithPopupFn = deps.signInWithPopupFn ?? signInWithPopup;
  const reauthenticateWithPopupFn = deps.reauthenticateWithPopupFn ?? reauthenticateWithPopup;
  const getRedirectResultFn = deps.getRedirectResultFn ?? getRedirectResult;
  const extractAccessToken =
    deps.extractAccessToken ??
    ((cred: UserCredential) => GoogleAuthProvider.credentialFromResult(cred)?.accessToken || null);
  const onAuthStateChangedFn = deps.onAuthStateChangedFn ?? onAuthStateChanged;
  const onIdTokenChangedFn =
    deps.onIdTokenChangedFn ?? (deps.onAuthStateChangedFn ? deps.onAuthStateChangedFn : onIdTokenChanged);
  const signOutFn = deps.signOutFn ?? signOut;
  const fetchFn = deps.fetchFn ?? fetch;
  const isMobileRuntime = deps.isMobileRuntime ?? isMobileBrowserRuntime;
  const preflightValidator = deps.preflightValidator ?? (() => validateWebGoogleOAuthPreflight());
  const tokenStore = deps.tokenStore ?? {
    get: () => getCachedWebAccessToken()?.accessToken ?? null,
    set: (token: string | null) => {
      setCachedWebAccessToken(token);
    },
  };

  let isSigningIn = false;
  let checkedRedirectOnce = false;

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

  function mapPopupFailure(
    err: any,
    elapsedMs: number
  ): { canceled: boolean; errorCode: GoogleAuthErrorCode; message: string } {
    const code = String(err?.code || '');
    const mobile = isMobileRuntime();
    if (
      mobile &&
      (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') &&
      elapsedMs < MOBILE_PREMATURE_POPUP_CLOSE_MS
    ) {
      return {
        canceled: false,
        errorCode: 'AUTH_FAILED',
        message:
          '모바일 브라우저에서 Google 로그인 팝업이 자동으로 차단되거나 닫혔어요. Chrome/Safari 기본 브라우저에서 팝업 허용을 켜거나 Android 앱(APK)에서 다시 시도해 주세요.',
      };
    }
    if (code === 'auth/operation-not-supported-in-this-environment') {
      return {
        canceled: false,
        errorCode: 'AUTH_FAILED',
        message:
          '현재 모바일 인앱 브라우저/환경에서는 Google 로그인 팝업을 지원하지 않아요. 기본 브라우저(Chrome/Safari) 또는 설치형 앱에서 열어 주세요.',
      };
    }
    const mapped = mapFirebaseAuthError(err);
    return {
      canceled: mapped.canceled,
      errorCode: mapped.canceled
        ? 'CANCELED'
        : code === 'auth/network-request-failed'
        ? 'NETWORK_ERROR'
        : code === 'auth/user-token-expired' || code === 'auth/requires-recent-login'
        ? 'TOKEN_EXPIRED'
        : 'AUTH_FAILED',
      message: mapped.message,
    };
  }

  return {
    kind: 'web-firebase',
    async getStatus(options) {
      try {
        const auth = getAuthInstance();
        if (!checkedRedirectOnce) {
          checkedRedirectOnce = true;
          try {
            const redirectCred = await getRedirectResultFn(auth);
            if (redirectCred?.user) {
              const redirectToken = extractAccessToken(redirectCred);
              if (redirectToken) {
                tokenStore.set(redirectToken);
                return await runDriveCheckWithToken(redirectCred.user, redirectToken);
              }
            }
          } catch (redirectErr: any) {
            const rawErr = extractFirebaseAuthErrorDetails(redirectErr);
            logGoogleAuthDiagnostic({
              platform: 'web-firebase',
              stage: 'web-get-redirect-result',
              canceled:
                rawErr.errorCode === 'auth/popup-closed-by-user' ||
                rawErr.errorCode === 'auth/cancelled-popup-request',
              errorCode: rawErr.errorCode,
              errorMessage: rawErr.errorMessage,
              isMobile: isMobileRuntime(),
            });
          }
        }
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
      const preflight = preflightValidator();
      if (!preflight.valid) {
        const msg = preflight.issues[0] || 'Firebase OAuth 필수 구성 파라미터가 누락되었어요.';
        logGoogleAuthDiagnostic({
          platform: 'web-firebase',
          stage: 'web-signin-preflight',
          canceled: false,
          errorCode: 'oauth/preflight-invalid',
          errorMessage: preflight.issues.join(' | ') || msg,
          mappedErrorCode: 'AUTH_FAILED',
          userMessage: msg,
          isMobile: isMobileRuntime(),
          extra: {
            authDomain: preflight.authDomain,
            redirectUri: preflight.redirectUri,
            scopes: preflight.scopes,
          },
        });
        return {
          ok: false,
          canceled: false,
          platform: 'web-firebase',
          clientConfigured: false,
          status: 'not-configured',
          account: null,
          driveAccess: null,
          lastError: msg,
          needsReauth: false,
          errorCode: 'AUTH_FAILED',
          rawErrorCode: 'oauth/preflight-invalid',
          rawErrorMessage: preflight.issues.join(' | ') || msg,
          setupGuideHint: preflight.issues.join(' '),
        };
      }

      const auth = getAuthInstance();
      isSigningIn = true;
      const popupStartedAt = Date.now();
      try {
        const provider = createProvider('select_account');
        const cred = await signInWithPopupFn(auth, provider);
        const token = extractAccessToken(cred);
        if (!token) {
          logGoogleAuthDiagnostic({
            platform: 'web-firebase',
            stage: 'web-signin-missing-token',
            canceled: false,
            errorCode: 'oauth/missing-access-token',
            errorMessage: 'Firebase UserCredential did not contain a Google OAuth access token.',
            mappedErrorCode: 'TOKEN_EXPIRED',
            elapsedMs: Date.now() - popupStartedAt,
            isMobile: isMobileRuntime(),
          });
          return {
            ok: false,
            rawErrorCode: 'oauth/missing-access-token',
            rawErrorMessage: 'Firebase UserCredential did not contain a Google OAuth access token.',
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
        const elapsedMs = Date.now() - popupStartedAt;
        const rawErr = extractFirebaseAuthErrorDetails(err);
        const mapped = mapPopupFailure(err, elapsedMs);
        logGoogleAuthDiagnostic({
          platform: 'web-firebase',
          stage: 'web-signin-popup',
          canceled: mapped.canceled,
          errorCode: rawErr.errorCode,
          errorMessage: rawErr.errorMessage,
          mappedErrorCode: mapped.errorCode,
          userMessage: mapped.message,
          elapsedMs,
          isMobile: isMobileRuntime(),
          extra: {
            errorName: rawErr.errorName,
            authDomain: preflight.authDomain,
            redirectUri: preflight.redirectUri,
          },
        });
        const base = buildSnapshotFromUser(auth.currentUser);
        return {
          ok: false,
          canceled: mapped.canceled,
          errorCode: mapped.errorCode,
          rawErrorCode: rawErr.errorCode,
          rawErrorMessage: rawErr.errorMessage,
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

      const preflight = preflightValidator();
      if (!preflight.valid) {
        const msg = preflight.issues[0] || 'Firebase OAuth 필수 구성 파라미터가 누락되었어요.';
        logGoogleAuthDiagnostic({
          platform: 'web-firebase',
          stage: 'web-verify-preflight',
          canceled: false,
          errorCode: 'oauth/preflight-invalid',
          errorMessage: preflight.issues.join(' | ') || msg,
          mappedErrorCode: 'AUTH_FAILED',
          userMessage: msg,
          isMobile: isMobileRuntime(),
        });
        return {
          ok: false,
          canceled: false,
          rawErrorCode: 'oauth/preflight-invalid',
          rawErrorMessage: preflight.issues.join(' | ') || msg,
          ...buildSnapshotFromUser(user, {
            clientConfigured: false,
            status: 'not-configured',
            lastError: msg,
            errorCode: 'AUTH_FAILED',
            setupGuideHint: preflight.issues.join(' '),
          }),
        };
      }

      isSigningIn = true;
      const popupStartedAt = Date.now();
      try {
        const provider = createProvider('consent', { loginHint: user?.email || undefined });
        const cred = user
          ? await reauthenticateWithPopupFn(user, provider)
          : await signInWithPopupFn(auth, provider);
        const freshToken = extractAccessToken(cred);
        if (!freshToken) {
          logGoogleAuthDiagnostic({
            platform: 'web-firebase',
            stage: 'web-verify-missing-token',
            canceled: false,
            errorCode: 'oauth/missing-access-token',
            errorMessage: 'Firebase reauth credential did not contain a Google OAuth access token.',
            mappedErrorCode: 'TOKEN_EXPIRED',
            elapsedMs: Date.now() - popupStartedAt,
            isMobile: isMobileRuntime(),
          });
          return {
            ok: false,
            rawErrorCode: 'oauth/missing-access-token',
            rawErrorMessage: 'Firebase reauth credential did not contain a Google OAuth access token.',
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
        const elapsedMs = Date.now() - popupStartedAt;
        const rawErr = extractFirebaseAuthErrorDetails(err);
        const mapped = mapPopupFailure(err, elapsedMs);
        logGoogleAuthDiagnostic({
          platform: 'web-firebase',
          stage: 'web-verify-drive-popup',
          canceled: mapped.canceled,
          errorCode: rawErr.errorCode,
          errorMessage: rawErr.errorMessage,
          mappedErrorCode: mapped.errorCode,
          userMessage: mapped.message,
          elapsedMs,
          isMobile: isMobileRuntime(),
          extra: {
            errorName: rawErr.errorName,
            hasExistingUser: Boolean(user),
          },
        });
        const base = buildSnapshotFromUser(auth.currentUser);
        return {
          ok: false,
          canceled: mapped.canceled,
          errorCode: mapped.errorCode,
          rawErrorCode: rawErr.errorCode,
          rawErrorMessage: rawErr.errorMessage,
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
        let lastSignature = '';
        let hadFirebaseUser = Boolean(auth.currentUser);

        const emitUserSnapshot = (
          user: User | null,
          force = false,
          source: 'firebase' | 'token' | 'focus' = 'token'
        ) => {
          if (isSigningIn) return;
          if (source === 'firebase') {
            if (hadFirebaseUser && !user && tokenStore.get()) {
              tokenStore.set(null);
            }
            hadFirebaseUser = Boolean(user);
          }
          const snap = buildSnapshotFromUser(user);
          const signature = [
            snap.status,
            snap.needsReauth ? '1' : '0',
            snap.account?.email || '',
            snap.account?.displayName || '',
            snap.account?.photoUrl || '',
            snap.clientConfigured ? '1' : '0',
          ].join('|');
          if (!force && signature === lastSignature) return;
          lastSignature = signature;
          listener(snap);
        };

        const unsubFirebase = onIdTokenChangedFn(auth, (user) => {
          emitUserSnapshot(user, true, 'firebase');
        });

        const unsubToken = subscribeWebAccessToken(() => {
          emitUserSnapshot(auth.currentUser, false, 'token');
        });

        let lastFocusUid: string | null = auth.currentUser?.uid ?? null;
        let lastFocusCheckAt = 0;
        const handleVisibilityOrFocus = () => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
          const now = Date.now();
          const currentUid = auth.currentUser?.uid ?? null;
          // 동일 계정 상태에서 창 포커스 전환만으로 반복 인증 갱신되는 것을 방지 (최소 60초 간격 또는 계정 변경 시에만 확인)
          if (currentUid === lastFocusUid && now - lastFocusCheckAt < 60_000) return;
          lastFocusUid = currentUid;
          lastFocusCheckAt = now;
          emitUserSnapshot(auth.currentUser, false, 'focus');
        };

        if (typeof window !== 'undefined') {
          window.addEventListener('focus', handleVisibilityOrFocus);
        }
        if (typeof document !== 'undefined') {
          document.addEventListener('visibilitychange', handleVisibilityOrFocus);
        }

        return () => {
          try {
            unsubFirebase();
          } catch {}
          unsubToken();
          if (typeof window !== 'undefined') {
            window.removeEventListener('focus', handleVisibilityOrFocus);
          }
          if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
          }
        };
      } catch {
        return () => {};
      }
    },
  };
}

function stripVaultToken<T extends { vaultToken?: VaultTokenEnvelope }>(
  raw: T
): Omit<T, 'vaultToken'> {
  const { vaultToken: _omit, ...publicPayload } = raw;
  return publicPayload;
}

async function syncVaultFromNativeResponse(
  vault: GoogleAuthTokenVault,
  platform: SecureVaultPlatform,
  raw: {
    status: GoogleConnectionStatus;
    account: GoogleAccountProfile | null;
    driveAccess: GoogleDriveAccessInfo | null;
    needsReauth: boolean;
    vaultToken?: VaultTokenEnvelope;
  }
): Promise<void> {
  if (
    raw.status === 'connected' &&
    !raw.needsReauth &&
    raw.account?.email &&
    raw.vaultToken?.accessToken &&
    Number.isFinite(raw.vaultToken.expiresAt)
  ) {
    await vault.saveToken({
      platform,
      accessToken: raw.vaultToken.accessToken,
      expiresAt: raw.vaultToken.expiresAt,
      account: raw.account,
      driveAccess: raw.driveAccess,
      savedAt: new Date().toISOString(),
    });
  } else if (raw.status === 'disconnected') {
    await vault.clearToken(platform);
  }
}

async function tryRestoreFromEncryptedVault(options: {
  vault: GoogleAuthTokenVault;
  platform: SecureVaultPlatform;
  verifyDrive: boolean;
  fetchFn: typeof fetch;
  onHydrateNative?: (token: VaultTokenEnvelope) => Promise<void>;
}): Promise<GoogleAuthActionResult | null> {
  const { vault, platform, verifyDrive, fetchFn, onHydrateNative } = options;
  const cached = await vault.readToken(platform);
  if (cached.status !== 'valid' || !cached.payload) {
    return null;
  }

  const { accessToken, expiresAt, account, driveAccess } = cached.payload;
  if (onHydrateNative) {
    await onHydrateNative({ accessToken, expiresAt }).catch(() => {});
  }

  if (!verifyDrive) {
    return {
      ok: true,
      platform,
      clientConfigured: true,
      status: 'connected',
      account,
      driveAccess,
      lastError: null,
      needsReauth: false,
    };
  }

  const checked = await verifyGoogleDriveApiWithToken(accessToken, fetchFn);
  if (!checked.ok) {
    if (checked.tokenExpired) {
      await vault.clearToken(platform);
      return {
        ok: false,
        platform,
        clientConfigured: true,
        status: 'reauth-required',
        account,
        driveAccess: {
          verified: false,
          scopeSummary: GOOGLE_DRIVE_SCOPE_SUMMARY,
          error: checked.error,
        },
        lastError: checked.error,
        needsReauth: true,
        errorCode: 'TOKEN_EXPIRED',
      };
    }
    // Network error while offline: keep encrypted vault token intact and surface status clearly
    return {
      ok: false,
      platform,
      clientConfigured: true,
      status: 'connected',
      account,
      driveAccess,
      lastError: checked.error,
      needsReauth: false,
      errorCode: 'NETWORK_ERROR',
    };
  }

  const mergedAccount: GoogleAccountProfile = {
    email: account.email || checked.accountHint?.email || '',
    displayName: account.displayName || checked.accountHint?.displayName || 'Google 사용자',
    photoUrl: account.photoUrl || checked.accountHint?.photoUrl,
  };
  await vault.saveToken({
    platform,
    accessToken,
    expiresAt,
    account: mergedAccount,
    driveAccess: checked.driveAccess,
    savedAt: new Date().toISOString(),
  });

  return {
    ok: true,
    platform,
    clientConfigured: true,
    status: 'connected',
    account: mergedAccount,
    driveAccess: checked.driveAccess,
    lastError: null,
    needsReauth: false,
  };
}

export interface NativeDriverVaultDeps {
  vault?: GoogleAuthTokenVault;
  fetchFn?: typeof fetch;
}

export function createElectronGoogleAuthDriver(
  bridge: NonNullable<Window['cyberRabbitDesktop']>['googleAuth'] = window.cyberRabbitDesktop?.googleAuth,
  deps: NativeDriverVaultDeps = {}
): GoogleAuthPlatformDriver {
  if (!bridge) {
    throw new Error('Windows 데스크톱 Google OAuth 브리지를 사용할 수 없어요.');
  }
  const vault = deps.vault ?? getGoogleAuthTokenVault();
  const fetchFn = deps.fetchFn ?? fetch;

  return {
    kind: 'windows-electron',
    getStatus: async (options) => {
      const verifyDrive = Boolean(options?.verifyDrive);
      try {
        const raw = await bridge.getStatus(options);
        if (raw.status === 'connected' && !raw.needsReauth) {
          await syncVaultFromNativeResponse(vault, 'windows-electron', raw);
          return stripVaultToken(raw);
        }
        if (raw.status === 'disconnected' || raw.status === 'not-configured') {
          await vault.clearToken('windows-electron');
          return stripVaultToken(raw);
        }
        // Transient native error or offline startup -> fall back to encrypted IndexedDB vault if valid & unexpired
        const restored = await tryRestoreFromEncryptedVault({
          vault,
          platform: 'windows-electron',
          verifyDrive,
          fetchFn,
        });
        if (restored) {
          return restored;
        }
        return stripVaultToken(raw);
      } catch (err: any) {
        const restored = await tryRestoreFromEncryptedVault({
          vault,
          platform: 'windows-electron',
          verifyDrive,
          fetchFn,
        });
        if (restored) {
          return restored;
        }
        throw err;
      }
    },
    signIn: async () => {
      const raw = await bridge.signIn();
      await syncVaultFromNativeResponse(vault, 'windows-electron', raw);
      const clean = stripVaultToken(raw);
      const result: GoogleAuthActionResult = {
        ok: Boolean(clean.ok ?? (clean.status === 'connected')),
        ...clean,
      };
      if (!result.ok || result.canceled) {
        logGoogleAuthDiagnostic({
          platform: 'windows-electron',
          stage: 'electron-signin',
          canceled: result.canceled,
          errorCode: result.rawErrorCode || result.errorCode || 'AUTH_FAILED',
          errorMessage: result.rawErrorMessage || result.lastError || 'Windows desktop Google sign-in failed',
          mappedErrorCode: result.errorCode,
          userMessage: result.lastError || undefined,
        });
      }
      return result;
    },
    verifyDriveAccess: async () => {
      const raw = await bridge.verifyDriveAccess();
      await syncVaultFromNativeResponse(vault, 'windows-electron', raw);
      const clean = stripVaultToken(raw);
      const result: GoogleAuthActionResult = {
        ok: Boolean(clean.ok ?? (clean.status === 'connected' && clean.driveAccess?.verified)),
        ...clean,
      };
      if (!result.ok || result.canceled) {
        logGoogleAuthDiagnostic({
          platform: 'windows-electron',
          stage: 'electron-verify-drive',
          canceled: result.canceled,
          errorCode: result.rawErrorCode || result.errorCode || 'AUTH_FAILED',
          errorMessage: result.rawErrorMessage || result.lastError || 'Windows desktop Drive verification failed',
          mappedErrorCode: result.errorCode,
          userMessage: result.lastError || undefined,
        });
      }
      return result;
    },
    disconnect: async () => {
      await vault.wipeAll();
      const raw = await bridge.disconnect();
      const clean = stripVaultToken(raw);
      return {
        ok: Boolean(clean.ok ?? true),
        ...clean,
      };
    },
    cancelPendingSignIn: async () => {
      await bridge.cancelSignIn().catch(() => {});
    },
    saveDesktopClientId: async (clientId: string) => {
      if (typeof bridge.saveClientId !== 'function') {
        throw new Error('현재 앱 버전에서는 데스크톱 OAuth 클라이언트 ID 저장을 지원하지 않아요.');
      }
      const raw = await bridge.saveClientId(clientId);
      if (raw.status === 'disconnected' || raw.status === 'not-configured') {
        await vault.clearToken('windows-electron');
      }
      const clean = stripVaultToken(raw);
      return {
        ok: Boolean(clean.ok ?? clean.clientConfigured),
        ...clean,
      };
    },
    clearDesktopClientId: async () => {
      if (typeof bridge.clearClientId !== 'function') {
        throw new Error('현재 앱 버전에서는 데스크톱 OAuth 클라이언트 ID 초기화를 지원하지 않아요.');
      }
      const raw = await bridge.clearClientId();
      if (raw.status !== 'connected') {
        await vault.clearToken('windows-electron');
      }
      const clean = stripVaultToken(raw);
      return {
        ok: Boolean(clean.ok ?? true),
        ...clean,
      };
    },
    subscribeExternalState: (listener) => {
      if (typeof bridge.onStateChanged !== 'function') return () => {};
      return bridge.onStateChanged((raw) => {
        listener(stripVaultToken(raw));
      });
    },
  };
}

export function createAndroidGoogleAuthDriver(
  plugin: CapacitorGoogleAuthPlugin = AndroidGoogleAuth,
  deps: NativeDriverVaultDeps = {}
): GoogleAuthPlatformDriver {
  const vault = deps.vault ?? getGoogleAuthTokenVault();
  const fetchFn = deps.fetchFn ?? fetch;

  const hydrateNative = async (token: VaultTokenEnvelope) => {
    if (typeof plugin.hydrateToken === 'function') {
      await plugin.hydrateToken(token).catch(() => {});
    }
  };

  return {
    kind: 'android-native',
    getStatus: async (options) => {
      const verifyDrive = Boolean(options?.verifyDrive);
      try {
        const raw = await plugin.getStatus(options);
        if (raw.status === 'connected' && !raw.needsReauth) {
          await syncVaultFromNativeResponse(vault, 'android-native', raw);
          return stripVaultToken(raw);
        }
        if (raw.status === 'disconnected' || raw.status === 'not-configured') {
          await vault.clearToken('android-native');
          return stripVaultToken(raw);
        }
        // On Android restart when Play Services is transiently unavailable or slow, restore valid
        // unexpired encrypted token from CyberRabbitSecureAuthDB and re-hydrate native memory.
        const restored = await tryRestoreFromEncryptedVault({
          vault,
          platform: 'android-native',
          verifyDrive,
          fetchFn,
          onHydrateNative: hydrateNative,
        });
        if (restored) {
          return restored;
        }
        return stripVaultToken(raw);
      } catch (err: any) {
        const restored = await tryRestoreFromEncryptedVault({
          vault,
          platform: 'android-native',
          verifyDrive,
          fetchFn,
          onHydrateNative: hydrateNative,
        });
        if (restored) {
          return restored;
        }
        throw err;
      }
    },
    signIn: async () => {
      const raw = await plugin.signIn();
      await syncVaultFromNativeResponse(vault, 'android-native', raw);
      const clean = stripVaultToken(raw);
      if (!clean.ok || clean.canceled) {
        logGoogleAuthDiagnostic({
          platform: 'android-native',
          stage: 'android-signin',
          canceled: clean.canceled,
          errorCode: clean.rawErrorCode || clean.errorCode || 'AUTH_FAILED',
          errorMessage: clean.rawErrorMessage || clean.lastError || 'Android Google sign-in failed',
          mappedErrorCode: clean.errorCode,
          userMessage: clean.lastError || undefined,
          isMobile: true,
          extra: clean.diagnosticInfo
            ? {
                packageName: clean.diagnosticInfo.packageName,
                signingSha1: clean.diagnosticInfo.signingSha1,
                webClientId: clean.diagnosticInfo.webClientId,
              }
            : undefined,
        });
      }
      return clean;
    },
    verifyDriveAccess: async () => {
      const raw = await plugin.verifyDriveAccess();
      await syncVaultFromNativeResponse(vault, 'android-native', raw);
      const clean = stripVaultToken(raw);
      if (!clean.ok || clean.canceled) {
        logGoogleAuthDiagnostic({
          platform: 'android-native',
          stage: 'android-verify-drive',
          canceled: clean.canceled,
          errorCode: clean.rawErrorCode || clean.errorCode || 'AUTH_FAILED',
          errorMessage: clean.rawErrorMessage || clean.lastError || 'Android Drive verification failed',
          mappedErrorCode: clean.errorCode,
          userMessage: clean.lastError || undefined,
          isMobile: true,
          extra: clean.diagnosticInfo
            ? {
                packageName: clean.diagnosticInfo.packageName,
                signingSha1: clean.diagnosticInfo.signingSha1,
                webClientId: clean.diagnosticInfo.webClientId,
              }
            : undefined,
        });
      }
      return clean;
    },
    disconnect: async () => {
      await vault.wipeAll();
      const raw = await plugin.disconnect();
      return stripVaultToken(raw);
    },
    cancelPendingSignIn: async () => {
      if (typeof plugin.cancelSignIn === 'function') {
        await plugin.cancelSignIn().catch(() => {});
      }
    },
  };
}

function isElectronDesktopRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.cyberRabbitDesktop?.isDesktop) return true;
  try {
    return typeof navigator !== 'undefined' && /\bElectron\b/i.test(navigator.userAgent || '');
  } catch {
    return false;
  }
}

function createUnavailableElectronGoogleAuthDriver(): GoogleAuthPlatformDriver {
  const hint =
    'Windows 데스크톱 Google OAuth 브리지(preload)가 초기화되지 않아 시스템 브라우저 인증을 시작할 수 없어요. 앱을 최신 버전으로 다시 실행해 주세요.';
  const snapshot: GoogleAuthSnapshot = {
    platform: 'windows-electron',
    clientConfigured: false,
    status: 'error',
    account: null,
    driveAccess: null,
    lastError: hint,
    needsReauth: false,
    errorCode: 'AUTH_FAILED',
    setupGuideHint: hint,
  };
  return {
    kind: 'windows-electron',
    getStatus: async () => snapshot,
    signIn: async () => ({ ok: false, ...snapshot }),
    verifyDriveAccess: async () => ({ ok: false, ...snapshot }),
    disconnect: async () => ({
      ok: true,
      ...snapshot,
      status: 'disconnected',
      lastError: null,
    }),
  };
}

export function detectGoogleAuthDriver(): GoogleAuthPlatformDriver {
  if (typeof window !== 'undefined' && window.cyberRabbitDesktop?.googleAuth) {
    return createElectronGoogleAuthDriver(window.cyberRabbitDesktop.googleAuth);
  }
  if (isElectronDesktopRuntime()) {
    return createUnavailableElectronGoogleAuthDriver();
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
  if (kind === 'android-native') return 'Android (Credential Manager · Play 네이티브 인증)';
  return '웹 미리보기 (Firebase Google OAuth)';
}
