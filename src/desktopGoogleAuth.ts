import {initializeApp} from 'firebase/app';
import {
  browserSessionPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  setPersistence,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';
import {GOOGLE_DRIVE_SCOPES, tryCloseAuthWindow} from './utils/googleIdentity';

const status = document.getElementById('status')!;
const signIn = document.getElementById('sign-in') as HTMLButtonElement;
const cancel = document.getElementById('cancel') as HTMLButtonElement;
const auth = getAuth(initializeApp(firebaseConfig, 'desktop-browser-login'));
const PENDING_KEY = 'magicrabbit_desktop_google_redirect';
let ended = false;

const send = (action: string, value: object) => fetch(`./${action}`, {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(value),
}).then(response => { if (!response.ok) throw new Error('PC앱 연결이 만료되었습니다. 앱에서 다시 연결해 주세요.'); });

function buildProvider() {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) provider.addScope(scope);
  provider.setCustomParameters({prompt: 'select_account'});
  return provider;
}

async function bootstrap() {
  try {
    await setPersistence(auth, browserSessionPersistence);
    const pending = sessionStorage.getItem(PENDING_KEY) === '1';
    const result = await getRedirectResult(auth);

    if (result) {
      sessionStorage.removeItem(PENDING_KEY);
      if (ended) return;
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error('Google 드라이브 연결 권한을 받지 못했습니다.');
      }
      await send('complete', {accessToken: credential.accessToken, idToken: credential.idToken || null});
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
      return;
    }

    if (pending) {
      sessionStorage.removeItem(PENDING_KEY);
      status.textContent = 'Google 계정 선택 후 돌아왔지만 브라우저 서드파티 쿠키 차단으로 인증 정보를 읽지 못했습니다. 서드파티 쿠키를 허용한 뒤 다시 시도해 주세요.';
      signIn.disabled = false;
      return;
    }

    if (!ended) {
      signIn.disabled = false;
      status.textContent = '로그인할 계정을 선택해 주세요.';
    }
  } catch (error) {
    sessionStorage.removeItem(PENDING_KEY);
    if (ended) return;
    const code = (error as {code?: string})?.code;
    status.textContent = code === 'auth/unauthorized-domain'
      ? 'Firebase에서 PC앱 주소를 허용해야 합니다.\nAuthentication → Settings → Authorized domains에 localhost를 추가한 뒤 앱에서 다시 연결해 주세요.'
      : (error as Error).message || 'Google 로그인에 실패했습니다. 앱에서 다시 연결해 주세요.';
    await send('fail', {code: code || 'unknown'}).catch(() => {});
    await signOut(auth).catch(() => {});
    ended = true;
    signIn.disabled = true;
    cancel.disabled = true;
  }
}

void bootstrap();

signIn.addEventListener('click', async () => {
  if (ended) return;
  signIn.disabled = true;
  status.textContent = 'Google 계정 선택 페이지로 이동하고 있습니다…';
  try {
    sessionStorage.setItem(PENDING_KEY, '1');
    await signInWithRedirect(auth, buildProvider());
  } catch (error) {
    sessionStorage.removeItem(PENDING_KEY);
    if (ended) return;
    const code = (error as {code?: string})?.code;
    status.textContent = code === 'auth/unauthorized-domain'
      ? 'Firebase에서 PC앱 주소를 허용해야 합니다.\nAuthentication → Settings → Authorized domains에 localhost를 추가한 뒤 앱에서 다시 연결해 주세요.'
      : (error as Error).message || 'Google 로그인에 실패했습니다. 앱에서 다시 연결해 주세요.';
    await send('fail', {code: code || 'unknown'}).catch(() => {});
    await signOut(auth).catch(() => {});
    ended = true;
    cancel.disabled = true;
  }
});

cancel.addEventListener('click', async () => {
  ended = true;
  sessionStorage.removeItem(PENDING_KEY);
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
