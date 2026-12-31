import { useCallback, useEffect, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { getGeminiApiKey } from '../../../utils/geminiApiKeyStorage.ts';
import type { BoardCategory } from '../engine/boardItems.ts';

interface Proposal {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  posted?: { category: BoardCategory; at: string };
}

const CATEGORY_LABEL: Record<BoardCategory, string> = { dev: '개발', general: '일상' };
const BASE = '/api/control-center/proposals';

async function call(url: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? headers : { ...headers, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error || '요청을 처리하지 못했습니다.');
  return data;
}

const buttonClass =
  'cursor-pointer rounded-md px-2 py-1 text-[11px] font-semibold ring-1 disabled:cursor-not-allowed disabled:opacity-40';

/** 기획안: 쓰면 쌓이기만 하고, '올리기'를 눌러야 보드 업무가 됩니다. */
export function ProposalTab({
  onPost,
}: {
  onPost: (title: string, body: string, category: BoardCategory) => Promise<boolean>;
}) {
  const [items, setItems] = useState<Proposal[]>([]);
  const [editingId, setEditingId] = useState<string | 'new' | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [choosingId, setChoosingId] = useState<string | null>(null);

  const load = useCallback(async () => setItems((await call(BASE)).proposals), []);
  useEffect(() => {
    void load().catch((e: Error) => setNotice(e.message));
  }, [load]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      await load();
      window.dispatchEvent(new CustomEvent('cc-mailbox-updated'));
    } catch (e) {
      setNotice(e instanceof Error ? e.message : '요청을 처리하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const open = (p: Proposal | null) => {
    setEditingId(p?.id ?? 'new');
    setTitle(p?.title ?? '');
    setBody(p?.body ?? '');
  };

  const save = () =>
    run(async () => {
      if (editingId === 'new') await call(BASE, 'POST', { title, body });
      else await call(`${BASE}/${editingId}`, 'PUT', { title, body });
      setEditingId(null);
    });

  const post = async (p: Proposal, category: BoardCategory) => {
    await call(`${BASE}/${p.id}/posted`, 'POST', { category });
    let ok = false;
    try {
      ok = await onPost(p.title, p.body.trim() || p.title, category);
    } finally {
      if (!ok) await call(`${BASE}/${p.id}/posted`, 'DELETE');
    }
    setChoosingId(null);
    setNotice(ok ? `보드의 '${CATEGORY_LABEL[category]}'에 올렸습니다.` : '보드에 올리지 못했습니다.');
  };

  const postAuto = (p: Proposal) =>
    run(async () => {
      const key = getGeminiApiKey();
      const headers: Record<string, string> = key ? { 'x-gemini-api-key': key } : {};
      try {
        const data = await call(`${BASE}/${p.id}/classify`, 'POST', {}, headers);
        await post(p, data.category);
      } catch (e) {
        setChoosingId(p.id);
        throw e;
      }
    });

  if (editingId) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="기획안 제목"
          aria-label="기획안 제목"
          maxLength={120}
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
        />
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="내용"
          aria-label="기획안 내용"
          className="min-h-40 flex-1 resize-none rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
        />
        {notice && <div className="text-[11px] text-rose-300">{notice}</div>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => setEditingId(null)} className={`${buttonClass} text-slate-300 ring-slate-600`}>
            취소
          </button>
          <button type="button" disabled={busy || !title.trim()} onClick={() => void save()} className={`${buttonClass} bg-emerald-500/25 text-emerald-100 ring-emerald-400/50`}>
            저장
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <button type="button" onClick={() => open(null)} className={`${buttonClass} self-end bg-amber-500/20 text-amber-100 ring-amber-400/50`}>
        + 새 기획안
      </button>
      {notice && <div className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[11px] text-cyan-200">{notice}</div>}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {items.length === 0 && <p className="py-6 text-center text-slate-400">쌓인 기획안이 없습니다.</p>}
        {items.map((p) => (
          <div key={p.id} className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/70 p-2">
            <div className="flex items-start gap-1">
              <div className="min-w-0 flex-1">
                <div className="break-words font-medium text-slate-100">{p.title}</div>
                <div className="line-clamp-2 whitespace-pre-wrap break-words text-[11px] text-slate-400">{p.body}</div>
              </div>
              <button type="button" aria-label="기획안 수정" title="수정" onClick={() => open(p)} className="cursor-pointer p-1 text-slate-400 hover:text-cyan-300">
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button type="button" aria-label="기획안 삭제" title="삭제" onClick={() => setDeletingId(p.id)} className="cursor-pointer p-1 text-slate-400 hover:text-rose-400">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
            {deletingId === p.id ? (
              <div className="flex items-center justify-end gap-2 text-[11px] text-rose-200">
                정말 삭제할까요?
                <button type="button" disabled={busy} onClick={() => void run(async () => { await call(`${BASE}/${p.id}`, 'DELETE'); setDeletingId(null); })} className={`${buttonClass} bg-rose-500/25 text-rose-100 ring-rose-400/50`}>
                  삭제
                </button>
                <button type="button" onClick={() => setDeletingId(null)} className={`${buttonClass} text-slate-300 ring-slate-600`}>
                  취소
                </button>
              </div>
            ) : p.posted ? (
              <div className="text-right text-[11px] text-emerald-300">보드에 올림 · {CATEGORY_LABEL[p.posted.category]}</div>
            ) : (
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <button type="button" disabled={busy} onClick={() => void postAuto(p)} className={`${buttonClass} bg-cyan-500/20 text-cyan-100 ring-cyan-400/50`}>
                  자동 분류해서 올리기
                </button>
                {choosingId === p.id ? (
                  (['dev', 'general'] as const).map((c) => (
                    <button key={c} type="button" disabled={busy} onClick={() => void run(() => post(p, c))} className={`${buttonClass} bg-violet-500/25 text-violet-100 ring-violet-400/50`}>
                      {CATEGORY_LABEL[c]}로
                    </button>
                  ))
                ) : (
                  <button type="button" disabled={busy} onClick={() => setChoosingId(p.id)} className={`${buttonClass} text-violet-200 ring-violet-400/50`}>
                    직접 골라 올리기
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
