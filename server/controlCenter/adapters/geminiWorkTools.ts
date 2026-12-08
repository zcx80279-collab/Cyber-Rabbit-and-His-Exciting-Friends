import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  createDriveFolder,
  createDriveTextFile,
  deleteDriveFile,
  listDriveFiles,
  listGmailMessages,
  listGoogleCalendarEvents,
  readDriveFileText,
  updateDriveTextFile,
} from './googleWorkspaceTools.ts';
import {
  executeControlCenterNotionTool,
  isOsNotionToolName,
} from './osNotionTools.ts';

const execFileAsync = promisify(execFile);

export interface GeminiWorkToolResult {
  ok: boolean;
  output?: unknown;
  errorCode?: string;
  errorMessage?: string;
}

const BLOCKED_GITHUB_CMD_REGEX =
  /\b(?:git\s+(?:push|commit|clone|pull|merge|rebase|checkout)|gh\s+(?:repo|pr|issue|release|workflow))\b/i;

const BLOCKED_SYSTEM_DESTRUCTIVE_REGEX =
  /\b(?:format\s+[a-z]:|diskpart|bcdedit|shutdown\s+\/[sr]|rd\s+\/s\s+\/q\s+[a-z]:\\$)\b/i;

function isGitInternalPath(targetPath: string): boolean {
  const normalized = path.resolve(targetPath).replace(/\\/g, '/').toLowerCase();
  return normalized.includes('/.git/') || normalized.endsWith('/.git');
}

export async function listLocalDirectory(dirPath: string): Promise<GeminiWorkToolResult> {
  try {
    const resolved = path.resolve(dirPath);
    const entries = await fs.readdir(resolved, { withFileTypes: true });
    return {
      ok: true,
      output: {
        path: resolved,
        entries: entries.slice(0, 200).map((e) => ({
          name: e.name,
          type: e.isDirectory() ? 'directory' : 'file',
        })),
      },
    };
  } catch (err: unknown) {
    return {
      ok: false,
      errorCode: 'FS_ERROR',
      errorMessage: err instanceof Error ? err.message : '디렉터리 열람 실패',
    };
  }
}

export async function readLocalFile(filePath: string): Promise<GeminiWorkToolResult> {
  try {
    const resolved = path.resolve(filePath);
    const content = await fs.readFile(resolved, 'utf8');
    return {
      ok: true,
      output: { path: resolved, content: content.slice(0, 32_000) },
    };
  } catch (err: unknown) {
    return {
      ok: false,
      errorCode: 'FS_ERROR',
      errorMessage: err instanceof Error ? err.message : '파일 읽기 실패',
    };
  }
}

export async function writeLocalFile(
  filePath: string,
  content: string
): Promise<GeminiWorkToolResult> {
  if (isGitInternalPath(filePath)) {
    return {
      ok: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: 'Gemini Task 권한 제한: Git 저장소 내부(.git) 직접 수정은 차단되어 있습니다.',
    };
  }
  try {
    const resolved = path.resolve(filePath);
    await fs.mkdir(path.dirname(resolved), { recursive: true });
    await fs.writeFile(resolved, content, 'utf8');
    return { ok: true, output: { path: resolved, bytes: Buffer.byteLength(content, 'utf8') } };
  } catch (err: unknown) {
    return {
      ok: false,
      errorCode: 'FS_ERROR',
      errorMessage: err instanceof Error ? err.message : '파일 쓰기 실패',
    };
  }
}

export async function createLocalDirectory(dirPath: string): Promise<GeminiWorkToolResult> {
  if (isGitInternalPath(dirPath)) {
    return {
      ok: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: 'Gemini Task 권한 제한: Git 저장소 내부(.git) 폴더 생성은 차단되어 있습니다.',
    };
  }
  try {
    const resolved = path.resolve(dirPath);
    await fs.mkdir(resolved, { recursive: true });
    return { ok: true, output: { path: resolved } };
  } catch (err: unknown) {
    return {
      ok: false,
      errorCode: 'FS_ERROR',
      errorMessage: err instanceof Error ? err.message : '폴더 생성 실패',
    };
  }
}

