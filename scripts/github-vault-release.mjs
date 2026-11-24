import { appendFile, chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  VAULT_ASSET_NAME,
  VAULT_RELEASE_NAME,
  VAULT_RELEASE_TAG,
} from './android-keystore-vault.mjs';

export const GPG_VAULT_ASSET_NAME = 'cyberrabbit-keystore-gpg.asc';

const DEFAULT_API_URL = 'https://api.github.com';
const API_VERSION = '2022-11-28';

export function findVaultReleases(
  releases,
  { tagName = VAULT_RELEASE_TAG, releaseName = VAULT_RELEASE_NAME } = {}
) {
  const list = Array.isArray(releases) ? releases : [];
  const matching = list.filter(
    (rel) =>
      rel &&
      (rel.tag_name === tagName || rel.name === releaseName)
  );

  const drafts = matching.filter((rel) => rel.draft === true);
  const published = matching.filter((rel) => rel.draft === false);

  return {
    draftRelease: drafts[0] || null,
    duplicateDrafts: drafts.slice(1),
    publishedReleases: published,
  };
}

export function stripUploadUrlTemplate(uploadUrl) {
  return String(uploadUrl || '').replace(/\{[^}]*\}$/, '');
}

function getRepoContext() {
  const token = process.env.GITHUB_TOKEN || '';
  const repository = process.env.GITHUB_REPOSITORY || '';
  const apiUrl = (process.env.GITHUB_API_URL || DEFAULT_API_URL).replace(/\/+$/, '');

  if (!token) {
    throw new Error('GitHub App 설치 토큰(GITHUB_TOKEN)이 설정되어 있지 않습니다.');
  }
  const [owner, repo] = repository.split('/');
  if (!owner || !repo) {
    throw new Error(`유효하지 않은 GITHUB_REPOSITORY 형식입니다: '${repository}'`);
  }

  return { token, owner, repo, apiUrl };
}

function buildApiHeaders(token, extra = {}) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': API_VERSION,
    'User-Agent': 'cyber-rabbit-os-signing-vault',
    ...extra,
  };
}

async function githubJsonRequest(url, { token, method = 'GET', body, headers = {} }) {
  const res = await fetch(url, {
    method,
    headers: buildApiHeaders(token, body ? { 'Content-Type': 'application/json', ...headers } : headers),
    body: body ? JSON.stringify(body) : undefined,
  });

  if (res.status === 204) {
    return null;
  }

  const text = await res.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = { message: text };
    }
  }

  if (!res.ok) {
    const detail = json?.message || text || `HTTP ${res.status}`;
    throw new Error(`GitHub API 오류 (${method} ${res.status}): ${detail}`);
  }
  return json;
}

export async function listAllReleases({ apiUrl, token, owner, repo, maxPages = 10 }) {
  const all = [];
  for (let page = 1; page <= maxPages; page++) {
    const url = `${apiUrl}/repos/${owner}/${repo}/releases?per_page=100&page=${page}`;
    const pageItems = await githubJsonRequest(url, { token });
    if (!Array.isArray(pageItems) || pageItems.length === 0) {
      break;
    }
    all.push(...pageItems);
    if (pageItems.length < 100) {
      break;
    }
  }
  return all;
}

export async function downloadAssetBytes({ assetApiUrl, token }) {
  // Handle redirect manually so installation token is never forwarded to external object storage URLs
  const initialRes = await fetch(assetApiUrl, {
    method: 'GET',
    headers: buildApiHeaders(token, { Accept: 'application/octet-stream' }),
    redirect: 'manual',
  });

  if (initialRes.status >= 300 && initialRes.status < 400) {
    const redirectLocation = initialRes.headers.get('location');
    if (!redirectLocation) {
      throw new Error(`릴리스 에셋 리다이렉트 URL을 받지 못했습니다 (HTTP ${initialRes.status}).`);
    }
    const downloadRes = await fetch(redirectLocation, {
      method: 'GET',
      headers: { Accept: 'application/octet-stream' },
    });
    if (!downloadRes.ok) {
      throw new Error(`릴리스 에셋 다운로드 실패 (HTTP ${downloadRes.status}).`);
    }
    return Buffer.from(await downloadRes.arrayBuffer());
  }

  if (!initialRes.ok) {
    const errText = await initialRes.text();
    throw new Error(`릴리스 에셋 조회 실패 (HTTP ${initialRes.status}): ${errText}`);
  }

  return Buffer.from(await initialRes.arrayBuffer());
}

