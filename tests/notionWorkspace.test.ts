import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { executeGeminiWorkTool } from '../server/controlCenter/adapters/geminiWorkTools.ts';
import { executeControlCenterNotionTool } from '../server/controlCenter/adapters/osNotionTools.ts';
import { sanitizeSecretText } from '../server/controlCenter/security/secretSanitizer.ts';
import { NotionApiClient } from '../server/notion/notionApiClient.ts';
import { NotionDpapiTokenStore } from '../server/notion/dpapiSecretStore.ts';
import {
  NotionWorkspaceService,
  resetSharedNotionServiceForTest,
} from '../server/notion/notionService.ts';

function createMockNotionFetch(options?: { failNextPageCreate?: boolean }) {
  const calls: Array<{ method: string; url: string; body?: unknown }> = [];
  let uploadCounter = 0;
  let pageCounter = 0;
  let shouldFailCreate = Boolean(options?.failNextPageCreate);

  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();
    let parsedBody: unknown = undefined;
    if (typeof init?.body === 'string') {
      try {
        parsedBody = JSON.parse(init.body);
      } catch {
        parsedBody = init.body;
      }
    }
    calls.push({ method, url, body: parsedBody });

    const jsonResponse = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });

    if (url.endsWith('/users/me')) {
      return jsonResponse({ name: 'CyberRabbit Notion Bot', bot: { workspace_name: '차차 워크스페이스' } });
    }

    // Memories DB (single data source)
    if (url.includes('/databases/42b51981-716b-8034-9d8b-d3d4b987c7fc')) {
      return jsonResponse({
        id: '42b51981-716b-8034-9d8b-d3d4b987c7fc',
        title: [{ plain_text: '추억 한조각' }],
        data_sources: [{ id: '42b51981-716b-8089-bb50-000b536e333b', name: '추억 한조각' }],
      });
    }
    if (url.includes('/data_sources/42b51981-716b-8089-bb50-000b536e333b')) {
      return jsonResponse({
        id: '42b51981-716b-8089-bb50-000b536e333b',
        name: '추억 한조각',
        properties: {
          이름: { name: '이름', type: 'title' },
          날짜: { name: '날짜', type: 'date' },
          태그: {
            name: '태그',
            type: 'multi_select',
            multi_select: { options: [{ name: '게임' }, { name: '일상' }, { name: '개발' }] },
          },
          '파일과 미디어': { name: '파일과 미디어', type: 'files' },
          생성일: { name: '생성일', type: 'created_time' },
        },
      });
    }

    // Assignments DB (dynamic multi-semester discovery — includes future semester!)
    if (url.includes('/databases/3d151981-716b-80ad-af29-ec766ae9f825')) {
      return jsonResponse({
        id: '3d151981-716b-80ad-af29-ec766ae9f825',
        title: [{ plain_text: '과제물' }],
        data_sources: [
          { id: 'ds-2026-1', name: '2026년 1학년 1학기' },
          { id: 'ds-2026-2', name: '2026년 1학년 2학기' },
          { id: 'ds-2027-1', name: '2027년 2학년 1학기' },
        ],
      });
    }
    if (url.includes('/data_sources/ds-')) {
      const dsId = url.split('/data_sources/')[1];
      const nameMap: Record<string, string> = {
        'ds-2026-1': '2026년 1학년 1학기',
        'ds-2026-2': '2026년 1학년 2학기',
        'ds-2027-1': '2027년 2학년 1학기',
      };
      return jsonResponse({
        id: dsId,
        name: nameMap[dsId] || dsId,
        properties: {
          '강의 목록': { name: '강의 목록', type: 'title' },
          강의진도: {
            name: '강의진도',
            type: 'status',
            status: { options: [{ name: '시작 전' }, { name: '진행 중' }, { name: '완료' }] },
          },
          '과제 진도': {
            name: '과제 진도',
            type: 'status',
            status: { options: [{ name: '없음' }, { name: '시작 전' }, { name: '과제완료' }] },
          },
          '기말 평가': {
            name: '기말 평가',
            type: 'select',
            select: { options: [{ name: '시험' }, { name: '과제' }] },
          },
          '파일과 미디어': { name: '파일과 미디어', type: 'files' },
        },
      });
    }

    // Official Notion File Upload API
    if (method === 'POST' && url.endsWith('/file_uploads')) {
      uploadCounter += 1;
      return jsonResponse({ id: `fup-${uploadCounter}` });
    }
    if (method === 'POST' && /\/file_uploads\/[^/]+\/send$/.test(url)) {
      return jsonResponse({ status: 'uploaded' });
    }

    // Page create
    if (method === 'POST' && url.endsWith('/pages')) {
      if (shouldFailCreate) {
        shouldFailCreate = false;
        return jsonResponse({ code: 'internal_server_error', message: 'Simulated Notion outage' }, 500);
      }
      pageCounter += 1;
      return jsonResponse({
        id: `page-${pageCounter}`,
        url: `https://app.notion.com/p/page-${pageCounter}`,
      });
    }

    return jsonResponse({ message: `Unhandled mock URL: ${method} ${url}` }, 404);
  }) as typeof fetch;

  return { fetchImpl, calls };
}

