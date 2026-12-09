// API 키를 앱 데이터 폴더(CYBERRABBIT_PRIVATE_DIR, 업데이트해도 유지됨)에 암호화해서 보관합니다.
// 브라우저 저장소나 서버 메모리에만 두면 업데이트·재시작 때마다 키를 다시 넣어야 하기 때문입니다.
import type { Express } from 'express';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export type SecretName = 'gemini' | 'tosuni';
const NAMES: readonly SecretName[] = ['gemini', 'tosuni'];
const FILE_NAME = 'api-keys.enc.json';

let credentialKey: Buffer | undefined;

function privateDir(): string {
  return path.resolve(process.env.CYBERRABBIT_PRIVATE_DIR || '.local');
}

/** 암호화 키(credential.key). 없으면 새로 만들어 같은 폴더에 둡니다. */
export function encryptionKey(): Buffer {
  if (credentialKey) return credentialKey;
  const dir = privateDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'credential.key');
  let key: Buffer;
  try {
    key = readFileSync(file);
  } catch {
    key = randomBytes(32);
    try {
      writeFileSync(file, key, { mode: 0o600, flag: 'wx' });
    } catch {
      key = readFileSync(file);
    }
  }
  if (key.length !== 32) throw new Error('API 키 암호화 설정을 확인해 주세요.');
  credentialKey = key;
  return key;
}

export function seal(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url');
}

export function open(sealed: string): string {
  const data = Buffer.from(sealed, 'base64url');
  if (data.length < 29) return '';
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
}

function filePath(): string {
  return path.join(privateDir(), FILE_NAME);
}

function readAll(): Partial<Record<SecretName, string>> {
  for (const file of [filePath(), `${filePath()}.bak`]) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      // 파일이 없거나 깨졌으면 백업 파일을 봅니다.
    }
  }
  return {};
}

function writeAll(next: Partial<Record<SecretName, string>>): void {
  mkdirSync(privateDir(), { recursive: true, mode: 0o700 });
  const target = filePath();
  const temp = `${target}.tmp`;
  writeFileSync(temp, JSON.stringify(next), { mode: 0o600 });
  if (existsSync(target)) copyFileSync(target, `${target}.bak`);
  renameSync(temp, target);
}

const clean = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/\s/g, '') : '';

/** 저장된 키를 읽습니다. 없거나 풀 수 없으면 빈 문자열입니다. */
export function readSecret(name: SecretName): string {
  try {
    const sealed = readAll()[name];
    return sealed ? clean(open(sealed)) : '';
  } catch {
    return '';
  }
}

export function saveSecret(name: SecretName, value: string): void {
  const key = clean(value);
  if (!key) throw new Error('키가 비어 있습니다.');
  writeAll({ ...readAll(), [name]: seal(key) });
}

export function clearSecret(name: SecretName): void {
  const all = readAll();
  delete all[name];
  writeAll(all);
}

export function secretStatus(): Record<SecretName, boolean> {
  return { gemini: Boolean(readSecret('gemini')), tosuni: Boolean(readSecret('tosuni')) };
}

/** 키 값은 응답하지 않고 저장 여부만 알려줍니다. */
export function installSecretRoutes(app: Express): void {
  app.get('/api/secrets/status', (_req, res) => res.json(secretStatus()));
  app.post('/api/secrets/:name', (req, res) => {
    const name = req.params.name as SecretName;
    const key = clean(req.body?.apiKey);
    if (!NAMES.includes(name) || key.length < 10 || key.length > 512 || /[\x00-\x1f]/.test(key)) {
      return void res.status(400).json({ error: 'API 키를 확인해 주세요.' });
    }
    try {
      saveSecret(name, key);
      res.json({ ok: true, ...secretStatus() });
    } catch {
      res.status(500).json({ error: 'API 키 저장에 실패했어요. 저장 폴더 권한을 확인해 주세요.' });
    }
  });
  app.delete('/api/secrets/:name', (req, res) => {
    const name = req.params.name as SecretName;
    if (!NAMES.includes(name)) return void res.status(400).json({ error: '알 수 없는 키 이름입니다.' });
    try {
      clearSecret(name);
      res.json({ ok: true, ...secretStatus() });
    } catch {
      res.status(500).json({ error: 'API 키 삭제에 실패했어요.' });
    }
  });
}
