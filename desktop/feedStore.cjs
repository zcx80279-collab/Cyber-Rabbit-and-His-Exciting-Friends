// 바탕화면 알림창에 쌓이는 알림 목록. 사용자가 직접 지우기 전까지 남아 있고, 앱을 껐다 켜도 유지된다.
const fs = require('node:fs');
const path = require('node:path');

const LEVELS = ['info', 'success', 'warn', 'error'];

function clip(value, max) {
  return String(value ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
}

function sanitizeItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = clip(raw.title, 120);
  if (!title) return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 64) : '',
    level: LEVELS.includes(raw.level) ? raw.level : 'info',
    source: clip(raw.source, 40) || 'OS',
    title,
    body: clip(raw.body, 400),
    at: Number.isFinite(raw.at) ? raw.at : 0,
  };
}

function createFeedStore({ file, max = 300, dedupeMs = 60_000, now = () => Date.now() }) {
  let items = [];
  let seq = 0;
  const listeners = new Set();

  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(parsed)) {
      const seen = new Set();
      items = parsed
        .map(sanitizeItem)
        .filter((item) => item && item.id && item.at && !seen.has(item.id) && seen.add(item.id))
        .slice(0, max);
    }
  } catch {
    items = [];
  }

  function save() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(items, null, 2), 'utf8');
    } catch {}
  }

  function emit() {
    const snapshot = items.slice();
    listeners.forEach((listener) => {
      try { listener(snapshot); } catch {}
    });
  }

  return {
    list: () => items.slice(),
    /** 새 알림을 맨 위에 넣는다. 같은 알림이 짧은 시간 안에 또 오면 무시하고 null을 돌려준다. */
    add(input) {
      const clean = sanitizeItem(input);
      if (!clean) return null;
      const t = now();
      const duplicate = items.some(
        (item) => item.source === clean.source && item.title === clean.title && item.body === clean.body && t - item.at < dedupeMs
      );
      if (duplicate) return null;
      const item = { ...clean, id: `${t.toString(36)}-${(seq++).toString(36)}`, at: t };
      items.unshift(item);
      if (items.length > max) items.length = max;
      save();
      emit();
      return item;
    },
    remove(id) {
      const before = items.length;
      items = items.filter((item) => item.id !== id);
      if (items.length === before) return false;
      save();
      emit();
      return true;
    },
    clear() {
      if (items.length === 0) return false;
      items = [];
      save();
      emit();
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

module.exports = { createFeedStore, sanitizeItem, LEVELS };
