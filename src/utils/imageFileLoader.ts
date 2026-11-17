/**
 * 공용 재귀 파일 및 폴더 로더 유틸리티 (Shared Recursive File & Directory Loader)
 *
 * - 사용자가 폴더 단위 선택(webkitdirectory) 또는 폴더/파일 드래그 앤 드롭(webkitGetAsEntry)을 수행했을 때,
 *   하위 폴더 깊이 제한 없이 재귀적으로 순회하여 유효한 이미지 파일만 추출합니다.
 * - 추출된 이미지 파일로부터 썸네일/미리보기 DataURL, 파일 용량, 상대 경로, 주요 컬러 팔레트를 생성합니다.
 * - 최초 업로드 시에는 '미분류(unclassified)' 상태로 로드하며, 사용자가 상단의 [AI 자동 스캔] 버튼을
 *   수동으로 클릭했을 때만 경량 AI 분류 모듈이 작동하여 카테고리를 매핑합니다.
 */

import { PhotoCategory, PHOTO_CATEGORY_LABELS } from './aiImageClassifier';

export interface LoadedImageRecord {
  id: string;
  name: string;
  originalName: string;
  url: string;
  size: number;
  formattedSize: string;
  type: string;
  path: string;
  refCategory: PhotoCategory;
  categoryLabel: string;
  tagText: string;
  palette: string[];
  createdAt: string;
  aiConfidence?: number;
  aiScanned?: boolean;
}

const VALID_IMAGE_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.bmp',
  '.svg',
  '.avif',
];

const DEFAULT_PALETTES = [
  ['#10b981', '#34d399', '#064e3b', '#022c22'],
  ['#00ff9d', '#059669', '#0f172a', '#6ee7b7'],
  ['#34d399', '#047857', '#065f46', '#a7f3d0'],
  ['#10b981', '#064e3b', '#022c22', '#39ff14'],
];

/**
 * 레거시 카테고리 값을 신규 5대 분류 체계('character' | 'background' | 'screenshot' | 'illust' | 'unclassified')로 정규화
 */
export function normalizePhotoCategory(raw?: string): PhotoCategory {
  if (
    raw === 'character' ||
    raw === 'background' ||
    raw === 'screenshot' ||
    raw === 'unclassified'
  ) {
    return raw;
  }
  if (raw === 'face' || raw === 'outfit' || raw === 'body') {
    return 'character';
  }
  return 'unclassified';
}

export function normalizeLoadedImageRecord(record: any): LoadedImageRecord {
  const source = record && typeof record === 'object' ? record : {};
  const cat = normalizePhotoCategory(source.refCategory), label = PHOTO_CATEGORY_LABELS[cat];
  const name = typeof source.name === 'string' ? source.name : typeof source.originalName === 'string' ? source.originalName : '이름 없는 이미지';
  return {...source, id: typeof source.id === 'string' ? source.id : crypto.randomUUID(), name,
    originalName: typeof source.originalName === 'string' ? source.originalName : name,
    url: typeof source.url === 'string' ? source.url : '', size: Number.isFinite(source.size) ? source.size : 0,
    formattedSize: typeof source.formattedSize === 'string' ? source.formattedSize : formatFileSize(Number(source.size) || 0),
    path: typeof source.path === 'string' ? source.path : '', type: typeof source.type === 'string' ? source.type : 'image/png',
    createdAt: typeof source.createdAt === 'string' ? source.createdAt : '', refCategory: cat, categoryLabel: label,
    tagText: source.aiConfidence ? `${label} (${source.aiConfidence}%)` : label,
    palette: Array.isArray(source.palette) && source.palette.length ? source.palette.filter((v: unknown) => typeof v === 'string') : DEFAULT_PALETTES[0]};
}

/**
 * 파일이 유효한 이미지 파일인지 검사
 */
export function isValidImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) {
    return true;
  }
  const lowerName = file.name.toLowerCase();
  return VALID_IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
}

/**
 * 바이트 크기를 읽기 쉬운 문자열로 변환
 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

/**
 * 캔버스를 이용해 이미지의 주요 색상 4가지를 추출하고 DataURL을 반환
 */
function processImageToDataUrlAndPalette(
  file: File,
  fallbackIndex: number
): Promise<{ url: string; palette: string[] }> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = (e.target?.result as string) || '';
      if (!dataUrl) {
        resolve({
          url: '',
          palette: DEFAULT_PALETTES[fallbackIndex % DEFAULT_PALETTES.length],
        });
        return;
      }

      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          const sampleSize = 16;
          canvas.width = sampleSize;
          canvas.height = sampleSize;

          if (ctx) {
            ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
            const points = [
              [4, 4],
              [12, 4],
              [4, 12],
              [12, 12],
            ];
            const extracted: string[] = [];
            for (const [px, py] of points) {
              const pixel = ctx.getImageData(px, py, 1, 1).data;
              const hex =
                '#' +
                [pixel[0], pixel[1], pixel[2]]
                  .map((v) => v.toString(16).padStart(2, '0'))
                  .join('');
              extracted.push(hex);
            }
            resolve({ url: dataUrl, palette: extracted });
            return;
          }
        } catch {
          // Canvas 보안/오류 시 기본 팔레트 사용
        }
        resolve({
          url: dataUrl,
          palette: DEFAULT_PALETTES[fallbackIndex % DEFAULT_PALETTES.length],
        });
      };
      img.onerror = () => {
        resolve({
          url: dataUrl,
          palette: DEFAULT_PALETTES[fallbackIndex % DEFAULT_PALETTES.length],
        });
      };
      img.src = dataUrl;
    };
    reader.onerror = () => {
      resolve({
        url: '',
        palette: DEFAULT_PALETTES[fallbackIndex % DEFAULT_PALETTES.length],
      });
    };
    reader.readAsDataURL(file);
  });
}

