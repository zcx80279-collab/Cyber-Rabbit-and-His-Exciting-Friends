import React, { useEffect, useRef, useState } from 'react';
import { KeyRound, X, Check, Zap, Trash2 } from 'lucide-react';
import { geminiRequest, GEMINI_MODELS } from '../utils/geminiClient';
import {
  getGeminiApiKey,
  setGeminiApiKey,
  clearGeminiApiKey,
  subscribeGeminiApiKey,
} from '../utils/geminiApiKeyStorage';

export function GeminiApiSettings({
  onClose,
  inline = false,
}: {
  onClose?: () => void;
  inline?: boolean;
}) {
  const [key, setKey] = useState(() => getGeminiApiKey());
  const [configured, setConfigured] = useState(() => !!getGeminiApiKey());
  const [model, setModel] = useState(
    () => localStorage.getItem('omnis_ai_model') || GEMINI_MODELS[0]
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const lock = useRef(false);
  const keyInputRef = useRef<HTMLInputElement | null>(null);

  // Subscribe to key changes
  useEffect(() => {
    const unsub = subscribeGeminiApiKey((newKey) => {
      if (newKey) {
        setKey(newKey);
        setConfigured(true);
      }
    });
    return unsub;
  }, []);

  const getActiveKey = (): string => {
    const inputVal = keyInputRef.current?.value?.replace(/[\r\n\s]/g, '').trim() || '';
    const stateVal = key.replace(/[\r\n\s]/g, '').trim();
    const storedVal = getGeminiApiKey();
    return inputVal || stateVal || storedVal || '';
  };

  const handleKeyInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setKey(val);
    const cleaned = val.replace(/[\r\n\s]/g, '').trim();
    if (cleaned) {
      setGeminiApiKey(cleaned);
      setConfigured(true);
    }
  };

  const refresh = () =>
    geminiRequest('settings', undefined, 'GET').then((data) => {
      const activeKey = getActiveKey();
      const isConfigured = data.configured || !!activeKey;
      setConfigured(isConfigured);
      return data;
    });

  useEffect(() => {
    const currentKey = getActiveKey();
    if (currentKey) {
      setKey(currentKey);
      setConfigured(true);
    }
    void refresh().catch(() => {
      if (getActiveKey()) setConfigured(true);
    });
  }, []);

  const run = async (action: 'save' | 'test' | 'delete') => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice('');

    const activeKey = getActiveKey();

    try {
      if (action === 'save') {
        if (!activeKey) {
          setNotice('API 키를 입력해 주세요.');
          return;
        }
        setGeminiApiKey(activeKey);
        setKey(activeKey);
        setConfigured(true);

        // Attempt background server save
        await geminiRequest('settings', { apiKey: activeKey }).catch(() => {});
        setNotice('키를 저장했어요. 모든 AI 도구에서 함께 사용해요.');
      }

      if (action === 'test') {
        if (!activeKey) {
          setNotice('API 키를 입력해 주세요.');
          return;
        }
        setGeminiApiKey(activeKey);
        setKey(activeKey);
        setConfigured(true);

        await geminiRequest('test', { model, apiKey: activeKey });
        setNotice('Gemini API 연결에 성공했어요!');
      }

      if (action === 'delete') {
        clearGeminiApiKey();
        setKey('');
        setConfigured(false);
        await geminiRequest('settings', undefined, 'DELETE').catch(() => {});
        setNotice('저장한 키를 삭제했어요.');
      }
    } catch (error: any) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const activeKeyExists = !!getActiveKey();

  const panel = (
    <section className="ai-api-panel" aria-label="Gemini API 설정">
      <header>
        <h3>
          <KeyRound size={17} />
          Gemini API 설정
        </h3>
        {onClose && (
          <button type="button" aria-label="API 설정 닫기" onClick={onClose}>
            <X size={18} />
          </button>
        )}
      </header>
      <p>{configured || activeKeyExists ? '사용 가능한 키가 연결되어 있어요.' : '저장된 API 키가 없어요.'}</p>
      <a
        href="https://aistudio.google.com/api-keys"
        target="_blank"
        rel="noopener noreferrer"
      >
        Google AI Studio에서 API 키 발급하기 ↗
      </a>
      <label>
        API 키
        <input
          ref={keyInputRef}
          type="password"
          autoComplete="off"
          aria-label="Gemini API 키"
          disabled={busy}
          value={key}
          onChange={handleKeyInputChange}
          onInput={(e: any) => handleKeyInputChange(e)}
          placeholder="발급받은 Gemini API 키 (AIza...)"
        />
      </label>
      <label>
        생성 모델
        <select
          aria-label="AI 생성 모델"
          disabled={busy}
          value={model}
          onChange={(e) => {
            setModel(e.target.value);
            try {
              localStorage.setItem('omnis_ai_model', e.target.value);
            } catch {
              setNotice('모델 선택을 저장하지 못했어요.');
            }
          }}
        >
          {GEMINI_MODELS.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </label>
      <div className="ai-button-row">
        <button
          type="button"
          disabled={busy || !activeKeyExists}
          onClick={() => void run('save')}
        >
          키 저장
        </button>
        <button
          type="button"
          disabled={busy || !activeKeyExists}
          onClick={() => void run('test')}
        >
          연결 테스트
        </button>
        <button
          type="button"
          disabled={busy || !activeKeyExists}
          onClick={() => void run('delete')}
        >
          저장한 키 삭제
        </button>
      </div>
      <small>
        입력한 키는 세션 및 브라우저 메모리에 보관되어 백업에 포함되지 않아요. 연결 테스트는 실제 짧은 요청을 발신해요.
      </small>
      {notice && <p role="status">{notice}</p>}
    </section>
  );

  return inline ? (
    panel
  ) : (
    <div
      className="ai-settings-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Gemini API 설정 창"
    >
      {panel}
    </div>
  );
}