async function deleteAsset({ apiUrl, token, owner, repo, assetId }) {
  const url = `${apiUrl}/repos/${owner}/${repo}/releases/assets/${assetId}`;
  await githubJsonRequest(url, { token, method: 'DELETE' });
}

async function uploadReleaseAsset({ uploadUrl, token, filePath, assetName, contentType }) {
  const bytes = await readFile(path.resolve(filePath));
  const baseUploadUrl = stripUploadUrlTemplate(uploadUrl);
  const targetUrl = `${baseUploadUrl}?name=${encodeURIComponent(assetName)}`;

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: buildApiHeaders(token, {
      'Content-Type': contentType,
      'Content-Length': String(bytes.length),
    }),
    body: bytes,
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    const detail = json?.message || text || `HTTP ${res.status}`;
    throw new Error(`Draft Release 에셋 업로드 실패 (${assetName}, HTTP ${res.status}): ${detail}`);
  }
  return json;
}

function warnIfPublished(publishedReleases) {
  if (publishedReleases.length > 0) {
    console.log(
      `::warning::'${VAULT_RELEASE_TAG}' 태그의 릴리스가 Draft가 아닌 공개 상태(${publishedReleases[0].html_url})로 발견되었습니다. 보안을 위해 해당 공개 릴리스를 즉시 삭제하고 Draft만 유지하세요.`
    );
  }
}

