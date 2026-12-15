import { readFileAsAttachment } from '../../../src/modules/controlCenter/engine/attachmentHelper.ts';

export type CompanionAttachment = Awaited<ReturnType<typeof readFileAsAttachment>>;

/** 폰에서 한 번에 보낼 수 있는 첨부 한도 (서버는 최대 10개까지 받습니다) */
export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
/** 한 번에 보내는 첨부 합계. 전송 시 base64로 커지므로 서버 한도(25MB)보다 작게 둡니다. */
export const MAX_TOTAL_ATTACHMENT_BYTES = 12 * 1024 * 1024;

/** 고른 파일을 AI에게 전달할 첨부로 바꿉니다. 한도를 넘는 파일은 사유와 함께 건너뜁니다. */
export async function readAttachments(
  files: File[],
  current: CompanionAttachment[]
): Promise<{ attachments: CompanionAttachment[]; errors: string[] }> {
  const attachments = [...current];
  const errors: string[] = [];
  for (const file of files) {
    if (attachments.length >= MAX_ATTACHMENTS) {
      errors.push(`첨부는 최대 ${MAX_ATTACHMENTS}개까지 보낼 수 있습니다.`);
      break;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      errors.push(`'${file.name}'은(는) ${Math.round(MAX_ATTACHMENT_BYTES / 1024 / 1024)}MB를 넘어 보낼 수 없습니다.`);
      continue;
    }
    const total = attachments.reduce((sum, a) => sum + a.sizeBytes, 0);
    if (total + file.size > MAX_TOTAL_ATTACHMENT_BYTES) {
      errors.push(`첨부 합계가 ${Math.round(MAX_TOTAL_ATTACHMENT_BYTES / 1024 / 1024)}MB를 넘어 '${file.name}'을(를) 뺐습니다.`);
      continue;
    }
    try {
      attachments.push(await readFileAsAttachment(file));
    } catch (err) {
      errors.push(err instanceof Error ? err.message : `'${file.name}'을(를) 읽지 못했습니다.`);
    }
  }
  return { attachments, errors };
}
