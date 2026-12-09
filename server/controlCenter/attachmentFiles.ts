import fs from 'node:fs';
import path from 'node:path';
import type { ChatAttachment } from '../../src/modules/controlCenter/types/controlCenter.ts';

/** 첨부 사진을 작업 폴더에 실제 파일로 저장하고, AI에게 알려줄 경로 안내문을 돌려줍니다. */
export function saveImageAttachments(
  attachments: ReadonlyArray<ChatAttachment>,
  workspaceDir: string
): string {
  const dir = path.join(workspaceDir, '_attachments');
  const saved: string[] = [];
  for (const att of attachments) {
    const match = /^data:image\/[a-z0-9.+-]+;base64,(.+)$/i.exec(att.dataUrl ?? '');
    if (!match) continue;
    const folder = path.join(dir, String(att.id).replace(/[^a-zA-Z0-9_-]/g, '_'));
    const name = path.basename(String(att.name)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'image';
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, name), Buffer.from(match[1], 'base64'));
    saved.push(path.join(folder, name));
  }
  if (saved.length === 0) return '';
  // 첨부 원본이 저장소에 실수로 커밋되지 않게 합니다.
  fs.writeFileSync(path.join(dir, '.gitignore'), '*\n');
  return `\n\n[첨부 사진 원본 파일 — 아래 경로의 파일을 직접 열거나 복사해 사용하세요]\n${saved.join('\n')}`;
}
