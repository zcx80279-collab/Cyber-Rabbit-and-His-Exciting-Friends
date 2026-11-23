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
import {
  SocialLogin,
  type GoogleLoginResponseOnline,
} from '@capgo/capacitor-social-login';
import firebaseConfig from '../../firebase-applet-config.json';
import capacitorConfig from '../../capacitor.config.json';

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
// Stores ONLY non-sensitive account/platform metadata (never passwords, access tokens, or refresh tokens).
const PERSISTED_SESSION_META_KEY = 'cyber_rabbit_google_session_meta_v1';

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

export const GOOGLE_DRIVE_CLIENT_ID = firebaseConfig.oAuthClientId;

export function logGoogleAuthAndroidWebViewConsoleDiagnostics(): void {
  if (typeof console === 'undefined') return;
  const runtime = getGoogleAuthRuntime();
  const isAndroidWebView = isCapacitorNativeAndroid() || runtime === 'capacitor-android';
  
  const clientId = GOOGLE_DRIVE_CLIENT_ID;
  const expectedClientId = '374362719845-le9gf9ru26vf1akii03559fm359atmlm.apps.googleusercontent.com';
  const computedRedirectUri = EXPECTED_OAUTH_REDIRECT_URI;
  const expectedRedirectUri = 'https://gen-lang-client-0476966009.firebaseapp.com/__/auth/handler';
  const authDomain = firebaseConfig.authDomain;

  const analysis = analyzeGoogleOAuthRedirectAndWebView({
    capacitorConfig,
    runtimeOrigin: typeof window !== 'undefined' ? window.location.origin : null,
    mode: getGoogleAuthMode(),
  });

  const groupLabel = '[CyberRabbitOS] Google Drive OAuth Android WebView Diagnostics';
  if (typeof console.groupCollapsed === 'function') {
    console.groupCollapsed(groupLabel);
  } else {
    console.log(`=== ${groupLabel} ===`);
  }

  console.log('Runtime Environment:', {
    runtime,
    platform: getGoogleAuthPlatform(runtime),
    mode: getGoogleAuthMode(),
    isAndroidWebView,
    origin: typeof window !== 'undefined' ? window.location.origin : '',
  });

  console.log('OAuth Client ID Comparison:', {
    GOOGLE_DRIVE_CLIENT_ID: clientId,
    expected_GCP_Client_ID: expectedClientId,
    matches: clientId === expectedClientId,
  });

  console.log('Redirect URI Comparison:', {
    computed_Redirect_URI: computedRedirectUri,
    expected_GCP_Redirect_URI: expectedRedirectUri,
    matches: computedRedirectUri === expectedRedirectUri,
    formatValid: analysis.redirectUriFormatValid,
  });

  console.log('WebView Domain & Navigation Recognition:', {
    authDomain,
    authDomainMatches: analysis.authDomainMatches,
    webViewOrigin: analysis.webViewRecognition.webviewOrigin,
    isHttpOrHttpsOrigin: analysis.webViewRecognition.isHttpOrHttpsOrigin,
    redirectDomainInAllowNavigation: analysis.webViewRecognition.redirectDomainInAllowNavigation,
    requiredGoogleDomainsMissing: analysis.webViewRecognition.requiredGoogleDomainsMissing,
    userAgentStripsWvToken: analysis.webViewRecognition.userAgentStripsWvToken,
    isRecognizableInAndroidWebView: analysis.webViewRecognition.isRecognizableInAndroidWebView,
  });

  if (analysis.errors.length > 0) {
    console.error('[CyberRabbitOS] OAuth Configuration Errors:', analysis.errors);
  }
  if (analysis.warnings.length > 0) {
    console.warn('[CyberRabbitOS] OAuth Configuration Warnings:', analysis.warnings);
  }

  if (typeof console.groupEnd === 'function') {
    console.groupEnd();
  }
}

export const runGoogleAuthDiagnostics = logGoogleAuthAndroidWebViewConsoleDiagnostics;

if (typeof window !== 'undefined') {
  (window as unknown as { cyberRabbitAuthDiagnostics?: { run: typeof logGoogleAuthAndroidWebViewConsoleDiagnostics } }).cyberRabbitAuthDiagnostics = {
    run: logGoogleAuthAndroidWebViewConsoleDiagnostics,
  };
  if (isCapacitorNativeAndroid()) {
    try {
      logGoogleAuthAndroidWebViewConsoleDiagnostics();
    } catch {
      // Ignore diagnostic logging failures on cold start.
    }
  }
}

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
let nativeAndroidGoogleInitPromise: Promise<void> | null = null;
// Set when Drive API returns 403 insufficient scopes so the very next sign-in re-opens Google's Drive consent checkboxes.
let needsDriveConsentPrompt = false;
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

export function markDrivePermissionDenied(): void {
  needsDriveConsentPrompt = true;
}

export function clearDrivePermissionDenied(): void {
  needsDriveConsentPrompt = false;
}

export function isDrivePermissionRetryPending(): boolean {
  return needsDriveConsentPrompt;
}

export type GoogleAuthMode = 'desktop-bridge' | 'android-native' | 'redirect' | 'popup';
export type GoogleAuthRuntime = 'capacitor-android' | 'desktop-bridge' | 'web-preview' | 'web';
export type GoogleAuthPlatform = 'web' | 'mobile-android' | 'desktop-electron';

export interface PersistedGoogleSessionMeta {
  platform: GoogleAuthPlatform;
  uid: string;
  email: string | null;
  displayName: string | null;
  updatedAt: number;
}

export interface WebGoogleSignInOptions {
  platform: 'web';
  scopes: readonly string[];
  customParameters: Record<string, string>;
  persistenceOrder: readonly ['indexeddb', 'local'];
  usePopupRedirectResolver: true;
}

export interface MobileAndroidGoogleSignInOptions {
  platform: 'mobile-android';
  webClientId: string;
  mode: 'online';
  scopes: string[];
  style: 'standard' | 'bottom';
  filterByAuthorizedAccounts: boolean;
  autoSelectEnabled: boolean;
  forcePrompt: boolean;
  persistenceOrder: readonly ['local', 'indexeddb'];
  usePopupRedirectResolver: false;
}

export interface DesktopGoogleSignInOptions {
  platform: 'desktop-electron';
  scopes: readonly string[];
  persistenceOrder: readonly ['local', 'indexeddb'];
  usePopupRedirectResolver: false;
}

export type PlatformGoogleSignInOptions =
  | WebGoogleSignInOptions
  | MobileAndroidGoogleSignInOptions
  | DesktopGoogleSignInOptions;

