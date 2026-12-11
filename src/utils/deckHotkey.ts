// 단축키 등록: 눌린 키를 desktop/streamDeckInput.ps1 이 실행할 수 있는 이름으로 바꾼다.

export const MAX_HOTKEY_KEYS = 5;

export interface HotkeyEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

export type HotkeyResult = { keys: string; error?: undefined } | { keys?: undefined; error: string };

const NAMED_KEYS: Record<string, string> = {
  Enter: 'Enter', Tab: 'Tab', Escape: 'Esc', ' ': 'Space', Backspace: 'Backspace',
  Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp',
  PageDown: 'PageDown', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
};

const MODIFIER_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'OS']);

// 직접 입력에서 허용하는 이름 (streamDeckInput.ps1 의 KeyCode 와 동일)
const TYPED_NAMES = [
  'Ctrl', 'Control', 'Alt', 'Shift', 'Win', 'Windows', 'Enter', 'Return', 'Tab', 'Esc', 'Escape',
  'Space', 'Backspace', 'Delete', 'Del', 'Insert', 'Home', 'End', 'PageUp', 'PageDown',
  'Up', 'Down', 'Left', 'Right',
];

function mainKeyName(event: HotkeyEventLike): string | null {
  const { key, code } = event;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(key)) return key;
  if (NAMED_KEYS[key]) return NAMED_KEYS[key];
  if (/^[A-Za-z]$/.test(key)) return key.toUpperCase();
  // 한글 입력 상태나 Shift 조합에서는 key 가 달라지므로 물리 키 코드를 사용한다.
  const letter = code.match(/^Key([A-Z])$/);
  if (letter) return letter[1];
  const digit = code.match(/^Digit([0-9])$/);
  if (digit) return digit[1];
  if (/^Numpad[0-9]$/.test(code) && /^[0-9]$/.test(key)) return key;
  if (code === 'Space') return 'Space';
  return null;
}

/** keydown 한 번을 현재 조합 문자열로 변환한다. */
export function hotkeyFromEvent(event: HotkeyEventLike): HotkeyResult {
  if (event.key === 'HangulMode' || event.key === 'HanjaMode') {
    return { error: '한/영, 한자 키는 지원하지 않습니다.' };
  }
  const isModifier = MODIFIER_KEYS.has(event.key);
  const names: string[] = [];
  if (event.ctrlKey || event.key === 'Control') names.push('Ctrl');
  if (event.altKey || event.key === 'Alt') names.push('Alt');
  if (event.shiftKey || event.key === 'Shift') names.push('Shift');
  if (event.metaKey || event.key === 'Meta' || event.key === 'OS') names.push('Win');
  if (!isModifier) {
    const main = mainKeyName(event);
    if (!main) {
      return { error: `지원하지 않는 키입니다: ${event.key} (기호 키와 숫자패드 기호는 등록할 수 없습니다.)` };
    }
    names.push(main);
  }
  return { keys: names.join(' + ') };
}

/** 직접 입력한 조합을 검사하고 표기를 정리한다. */
export function parseTypedHotkey(text: string): HotkeyResult {
  const parts = text.split('+').map((part) => part.trim()).filter(Boolean);
  if (parts.length < 1) return { error: '단축키를 입력하세요.' };
  if (parts.length > MAX_HOTKEY_KEYS) return { error: `키는 ${MAX_HOTKEY_KEYS}개까지 지정할 수 있습니다.` };
  const names: string[] = [];
  for (const part of parts) {
    const named = TYPED_NAMES.find((name) => name.toLowerCase() === part.toLowerCase());
    if (named) names.push(named);
    else if (/^(f([1-9]|1[0-9]|2[0-4])|[a-z0-9])$/i.test(part)) names.push(part.toUpperCase());
    else return { error: `지원하지 않는 키입니다: ${part}` };
  }
  return { keys: names.join(' + ') };
}

type CaptureHandler = (event: KeyboardEvent) => void;
let activeCapture: CaptureHandler | null = null;

function dispatchCapture(event: KeyboardEvent) {
  if (!activeCapture) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  activeCapture(event);
}

// 앱의 전역 단축키(Ctrl+S, Esc 등)보다 먼저 실행되도록 모듈을 불러올 때 한 번만 등록한다.
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', dispatchCapture, true);
  window.addEventListener('keyup', dispatchCapture, true);
}

/** 해제 함수를 호출할 때까지 모든 키 입력을 handler 로만 전달한다. */
export function captureKeyboard(handler: CaptureHandler): () => void {
  activeCapture = handler;
  return () => {
    if (activeCapture === handler) activeCapture = null;
  };
}
