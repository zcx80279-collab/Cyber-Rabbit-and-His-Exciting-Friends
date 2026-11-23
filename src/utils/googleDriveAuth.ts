import { Capacitor } from '@capacitor/core';
import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { getGoogleAuthManager } from './googleAuthManager';
import {
  getCachedWebAccessToken,
  setCachedWebAccessToken,
  subscribeWebAccessToken,
  type GoogleAccountProfile,
  type GoogleAuthPlatformKind,
} from './googleAuthPlatform';
import { getGoogleAuthTokenVault } from './googleAuthTokenVault';

export const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

let cachedFirebaseAuth: Auth | null = null;
function getFirebaseAuth(): Auth {
  if (!cachedFirebaseAuth) {
    const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    cachedFirebaseAuth = getAuth(app);
  }
  return cachedFirebaseAuth;
}

function buildWebDriveProvider(forceAccountSelect?: boolean): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    provider.addScope(scope);
  }
  if (forceAccountSelect) {
    provider.setCustomParameters({ prompt: 'select_account' });
  }
  return provider;
}

let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;

export interface GoogleDriveAuthSession {
  user: User | null;
  account?: GoogleAccountProfile | null;
  accessToken: string;
}

export interface GoogleDriveAuthStateSnapshot {
  user: User | null;
  account: GoogleAccountProfile | null;
  hasValidToken: boolean;
  platform: GoogleAuthPlatformKind;
}

type AuthStateListener = (state: GoogleDriveAuthStateSnapshot) => void;

const authListeners = new Set<AuthStateListener>();

function isElectronDesktopRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.cyberRabbitDesktop?.isDesktop) return true;
  try {
    return typeof navigator !== 'undefined' && /\bElectron\b/i.test(navigator.userAgent || '');
  } catch {
    return false;
  }
}

export function detectDriveAuthPlatform(): GoogleAuthPlatformKind {
  if (typeof window !== 'undefined' && window.cyberRabbitDesktop?.googleAuth) {
    return 'windows-electron';
  }
  if (isElectronDesktopRuntime()) {
    return 'windows-electron';
  }
  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      return 'android-native';
    }
  } catch {
    // Non-Capacitor runtime
  }
  return 'web-firebase';
}

function hasValidInMemoryToken(): boolean {
  if (cachedAccessToken && Date.now() < cachedTokenExpiresAt - 30_000) {
    return true;
  }
  if (detectDriveAuthPlatform() === 'web-firebase') {
    const webToken = getCachedWebAccessToken();
    if (webToken?.accessToken) {
      cachedAccessToken = webToken.accessToken;
      cachedTokenExpiresAt = webToken.expiresAt;
      return true;
    }
  }
  return false;
}

export function getCurrentGoogleUser(): User | null {
  try {
    return getFirebaseAuth().currentUser;
  } catch {
    return null;
  }
}

export function getCurrentGoogleAccountInfo(): GoogleAccountProfile | null {
  const managerState = getGoogleAuthManager().getState();
  if (managerState.account?.email) {
    return managerState.account;
  }
  const fbUser = getCurrentGoogleUser();
  if (fbUser?.email) {
    return {
      email: fbUser.email,
      displayName: fbUser.displayName || fbUser.email.split('@')[0] || 'Google 사용자',
      photoUrl: fbUser.photoURL || undefined,
    };
  }
  return null;
}

function getCurrentAuthSnapshot(): GoogleDriveAuthStateSnapshot {
  return {
    user: getCurrentGoogleUser(),
    account: getCurrentGoogleAccountInfo(),
    hasValidToken: hasValidInMemoryToken(),
    platform: detectDriveAuthPlatform(),
  };
}

function emitAuthState(): void {
  const snapshot = getCurrentAuthSnapshot();
  for (const listener of authListeners) {
    try {
      listener(snapshot);
    } catch (err) {
      console.warn('[GoogleDriveAuth] Listener error:', err);
    }
  }
}

export function subscribeGoogleDriveAuth(listener: AuthStateListener): () => void {
  authListeners.add(listener);
  listener(getCurrentAuthSnapshot());
  return () => {
    authListeners.delete(listener);
  };
}

