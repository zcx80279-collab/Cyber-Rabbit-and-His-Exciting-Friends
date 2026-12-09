import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { saveImageAttachments } from '../server/controlCenter/attachmentFiles.ts';

test('첨부 사진은 원본 그대로 파일로 저장되고 경로가 안내된다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'att-'));
  try {
    const bytes = Buffer.from([137, 80, 78, 71, 1, 2, 3]);
    const note = saveImageAttachments(
      [{ id: 'a1', name: '../연못.png', kind: 'image', mimeType: 'image/png', sizeBytes: 7,
         dataUrl: `data:image/png;base64,${bytes.toString('base64')}` } as never],
      dir
    );
    const file = path.join(dir, '_attachments', 'a1', '연못.png');
    assert.deepEqual(fs.readFileSync(file), bytes);
    assert.ok(note.includes(file));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
