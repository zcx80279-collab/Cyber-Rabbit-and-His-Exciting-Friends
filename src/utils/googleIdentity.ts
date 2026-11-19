import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  getAuth,
  initializeAuth,
  indexedDBLocalPersistence,
  onIdTokenChanged,
  reauthenticateWithPopup,
  reauthenticateWithRedirect,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithCredential,
  GoogleAuthProvider,
  type Auth,
  type User,
} from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import firebaseConfig from '../../firebase-applet-config.json';

declare global {
  interface Window {
    cyberRabbitGoogle?: {
      signIn(): Promise<{idToken: string | null; accessToken: string}>;
      cancel(): Promise<boolean>;
    };
  }
}

export const cancelGoogleSignIn = () => window.cyberRabbitGoogle?.cancel();

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.readonly',
] as const;

export type GoogleAuthReturnTarget = 'settings' | 'convenience';

export interface GoogleRedirectOutcome {
  handled: boolean;
  target: GoogleAuthReturnTarget | null;
  user: User | null;
  accessToken: string | null;
  errorMessage: string | null;
}

const REDIRECT_PENDING_KEY = 'cyber_rabbit_google_redirect_pending';
const REDIRECT_PENDING_TTL_MS = 15 * 60 * 1000;
const AUTH_FALLBACK_APP_NAME = 'cyber-rabbit-google-auth';
const MIN_MANUAL_POPUP_CLOSE_MS = 1200;

const UNRECOVERABLE_AUTH_ERROR_CODES = new Set([
  'auth/user-token-expired',
  'auth/user-disabled',
  'auth/invalid-user-token',
  'auth/user-not-found',
  'auth/token-revoked',
  'auth/requires-recent-login',
]);

export const EXPECTED_FIREBASE_AUTH_DOMAIN = firebaseConfig.authDomain;
export const EXPECTED_OAUTH_REDIRECT_URI = EXPECTED_FIREBASE_AUTH_DOMAIN
  ? `https://${EXPECTED_FIREBASE_AUTH_DOMAIN}/__/auth/handler`
  : null;

export type GoogleAuthStatus = 'checking' | 'signed-in' | 'signed-out';

export interface GoogleAuthStateSnapshot {
  status: GoogleAuthStatus;
  user: User | null;
  accessToken: string | null;
}

let cachedAuth: Auth | null = null;

// Flag to indicate if we are in the middle of an interactive sign-in flow.
let isSigningIn = false;
// True once auth.authStateReady() and initial redirect processing have completed.
let authSessionResolved = false;
// Cache the Drive OAuth access token strictly in memory only (never in localStorage or sessionStorage).
let cachedAccessToken: string | null = null;
let redirectPromise: Promise<GoogleRedirectOutcome> | null = null;
let lastRedirectError: string | null = null;
let lastRedirectSuccessNotice: string | null = null;
let lastAuthErrorRecord: GoogleAuthErrorRecord | null = null;
let lastSessionInvalidationError: string | null = null;
let pendingConvenienceDriveTab = false;
let visibilityRefreshInstalled = false;
const tokenListeners = new Set<(user: User | null, token: string | null) => void>();

function notifyTokenListeners(user: User | null, token: string | null): void {
  for (const listener of tokenListeners) {
    try {
      listener(user, token);
    } catch {
      // Ignore subscriber errors.
    }
  }
}

export function subscribeGoogleAuthToken(
  listener: (user: User | null, token: string | null) => void
): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

export function isUnrecoverableAuthError(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code;
  return typeof code === 'string' && UNRECOVERABLE_AUTH_ERROR_CODES.has(code);
}

export function getGoogleAuthSnapshot(): GoogleAuthStateSnapshot {
  const auth = cachedAuth;
  const user = auth?.currentUser ?? null;
  if (!authSessionResolved) {
    return {
      status: user ? 'signed-in' : 'checking',
      user,
      accessToken: cachedAccessToken,
    };
  }
  return {
    status: user ? 'signed-in' : 'signed-out',
    user,
    accessToken: cachedAccessToken,
  };
}

export function clearCachedAccessToken(): void {
  cachedAccessToken = null;
  notifyTokenListeners(getCurrentGoogleUser(), null);
}

export type GoogleAuthMode = 'desktop-bridge' | 'redirect' | 'popup';
export type GoogleAuthRuntime = 'capacitor-android' | 'desktop-bridge' | 'web-preview' | 'web';

