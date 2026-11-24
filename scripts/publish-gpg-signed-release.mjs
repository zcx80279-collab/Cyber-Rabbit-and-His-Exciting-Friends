import { execFileSync, spawnSync } from 'node:child_process';
import { appendFile, chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function runGit(args, { cwd, env, allowFailure = false } = {}) {
  const res = spawnSync('git', args, {
    cwd,
    env: env || process.env,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  if (res.status !== 0 && !allowFailure) {
    const msg = (res.stderr || res.stdout || '').trim();
    throw new Error(`git ${args.join(' ')} 실패 (exit ${res.status}): ${msg}`);
  }
  return res;
}

export function buildReleaseManifest({
  tagName,
  sourceBranch,
  sourceSha,
  packageName = 'com.cyberrabbit.os',
  appVersion,
  versionCode,
  apkFilename,
  apkSha256,
  apkSigningSha1,
  apkSigningSha256,
  gpgKeyId,
  createdAt = new Date().toISOString(),
}) {
  return {
    schema: 'cyberrabbit-gpg-signed-release-manifest/v1',
    tagName,
    sourceBranch,
    sourceCommit: sourceSha,
    packageName,
    version: appVersion || '',
    versionCode: versionCode ? Number(versionCode) : undefined,
    apkFilename,
    apkSha256,
    apkSigningCert: {
      sha1: apkSigningSha1,
      sha256: apkSigningSha256,
    },
    gpgSigningKeyId: gpgKeyId,
    createdAt,
  };
}

async function writeGithubOutputs(pairs) {
  if (!process.env.GITHUB_OUTPUT) return;
  const lines = Object.entries(pairs).map(([k, v]) => `${k}=${String(v ?? '')}`);
  await appendFile(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`, 'utf8');
}

async function main() {
  const token = process.env.APP_TOKEN || process.env.GITHUB_TOKEN || '';
  const repository = process.env.GITHUB_REPOSITORY || '';
  const serverUrl = (process.env.GITHUB_SERVER_URL || 'https://github.com').replace(/\/+$/, '');
  const ledgerBranch = process.env.LEDGER_BRANCH || 'release-signatures';
  const ledgerDir = process.env.LEDGER_DIR || 'releases';
  const tagName = process.env.TAG_NAME || '';
  const sourceSha = process.env.SOURCE_SHA || process.env.GITHUB_SHA || '';
  const sourceBranch = process.env.SOURCE_BRANCH || process.env.GITHUB_REF_NAME || '';
  const gpgKeyId = process.env.GPG_KEY_ID || '';
  const gpgName = process.env.GPG_SIGNER_NAME || 'Cyber Rabbit OS Release Bot';
  const gpgEmail = process.env.GPG_SIGNER_EMAIL || 'zcx80279@gmail.com';
  const gpgWrapper = process.env.GPG_SIGN_WRAPPER || '';
  const gnupgHome = process.env.GNUPGHOME || '';
  const sourceRepoDir = path.resolve(process.env.GIT_REPO_DIR || process.cwd());

  const packageName = process.env.PACKAGE_NAME || 'com.cyberrabbit.os';
  const appName = process.env.APP_NAME || 'Cyber Rabbit OS';

  if (!token) {
    throw new Error('GitHub 인증 토큰(GITHUB_TOKEN 또는 APP_TOKEN)이 설정되어 있지 않습니다.');
  }
  if (!repository || !tagName || !sourceSha || !gpgKeyId || !gpgWrapper || !gnupgHome) {
    throw new Error('GPG 서명 커밋/태그 생성에 필요한 환경 변수가 누락되었습니다.');
  }

  const remoteUrl = `${serverUrl}/${repository}.git`;
  const basicAuth = Buffer.from(`x-access-token:${token}`, 'utf8').toString('base64');
  const authHeader = `AUTHORIZATION: basic ${basicAuth}`;
  const headerConfigArgs = ['-c', `http.${serverUrl}/.extraheader=${authHeader}`];

  const gitEnv = {
    ...process.env,
    GNUPGHOME: gnupgHome,
    GIT_TERMINAL_PROMPT: '0',
    LC_ALL: 'C',
  };

  const gitSigningArgs = [
    '-c',
    `user.name=${gpgName}`,
    '-c',
    `user.email=${gpgEmail}`,
    '-c',
    `user.signingkey=${gpgKeyId}`,
    '-c',
    'commit.gpgsign=true',
    '-c',
    'tag.gpgsign=true',
    '-c',
    `gpg.program=${gpgWrapper}`,
  ];

  // 1. Create and verify GPG-signed annotated tag on the exact source commit (using -c so .git/config is untouched)
  const tagMessage = [
    `${appName} ${tagName}`,
    '',
    `Package: ${packageName}`,
    `APK SHA-256: ${process.env.APK_SHA256 || ''}`,
    `Android Signing SHA-1: ${process.env.APK_SIGNING_SHA1 || ''}`,
    `GPG Key Fingerprint: ${gpgKeyId}`,
  ].join('\n');

  runGit([...gitSigningArgs, 'tag', '-s', '-f', tagName, sourceSha, '-m', tagMessage], {
    cwd: sourceRepoDir,
    env: gitEnv,
  });
  runGit([...gitSigningArgs, 'tag', '-v', tagName], { cwd: sourceRepoDir, env: gitEnv });

  // Push GPG-signed tag
  runGit([...headerConfigArgs, 'push', remoteUrl, `refs/tags/${tagName}:refs/tags/${tagName}`, '--force'], {
    cwd: sourceRepoDir,
    env: gitEnv,
  });
  console.log(`[gpg-release] Pushed & verified GPG-signed tag '${tagName}'.`);

  // 2. Create GPG-signed commit on isolated ledger branch (never alters main/release source branches)
  const configureGitIdentity = (cwd) => {
    runGit(['config', 'user.name', gpgName], { cwd, env: gitEnv });
    runGit(['config', 'user.email', gpgEmail], { cwd, env: gitEnv });
    runGit(['config', 'user.signingkey', gpgKeyId], { cwd, env: gitEnv });
    runGit(['config', 'commit.gpgsign', 'true'], { cwd, env: gitEnv });
    runGit(['config', 'tag.gpgsign', 'true'], { cwd, env: gitEnv });
    runGit(['config', 'gpg.program', gpgWrapper], { cwd, env: gitEnv });
  };

  const tmpWorkDir = await mkdtemp(path.join(os.tmpdir(), 'cyberrabbit-ledger-'));
  try {
    runGit(['init'], { cwd: tmpWorkDir, env: gitEnv });
    runGit(['remote', 'add', 'origin', remoteUrl], { cwd: tmpWorkDir, env: gitEnv });
    configureGitIdentity(tmpWorkDir);

    const lsRemote = runGit(
      [...headerConfigArgs, 'ls-remote', '--heads', 'origin', ledgerBranch],
      { cwd: tmpWorkDir, env: gitEnv }
    );
    const branchExists = lsRemote.stdout.trim().length > 0;

    if (branchExists) {
      runGit([...headerConfigArgs, 'fetch', 'origin', ledgerBranch, '--depth=10'], {
        cwd: tmpWorkDir,
        env: gitEnv,
      });
      runGit(['checkout', '-B', ledgerBranch, `origin/${ledgerBranch}`], {
        cwd: tmpWorkDir,
        env: gitEnv,
      });
    } else {
      runGit(['checkout', '--orphan', ledgerBranch], { cwd: tmpWorkDir, env: gitEnv });
      await writeFile(
        path.join(tmpWorkDir, 'README.md'),
        [
          `# ${appName} - GPG Signed Release Signatures Ledger`,
          '',
          'This branch stores GPG-signed release manifests generated by GitHub Actions.',
          'Source branches (`main`, `release`) are never modified by this ledger.',
          '',
        ].join('\n'),
        'utf8'
      );
    }

    const manifest = buildReleaseManifest({
      tagName,
      sourceBranch,
      sourceSha,
      packageName,
      appVersion: process.env.APP_VERSION || '',
      versionCode: process.env.VERSION_CODE || '',
      apkFilename: process.env.APK_FILENAME || '',
      apkSha256: process.env.APK_SHA256 || '',
      apkSigningSha1: process.env.APK_SIGNING_SHA1 || '',
      apkSigningSha256: process.env.APK_SIGNING_SHA256 || '',
      gpgKeyId,
    });

    const manifestRelPath = path.posix.join(ledgerDir, `${tagName}.json`);
    const manifestAbsPath = path.join(tmpWorkDir, manifestRelPath);
    await mkdir(path.dirname(manifestAbsPath), { recursive: true });
    await writeFile(manifestAbsPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

    runGit(['add', '-A'], { cwd: tmpWorkDir, env: gitEnv });
    runGit(
      ['commit', '-S', '-m', `chore(release): GPG-signed manifest for ${tagName}`],
      { cwd: tmpWorkDir, env: gitEnv }
    );
    runGit(['verify-commit', 'HEAD'], { cwd: tmpWorkDir, env: gitEnv });

    let pushed = false;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const pushRes = runGit(
        [...headerConfigArgs, 'push', 'origin', `HEAD:refs/heads/${ledgerBranch}`],
        { cwd: tmpWorkDir, env: gitEnv, allowFailure: attempt < 3 }
      );
      if (pushRes.status === 0) {
        pushed = true;
        break;
      }
      runGit([...headerConfigArgs, 'fetch', 'origin', ledgerBranch, '--depth=10'], {
        cwd: tmpWorkDir,
        env: gitEnv,
      });
      runGit(['rebase', `origin/${ledgerBranch}`], { cwd: tmpWorkDir, env: gitEnv });
    }

    if (!pushed) {
      throw new Error(`GPG 서명 커밋을 '${ledgerBranch}' 브랜치에 푸시하지 못했습니다.`);
    }

    const commitSha = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: tmpWorkDir,
      env: gitEnv,
      encoding: 'utf8',
    }).trim();

    await writeGithubOutputs({
      ledger_branch: ledgerBranch,
      ledger_commit_sha: commitSha,
      ledger_manifest_path: manifestRelPath,
      signed_tag_name: tagName,
    });

    console.log(
      `[gpg-release] Pushed & verified GPG-signed commit ${commitSha} on '${ledgerBranch}' (${manifestRelPath}).`
    );
  } finally {
    await rm(tmpWorkDir, { recursive: true, force: true });
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const currentPath = fileURLToPath(import.meta.url);

if (invokedPath === currentPath) {
  main().catch((err) => {
    console.error(`::error::${err.message}`);
    process.exitCode = 1;
  });
}
