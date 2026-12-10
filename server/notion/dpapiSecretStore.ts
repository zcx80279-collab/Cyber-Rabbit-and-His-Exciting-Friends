import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const DPAPI_TOKEN_FILENAME = 'notion-token.dpapi';
const DPAPI_MAGIC_PREFIX = 'DPAPI-V1:';

export interface DpapiBackend {
  protect: (plaintext: string) => Promise<string>;
  unprotect: (ciphertextBase64: string) => Promise<string>;
}

/**
 * Windows DPAPI (CurrentUser scope) via .NET System.Security.Cryptography.ProtectedData.
 * Plaintext/ciphertext is transferred exclusively via stdin/stdout, never via CLI arguments or temp files.
 */
async function runPowerShellDpapi(mode: 'protect' | 'unprotect', stdinPayload: string): Promise<string> {
  if (process.platform !== 'win32') {
    throw new Error('Windows DPAPI 암호화 저장소는 Windows 환경에서만 사용할 수 있습니다.');
  }

  const script =
    mode === 'protect'
      ? [
          'Add-Type -AssemblyName System.Security',
          '$raw = [Console]::In.ReadToEnd()',
          '$bytes = [System.Text.Encoding]::UTF8.GetBytes($raw)',
          '$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
          '[Console]::Out.Write([Convert]::ToBase64String($enc))',
        ].join('; ')
      : [
          'Add-Type -AssemblyName System.Security',
          '$b64 = ([Console]::In.ReadToEnd()).Trim()',
          '$enc = [Convert]::FromBase64String($b64)',
          '$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
          '[Console]::Out.Write([System.Text.Encoding]::UTF8.GetString($dec))',
        ].join('; ');

  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {
        windowsHide: true,
        maxBuffer: 1024 * 1024,
        encoding: 'utf8',
      },
      (err, stdout, stderr) => {
        if (err) {
          const msg = stderr?.trim() || err.message || 'DPAPI 실행 실패';
          reject(new Error(`DPAPI ${mode} 실패: ${msg}`));
          return;
        }
        resolve(stdout);
      }
    );

    if (!child.stdin) {
      reject(new Error('DPAPI 표준 입력 스트림을 열 수 없습니다.'));
      return;
    }
    child.stdin.write(stdinPayload, 'utf8');
    child.stdin.end();
  });
}

const defaultWindowsDpapiBackend: DpapiBackend = {
  protect: (plaintext: string) => runPowerShellDpapi('protect', plaintext),
  unprotect: (ciphertextBase64: string) => runPowerShellDpapi('unprotect', ciphertextBase64),
};

export function resolveNotionPrivateDir(overrideDir?: string | null): string {
  return path.resolve(
    overrideDir ||
      process.env.CYBERRABBIT_PRIVATE_DIR ||
      path.join(process.cwd(), '.private')
  );
}

export function maskNotionToken(token: string): string {
  const trimmed = token.trim();
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

/** 붙여넣기 때 따라오는 공백·따옴표·보이지 않는 글자·"Bearer " 접두어를 제거합니다. */
export function normalizeNotionToken(raw: string): string {
  return raw
    .replace(/[​-‍﻿]/g, '')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/^bearer\s+/i, '')
    .replace(/\s+/g, '');
}

export class NotionDpapiTokenStore {
  private readonly privateDir: string;
  private readonly tokenFilePath: string;
  private readonly backend: DpapiBackend;
  private cachedToken: string | null | undefined = undefined;

  constructor(options?: { privateDir?: string | null; backend?: DpapiBackend }) {
    this.privateDir = resolveNotionPrivateDir(options?.privateDir);
    this.tokenFilePath = path.join(this.privateDir, DPAPI_TOKEN_FILENAME);
    this.backend = options?.backend || defaultWindowsDpapiBackend;
  }

  getTokenFilePath(): string {
    return this.tokenFilePath;
  }

  async saveToken(rawToken: string): Promise<{ maskedToken: string; storage: 'windows-dpapi' }> {
    const token = normalizeNotionToken(rawToken);
    if (!token || token.length < 10) {
      throw new Error('유효한 Notion Integration Token을 입력해 주세요.');
    }
    if (!/^(ntn|secret)_/.test(token)) {
      throw new Error(
        '노션 키 형식이 아닙니다. 노션 키는 "ntn_" 또는 "secret_"로 시작합니다. 다른 서비스(예: 제미나이·구글) 키를 넣은 것은 아닌지 확인해 주세요. 노션 내 연동(Integration) 설정에서 "내부 연동 시크릿"을 복사해 넣으세요.'
      );
    }
    const encryptedBase64 = (await this.backend.protect(token)).trim();
    if (!encryptedBase64) {
      throw new Error('Windows DPAPI 암호화 결과가 비어 있습니다.');
    }

    await fs.mkdir(this.privateDir, { recursive: true });
    await fs.writeFile(this.tokenFilePath, `${DPAPI_MAGIC_PREFIX}${encryptedBase64}`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    this.cachedToken = token;
    return {
      maskedToken: maskNotionToken(token),
      storage: 'windows-dpapi',
    };
  }

  async loadToken(): Promise<string | null> {
    if (this.cachedToken !== undefined) {
      return this.cachedToken;
    }
    try {
      const content = (await fs.readFile(this.tokenFilePath, 'utf8')).trim();
      if (!content.startsWith(DPAPI_MAGIC_PREFIX)) {
        throw new Error('암호화되지 않았거나 손상된 토큰 파일 형식입니다.');
      }
      const b64 = content.slice(DPAPI_MAGIC_PREFIX.length).trim();
      const plaintext = (await this.backend.unprotect(b64)).trim();
      this.cachedToken = plaintext || null;
      return this.cachedToken;
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        this.cachedToken = null;
        return null;
      }
      throw err;
    }
  }

  async clearToken(): Promise<void> {
    this.cachedToken = null;
    try {
      await fs.unlink(this.tokenFilePath);
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw err;
      }
    }
  }

  async getStatus(): Promise<{
    configured: boolean;
    storage: 'windows-dpapi';
    maskedToken?: string;
  }> {
    const token = await this.loadToken();
    return {
      configured: Boolean(token),
      storage: 'windows-dpapi',
      maskedToken: token ? maskNotionToken(token) : undefined,
    };
  }
}

void execFileAsync;
