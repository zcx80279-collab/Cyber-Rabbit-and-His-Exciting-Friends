import crypto from 'node:crypto';
import { appendFile, chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VAULT_FORMAT = 'cyberrabbit-android-keystore-vault';
export const VAULT_VERSION = 1;
export const VAULT_ASSET_NAME = 'cyberrabbit-keystore.vault.enc';
export const VAULT_RELEASE_TAG = 'android-signing-vault';
export const VAULT_RELEASE_NAME = 'Android Signing Keystore Vault (DO NOT PUBLISH)';
export const MIN_VAULT_PASSWORD_LENGTH = 8;

export const DEFAULT_SCRYPT_PARAMS = Object.freeze({
  N: 65536,
  r: 8,
  p: 1,
  keyLen: 32,
});

const MAX_SCRYPT_N = 131072;
const MAX_SCRYPT_R = 16;
const MAX_SCRYPT_P = 4;
const SCRYPT_MAXMEM = 256 * 1024 * 1024;

const JKS_MAGIC = [0xfe, 0xed, 0xfe, 0xed];
const JCEKS_MAGIC = [0xce, 0xce, 0xce, 0xce];

export function looksLikeKeystoreBinary(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 32) {
    return false;
  }
  const [b0, b1, b2, b3] = buf;

  // PKCS12 / DER ASN.1 SEQUENCE tag (0x30)
  if (b0 === 0x30 && (b1 === 0x80 || (b1 & 0x80) !== 0 || b1 > 0)) {
    return true;
  }
  // JKS magic 0xFEEDFEED
  if (b0 === JKS_MAGIC[0] && b1 === JKS_MAGIC[1] && b2 === JKS_MAGIC[2] && b3 === JKS_MAGIC[3]) {
    return true;
  }
  // JCEKS magic 0xCECECECE
  if (
    b0 === JCEKS_MAGIC[0] &&
    b1 === JCEKS_MAGIC[1] &&
    b2 === JCEKS_MAGIC[2] &&
    b3 === JCEKS_MAGIC[3]
  ) {
    return true;
  }
  return false;
}

export function normalizeBase64Input(raw) {
  let text = String(raw ?? '');
  text = text.replace(/^\uFEFF/, '').trim();
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1).trim();
  }
  text = text.replace(/^data:[^;,]+;base64,/i, '');
  text = text
    .split(/\r?\n/)
    .filter((line) => !/^\s*-----(?:BEGIN|END)[^-]*-----\s*$/i.test(line))
    .join('');
  text = text.replace(/\s+/g, '');
  text = text.replace(/-/g, '+').replace(/_/g, '/');
  if (!text) {
    throw new Error('ANDROID_KEYSTORE_BASE64 Secret이 비어 있습니다.');
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) {
    throw new Error(
      'ANDROID_KEYSTORE_BASE64에 유효하지 않은 Base64 문자가 포함되어 있습니다. 공백·따옴표·잘못된 문자가 섞이지 않았는지 확인하세요.'
    );
  }
  const mod = text.length % 4;
  if (mod === 1) {
    throw new Error(
      'ANDROID_KEYSTORE_BASE64 길이가 유효한 Base64 형식이 아닙니다(문자열 일부가 잘렸을 수 있습니다).'
    );
  }
  if (mod > 0) {
    text += '='.repeat(4 - mod);
  }
  return text;
}

export function decodeAndroidKeystoreBase64(raw) {
  if (!raw || !String(raw).trim()) {
    throw new Error('ANDROID_KEYSTORE_BASE64 Secret이 비어 있습니다.');
  }

  const normalized = normalizeBase64Input(raw);
  let decoded = Buffer.from(normalized, 'base64');
  if (decoded.length === 0) {
    throw new Error('디코딩된 키스토어 파일이 비어 있습니다. ANDROID_KEYSTORE_BASE64 Secret을 확인하세요.');
  }

  // Handle accidental double-base64 encoding safely
  if (!looksLikeKeystoreBinary(decoded)) {
    const asAscii = decoded.toString('utf8').trim();
    if (/^[A-Za-z0-9+/_=\-\s]{64,}$/.test(asAscii)) {
      const innerNormalized = normalizeBase64Input(asAscii);
      if (/^[A-Za-z0-9+/]+={0,2}$/.test(innerNormalized)) {
        const innerDecoded = Buffer.from(innerNormalized, 'base64');
        if (looksLikeKeystoreBinary(innerDecoded)) {
          decoded = innerDecoded;
        }
      }
    }
  }

  if (!looksLikeKeystoreBinary(decoded)) {
    throw new Error(
      '디코딩된 데이터가 유효한 Android 키스토어(PKCS12/JKS) 형식이 아닙니다. 원본 .jks/.keystore 파일을 Base64로 인코딩했는지 확인하세요.'
    );
  }

  return decoded;
}

