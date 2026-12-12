// 브라우저 패널의 순수 로직(Electron 없이 테스트 가능): URL 정리, 키 조합, 업로드 경로 검사, 화면 스냅샷.
const fs = require('node:fs');
const path = require('node:path');

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
const MAX_SNAPSHOT_ITEMS = 300;
const MAX_SNAPSHOT_TEXT = 4000;

// 주소창에 입력한 문장을 http(s) 주소로 바꾼다. 허용하지 않는 형식은 오류로 돌려준다.
function normalizeBrowserUrl(raw) {
  const text = String(raw ?? '').trim();
  if (!text) throw new Error('주소가 비어 있습니다.');
  if (text === 'about:blank') return text;
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[a-z0-9.-]+:\d+(\/|$)/i.test(text)) {
    let parsed;
    try { parsed = new URL(text); } catch { throw new Error('올바른 주소가 아닙니다.'); }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('http, https 주소만 열 수 있습니다.');
    }
    return parsed.toString();
  }
  const looksLikeHost = !/\s/.test(text) && (/^[^\s/]+\.[a-z]{2,}([/:?#]|$)/i.test(text) || /^localhost([:/]|$)/i.test(text));
  if (looksLikeHost) {
    const scheme = /^localhost/i.test(text) ? 'http://' : 'https://';
    try { return new URL(scheme + text).toString(); } catch { throw new Error('올바른 주소가 아닙니다.'); }
  }
  return `https://www.google.com/search?q=${encodeURIComponent(text)}`;
}

const KEY_ALIASES = {
  enter: 'Enter', return: 'Enter', esc: 'Escape', escape: 'Escape', tab: 'Tab', space: ' ',
  backspace: 'Backspace', delete: 'Delete', del: 'Delete',
  up: 'Up', arrowup: 'Up', down: 'Down', arrowdown: 'Down', left: 'Left', arrowleft: 'Left', right: 'Right', arrowright: 'Right',
  home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
};
const MODIFIER_ALIASES = {
  ctrl: 'control', control: 'control', shift: 'shift', alt: 'alt', meta: 'meta', cmd: 'meta', win: 'meta',
};

// "Control+a", "Shift+Tab", "Enter" 같은 문자열을 Electron sendInputEvent용 값으로 바꾼다.
function parseKeyCombo(raw) {
  const text = String(raw ?? '').trim();
  if (!text) throw new Error('키 이름이 비어 있습니다.');
  const parts = text === '+' ? ['+'] : text.split('+').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) throw new Error('키 이름을 읽을 수 없습니다.');
  const keyPart = parts[parts.length - 1];
  const modifiers = [];
  for (const mod of parts.slice(0, -1)) {
    const normalized = MODIFIER_ALIASES[mod.toLowerCase()];
    if (!normalized) throw new Error(`알 수 없는 보조 키: ${mod}`);
    if (!modifiers.includes(normalized)) modifiers.push(normalized);
  }
  const alias = KEY_ALIASES[keyPart.toLowerCase()];
  const keyCode = alias || (keyPart.length === 1 ? keyPart : keyPart[0].toUpperCase() + keyPart.slice(1));
  if (!alias && keyPart.length > 1 && !/^F([1-9]|1[0-2])$/i.test(keyPart)) {
    throw new Error(`지원하지 않는 키: ${keyPart}`);
  }
  return { keyCode: /^f\d+$/i.test(keyCode) ? keyCode.toUpperCase() : keyCode, modifiers, isChar: keyCode.length === 1 };
}

function isInside(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// 에이전트가 올릴 수 있는 파일인지 확인한다: 절대 경로, 허용 폴더 안, 실제 파일, 크기 제한.
function resolveUploadFiles(inputPaths, allowedRoots) {
  const list = Array.isArray(inputPaths) ? inputPaths : [];
  if (!list.length) throw new Error('올릴 파일 경로가 없습니다.');
  if (list.length > 20) throw new Error('한 번에 20개까지만 올릴 수 있습니다.');
  const roots = (allowedRoots || []).map((root) => {
    try { return fs.realpathSync(root); } catch { return null; }
  }).filter(Boolean);
  return list.map((raw) => {
    const value = String(raw ?? '');
    if (!path.isAbsolute(value)) throw new Error(`절대 경로만 사용할 수 있습니다: ${value}`);
    let real;
    try { real = fs.realpathSync(value); } catch { throw new Error(`파일을 찾을 수 없습니다: ${value}`); }
    if (!roots.some((root) => isInside(root, real))) {
      throw new Error(`허용되지 않은 폴더의 파일입니다: ${value}`);
    }
    const stat = fs.statSync(real);
    if (!stat.isFile()) throw new Error(`파일이 아닙니다: ${value}`);
    if (stat.size > MAX_UPLOAD_BYTES) throw new Error(`파일이 너무 큽니다(최대 100MB): ${value}`);
    return real;
  });
}

// 페이지 안에서 실행되어 조작 가능한 요소에 번호표(data-mr-ref)를 붙이고 목록을 돌려준다.
const SNAPSHOT_SCRIPT = `(() => {
  const SEL = 'a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=menuitem],[role=tab],[role=checkbox],[role=option],[role=switch],[contenteditable=""],[contenteditable="true"],[tabindex]:not([tabindex="-1"])';
  document.querySelectorAll('[data-mr-ref]').forEach((el) => el.removeAttribute('data-mr-ref'));
  const items = [];
  let n = 0;
  const short = (s, max) => String(s || '').replace(/\\s+/g, ' ').trim().slice(0, max);
  for (const el of document.querySelectorAll(SEL)) {
    const tag = el.tagName.toLowerCase();
    const type = tag === 'input' ? (el.type || 'text') : '';
    const isFile = type === 'file';
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const visible = rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    if (!visible && !isFile) continue;
    if (el.disabled) continue;
    n += 1;
    el.setAttribute('data-mr-ref', String(n));
    const name = short(el.getAttribute('aria-label') || el.innerText || el.placeholder || el.title || el.alt || '', 80);
    const item = { ref: n, tag, role: el.getAttribute('role') || '', type, name };
    if ('value' in el && type !== 'file' && type !== 'password' && el.value) item.value = short(el.value, 80);
    if (el.checked) item.checked = true;
    if (tag === 'a' && el.href) item.href = short(el.href, 120);
    if (isFile) item.hidden = !visible;
    if (rect.bottom < 0 || rect.top > innerHeight) item.offscreen = true;
    items.push(item);
    if (n >= ${MAX_SNAPSHOT_ITEMS}) break;
  }
  return { url: location.href, title: document.title, items, text: short(document.body ? document.body.innerText : '', ${MAX_SNAPSHOT_TEXT}) };
})()`;

function describeItem(item) {
  const kind = item.role || (item.type ? `${item.tag}:${item.type}` : item.tag);
  const bits = [`[${item.ref}] ${kind}`];
  if (item.name) bits.push(`"${item.name}"`);
  if (item.value) bits.push(`값="${item.value}"`);
  if (item.checked) bits.push('체크됨');
  if (item.href) bits.push(`-> ${item.href}`);
  if (item.hidden) bits.push('(숨김 파일 입력)');
  if (item.offscreen) bits.push('(화면 밖)');
  return bits.join(' ');
}

function formatSnapshot(snapshot) {
  const items = Array.isArray(snapshot?.items) ? snapshot.items : [];
  const lines = [
    `제목: ${snapshot?.title || '(없음)'}`,
    `주소: ${snapshot?.url || ''}`,
    '',
    `조작 가능한 요소 ${items.length}개 (번호를 click/type/upload 도구의 ref로 사용):`,
    ...items.map(describeItem),
  ];
  if (snapshot?.text) lines.push('', '화면 텍스트:', snapshot.text);
  return lines.join('\n');
}

// ---- 에이전트 보안 설정 ----
// allow* 가 false면 에이전트가 그 행동을 하지 못한다. restrictSites가 true면 allowedSites 밖으로 이동하지 못한다.
const DEFAULT_POLICY = Object.freeze({
  allowDelete: false,
  allowEdit: true,
  allowSend: true,
  allowAccount: false,
  allowUpload: true,
  allowPassword: false,
  restrictSites: false,
  allowedSites: [],
});
const ALLOW_ALL_POLICY = Object.freeze({
  allowDelete: true,
  allowEdit: true,
  allowSend: true,
  allowAccount: true,
  allowUpload: true,
  allowPassword: true,
  restrictSites: false,
  allowedSites: [],
});
const MAX_ALLOWED_SITES = 100;
const BLOCKED_MESSAGES = {
  delete: '보안 설정: 사용자가 글·파일 삭제를 차단해 두었습니다.',
  edit: '보안 설정: 사용자가 글·내용 수정 및 입력을 차단해 두었습니다.',
  send: '보안 설정: 사용자가 보내기·제출을 차단해 두었습니다.',
  account: '보안 설정: 사용자가 로그아웃·계정 변경을 차단해 두었습니다.',
  upload: '보안 설정: 사용자가 파일 올리기를 차단해 두었습니다.',
  password: '보안 설정: 사용자가 비밀번호 칸 입력을 차단해 두었습니다.',
};

// 주소나 도메인 입력을 소문자 호스트 이름으로 바꾼다. 못 쓰는 값은 오류.
function normalizeSiteEntry(raw) {
  const text = String(raw ?? '').trim();
  if (!text || /\s/.test(text)) throw new Error('사이트 주소를 확인해 주세요.');
  let host;
  try { host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`).hostname.toLowerCase(); }
  catch { throw new Error('사이트 주소를 확인해 주세요.'); }
  if (!host || (!host.includes('.') && host !== 'localhost')) throw new Error('사이트 주소를 확인해 주세요.');
  return host;
}

function normalizePolicy(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = { ...DEFAULT_POLICY, allowedSites: [] };
  for (const key of ['allowDelete', 'allowEdit', 'allowSend', 'allowAccount', 'allowUpload', 'allowPassword', 'restrictSites']) {
    if (typeof src[key] === 'boolean') out[key] = src[key];
  }
  const seen = new Set();
  for (const entry of Array.isArray(src.allowedSites) ? src.allowedSites : []) {
    try {
      const host = normalizeSiteEntry(entry);
      if (!seen.has(host) && seen.size < MAX_ALLOWED_SITES) { seen.add(host); out.allowedSites.push(host); }
    } catch { /* 잘못된 항목은 버린다 */ }
  }
  return out;
}

function applyPolicyPatch(current, patch) {
  const base = normalizePolicy(current);
  const next = normalizePolicy({ ...base, ...(patch || {}), allowedSites: base.allowedSites });
  if (patch && patch.addSite != null) {
    const host = normalizeSiteEntry(patch.addSite);
    if (next.allowedSites.includes(host)) throw new Error('이미 목록에 있는 사이트예요.');
    if (next.allowedSites.length >= MAX_ALLOWED_SITES) throw new Error(`사이트는 ${MAX_ALLOWED_SITES}개까지 넣을 수 있어요.`);
    next.allowedSites.push(host);
  }
  if (patch && patch.removeSite != null) {
    const host = String(patch.removeSite).trim().toLowerCase();
    next.allowedSites = next.allowedSites.filter((site) => site !== host);
  }
  return next;
}

function isUrlAllowed(url, policy) {
  if (!policy || !policy.restrictSites) return true;
  if (url === 'about:blank') return true;
  let host;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return false; }
  return (policy.allowedSites || []).some((site) => host === site || host.endsWith(`.${site}`));
}

const ACCOUNT_PATTERN = /로그\s?아웃|탈퇴|계정\s?(삭제|해지)|비밀번호\s?(변경|바꾸기)|log\s?out|sign\s?out|delete\s+(my\s+)?account|change\s+password/i;
const DELETE_PATTERN = /삭제|지우기|지우|제거|휴지통|비우기|delete|remove|trash|discard|erase/i;
const EDIT_PATTERN = /수정|편집|고치기|이름\s?변경|edit|modify|rename/i;
const SEND_PATTERN = /보내기|전송|제출|게시|발행|결제|구매|주문|send|submit|publish|checkout|purchase|order/i;

function classifyAction(label) {
  const text = String(label || '').trim();
  if (!text) return null;
  if (ACCOUNT_PATTERN.test(text)) return 'account';
  if (DELETE_PATTERN.test(text)) return 'delete';
  if (EDIT_PATTERN.test(text)) return 'edit';
  if (SEND_PATTERN.test(text)) return 'send';
  return null;
}

function assertActionAllowed(kind, policy) {
  if (!kind || !policy) return;
  const flagMap = {
    delete: 'allowDelete',
    edit: 'allowEdit',
    send: 'allowSend',
    account: 'allowAccount',
    upload: 'allowUpload',
    password: 'allowPassword',
  };
  const flag = flagMap[kind];
  if (flag && policy[flag] === false) {
    throw new Error(BLOCKED_MESSAGES[kind] || '보안 설정에 의해 차단된 작업입니다.');
  }
}

module.exports = {
  MAX_UPLOAD_BYTES,
  SNAPSHOT_SCRIPT,
  DEFAULT_POLICY,
  ALLOW_ALL_POLICY,
  BLOCKED_MESSAGES,
  normalizeBrowserUrl,
  parseKeyCombo,
  resolveUploadFiles,
  formatSnapshot,
  normalizeSiteEntry,
  normalizePolicy,
  applyPolicyPatch,
  isUrlAllowed,
  classifyAction,
  assertActionAllowed,
};
