import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TARGET_FILE = 'G:\\내 드라이브\\사이버 토끼 OS\\실험\\codex_usage.json';
const LOCK_FILE = path.join(__dirname, 'update.lock');
const LOG_FILE = path.join(__dirname, 'updater.log');
const TIMEOUT_MS = 20000;

function formatKST(date = new Date()) {
  const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().replace('T', ' ').slice(0, 19);
}

function log(message) {
  const line = `[${formatKST()}] ${message}\n`;
  try {
    fs.appendFileSync(LOG_FILE, line, 'utf8');
  } catch {
    // ignore log write errors
  }
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function acquireLock() {
  if (fs.existsSync(LOCK_FILE)) {
    try {
      const existingPid = Number(fs.readFileSync(LOCK_FILE, 'utf8').trim());
      if (existingPid && isProcessAlive(existingPid)) {
        log(`Skipped: another instance (PID ${existingPid}) is already running.`);
        return false;
      }
    } catch {
      // stale or unreadable lock
    }
  }
  fs.writeFileSync(LOCK_FILE, String(process.pid), 'utf8');
  return true;
}

function releaseLock() {
  try {
    if (fs.existsSync(LOCK_FILE)) {
      const current = fs.readFileSync(LOCK_FILE, 'utf8').trim();
      if (current === String(process.pid)) {
        fs.unlinkSync(LOCK_FILE);
      }
    }
  } catch {
    // ignore
  }
}

function killProcessTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(pid, 'SIGKILL');
    }
  } catch {
    // process may already have exited
  }
}

function readExistingData() {
  try {
    if (fs.existsSync(TARGET_FILE)) {
      return JSON.parse(fs.readFileSync(TARGET_FILE, 'utf8'));
    }
  } catch {
    // ignore parse error
  }
  return null;
}

function writeAtomicJson(data) {
  const dir = path.dirname(TARGET_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tempFile = path.join(dir, `.codex_usage.json.tmp.${process.pid}`);
  try {
    fs.writeFileSync(tempFile, JSON.stringify(data, null, 2) + '\n', 'utf8');
    fs.renameSync(tempFile, TARGET_FILE);
  } catch (err) {
    try {
      if (fs.existsSync(tempFile)) {
        fs.unlinkSync(tempFile);
      }
    } catch {
      // ignore temp cleanup errors
    }
    throw err;
  }
}

function queryCodexRateLimits() {
  return new Promise((resolve, reject) => {
    const child = spawn('cmd.exe', ['/d', '/s', '/c', 'codex.cmd app-server'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    // Drain stderr so verbose child logs cannot block the OS pipe buffer
    child.stderr?.resume();
    child.stdin?.on('error', () => {
      // ignore EPIPE if child exits before stdin write flushes
    });

    let settled = false;
    let buffer = '';

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        killProcessTree(child.pid);
        reject(new Error('Timed out waiting for codex app-server response'));
      }
    }, TIMEOUT_MS);

    const finish = (err, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killProcessTree(child.pid);
      if (err) reject(err);
      else resolve(result);
    };

    child.on('error', (err) => finish(err));

    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }

        if (msg.id === 1) {
          if (msg.error) {
            finish(new Error(`initialize failed: ${JSON.stringify(msg.error)}`));
            return;
          }
          child.stdin.write(
            JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'account/rateLimits/read', params: {} }) + '\n'
          );
        } else if (msg.id === 2) {
          if (msg.error) {
            finish(new Error(`account/rateLimits/read failed: ${JSON.stringify(msg.error)}`));
            return;
          }
          finish(null, msg.result);
          return;
        }
      }
    });

    child.on('exit', (code) => {
      if (!settled) {
        finish(new Error(`codex app-server exited prematurely with code ${code}`));
      }
    });

    child.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name: 'codex-auto-updater', version: '1.1.0' } },
      }) + '\n'
    );
  });
}

async function main() {
  if (!acquireLock()) {
    process.exit(0);
  }

  const queriedAtKST = formatKST();

  try {
    const result = await queryCodexRateLimits();
    const rateLimits = result?.rateLimits;
    const primary = rateLimits?.primary;
    const secondary = rateLimits?.secondary;

    if (!primary || !secondary) {
      throw new Error('Missing primary or secondary rateLimits in response');
    }

    const payload = {
      employeeName: 'Codex',
      queriedBy: 'LocalAutoUpdater',
      queriedAtKST,
      lastAttemptAtKST: queriedAtKST,
      lastSuccessAtKST: queriedAtKST,
      shortTerm: {
        usedPercent: primary.usedPercent,
        remainingPercent: Math.max(0, 100 - Number(primary.usedPercent)),
        resetsAtKST: formatKST(new Date(Number(primary.resetsAt) * 1000)),
      },
      weekly: {
        usedPercent: secondary.usedPercent,
        remainingPercent: Math.max(0, 100 - Number(secondary.usedPercent)),
        resetsAtKST: formatKST(new Date(Number(secondary.resetsAt) * 1000)),
      },
      success: true,
    };

    writeAtomicJson(payload);
    log(`Success: shortTerm=${payload.shortTerm.remainingPercent}% remaining, weekly=${payload.weekly.remainingPercent}% remaining`);
  } catch (err) {
    const existing = readExistingData();
    const previousSuccessAt =
      existing?.lastSuccessAtKST ?? (existing?.success ? existing?.queriedAtKST ?? null : null);
    const fallback = {
      employeeName: existing?.employeeName ?? 'Codex',
      queriedBy: 'LocalAutoUpdater',
      queriedAtKST,
      lastAttemptAtKST: queriedAtKST,
      lastSuccessAtKST: previousSuccessAt,
      shortTerm: existing?.shortTerm ?? null,
      weekly: existing?.weekly ?? null,
      success: false,
      lastError: err instanceof Error ? err.message : String(err),
    };
    writeAtomicJson(fallback);
    log(`Failure: ${fallback.lastError}`);
    process.exitCode = 1;
  } finally {
    releaseLock();
  }
}

main();