export interface GoogleAuthDiagnostics {
  runtime: GoogleAuthRuntime;
  mode: GoogleAuthMode;
  configuredAuthDomain: string | null;
  runtimeAuthDomain: string | null;
  expectedRedirectUri: string | null;
  authDomainMatches: boolean;
  origin: string;
}

export interface GoogleAuthErrorRecord {
  stage: 'popup' | 'redirect' | 'redirect-result' | 'desktop-bridge' | 'init' | 'session-restore';
  code: string;
  message: string;
  customData?: unknown;
  elapsedMs?: number;
  runtime: GoogleAuthRuntime;
  authDomain: string | null;
  expectedRedirectUri: string | null;
  origin: string;
  timestamp: string;
}

export interface PopupAuthErrorClassification {
  isUserCancellation: boolean;
  code: string;
  message: string;
  customData?: unknown;
  reason: 'user-closed' | 'closed-too-fast' | 'error-metadata' | 'cancelled-request' | 'auth-error';
}

const GOOGLE_AUTH_POPUP_RESULT_MESSAGE = 'cyber_rabbit_google_auth_popup_result';
let popupMessageListenerInstalled = false;

export interface AuthWindowCloseTarget {
  closed?: boolean;
  opener?: unknown;
  close?: () => void;
}

export interface AuthWindowCloseOptions {
  /** Only close when targetWindow has an active opener (default: false). */
  requireOpener?: boolean;
  /** Optional delay (ms) before calling window.close() so pending callbacks/requests flush first. */
  delayMs?: number;
  /** Delay (ms) after window.close() to check whether the browser blocked auto-closing. */
  verifyDelayMs?: number;
  /** Invoked when window.close() throws or the browser refuses to close the window. */
  onBlocked?: () => void;
}

export function isEmbeddedInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isSameOriginAuthPopupWindow(
  win: (Pick<Window, 'opener' | 'location'> & { self?: unknown; top?: unknown }) | undefined = typeof window !== 'undefined' ? window : undefined
): boolean {
  if (!win) return false;
  try {
    if (win.self !== win.top) return false;
  } catch {
    return false;
  }
  try {
    const opener = win.opener as (Pick<Window, 'closed' | 'location'> | null | undefined);
    if (!opener || opener === (win as unknown) || opener.closed) return false;
    return opener.location.origin === win.location.origin;
  } catch {
    // Cross-origin opener throws SecurityError -> never treat as an internal auth popup.
    return false;
  }
}

export function tryCloseAuthWindow(
  targetWindow: AuthWindowCloseTarget | null | undefined = typeof window !== 'undefined' ? window : undefined,
  options: AuthWindowCloseOptions = {}
): boolean {
  if (!targetWindow) return false;
  try {
    if (targetWindow.closed) return true;
  } catch {
    return false;
  }

  if (options.requireOpener) {
    let hasOpener = false;
    try {
      hasOpener = Boolean(targetWindow.opener && targetWindow.opener !== targetWindow);
    } catch {
      hasOpener = false;
    }
    if (!hasOpener) return false;
  }

  const executeClose = (): boolean => {
    try {
      if (targetWindow.closed) return true;
      if (typeof targetWindow.close !== 'function') {
        options.onBlocked?.();
        return false;
      }
      targetWindow.close();
    } catch {
      options.onBlocked?.();
      return false;
    }

    if (options.onBlocked) {
      const verifyDelayMs = options.verifyDelayMs ?? 250;
      if (verifyDelayMs <= 0) {
        try {
          if (!targetWindow.closed) options.onBlocked();
        } catch {
          // Ignore cross-origin closed-state inspection errors.
        }
      } else {
        setTimeout(() => {
          try {
            if (!targetWindow.closed) {
              options.onBlocked?.();
            }
          } catch {
            // Ignore cross-origin closed-state inspection errors.
          }
        }, verifyDelayMs);
      }
    }

    try {
      return Boolean(targetWindow.closed);
    } catch {
      return true;
    }
  };

  if (options.delayMs && options.delayMs > 0) {
    setTimeout(() => {
      executeClose();
    }, options.delayMs);
    return true;
  }

  return executeClose();
}

function tryFocusWindow(win: Pick<Window, 'focus'> | null | undefined): void {
  if (!win || typeof win.focus !== 'function') return;
  try {
    win.focus();
  } catch {
    // Ignore focus restrictions in sandboxed or background tabs.
  }
}

