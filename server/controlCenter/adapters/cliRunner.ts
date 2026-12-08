import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const binCache = new Map<string, { path: string | null; checkedAt: number }>();
const BIN_CACHE_TTL_MS = 30_000;

/**
 * Resolves a CLI binary from an ordered list of candidate paths or command names.
 * Results are cached briefly to avoid repeated `where`/`which` subprocesses.
 */
export async function findCliBinary(
  cacheKey: string,
  candidates: string[],
  timeoutMs = 2000
): Promise<string | null> {
  const cached = binCache.get(cacheKey);
  if (cached && Date.now() - cached.checkedAt < BIN_CACHE_TTL_MS) {
    return cached.path;
  }

  let resolved: string | null = null;
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (candidate.includes('\\') || candidate.includes('/')) {
      if (fs.existsSync(candidate)) {
        resolved = candidate;
        break;
      }
      continue;
    }
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    try {
      const { stdout } = await execFileAsync(cmd, [candidate], {
        timeout: timeoutMs,
        windowsHide: true,
      });
      const firstLine = stdout.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim();
      if (firstLine) {
        resolved = firstLine;
        break;
      }
    } catch {
      // Try next candidate
    }
  }

  binCache.set(cacheKey, { path: resolved, checkedAt: Date.now() });
  return resolved;
}

export function clearCliBinaryCache(cacheKey?: string): void {
  if (cacheKey) {
    binCache.delete(cacheKey);
  } else {
    binCache.clear();
  }
}

/**
 * Windows의 npm `.cmd` 실행 파일은 shell을 거치면 인수가 cmd.exe 명령으로 해석될 수 있습니다.
 * 래퍼가 가리키는 실제 프로그램을 찾아 shell 없이 실행할 수 있게 합니다.
 */
export function resolveSpawnTarget(
  cli: string,
  args: string[],
  platform: NodeJS.Platform = process.platform
): { command: string; args: string[] } {
  if (platform !== 'win32' || /\.exe$/i.test(cli)) return { command: cli, args };

  const shim = /\.(cmd|bat)$/i.test(cli) ? cli : `${cli}.cmd`;
  const entry = [...fs.readFileSync(shim, 'utf8').matchAll(/"%(?:~dp0|dp0%)\\?([^"%]+)"/gi)]
    .map((match) => match[1])
    .filter((target) => !/^node\.exe$/i.test(target))
    .pop();
  if (!entry) throw new Error(`CLI 실행 파일을 해석하지 못했습니다: ${shim}`);

  const dir = path.dirname(shim);
  const target = path.join(dir, ...entry.split('\\'));
  if (/\.exe$/i.test(target)) return { command: target, args };

  const localNode = path.join(dir, 'node.exe');
  return {
    command: fs.existsSync(localNode) ? localNode : 'node',
    args: [target, ...args],
  };
}
