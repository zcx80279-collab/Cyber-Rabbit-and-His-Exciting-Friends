import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { appendFile, chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function normalizeArmoredGpgInput(raw, label = 'GPG key') {
  let text = String(raw ?? '').replace(/^\uFEFF/, '').trim();
  if (!text) {
    throw new Error(`${label} 값이 비어 있습니다.`);
  }
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1).trim();
  }
  // Support escaped \n if pasted from single-line JSON/env
  if (!text.includes('\n') && text.includes('\\n')) {
    text = text.replace(/\\n/g, '\n');
  }
  text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  if (!/-----BEGIN PGP /i.test(text)) {
    const compact = text.replace(/\s+/g, '');
    if (/^[A-Za-z0-9+/=_-]+$/.test(compact)) {
      const decoded = Buffer.from(
        compact.replace(/-/g, '+').replace(/_/g, '/'),
        'base64'
      )
        .toString('utf8')
        .replace(/\r\n/g, '\n')
        .trim();
      if (/-----BEGIN PGP /i.test(decoded)) {
        text = decoded;
      }
    }
  }

  if (!/-----BEGIN PGP [A-Z0-9 ]+-----/.test(text)) {
    throw new Error(`${label} 형식이 올바른 ASCII-armored PGP 블록이 아닙니다.`);
  }
  return text.endsWith('\n') ? text : `${text}\n`;
}

export function parseGpgKeyColons(colonOutput) {
  const lines = String(colonOutput || '').split(/\r?\n/);
  let fingerprint = '';
  let keyId = '';
  let uid = '';
  let name = '';
  let email = '';

  for (const line of lines) {
    if (!line) continue;
    const fields = line.split(':');
    const recordType = fields[0];
    if ((recordType === 'sec' || recordType === 'pub') && !keyId) {
      keyId = fields[4] || '';
    } else if (recordType === 'fpr' && !fingerprint && fields[9]) {
      fingerprint = fields[9].trim();
    } else if (recordType === 'uid' && !uid && fields[9]) {
      uid = fields[9].trim();
      const match = uid.match(/^(.*?)\s*<([^>]+)>$/);
      if (match) {
        name = match[1].trim();
        email = match[2].trim();
      } else {
        name = uid;
      }
    }
  }

  return {
    fingerprint,
    keyId: fingerprint || keyId,
    uid,
    name: name || 'Cyber Rabbit OS Release Bot',
    email: email || 'release@cyberrabbit.os',
  };
}

export function buildGpgBatchKeyParams({ name, email, comment = 'Cyber Rabbit OS Release Signing Key', expireDate = '0' }) {
  const safeName = String(name || 'Cyber Rabbit OS Release Bot').replace(/[\r\n]/g, '').trim();
  const safeEmail = String(email || 'release@cyberrabbit.os').replace(/[\r\n]/g, '').trim();
  const safeComment = String(comment).replace(/[\r\n]/g, '').trim();
  const safeExpire = String(expireDate || '0').replace(/[\r\n]/g, '').trim();

  if (!safeName || !safeEmail || !safeEmail.includes('@')) {
    throw new Error('유효한 GPG 서명자 이름과 이메일이 필요합니다.');
  }

  return [
    '%echo Generating Cyber Rabbit OS GPG signing key pair',
    'Key-Type: RSA',
    'Key-Length: 4096',
    'Key-Usage: cert,sign',
    'Subkey-Type: RSA',
    'Subkey-Length: 4096',
    'Subkey-Usage: encrypt,sign',
    `Name-Real: ${safeName}`,
    `Name-Comment: ${safeComment}`,
    `Name-Email: ${safeEmail}`,
    `Expire-Date: ${safeExpire}`,
    '%commit',
  ].join('\n') + '\n';
}

export function runGpg(args, { gnupgHome, input } = {}) {
  const res = spawnSync('gpg', args, {
    env: {
      ...process.env,
      GNUPGHOME: gnupgHome,
      LC_ALL: 'C',
    },
    input,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });

  if (res.error) {
    throw res.error;
  }
  if (res.status !== 0) {
    const detail = (res.stderr || res.stdout || '').trim();
    throw new Error(`gpg 실행 실패 (exit ${res.status}): ${detail}`);
  }
  return res.stdout || '';
}

