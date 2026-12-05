import React, { useEffect, useState } from 'react';
import { captureKeyboard, hotkeyFromEvent, parseTypedHotkey, type HotkeyResult } from '../utils/deckHotkey';

interface HotkeyRecorderDialogProps {
  initialKeys: string;
  onConfirm: (keys: string) => void;
  onCancel: () => void;
}

const BUTTON = 'rounded border px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

export function HotkeyRecorderDialog({ initialKeys, onConfirm, onCancel }: HotkeyRecorderDialogProps) {
  const [result, setResult] = useState<HotkeyResult | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState(initialKeys);

  useEffect(() => {
    if (typing) return;
    return captureKeyboard((event) => {
      // PrintScreen 은 keyup 만 전달된다.
      if (event.type === 'keyup' && event.key !== 'PrintScreen') return;
      if (event.repeat) return;
      setResult(hotkeyFromEvent(event));
    });
  }, [typing]);

  const current = typing ? (typed.trim() ? parseTypedHotkey(typed) : null) : result;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="단축키 등록"
        className="w-full max-w-sm rounded-xl border-2 border-[#00f3ff] bg-[#0c0f24] p-4 text-center space-y-3 shadow-[0_0_24px_rgba(0,243,255,0.4)]"
      >
        <div className="text-sm font-bold text-[#effbff]">
          {typing ? '단축키를 직접 입력하세요' : '키보드를 눌러 주세요'}
        </div>

        {typing ? (
          <input
            autoFocus
            value={typed}
            aria-label="단축키 직접 입력"
            placeholder="예: Alt + Tab"
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            className="w-full rounded border border-[#80e5ee66] bg-[#0b0e1e] px-2.5 py-2 text-center text-sm text-white focus:border-[#00f3ff] focus:outline-none"
          />
        ) : (
          <div
            aria-live="polite"
            className="min-h-[52px] flex items-center justify-center rounded-lg border border-dashed border-[#80e5ee88] bg-[#0b0918] px-3 font-mono text-lg font-bold text-[#38f3ff]"
          >
            {current?.keys ?? '입력 대기 중…'}
          </div>
        )}

        <div className={`min-h-[16px] text-[11px] ${current?.error ? 'text-[#ff9db0]' : 'text-[#9fe8b8]'}`}>
          {current?.error ?? (current?.keys ? '입력이 확인되었습니다. 확인을 누르면 저장됩니다.' : '')}
        </div>

        <div className="flex justify-center gap-2">
          <button
            type="button"
            disabled={!current?.keys}
            onClick={() => current?.keys && onConfirm(current.keys)}
            className={`${BUTTON} border-[#00f3ff] bg-[#1a4359] text-white`}
          >
            확인
          </button>
          <button
            type="button"
            onClick={() => {
              setResult(null);
              setTyped('');
            }}
            className={`${BUTTON} border-[#80e5ee55] bg-[#161a36] text-[#d9f7ff]`}
          >
            다시 입력
          </button>
          <button type="button" onClick={onCancel} className={`${BUTTON} border-[#e5a2ff55] bg-[#17122b] text-[#e6ccf5]`}>
            취소
          </button>
        </div>

        <button
          type="button"
          onClick={() => setTyping((v) => !v)}
          className="text-[11px] text-[#80e5ee] underline cursor-pointer"
        >
          {typing ? '키보드로 눌러서 등록' : '눌러서 등록되지 않는 키는 직접 입력'}
        </button>
      </div>
    </div>
  );
}
