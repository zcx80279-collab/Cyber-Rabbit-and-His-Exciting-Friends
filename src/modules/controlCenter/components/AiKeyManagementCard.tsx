import React, { useEffect, useState } from 'react';
import {
  fetchServerSecretStatus,
  syncServerSecret,
  type ServerSecretName,
} from '../../../utils/serverSecretSync.ts';
import {
  clearGeminiApiKey,
  getGeminiApiKey,
  setGeminiApiKey,
} from '../../../utils/geminiApiKeyStorage.ts';
import {
  clearTosuniApiKey,
  getTosuniApiKey,
  setTosuniApiKey,
} from '../../../utils/tosuniApiKeyStorage.ts';

interface KeyRowProps {
  secretName: ServerSecretName;
  label: string;
  hint: string;
  placeholder: string;
  getKey: () => string;
  saveKey: (key: string) => void;
  clearKey: () => void;
  onChanged: () => void;
}

function KeyRow({ secretName, label, hint, placeholder, getKey, saveKey, clearKey, onChanged }: KeyRowProps) {
  const [draft, setDraft] = useState('');
  const [saved, setSaved] = useState(() => Boolean(getKey()));
  const [notice, setNotice] = useState('');

  // 서버(앱 데이터 폴더)에 저장된 키가 있으면 업데이트 후에도 "등록됨"으로 보이고,
  // 이 화면에만 있던 옛 키는 서버에도 한 번 저장해 둡니다.
  useEffect(() => {
    let active = true;
    fetchServerSecretStatus().then((status) => {
      if (!active || !status) return;
      if (status[secretName]) setSaved(true);
      else if (getKey()) syncServerSecret(secretName, getKey());
    });
    return () => {
      active = false;
    };
  }, [secretName, getKey]);

  const handleSave = () => {
    const cleaned = draft.replace(/\s/g, '');
    if (!cleaned) {
      setNotice('키를 입력해 주세요.');
      return;
    }
    saveKey(cleaned);
    setDraft('');
    setSaved(true);
    setNotice('저장했습니다.');
    onChanged();
  };

  const handleClear = () => {
    clearKey();
    setDraft('');
    setSaved(false);
    setNotice('삭제했습니다.');
    onChanged();
  };

  return (
    <div className="space-y-1.5 rounded-lg border border-purple-400/20 bg-[#0c091a] p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] font-semibold text-purple-100">{label}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
            saved ? 'bg-emerald-500/20 text-emerald-200' : 'bg-slate-700/60 text-slate-300'
          }`}
        >
          {saved ? '키 등록됨' : '키 없음'}
        </span>
      </div>
      <p className="text-[10.5px] text-slate-400">{hint}</p>
      <div className="flex items-center gap-2">
        <input
          type="password"
          autoComplete="off"
          aria-label={`${label} API 키`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={saved ? '새 키를 입력하면 바꿉니다' : placeholder}
          className="min-w-0 flex-1 rounded-md border border-purple-400/30 bg-[#17122d] px-2.5 py-1.5 text-[11.5px] text-slate-100 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
        />
        <button
          type="button"
          onClick={handleSave}
          className="shrink-0 rounded-md border border-emerald-400/50 bg-emerald-600/75 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-500 cursor-pointer"
        >
          저장
        </button>
        <button
          type="button"
          onClick={handleClear}
          disabled={!saved}
          className="shrink-0 rounded-md border border-rose-400/40 px-3 py-1.5 text-[11px] text-rose-200 hover:bg-rose-500/15 disabled:opacity-40 cursor-pointer"
        >
          삭제
        </button>
      </div>
      {notice && <p className="text-[10.5px] text-emerald-200/90">{notice}</p>}
    </div>
  );
}

/**
 * AI 연동 관리: 우체통(무료 키)과 토순이(유료 키)를 서로 다른 칸에 넣는다.
 * 두 키는 따로 저장되고 따로 전송되어 서로 대신 쓰이지 않는다.
 */
export function AiKeyManagementCard({ onChanged }: { onChanged?: () => void }) {
  const handleChanged = () => onChanged?.();

  return (
    <div className="rounded-xl border border-purple-400/25 bg-[#17122d] p-3.5 text-xs space-y-3">
      <div>
        <div className="font-semibold text-purple-100">AI 키 관리</div>
        <p className="mt-0.5 text-[11px] text-slate-400">
          우체통과 토순이는 서로 다른 키를 씁니다. 키는 이 기기의 앱 데이터 폴더에 암호화되어 저장되고, 업데이트해도 유지됩니다.
        </p>
      </div>
      <KeyRow
        secretName="gemini"
        label="우체통 (무료 키)"
        hint="결제수단이 없는 Google 무료 키입니다. 우체통의 분류·자동 승인에 쓰입니다."
        placeholder="Gemini API 키 (AIza...)"
        getKey={getGeminiApiKey}
        saveKey={setGeminiApiKey}
        clearKey={clearGeminiApiKey}
        onChanged={handleChanged}
      />
      <KeyRow
        secretName="tosuni"
        label="토순이 (유료 키)"
        hint="결제수단이 연결된 Google 유료 키입니다. 우체통 키로는 대신 실행하지 않습니다."
        placeholder="토순이 전용 API 키 (AIza...)"
        getKey={getTosuniApiKey}
        saveKey={setTosuniApiKey}
        clearKey={clearTosuniApiKey}
        onChanged={handleChanged}
      />
    </div>
  );
}