function handoffPopupRedirectResultAndClose(accessToken: string, idToken: string | null): boolean {
  if (typeof window === 'undefined' || !isSameOriginAuthPopupWindow(window)) {
    return false;
  }
  try {
    const opener = window.opener as Window | null;
    if (!opener || opener.closed) return false;
    opener.postMessage(
      {
        type: GOOGLE_AUTH_POPUP_RESULT_MESSAGE,
        accessToken,
        idToken,
      },
      window.location.origin
    );
    tryFocusWindow(opener);
    // Close immediately after postMessage is queued; retry once if the browser defers closing during page load.
    const closedImmediately = tryCloseAuthWindow(window, { requireOpener: true });
    if (!closedImmediately) {
      tryCloseAuthWindow(window, { requireOpener: true, delayMs: 120 });
    }
    return true;
  } catch {
    return false;
  }
}

function installPopupAuthMessageListener(): void {
  if (typeof window === 'undefined' || popupMessageListenerInstalled) return;
  popupMessageListenerInstalled = true;
  window.addEventListener('message', (event: MessageEvent) => {
    try {
      if (event.origin !== window.location.origin) return;
      if (!event.source || event.source === window) return;
      const payload = event.data as {
        type?: unknown;
        accessToken?: unknown;
        idToken?: unknown;
      } | null;
      if (!payload || payload.type !== GOOGLE_AUTH_POPUP_RESULT_MESSAGE) return;
      if (typeof payload.accessToken !== 'string' || !payload.accessToken) return;

      const accessToken = payload.accessToken;
      const idToken = typeof payload.idToken === 'string' && payload.idToken ? payload.idToken : null;
      const popupSource = event.source as AuthWindowCloseTarget;

      void (async () => {
        const auth = getFirebaseAuth();
        if (auth && !auth.currentUser) {
          try {
            await signInWithCredential(auth, GoogleAuthProvider.credential(idToken, accessToken));
          } catch {
            // Keep existing Firebase auth state if credential exchange is redundant.
          }
        }
        cachedAccessToken = accessToken;
        notifyTokenListeners(getCurrentGoogleUser(), cachedAccessToken);
        tryFocusWindow(window);
        // Ensure the callback popup closes cleanly once the parent window has absorbed the auth state.
        tryCloseAuthWindow(popupSource, { delayMs: 50 });
      })();
    } catch {
      // Ignore malformed cross-window messages.
    }
  });
}

export function isCapacitorNativeAndroid(): boolean {
  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      return true;
    }
  } catch {
    // Fallback to global runtime inspection outside native Capacitor runtime.
  }
  if (typeof window === 'undefined') return false;
  const winCap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  }).Capacitor;
  if (winCap?.isNativePlatform?.() && winCap?.getPlatform?.() === 'android') {
    return true;
  }
  const docPlatform =
    typeof document !== 'undefined' ? document.documentElement?.dataset?.platform : undefined;
  return docPlatform === 'android';
}

export function getGoogleAuthRuntime(): GoogleAuthRuntime {
  if (typeof window !== 'undefined' && window.cyberRabbitGoogle) {
    return 'desktop-bridge';
  }
  if (isCapacitorNativeAndroid()) {
    return 'capacitor-android';
  }
  if (isEmbeddedInIframe()) {
    return 'web-preview';
  }
  return 'web';
}

export function shouldUseRedirectAuth(): boolean {
  return getGoogleAuthRuntime() === 'capacitor-android';
}

export function getGoogleAuthMode(): GoogleAuthMode {
  const runtime = getGoogleAuthRuntime();
  if (runtime === 'desktop-bridge') return 'desktop-bridge';
  if (runtime === 'capacitor-android') return 'redirect';
  return 'popup';
}

export function getGoogleAuthDiagnostics(): GoogleAuthDiagnostics {
  const runtime = getGoogleAuthRuntime();
  const mode = getGoogleAuthMode();
  const configuredAuthDomain = EXPECTED_FIREBASE_AUTH_DOMAIN || null;
  const runtimeAuthDomain = cachedAuth?.config?.authDomain ?? configuredAuthDomain;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return {
    runtime,
    mode,
    configuredAuthDomain,
    runtimeAuthDomain,
    expectedRedirectUri: EXPECTED_OAUTH_REDIRECT_URI,
    authDomainMatches: Boolean(configuredAuthDomain && runtimeAuthDomain === configuredAuthDomain),
    origin,
  };
}