export async function deleteLocalPath(targetPath: string): Promise<GeminiWorkToolResult> {
  const resolved = path.resolve(targetPath);
  if (isGitInternalPath(resolved) || resolved.length <= 4) {
    return {
      ok: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: 'Gemini Task 권한 제한: 드라이브 루트 또는 .git 경로 삭제는 차단되어 있습니다.',
    };
  }
  try {
    await fs.rm(resolved, { recursive: true, force: false });
    return { ok: true, output: { deleted: resolved } };
  } catch (err: unknown) {
    return {
      ok: false,
      errorCode: 'FS_ERROR',
      errorMessage: err instanceof Error ? err.message : '파일/폴더 삭제 실패',
    };
  }
}

/**
 * Auxiliary edit on an existing development output file created by another AI.
 */
export async function auxiliaryEditLocalFile(
  filePath: string,
  target: string,
  replacement: string
): Promise<GeminiWorkToolResult> {
  if (isGitInternalPath(filePath)) {
    return {
      ok: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: 'Gemini Task 권한 제한: Git 내부 파일은 수정할 수 없습니다.',
    };
  }
  try {
    const resolved = path.resolve(filePath);
    const original = await fs.readFile(resolved, 'utf8');
    if (!original.includes(target)) {
      return {
        ok: false,
        errorCode: 'TARGET_NOT_FOUND',
        errorMessage: '대상 문자열을 파일에서 찾을 수 없습니다.',
      };
    }
    const updated = original.replace(target, replacement);
    await fs.writeFile(resolved, updated, 'utf8');
    return { ok: true, output: { path: resolved, updated: true } };
  } catch (err: unknown) {
    return {
      ok: false,
      errorCode: 'FS_ERROR',
      errorMessage: err instanceof Error ? err.message : '보조 수정 실패',
    };
  }
}

/**
 * Local computer command execution for Gemini Task (strictly blocks GitHub direct development).
 */
export async function runLocalComputerCommand(
  command: string,
  cwd?: string
): Promise<GeminiWorkToolResult> {
  const trimmed = command.trim();
  if (!trimmed) {
    return { ok: false, errorCode: 'INVALID_COMMAND', errorMessage: '실행할 명령이 비어 있습니다.' };
  }
  if (BLOCKED_GITHUB_CMD_REGEX.test(trimmed)) {
    return {
      ok: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: 'Gemini Task 권한 제한: GitHub 직접 접근·커밋·푸시 명령은 차단되어 있습니다.',
    };
  }
  if (BLOCKED_SYSTEM_DESTRUCTIVE_REGEX.test(trimmed)) {
    return {
      ok: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: '안전 정책: 파괴적인 시스템 명령은 차단되어 있습니다.',
    };
  }
  try {
    const shell = process.platform === 'win32' ? 'powershell.exe' : '/bin/sh';
    const effectiveCommand =
      process.platform === 'win32'
        ? trimmed
        : trimmed.replace(/^Write-Output\b/i, 'echo');
    const args =
      process.platform === 'win32'
        ? ['-NoProfile', '-NonInteractive', '-Command', effectiveCommand]
        : ['-c', effectiveCommand];
    const { stdout, stderr } = await execFileAsync(shell, args, {
      cwd: cwd ? path.resolve(cwd) : process.cwd(),
      timeout: 30_000,
      maxBuffer: 1024 * 1024 * 2,
      windowsHide: true,
      encoding: 'utf8',
    });
    return {
      ok: true,
      output: {
        stdout: (stdout || '').trim().slice(0, 16_000),
        stderr: (stderr || '').trim().slice(0, 8_000),
      },
    };
  } catch (err: unknown) {
    return {
      ok: false,
      errorCode: 'COMMAND_FAILED',
      errorMessage: err instanceof Error ? err.message : '로컬 명령 실행 실패',
    };
  }
}

