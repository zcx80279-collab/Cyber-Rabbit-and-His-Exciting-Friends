import {initializeApp} from 'firebase/app';
import {
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';
import {classifyDesktopGoogleAuthError} from './utils/desktopGoogleAuthError';
import {GOOGLE_DRIVE_SCOPES, tryCloseAuthWindow} from './utils/googleIdentity';

const status = document.getElementById('status')!;
const signIn = document.getElementById('sign-in') as HTMLButtonElement;
const cancel = document.getElementById('cancel') as HTMLButtonElement;

// Use inMemoryPersistence + signInWithPopup so the one-time localhost broker tab
// never depends on third-party cookies or cross-origin redirect storage partitioning.
const app = initializeApp(firebaseConfig, 'desktop-browser-login');
const auth = initializeAuth(app, {
  persistence: inMemoryPersistence,
  popupRedirectResolver: browserPopupRedirectResolver,
});

let ended = false;
let signingIn = false;

const send = (action: string, value: object) => fetch(`./${action}`, {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify(value),
}).then(response => {
  if (!response.ok) {
    throw new Error('PC앱 연결이 만료되었습니다. 앱에서 다시 연결해 주세요.');
  }
});

function buildProvider() {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) provider.addScope(scope);
  provider.setCustomParameters({prompt: 'select_account consent'});
  return provider;
}

function bootstrap() {
  if (!ended) {
    signIn.disabled = false;
    status.textContent = '아래 버튼을 눌러 Google 계정을 선택해 주세요.';
  }
}

bootstrap();

signIn.addEventListener('click', () => {
  if (ended || signingIn) return;
  signingIn = true;
  signIn.disabled = true;
  status.textContent = 'Google 계정 선택 팝업을 열고 있습니다…';

  const startedAt = Date.now();
  // Call signInWithPopup synchronously inside the click handler so Chrome keeps user activation.
  void signInWithPopup(auth, buildProvider())
    .then(async result => {
      if (ended) return;
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        const missingTokenError = Object.assign(
          new Error('Google Drive 액세스 토큰이 응답에 포함되지 않았습니다.'),
          {code: 'auth/missing-access-token'}
        );
        throw missingTokenError;
      }

      status.textContent = '인증 정보를 PC앱으로 전달하고 있습니다…';
      await send('complete', {
        accessToken: credential.accessToken,
        idToken: credential.idToken || null,
      });

      ended = true;
      signIn.disabled = true;
      cancel.disabled = true;
      status.textContent = '로그인 정보를 PC앱에 전달했습니다. 인증 창을 자동으로 닫는 중입니다…';
      await signOut(auth).catch(() => {});
      tryCloseAuthWindow(window, {
        delayMs: 80,
        verifyDelayMs: 300,
        onBlocked: () => {
          status.textContent =
            '로그인 정보를 PC앱에 전달했습니다. 브라우저 정책으로 자동 닫기가 제한되어 있으니 이 탭을 직접 닫아 주세요.';
        },
      });
    })
    .catch(async error => {
      if (ended) return;
      const classified = classifyDesktopGoogleAuthError(error, {
        elapsedMs: Date.now() - startedAt,
      });
      status.textContent = classified.userMessage;
      await signOut(auth).catch(() => {});

      if (classified.retryable) {
        signIn.disabled = false;
        return;
      }

      await send('fail', {
        code: classified.code,
        detail: classified.detail,
      }).catch(() => {});
      ended = true;
      signIn.disabled = true;
      cancel.disabled = true;
    })
    .finally(() => {
      signingIn = false;
    });
});

cancel.addEventListener('click', async () => {
  if (ended) return;
  ended = true;
  signIn.disabled = true;
  cancel.disabled = true;
  await send('cancel', {}).catch(() => {});
  await signOut(auth).catch(() => {});
  status.textContent = '연결을 취소했습니다. 인증 창을 닫는 중입니다…';
  tryCloseAuthWindow(window, {
    delayMs: 80,
    verifyDelayMs: 300,
    onBlocked: () => {
      status.textContent = '연결을 취소했습니다. 이 탭은 닫아도 됩니다.';
    },
  });
});