/**
 * FileSystemEntry (드래그 앤 드롭 폴더/파일 엔트리)를 재귀적으로 탐색하여 모든 File 객체와 경로를 수집
 */
async function traverseFileSystemEntry(
  entry: any,
  currentPath = ''
): Promise<Array<{ file: File; relativePath: string }>> {
  if (!entry) return [];

  if (entry.isFile) {
    return new Promise((resolve) => {
      entry.file(
        (file: File) => {
          const relPath = currentPath ? `${currentPath}/${file.name}` : file.name;
          resolve([{ file, relativePath: relPath }]);
        },
        () => resolve([])
      );
    });
  }

  if (entry.isDirectory) {
    const dirReader = entry.createReader();
    const allEntries: any[] = [];

    const readBatch = (): Promise<any[]> =>
      new Promise((resolve) => {
        dirReader.readEntries(
          (entries: any[]) => resolve(entries || []),
          () => resolve([])
        );
      });

    let batch = await readBatch();
    while (batch.length > 0) {
      allEntries.push(...batch);
      batch = await readBatch();
    }

    const nextPath = currentPath ? `${currentPath}/${entry.name}` : entry.name;
    const nestedResults = await Promise.all(
      allEntries.map((child) => traverseFileSystemEntry(child, nextPath))
    );
    return nestedResults.flat();
  }

  return [];
}

/**
 * DataTransfer (드래그 앤 드롭 이벤트)로부터 모든 하위 폴더 내 이미지 파일들을 재귀적으로 추출
 */
export async function extractImageFilesFromDataTransfer(
  dataTransfer: DataTransfer
): Promise<Array<{ file: File; relativePath: string }>> {
  const collected: Array<{ file: File; relativePath: string }> = [];

  if (dataTransfer.items && dataTransfer.items.length > 0) {
    const entries: any[] = [];
    for (let i = 0; i < dataTransfer.items.length; i++) {
      const item = dataTransfer.items[i];
      const getAsEntry =
        (item as any).webkitGetAsEntry || (item as any).getAsEntry;
      if (typeof getAsEntry === 'function') {
        const entry = getAsEntry.call(item);
        if (entry) {
          entries.push(entry);
        }
      }
    }

    if (entries.length > 0) {
      const results = await Promise.all(
        entries.map((entry) => traverseFileSystemEntry(entry, ''))
      );
      for (const item of results.flat()) {
        if (isValidImageFile(item.file)) {
          collected.push(item);
        }
      }
      if (collected.length > 0) {
        return collected;
      }
    }
  }

  // Fallback: 일반 FileList 처리
  if (dataTransfer.files && dataTransfer.files.length > 0) {
    return extractImageFilesFromFileList(dataTransfer.files);
  }

  return collected;
}

/**
 * FileList (<input type="file" multiple> 또는 <input webkitdirectory>)로부터 유효한 이미지 추출
 */
export function extractImageFilesFromFileList(
  fileList: FileList | File[]
): Array<{ file: File; relativePath: string }> {
  const filesArray = Array.from(fileList);
  const validItems: Array<{ file: File; relativePath: string }> = [];

  for (const file of filesArray) {
    if (isValidImageFile(file)) {
      const relPath = (file as any).webkitRelativePath || file.name;
      validItems.push({ file, relativePath: relPath });
    }
  }

  return validItems;
}

/**
 * 추출된 이미지 파일 배열을 LoadedImageRecord 배열로 일괄 변환
 * (최초 업로드 시에는 자동 스캔을 수행하지 않고 'unclassified' 상태로 등록)
 */
export async function convertFilesToImageRecords(
  items: Array<{ file: File; relativePath: string }>,
  existingCount = 0,
  onProgress?: (current: number, total: number, fileName: string) => void
): Promise<LoadedImageRecord[]> {
  const records: LoadedImageRecord[] = [];
  const total = items.length;

  for (let i = 0; i < total; i++) {
    const { file, relativePath } = items[i];
    if (onProgress) {
      onProgress(i + 1, total, file.name);
    }

    const index = existingCount + i;
    const { url, palette } = await processImageToDataUrlAndPalette(file, index);
    if (!url) continue;

    const cleanTitle = file.name.replace(/\.[^/.]+$/, '');
    const nowStr = new Date().toLocaleDateString('ko-KR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });

    records.push({
      id: `IMG-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
      name: cleanTitle,
      originalName: file.name,
      url,
      size: file.size,
      formattedSize: formatFileSize(file.size),
      type: file.type || 'image/png',
      path: relativePath,
      refCategory: 'unclassified',
      categoryLabel: PHOTO_CATEGORY_LABELS.unclassified,
      tagText: PHOTO_CATEGORY_LABELS.unclassified,
      palette,
      createdAt: nowStr,
      aiScanned: false,
    });
  }

  return records;
}
