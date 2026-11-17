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
import {GOOGLE_DRIVE_SCOPES} from './utils/googleIdentity';

const status = document.getElementById('status')!;
const signIn = document.getElementById('sign-in') as HTMLButtonElement;
const cancel = document.getElementById('cancel') as HTMLButtonElement;
const auth = getAuth(initializeApp(firebaseConfig, 'mobile-browser-login'));
let ended = false;

const send = (action: string, value: object) => fetch(`./${action}`, {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify(value),
}).then(response => {
  if (!response.ok) throw new Error('앱 연결이 만료되었습니다. 앱에서 다시 연결해 주세요.');
});

const provider = () => {
  const value = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) value.addScope(scope);
  value.setCustomParameters({prompt: 'select_account'});
  return value;
};

const fail = async (error: unknown) => {
  if (ended) return;
  const code = (error as {code?: string})?.code || 'unknown';
  status.textContent = code === 'auth/unauthorized-domain'
    ? 'Firebase에서 앱 로그인 주소를 허용해야 합니다. 앱에서 다시 연결해 주세요.'
    : (error as Error)?.message || 'Google 로그인에 실패했습니다. 앱에서 다시 연결해 주세요.';
  await send('fail', {code}).catch(() => {});
  ended = true;
  signIn.disabled = true;
  cancel.disabled = true;
  await signOut(auth).catch(() => {});
};

const prepare = async () => {
  try {
    await setPersistence(auth, browserSessionPersistence);
    const result = await getRedirectResult(auth);
    if (result) {
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) throw new Error('Google 드라이브 연결 권한을 받지 못했습니다.');
      await send('complete', {
        accessToken: credential.accessToken,
        idToken: credential.idToken || null,
      });
      ended = true;
      signIn.disabled = true;
      cancel.disabled = true;
      status.textContent = '로그인 정보를 앱에 전달했습니다. 앱으로 돌아가 주세요. 이 탭은 닫아도 됩니다.';
      await signOut(auth).catch(() => {});
      return;
    }
    if (!ended) {
      signIn.disabled = false;
      status.textContent = '로그인할 계정을 선택해 주세요.';
    }
  } catch (error) {
    await fail(error);
  }
};

signIn.addEventListener('click', async () => {
  signIn.disabled = true;
  status.textContent = 'Google 계정 선택 화면으로 이동하고 있어요.';
  try {
    await signInWithRedirect(auth, provider());
  } catch (error) {
    await fail(error);
  }
});

cancel.addEventListener('click', async () => {
  ended = true;
  signIn.disabled = true;
  cancel.disabled = true;
  await send('cancel', {}).catch(() => {});
  await signOut(auth).catch(() => {});
  status.textContent = '연결을 취소했습니다. 이 탭은 닫아도 됩니다.';
});

void prepare();