export function validateVaultPassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error(
      'ANDROID_KEYSTORE_BACKUP_PASSPHRASE가 비어 있습니다. 마스터 백업 비밀번호를 설정하세요.'
    );
  }
  if (password.trim().length < MIN_VAULT_PASSWORD_LENGTH) {
    throw new Error(
      `ANDROID_KEYSTORE_BACKUP_PASSPHRASE는 보안을 위해 최소 ${MIN_VAULT_PASSWORD_LENGTH}자 이상이어야 합니다.`
    );
  }
  return password;
}

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function buildVaultAad(envelope) {
  return Buffer.from(
    JSON.stringify({
      format: envelope.format,
      version: envelope.version,
      kdf: envelope.kdf,
      kdfParams: envelope.kdfParams,
      cipher: envelope.cipher,
      metadata: envelope.metadata,
    }),
    'utf8'
  );
}

function validateScryptParams(params) {
  if (!params || typeof params !== 'object') {
    throw new Error('볼트 KDF 파라미터가 누락되었습니다.');
  }
  const N = Number(params.N);
  const r = Number(params.r);
  const p = Number(params.p);
  const keyLen = Number(params.keyLen);
  const isPowerOfTwo = Number.isInteger(N) && N >= 1024 && N <= MAX_SCRYPT_N && (N & (N - 1)) === 0;
  if (!isPowerOfTwo || !Number.isInteger(r) || r < 1 || r > MAX_SCRYPT_R) {
    throw new Error('지원하지 않는 볼트 KDF 파라미터입니다.');
  }
  if (!Number.isInteger(p) || p < 1 || p > MAX_SCRYPT_P || keyLen !== 32) {
    throw new Error('지원하지 않는 볼트 KDF 파라미터입니다.');
  }
  return { N, r, p, keyLen };
}

function normalizeGpgBundle(gpg) {
  if (!gpg || typeof gpg !== 'object') return null;
  if (!gpg.privateKeyArmored || !gpg.passphrase) return null;
  return {
    privateKeyArmored: String(gpg.privateKeyArmored),
    publicKeyArmored: String(gpg.publicKeyArmored || ''),
    passphrase: String(gpg.passphrase),
    keyId: String(gpg.keyId || ''),
    uid: String(gpg.uid || ''),
  };
}

