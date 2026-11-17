import {Capacitor, registerPlugin} from '@capacitor/core';
import {installMobileFetch} from './transport';

export function installAndroidRuntime(native: any) {
  const folder = async (action: string, args: object = {}) => (await native.folder({action, ...args})).value;
  window.cyberRabbitBackup = Object.freeze({
    current: () => folder('current'), select: () => folder('select'),
    stat: (id: string, name: string) => folder('stat', {id, name}), list: (id: string) => folder('list', {id}),
    read: (id: string, name: string) => folder('read', {id, name}), write: (id: string, name: string, content: string) => folder('write', {id, name, content}),
  });
  window.cyberRabbitGoogle = Object.freeze({
    signIn: () => native.googleSignIn(), cancel: async () => { await native.cancelGoogle(); return true; },
  });
  installMobileFetch();
  // Android WebView cannot download blob: URLs itself. Use the system save dialog.
  const click = HTMLAnchorElement.prototype.click;
  const exportAnchor = async (anchor: HTMLAnchorElement) => {
    try {
      const blob = await fetch(anchor.href).then(response => response.blob());
      if (blob.size > 256 * 1024 * 1024) throw new Error('파일이 너무 큽니다. 구글 드라이브 백업을 이용해 주세요.');
      const content = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onerror = reject;
        reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.readAsDataURL(blob);
      });
      await native.exportFile({name: anchor.download || 'CyberRabbitOS-backup.json', mime: blob.type || 'application/octet-stream', content});
    } catch (error) { alert(`파일 저장 실패: ${(error as Error).message}`); }
  };
  HTMLAnchorElement.prototype.click = function () {
    if (this.download && this.href.startsWith('blob:')) { void exportAnchor(this); return; }
    click.call(this);
  };
  document.addEventListener('click', event => {
    const anchor = (event.target as Element)?.closest?.('a[download]') as HTMLAnchorElement | null;
    if (anchor?.href.startsWith('blob:')) { event.preventDefault(); void exportAnchor(anchor); }
  });
  document.documentElement.dataset.platform = 'android';
}

if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
  installAndroidRuntime(registerPlugin('RabbitNative'));
}