let authObserverInitialized = false;

/**
 * Initializes auth state observers without opening any login popup.
 * Web OAuth access tokens stay strictly in memory (never in localStorage or sessionStorage).
 * Windows (Electron) and Android (Capacitor) tokens are protected inside CyberRabbitSecureAuthDB / native OS vault.
 */
export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
): (() => void) => {
  const cleanups: Array<() => void> = [];
  const platform = detectDriveAuthPlatform();

  const unsubWebToken = subscribeWebAccessToken((token, expiresAt) => {
    if (detectDriveAuthPlatform() !== 'web-firebase') return;
    cachedAccessToken = token;
    cachedTokenExpiresAt = expiresAt;
    emitAuthState();
  });
  cleanups.push(unsubWebToken);

  const authManager = getGoogleAuthManager();
  const unsubManager = authManager.subscribe((state) => {
    if (state.status === 'disconnected') {
      cachedAccessToken = null;
      cachedTokenExpiresAt = 0;
    } else if (state.status === 'connected' && !state.needsReauth && platform !== 'web-firebase') {
      // Hydrate in-memory cache silently from encrypted vault if present
      void getGoogleAuthTokenVault()
        .readToken(platform)
        .then((res) => {
          if (res.status === 'valid' && res.payload?.accessToken) {
            cachedAccessToken = res.payload.accessToken;
            cachedTokenExpiresAt = res.payload.expiresAt;
            emitAuthState();
          }
        })
        .catch(() => {});
    }
    emitAuthState();
  });
  cleanups.push(unsubManager);

  if (platform === 'web-firebase' && !authObserverInitialized) {
    authObserverInitialized = true;
    try {
      const auth = getFirebaseAuth();
      const unsubFirebase = onAuthStateChanged(auth, async (user: User | null) => {
        if (user) {
          if (hasValidInMemoryToken() && cachedAccessToken) {
            if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
          } else if (!isSigningIn) {
            cachedAccessToken = null;
            cachedTokenExpiresAt = 0;
            if (onAuthFailure) onAuthFailure();
          }
        } else {
          cachedAccessToken = null;
          cachedTokenExpiresAt = 0;
          setCachedWebAccessToken(null);
          if (onAuthFailure) onAuthFailure();
        }
        emitAuthState();
      });
      cleanups.push(unsubFirebase);
    } catch {
      // Ignore Firebase observer error in unsupported test environments
    }
  } else if (platform !== 'web-firebase') {
    // Hydrate existing encrypted vault token silently without triggering any login popup
    void getGoogleAuthTokenVault()
      .readToken(platform)
      .then((res) => {
        if (res.status === 'valid' && res.payload?.accessToken) {
          cachedAccessToken = res.payload.accessToken;
          cachedTokenExpiresAt = res.payload.expiresAt;
          emitAuthState();
        }
      })
      .catch(() => {});
  }

  return () => {
    for (const fn of cleanups) {
      try {
        fn();
      } catch {}
    }
  };
};