export interface GoogleAuthDiagnostics {
  runtime: GoogleAuthRuntime;
  platform: GoogleAuthPlatform;
  mode: GoogleAuthMode;
  configuredAuthDomain: string | null;
  runtimeAuthDomain: string | null;
  expectedRedirectUri: string | null;
  authDomainMatches: boolean;
  origin: string;
}

export interface GoogleAuthErrorRecord {
  stage:
    | 'popup'
    | 'redirect'
    | 'redirect-result'
    | 'desktop-bridge'
    | 'android-native'
    | 'init'
    | 'session-restore';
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

export function getGoogleAuthPlatform(
  runtime: GoogleAuthRuntime = getGoogleAuthRuntime()
): GoogleAuthPlatform {
  if (runtime === 'capacitor-android') return 'mobile-android';
  if (runtime === 'desktop-bridge') return 'desktop-electron';
  return 'web';
}

export function shouldUseRedirectAuth(): boolean {
  return false;
}

export function getGoogleAuthMode(): GoogleAuthMode {
  const runtime = getGoogleAuthRuntime();
  if (runtime === 'desktop-bridge') return 'desktop-bridge';
  if (runtime === 'capacitor-android') return 'android-native';
  return 'popup';
}

export function buildPlatformGoogleSignInOptions(params: {
  platform?: GoogleAuthPlatform;
  loginHint?: string | null;
  forceSelectAccount?: boolean;
  forceConsent?: boolean;
  preferSilentAuthorizedAccount?: boolean;
  webClientId?: string;
} = {}): PlatformGoogleSignInOptions {
  const platform = params.platform ?? getGoogleAuthPlatform();
  const forceConsent = Boolean(params.forceConsent);

  if (platform === 'mobile-android') {
    const preferSilent = Boolean(
      params.preferSilentAuthorizedAccount && !params.forceSelectAccount && !forceConsent
    );
    return {
      platform: 'mobile-android',
      webClientId: params.webClientId ?? firebaseConfig.oAuthClientId ?? '',
      mode: 'online',
      scopes: [...GOOGLE_DRIVE_SCOPES],
      style: preferSilent ? 'bottom' : 'standard',
      filterByAuthorizedAccounts: preferSilent,
      autoSelectEnabled: preferSilent,
      forcePrompt: Boolean(params.forceSelectAccount || forceConsent),
      persistenceOrder: ['local', 'indexeddb'] as const,
      usePopupRedirectResolver: false,
    };
  }

  if (platform === 'desktop-electron') {
    return {
      platform: 'desktop-electron',
      scopes: [...GOOGLE_DRIVE_SCOPES],
      persistenceOrder: ['local', 'indexeddb'] as const,
      usePopupRedirectResolver: false,
    };
  }

  return {
    platform: 'web',
    scopes: [...GOOGLE_DRIVE_SCOPES],
    customParameters: buildGoogleProviderParameters({
      loginHint: params.loginHint,
      forceSelectAccount: params.forceSelectAccount,
      forceConsent,
    }),
    persistenceOrder: ['indexeddb', 'local'] as const,
    usePopupRedirectResolver: true,
  };
}

export function readPersistedSessionMeta(
  expectedPlatform: GoogleAuthPlatform = getGoogleAuthPlatform()
): PersistedGoogleSessionMeta | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PERSISTED_SESSION_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedGoogleSessionMeta> | null;
    if (!parsed || typeof parsed.uid !== 'string' || !parsed.uid) return null;
    if (parsed.platform !== expectedPlatform) return null;
    return {
      platform: parsed.platform,
      uid: parsed.uid,
      email: typeof parsed.email === 'string' ? parsed.email : null,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : null,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function writePersistedSessionMeta(user: User | null): void {
  if (typeof window === 'undefined' || !user?.uid) return;
  try {
    const meta: PersistedGoogleSessionMeta = {
      platform: getGoogleAuthPlatform(),
      uid: user.uid,
      email: user.email ?? null,
      displayName: user.displayName ?? null,
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(PERSISTED_SESSION_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota or privacy restrictions.
  }
}

function clearPersistedSessionMeta(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PERSISTED_SESSION_META_KEY);
  } catch {
    // Ignore storage restrictions.
  }
}

export function getGoogleAuthDiagnostics(): GoogleAuthDiagnostics {
  const runtime = getGoogleAuthRuntime();
  const platform = getGoogleAuthPlatform(runtime);
  const mode = getGoogleAuthMode();
  const configuredAuthDomain = EXPECTED_FIREBASE_AUTH_DOMAIN || null;
  const runtimeAuthDomain = cachedAuth?.config?.authDomain ?? configuredAuthDomain;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return {
    runtime,
    platform,
    mode,
    configuredAuthDomain,
    runtimeAuthDomain,
    expectedRedirectUri: EXPECTED_OAUTH_REDIRECT_URI,
    authDomainMatches: Boolean(configuredAuthDomain && runtimeAuthDomain === configuredAuthDomain),
    origin,
  };
}

export interface CapacitorWebViewAuthConfig {
  appId?: string;
  server?: {
    androidScheme?: string;
    hostname?: string;
    url?: string;
    allowNavigation?: readonly string[];
  };
  android?: {
    overrideUserAgent?: string;
    appendUserAgent?: string;
  };
}

export interface RedirectUriMatchDetail {
  registeredUri: string;
  exactMatch: boolean;
  diffReasons: string[];
}

export interface WebViewDomainRecognitionResult {
  webviewOrigin: string | null;
  androidScheme: string | null;
  isHttpOrHttpsOrigin: boolean;
  redirectDomain: string | null;
  redirectScheme: string | null;
  redirectDomainInAllowNavigation: boolean;
  requiredGoogleDomainsMissing: string[];
  userAgentStripsWvToken: boolean;
  isRecognizableInAndroidWebView: boolean;
  reasons: string[];
}

export interface GoogleOAuthRedirectAndWebViewAnalysis {
  configuredAuthDomain: string | null;
  runtimeAuthDomain: string | null;
  authDomainMatches: boolean;
  oauthClientId: string | null;
  expectedRedirectUri: string | null;
  runtimeMode: GoogleAuthMode;
  usesWebRedirectUriInCurrentMode: boolean;
  redirectUriFormatValid: boolean;
  gcpRegisteredUrisProvided: boolean;
  exactRedirectUriMatch: boolean | null;
  matchedRegisteredUri: string | null;
  uriComparisons: RedirectUriMatchDetail[];
  webViewRecognition: WebViewDomainRecognitionResult;
  warnings: string[];
  errors: string[];
}

export interface FirebaseAuthHandlerProbeResult {
  url: string | null;
  reachable: boolean;
  status: number | null;
  contentType: string | null;
  finalUrl: string | null;
  redirected: boolean;
  error: string | null;
}

const REQUIRED_ANDROID_WEBVIEW_GOOGLE_DOMAINS = [
  'accounts.google.com',
  'apis.google.com',
  'oauth2.googleapis.com',
] as const;

function matchesAllowNavigationPattern(host: string, allowNavigation: readonly string[]): boolean {
  const normalizedHost = host.trim().toLowerCase();
  if (!normalizedHost) return false;
  return allowNavigation.some((rawPattern) => {
    const pattern = String(rawPattern ?? '').trim().toLowerCase();
    if (!pattern) return false;
    if (pattern === '*' || pattern === normalizedHost) return true;
    if (pattern.startsWith('*.')) {
      const suffix = pattern.slice(1); // includes leading dot
      return normalizedHost.endsWith(suffix) && normalizedHost.length > suffix.length;
    }
    return false;
  });
}

function compareRedirectUris(expectedUri: string, registeredUri: string): RedirectUriMatchDetail {
  if (expectedUri === registeredUri) {
    return {
      registeredUri,
      exactMatch: true,
      diffReasons: [],
    };
  }

  const diffReasons: string[] = [];
  if (registeredUri.trim() !== registeredUri) {
    diffReasons.push('leading_or_trailing_whitespace');
  }

  try {
    const expectedUrl = new URL(expectedUri);
    const actualUrl = new URL(registeredUri.trim());

    if (expectedUrl.protocol !== actualUrl.protocol) {
      diffReasons.push(`scheme_mismatch (expected ${expectedUrl.protocol}, got ${actualUrl.protocol})`);
    }
    if (expectedUrl.hostname.toLowerCase() !== actualUrl.hostname.toLowerCase()) {
      diffReasons.push(`host_mismatch (expected ${expectedUrl.hostname}, got ${actualUrl.hostname})`);
    } else if (expectedUrl.hostname !== actualUrl.hostname) {
      diffReasons.push('host_case_mismatch');
    }
    if (expectedUrl.port !== actualUrl.port) {
      diffReasons.push(`port_mismatch (expected ${expectedUrl.port || 'default'}, got ${actualUrl.port || 'default'})`);
    }
    if (expectedUrl.pathname !== actualUrl.pathname) {
      if (`${expectedUrl.pathname}/` === actualUrl.pathname) {
        diffReasons.push('trailing_slash_mismatch');
      } else {
        diffReasons.push(`path_mismatch (expected ${expectedUrl.pathname}, got ${actualUrl.pathname})`);
      }
    }
    if (actualUrl.search) {
      diffReasons.push('unexpected_query_string');
    }
    if (actualUrl.hash) {
      diffReasons.push('unexpected_url_fragment');
    }
  } catch {
    diffReasons.push('invalid_url_syntax');
  }

  if (diffReasons.length === 0) {
    diffReasons.push('string_mismatch');
  }

  return {
    registeredUri,
    exactMatch: false,
    diffReasons,
  };
}

export function analyzeGoogleOAuthRedirectAndWebView(options: {
  registeredRedirectUris?: readonly string[];
  capacitorConfig?: CapacitorWebViewAuthConfig | null;
  runtimeOrigin?: string | null;
  runtimeAuthDomain?: string | null;
  mode?: GoogleAuthMode;
} = {}): GoogleOAuthRedirectAndWebViewAnalysis {
  const diagnostics = getGoogleAuthDiagnostics();
  const configuredAuthDomain = diagnostics.configuredAuthDomain;
  const runtimeAuthDomain = options.runtimeAuthDomain ?? diagnostics.runtimeAuthDomain;
  const authDomainMatches = Boolean(configuredAuthDomain && runtimeAuthDomain === configuredAuthDomain);
  const expectedRedirectUri = EXPECTED_OAUTH_REDIRECT_URI;
  const runtimeMode = options.mode ?? diagnostics.mode;
  const usesWebRedirectUriInCurrentMode = runtimeMode === 'popup' || runtimeMode === 'redirect';

  const warnings: string[] = [];
  const errors: string[] = [];

  if (!configuredAuthDomain) {
    errors.push('firebase-applet-config.json에 authDomain이 설정되어 있지 않습니다.');
  }
  if (!authDomainMatches) {
    errors.push(
      `런타임 Firebase Auth authDomain(${runtimeAuthDomain ?? 'null'})이 설정값(${configuredAuthDomain ?? 'null'})과 일치하지 않습니다.`
    );
  }
  if (!firebaseConfig.oAuthClientId) {
    errors.push('firebase-applet-config.json에 oAuthClientId(Web OAuth Client ID)가 설정되어 있지 않습니다.');
  }

  let parsedRedirectUrl: URL | null = null;
  if (expectedRedirectUri) {
    try {
      parsedRedirectUrl = new URL(expectedRedirectUri);
    } catch {
      parsedRedirectUrl = null;
    }
  }

  const redirectUriFormatValid = Boolean(
    parsedRedirectUrl &&
      parsedRedirectUrl.protocol === 'https:' &&
      parsedRedirectUrl.pathname === '/__/auth/handler' &&
      !parsedRedirectUrl.search &&
      !parsedRedirectUrl.hash
  );
  if (!redirectUriFormatValid) {
    errors.push(
      `googleIdentity.ts의 EXPECTED_OAUTH_REDIRECT_URI(${expectedRedirectUri ?? 'null'})가 유효한 HTTPS Firebase Auth 핸들러 URI 형식이 아닙니다.`
    );
  }

  const registeredUris = Array.isArray(options.registeredRedirectUris)
    ? options.registeredRedirectUris.filter((u): u is string => typeof u === 'string')
    : null;
  const gcpRegisteredUrisProvided = Boolean(registeredUris && registeredUris.length > 0);

  let uriComparisons: RedirectUriMatchDetail[] = [];
  let matchedRegisteredUri: string | null = null;
  let exactRedirectUriMatch: boolean | null = null;

  if (gcpRegisteredUrisProvided && registeredUris && expectedRedirectUri) {
    uriComparisons = registeredUris.map((uri) => compareRedirectUris(expectedRedirectUri, uri));
    const matched = uriComparisons.find((item) => item.exactMatch) ?? null;
    matchedRegisteredUri = matched?.registeredUri ?? null;
    exactRedirectUriMatch = Boolean(matched);
    if (!exactRedirectUriMatch) {
      errors.push(
        `Google Cloud Console 승인된 리디렉션 URI 목록에 '${expectedRedirectUri}'와 정확히 일치하는 항목이 없습니다.`
      );
    }
  } else {
    warnings.push(
      'Google Cloud Console 서버에 등록된 승인된 리디렉션 URI 목록은 클라이언트 코드에서 원격 조회할 수 없으므로, 콘솔 값 또는 --registered 인자로 대조해야 합니다.'
    );
  }

  const capConfig = options.capacitorConfig ?? null;
  const androidSchemeRaw = capConfig?.server?.androidScheme?.trim().toLowerCase() ?? null;
  const webviewHostname = capConfig?.server?.hostname?.trim() || 'localhost';
  const inferredWebviewOrigin =
    options.runtimeOrigin ??
    (capConfig?.server?.url?.trim() ||
      (androidSchemeRaw ? `${androidSchemeRaw}://${webviewHostname}` : null));

  let originProtocol: string | null = null;
  if (inferredWebviewOrigin) {
    try {
      originProtocol = new URL(inferredWebviewOrigin).protocol.replace(':', '').toLowerCase();
    } catch {
      originProtocol = null;
    }
  } else if (androidSchemeRaw) {
    originProtocol = androidSchemeRaw;
  }

  const isHttpOrHttpsOrigin = originProtocol === 'https' || originProtocol === 'http';
  const redirectDomain = parsedRedirectUrl?.hostname ?? null;
  const redirectScheme = parsedRedirectUrl ? parsedRedirectUrl.protocol.replace(':', '') : null;
  const allowNavigation = Array.isArray(capConfig?.server?.allowNavigation)
    ? capConfig.server.allowNavigation
    : [];

  const redirectDomainInAllowNavigation = Boolean(
    redirectDomain && matchesAllowNavigationPattern(redirectDomain, allowNavigation)
  );
  const requiredGoogleDomainsMissing = REQUIRED_ANDROID_WEBVIEW_GOOGLE_DOMAINS.filter(
    (domain) => !matchesAllowNavigationPattern(domain, allowNavigation)
  );

  const overrideUa = capConfig?.android?.overrideUserAgent ?? '';
  const userAgentStripsWvToken = capConfig
    ? typeof overrideUa === 'string' && overrideUa.trim().length > 0 && !/;\s*wv\)/i.test(overrideUa)
    : false;

  const webViewReasons: string[] = [];
  if (!capConfig) {
    webViewReasons.push('capacitor.config.json이 전달되지 않아 Android WebView 구성을 검증하지 못했습니다.');
  } else {
    if (isHttpOrHttpsOrigin) {
      webViewReasons.push(
        `Android WebView 오리진(${inferredWebviewOrigin ?? `${originProtocol}://localhost`})이 표준 ${originProtocol?.toUpperCase()} 스킴을 사용하므로 Google/Firebase가 도메인으로 인지 가능합니다.`
      );
    } else {
      webViewReasons.push(
        `Android WebView 스킴(${originProtocol ?? androidSchemeRaw ?? 'unknown'})이 HTTP/HTTPS가 아니므로 Google OAuth 및 Firebase Auth가 웹 리디렉션 출처로 인지하지 못합니다.`
      );
    }

    if (redirectDomainInAllowNavigation) {
      webViewReasons.push(
        `리디렉션 도메인(${redirectDomain})이 server.allowNavigation에 등록되어 WebView 내부 이동이 허용됩니다.`
      );
    } else {
      webViewReasons.push(
        `리디렉션 도메인(${redirectDomain ?? 'unknown'})이 server.allowNavigation에 누락되어 WebView 내부 탐색 시 외부 브라우저로 이탈하거나 차단될 수 있습니다.`
      );
    }

    if (requiredGoogleDomainsMissing.length === 0) {
      webViewReasons.push(
        `필수 Google OAuth 도메인(${REQUIRED_ANDROID_WEBVIEW_GOOGLE_DOMAINS.join(', ')})이 모두 server.allowNavigation에 포함되어 있습니다.`
      );
    } else {
      webViewReasons.push(
        `server.allowNavigation에 필수 Google 도메인(${requiredGoogleDomainsMissing.join(', ')})이 누락되었습니다.`
      );
    }

    if (userAgentStripsWvToken) {
      webViewReasons.push(
        'android.overrideUserAgent에서 WebView 식별 토큰("; wv)")이 제거되어 Google OAuth의 disallowed_useragent 차단을 회피합니다.'
      );
    } else {
      webViewReasons.push(
        'android.overrideUserAgent가 없거나 "; wv)" 토큰이 포함되어 WebView 내부 Google OAuth 요청이 disallowed_useragent(403)로 차단될 수 있습니다.'
      );
    }
  }

  const isRecognizableInAndroidWebView = Boolean(
    capConfig &&
      redirectUriFormatValid &&
      isHttpOrHttpsOrigin &&
      redirectDomainInAllowNavigation &&
      requiredGoogleDomainsMissing.length === 0 &&
      userAgentStripsWvToken
  );

  if (capConfig && !isRecognizableInAndroidWebView) {
    errors.push('Android WebView 환경에서 OAuth 리디렉션 도메인 또는 User-Agent 조건이 충족되지 않았습니다.');
  }

  if (runtimeMode === 'android-native') {
    warnings.push(
      '현재 Capacitor Android 런타임에서는 WebView OAuth 리디렉션 대신 네이티브 Credential Manager + AuthorizationClient(android-native) 경로를 사용합니다.'
    );
  }

  return {
    configuredAuthDomain,
    runtimeAuthDomain,
    authDomainMatches,
    oauthClientId: firebaseConfig.oAuthClientId ?? null,
    expectedRedirectUri,
    runtimeMode,
    usesWebRedirectUriInCurrentMode,
    redirectUriFormatValid,
    gcpRegisteredUrisProvided,
    exactRedirectUriMatch,
    matchedRegisteredUri,
    uriComparisons,
    webViewRecognition: {
      webviewOrigin: inferredWebviewOrigin,
      androidScheme: androidSchemeRaw,
      isHttpOrHttpsOrigin,
      redirectDomain,
      redirectScheme,
      redirectDomainInAllowNavigation,
      requiredGoogleDomainsMissing,
      userAgentStripsWvToken,
      isRecognizableInAndroidWebView,
      reasons: webViewReasons,
    },
    warnings,
    errors,
  };
}

export async function probeFirebaseAuthHandlerReachability(
  redirectUri: string | null = EXPECTED_OAUTH_REDIRECT_URI,
  fetchFn: typeof fetch = fetch
): Promise<FirebaseAuthHandlerProbeResult> {
  if (!redirectUri) {
    return {
      url: null,
      reachable: false,
      status: null,
      contentType: null,
      finalUrl: null,
      redirected: false,
      error: 'No expected OAuth redirect URI configured.',
    };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 6000) : null;

  try {
    const response = await fetchFn(redirectUri, {
      method: 'GET',
      redirect: 'follow',
      ...(controller ? { signal: controller.signal } : {}),
    });
    return {
      url: redirectUri,
      reachable: response.status >= 200 && response.status < 400,
      status: response.status,
      contentType: response.headers?.get('content-type') ?? null,
      finalUrl: response.url || redirectUri,
      redirected: Boolean(response.redirected),
      error: response.status >= 400 ? `HTTP ${response.status}` : null,
    };
  } catch (error: unknown) {
    return {
      url: redirectUri,
      reachable: false,
      status: null,
      contentType: null,
      finalUrl: null,
      redirected: false,
      error: error instanceof Error ? error.message : String(error || 'Network probe failed'),
    };
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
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

export function isNativeAndroidAuthCancellation(error: unknown): boolean {
  const errObj = error as { code?: unknown; message?: unknown } | null;
  const code = typeof errObj?.code === 'string' ? errObj.code : '';
  if (code === 'USER_CANCELLED' || code === 'auth/user-cancelled') {
    return true;
  }
  const message =
    typeof errObj?.message === 'string'
      ? errObj.message
      : error instanceof Error
      ? error.message
      : String(error || '');
  return /USER_CANCELLED|GetCredentialCancellationException|activity is cancelled by the user|cancelled by user|canceled by user|user cancelled|user canceled|user dismissed/i.test(
    message
  );
}

export function formatGoogleAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code;
  const rawMessage = error instanceof Error ? error.message : String(error || '');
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
  if (code === 'auth/user-cancelled' || code === 'USER_CANCELLED') {
    return 'Google 계정을 선택하지 않고 돌아왔습니다. 다시 연결 버튼을 눌러 진행해 주세요. [USER_CANCELLED]';
  }
  if (code === 'auth/operation-not-supported-in-this-environment' || code === 'auth/web-storage-unsupported') {
    return `현재 브라우저 환경에서는 Google 로그인 인증 저장소가 제한되어 있어요. 팝업 및 쿠키 설정을 확인한 뒤 다시 시도해 주세요. [${code}]`;
  }
  if (code === 'auth/internal-error') {
    if (getGoogleAuthMode() === 'android-native') {
      return `Google 로그인 인증 교환 중 내부 오류가 발생했습니다. (${rawMessage || 'Firebase 인증 오류'}) [auth/internal-error]`;
    }
    return `Google 인증 처리 중 내부 오류가 발생했습니다. 브라우저 쿠키 차단 설정 또는 Firebase authDomain(${EXPECTED_FIREBASE_AUTH_DOMAIN}) 구성을 확인해 주세요. [auth/internal-error]`;
  }
  if (code === 'auth/invalid-credential') {
    return 'Google 인증 토큰(ID Token) 검증에 실패했습니다. 앱의 Google 로그인 설정(Web Client ID)을 확인한 뒤 다시 로그인해 주세요. [auth/invalid-credential]';
  }
  if (/ModifiedMainActivityForSocialLoginPlugin|without modifying the main activity/i.test(rawMessage)) {
    return '안드로이드 네이티브 Google 드라이브 권한 설정(MainActivity)이 APK에 반영되지 않았습니다. 최신 APK로 다시 빌드·설치해 주세요.';
  }
  if (
    /Developer console is not set up correctly|DEVELOPER_ERROR|\b28444\b|ApiException:\s*10\b/i.test(
      rawMessage
    )
  ) {
    return 'Google Cloud 프로젝트(gen-lang-client-0476966009)에 Android OAuth 클라이언트(패키지명 com.cyberrabbit.os + APK 서명 SHA-1)가 등록되어 있지 않거나 일치하지 않습니다. Google Cloud 설정을 확인해 주세요.';
  }
  if (/NoCredentialException|No credentials available|Cannot find a matching credential/i.test(rawMessage)) {
    return '이 기기에서 사용할 수 있는 Google 계정을 찾지 못했습니다. 안드로이드 설정에서 Google 계정을 로그인하거나 Google Play 서비스를 최신 버전으로 업데이트해 주세요.';
  }
  if (/org_internal/i.test(rawMessage)) {
    return 'Google Cloud OAuth 동의 화면이 조직 내부(Internal) 전용으로 설정되어 일반 계정의 접근이 차단되었습니다. Google Cloud Console(gen-lang-client-0476966009)에서 대상 유형을 외부(External)로 변경해 주세요.';
  }
  if (/Account reauth failed/i.test(rawMessage)) {
    return 'Google 계정 인증(Credential Manager) 재인증에 실패했습니다. (Account reauth failed) APK 서명 SHA-1과 Google Cloud Android OAuth 클라이언트 등록 여부, 또는 테스트 사용자 등록 여부를 확인해 주세요.';
  }
  if (/access_denied|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(rawMessage)) {
    return 'Google 드라이브 접근 권한 승인이 거부되었거나 완료되지 않았습니다. 권한 동의 화면에서 Google Drive 항목을 모두 허용했는지, 그리고 Google Cloud OAuth 동의 화면의 테스트 사용자에 본인 계정이 등록되어 있는지 확인해 주세요. [access_denied]';
  }
  if (/Authorization failed|Failed to authorize|Cannot get getAuthorizationResultFromIntent/i.test(rawMessage)) {
    return `Google 드라이브 인가 처리 중 오류가 발생했습니다. (${rawMessage}) [Authorization failed]`;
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

    const platformOptions = buildPlatformGoogleSignInOptions();
    const persistenceList =
      platformOptions.persistenceOrder[0] === 'local'
        ? [browserLocalPersistence, indexedDBLocalPersistence]
        : [indexedDBLocalPersistence, browserLocalPersistence];

    let auth: Auth;
    try {
      // Branch Firebase Auth persistence & resolver by platform:
      // - Web/Preview: IndexedDB -> LocalStorage + browserPopupRedirectResolver
      // - Android Native / Desktop: Synchronous LocalStorage -> IndexedDB without web popup/redirect resolver
      auth = initializeAuth(
        app,
        platformOptions.usePopupRedirectResolver
          ? {
              persistence: persistenceList,
              popupRedirectResolver: browserPopupRedirectResolver,
            }
          : {
              persistence: persistenceList,
            }
      );
    } catch {
      auth = getAuth(app);
      const [primaryPersistence, fallbackPersistence] = persistenceList;
      void setPersistence(auth, primaryPersistence).catch(() =>
        setPersistence(auth, fallbackPersistence).catch(() => {})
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
  forceConsent?: boolean;
} = {}): Record<string, string> {
  const params: Record<string, string> = {};
  const trimmedHint = typeof options.loginHint === 'string' ? options.loginHint.trim() : '';
  if (trimmedHint) {
    params.login_hint = trimmedHint;
  }
  const promptTokens: string[] = [];
  if (options.forceConsent) {
    promptTokens.push('consent');
  }
  // Only force Google's account chooser when no valid session hint is present or explicitly requested.
  if (options.forceSelectAccount || !trimmedHint) {
    promptTokens.push('select_account');
  }
  if (promptTokens.length > 0) {
    params.prompt = promptTokens.join(' ');
  }
  return params;
}

function getGoogleProvider(options: {
  loginHint?: string | null;
  forceSelectAccount?: boolean;
  forceConsent?: boolean;
} = {}): GoogleAuthProvider {
  const webOptions = buildPlatformGoogleSignInOptions({
    platform: 'web',
    loginHint: options.loginHint,
    forceSelectAccount: options.forceSelectAccount,
    forceConsent: options.forceConsent,
  }) as WebGoogleSignInOptions;
  const provider = new GoogleAuthProvider();
  for (const scope of webOptions.scopes) {
    provider.addScope(scope);
  }
  if (Object.keys(webOptions.customParameters).length > 0) {
    provider.setCustomParameters(webOptions.customParameters);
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
    writePersistedSessionMeta(user);
    return { valid: true, errorMessage: null };
  } catch (error: unknown) {
    const code = (error as { code?: string })?.code;
    if (isUnrecoverableAuthError(error)) {
      recordGoogleAuthError('session-restore', error);
      cachedAccessToken = null;
      clearPersistedSessionMeta();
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
    void verifyAndRefreshFirebaseSession(auth, auth.currentUser, false).then((verified) => {
      if (verified.valid && getGoogleAuthMode() === 'android-native' && !cachedAccessToken) {
        void tryRestoreNativeAndroidSession(auth);
      }
    });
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

export interface DriveAccessTokenVerificationResult {
  ok: boolean;
  grantedScopes: string[];
  missingScopes: string[];
  reason?: 'insufficient_scope' | 'invalid_token' | 'network_skipped';
}

export async function verifyGoogleDriveAccessToken(
  accessToken: string,
  requiredScopes: readonly string[] = GOOGLE_DRIVE_SCOPES,
  fetchFn: typeof fetch = fetch
): Promise<DriveAccessTokenVerificationResult> {
  const trimmed = typeof accessToken === 'string' ? accessToken.trim() : '';
  if (!trimmed) {
    return {
      ok: false,
      grantedScopes: [],
      missingScopes: [...requiredScopes],
      reason: 'invalid_token',
    };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 6000) : null;

  try {
    const res = await fetchFn(
      `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(trimmed)}`,
      controller ? { signal: controller.signal } : undefined
    );
    if (res.ok) {
      const payload = (await res.json().catch(() => null)) as { scope?: unknown } | null;
      const scopeText = typeof payload?.scope === 'string' ? payload.scope : '';
      const grantedScopes = scopeText
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const grantedSet = new Set(grantedScopes);
      const missingScopes = requiredScopes.filter((scope) => !grantedSet.has(scope));
      if (missingScopes.length > 0) {
        return {
          ok: false,
          grantedScopes,
          missingScopes,
          reason: 'insufficient_scope',
        };
      }
      return {
        ok: true,
        grantedScopes,
        missingScopes: [],
      };
    }

    if (res.status === 400 || res.status === 401) {
      return {
        ok: false,
        grantedScopes: [],
        missingScopes: [...requiredScopes],
        reason: 'invalid_token',
      };
    }
  } catch {
    // Fall through to lightweight Drive API verification when tokeninfo is unreachable.
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }

  try {
    const driveRes = await fetchFn('https://www.googleapis.com/drive/v3/about?fields=user', {
      headers: { Authorization: `Bearer ${trimmed}` },
    });
    if (driveRes.ok) {
      return {
        ok: true,
        grantedScopes: [...requiredScopes],
        missingScopes: [],
      };
    }
    if (driveRes.status === 403) {
      return {
        ok: false,
        grantedScopes: [],
        missingScopes: [...requiredScopes],
        reason: 'insufficient_scope',
      };
    }
    if (driveRes.status === 401) {
      return {
        ok: false,
        grantedScopes: [],
        missingScopes: [...requiredScopes],
        reason: 'invalid_token',
      };
    }
  } catch {
    // Allow token when offline/transient network interruption prevents live verification.
  }

  return {
    ok: true,
    grantedScopes: [...requiredScopes],
    missingScopes: [],
    reason: 'network_skipped',
  };
}

let nativeRestorePromise: Promise<string | null> | null = null;

async function ensureNativeAndroidGoogleInitialized(): Promise<void> {
  const mobileOptions = buildPlatformGoogleSignInOptions({
    platform: 'mobile-android',
  }) as MobileAndroidGoogleSignInOptions;
  if (!mobileOptions.webClientId) {
    throw new Error('Firebase Web OAuth Client ID(oAuthClientId)가 설정되어 있지 않습니다.');
  }
  if (!nativeAndroidGoogleInitPromise) {
    nativeAndroidGoogleInitPromise = SocialLogin.initialize({
      google: {
        webClientId: mobileOptions.webClientId,
        mode: mobileOptions.mode,
      },
    }).catch((err: unknown) => {
      nativeAndroidGoogleInitPromise = null;
      throw err;
    });
  }
  return nativeAndroidGoogleInitPromise;
}

async function tryRestoreNativeAndroidSession(auth: Auth): Promise<string | null> {
  const persistedMeta = readPersistedSessionMeta('mobile-android');
  // Never probe native credentials on boot if user is signed out and has no persisted mobile session.
  if (!auth.currentUser && !persistedMeta) {
    return null;
  }

  if (nativeRestorePromise) {
    return nativeRestorePromise;
  }

  const restoreTask = (async (): Promise<string | null> => {
    try {
      await ensureNativeAndroidGoogleInitialized();
      const mobileOptions = buildPlatformGoogleSignInOptions({
        platform: 'mobile-android',
        preferSilentAuthorizedAccount: true,
      }) as MobileAndroidGoogleSignInOptions;

      // IMPORTANT: Call SocialLogin.refresh() BEFORE getAuthorizationCode().
      // In GoogleProvider.java, calling getAuthorizationCode() with an expired 1-hour ID token invokes rawLogout()
      // and wipes Android SharedPreferences + Credential Manager state; refresh() silently renews tokens instead.
      await Promise.race([
        SocialLogin.refresh({
          provider: 'google',
          options: {
            scopes: mobileOptions.scopes,
            style: mobileOptions.style,
            filterByAuthorizedAccounts: mobileOptions.filterByAuthorizedAccounts,
            autoSelectEnabled: mobileOptions.autoSelectEnabled,
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Native Android session refresh timeout')), 8000)
        ),
      ]);

      const authCode = await SocialLogin.getAuthorizationCode({ provider: 'google' });
      const restoredAccessToken =
        typeof authCode?.accessToken === 'string' && authCode.accessToken.trim()
          ? authCode.accessToken.trim()
          : null;
      const restoredIdToken =
        typeof authCode?.jwt === 'string' && authCode.jwt.trim() ? authCode.jwt.trim() : null;

      let verifiedAccessToken = restoredAccessToken;
      if (restoredAccessToken) {
        const verification = await verifyGoogleDriveAccessToken(restoredAccessToken);
        if (!verification.ok) {
          verifiedAccessToken = null;
          if (verification.reason === 'insufficient_scope') {
            needsDriveConsentPrompt = true;
          }
        }
      }

      if (verifiedAccessToken) {
        cachedAccessToken = verifiedAccessToken;
      }

      if (!auth.currentUser && restoredIdToken) {
        try {
          const recovered = await signInWithCredential(
            auth,
            GoogleAuthProvider.credential(restoredIdToken, verifiedAccessToken)
          );
          writePersistedSessionMeta(recovered.user);
        } catch {
          // Keep existing Firebase state if stored native ID token cannot be exchanged silently.
        }
      }

      if (verifiedAccessToken && auth.currentUser) {
        writePersistedSessionMeta(auth.currentUser);
        notifyTokenListeners(auth.currentUser, cachedAccessToken);
      }

      return verifiedAccessToken;
    } catch {
      // Silent startup check: never show interactive UI or break Firebase persisted login on boot.
      return null;
    } finally {
      nativeRestorePromise = null;
    }
  })();

  nativeRestorePromise = restoreTask;
  return restoreTask;
}

async function signInWithNativeAndroidGoogle(
  auth: Auth,
  options: { forceSelectAccount?: boolean; forceConsent?: boolean } = {}
): Promise<{ user: User; accessToken: string } | null> {
  await ensureNativeAndroidGoogleInitialized();

  const existingUser = auth.currentUser;
  const shouldForceConsent = Boolean(options.forceConsent || needsDriveConsentPrompt);
  const standardMobileOptions = buildPlatformGoogleSignInOptions({
    platform: 'mobile-android',
    forceSelectAccount: Boolean(options.forceSelectAccount),
    forceConsent: shouldForceConsent,
    preferSilentAuthorizedAccount: false,
  }) as MobileAndroidGoogleSignInOptions;

  const invokeStandardNativeLogin = async (forceRefreshToken: boolean) => {
    return (await SocialLogin.login({
      provider: 'google',
      options: {
        scopes: standardMobileOptions.scopes,
        style: standardMobileOptions.style,
        filterByAuthorizedAccounts: standardMobileOptions.filterByAuthorizedAccounts,
        forcePrompt: forceRefreshToken ? true : standardMobileOptions.forcePrompt,
        forceRefreshToken,
      },
    })) as { provider: 'google'; result: GoogleLoginResponseOnline | { responseType: 'offline' } };
  };

  let loginResponse: { provider: 'google'; result: GoogleLoginResponseOnline | { responseType: 'offline' } };
  let usedForceRefreshToken = shouldForceConsent;
  try {
    if (existingUser && !options.forceSelectAccount && !shouldForceConsent) {
      const silentMobileOptions = buildPlatformGoogleSignInOptions({
        platform: 'mobile-android',
        forceSelectAccount: false,
        forceConsent: false,
        preferSilentAuthorizedAccount: true,
      }) as MobileAndroidGoogleSignInOptions;
      try {
        loginResponse = (await SocialLogin.login({
          provider: 'google',
          options: {
            scopes: silentMobileOptions.scopes,
            style: silentMobileOptions.style,
            filterByAuthorizedAccounts: silentMobileOptions.filterByAuthorizedAccounts,
            autoSelectEnabled: silentMobileOptions.autoSelectEnabled,
          },
        })) as { provider: 'google'; result: GoogleLoginResponseOnline | { responseType: 'offline' } };
      } catch (silentErr: unknown) {
        if (isNativeAndroidAuthCancellation(silentErr)) {
          recordGoogleAuthError('android-native', silentErr);
          return null;
        }
        // Fallback to standard native Android Google account picker if no auto-selectable credential matched.
        loginResponse = await invokeStandardNativeLogin(false);
      }
    } else {
      loginResponse = await invokeStandardNativeLogin(shouldForceConsent);
    }
  } catch (nativeErr: unknown) {
    if (isNativeAndroidAuthCancellation(nativeErr)) {
      recordGoogleAuthError('android-native', nativeErr);
      return null;
    }
    recordGoogleAuthError('android-native', nativeErr);
    throw nativeErr;
  }

  let rawResult = loginResponse?.result;
  if (!rawResult || rawResult.responseType !== 'online') {
    const err = new Error('안드로이드 Google 네이티브 로그인 응답 형식이 올바르지 않습니다.');
    recordGoogleAuthError('android-native', err);
    throw err;
  }

  let idToken = typeof rawResult.idToken === 'string' && rawResult.idToken.trim() ? rawResult.idToken.trim() : null;
  let accessToken =
    typeof rawResult.accessToken?.token === 'string' && rawResult.accessToken.token.trim()
      ? rawResult.accessToken.token.trim()
      : null;

  if (!idToken) {
    const err = new Error('안드로이드 Google 로그인에서 인증 ID 토큰을 받지 못했습니다. 다시 시도해 주세요.');
    recordGoogleAuthError('android-native', err);
    throw err;
  }

  if (!accessToken) {
    const err = new Error(
      'Google Drive 접근 권한 토큰을 받지 못했습니다. 권한 요청 화면에서 드라이브 접근을 허용한 뒤 다시 시도해 주세요.'
    );
    recordGoogleAuthError('android-native', err);
    throw err;
  }

  // Verify that Google Drive scopes were actually granted on the issued Android OAuth token.
  let tokenCheck = await verifyGoogleDriveAccessToken(accessToken);
  if (!tokenCheck.ok && tokenCheck.reason === 'insufficient_scope' && !usedForceRefreshToken) {
    usedForceRefreshToken = true;
    try {
      const retryResponse = await invokeStandardNativeLogin(true);
      const retryResult = retryResponse?.result;
      if (retryResult && retryResult.responseType === 'online') {
        const retryIdToken =
          typeof retryResult.idToken === 'string' && retryResult.idToken.trim() ? retryResult.idToken.trim() : null;
        const retryAccessToken =
          typeof retryResult.accessToken?.token === 'string' && retryResult.accessToken.token.trim()
            ? retryResult.accessToken.token.trim()
            : null;
        if (retryIdToken && retryAccessToken) {
          idToken = retryIdToken;
          accessToken = retryAccessToken;
          tokenCheck = await verifyGoogleDriveAccessToken(accessToken);
        }
      }
    } catch (retryErr: unknown) {
      if (isNativeAndroidAuthCancellation(retryErr)) {
        recordGoogleAuthError('android-native', retryErr);
        return null;
      }
      recordGoogleAuthError('android-native', retryErr);
      throw retryErr;
    }
  }

  if (!tokenCheck.ok) {
    needsDriveConsentPrompt = true;
    const errMessage =
      tokenCheck.reason === 'insufficient_scope'
        ? `Google 계정은 선택되었지만 Google Drive 접근 권한이 승인되지 않았습니다. 권한 동의 화면에서 Google Drive 항목을 모두 허용해 주세요. (${tokenCheck.missingScopes.join(', ')}) [ACCESS_TOKEN_SCOPE_INSUFFICIENT]`
        : '발급된 Google Drive 액세스 토큰이 유효하지 않습니다. 다시 로그인해 주세요. [invalid_token]';
    const err = new Error(errMessage);
    recordGoogleAuthError('android-native', err);
    throw err;
  }

  // Assign cachedAccessToken before signInWithCredential so onIdTokenChanged sees the valid Drive token immediately.
  const previousToken = cachedAccessToken;
  cachedAccessToken = accessToken;
  let credentialResult;
  try {
    credentialResult = await signInWithCredential(
      auth,
      GoogleAuthProvider.credential(idToken, accessToken)
    );
  } catch (credErr: unknown) {
    cachedAccessToken = previousToken;
    recordGoogleAuthError('android-native', credErr);
    throw credErr;
  }

  const signedInUser = credentialResult.user;
  needsDriveConsentPrompt = false;
  authSessionResolved = true;
  writePersistedSessionMeta(signedInUser);
  notifyTokenListeners(signedInUser, cachedAccessToken);
  return { user: signedInUser, accessToken: cachedAccessToken };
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

      if (getGoogleAuthMode() === 'android-native') {
        if (auth.currentUser) {
          const verified = await verifyAndRefreshFirebaseSession(auth, auth.currentUser, false);
          if (!verified.valid) {
            authSessionResolved = true;
            return {
              handled: false,
              target: null,
              user: null,
              accessToken: null,
              errorMessage: verified.errorMessage,
            };
          }
        }

        await tryRestoreNativeAndroidSession(auth);
        authSessionResolved = true;
        return {
          handled: false,
          target: null,
          user: auth.currentUser,
          accessToken: cachedAccessToken,
          errorMessage: null,
        };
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
        writePersistedSessionMeta(user);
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
  options: { forceSelectAccount?: boolean; forceConsent?: boolean } = {}
): Promise<{ user: User | null; accessToken: string } | { redirected: true } | null> => {
  const auth = getFirebaseAuth();
  const mode = getGoogleAuthMode();
  const shouldForceConsent = Boolean(options.forceConsent || needsDriveConsentPrompt);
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
      needsDriveConsentPrompt = false;
      authSessionResolved = true;
      const user = signedInUser ?? getCurrentGoogleUser();
      writePersistedSessionMeta(user);
      notifyTokenListeners(user, cachedAccessToken);
      return { user, accessToken: cachedAccessToken };
    }

    if (!auth) {
      throw new Error('Firebase 인증 설정을 초기화하지 못했습니다.');
    }

    if (mode === 'android-native') {
      return await signInWithNativeAndroidGoogle(auth, {
        ...options,
        forceConsent: shouldForceConsent,
      });
    }

    const existingUser = auth.currentUser;
    const provider = getGoogleProvider({
      loginHint: existingUser?.email ?? null,
      forceSelectAccount: options.forceSelectAccount ?? !existingUser,
      forceConsent: shouldForceConsent,
    });

    if (mode === 'redirect') {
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
            result = await signInWithPopup(
              auth,
              getGoogleProvider({ forceSelectAccount: true, forceConsent: shouldForceConsent })
            );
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
      needsDriveConsentPrompt = false;
      authSessionResolved = true;
      writePersistedSessionMeta(result.user);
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
        mode === 'desktop-bridge'
          ? 'desktop-bridge'
          : mode === 'android-native'
          ? 'android-native'
          : mode === 'redirect'
          ? 'redirect'
          : 'popup',
        error
      );
    }
    throw new Error(formatGoogleAuthError(error));
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  if (cachedAccessToken) {
    return cachedAccessToken;
  }
  if (getGoogleAuthMode() === 'android-native' && !isSigningIn && !needsDriveConsentPrompt) {
    const auth = getFirebaseAuth();
    if (auth?.currentUser) {
      return await tryRestoreNativeAndroidSession(auth);
    }
  }
  return cachedAccessToken;
};

export const getCurrentGoogleUser = (): User | null => {
  const auth = getFirebaseAuth();
  return auth?.currentUser ?? null;
};

export const logout = async (): Promise<void> => {
  clearPersistedSessionMeta();
  needsDriveConsentPrompt = false;
  if (getGoogleAuthMode() === 'android-native') {
    await ensureNativeAndroidGoogleInitialized()
      .then(() => SocialLogin.logout({ provider: 'google' }))
      .catch(() => {});
  }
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