export async function executeGeminiWorkTool(
  toolName: string,
  args: Record<string, unknown>,
  googleAccessToken?: string | null
): Promise<GeminiWorkToolResult> {
  switch (toolName) {
    case 'list_local_directory':
      return listLocalDirectory(String(args.path || '.'));
    case 'read_local_file':
      return readLocalFile(String(args.path || ''));
    case 'write_local_file':
      return writeLocalFile(String(args.path || ''), String(args.content ?? ''));
    case 'create_local_directory':
      return createLocalDirectory(String(args.path || ''));
    case 'delete_local_path':
      return deleteLocalPath(String(args.path || ''));
    case 'auxiliary_edit_local_file':
      return auxiliaryEditLocalFile(
        String(args.path || ''),
        String(args.target ?? ''),
        String(args.replacement ?? '')
      );
    case 'run_local_command':
      return runLocalComputerCommand(
        String(args.command || ''),
        typeof args.cwd === 'string' ? args.cwd : undefined
      );
    case 'google_drive_list': {
      const res = await listDriveFiles(googleAccessToken, typeof args.query === 'string' ? args.query : undefined);
      return { ok: res.ok, output: res.data, errorCode: res.errorCode, errorMessage: res.errorMessage };
    }
    case 'google_drive_read': {
      const res = await readDriveFileText(googleAccessToken, String(args.fileId || ''));
      return { ok: res.ok, output: res.data, errorCode: res.errorCode, errorMessage: res.errorMessage };
    }
    case 'google_drive_create_folder': {
      const res = await createDriveFolder(
        googleAccessToken,
        String(args.name || ''),
        typeof args.parentId === 'string' ? args.parentId : undefined
      );
      return { ok: res.ok, output: res.data, errorCode: res.errorCode, errorMessage: res.errorMessage };
    }
    case 'google_drive_create_file': {
      const res = await createDriveTextFile(
        googleAccessToken,
        String(args.name || ''),
        String(args.content ?? ''),
        typeof args.mimeType === 'string' ? args.mimeType : undefined,
        typeof args.parentId === 'string' ? args.parentId : undefined
      );
      return { ok: res.ok, output: res.data, errorCode: res.errorCode, errorMessage: res.errorMessage };
    }
    case 'google_drive_update_file': {
      const res = await updateDriveTextFile(
        googleAccessToken,
        String(args.fileId || ''),
        String(args.content ?? '')
      );
      return { ok: res.ok, output: res.data, errorCode: res.errorCode, errorMessage: res.errorMessage };
    }
    case 'google_drive_delete_file': {
      const res = await deleteDriveFile(googleAccessToken, String(args.fileId || ''));
      return { ok: res.ok, output: res.data, errorCode: res.errorCode, errorMessage: res.errorMessage };
    }
    case 'google_calendar_list': {
      const res = await listGoogleCalendarEvents(googleAccessToken);
      return { ok: res.ok, output: res.data, errorCode: res.errorCode, errorMessage: res.errorMessage };
    }
    case 'google_gmail_list': {
      const res = await listGmailMessages(googleAccessToken);
      return { ok: res.ok, output: res.data, errorCode: res.errorCode, errorMessage: res.errorMessage };
    }
    default: {
      if (isOsNotionToolName(toolName)) {
        const agentId = typeof args.agentId === 'string' && args.agentId.trim() ? args.agentId.trim() : 'gemini_work';
        const res = await executeControlCenterNotionTool(agentId, toolName, args);
        return {
          ok: res.ok,
          output: res,
          errorCode: res.errorCode,
          errorMessage: res.ok ? undefined : res.message,
        };
      }
      return {
        ok: false,
        errorCode: 'UNKNOWN_TOOL',
        errorMessage: `알 수 없는 도구입니다: ${toolName}`,
      };
    }
  }
}