export function getLastGoogleAuthError(): GoogleAuthErrorRecord | null {
  return lastAuthErrorRecord;
}

export function classifyPopupAuthError(
  error: unknown,
  elapsedMs: number
): PopupAuthErrorClassification {
  const errObj = error as { code?: unknown; message?: unknown; customData?: unknown } | null;
  const code = typeof errObj?.code === 'string' && errObj.code ? errObj.code : 'unknown';
  const message =
    typeof errObj?.message === 'string' && errObj.message
      ? errObj.message
      : error instanceof Error
      ? error.message
      : String(error || 'Unknown Google auth error');
  const customData = errObj?.customData;
  const hasErrorCustomData = Boolean(
    customData &&
      typeof customData === 'object' &&
      Object.keys(customData as Record<string, unknown>).some((key) => {
        const val = (customData as Record<string, unknown>)[key];
        return val !== undefined && val !== null && val !== '';
      })
  );

  if (code === 'auth/cancelled-popup-request') {
    return {
      isUserCancellation: false,
      code,
      message,
      customData,
      reason: 'cancelled-request',
    };
  }

  if (code === 'auth/popup-closed-by-user') {
    if (hasErrorCustomData) {
      return {
        isUserCancellation: false,
        code,
        message,
        customData,
        reason: 'error-metadata',
      };
    }
    if (elapsedMs >= 0 && elapsedMs < MIN_MANUAL_POPUP_CLOSE_MS) {
      return {
        isUserCancellation: false,
        code,
        message,
        customData,
        reason: 'closed-too-fast',
      };
    }
    return {
      isUserCancellation: true,
      code,
      message,
      customData,
      reason: 'user-closed',
    };
  }

  return {
    isUserCancellation: false,
    code,
    message,
    customData,
    reason: 'auth-error',
  };
}

function recordGoogleAuthError(
  stage: GoogleAuthErrorRecord['stage'],
  error: unknown,
  elapsedMs?: number
): GoogleAuthErrorRecord {
  const diagnostics = getGoogleAuthDiagnostics();
  const errObj = error as { code?: unknown; message?: unknown; customData?: unknown } | null;
  const record: GoogleAuthErrorRecord = {
    stage,
    code: typeof errObj?.code === 'string' && errObj.code ? errObj.code : 'unknown',
    message:
      typeof errObj?.message === 'string' && errObj.message
        ? errObj.message
        : error instanceof Error
        ? error.message
        : String(error || 'Unknown Google auth error'),
    customData: errObj?.customData,
    elapsedMs,
    runtime: diagnostics.runtime,
    authDomain: diagnostics.runtimeAuthDomain,
    expectedRedirectUri: diagnostics.expectedRedirectUri,
    origin: diagnostics.origin,
    timestamp: new Date().toISOString(),
  };
  lastAuthErrorRecord = record;
  console.error('[GoogleAuth] 인증 오류 기록:', record, error);
  return record;
}

function formatGoogleAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code;
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  if (code === 'auth/unauthorized-domain') {
    return `현재 앱 주소(${host})가 Firebase(${EXPECTED_FIREBASE_AUTH_DOMAIN})의 Google 로그인 허용 도메인에 등록되어 있지 않습니다. [auth/unauthorized-domain]`;
  }
  if (code === 'auth/network-request-failed') {
    return 'Google 인증 서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요. [auth/network-request-failed]';
  }
  if (code === 'auth/popup-blocked') {
    return '브라우저가 Google 로그인 팝업을 차단했습니다. 이 사이트의 팝업을 허용한 뒤 다시 시도해 주세요. [auth/popup-blocked]';
  }
  if (code === 'auth/cancelled-popup-request') {
    return '이미 열려 있던 Google 로그인 팝업 요청과 충돌했습니다. 기존 인증 창을 모두 닫은 뒤 다시 시도해 주세요. [auth/cancelled-popup-request]';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Google 로그인 팝업이 인증 오류로 인해 예기치 않게 닫혔습니다. 브라우저 팝업/쿠키 설정과 Firebase 허용 도메인을 확인해 주세요. [auth/popup-closed-by-user]';
  }
  if (code === 'auth/user-cancelled') {
    return 'Google 계정을 선택하지 않고 돌아왔습니다. 다시 연결 버튼을 눌러 진행해 주세요. [auth/user-cancelled]';
  }
  if (code === 'auth/operation-not-supported-in-this-environment' || code === 'auth/web-storage-unsupported') {
    return `현재 브라우저 환경에서는 Google 로그인 인증 저장소가 제한되어 있어요. 팝업 및 쿠키 설정을 확인한 뒤 다시 시도해 주세요. [${code}]`;
  }
  if (code === 'auth/internal-error') {
    return `Google 인증 처리 중 내부 오류가 발생했습니다. 브라우저 쿠키 차단 설정 또는 Firebase authDomain(${EXPECTED_FIREBASE_AUTH_DOMAIN}) 구성을 확인해 주세요. [auth/internal-error]`;
  }
  const baseMessage = error instanceof Error ? error.message : 'Google 로그인에 실패했습니다.';
  return code && !baseMessage.includes(code) ? `${baseMessage} [${code}]` : baseMessage;
}

