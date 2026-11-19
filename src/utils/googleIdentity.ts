import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithRedirect,
  getRedirectResult,
  signInWithCredential,
  GoogleAuthProvider,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

declare global {
  interface Window {
    cyberRabbitGoogle?: {
      signIn(): Promise<{idToken: string | null; accessToken: string}>;
      cancel(): Promise<boolean>;
    };
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient(config: {
            client_id: string;
            scope: string;
            callback: (response: { access_token?: string; error?: string; error_description?: string }) => void;
          }): {
            requestAccessToken(opts?: { prompt?: string }): void;
          };
        };
      };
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

let cachedAuth: Auth | null = null;
let cachedProvider: GoogleAuthProvider | null = null;

// Flag to indicate if we are in the middle of a sign-in flow.
let isSigningIn = false;
// Cache the access token in memory only (never in localStorage or sessionStorage).
let cachedAccessToken: string | null = null;
let redirectPromise: Promise<GoogleRedirectOutcome> | null = null;
let lastRedirectError: string | null = null;
let lastRedirectSuccessNotice: string | null = null;
let pendingConvenienceDriveTab = false;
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

export function isEmbeddedInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function getOAuthClientId(): string {
  if (typeof import.meta !== 'undefined' && (import.meta as any).env) {
    const envId = (import.meta as any).env.VITE_GOOGLE_CLIENT_ID || (import.meta as any).env.VITE_GOOGLE_DRIVE_CLIENT_ID;
    if (envId) return envId;
  }
  if (firebaseConfig && (firebaseConfig as any).oAuthClientId) {
    return (firebaseConfig as any).oAuthClientId;
  }
  return '374362719845-le9gf9ru26vf1akii03559fm359atmlm.apps.googleusercontent.com';
}

function loadGsiScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Google Identity Services 스크립트를 불러오지 못했습니다.')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Google Identity Services 스크립트를 불러오지 못했습니다.'));
    document.head.appendChild(script);
  });
}

export async function requestGsiToken(): Promise<{ user: User | null; accessToken: string }> {
  await loadGsiScript();
  const clientId = getOAuthClientId();
  if (!clientId) {
    throw new Error('Google OAuth 클라이언트 ID가 설정되지 않았습니다 (VITE_GOOGLE_CLIENT_ID).');
  }

  return new Promise((resolve, reject) => {
    try {
      if (!window.google?.accounts?.oauth2) {
        reject(new Error('Google Identity Services가 로드되지 않았습니다.'));
        return;
      }
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: GOOGLE_DRIVE_SCOPES.join(' '),
        callback: (response: { access_token?: string; error?: string; error_description?: string }) => {
          if (response.error) {
            reject(new Error(`Google 인증 오류: ${response.error_description || response.error}`));
            return;
          }
          const accessToken = response.access_token;
          if (!accessToken) {
            reject(new Error('Google 인증에서 액세스 토큰을 받지 못했습니다.'));
            return;
          }
          cachedAccessToken = accessToken;
          const user = getCurrentGoogleUser();
          notifyTokenListeners(user, accessToken);
          resolve({ user, accessToken });
        },
      });
      client.requestAccessToken({ prompt: 'select_account' });
    } catch (err: unknown) {
      reject(new Error(formatGoogleAuthError(err)));
    }
  });
}

function formatGoogleAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code;
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  if (code === 'auth/unauthorized-domain') {
    return `현재 앱 주소(${host})가 Firebase의 Google 로그인 허용 목록에 없어요. Firebase 프로젝트의 인증 설정에서 허용 주소를 등록해야 해요.`;
  }
  if (code === 'auth/network-request-failed') {
    return 'Google 인증 서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
  }
  if (code === 'auth/user-cancelled' || code === 'auth/cancelled-popup-request') {
    return 'Google 계정을 선택하지 않고 돌아왔습니다. 다시 연결 버튼을 눌러 진행해 주세요.';
  }
  if (code === 'auth/operation-not-supported-in-this-environment') {
    return '현재 브라우저 환경에서는 리다이렉트 인증 저장소가 제한되어 있어요. 기본 브라우저 또는 새 탭에서 열어 시도해 주세요.';
  }
  return error instanceof Error ? error.message : 'Google 로그인에 실패했습니다.';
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
    const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    cachedAuth = getAuth(app);
    return cachedAuth;
  } catch (error) {
    console.error('Firebase Auth initialization failed:', error);
    return null;
  }
}

