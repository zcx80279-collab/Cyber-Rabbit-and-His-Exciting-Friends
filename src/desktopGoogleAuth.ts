import {initializeApp} from 'firebase/app';
import {getAuth, GoogleAuthProvider, inMemoryPersistence, setPersistence, signInWithPopup, signOut} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';
import {GOOGLE_DRIVE_SCOPES} from './utils/googleIdentity';

const status = document.getElementById('status')!;
const signIn = document.getElementById('sign-in') as HTMLButtonElement;
const cancel = document.getElementById('cancel') as HTMLButtonElement;
const auth = getAuth(initializeApp(firebaseConfig, 'desktop-browser-login'));
let ended = false;
const send = (action: string, value: object) => fetch(`./${action}`, {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(value),
}).then(response => { if (!response.ok) throw new Error('PC앱 연결이 만료되었습니다. 앱에서 다시 연결해 주세요.'); });

setPersistence(auth, inMemoryPersistence).then(() => {
  if (!ended) { signIn.disabled = false; status.textContent = '로그인할 계정을 선택해 주세요.'; }
}).catch(() => { status.textContent = '로그인을 준비하지 못했습니다. 앱에서 다시 연결해 주세요.'; });

signIn.addEventListener('click', async () => {
  signIn.disabled = true;
  status.textContent = 'Google 로그인 창에서 계정을 선택하고 연결을 허용해 주세요.';
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) provider.addScope(scope);
  provider.setCustomParameters({prompt: 'select_account'});
  try {
    const result = await signInWithPopup(auth, provider);
    if (ended) return;
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) throw new Error('Google 드라이브 연결 권한을 받지 못했습니다.');
    await send('complete', {accessToken: credential.accessToken, idToken: credential.idToken || null});
    ended = true;
    cancel.disabled = true;
    status.textContent = '로그인 정보를 PC앱에 전달했습니다. 앱에서 연결 결과를 확인해 주세요. 이 탭은 닫아도 됩니다.';
  } catch (error) {
    if (ended) return;
    const code = (error as {code?: string})?.code;
    status.textContent = code === 'auth/unauthorized-domain'
      ? 'Firebase에서 PC앱 주소를 허용해야 합니다.\nAuthentication → Settings → Authorized domains에 localhost를 추가한 뒤 앱에서 다시 연결해 주세요.'
      : code === 'auth/popup-blocked'
      ? '브라우저가 로그인 창을 차단했습니다. 팝업을 허용한 뒤 앱에서 다시 연결해 주세요.'
      : (error as Error).message || 'Google 로그인에 실패했습니다. 앱에서 다시 연결해 주세요.';
    await send('fail', {code: code || 'unknown'}).catch(() => {});
    ended = true;
    cancel.disabled = true;
  } finally { await signOut(auth).catch(() => {}); }
});
cancel.addEventListener('click', async () => {
  ended = true;
  signIn.disabled = true;
  cancel.disabled = true;
  await send('cancel', {}).catch(() => {});
  await signOut(auth).catch(() => {});
  status.textContent = '연결을 취소했습니다. 이 탭은 닫아도 됩니다.';
});