function readAndClearPendingRedirect(): { target: GoogleAuthReturnTarget; startedAt: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(REDIRECT_PENDING_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
    const parsed = JSON.parse(raw) as { target?: unknown; startedAt?: unknown };
    const startedAt = typeof parsed?.startedAt === 'number' ? parsed.startedAt : 0;
    if (!startedAt || Date.now() - startedAt > REDIRECT_PENDING_TTL_MS) {
      return null;
    }
    const target: GoogleAuthReturnTarget = parsed?.target === 'convenience' ? 'convenience' : 'settings';
    return { target, startedAt };
  } catch {
    return null;
  }
}

function savePendingRedirect(target: GoogleAuthReturnTarget): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      REDIRECT_PENDING_KEY,
      JSON.stringify({ target, startedAt: Date.now() })
    );
  } catch {
    // Ignore storage quota / security restrictions.
  }
}

function clearPendingRedirect(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
  } catch {
    // Ignore storage restrictions.
  }
}

function getFirebaseAuth(): Auth | null {
  if (cachedAuth) return cachedAuth;
  try {
    let app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    if (EXPECTED_FIREBASE_AUTH_DOMAIN && app.options.authDomain !== EXPECTED_FIREBASE_AUTH_DOMAIN) {
      console.error('[GoogleAuth] Firebase authDomain 불일치 감지:', {
        actual: app.options.authDomain,
        expected: EXPECTED_FIREBASE_AUTH_DOMAIN,
        expectedRedirectUri: EXPECTED_OAUTH_REDIRECT_URI,
      });
      const existingFallback = getApps().find((candidate) => candidate.name === AUTH_FALLBACK_APP_NAME);
      app = existingFallback ?? initializeApp(firebaseConfig, AUTH_FALLBACK_APP_NAME);
    }

    let auth: Auth;
    try {
      // Explicitly enable persistent storage (IndexedDB -> LocalStorage fallback) for both Web Preview & Capacitor Android.
      auth = initializeAuth(app, {
        persistence: [indexedDBLocalPersistence, browserLocalPersistence],
        popupRedirectResolver: browserPopupRedirectResolver,
      });
    } catch {
      auth = getAuth(app);
      void setPersistence(auth, indexedDBLocalPersistence).catch(() =>
        setPersistence(auth, browserLocalPersistence).catch(() => {})
      );
    }

    if (EXPECTED_FIREBASE_AUTH_DOMAIN && auth.config.authDomain !== EXPECTED_FIREBASE_AUTH_DOMAIN) {
      console.error('[GoogleAuth] Auth runtime authDomain 불일치 감지:', {
        actual: auth.config.authDomain,
        expected: EXPECTED_FIREBASE_AUTH_DOMAIN,
      });
    }
    cachedAuth = auth;
    return cachedAuth;
  } catch (error) {
    recordGoogleAuthError('init', error);
    return null;
  }
}

export function buildGoogleProviderParameters(options: {
  loginHint?: string | null;
  forceSelectAccount?: boolean;
} = {}): Record<string, string> {
  const params: Record<string, string> = {};
  const trimmedHint = typeof options.loginHint === 'string' ? options.loginHint.trim() : '';
  if (trimmedHint) {
    params.login_hint = trimmedHint;
  }
  // Only force Google's account chooser when no valid session hint is present or explicitly requested.
  if (options.forceSelectAccount || !trimmedHint) {
    params.prompt = 'select_account';
  }
  return params;
}

function getGoogleProvider(options: {
  loginHint?: string | null;
  forceSelectAccount?: boolean;
} = {}): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  const customParams = buildGoogleProviderParameters(options);
  if (Object.keys(customParams).length > 0) {
    provider.setCustomParameters(customParams);
  }
  return provider;
}

