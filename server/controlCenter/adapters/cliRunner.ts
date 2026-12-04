import fs from 'node:fs';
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