function getGoogleProvider(): GoogleAuthProvider {
  if (cachedProvider) return cachedProvider;
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: 'select_account',
  });
  cachedProvider = provider;
  return provider;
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

function consumeAutoRedirectQueryParam(): GoogleAuthReturnTarget | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const param = url.searchParams.get(REDIRECT_QUERY_PARAM);
    if (param !== 'settings' && param !== 'convenience') return null;
    url.searchParams.delete(REDIRECT_QUERY_PARAM);
    window.history.replaceState({}, '', url.toString());
    return param;
  } catch {
    return null;
  }
}

export function getTopLevelGoogleAuthHref(target: GoogleAuthReturnTarget): string {
  if (typeof window === 'undefined') return '#';
  try {
    const url = new URL(window.location.href);
    url.searchParams.set(REDIRECT_QUERY_PARAM, target);
    return url.toString();
  } catch {
    return window.location.href;
  }
}

export const ensureRedirectProcessed = async (): Promise<GoogleRedirectOutcome> => {
  if (redirectPromise) return redirectPromise;

  redirectPromise = (async () => {
    const pending = readAndClearPendingRedirect();
    const autoRedirectTarget = !pending && !isEmbeddedInIframe() ? consumeAutoRedirectQueryParam() : null;
    if (pending?.target === 'convenience' || autoRedirectTarget === 'convenience') {
      pendingConvenienceDriveTab = true;
    }

    const auth = getFirebaseAuth();
    if (!auth) {
      const errorMessage = pending || autoRedirectTarget ? 'Firebase 인증 설정을 초기화하지 못했습니다.' : null;
      if (errorMessage) lastRedirectError = errorMessage;
      return {
        handled: Boolean(pending || autoRedirectTarget),
        target: pending?.target ?? autoRedirectTarget ?? null,
        user: null,
        accessToken: null,
        errorMessage,
      };
    }

    if (autoRedirectTarget && !window.cyberRabbitGoogle) {
      try {
        isSigningIn = true;
        savePendingRedirect(autoRedirectTarget);
        await signInWithRedirect(auth, getGoogleProvider());
        return {
          handled: true,
          target: autoRedirectTarget,
          user: null,
          accessToken: null,
          errorMessage: null,
        };
      } catch (error: unknown) {
        clearPendingRedirect();
        const errorMessage = formatGoogleAuthError(error);
        lastRedirectError = errorMessage;
        return {
          handled: true,
          target: autoRedirectTarget,
          user: null,
          accessToken: null,
          errorMessage,
        };
      } finally {
        isSigningIn = false;
      }
    }

    try {
      const result = await getRedirectResult(auth);
      if (result?.user) {
        const credential = GoogleAuthProvider.credentialFromResult(result);
        if (credential?.accessToken) {
          cachedAccessToken = credential.accessToken;
          notifyTokenListeners(result.user, cachedAccessToken);
          const accountLabel = result.user.email || result.user.displayName || '계정 연결됨';
          lastRedirectSuccessNotice = `Google Drive 연동 완료 (${accountLabel})`;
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

      if (pending) {
        const errorMessage =
          'Google 계정 선택 페이지에서 돌아왔지만 브라우저의 서드파티 쿠키/저장소 차단 설정으로 인증 결과를 읽지 못했습니다. 브라우저에서 서드파티 쿠키를 허용하거나 새 탭에서 다시 시도해 주세요.';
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
      console.warn('Google redirect auth notice:', (error as { code?: string })?.code || 'error');
      const errorMessage = formatGoogleAuthError(error);
      lastRedirectError = errorMessage;
      return {
        handled: true,
        target: pending?.target ?? null,
        user: null,
        accessToken: null,
        errorMessage,
      };
    }
  })();

  return redirectPromise;
};

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
  onRedirectError?: (message: string) => void
): (() => void) => {
  const auth = getFirebaseAuth();
  if (!auth) {
    if (onAuthFailure) onAuthFailure();
    return () => {};
  }

  let active = true;
  let lastNotifiedKey: string | null = null;
  let reportedError = false;

  const notifySuccessOnce = (user: User, token: string) => {
    const key = `${user.uid}:${token}`;
    if (lastNotifiedKey === key) return;
    lastNotifiedKey = key;
    if (onAuthSuccess) onAuthSuccess(user, token);
  };

  const unsubscribeToken = subscribeGoogleAuthToken((user, token) => {
    if (!active) return;
    if (user && token) {
      notifySuccessOnce(user, token);
    } else {
      lastNotifiedKey = null;
      if (onAuthFailure) onAuthFailure();
    }
  });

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
    if (outcome.user && cachedAccessToken) {
      notifySuccessOnce(outcome.user, cachedAccessToken);
    }
  });

  try {
    const unsubscribeAuth = onAuthStateChanged(auth, async (user: User | null) => {
      await ensureRedirectProcessed();
      if (!active) return;
      if (user) {
        if (cachedAccessToken) {
          notifySuccessOnce(user, cachedAccessToken);
        } else if (!isSigningIn) {
          lastNotifiedKey = null;
          cachedAccessToken = null;
          if (onAuthFailure) onAuthFailure();
        }
      } else {
        lastNotifiedKey = null;
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    });
    return () => {
      active = false;
      unsubscribeToken();
      unsubscribeAuth();
    };
  } catch (error) {
    console.error('onAuthStateChanged error:', error);
    if (onAuthFailure) onAuthFailure();
    return () => {
      active = false;
      unsubscribeToken();
    };
  }
};

export const googleSignIn = async (
  returnTarget: GoogleAuthReturnTarget = 'settings'
): Promise<{ user: User | null; accessToken: string } | { redirected: true } | { requiresTopLevel: true } | null> => {
  const auth = getFirebaseAuth();

  try {
    isSigningIn = true;

    if (window.cyberRabbitGoogle) {
      const browserCredential = await window.cyberRabbitGoogle.signIn();
      if (!browserCredential) return null;
      if (auth) {
        await signInWithCredential(
          auth,
          GoogleAuthProvider.credential(browserCredential.idToken, browserCredential.accessToken)
        );
      }
      cachedAccessToken = browserCredential.accessToken;
      const user = getCurrentGoogleUser();
      notifyTokenListeners(user, cachedAccessToken);
      return { user, accessToken: cachedAccessToken };
    }

    // Attempt Google Identity Services (GIS) token client request first (seamless web / Android WebView flow)
    try {
      const gsiResult = await requestGsiToken();
      return gsiResult;
    } catch (gsiErr) {
      console.warn('GIS token request notice, falling back to redirect auth:', gsiErr);
    }

    if (isEmbeddedInIframe()) {
      return { requiresTopLevel: true };
    }

    if (!auth) {
      throw new Error('Firebase 인증 설정을 초기화하지 못했습니다.');
    }

    savePendingRedirect(returnTarget);
    await signInWithRedirect(auth, getGoogleProvider());
    return { redirected: true };
  } catch (error: unknown) {
    clearPendingRedirect();
    const code = (error as { code?: string })?.code;
    if (code) {
      console.warn('Google sign-in notice:', code);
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
  lastRedirectError = null;
  lastRedirectSuccessNotice = null;
  pendingConvenienceDriveTab = false;
  notifyTokenListeners(null, null);
};

