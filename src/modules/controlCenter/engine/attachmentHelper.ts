import type { ChatAttachment } from '../types/controlCenter.ts';

const MAX_TEXT_ATTACHMENT_CHARS = 24_000;
const TEXT_MIME_PREFIXES = ['text/', 'application/json', 'application/xml', 'application/javascript'];
const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.json', '.ts', '.tsx', '.js', '.jsx', '.cjs', '.mjs',
  '.css', '.html', '.yml', '.yaml', '.csv', '.log', '.py', '.ps1', '.sh',
]);

export function isTextLikeFile(fileName: string, mimeType: string): boolean {
  if (TEXT_MIME_PREFIXES.some((p) => mimeType.startsWith(p))) return true;
  const lower = fileName.toLowerCase();
  for (const ext of TEXT_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

/**
 * Formats attached files/images/screenshots into structured context
 * so AI models receive and inspect the actual content (not just file names).
 */
export function formatAttachmentsForAiPrompt(
  attachments?: ReadonlyArray<ChatAttachment>
): string {
  if (!attachments || attachments.length === 0) return '';

  const blocks = attachments.map((att, idx) => {
    const header = `[첨부 ${idx + 1}: ${att.name} (${att.kind}, ${att.mimeType}, ${att.sizeBytes} bytes)]`;
    if (att.textContent && att.textContent.trim().length > 0) {
      const clipped =
        att.textContent.length > MAX_TEXT_ATTACHMENT_CHARS
          ? `${att.textContent.slice(0, MAX_TEXT_ATTACHMENT_CHARS)}\n...(이하 생략)`
          : att.textContent;
      return `${header}\n--- 파일 내용 시작 ---\n${clipped}\n--- 파일 내용 끝 ---`;
    }
    if (att.dataUrl && att.dataUrl.startsWith('data:image/')) {
      return `${header}\n[이미지 데이터 전달됨: ${att.dataUrl.slice(0, 64)}... (길이 ${att.dataUrl.length}자)]`;
    }
    return `${header}\n(내용 없음)`;
  });

  return `\n\n[사용자 첨부 자료 목록]\n${blocks.join('\n\n')}`;
}

export function buildPromptWithAttachments(
  prompt: string,
  attachments?: ReadonlyArray<ChatAttachment>
): string {
  const attachmentSection = formatAttachmentsForAiPrompt(attachments);
  if (!attachmentSection) return prompt;
  return `${prompt}${attachmentSection}`;
}

/** 브라우저 File을 실제 내용이 담긴 첨부 객체로 변환한다. */
export async function readFileAsAttachment(file: File): Promise<ChatAttachment> {
  const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const mime = file.type || 'application/octet-stream';
  if (mime.startsWith('image/')) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(new Error(`이미지 파일 '${file.name}'을 읽을 수 없습니다.`));
      reader.readAsDataURL(file);
    });
    if (!dataUrl.startsWith('data:')) {
      throw new Error(`이미지 파일 '${file.name}'의 데이터가 비어 있습니다.`);
    }
    return {
      id,
      kind: 'image',
      name: file.name,
      mimeType: mime,
      sizeBytes: file.size,
      dataUrl,
      createdAt: new Date().toISOString(),
    };
  }
  if (isTextLikeFile(file.name, mime)) {
    const textContent = await file.text();
    if (!textContent.trim()) {
      throw new Error(`파일 '${file.name}'의 내용이 비어 있어 전달할 수 없습니다.`);
    }
    return {
      id,
      kind: 'file',
      name: file.name,
      mimeType: mime,
      sizeBytes: file.size,
      textContent,
      createdAt: new Date().toISOString(),
    };
  }
  // Fallback: read as data URL for binary docs (PDF, etc.)
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error(`파일 '${file.name}'을 읽을 수 없습니다.`));
    reader.readAsDataURL(file);
  });
  if (!dataUrl.startsWith('data:')) {
    throw new Error(`파일 '${file.name}'의 내용을 읽지 못했습니다.`);
  }
  return {
    id,
    kind: 'file',
    name: file.name,
    mimeType: mime,
    sizeBytes: file.size,
    dataUrl,
    createdAt: new Date().toISOString(),
  };
}