export async function prepareGpgHome(gnupgHome, passphrase) {
  await mkdir(gnupgHome, { recursive: true });
  await chmod(gnupgHome, 0o700);

  await writeFile(
    path.join(gnupgHome, 'gpg.conf'),
    'batch\nno-tty\npinentry-mode loopback\nyes\n',
    { encoding: 'utf8', mode: 0o600 }
  );
  await writeFile(
    path.join(gnupgHome, 'gpg-agent.conf'),
    'allow-loopback-pinentry\ndefault-cache-ttl 3600\nmax-cache-ttl 7200\n',
    { encoding: 'utf8', mode: 0o600 }
  );

  const passFile = path.join(gnupgHome, '.passphrase');
  await writeFile(passFile, passphrase, { encoding: 'utf8', mode: 0o600 });
  await chmod(passFile, 0o600);

  const wrapperPath = path.join(gnupgHome, 'gpg-sign-wrapper.sh');
  const wrapperScript = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    `export GNUPGHOME="${gnupgHome}"`,
    `exec gpg --batch --no-tty --yes --pinentry-mode loopback --passphrase-file "${passFile}" "$@"`,
    '',
  ].join('\n');
  await writeFile(wrapperPath, wrapperScript, { encoding: 'utf8', mode: 0o700 });
  await chmod(wrapperPath, 0o700);

  return { passFile, wrapperPath };
}