function requestTokenViaGisPopup(loginHint?: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      reject(new Error('브라우저 환경에서만 Google 인증을 사용할 수 있어요.'));
      return;
    }

    const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId;
    if (!clientId) {
      reject(new Error('Google OAuth Client ID가 설정되어 있지 않아요.'));
      return;
    }

    const runTokenClient = () => {
      try {
        const googleObj = (window as any).google;
        if (!googleObj?.accounts?.oauth2?.initTokenClient) {
          reject(new Error('Google 인증 스크립트를 불러오지 못했어요.'));
          return;
        }
        const tokenClient = googleObj.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: SCOPES.join(' '),
          hint: loginHint,
          callback: (response: {
            access_token?: string;
            expires_in?: number;
            error?: string;
            error_description?: string;
          }) => {
            if (response?.error || !response?.access_token) {
              reject(
                new Error(
                  response?.error_description ||
                    response?.error ||
                    'Google Drive 권한 승인이 취소되었거나 실패했어요.'
                )
              );
              return;
            }
            const expiresInSec = Number(response.expires_in) || 3500;
            cachedAccessToken = response.access_token;
            cachedTokenExpiresAt = Date.now() + expiresInSec * 1000;
            setCachedWebAccessToken(response.access_token, expiresInSec * 1000);
            emitAuthState();
            resolve(response.access_token);
          },
          error_callback: (err: { message?: string; type?: string }) => {
            reject(
              new Error(
                err?.message ||
                  (err?.type === 'popup_closed'
                    ? 'Google 로그인 창이 닫혔어요.'
                    : 'Google 로그인 팝업을 열지 못했어요.')
              )
            );
          },
        });
        tokenClient.requestAccessToken({ prompt: '' });
      } catch (err: any) {
        reject(new Error(err?.message || 'Google 토큰 요청 중 오류가 발생했어요.'));
      }
    };

    if ((window as any).google?.accounts?.oauth2?.initTokenClient) {
      runTokenClient();
      return;
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[data-cyber-gis-client="true"]'
    );
    if (existingScript) {
      existingScript.addEventListener('load', runTokenClient, { once: true });
      existingScript.addEventListener(
        'error',
        () => reject(new Error('Google 인증 스크립트 로드에 실패했어요.')),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.cyberGisClient = 'true';
    script.onload = runTokenClient;
    script.onerror = () => reject(new Error('Google 인증 스크립트 로드에 실패했어요.'));
    document.head.appendChild(script);
  });
}