export function encryptKeystoreVault({
  keystoreBytes,
  storePassword,
  keyAlias,
  keyPassword,
  gpg = null,
  metadata = {},
  vaultPassword,
  kdfParams = DEFAULT_SCRYPT_PARAMS,
}) {
  const validVaultPass = validateVaultPassword(vaultPassword);

  const ksBuf = Buffer.isBuffer(keystoreBytes) ? keystoreBytes : Buffer.from(keystoreBytes);
  if (!looksLikeKeystoreBinary(ksBuf)) {
    throw new Error('유효한 Android 키스토어(PKCS12/JKS) 바이너리가 아닙니다.');
  }
  if (typeof storePassword !== 'string' || storePassword.length === 0) {
    throw new Error('키스토어 비밀번호(storePassword)가 비어 있습니다.');
  }
  if (typeof keyAlias !== 'string' || keyAlias.trim().length === 0) {
    throw new Error('키스토어 Alias(keyAlias)가 비어 있습니다.');
  }

  const resolvedKeyPassword = keyPassword || storePassword;
  const resolvedKdf = validateScryptParams(kdfParams);
  const keystoreSha256 = sha256Hex(ksBuf);
  const normalizedGpg = normalizeGpgBundle(gpg);

  const normalizedMetadata = {
    packageName: String(metadata.packageName || 'com.cyberrabbit.os'),
    keyAlias: keyAlias.trim(),
    storeType: String(metadata.storeType || 'PKCS12'),
    sha1: String(metadata.sha1 || ''),
    sha256: String(metadata.sha256 || ''),
    validUntil: String(metadata.validUntil || ''),
    dname: String(metadata.dname || ''),
    gpgKeyId: String(metadata.gpgKeyId || normalizedGpg?.keyId || ''),
    hasGpgKeyPair: Boolean(normalizedGpg),
    keystoreSha256,
    createdAt: String(metadata.createdAt || new Date().toISOString()),
  };

  const salt = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(validVaultPass, salt, resolvedKdf.keyLen, {
    N: resolvedKdf.N,
    r: resolvedKdf.r,
    p: resolvedKdf.p,
    maxmem: SCRYPT_MAXMEM,
  });

  const envelopeHeader = {
    format: VAULT_FORMAT,
    version: VAULT_VERSION,
    kdf: 'scrypt',
    kdfParams: resolvedKdf,
    cipher: 'aes-256-gcm',
    metadata: normalizedMetadata,
  };

  const aad = buildVaultAad(envelopeHeader);
  const payloadObj = {
    keystoreBase64: ksBuf.toString('base64'),
    keystoreSha256,
    storePassword,
    keyAlias: keyAlias.trim(),
    keyPassword: resolvedKeyPassword,
  };
  if (normalizedGpg) {
    payloadObj.gpg = normalizedGpg;
  }

  const plaintext = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ...envelopeHeader,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

export function parseVaultEnvelope(rawInput) {
  let obj = rawInput;

  if (Buffer.isBuffer(rawInput)) {
    obj = rawInput.toString('utf8');
  }

  if (typeof obj === 'string') {
    const trimmed = obj.replace(/^\uFEFF/, '').trim();
    if (!trimmed) {
      throw new Error('암호화 볼트 데이터가 비어 있습니다.');
    }

    let parsed = null;
    if (trimmed.startsWith('{')) {
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        throw new Error('암호화 볼트 JSON 형식이 올바르지 않습니다. 파일 전체를 누락 없이 복사했는지 확인하세요.');
      }
    } else {
      const compact = trimmed.replace(/\s+/g, '');
      if (!/^[A-Za-z0-9+/=_-]+$/.test(compact)) {
        throw new Error('지원하지 않는 암호화 볼트 입력 형식입니다. cyberrabbit-keystore.vault.enc 파일 전체 내용을 입력해 주세요.');
      }
      const standardB64 = compact.replace(/-/g, '+').replace(/_/g, '/');
      try {
        const decodedText = Buffer.from(standardB64, 'base64').toString('utf8').trim();
        parsed = JSON.parse(decodedText);
      } catch {
        throw new Error('암호화 볼트를 해석할 수 없습니다. cyberrabbit-keystore.vault.enc 파일이 올바른지 확인하세요.');
      }
    }
    obj = parsed;
  }

  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('암호화 볼트 형식이 올바르지 않습니다.');
  }
  if (obj.format !== VAULT_FORMAT || obj.version !== VAULT_VERSION) {
    throw new Error(`지원하지 않는 볼트 포맷입니다 (expected ${VAULT_FORMAT} v${VAULT_VERSION}).`);
  }
  if (obj.kdf !== 'scrypt' || obj.cipher !== 'aes-256-gcm') {
    throw new Error('지원하지 않는 볼트 암호화 알고리즘입니다.');
  }
  for (const field of ['salt', 'iv', 'authTag', 'ciphertext']) {
    if (typeof obj[field] !== 'string' || obj[field].length === 0) {
      throw new Error(`볼트 필수 필드(${field})가 누락되었습니다.`);
    }
  }
  if (!obj.metadata || typeof obj.metadata !== 'object') {
    throw new Error('볼트 메타데이터가 누락되었습니다.');
  }

  validateScryptParams(obj.kdfParams);
  return obj;
}

export function serializeVaultEnvelope(envelope) {
  return `${JSON.stringify(envelope)}\n`;
}

