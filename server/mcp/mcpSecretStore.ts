import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const DPAPI_MAGIC_PREFIX = 'DPAPI-V1:';
const MCP_SECRETS_FILENAME = 'mcp-secrets.dpapi';

export interface McpDpapiBackend {
  protect: (plaintext: string) => Promise<string>;
  unprotect: (ciphertextBase64: string) => Promise<string>;
}

export interface McpServerSecrets {
  env: Record<string, string>;
  headers: Record<string, string>;
}

type SecretsMap = Record<string, McpServerSecrets>;

/**
 * Windows DPAPI (CurrentUser scope) via stdin/stdout — never passes secrets on CLI args or temp files.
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
        maxBuffer: 4 * 1024 * 1024,
        encoding: 'utf8',
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(`DPAPI ${mode} 실패: ${stderr?.trim() || err.message}`));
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

const defaultWindowsDpapiBackend: McpDpapiBackend = {
  protect: (plaintext) => runPowerShellDpapi('protect', plaintext),
  unprotect: (ciphertextBase64) => runPowerShellDpapi('unprotect', ciphertextBase64),
};

export function resolveMcpPrivateDir(overrideDir?: string | null): string {
  return path.resolve(
    overrideDir ||
      process.env.CYBERRABBIT_PRIVATE_DIR ||
      path.join(process.cwd(), '.private')
  );
}

export function maskSecretValue(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 3)}****${trimmed.slice(-3)}`;
}

export class McpSecretStore {
  private readonly privateDir: string;
  private readonly filePath: string;
  private readonly backend: McpDpapiBackend;
  private cache: SecretsMap | null = null;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(options?: { privateDir?: string | null; backend?: McpDpapiBackend }) {
    this.privateDir = resolveMcpPrivateDir(options?.privateDir);
    this.filePath = path.join(this.privateDir, MCP_SECRETS_FILENAME);
    this.backend = options?.backend || defaultWindowsDpapiBackend;
  }

  getFilePath(): string {
    return this.filePath;
  }

  invalidateCache(): void {
    this.cache = null;
  }

  private async loadAll(): Promise<SecretsMap> {
    if (this.cache) return this.cache;
    let raw: string;
    try {
      raw = await fs.readFile(this.filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.cache = {};
        return this.cache;
      }
      throw error;
    }

    const trimmed = raw.trim();
    if (!trimmed) {
      this.cache = {};
      return this.cache;
    }
    if (!trimmed.startsWith(DPAPI_MAGIC_PREFIX)) {
      throw new Error('MCP 시크릿 파일 형식이 손상되었습니다.');
    }
    const payload = trimmed.slice(DPAPI_MAGIC_PREFIX.length);
    const decrypted = await this.backend.unprotect(payload);
    const parsed = JSON.parse(decrypted) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('MCP 시크릿 복호화 데이터가 유효하지 않습니다.');
    }
    this.cache = parsed as SecretsMap;
    return this.cache;
  }

  private async saveAll(data: SecretsMap): Promise<void> {
    const job = this.writeQueue.then(async () => {
      await fs.mkdir(this.privateDir, { recursive: true });
      const encrypted = (await this.backend.protect(JSON.stringify(data))).trim();
      if (!encrypted) {
        throw new Error('Windows DPAPI 암호화 결과가 비어 있습니다.');
      }
      const tmpPath = `${this.filePath}.tmp`;
      await fs.writeFile(tmpPath, `${DPAPI_MAGIC_PREFIX}${encrypted}`, {
        encoding: 'utf8',
        mode: 0o600,
      });
      await fs.rename(tmpPath, this.filePath);
      this.cache = data;
    });
    this.writeQueue = job.catch(() => {});
    return job;
  }

  async getServerSecrets(serverId: string): Promise<McpServerSecrets> {
    const all = await this.loadAll();
    const entry = all[serverId];
    return {
      env: { ...(entry?.env || {}) },
      headers: { ...(entry?.headers || {}) },
    };
  }

  async getMaskedSecrets(serverId: string): Promise<{
    maskedEnv: Record<string, string>;
    maskedHeaders: Record<string, string>;
  }> {
    const secrets = await this.getServerSecrets(serverId);
    const maskedEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(secrets.env)) {
      maskedEnv[k] = maskSecretValue(v);
    }
    const maskedHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(secrets.headers)) {
      maskedHeaders[k] = maskSecretValue(v);
    }
    return { maskedEnv, maskedHeaders };
  }

  /**
   * Merges secret updates for a server:
   * - non-empty string -> set/overwrite
   * - empty string / undefined -> preserve existing secret if present
   * - null -> delete key
   */
  async updateServerSecrets(
    serverId: string,
    updates: {
      env?: Record<string, string | null>;
      headers?: Record<string, string | null>;
    }
  ): Promise<{ envKeys: string[]; headerKeys: string[] }> {
    const all = await this.loadAll();
    const current: McpServerSecrets = {
      env: { ...(all[serverId]?.env || {}) },
      headers: { ...(all[serverId]?.headers || {}) },
    };

    const applyMap = (
      target: Record<string, string>,
      patch?: Record<string, string | null>
    ) => {
      if (!patch) return;
      for (const [rawKey, rawVal] of Object.entries(patch)) {
        const key = rawKey.trim();
        if (!key) continue;
        if (rawVal === null) {
          delete target[key];
        } else if (typeof rawVal === 'string' && rawVal.trim().length > 0) {
          let value = rawVal.trim();
          if (key === 'NOTION_TOKEN') {
            value = value.replace(/^["'`]+|["'`]+$/g, '').replace(/^bearer\s+/i, '').replace(/\s+/g, '');
            if (!/^(ntn|secret)_/.test(value)) {
              throw new Error(
                'NOTION_TOKEN은 노션 연동 키여야 합니다("ntn_" 또는 "secret_"로 시작). 페이지·데이터베이스 ID나 다른 서비스 키를 넣은 것은 아닌지 확인해 주세요.'
              );
            }
          }
          target[key] = value;
        }
        // Empty string preserves existing value so UI edits don't wipe secrets.
      }
    };

    applyMap(current.env, updates.env);
    applyMap(current.headers, updates.headers);

    const nextAll: SecretsMap = { ...all };
    if (Object.keys(current.env).length === 0 && Object.keys(current.headers).length === 0) {
      delete nextAll[serverId];
    } else {
      nextAll[serverId] = current;
    }

    await this.saveAll(nextAll);
    return {
      envKeys: Object.keys(current.env).sort(),
      headerKeys: Object.keys(current.headers).sort(),
    };
  }

  async deleteServerSecrets(serverId: string): Promise<void> {
    const all = await this.loadAll();
    if (!(serverId in all)) return;
    const nextAll: SecretsMap = { ...all };
    delete nextAll[serverId];
    await this.saveAll(nextAll);
  }
}

export const defaultMcpSecretStore = new McpSecretStore();