test('Windows DPAPI token store encrypts token without plaintext JSON and sanitizes logs', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyberrabbit-notion-dpapi-'));
  try {
    const store = new NotionDpapiTokenStore({ privateDir: tmpDir });
    const rawToken = 'ntn_test_real_dpapi_secret_token_9876543210';

    const saved = await store.saveToken(rawToken);
    assert.equal(saved.storage, 'windows-dpapi');
    assert.ok(!saved.maskedToken.includes('real_dpapi_secret'));

    const diskContent = await fs.readFile(store.getTokenFilePath(), 'utf8');
    assert.ok(diskContent.startsWith('DPAPI-V1:'), 'Token file must use DPAPI-V1 encrypted format');
    assert.ok(!diskContent.includes(rawToken), 'Plaintext token must NEVER appear on disk');
    assert.ok(!diskContent.trim().startsWith('{'), 'Token must NOT be stored as plaintext JSON');

    // Fresh instance reads & decrypts via Windows DPAPI
    const store2 = new NotionDpapiTokenStore({ privateDir: tmpDir });
    const loaded = await store2.loadToken();
    assert.equal(loaded, rawToken);

    // Log sanitizer redacts ntn_ and secret_ tokens
    const sanitized = sanitizeSecretText(`Failed with ${rawToken} and secret_abcdef1234567890abcd`);
    assert.ok(!sanitized.includes(rawToken));
    assert.ok(!sanitized.includes('secret_abcdef1234567890abcd'));
    assert.ok(sanitized.includes('[REDACTED_NOTION_TOKEN]'));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Memories entry places preview image at TOP and texture file BELOW image, preserving user text', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyberrabbit-notion-mem-'));
  try {
    const mock = createMockNotionFetch();
    const service = new NotionWorkspaceService({ privateDir: tmpDir, fetchImpl: mock.fetchImpl });
    await service.saveToken('ntn_test_memories_token_1234567890');

    const res = await service.createEntry({
      targetId: 'memories',
      title: '네온 토끼 텍스처 테스트',
      description: '사용자가 작성한 원본 설명 그대로 유지',
      date: '2026-12-08',
      tags: ['개발', '일상'],
      previewImages: [
        {
          fileName: 'preview.png',
          mimeType: 'image/png',
          dataBase64: Buffer.from('fake-png-bytes').toString('base64'),
          role: 'preview_image',
        },
      ],
      textureFiles: [
        {
          fileName: 'rabbit_albedo.tga',
          mimeType: 'image/x-tga',
          dataBase64: Buffer.from('fake-texture-bytes').toString('base64'),
          role: 'texture_file',
        },
      ],
    });

    assert.equal(res.pageId, 'page-1');
    assert.equal(res.uploadedFiles.length, 2);

    const pageCall = mock.calls.find((c) => c.method === 'POST' && c.url.endsWith('/pages'));
    assert.ok(pageCall, 'POST /pages must be called');
    const body = pageCall.body as {
      properties: Record<string, unknown>;
      children: Array<{ type: string; image?: unknown; file?: { name?: string }; paragraph?: { rich_text: Array<{ text: { content: string } }> } }>;
    };

    // Strict order: [0] image (gallery cover) -> [1] file (texture) -> [2] paragraph (verbatim description)
    assert.equal(body.children[0].type, 'image');
    assert.equal(body.children[1].type, 'file');
    assert.equal(body.children[1].file?.name, 'rabbit_albedo.tga');
    assert.equal(body.children[2].type, 'paragraph');
    assert.equal(
      body.children[2].paragraph?.rich_text[0].text.content,
      '사용자가 작성한 원본 설명 그대로 유지'
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Assignments dynamically discovers all current and future semesters without hardcoding', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyberrabbit-notion-assign-'));
  try {
    const mock = createMockNotionFetch();
    const service = new NotionWorkspaceService({ privateDir: tmpDir, fetchImpl: mock.fetchImpl });
    await service.saveToken('ntn_test_assign_token_1234567890');

    const schema = await service.inspectTarget('assignments');
    assert.equal(schema.dataSources.length, 3);
    assert.deepEqual(
      schema.dataSources.map((d) => d.name),
      ['2026년 1학년 1학기', '2026년 1학년 2학기', '2027년 2학년 1학기']
    );

    const created = await service.createEntry({
      targetId: 'assignments',
      dataSourceId: 'ds-2027-1',
      title: '3D 그래픽스 심화',
      properties: { 강의진도: '진행 중', '과제 진도': '시작 전', '기말 평가': '과제' },
    });
    assert.equal(created.dataSourceName, '2027년 2학년 1학기');

    const pageCall = mock.calls.find((c) => c.method === 'POST' && c.url.endsWith('/pages'));
    const body = pageCall?.body as { parent: { type: string; data_source_id?: string } };
    assert.equal(body.parent.type, 'data_source_id');
    assert.equal(body.parent.data_source_id, 'ds-2027-1');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Scheduled upload prevents duplicates, supports edit/cancel, and records failures/success', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyberrabbit-notion-sched-'));
  try {
    const mock = createMockNotionFetch({ failNextPageCreate: true });
    const service = new NotionWorkspaceService({ privateDir: tmpDir, fetchImpl: mock.fetchImpl });
    await service.saveToken('ntn_test_sched_token_1234567890');

    const pastIso = '2026-12-08T01:00:00.000Z';
    const job = await service.scheduleEntry({
      targetId: 'memories',
      title: '예약 테스트 항목',
      scheduledFor: pastIso,
      previewImages: [
        {
          fileName: 'thumb.png',
          mimeType: 'image/png',
          dataBase64: Buffer.from('img').toString('base64'),
          role: 'preview_image',
        },
      ],
    });
    assert.equal(job.status, 'pending');

    // Duplicate prevention
    await assert.rejects(
      () =>
        service.scheduleEntry({
          targetId: 'memories',
          title: '예약 테스트 항목',
          scheduledFor: pastIso,
          previewImages: [
            {
              fileName: 'thumb.png',
              mimeType: 'image/png',
              dataBase64: Buffer.from('img').toString('base64'),
              role: 'preview_image',
            },
          ],
        }),
      /동일한 예약 작업이 이미 등록되어 있습니다/
    );

    // First due run fails -> recorded as failed with errorMessage
    const firstRun = await service.runDueScheduledJobs(new Date('2026-12-08T02:00:00.000Z'));
    assert.equal(firstRun.length, 1);
    assert.equal(firstRun[0].status, 'failed');
    assert.ok(firstRun[0].errorMessage?.includes('Simulated Notion outage'));

    // Edit failed job resets to pending, then run succeeds
    const edited = await service.updateScheduledJob(job.id, { title: '예약 테스트 수정본' });
    assert.equal(edited.status, 'pending');
    const secondRun = await service.runDueScheduledJobs(new Date('2026-12-08T02:05:00.000Z'));
    assert.equal(secondRun[0].status, 'completed');
    assert.equal(secondRun[0].notionPageId, 'page-1');

    const history = await service.listHistory(10);
    assert.ok(history.some((h) => !h.ok && h.jobId === job.id));
    assert.ok(history.some((h) => h.ok && h.jobId === job.id));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Control Center AI end-to-end flow: permission check, approval gate, file upload, Notion registration, result report without token leak', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cyberrabbit-notion-ai-'));
  try {
    const mock = createMockNotionFetch();
    const secretToken = 'ntn_ai_never_expose_this_token_999999';
    const service = new NotionWorkspaceService({ privateDir: tmpDir, fetchImpl: mock.fetchImpl });
    await service.saveToken(secretToken);
    resetSharedNotionServiceForTest(service);

    // Create real local preview image & texture files on disk
    const imgPath = path.join(tmpDir, 'ai_preview.png');
    const texPath = path.join(tmpDir, 'ai_texture.psd');
    await fs.writeFile(imgPath, Buffer.from('local-png-data'));
    await fs.writeFile(texPath, Buffer.from('local-psd-data'));

    // 1. Unauthorized target page must be DENIED
    const denied = await executeControlCenterNotionTool('gemini_work', 'os_notion_create', {
      targetId: 'unauthorized-random-page',
      title: '무단 접근 시도',
      approved: true,
    });
    assert.equal(denied.ok, false);
    assert.equal(denied.status, 'denied');
    assert.equal(denied.errorCode, 'TARGET_NOT_ALLOWED');

    // 2. Unapproved write must return pending_approval
    const unapproved = await executeControlCenterNotionTool('gemini_work', 'os_notion_create', {
      targetId: 'memories',
      title: '승인 전 등록 요청',
    });
    assert.equal(unapproved.ok, false);
    assert.equal(unapproved.status, 'pending_approval');

    // 3. Approved AI tool call through actual executeGeminiWorkTool dispatcher
    const aiCreateRes = await executeGeminiWorkTool('os_notion_create', {
      agentId: 'gemini_work',
      targetId: 'memories',
      title: 'AI 중앙통제실 연동 검증 등록',
      description: '이미지 상단 + 텍스처 하단 자동 업로드 검증',
      previewImages: [imgPath],
      textureFiles: [texPath],
      approved: true,
    });
    assert.equal(aiCreateRes.ok, true);
    const serialized = JSON.stringify(aiCreateRes);
    assert.ok(!serialized.includes(secretToken), 'Notion token must NEVER leak to AI tool output');

    // 4. Approved AI schedule call through actual executeGeminiWorkTool dispatcher
    const aiScheduleRes = await executeGeminiWorkTool('os_notion_schedule', {
      agentId: 'gemini_work',
      targetId: 'memories',
      title: 'AI 예약 업로드 검증',
      scheduledFor: '2026-12-09T09:00:00.000Z',
      previewImages: [imgPath],
      approved: true,
    });
    assert.equal(aiScheduleRes.ok, true);
    const jobs = await service.listScheduledJobs();
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].requestedBy, 'gemini_work');
  } finally {
    resetSharedNotionServiceForTest(null);
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('항목 조회는 데이터 소스 주소로 요청한다', async () => {
  const urls: string[] = [];
  const client = new NotionApiClient({
    fetchImpl: (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify(url.endsWith('/query') ? { results: [] } : { data_sources: [{ id: '42b51981-716b-8089-bb50-000b536e333b' }] }));
    }) as unknown as typeof fetch,
  });
  await client.queryDatabaseItems('ntn_test', '42b51981-716b-8034-9d8b-d3d4b987c7fc', { pageSize: 3 });
  assert.match(urls[1], /\/data_sources\/42b51981-716b-8089-bb50-000b536e333b\/query$/);
});
