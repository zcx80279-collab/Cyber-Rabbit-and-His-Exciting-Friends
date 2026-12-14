import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateImageWithTosuni } from '../server/controlCenter/adapters/tosuniAdapter.ts';
import { AI_ROLE_POLICIES } from '../src/modules/controlCenter/engine/aiRolePermissions.ts';
import { WORK_PERMISSION_DESCRIPTORS } from '../src/modules/controlCenter/engine/governancePolicy.ts';
import { DEV_TEAM_IMAGE_REQUEST_RULE } from '../src/modules/controlCenter/engine/centralEngine.ts';

test('토순이 이미지 생성 [1]: 전용 키가 없으면 NOT_CONNECTED 반환 (우체통 키로 폴백 금지)', async () => {
  const prevTosuni = process.env.TOSUNI_API_KEY;
  const prevGemini = process.env.GEMINI_API_KEY;
  try {
    delete process.env.TOSUNI_API_KEY;
    process.env.GEMINI_API_KEY = 'fake-free-mailbox-key';

    const result = await generateImageWithTosuni({
      prompt: 'Cyber rabbit mascot icon',
      requestedBy: 'antigravity',
    });

    assert.equal(result.ok, false);
    assert.equal(result.errorCode, 'NOT_CONNECTED');
    assert.match(result.errorMessage ?? '', /토순이 전용 키/);
  } finally {
    if (prevTosuni === undefined) delete process.env.TOSUNI_API_KEY;
    else process.env.TOSUNI_API_KEY = prevTosuni;
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
  }
});

test('토순이 이미지 생성 [2]: 개발팀 요청 시 PNG 파일 생성 및 저장, 1차 모델 404 시 폴백 모델 사용', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tosuni-img-test-'));
  const outputPath = path.join(tmpDir, 'nested', 'rabbit-ui.png');
  const fakePngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
  const calledModels: string[] = [];

  try {
    const result = await generateImageWithTosuni(
      {
        prompt: 'Neon cyber rabbit control room wallpaper',
        outputPath,
        aspectRatio: '16:9',
        requestedBy: 'claude',
      },
      'fake-tosuni-paid-key',
      () => ({
        models: {
          generateImages: async (params) => {
            calledModels.push(params.model);
            if (params.model === 'imagen-4.0-generate-001') {
              throw new Error('404 NOT_FOUND: model not available');
            }
            return {
              generatedImages: [
                {
                  image: {
                    imageBytes: fakePngBytes.toString('base64'),
                  },
                },
              ],
            };
          },
        },
      })
    );

    assert.equal(result.ok, true);
    assert.equal(result.filePath, path.resolve(outputPath));
    assert.equal(result.modelUsed, 'imagen-3.0-generate-002');
    assert.equal(result.sizeBytes, fakePngBytes.byteLength);
    assert.equal(result.requestedBy, 'claude');
    assert.deepEqual(calledModels, ['imagen-4.0-generate-001', 'imagen-3.0-generate-002']);

    const saved = await fs.readFile(outputPath);
    assert.deepEqual(saved, fakePngBytes);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('토순이 이미지 생성 [3]: 권한 정책·연결 배지·개발팀 요청 규칙이 일관되게 반영됨', () => {
  assert.equal(AI_ROLE_POLICIES.tosuni?.defaultWorkPermissions.imageGeneration, true);
  const imageDesc = WORK_PERMISSION_DESCRIPTORS.find((d) => d.key === 'imageGeneration');
  assert.equal(imageDesc?.actualSupport, 'integrated');
  assert.equal(imageDesc?.actualSupportLabel, '연결됨');
  assert.match(DEV_TEAM_IMAGE_REQUEST_RULE, /\/api\/control-center\/tosuni\/generate-image/);
  assert.match(DEV_TEAM_IMAGE_REQUEST_RULE, /토순이/);
});