async function verifyAndRefreshFirebaseSession(
  auth: Auth,
  user: User,
  forceRefresh = false
): Promise<{ valid: boolean; errorMessage: string | null }> {
  try {
    // Uses Firebase Auth's built-in automatic token refresh backed by its persistent refresh token.
    await user.getIdToken(forceRefresh);
    return { valid: true, errorMessage: null };
  } catch (error: unknown) {
    const code = (error as { code?: string })?.code;
    if (isUnrecoverableAuthError(error)) {
      recordGoogleAuthError('session-restore', error);
      cachedAccessToken = null;
      await auth.signOut().catch(() => {});
      const message = `저장된 Google 로그인 세션이 만료되었거나 무효화되었습니다. 안전하게 다시 로그인해 주세요. [${code}]`;
      lastSessionInvalidationError = message;
      notifyTokenListeners(null, null);
      return { valid: false, errorMessage: message };
    }
    // Temporary offline/network errors must not wipe an otherwise valid persisted login session.
    console.warn('[GoogleAuth] 일시적 네트워크 지연으로 토큰 갱신 보류(기존 세션 유지):', code || error);
    return { valid: true, errorMessage: null };
  }
}

function installVisibilityTokenRefreshListener(): void {
  if (typeof document === 'undefined' || visibilityRefreshInstalled) return;
  visibilityRefreshInstalled = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const auth = cachedAuth;
    if (!auth?.currentUser || isSigningIn) return;
    void verifyAndRefreshFirebaseSession(auth, auth.currentUser, false);
  });
}

export function consumeConvenienceDriveRedirectFlag(): boolean {
  const active = pendingConvenienceDriveTab;
  pendingConvenienceDriveTab = false;
  return active;
}

export function consumeRedirectFeedback(): { error: string | null; successNotice: string | null } {
  const feedback = {
    error: lastRedirectError,
    successNotice: lastRedirectSuccessNotice,
  };
  lastRedirectError = null;
  lastRedirectSuccessNotice = null;
  return feedback;
}

const REDIRECT_QUERY_PARAM = 'google_auth_redirect';

function stripLegacyRedirectQueryParam(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(REDIRECT_QUERY_PARAM)) return;
    url.searchParams.delete(REDIRECT_QUERY_PARAM);
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore history API restrictions.
  }
}

export const ensureRedirectProcessed = async (): Promise<GoogleRedirectOutcome> => {
  if (redirectPromise) return redirectPromise;

  redirectPromise = (async () => {
    stripLegacyRedirectQueryParam();
    const pending = readAndClearPendingRedirect();
    if (pending?.target === 'convenience') {
      pendingConvenienceDriveTab = true;
    }

    const auth = getFirebaseAuth();
    if (!auth) {
      authSessionResolved = true;
      const errorMessage = pending ? 'Firebase 인증 설정을 초기화하지 못했습니다.' : null;
      if (errorMessage) lastRedirectError = errorMessage;
      return {
        handled: Boolean(pending),
        target: pending?.target ?? null,
        user: null,
        accessToken: null,
        errorMessage,
      };
    }

    try {
      // Wait for Firebase persistent storage (IndexedDB / LocalStorage) to finish hydrating currentUser first.
      if (typeof auth.authStateReady === 'function') {
        await auth.authStateReady();
      }

      const result = await getRedirectResult(auth);
      if (result?.user) {
        const credential = GoogleAuthProvider.credentialFromResult(result);
        authSessionResolved = true;
        if (credential?.accessToken) {
          cachedAccessToken = credential.accessToken;
          notifyTokenListeners(result.user, cachedAccessToken);
          const accountLabel = result.user.email || result.user.displayName || '계정 연결됨';
          lastRedirectSuccessNotice = `Google Drive 연동 완료 (${accountLabel})`;
          handoffPopupRedirectResultAndClose(cachedAccessToken, credential.idToken ?? null);
          return {
            handled: true,
            target: pending?.target ?? null,
            user: result.user,
            accessToken: cachedAccessToken,
            errorMessage: null,
          };
        }

        const errorMessage = 'Google 인증에서 드라이브 액세스 토큰을 가져오지 못했습니다. 다시 로그인해 주세요.';
        lastRedirectError = errorMessage;
        return {
          handled: true,
          target: pending?.target ?? null,
          user: result.user,
          accessToken: null,
          errorMessage,
        };
      }

      // Restore and verify any persisted Firebase Auth user across app restarts without forcing re-login.
      if (auth.currentUser) {
        const verified = await verifyAndRefreshFirebaseSession(auth, auth.currentUser, false);
        if (!verified.valid) {
          authSessionResolved = true;
          return {
            handled: Boolean(pending),
            target: pending?.target ?? null,
            user: null,
            accessToken: null,
            errorMessage: verified.errorMessage,
          };
        }
      }

      authSessionResolved = true;

      if (pending) {
        const errorMessage =
          'Google 계정 선택 페이지에서 돌아왔지만 브라우저의 서드파티 쿠키/저장소 차단 설정으로 인증 결과를 읽지 못했습니다. 브라우저에서 서드파티 쿠키를 허용한 뒤 다시 시도해 주세요.';
        recordGoogleAuthError('redirect-result', new Error(errorMessage));
        lastRedirectError = errorMessage;
        return {
          handled: true,
          target: pending.target,
          user: auth.currentUser,
          accessToken: cachedAccessToken,
          errorMessage,
        };
      }

      return {
        handled: false,
        target: null,
        user: auth.currentUser,
        accessToken: cachedAccessToken,
        errorMessage: null,
      };
    } catch (error: unknown) {
      authSessionResolved = true;
      recordGoogleAuthError('redirect-result', error);
      const errorMessage = formatGoogleAuthError(error);
      lastRedirectError = errorMessage;
      return {
        handled: true,
        target: pending?.target ?? null,
        user: auth.currentUser,
        accessToken: cachedAccessToken,
        errorMessage,
      };
    }
  })();

  return redirectPromise;
};

