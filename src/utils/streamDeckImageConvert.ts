const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

export const DEFAULT_WEBP_QUALITY = 0.92;

export type PngToWebpConverter = (pngBytes: Uint8Array, quality: number) => Promise<Uint8Array>;

export interface PngToWebpOptions {
  quality?: number;
  converter?: PngToWebpConverter;
}

let testingConverterOverride: PngToWebpConverter | null = null;

export function setPngToWebpConverterForTesting(converter: PngToWebpConverter | null): void {
  testingConverterOverride = converter;
}

export function isValidPngBytes(bytes: Uint8Array): boolean {
  if (!(bytes instanceof Uint8Array) || bytes.length < 24) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

export function isValidWebpBytes(bytes: Uint8Array): boolean {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) return false;
  // RIFF....WEBP
  return (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}

export function detectIconImageFormat(bytes: Uint8Array): 'png' | 'webp' | 'other' {
  if (isValidPngBytes(bytes)) return 'png';
  if (isValidWebpBytes(bytes)) return 'webp';
  return 'other';
}

export function replacePngExtensionWithWebp(fileName: string): string {
  const trimmed = fileName.trim();
  if (!trimmed) return 'icon.webp';
  if (/\.png$/i.test(trimmed)) {
    return trimmed.replace(/\.png$/i, '.webp');
  }
  return trimmed;
}

export function bytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  const base64 = btoa(binary);
  return `data:${mimeType};base64,${base64}`;
}

async function encodeSourceToWebpBlob(
  source: CanvasImageSource,
  width: number,
  height: number,
  quality: number
): Promise<Blob> {
  const safeWidth = Math.max(1, Math.round(width));
  const safeHeight = Math.max(1, Math.round(height));

  if (
    typeof OffscreenCanvas !== 'undefined' &&
    typeof OffscreenCanvas.prototype.convertToBlob === 'function'
  ) {
    const canvas = new OffscreenCanvas(safeWidth, safeHeight);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, safeWidth, safeHeight);
      ctx.drawImage(source, 0, 0, safeWidth, safeHeight);
      return await canvas.convertToBlob({ type: 'image/webp', quality });
    }
  }

  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = safeWidth;
    canvas.height = safeHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('캔버스 2D 컨텍스트를 초기화하지 못했습니다.');
    }
    ctx.clearRect(0, 0, safeWidth, safeHeight);
    ctx.drawImage(source, 0, 0, safeWidth, safeHeight);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('WebP 인코딩에 실패했습니다.'));
        },
        'image/webp',
        quality
      );
    });
  }

  throw new Error('현재 환경에서 WebP 캔버스 변환을 사용할 수 없습니다.');
}

async function convertPngBytesToWebpInBrowser(
  pngBytes: Uint8Array,
  quality: number
): Promise<Uint8Array> {
  if (typeof Blob === 'undefined') {
    throw new Error('현재 환경에서 PNG를 WebP로 변환할 수 없습니다.');
  }

  const copy = new Uint8Array(pngBytes.byteLength);
  copy.set(pngBytes);
  const sourceBlob = new Blob([copy], { type: 'image/png' });

  let webpBlob: Blob;

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(sourceBlob);
    try {
      webpBlob = await encodeSourceToWebpBlob(bitmap, bitmap.width, bitmap.height, quality);
    } finally {
      if (typeof bitmap.close === 'function') {
        bitmap.close();
      }
    }
  } else if (
    typeof Image !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    const objectUrl = URL.createObjectURL(sourceBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('PNG 이미지를 디코딩하지 못했습니다.'));
        el.src = objectUrl;
      });
      webpBlob = await encodeSourceToWebpBlob(
        img,
        img.naturalWidth || img.width,
        img.naturalHeight || img.height,
        quality
      );
    } finally {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
    }
  } else {
    throw new Error('현재 환경에서 PNG 이미지 디코딩을 지원하지 않습니다.');
  }

  const webpBytes = new Uint8Array(await webpBlob.arrayBuffer());
  if (webpBlob.type !== 'image/webp' || !isValidWebpBytes(webpBytes)) {
    throw new Error('현재 브라우저 환경에서 WebP 자동 변환을 지원하지 않습니다.');
  }
  return webpBytes;
}

export async function convertPngBytesToWebp(
  pngBytes: Uint8Array,
  options?: PngToWebpOptions
): Promise<Uint8Array> {
  if (!isValidPngBytes(pngBytes)) {
    throw new Error('유효한 PNG 이미지 데이터가 아닙니다.');
  }

  const quality =
    typeof options?.quality === 'number' && Number.isFinite(options.quality)
      ? Math.max(0.1, Math.min(1, options.quality))
      : DEFAULT_WEBP_QUALITY;

  const customConverter = options?.converter ?? testingConverterOverride;
  if (customConverter) {
    const converted = await customConverter(pngBytes, quality);
    if (!isValidWebpBytes(converted)) {
      throw new Error('PNG → WebP 변환 결과가 유효한 WebP 형식이 아닙니다.');
    }
    return converted;
  }

  return await convertPngBytesToWebpInBrowser(pngBytes, quality);
}