export function decryptKeystoreVault(rawVault, vaultPassword) {
  const validVaultPass = validateVaultPassword(vaultPassword);
  const envelope = parseVaultEnvelope(rawVault);
  const kdfParams = validateScryptParams(envelope.kdfParams);

  const salt = Buffer.from(envelope.salt, 'base64');
  const iv = Buffer.from(envelope.iv, 'base64');
  const authTag = Buffer.from(envelope.authTag, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');

  if (salt.length < 16 || iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
    throw new Error('볼트 암호화 파라미터 길이가 올바르지 않습니다. 파일이 손상되었을 수 있습니다.');
  }

  const key = crypto.scryptSync(validVaultPass, salt, kdfParams.keyLen, {
    N: kdfParams.N,
    r: kdfParams.r,
    p: kdfParams.p,
    maxmem: SCRYPT_MAXMEM,
  });

  let plaintext;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(buildVaultAad(envelope));
    decipher.setAuthTag(authTag);
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new Error(
      '볼트 복호화에 실패했습니다. ANDROID_KEYSTORE_BACKUP_PASSPHRASE가 일치하지 않거나 백업 파일이 손상/변조되었습니다.'
    );
  }

  let payload;
  try {
    payload = JSON.parse(plaintext);
  } catch {
    throw new Error('복호화된 볼트 페이로드가 올바른 JSON 형식이 아닙니다.');
  }

  if (!payload || typeof payload.keystoreBase64 !== 'string' || !payload.storePassword || !payload.keyAlias) {
    throw new Error('복호화된 볼트 페이로드에 필수 서명 정보가 누락되었습니다.');
  }

  const keystoreBytes = Buffer.from(payload.keystoreBase64, 'base64');
  if (!looksLikeKeystoreBinary(keystoreBytes)) {
    throw new Error('복호화된 데이터가 유효한 Android 키스토어(PKCS12/JKS) 형식이 아닙니다.');
  }

  const actualSha256 = sha256Hex(keystoreBytes);
  if (payload.keystoreSha256 && actualSha256 !== payload.keystoreSha256) {
    throw new Error('복호화된 키스토어의 SHA-256 체크섬이 일치하지 않습니다.');
  }

  const gpg = normalizeGpgBundle(payload.gpg);

  return {
    keystoreBytes,
    keystoreBase64: keystoreBytes.toString('base64'),
    keystoreSha256: actualSha256,
    storePassword: String(payload.storePassword),
    keyAlias: String(payload.keyAlias),
    keyPassword: String(payload.keyPassword || payload.storePassword),
    gpg,
    metadata: envelope.metadata,
    envelope,
  };
}

function appendGithubEnvLine(name, value) {
  const delimiter = `CYBERRABBIT_EOF_${crypto.randomBytes(12).toString('hex')}`;
  return `${name}<<${delimiter}\n${value}\n${delimiter}\n`;
}

