import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { clearSecret, readSecret, saveSecret, secretStatus } from '../server/secretStore.ts';
import { resolveSafeWorkspaceDirSync } from '../server/controlCenter/pipelineWorkspaceService.ts';

test('API 키는 암호화되어 저장되고, 다시 읽어도 남아 있으며, 지우면 사라진다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'secret-store-'));
  const previous = process.env.CYBERRABBIT_PRIVATE_DIR;
  process.env.CYBERRABBIT_PRIVATE_DIR = dir;
  try {
    assert.deepEqual(secretStatus(), { gemini: false, tosuni: false });
    saveSecret('tosuni', 'AIzaSyTosuniKey1234567890');
    saveSecret('gemini', 'AIzaSyGeminiKey1234567890');

    const raw = fs.readFileSync(path.join(dir, 'api-keys.enc.json'), 'utf8');
    assert.ok(!raw.includes('AIzaSy'), '파일에 키 원문이 보이면 안 된다');
    assert.equal(readSecret('tosuni'), 'AIzaSyTosuniKey1234567890');
    assert.equal(readSecret('gemini'), 'AIzaSyGeminiKey1234567890');

    // 본 파일이 깨져도 백업 파일에서 복구된다.
    saveSecret('gemini', 'AIzaSyGeminiKeyChanged12345');
    fs.writeFileSync(path.join(dir, 'api-keys.enc.json'), '{깨진 파일');
    assert.equal(readSecret('gemini'), 'AIzaSyGeminiKey1234567890');

    clearSecret('tosuni');
    assert.equal(readSecret('tosuni'), '');
  } finally {
    if (previous === undefined) delete process.env.CYBERRABBIT_PRIVATE_DIR;
    else process.env.CYBERRABBIT_PRIVATE_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('작업 폴더는 저장된 프로젝트 모음실 설정을 읽는다', () => {
  const hub = fs.mkdtempSync(path.join(os.tmpdir(), 'project-hub-'));
  try {
    const resolved = resolveSafeWorkspaceDirSync(null, {}, { project_hub: { driveD: hub } });
    assert.equal(resolved, hub);
    // 직접 지정한 폴더가 있으면 그것이 우선한다.
    assert.equal(
      resolveSafeWorkspaceDirSync({ customWorkspaceDir: 'D:\\MyWorkspace' }, {}, { project_hub: { driveD: hub } }),
      'D:\\MyWorkspace'
    );
  } finally {
    fs.rmSync(hub, { recursive: true, force: true });
  }
});
