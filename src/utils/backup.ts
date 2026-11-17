import {isRetiredStorageKey} from './retiredFeatures';
import { initImageDB } from './imageStorage';

/** Serialize every top-level field without constructing one giant JSON string. */
export function createBackupBlob(payload: Record<string, unknown>): Blob {
  const parts: BlobPart[] = [];
  const active = new WeakSet<object>();
  const append = (value: unknown) => {
    if (value === null || typeof value !== 'object') {
      parts.push(JSON.stringify(value) ?? 'null'); return;
    }
    if (active.has(value)) throw new Error('백업 데이터에 순환 참조가 있어요.');
    active.add(value);
    if (Array.isArray(value)) {
      parts.push('[');
      value.forEach((item, index) => { if (index) parts.push(','); append(item); });
      parts.push(']');
    } else {
      parts.push('{');
      let first = true;
      for (const [key, item] of Object.entries(value)) {
        if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue;
        if (!first) parts.push(','); first = false;
        parts.push(JSON.stringify(key), ':'); append(item);
      }
      parts.push('}');
    }
    active.delete(value);
  };
  append(payload);
  return new Blob(parts, { type: 'application/json' });
}

/** Keep the URL alive long enough for the browser to start consuming it. */
export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.hidden = true;
  document.body.appendChild(anchor);
  try { anchor.click(); } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

/**
 * Mobile/Tablet native share support via Web Share API with graceful download fallback.
 * Allows easy sharing across PC, tablets, and phones (AirDrop, KakaoTalk, Drive, etc.)
 */
export async function shareOrDownloadBlob(
  blob: Blob,
  name: string
): Promise<{ method: 'share' | 'download'; success: boolean }> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], name, { type: 'application/json' });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'Cyber Rabbit OS 백업 파일',
          text: 'Cyber Rabbit OS 데이터 백업 파일입니다. 다른 기기(PC, 태블릿, 모바일)에서 복원할 수 있습니다.',
        });
        return { method: 'share', success: true };
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { method: 'share', success: true };
      }
      console.warn('Web Share failed, falling back to download:', err);
    }
  }
  downloadBlob(blob, name);
  return { method: 'download', success: true };
}

export const isAppStorageKey = (key: string) =>
  !isRetiredStorageKey(key) && (/^(omnis_|siriana_|desktop_)/.test(key) ||
  key === 'active_window_tab' || key === 'active_window_view_mode');

export async function exportImageAssets(): Promise<Array<{ key: string; dataUrl: string }>> {
  const db = await initImageDB();
  const records = await new Promise<Array<{ key: string; blob: Blob }>>((resolve, reject) => {
    const records: Array<{ key: string; blob: Blob }> = [];
    const tx = db.transaction('images', 'readonly');
    const req = tx.objectStore('images').openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      if (typeof cursor.key === 'string' && cursor.value instanceof Blob) records.push({key: cursor.key, blob: cursor.value});
      cursor.continue();
    };
    tx.oncomplete = () => resolve(records);
    tx.onabort = tx.onerror = () => reject(tx.error || new Error('이미지 백업을 읽지 못했어요.'));
  });
  const assets: Array<{key: string; dataUrl: string}> = [];
  for (const record of records) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(record.blob);
    });
    assets.push({ key: record.key, dataUrl });
  }
  return assets;
}

export async function restoreImageAssets(raw: unknown): Promise<void> {
  if (raw === undefined) return; // Older backups did not include image assets.
  if (!Array.isArray(raw)) throw new Error('백업 이미지 형식이 올바르지 않아요.');
  const assets = raw.map(asset => {
    if (!asset || typeof asset.key !== 'string' || typeof asset.dataUrl !== 'string') throw new Error('백업 미디어 데이터가 올바르지 않아요.');
    const image = /^data:image\/[^;,]+;base64,/.test(asset.dataUrl);
    const audio = asset.key.startsWith('audio_') && /^data:(audio\/[^;,]+|application\/octet-stream);base64,/.test(asset.dataUrl);
    if (!image && !audio) throw new Error('백업 미디어 형식이 올바르지 않아요.');
    const [header, body] = asset.dataUrl.split(',');
    const binary = atob(body);
    const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
    return { key: asset.key, blob: new Blob([bytes], {type: header.slice(5).split(';')[0]}) };
  });
  const db = await initImageDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('images', 'readwrite');
    for (const asset of assets) tx.objectStore('images').put(asset.blob, asset.key);
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error || new Error('백업 이미지를 복원하지 못했어요.'));
  });
}
