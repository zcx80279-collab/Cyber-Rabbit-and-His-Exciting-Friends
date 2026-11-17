const form = document.getElementById('connection');
const token = document.getElementById('token');
const status = document.getElementById('status');
function setBusy(busy) { for (const button of document.querySelectorAll('button')) button.disabled = busy; }
document.getElementById('guide').addEventListener('click', () => window.updateConnection.openGuide());
form.addEventListener('submit', async event => {
  event.preventDefault();
  setBusy(true); status.textContent = '연결을 확인하고 있어요…';
  try {
    const result = await window.updateConnection.save(token.value.trim());
    status.textContent = result.ok ? '연결했어요. 새 버전을 확인합니다.' : result.error;
    if (result.ok) token.value = '';
  } catch { status.textContent = '연결하지 못했어요. 잠시 후 다시 시도해 주세요.'; }
  finally { setBusy(false); }
});
document.getElementById('disconnect').addEventListener('click', async () => {
  setBusy(true);
  try {
    const result = await window.updateConnection.disconnect();
    token.value = ''; status.textContent = result.ok ? '업데이트 연결을 해제했어요.' : '현재 작업이 끝난 뒤 다시 시도해 주세요.';
  } catch { status.textContent = '연결을 해제하지 못했어요.'; }
  finally { setBusy(false); }
});
