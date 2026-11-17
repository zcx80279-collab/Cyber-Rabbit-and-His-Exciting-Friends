import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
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
  }
}

export const cancelGoogleSignIn = () => window.cyberRabbitGoogle?.cancel();

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.appdata',
] as const;

let cachedAuth: Auth | null = null;
let cachedProvider: GoogleAuthProvider | null = null;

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

// Flag to indicate if we are in the middle of a sign-in flow.
let isSigningIn = false;
// Cache the access token in memory only (never in localStorage or sessionStorage).
let cachedAccessToken: string | null = null;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
): (() => void) => {
  const auth = getFirebaseAuth();
  if (!auth) {
    if (onAuthFailure) onAuthFailure();
    return () => {};
  }
  try {
    return onAuthStateChanged(auth, async (user: User | null) => {
      if (user) {
        if (cachedAccessToken) {
          if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
        } else if (!isSigningIn) {
          cachedAccessToken = null;
          if (onAuthFailure) onAuthFailure();
        }
      } else {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    });
  } catch (error) {
    console.error('onAuthStateChanged error:', error);
    if (onAuthFailure) onAuthFailure();
    return () => {};
  }
};

export const googleSignIn = async (): Promise<{ user: User; accessToken: string } | null> => {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error('Firebase 인증 설정을 초기화하지 못했습니다.');
  }
  try {
    isSigningIn = true;
    const browserCredential = window.cyberRabbitGoogle ? await window.cyberRabbitGoogle.signIn() : null;
    const result = browserCredential
      ? await signInWithCredential(auth, GoogleAuthProvider.credential(browserCredential.idToken, browserCredential.accessToken))
      : await signInWithPopup(auth, getGoogleProvider());
    const credential = browserCredential || GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google 인증에서 액세스 토큰을 가져오지 못했습니다.');
    }

    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error: unknown) {
    console.error('Google sign-in failed:', (error as {code?: string})?.code || 'unknown');
    if ((error as {code?: string})?.code === 'auth/unauthorized-domain') {
      throw new Error(`현재 앱 주소(${window.location.hostname})가 Firebase의 Google 로그인 허용 목록에 없어요. Firebase 프로젝트의 인증 설정에서 허용 주소를 등록해야 해요.`);
    }
    throw error;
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
    await auth.signOut();
  }
  cachedAccessToken = null;
};
