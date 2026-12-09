import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { CodingWorkspacePolicy } from '../../src/modules/controlCenter/types/controlCenter.ts';
import { PROJECTS, type ReleaseProject } from './releaseFlow.ts';
import { readLocalStore } from './storage/localFileStore.ts';

const execFileAsync = promisify(execFile);

const MAX_DIFF_CHARS = 24_000;
const DIFF_EXCLUDES = [
  '.private',
  '.env*',
  '*.jks',
  '*.keystore',
  '*.pem',
  '*.key',
  '*secret*',
  '.serena',
  '.claude',
  '.agent',
].map((p) => `:(exclude,glob)**/${p}${p.startsWith('.') && !p.includes('*') ? '/**' : ''}`);

export function isWindowsCDrivePath(targetPath: string): boolean {
  return /^[cC]:[\\/]/.test(targetPath.trim());
}

/**
 * C 드라이브(os.homedir()) 기본 사용을 배제하고 작업 폴더를 해석합니다.
 * 우선순위:
 * 1) CYBERRABBIT_WORKSPACE_DIR 환경변수
 * 2) 중앙통제실 저장소의 customWorkspaceDir
 * 3) Windows D:\ 드라이브가 존재하면 D:\CyberRabbitWorkspace
 * 4) 그 외 환경에서는 os.tmpdir()/CyberRabbitWorkspace
 */
export function resolveSafeWorkspaceDirSync(
  policy?: Partial<CodingWorkspacePolicy> | null,
  env: NodeJS.ProcessEnv = process.env
): string {
  const envDir = env.CYBERRABBIT_WORKSPACE_DIR?.trim();
  if (envDir) return envDir;

  const customDir = policy?.customWorkspaceDir?.trim();
  if (customDir) return customDir;

  if (process.platform === 'win32' && fs.existsSync('D:\\')) {
    return 'D:\\CyberRabbitWorkspace';
  }

  return path.join(os.tmpdir(), 'CyberRabbitWorkspace');
}

export async function resolveSafeWorkspaceDir(
  env: NodeJS.ProcessEnv = process.env
): Promise<string> {
  const store = await readLocalStore().catch(() => null);
  return resolveSafeWorkspaceDirSync(store?.codingWorkspacePolicy, env);
}

async function runGit(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    timeout: 20_000,
    maxBuffer: 10 * 1024 * 1024,
    windowsHide: true,
  });
  return stdout.trim();
}

/** origin 주소가 해당 프로젝트인 저장소만 고릅니다. 다른 저장소의 변경분은 넘기지 않습니다. */
async function findMatchingRepoDir(
  project: ReleaseProject,
  candidateDirs: string[]
): Promise<string | null> {
  const repoName = project.repo.split('/')[1];
  const wanted = project.repo.toLowerCase();
  for (const base of candidateDirs) {
    if (!base) continue;
    for (const dir of [base, path.join(base, repoName)]) {
      if (!fs.existsSync(path.join(dir, '.git'))) continue;
      const url = await runGit(['remote', 'get-url', 'origin'], dir).catch(() => '');
      const slug = url.replace(/\/+$/, '').replace(/\.git$/, '').toLowerCase();
      if (slug.endsWith(`/${wanted}`) || slug.endsWith(`:${wanted}`)) return dir;
    }
  }
  return null;
}

/**
 * 1번 AI가 작업을 마쳤거나 중간에 중단되었을 때,
 * 실제 저장소에 남아있는 git status + git diff를 추출해 2번 AI에게 전달합니다.
 */
export async function captureWorkspaceDiff(params: {
  projectId?: 'os' | 'diary' | 'lovey' | 'etc';
  workspaceDir?: string;
}): Promise<{ ok: boolean; repoDir: string | null; summary: string }> {
  const project =
    params.projectId && params.projectId !== 'etc'
      ? PROJECTS[params.projectId]
      : undefined;

  const safeBase = await resolveSafeWorkspaceDir();
  const extraDirs = (process.env.CYBERRABBIT_CLAUDE_REPO_DIRS || '')
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean);
  const agyDir = process.env.MAGIC_RABBIT_AGY_WORKSPACE?.trim();

  const repoDir = project
    ? await findMatchingRepoDir(project, [
        params.workspaceDir?.trim() || '',
        agyDir || '',
        ...extraDirs,
        safeBase,
        process.cwd(),
      ])
    : null;

  if (!repoDir) {
    return {
      ok: true,
      repoDir: null,
      summary: '',
    };
  }

  try {
    const status = await runGit(['status', '--short'], repoDir);
    const diff = await runGit(['diff', 'HEAD', '--', '.', ...DIFF_EXCLUDES], repoDir);
    const untrackedRaw = await runGit(
      ['ls-files', '--others', '--exclude-standard', '--', '.', ...DIFF_EXCLUDES],
      repoDir
    );
    const untrackedFiles = untrackedRaw.split('\n').filter(Boolean).slice(0, 15);
    const untrackedPreview = untrackedFiles
      .map((file) => {
        try {
          const content = fs.readFileSync(path.join(repoDir, file), 'utf8').slice(0, 1500);
          return `[새 파일] ${file}\n${content}`;
        } catch {
          return `[새 파일] ${file}`;
        }
      })
      .join('\n\n');

    if (!status && !diff && !untrackedPreview) {
      return {
        ok: true,
        repoDir,
        summary: `저장소(${repoDir})에 아직 커밋되지 않은 파일 변경 사항은 없습니다.`,
      };
    }

    const combined = [
      `작업 저장소 경로: ${repoDir}`,
      status ? `[git status]\n${status}` : '',
      diff ? `[git diff HEAD]\n${diff}` : '',
      untrackedPreview ? `[미추적 신규 파일]\n${untrackedPreview}` : '',
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, MAX_DIFF_CHARS);

    return {
      ok: true,
      repoDir,
      summary: combined,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      repoDir,
      summary: `저장소 diff 확인 실패: ${err instanceof Error ? err.message : '알 수 없는 오류'}`,
    };
  }
}