async function runCli() {
  const command = process.argv[2];

  if (command === 'decode-base64') {
    const outPath = process.argv[3] || process.env.KEYSTORE_OUTPUT_PATH || 'android/app/rabbit-release.jks';
    const raw = process.env.ANDROID_KEYSTORE_BASE64 || '';
    const bytes = decodeAndroidKeystoreBase64(raw);
    const resolved = path.resolve(outPath);
    await mkdir(path.dirname(resolved), { recursive: true });
    await writeFile(resolved, bytes, { mode: 0o600 });
    await chmod(resolved, 0o600);
    console.log(`[android-keystore-vault] Decoded fixed release keystore (${bytes.length} bytes) -> ${resolved}`);
    return;
  }

  if (command === 'encrypt') {
    const keystorePath = process.env.KEYSTORE_PATH;
    const outputPath = process.env.VAULT_OUTPUT_PATH;
    if (!keystorePath || !outputPath) {
      throw new Error('encrypt 명령에는 KEYSTORE_PATH 및 VAULT_OUTPUT_PATH 환경 변수가 필요합니다.');
    }

    const keystoreBytes = await readFile(path.resolve(keystorePath));
    let gpgBundle = null;
    if (process.env.GPG_PRIVATE_KEY_PATH && process.env.GPG_PASSPHRASE) {
      const privateKeyArmored = await readFile(path.resolve(process.env.GPG_PRIVATE_KEY_PATH), 'utf8');
      const publicKeyArmored = process.env.GPG_PUBLIC_KEY_PATH
        ? await readFile(path.resolve(process.env.GPG_PUBLIC_KEY_PATH), 'utf8')
        : '';
      gpgBundle = {
        privateKeyArmored,
        publicKeyArmored,
        passphrase: process.env.GPG_PASSPHRASE,
        keyId: process.env.GPG_KEY_ID || '',
        uid: process.env.GPG_UID || '',
      };
    }

    const vaultPassword =
      process.env.VAULT_PASSWORD ||
      process.env.ANDROID_KEYSTORE_BACKUP_PASSPHRASE ||
      process.env.ANDROID_KEYSTORE_VAULT_PASSWORD ||
      '';

    const envelope = encryptKeystoreVault({
      keystoreBytes,
      storePassword: process.env.STORE_PASSWORD || '',
      keyAlias: process.env.KEY_ALIAS || 'rabbit-key',
      keyPassword: process.env.KEY_PASSWORD || process.env.STORE_PASSWORD || '',
      gpg: gpgBundle,
      vaultPassword,
      metadata: {
        packageName: process.env.META_PACKAGE_NAME || 'com.cyberrabbit.os',
        storeType: process.env.META_STORE_TYPE || 'PKCS12',
        sha1: process.env.META_SHA1 || '',
        sha256: process.env.META_SHA256 || '',
        validUntil: process.env.META_VALID_UNTIL || '',
        dname: process.env.META_DNAME || '',
        gpgKeyId: process.env.GPG_KEY_ID || '',
        createdAt: process.env.META_CREATED_AT || new Date().toISOString(),
      },
    });

    const resolvedOut = path.resolve(outputPath);
    await mkdir(path.dirname(resolvedOut), { recursive: true });
    await writeFile(resolvedOut, serializeVaultEnvelope(envelope), { encoding: 'utf8', mode: 0o600 });
    await chmod(resolvedOut, 0o600);
    console.log(
      `[android-keystore-vault] Encrypted vault written (${Buffer.byteLength(serializeVaultEnvelope(envelope))} bytes) -> ${resolvedOut}`
    );
    return;
  }

  if (command === 'decrypt') {
    const inputPath = process.env.VAULT_INPUT_PATH;
    const rawInput = inputPath
      ? await readFile(path.resolve(inputPath), 'utf8')
      : process.env.VAULT_RAW_INPUT || '';
    const keystoreOutPath = process.env.KEYSTORE_OUTPUT_PATH;

    if (!keystoreOutPath) {
      throw new Error('decrypt 명령에는 KEYSTORE_OUTPUT_PATH 환경 변수가 필요합니다.');
    }

    const vaultPassword =
      process.env.VAULT_PASSWORD ||
      process.env.ANDROID_KEYSTORE_BACKUP_PASSPHRASE ||
      process.env.ANDROID_KEYSTORE_VAULT_PASSWORD ||
      '';

    const decrypted = decryptKeystoreVault(rawInput, vaultPassword);

    if (process.env.GITHUB_ACTIONS === 'true') {
      console.log(`::add-mask::${decrypted.storePassword}`);
      console.log(`::add-mask::${decrypted.keyPassword}`);
      console.log(`::add-mask::${decrypted.keystoreBase64}`);
      if (decrypted.gpg?.passphrase) {
        console.log(`::add-mask::${decrypted.gpg.passphrase}`);
      }
    }

    const resolvedKs = path.resolve(keystoreOutPath);
    await mkdir(path.dirname(resolvedKs), { recursive: true });
    await writeFile(resolvedKs, decrypted.keystoreBytes, { mode: 0o600 });
    await chmod(resolvedKs, 0o600);

    if (process.env.SECRETS_OUTPUT_DIR) {
      const secretsDir = path.resolve(process.env.SECRETS_OUTPUT_DIR);
      await mkdir(secretsDir, { recursive: true });
      for (const [filename, content] of [
        ['ks_b64.txt', decrypted.keystoreBase64],
        ['ks_pass.txt', decrypted.storePassword],
        ['ks_alias.txt', decrypted.keyAlias],
        ['ks_keypass.txt', decrypted.keyPassword],
      ]) {
        const filePath = path.join(secretsDir, filename);
        await writeFile(filePath, content, { encoding: 'utf8', mode: 0o600 });
        await chmod(filePath, 0o600);
      }
    }

    if (process.env.KEYSTORE_BASE64_OUTPUT) {
      const b64Out = path.resolve(process.env.KEYSTORE_BASE64_OUTPUT);
      await mkdir(path.dirname(b64Out), { recursive: true });
      await writeFile(b64Out, decrypted.keystoreBase64, { encoding: 'utf8', mode: 0o600 });
      await chmod(b64Out, 0o600);
    }

    if (process.env.NORMALIZED_VAULT_OUTPUT) {
      const normalizedOut = path.resolve(process.env.NORMALIZED_VAULT_OUTPUT);
      await mkdir(path.dirname(normalizedOut), { recursive: true });
      await writeFile(normalizedOut, serializeVaultEnvelope(decrypted.envelope), {
        encoding: 'utf8',
        mode: 0o600,
      });
      await chmod(normalizedOut, 0o600);
    }

    if (decrypted.gpg && process.env.GPG_EXPORT_DIR) {
      const gpgDir = path.resolve(process.env.GPG_EXPORT_DIR);
      await mkdir(gpgDir, { recursive: true });
      await writeFile(path.join(gpgDir, 'gpg-private.asc'), decrypted.gpg.privateKeyArmored, {
        encoding: 'utf8',
        mode: 0o600,
      });
      await writeFile(path.join(gpgDir, 'gpg-public.asc'), decrypted.gpg.publicKeyArmored, {
        encoding: 'utf8',
        mode: 0o644,
      });
      await writeFile(path.join(gpgDir, 'gpg-passphrase.txt'), decrypted.gpg.passphrase, {
        encoding: 'utf8',
        mode: 0o600,
      });
    }

    if (process.env.WRITE_GITHUB_ENV === '1' && process.env.GITHUB_ENV) {
      const envBlocks = [
        appendGithubEnvLine('KEYSTORE_PASSWORD', decrypted.storePassword),
        appendGithubEnvLine('KEY_ALIAS', decrypted.keyAlias),
        appendGithubEnvLine('KEY_PASSWORD', decrypted.keyPassword),
      ];
      if (decrypted.gpg) {
        envBlocks.push(appendGithubEnvLine('RESTORED_GPG_PASSPHRASE', decrypted.gpg.passphrase));
      }
      await appendFile(process.env.GITHUB_ENV, envBlocks.join(''), 'utf8');
    }

    if (process.env.GITHUB_OUTPUT) {
      const outLines = [
        `vault_key_alias=${decrypted.keyAlias}`,
        `vault_keystore_sha256=${decrypted.keystoreSha256}`,
        `vault_has_gpg=${decrypted.gpg ? 'true' : 'false'}`,
        `vault_gpg_key_id=${decrypted.gpg?.keyId || decrypted.metadata.gpgKeyId || ''}`,
        `vault_meta_sha1=${decrypted.metadata.sha1 || ''}`,
        `vault_meta_sha256=${decrypted.metadata.sha256 || ''}`,
        `vault_meta_valid_until=${decrypted.metadata.validUntil || ''}`,
        `vault_meta_created_at=${decrypted.metadata.createdAt || ''}`,
      ].join('\n') + '\n';
      await appendFile(process.env.GITHUB_OUTPUT, outLines, 'utf8');
    }

    console.log(
      `[android-keystore-vault] Decrypted fixed release keystore (${decrypted.keystoreBytes.length} bytes, alias=${decrypted.keyAlias}, hasGpg=${Boolean(decrypted.gpg)}) -> ${resolvedKs}`
    );
    return;
  }

  if (command === 'inspect') {
    const inputPath = process.env.VAULT_INPUT_PATH;
    const rawInput = inputPath
      ? await readFile(path.resolve(inputPath), 'utf8')
      : process.env.VAULT_RAW_INPUT || '';
    const envelope = parseVaultEnvelope(rawInput);
    console.log(`FORMAT=${envelope.format}`);
    console.log(`VERSION=${envelope.version}`);
    console.log(`PACKAGE_NAME=${envelope.metadata.packageName || 'com.cyberrabbit.os'}`);
    console.log(`KEY_ALIAS=${envelope.metadata.keyAlias || ''}`);
    console.log(`STORE_TYPE=${envelope.metadata.storeType || ''}`);
    console.log(`GPG_KEY_ID=${envelope.metadata.gpgKeyId || ''}`);
    console.log(`HAS_GPG=${Boolean(envelope.metadata.hasGpgKeyPair)}`);
    console.log(`SHA1=${envelope.metadata.sha1 || ''}`);
    console.log(`SHA256=${envelope.metadata.sha256 || ''}`);
    console.log(`VALID_UNTIL=${envelope.metadata.validUntil || ''}`);
    console.log(`CREATED_AT=${envelope.metadata.createdAt || ''}`);
    return;
  }

  throw new Error('사용법: node scripts/android-keystore-vault.mjs <decode-base64|encrypt|decrypt|inspect>');
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const currentPath = fileURLToPath(import.meta.url);

if (invokedPath === currentPath) {
  runCli().catch((err) => {
    console.error(`::error::${err.message}`);
    process.exitCode = 1;
  });
}
