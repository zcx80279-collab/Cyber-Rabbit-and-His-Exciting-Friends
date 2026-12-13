/** AI 소환이 화면을 클릭하지 않고 노션 연동(API)으로 바로 읽고 쓰기 위한 도우미 */

type Fetcher = typeof fetch;

export interface DiaryNotionTarget {
  id: string;
  label: string;
}

async function call(fetcher: Fetcher, url: string, init?: RequestInit): Promise<Record<string, any>> {
  const res = await fetcher(url, init);
  const json = (await res.json().catch(() => null)) as Record<string, any> | null;
  if (!res.ok || !json?.ok) {
    const message = String(json?.error || `노션 요청 실패 (${res.status})`);
    const hint = /object_not_found|404|Could not find/i.test(message)
      ? ' 노션에서 이 데이터베이스의 "연결"에 연동을 추가해 주세요.'
      : '';
    throw new Error(message + hint);
  }
  return json;
}

export async function listNotionTargets(fetcher: Fetcher = fetch): Promise<DiaryNotionTarget[]> {
  const json = await call(fetcher, '/api/notion/targets');
  return (json.targets || []).map((t: DiaryNotionTarget) => ({ id: t.id, label: t.label }));
}

async function findTarget(fetcher: Fetcher, name: unknown): Promise<DiaryNotionTarget> {
  const targets = await listNotionTargets(fetcher);
  const needle = String(name || '').replace(/\s+/g, '').toLowerCase();
  const found = targets.find((t) => t.id === name || t.label.replace(/\s+/g, '').toLowerCase() === needle);
  if (!found) throw new Error(`등록되지 않은 노션 대상입니다: ${String(name)} (가능: ${targets.map((t) => t.label).join(', ')})`);
  return found;
}

/** 작성 전에 속성 이름과 최근 글을 읽어 기존 양식을 확인한다. */
export async function lookNotion(args: Record<string, unknown>, fetcher: Fetcher = fetch): Promise<string> {
  const target = await findTarget(fetcher, args.database);
  const base = `/api/notion/targets/${encodeURIComponent(target.id)}`;
  const schema = await call(fetcher, `${base}/schema`);
  const items = await call(fetcher, `${base}/items?pageSize=3`);
  const { ok: _ok, ...recent } = items;
  return JSON.stringify({ schema: schema.schema, recent }).slice(0, 5000);
}

export async function createNotionEntry(
  args: Record<string, unknown>,
  imagePaths: string[],
  fetcher: Fetcher = fetch
): Promise<{ title: string; url: string }> {
  const target = await findTarget(fetcher, args.database);
  const title = String(args.title || '').trim();
  if (!title) throw new Error('제목이 비어 있습니다.');
  const json = await call(fetcher, '/api/notion/entries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      targetId: target.id,
      title,
      description: typeof args.body === 'string' ? args.body : undefined,
      date: typeof args.date === 'string' ? args.date : undefined,
      tags: Array.isArray(args.tags) ? args.tags.map(String) : undefined,
      properties: args.properties && typeof args.properties === 'object' ? args.properties : undefined,
      previewImages: imagePaths.map((filePath) => ({
        fileName: filePath.split(/[\\/]/).pop(),
        filePath,
        role: 'preview_image',
      })),
    }),
  });
  return { title, url: String(json.result?.url || '') };
}