async function writeGithubOutputs(pairs) {
  if (!process.env.GITHUB_OUTPUT) return;
  const lines = Object.entries(pairs).map(([k, v]) => `${k}=${String(v ?? '')}`);
  await appendFile(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`, 'utf8');
}

async function handleCheck() {
  const ctx = getRepoContext();
  const releases = await listAllReleases(ctx);
  const { draftRelease, publishedReleases } = findVaultReleases(releases);
  warnIfPublished(publishedReleases);

  const aesAsset = draftRelease?.assets?.find((a) => a.name === VAULT_ASSET_NAME) || null;
  const gpgAsset = draftRelease?.assets?.find((a) => a.name === GPG_VAULT_ASSET_NAME) || null;
  const exists = Boolean(draftRelease && (aesAsset || gpgAsset));

  await writeGithubOutputs({
    vault_exists: exists ? 'true' : 'false',
    aes_vault_exists: aesAsset ? 'true' : 'false',
    gpg_vault_exists: gpgAsset ? 'true' : 'false',
    draft_release_id: draftRelease?.id || '',
    draft_release_url: draftRelease?.html_url || '',
    published_warning: publishedReleases.length > 0 ? 'true' : 'false',
  });

  if (exists) {
    const foundNames = [aesAsset?.name, gpgAsset?.name].filter(Boolean).join(', ');
    console.log(
      `[github-vault-release] Found private Draft Release backup (releaseId=${draftRelease.id}, assets=${foundNames}).`
    );
  } else {
    console.log(`[github-vault-release] No Draft Release vault ('${VAULT_RELEASE_TAG}') found.`);
  }
}

async function handleDownload() {
  const outputPath = process.env.VAULT_OUTPUT_PATH;
  const preferredAssetName = process.env.VAULT_ASSET_NAME || '';
  if (!outputPath) {
    throw new Error('download 명령에는 VAULT_OUTPUT_PATH 환경 변수가 필요합니다.');
  }

  const ctx = getRepoContext();
  const releases = await listAllReleases(ctx);
  const { draftRelease, publishedReleases } = findVaultReleases(releases);
  warnIfPublished(publishedReleases);

  if (!draftRelease) {
    throw new Error(
      `비공개 Draft Release('${VAULT_RELEASE_TAG}')를 찾을 수 없습니다.`
    );
  }

  const assets = draftRelease.assets || [];
  const vaultAsset = preferredAssetName
    ? assets.find((a) => a.name === preferredAssetName)
    : assets.find((a) => a.name === VAULT_ASSET_NAME) || assets.find((a) => a.name === GPG_VAULT_ASSET_NAME);

  if (!vaultAsset) {
    throw new Error(
      `Draft Release('${VAULT_RELEASE_TAG}')에 복구 가능한 백업 파일(${preferredAssetName || `${VAULT_ASSET_NAME} 또는 ${GPG_VAULT_ASSET_NAME}`})이 없습니다.`
    );
  }

  const bytes = await downloadAssetBytes({
    assetApiUrl: vaultAsset.url,
    token: ctx.token,
  });

  const resolvedOut = path.resolve(outputPath);
  await mkdir(path.dirname(resolvedOut), { recursive: true });
  await writeFile(resolvedOut, bytes, { mode: 0o600 });
  await chmod(resolvedOut, 0o600);

  await writeGithubOutputs({
    draft_release_id: draftRelease.id,
    draft_release_url: draftRelease.html_url,
    downloaded_asset_name: vaultAsset.name,
    vault_asset_id: vaultAsset.id,
    vault_asset_size: bytes.length,
    published_warning: publishedReleases.length > 0 ? 'true' : 'false',
  });

  console.log(
    `[github-vault-release] Downloaded '${vaultAsset.name}' (${bytes.length} bytes) from private Draft Release #${draftRelease.id}.`
  );
}