async function readNativeOrElectronTokenSilently(
  platform: 'windows-electron' | 'android-native'
): Promise<string | null> {
  if (hasValidInMemoryToken() && cachedAccessToken) {
    return cachedAccessToken;
  }

  const vault = getGoogleAuthTokenVault();
  const vaultRead = await vault.readToken(platform).catch(() => null);
  if (vaultRead?.status === 'valid' && vaultRead.payload?.accessToken) {
    cachedAccessToken = vaultRead.payload.accessToken;
    cachedTokenExpiresAt = vaultRead.payload.expiresAt;
    emitAuthState();
    return cachedAccessToken;
  }

  // Ask native platform driver to silently inspect / refresh token (never shows login UI)
  if (platform === 'windows-electron' && typeof window !== 'undefined' && window.cyberRabbitDesktop?.googleAuth) {
    try {
      const raw = await window.cyberRabbitDesktop.googleAuth.getStatus({ verifyDrive: false });
      if (
        raw?.status === 'connected' &&
        !raw.needsReauth &&
        raw.vaultToken?.accessToken &&
        Number.isFinite(raw.vaultToken.expiresAt)
      ) {
        if (raw.account?.email) {
          await vault.saveToken({
            platform: 'windows-electron',
            accessToken: raw.vaultToken.accessToken,
            expiresAt: raw.vaultToken.expiresAt,
            account: raw.account,
            driveAccess: raw.driveAccess,
            savedAt: new Date().toISOString(),
          });
        }
        cachedAccessToken = raw.vaultToken.accessToken;
        cachedTokenExpiresAt = raw.vaultToken.expiresAt;
        emitAuthState();
        return cachedAccessToken;
      }
    } catch {
      return null;
    }
  }

  if (platform === 'android-native') {
    try {
      await getGoogleAuthManager().initialize({ verifyDrive: false });
      const refreshedVault = await vault.readToken('android-native').catch(() => null);
      if (refreshedVault?.status === 'valid' && refreshedVault.payload?.accessToken) {
        cachedAccessToken = refreshedVault.payload.accessToken;
        cachedTokenExpiresAt = refreshedVault.payload.expiresAt;
        emitAuthState();
        return cachedAccessToken;
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Initiates Google Sign-In only when explicitly invoked by a user action.
 * Uses platform-native auth on Windows Electron (system browser PKCE) and Android (Credential Manager),
 * and Firebase/GIS OAuth2 on Web. Reuses valid tokens when available.
 */
export const googleSignIn = async (options?: {
  forceAccountSelect?: boolean;
}): Promise<GoogleDriveAuthSession | null> => {
  const platform = detectDriveAuthPlatform();

  if (!options?.forceAccountSelect) {
    const existingToken = await getAccessToken();
    if (existingToken) {
      return {
        user: getCurrentGoogleUser(),
        account: getCurrentGoogleAccountInfo(),
        accessToken: existingToken,
      };
    }
  }

  if (platform === 'windows-electron' || platform === 'android-native') {
    isSigningIn = true;
    try {
      const authManager = getGoogleAuthManager();
      const currentState = authManager.getState();
      const ok =
        !options?.forceAccountSelect && currentState.status === 'reauth-required'
          ? await authManager.verifyDriveAccess()
          : await authManager.signIn();

      if (!ok) {
        const after = authManager.getState();
        throw new Error(
          after.lastError ||
            after.lastNotice ||
            'Google 로그인이 취소되었거나 완료되지 않았어요.'
        );
      }

      const token = await readNativeOrElectronTokenSilently(platform);
      if (!token) {
        throw new Error('Google Drive 액세스 토큰을 확보하지 못했어요.');
      }
      emitAuthState();
      return {
        user: getCurrentGoogleUser(),
        account: authManager.getState().account,
        accessToken: token,
      };
    } finally {
      isSigningIn = false;
    }
  }

  // Web runtime: Firebase Auth popup + GIS OAuth2 token fallback
  const auth = getFirebaseAuth();
  try {
    isSigningIn = true;
    const provider = buildWebDriveProvider(options?.forceAccountSelect);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Firebase Auth에서 Google Drive 액세스 토큰을 받지 못했어요.');
    }

    const ttlMs = 55 * 60 * 1000;
    cachedAccessToken = credential.accessToken;
    cachedTokenExpiresAt = Date.now() + ttlMs;
    setCachedWebAccessToken(credential.accessToken, ttlMs);
    emitAuthState();
    void getGoogleAuthManager().initialize({ verifyDrive: false });

    return {
      user: result.user,
      account: getCurrentGoogleAccountInfo(),
      accessToken: cachedAccessToken,
    };
  } catch (firebaseErr: any) {
    const code = String(firebaseErr?.code || '');
    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request'
    ) {
      throw new Error('Google 로그인이 취소되었어요.');
    }

    try {
      const token = await requestTokenViaGisPopup(auth.currentUser?.email || undefined);
      return {
        user: auth.currentUser,
        account: getCurrentGoogleAccountInfo(),
        accessToken: token,
      };
    } catch {
      console.error('[GoogleDriveAuth] Sign in error:', firebaseErr);
      throw new Error(
        firebaseErr?.message || 'Google 로그인에 실패했어요. 팝업 차단 여부를 확인해 주세요.'
      );
    }
  } finally {
    isSigningIn = false;
  }
};

/**
 * Returns an active OAuth access token if available without opening any UI popup.
 */
export const getAccessToken = async (): Promise<string | null> => {
  const platform = detectDriveAuthPlatform();
  if (platform === 'windows-electron' || platform === 'android-native') {
    return readNativeOrElectronTokenSilently(platform);
  }
  if (hasValidInMemoryToken() && cachedAccessToken) {
    return cachedAccessToken;
  }
  return null;
};

export const ensureGoogleDriveAccessToken = async (options?: {
  interactive?: boolean;
}): Promise<string | null> => {
  const existing = await getAccessToken();
  if (existing) return existing;
  if (options?.interactive === false) {
    return null;
  }
  const signedIn = await googleSignIn();
  return signedIn?.accessToken ?? null;
};

export const invalidateCachedAccessToken = (): void => {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
  setCachedWebAccessToken(null);
  const platform = detectDriveAuthPlatform();
  if (platform === 'windows-electron' || platform === 'android-native') {
    void getGoogleAuthTokenVault().clearToken(platform).catch(() => {});
  }
  emitAuthState();
};

export const logout = async (): Promise<void> => {
  try {
    await getGoogleAuthManager().disconnect();
  } catch (err) {
    console.warn('[GoogleDriveAuth] Disconnect warning:', err);
  }
  try {
    const auth = getFirebaseAuth();
    if (auth.currentUser) {
      await auth.signOut();
    }
  } catch {
    // Ignore web signOut errors on native platforms
  } finally {
    cachedAccessToken = null;
    cachedTokenExpiresAt = 0;
    setCachedWebAccessToken(null);
    emitAuthState();
  }
};