async function writeGithubOutputs(pairs) {
  if (!process.env.GITHUB_OUTPUT) return;
  const lines = Object.entries(pairs).map(([k, v]) => `${k}=${String(v ?? '')}`);
  await appendFile(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`, 'utf8');
}

async function writeGithubEnv(pairs) {
  if (!process.env.GITHUB_ENV) return;
  const lines = Object.entries(pairs).map(([k, v]) => `${k}=${String(v ?? '')}`);
  await appendFile(process.env.GITHUB_ENV, `${lines.join('\n')}\n`, 'utf8');
}

async function handleGenerate() {
  const outDir = path.resolve(process.env.GPG_OUTPUT_DIR || path.join(os.tmpdir(), 'cyberrabbit-gpg-gen'));
  const gnupgHome = path.resolve(process.env.GNUPGHOME || path.join(outDir, 'gnupg'));
  const name = process.env.GPG_NAME || 'Cyber Rabbit OS Release Bot';
  const email = process.env.GPG_EMAIL || 'zcx80279@gmail.com';
  const expireDate = process.env.GPG_EXPIRE_DATE || '0';

  await mkdir(outDir, { recursive: true });
  const passphrase = crypto.randomBytes(24).toString('base64url');
  if (process.env.GITHUB_ACTIONS === 'true') {
    console.log(`::add-mask::${passphrase}`);
  }

  const { passFile } = await prepareGpgHome(gnupgHome, passphrase);
  const batchParams = buildGpgBatchKeyParams({ name, email, expireDate });

  runGpg(
    ['--batch', '--pinentry-mode', 'loopback', '--passphrase-file', passFile, '--gen-key'],
    { gnupgHome, input: batchParams }
  );

  const colonOut = runGpg(['--with-colons', '--list-secret-keys'], { gnupgHome });
  const info = parseGpgKeyColons(colonOut);
  if (!info.fingerprint) {
    throw new Error('생성된 GPG 키의 지문(Fingerprint)을 확인할 수 없습니다.');
  }

  const publicArmored = runGpg(['--armor', '--export', info.fingerprint], { gnupgHome });
  const privateArmored = runGpg(
    [
      '--batch',
      '--yes',
      '--pinentry-mode',
      'loopback',
      '--passphrase-file',
      passFile,
      '--armor',
      '--export-secret-keys',
      info.fingerprint,
    ],
    { gnupgHome }
  );

  const pubPath = path.join(outDir, 'gpg-public.asc');
  const privPath = path.join(outDir, 'gpg-private.asc');
  const passOutPath = path.join(outDir, 'gpg-passphrase.txt');
  await writeFile(pubPath, publicArmored, { encoding: 'utf8', mode: 0o644 });
  await writeFile(privPath, privateArmored, { encoding: 'utf8', mode: 0o600 });
  await writeFile(passOutPath, passphrase, { encoding: 'utf8', mode: 0o600 });

  await writeGithubOutputs({
    gpg_fingerprint: info.fingerprint,
    gpg_key_id: info.keyId,
    gpg_uid: info.uid,
    gpg_name: info.name,
    gpg_email: info.email,
    gpg_public_path: pubPath,
    gpg_private_path: privPath,
    gpg_passphrase_path: passOutPath,
  });

  console.log(`[gpg-signing] Generated RSA-4096 GPG key pair (${info.fingerprint}, uid=${info.uid}).`);
}

async function handleSetup() {
  const rawPrivateKey = process.env.GPG_PRIVATE_KEY_PATH
    ? await readFile(path.resolve(process.env.GPG_PRIVATE_KEY_PATH), 'utf8')
    : process.env.GPG_PRIVATE_KEY || '';
  const passphrase = process.env.GPG_PASSPHRASE_PATH
    ? await readFile(path.resolve(process.env.GPG_PASSPHRASE_PATH), 'utf8')
    : process.env.GPG_PASSPHRASE || '';

  if (!passphrase) {
    throw new Error('GPG_PASSPHRASE Secret이 비어 있습니다.');
  }

  const normalizedKey = normalizeArmoredGpgInput(rawPrivateKey, 'GPG_PRIVATE_KEY');
  const gnupgHome = process.env.GNUPGHOME
    ? path.resolve(process.env.GNUPGHOME)
    : await mkdtemp(path.join(os.tmpdir(), 'cyberrabbit-gnupg-'));

  if (process.env.GITHUB_ACTIONS === 'true') {
    console.log(`::add-mask::${passphrase}`);
  }

  const { passFile, wrapperPath } = await prepareGpgHome(gnupgHome, passphrase);

  runGpg(
    ['--batch', '--yes', '--pinentry-mode', 'loopback', '--passphrase-file', passFile, '--import'],
    { gnupgHome, input: normalizedKey }
  );

  const colonOut = runGpg(['--with-colons', '--list-secret-keys'], { gnupgHome });
  const info = parseGpgKeyColons(colonOut);
  if (!info.fingerprint) {
    throw new Error('가져온 GPG 비밀 키에서 지문을 찾지 못했습니다.');
  }

  const expectedKeyId = (process.env.EXPECTED_GPG_KEY_ID || '').trim().toUpperCase();
  if (expectedKeyId && !info.fingerprint.toUpperCase().endsWith(expectedKeyId) && info.fingerprint.toUpperCase() !== expectedKeyId) {
    throw new Error(`GPG_KEY_ID(${expectedKeyId})와 가져온 키 지문(${info.fingerprint})이 일치하지 않습니다.`);
  }

  // Self-test signing to fail fast on wrong passphrase
  const testSig = runGpg(
    [
      '--batch',
      '--yes',
      '--pinentry-mode',
      'loopback',
      '--passphrase-file',
      passFile,
      '--local-user',
      info.fingerprint,
      '--armor',
      '--detach-sign',
    ],
    { gnupgHome, input: 'cyberrabbit-gpg-healthcheck' }
  );
  if (!testSig.includes('BEGIN PGP SIGNATURE')) {
    throw new Error('GPG 서명 자가 검증에 실패했습니다.');
  }

  if (process.env.CONFIGURE_GIT === '1') {
    const repoDir = path.resolve(process.env.GIT_REPO_DIR || process.cwd());
    const gitOpts = { cwd: repoDir, encoding: 'utf8' };
    execFileSync('git', ['config', 'user.name', info.name], gitOpts);
    execFileSync('git', ['config', 'user.email', info.email], gitOpts);
    execFileSync('git', ['config', 'user.signingkey', info.fingerprint], gitOpts);
    execFileSync('git', ['config', 'commit.gpgsign', 'true'], gitOpts);
    execFileSync('git', ['config', 'tag.gpgsign', 'true'], gitOpts);
    execFileSync('git', ['config', 'gpg.program', wrapperPath], gitOpts);
  }

  if (process.env.GPG_PUBLIC_EXPORT_PATH) {
    const pubOut = path.resolve(process.env.GPG_PUBLIC_EXPORT_PATH);
    await mkdir(path.dirname(pubOut), { recursive: true });
    const pubArmored = runGpg(['--armor', '--export', info.fingerprint], { gnupgHome });
    await writeFile(pubOut, pubArmored, { encoding: 'utf8', mode: 0o644 });
  }

  await writeGithubEnv({
    GNUPGHOME: gnupgHome,
    GPG_PASSPHRASE_FILE: passFile,
    GPG_SIGN_WRAPPER: wrapperPath,
  });

  await writeGithubOutputs({
    gnupg_home: gnupgHome,
    gpg_fingerprint: info.fingerprint,
    gpg_key_id: info.keyId,
    gpg_uid: info.uid,
    gpg_name: info.name,
    gpg_email: info.email,
    gpg_wrapper: wrapperPath,
  });

  console.log(`[gpg-signing] Imported & verified GPG key (${info.fingerprint}, uid=${info.uid}).`);
}

async function handleSignFile() {
  const targetPath = path.resolve(process.argv[3] || process.env.SIGN_FILE_PATH || '');
  const sigPath = path.resolve(process.argv[4] || `${targetPath}.asc`);
  const gnupgHome = path.resolve(process.env.GNUPGHOME || '');
  const passFile = path.resolve(process.env.GPG_PASSPHRASE_FILE || path.join(gnupgHome, '.passphrase'));
  const keyId = process.env.GPG_KEY_ID || '';

  if (!targetPath || !gnupgHome) {
    throw new Error('sign-file 명령에는 파일 경로와 GNUPGHOME 환경 변수가 필요합니다.');
  }

  const args = [
    '--batch',
    '--yes',
    '--no-tty',
    '--pinentry-mode',
    'loopback',
    '--passphrase-file',
    passFile,
    '--armor',
    '--detach-sign',
    '--output',
    sigPath,
  ];
  if (keyId) {
    args.push('--local-user', keyId);
  }
  args.push(targetPath);

  runGpg(args, { gnupgHome });
  runGpg(['--verify', sigPath, targetPath], { gnupgHome });
  console.log(`[gpg-signing] Signed & verified detached signature -> ${sigPath}`);
}

async function handleEncryptFile() {
  const inputPath = path.resolve(process.argv[3] || '');
  const outputPath = path.resolve(process.argv[4] || `${inputPath}.asc`);
  const gnupgHome = path.resolve(process.env.GNUPGHOME || '');
  const passFile = path.resolve(process.env.GPG_PASSPHRASE_FILE || path.join(gnupgHome, '.passphrase'));
  const recipient = process.env.GPG_KEY_ID || '';

  if (!inputPath || !gnupgHome || !recipient) {
    throw new Error('encrypt-file 명령에는 입력 파일, GNUPGHOME, GPG_KEY_ID가 필요합니다.');
  }

  runGpg(
    [
      '--batch',
      '--yes',
      '--no-tty',
      '--pinentry-mode',
      'loopback',
      '--passphrase-file',
      passFile,
      '--trust-model',
      'always',
      '--armor',
      '--local-user',
      recipient,
      '--recipient',
      recipient,
      '--sign',
      '--encrypt',
      '--output',
      outputPath,
      inputPath,
    ],
    { gnupgHome }
  );
  await chmod(outputPath, 0o600);
  console.log(`[gpg-signing] GPG encrypted & signed file -> ${outputPath}`);
}

async function handleDecryptFile() {
  const inputPath = process.env.GPG_INPUT_PATH ? path.resolve(process.env.GPG_INPUT_PATH) : '';
  const rawInput = inputPath ? await readFile(inputPath, 'utf8') : process.env.GPG_RAW_INPUT || '';
  const outputPath = path.resolve(process.env.GPG_OUTPUT_PATH || process.argv[3] || '');
  const gnupgHome = path.resolve(process.env.GNUPGHOME || '');
  const passFile = path.resolve(process.env.GPG_PASSPHRASE_FILE || path.join(gnupgHome, '.passphrase'));

  if (!rawInput || !outputPath || !gnupgHome) {
    throw new Error('decrypt-file 명령에는 암호문 입력, GPG_OUTPUT_PATH, GNUPGHOME이 필요합니다.');
  }

  const tmpIn = path.join(gnupgHome, `decrypt-${Date.now()}.asc`);
  await writeFile(tmpIn, normalizeArmoredGpgInput(rawInput, 'GPG encrypted backup'), {
    encoding: 'utf8',
    mode: 0o600,
  });

  try {
    runGpg(
      [
        '--batch',
        '--yes',
        '--no-tty',
        '--pinentry-mode',
        'loopback',
        '--passphrase-file',
        passFile,
        '--output',
        outputPath,
        '--decrypt',
        tmpIn,
      ],
      { gnupgHome }
    );
    await chmod(outputPath, 0o600);
  } finally {
    await rm(tmpIn, { force: true });
  }
  console.log(`[gpg-signing] GPG decrypted & verified file -> ${outputPath}`);
}

async function runCli() {
  const command = process.argv[2];
  if (command === 'generate') return handleGenerate();
  if (command === 'setup') return handleSetup();
  if (command === 'sign-file') return handleSignFile();
  if (command === 'encrypt-file') return handleEncryptFile();
  if (command === 'decrypt-file') return handleDecryptFile();
  throw new Error('사용법: node scripts/gpg-signing.mjs <generate|setup|sign-file|encrypt-file|decrypt-file>');
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const currentPath = fileURLToPath(import.meta.url);

if (invokedPath === currentPath) {
  runCli().catch((err) => {
    console.error(`::error::${err.message}`);
    process.exitCode = 1;
  });
}