async function handleUpload() {
  const vaultFilePath = process.env.VAULT_FILE_PATH || '';
  const gpgVaultFilePath = process.env.GPG_VAULT_FILE_PATH || '';
  const gpgPublicKeyPath = process.env.GPG_PUBLIC_KEY_PATH || '';
  const fingerprintsFilePath = process.env.FINGERPRINTS_FILE_PATH || '';
  const fingerprintsSigPath = process.env.FINGERPRINTS_SIG_PATH || '';
  const guideFilePath = process.env.GUIDE_FILE_PATH || '';
  const bodyFilePath = process.env.RELEASE_BODY_FILE || '';
  const allowOverwrite = process.env.ALLOW_OVERWRITE === 'true';

  if (!vaultFilePath && !gpgVaultFilePath) {
    throw new Error('upload 명령에는 VAULT_FILE_PATH 또는 GPG_VAULT_FILE_PATH가 필요합니다.');
  }

  const ctx = getRepoContext();
  const releases = await listAllReleases(ctx);
  const { draftRelease, publishedReleases } = findVaultReleases(releases);
  warnIfPublished(publishedReleases);

  const existingVaultAsset = draftRelease?.assets?.find(
    (a) => a.name === VAULT_ASSET_NAME || a.name === GPG_VAULT_ASSET_NAME
  );
  if (existingVaultAsset && !allowOverwrite) {
    throw new Error(
      `이미 비공개 Draft Release('${VAULT_RELEASE_TAG}')에 백업 볼트가 존재합니다. 기존 서명 키를 보호하기 위해 중단했습니다. 덮어쓰려면 allow_overwrite 옵션을 활성화하세요.`
    );
  }

  const releaseBody = bodyFilePath
    ? await readFile(path.resolve(bodyFilePath), 'utf8')
    : 'Cyber Rabbit OS Android permanent release signing keystore & GPG backup vault (DO NOT PUBLISH).';

  let targetRelease = draftRelease;
  if (targetRelease) {
    targetRelease = await githubJsonRequest(
      `${ctx.apiUrl}/repos/${ctx.owner}/${ctx.repo}/releases/${targetRelease.id}`,
      {
        token: ctx.token,
        method: 'PATCH',
        body: {
          tag_name: VAULT_RELEASE_TAG,
          name: VAULT_RELEASE_NAME,
          body: releaseBody,
          draft: true,
          prerelease: false,
        },
      }
    );
  } else {
    targetRelease = await githubJsonRequest(
      `${ctx.apiUrl}/repos/${ctx.owner}/${ctx.repo}/releases`,
      {
        token: ctx.token,
        method: 'POST',
        body: {
          tag_name: VAULT_RELEASE_TAG,
          name: VAULT_RELEASE_NAME,
          body: releaseBody,
          draft: true,
          prerelease: false,
        },
      }
    );
  }

  const filesToUpload = [];
  if (vaultFilePath) {
    filesToUpload.push({
      path: vaultFilePath,
      name: VAULT_ASSET_NAME,
      contentType: 'application/json',
    });
  }
  if (gpgVaultFilePath) {
    filesToUpload.push({
      path: gpgVaultFilePath,
      name: GPG_VAULT_ASSET_NAME,
      contentType: 'application/pgp-encrypted',
    });
  }
  if (gpgPublicKeyPath) {
    filesToUpload.push({
      path: gpgPublicKeyPath,
      name: 'GPG_PUBLIC_KEY.asc',
      contentType: 'application/pgp-keys',
    });
  }
  if (fingerprintsFilePath) {
    filesToUpload.push({
      path: fingerprintsFilePath,
      name: 'SHA_FINGERPRINTS.txt',
      contentType: 'text/plain; charset=utf-8',
    });
  }
  if (fingerprintsSigPath) {
    filesToUpload.push({
      path: fingerprintsSigPath,
      name: 'SHA_FINGERPRINTS.txt.asc',
      contentType: 'application/pgp-signature',
    });
  }
  if (guideFilePath) {
    filesToUpload.push({
      path: guideFilePath,
      name: 'RECOVERY_GUIDE.md',
      contentType: 'text/markdown; charset=utf-8',
    });
  }

  const targetNames = new Set(filesToUpload.map((f) => f.name));
  const currentAssets = Array.isArray(targetRelease.assets) ? targetRelease.assets : [];
  for (const existing of currentAssets) {
    if (targetNames.has(existing.name)) {
      await deleteAsset({
        apiUrl: ctx.apiUrl,
        token: ctx.token,
        owner: ctx.owner,
        repo: ctx.repo,
        assetId: existing.id,
      });
    }
  }

  const uploadedNames = [];
  for (const fileSpec of filesToUpload) {
    await uploadReleaseAsset({
      uploadUrl: targetRelease.upload_url,
      token: ctx.token,
      filePath: fileSpec.path,
      assetName: fileSpec.name,
      contentType: fileSpec.contentType,
    });
    uploadedNames.push(fileSpec.name);
  }

  await writeGithubOutputs({
    draft_release_id: targetRelease.id,
    draft_release_url: targetRelease.html_url,
    uploaded_assets: uploadedNames.join(','),
  });

  console.log(
    `[github-vault-release] Saved encrypted backup to private Draft Release #${targetRelease.id} (${uploadedNames.join(', ')}).`
  );
}

async function runCli() {
  const command = process.argv[2];
  if (command === 'check') return handleCheck();
  if (command === 'download') return handleDownload();
  if (command === 'upload') return handleUpload();
  throw new Error('사용법: node scripts/github-vault-release.mjs <check|download|upload>');
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const currentPath = fileURLToPath(import.meta.url);

if (invokedPath === currentPath) {
  runCli().catch((err) => {
    console.error(`::error::${err.message}`);
    process.exitCode = 1;
  });
}
