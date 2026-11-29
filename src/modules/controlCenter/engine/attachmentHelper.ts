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
