const SECRET_VALUE_KEY_RE =
  /^(api[-_]?key|gemini[-_]?api[-_]?key|token|access[-_]?token|refresh[-_]?token|secret|password|authorization|bot[-_]?token|app[-_]?token|companion[-_]?token|desktop[-_]?token|notion[-_]?token)$/i;

const SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /AIza[0-9A-Za-z_-]{20,}/g, replacement: '[REDACTED_API_KEY]' },
  { pattern: /\bsk-(?:ant-|proj-)?[0-9A-Za-z_-]{16,}/g, replacement: '[REDACTED_API_KEY]' },
  { pattern: /\bgh[pousr]_[0-9A-Za-z]{20,}/g, replacement: '[REDACTED_TOKEN]' },
  { pattern: /\b(?:ntn|secret)_[0-9A-Za-z_-]{16,}/g, replacement: '[REDACTED_NOTION_TOKEN]' },
  { pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi, replacement: 'Bearer [REDACTED_TOKEN]' },
  { pattern: /\b\d{6,}:[A-Za-z0-9_-]{24,}\b/g, replacement: '[REDACTED_BOT_TOKEN]' },
  {
    pattern: /(x-(?:gemini-api-key|tosuni-api-key|magic-rabbit-desktop|companion-token)\s*[:=]\s*)([^\s,;]+)/gi,
    replacement: '$1[REDACTED_SECRET]',
  },
];

export function sanitizeSecretText(text: string, extraSecrets: readonly string[] = []): string {
  let result = text;
  for (const secret of extraSecrets) {
    const trimmed = secret.trim();
    if (trimmed.length >= 6 && result.includes(trimmed)) {
      result = result.split(trimmed).join('[REDACTED_SECRET]');
    }
  }
  for (const { pattern, replacement } of SECRET_PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

export function sanitizeSecretPayload<T>(
  value: T,
  extraSecrets: readonly string[] = [],
  seen = new WeakSet<object>()
): T {
  if (typeof value === 'string') {
    return sanitizeSecretText(value, extraSecrets) as T;
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (seen.has(value as object)) {
    return value;
  }
  seen.add(value as object);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeSecretPayload(item, extraSecrets, seen)) as T;
  }

  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_VALUE_KEY_RE.test(key) && typeof entry === 'string' && entry.trim().length > 0) {
      out[key] = '[REDACTED_SECRET]';
    } else {
      out[key] = sanitizeSecretPayload(entry, extraSecrets, seen);
    }
  }
  return out as T;
}