export const initAuth = (
  onAuthSuccess?: (user: User, token: string | null) => void,
  onAuthFailure?: (reason?: string | null) => void,
  onRedirectError?: (message: string) => void
): (() => void) => {
  installPopupAuthMessageListener();
  installVisibilityTokenRefreshListener();
  const auth = getFirebaseAuth();
  if (!auth) {
    authSessionResolved = true;
    if (onAuthFailure) onAuthFailure();
    return () => {};
  }

  let active = true;
  let lastNotifiedKey: string | null = null;
  let reportedError = false;

  const notifySignedInOnce = (user: User, token: string | null) => {
    const key = `${user.uid}:${token ?? '__session_only__'}`;
    if (lastNotifiedKey === key) return;
    lastNotifiedKey = key;
    if (onAuthSuccess) onAuthSuccess(user, token);
  };

  const notifySignedOutOnce = (reason?: string | null) => {
    if (lastNotifiedKey === '__signed_out__' && !reason) return;
    lastNotifiedKey = '__signed_out__';
    if (onAuthFailure) onAuthFailure(reason);
  };

  const unsubscribeToken = subscribeGoogleAuthToken((user, token) => {
    if (!active) return;
    if (user) {
      notifySignedInOnce(user, token);
    } else if (authSessionResolved) {
      const reason = lastSessionInvalidationError;
      lastSessionInvalidationError = null;
      notifySignedOutOnce(reason);
    }
  });

  if (auth.currentUser) {
    notifySignedInOnce(auth.currentUser, cachedAccessToken);
  }

  void ensureRedirectProcessed().then((outcome) => {
    if (!active) return;
    if (!reportedError) {
      const errorToReport = lastRedirectError || outcome.errorMessage;
      if (errorToReport && onRedirectError) {
        reportedError = true;
        lastRedirectError = null;
        onRedirectError(errorToReport);
      }
    }
    const resolvedUser = outcome.user ?? auth.currentUser;
    if (resolvedUser) {
      notifySignedInOnce(resolvedUser, cachedAccessToken);
    } else if (!isSigningIn) {
      const reason = lastSessionInvalidationError;
      lastSessionInvalidationError = null;
      notifySignedOutOnce(reason);
    }
  });

  try {
    // onIdTokenChanged responds to sign-in, sign-out, AND Firebase automatic background ID token refresh.
    const unsubscribeAuth = onIdTokenChanged(auth, async (user: User | null) => {
      await ensureRedirectProcessed();
      if (!active) return;
      if (user) {
        notifySignedInOnce(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        const reason = lastSessionInvalidationError;
        lastSessionInvalidationError = null;
        notifySignedOutOnce(reason);
      }
    });
    return () => {
      active = false;
      unsubscribeToken();
      unsubscribeAuth();
    };
  } catch (error) {
    console.error('onIdTokenChanged error:', error);
    if (onAuthFailure) onAuthFailure();
    return () => {
      active = false;
      unsubscribeToken();
    };
  }
};

export const googleSignIn = async (
  returnTarget: GoogleAuthReturnTarget = 'settings',
  options: { forceSelectAccount?: boolean } = {}
): Promise<{ user: User | null; accessToken: string } | { redirected: true } | null> => {
  const auth = getFirebaseAuth();
  const mode = getGoogleAuthMode();
  lastAuthErrorRecord = null;
  lastSessionInvalidationError = null;

  try {
    isSigningIn = true;

    if (mode === 'desktop-bridge' && window.cyberRabbitGoogle) {
      const browserCredential = await window.cyberRabbitGoogle.signIn();
      if (!browserCredential) return null;
      let signedInUser: User | null = null;
      if (auth) {
        const credentialResult = await signInWithCredential(
          auth,
          GoogleAuthProvider.credential(browserCredential.idToken, browserCredential.accessToken)
        );
        signedInUser = credentialResult.user;
      }
      cachedAccessToken = browserCredential.accessToken;
      authSessionResolved = true;
      const user = signedInUser ?? getCurrentGoogleUser();
      notifyTokenListeners(user, cachedAccessToken);
      return { user, accessToken: cachedAccessToken };
    }

    if (!auth) {
      throw new Error('Firebase 인증 설정을 초기화하지 못했습니다.');
    }

    const existingUser = auth.currentUser;
    const provider = getGoogleProvider({
      loginHint: existingUser?.email ?? null,
      forceSelectAccount: options.forceSelectAccount ?? !existingUser,
    });

    if (mode === 'redirect') {
      // Capacitor native Android runtime keeps the in-app redirect flow.
      savePendingRedirect(returnTarget);
      if (existingUser && !options.forceSelectAccount) {
        await reauthenticateWithRedirect(existingUser, provider);
      } else {
        await signInWithRedirect(auth, provider);
      }
      return { redirected: true };
    }

    // Web & Web Preview always use Firebase Web SDK popup sign-in.
    const popupStartedAt = Date.now();
    try {
      let result;
      if (existingUser && !options.forceSelectAccount) {
        try {
          result = await reauthenticateWithPopup(existingUser, provider);
        } catch (reauthErr: unknown) {
          const reauthCode = (reauthErr as { code?: string })?.code;
          if (reauthCode === 'auth/user-mismatch') {
            result = await signInWithPopup(auth, getGoogleProvider({ forceSelectAccount: true }));
          } else {
            throw reauthErr;
          }
        }
      } else {
        result = await signInWithPopup(auth, provider);
      }

      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error('Google 인증에서 드라이브 액세스 토큰을 가져오지 못했습니다. 다시 로그인해 주세요.');
      }
      cachedAccessToken = credential.accessToken;
      authSessionResolved = true;
      notifyTokenListeners(result.user, cachedAccessToken);
      if (typeof window !== 'undefined') {
        tryFocusWindow(window);
      }
      return { user: result.user, accessToken: cachedAccessToken };
    } catch (popupError: unknown) {
      const elapsedMs = Date.now() - popupStartedAt;
      const classification = classifyPopupAuthError(popupError, elapsedMs);
      recordGoogleAuthError('popup', popupError, elapsedMs);
      if (classification.isUserCancellation) {
        return null;
      }
      throw popupError;
    }
  } catch (error: unknown) {
    clearPendingRedirect();
    if (!lastAuthErrorRecord) {
      recordGoogleAuthError(
        mode === 'desktop-bridge' ? 'desktop-bridge' : mode === 'redirect' ? 'redirect' : 'popup',
        error
      );
    }
    throw new Error(formatGoogleAuthError(error));
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const getCurrentGoogleUser = (): User | null => {
  const auth = getFirebaseAuth();
  return auth?.currentUser ?? null;
};

export const logout = async (): Promise<void> => {
  const auth = getFirebaseAuth();
  if (auth) {
    await auth.signOut().catch(() => {});
  }
  cachedAccessToken = null;
  authSessionResolved = true;
  lastSessionInvalidationError = null;
  lastRedirectError = null;
  lastRedirectSuccessNotice = null;
  pendingConvenienceDriveTab = false;
  notifyTokenListeners(null, null);
};

