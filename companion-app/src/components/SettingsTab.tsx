import { useState } from 'react';
import { Bell, CheckCircle2, KeyRound, ShieldCheck, Wifi } from 'lucide-react';
import type { CompanionSettings } from '../types/companion';
import { isNativeSecureStorage } from '../services/secureTokenStorage';

interface SettingsTabProps {
  settings: CompanionSettings;
  token: string;
  onSave: (settings: CompanionSettings, token: string) => Promise<void>;
  onTestConnection: (serverUrl: string, token: string) => Promise<string>;
}

export function SettingsTab({ settings, token, onSave, onTestConnection }: SettingsTabProps) {
  const [serverUrl, setServerUrl] = useState(settings.serverUrl);
  const [tokenInput, setTokenInput] = useState(token);
  const [pollingIntervalSec, setPollingIntervalSec] = useState<0 | 10 | 15>(
    settings.pollingIntervalSec
  );
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await onSave({ serverUrl, pollingIntervalSec }, tokenInput);
      setFeedback({ ok: true, text: '설정이 안전하게 저장되었습니다.' });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : '저장 중 오류가 발생했습니다.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const msg = await onTestConnection(serverUrl, tokenInput);
      setFeedback({ ok: true, text: msg });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : '연결 테스트에 실패했습니다.',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 space-y-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Wifi className="h-4 w-4 text-fuchsia-400" />
          Tailscale PC 서버 연결
        </div>

        <div>
          <label className="mb-1 block text-xs text-slate-300">컴패니언 전용 서버 주소 (HTTPS 권장)</label>
          <input
            type="url"
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            placeholder="https://my-pc.tailnet.ts.net"
            className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2.5 text-xs text-white focus:border-fuchsia-400 focus:outline-none"
          />
          <p className="mt-1 text-[11px] text-slate-400">
            PC에서 <code className="text-fuchsia-300">tailscale serve --bg 3001</code> 실행 후 생성된 주소를 입력하세요.
          </p>
        </div>

        <div>
          <label className="mb-1 flex items-center gap-1.5 text-xs text-slate-300">
            <KeyRound className="h-3.5 w-3.5 text-amber-300" />
            인증 토큰 (CYBERRABBIT_COMPANION_TOKEN)
          </label>
          <input
            type="password"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="PC .env에 설정한 컴패니언 토큰"
            className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2.5 text-xs text-white focus:border-fuchsia-400 focus:outline-none"
          />
          <p className="mt-1 flex items-center gap-1 text-[11px] text-emerald-300/90">
            <ShieldCheck className="h-3.5 w-3.5" />
            {isNativeSecureStorage()
              ? 'Android Keystore 기반 암호화 저장소에 보관됩니다.'
              : '웹 미리보기 모드: 세션 메모리에만 임시 보관됩니다.'}
          </p>
        </div>

        <div>
          <label className="mb-1 block text-xs text-slate-300">포그라운드 자동 갱신 주기</label>
          <div className="grid grid-cols-3 gap-2">
            {([10, 15, 0] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => setPollingIntervalSec(sec)}
                className={`rounded-xl border py-2 text-xs font-medium ${
                  pollingIntervalSec === sec
                    ? 'border-fuchsia-400 bg-fuchsia-500/25 text-white'
                    : 'border-white/10 bg-white/5 text-slate-300'
                }`}
              >
                {sec === 0 ? '수동 전용' : `${sec}초`}
              </button>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            앱이 백그라운드로 이동하면 PC 부하 방지를 위해 자동 갱신이 즉시 중지됩니다.
          </p>
        </div>

        {feedback && (
          <div
            className={`flex items-center gap-1.5 rounded-xl border p-2.5 text-xs ${
              feedback.ok
                ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            disabled={testing}
            onClick={handleTest}
            className="flex-1 rounded-xl border border-white/15 bg-white/5 py-2.5 text-xs font-semibold text-slate-100 disabled:opacity-40"
          >
            {testing ? '확인 중...' : '연결 테스트'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="flex-1 rounded-xl bg-fuchsia-600 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
          >
            {saving ? '저장 중...' : '저장'}
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-1.5 text-xs text-slate-400">
        <div className="flex items-center gap-1.5 font-semibold text-slate-200">
          <Bell className="h-4 w-4 text-amber-300" />
          백그라운드 알림 안내
        </div>
        <p className="leading-relaxed">
          앱을 닫아둔 상태에서도 작업 완료·오류 알림을 받으려면 PC 사이버 토끼 OS 중앙통제실의
          <span className="text-slate-200 font-medium"> Telegram 또는 Gotify 알림 설정</span>을 함께 활성화해 주세요.
        </p>
      </div>
    </div>
  );
}
