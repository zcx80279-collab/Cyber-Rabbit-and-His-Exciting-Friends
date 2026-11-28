import type {
  AIServiceId,
  ReferenceDocumentFormat,
  ReferenceProject,
  SavedDeliverable,
} from '../types/controlCenter.ts';

export interface DiskReferenceFileEntry {
  fileName: string;
  title: string;
  format: ReferenceDocumentFormat;
  size: number;
  modifiedAt: string;
  fullPath: string;
}

export interface ReferenceLibraryFsAdapter {
  isAvailable: () => boolean;
  pickDirectory: (title?: string) => Promise<{
    canceled: boolean;
    dirPath?: string;
    name?: string;
  }>;
  listDirectory: (params: {
    rootDir: string;
    pathSegments?: string[];
  }) => Promise<{
    dirPath: string;
    entries: Array<{
      name: string;
      kind: 'folder' | 'file';
      size: number;
      modifiedAt: string;
      fullPath: string;
    }>;
  }>;
  createDirectory: (params: {
    rootDir: string;
    pathSegments?: string[];
    folderName: string;
  }) => Promise<{ dirPath: string; name: string }>;
  checkConflict: (params: {
    destDirPath: string;
    pathSegments?: string[];
    fileName: string;
  }) => Promise<{
    exists: boolean;
    isDirectory: boolean;
    destDirPath: string;
    destFilePath: string;
  }>;
  writeFileUtf8: (params: {
    destDirPath: string;
    pathSegments?: string[];
    fileName: string;
    content: string;
  }) => Promise<{ dirPath: string; filePath: string }>;
  readFileUtf8: (params: {
    rootDir: string;
    pathSegments?: string[];
    fileName: string;
  }) => Promise<{ fileName: string; filePath: string; content: string }>;
}

const WINDOWS_FORBIDDEN_CHARS = /[<>:"/\\|?*\x00-\x1f]/g;
const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function sanitizeWindowsEntryName(
  raw: string,
  fallback = 'untitled'
): string {
  const cleaned = raw
    .replace(WINDOWS_FORBIDDEN_CHARS, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallback;
  }

  const bounded = cleaned.slice(0, 80).replace(/[. ]+$/g, '');
  if (!bounded) return fallback;

  if (WINDOWS_RESERVED_NAMES.test(bounded)) {
    return `${bounded}_item`;
  }
  return bounded;
}

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToUtf8(base64: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(base64, 'base64').toString('utf-8');
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function joinDisplayPath(rootDir: string, ...segments: string[]): string {
  const sep = rootDir.includes('\\') ? '\\' : '/';
  const normalizedRoot = rootDir.replace(/[\\/]+$/, '');
  return [normalizedRoot, ...segments].join(sep);
}

interface DesktopConvenienceFilesApi {
  pickDirectory: (payload?: { title?: string }) => Promise<{
    canceled?: boolean;
    dirPath?: string;
    name?: string;
  }>;
  listDirectory: (payload: {
    rootDir: string;
    pathSegments?: string[];
  }) => Promise<{
    dirPath: string;
    entries: Array<{
      name: string;
      kind: 'folder' | 'file';
      size: number;
      modifiedAt: string;
      fullPath: string;
    }>;
  }>;
  createDirectory: (payload: {
    rootDir: string;
    pathSegments?: string[];
    folderName: string;
  }) => Promise<{ dirPath: string; name: string }>;
  checkConflict: (payload: {
    destDirPath: string;
    pathSegments?: string[];
    fileName: string;
  }) => Promise<{
    exists: boolean;
    isDirectory: boolean;
    destDirPath: string;
    destFilePath: string;
  }>;
  writeFiles: (payload: {
    destDirPath: string;
    pathSegments?: string[];
    files: Array<{ name: string; dataBase64: string }>;
  }) => Promise<{ count: number; dirPath: string }>;
  readFile: (payload: {
    rootDir: string;
    pathSegments?: string[];
    fileName: string;
  }) => Promise<{
    fileName: string;
    filePath: string;
    size: number;
    dataBase64: string;
  }>;
}

function getDesktopConvenienceFiles(): DesktopConvenienceFilesApi | null {
  if (typeof window === 'undefined') return null;
  const desktop = (
    window as unknown as {
      cyberRabbitDesktop?: { convenienceFiles?: DesktopConvenienceFilesApi };
    }
  ).cyberRabbitDesktop;
  return desktop?.convenienceFiles ?? null;
}

export function createDesktopReferenceLibraryFsAdapter(): ReferenceLibraryFsAdapter {
  return {
    isAvailable: () => Boolean(getDesktopConvenienceFiles()),

    async pickDirectory(title = '통합 자료실 저장 폴더 선택') {
      const api = getDesktopConvenienceFiles();
      if (!api) {
        throw new Error(
          '저장 폴더 지정은 Windows 설치형(Electron) 환경에서 사용할 수 있습니다.'
        );
      }
      const res = await api.pickDirectory({ title });
      if (res.canceled || !res.dirPath) {
        return { canceled: true };
      }
      return {
        canceled: false,
        dirPath: res.dirPath,
        name: res.name,
      };
    },

    async listDirectory({ rootDir, pathSegments = [] }) {
      const api = getDesktopConvenienceFiles();
      if (!api) {
        throw new Error('로컬 파일 시스템 브리지를 사용할 수 없습니다.');
      }
      return api.listDirectory({ rootDir, pathSegments });
    },

    async createDirectory({ rootDir, pathSegments = [], folderName }) {
      const api = getDesktopConvenienceFiles();
      if (!api) {
        throw new Error('로컬 파일 시스템 브리지를 사용할 수 없습니다.');
      }
      return api.createDirectory({ rootDir, pathSegments, folderName });
    },

    async checkConflict({ destDirPath, pathSegments = [], fileName }) {
      const api = getDesktopConvenienceFiles();
      if (!api) {
        throw new Error('로컬 파일 시스템 브리지를 사용할 수 없습니다.');
      }
      return api.checkConflict({ destDirPath, pathSegments, fileName });
    },

    async writeFileUtf8({ destDirPath, pathSegments = [], fileName, content }) {
      const api = getDesktopConvenienceFiles();
      if (!api) {
        throw new Error('로컬 파일 시스템 브리지를 사용할 수 없습니다.');
      }
      const res = await api.writeFiles({
        destDirPath,
        pathSegments,
        files: [{ name: fileName, dataBase64: utf8ToBase64(content) }],
      });
      return {
        dirPath: res.dirPath,
        filePath: joinDisplayPath(res.dirPath, fileName),
      };
    },

    async readFileUtf8({ rootDir, pathSegments = [], fileName }) {
      const api = getDesktopConvenienceFiles();
      if (!api) {
        throw new Error('로컬 파일 시스템 브리지를 사용할 수 없습니다.');
      }
      const res = await api.readFile({ rootDir, pathSegments, fileName });
      return {
        fileName: res.fileName,
        filePath: res.filePath,
        content: base64ToUtf8(res.dataBase64),
      };
    },
  };
}

export function resolveProjectFolderName(
  project: Pick<ReferenceProject, 'name' | 'folderName'>
): string {
  const raw = project.folderName?.trim() || project.name;
  return sanitizeWindowsEntryName(raw, 'project');
}

export async function ensureProjectSubfolder(
  adapter: ReferenceLibraryFsAdapter,
  rootDir: string | null | undefined,
  folderName: string
): Promise<{ ok: boolean; folderName: string; dirPath?: string; skipped?: boolean }> {
  const trimmedRoot = rootDir?.trim();
  const safeFolder = sanitizeWindowsEntryName(folderName, 'project');
  if (!trimmedRoot || !adapter.isAvailable()) {
    return { ok: false, folderName: safeFolder, skipped: true };
  }

  const listing = await adapter.listDirectory({ rootDir: trimmedRoot });
  const existing = listing.entries.find(
    (entry) =>
      entry.kind === 'folder' &&
      entry.name.toLowerCase() === safeFolder.toLowerCase()
  );
  if (existing) {
    return { ok: true, folderName: existing.name, dirPath: existing.fullPath };
  }

  const created = await adapter.createDirectory({
    rootDir: trimmedRoot,
    pathSegments: [],
    folderName: safeFolder,
  });
  return { ok: true, folderName: created.name, dirPath: created.dirPath };
}

export async function listProjectDiskDocuments(
  adapter: ReferenceLibraryFsAdapter,
  rootDir: string | null | undefined,
  folderName: string
): Promise<DiskReferenceFileEntry[]> {
  const trimmedRoot = rootDir?.trim();
  if (!trimmedRoot || !adapter.isAvailable()) return [];
  const safeFolder = sanitizeWindowsEntryName(folderName, 'project');

  try {
    const listing = await adapter.listDirectory({
      rootDir: trimmedRoot,
      pathSegments: [safeFolder],
    });
    const docs: DiskReferenceFileEntry[] = [];
    for (const entry of listing.entries) {
      if (entry.kind !== 'file') continue;
      const lower = entry.name.toLowerCase();
      if (!lower.endsWith('.md') && !lower.endsWith('.txt')) continue;
      const format: ReferenceDocumentFormat = lower.endsWith('.md')
        ? 'md'
        : 'txt';
      const title = entry.name.replace(/\.(md|txt)$/i, '');
      docs.push({
        fileName: entry.name,
        title,
        format,
        size: entry.size,
        modifiedAt: entry.modifiedAt,
        fullPath: entry.fullPath,
      });
    }
    docs.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    return docs;
  } catch {
    return [];
  }
}

export async function readProjectDiskDocument(
  adapter: ReferenceLibraryFsAdapter,
  rootDir: string | null | undefined,
  folderName: string,
  fileName: string
): Promise<string> {
  const trimmedRoot = rootDir?.trim();
  if (!trimmedRoot) {
    throw new Error('통합 자료실 저장 폴더가 지정되지 않았습니다.');
  }
  const safeFolder = sanitizeWindowsEntryName(folderName, 'project');
  const safeFile = sanitizeWindowsEntryName(fileName, 'document.md');
  if (!/\.(md|txt)$/i.test(safeFile)) {
    throw new Error('Markdown(.md) 또는 TXT(.txt) 파일만 열람할 수 있습니다.');
  }
  const res = await adapter.readFileUtf8({
    rootDir: trimmedRoot,
    pathSegments: [safeFolder],
    fileName: safeFile,
  });
  return res.content;
}

export function formatReportTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return '00000000_000000';
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${y}${m}${day}_${hh}${mm}${ss}`;
}

export async function buildUniqueReportFileName(params: {
  adapter: ReferenceLibraryFsAdapter;
  rootDir: string;
  folderName: string;
  baseStem: string;
  format: ReferenceDocumentFormat;
}): Promise<string> {
  const safeStem = sanitizeWindowsEntryName(params.baseStem, 'work_report');
  const ext = params.format === 'txt' ? 'txt' : 'md';
  let candidate = `${safeStem}.${ext}`;

  for (let suffix = 2; suffix <= 999; suffix += 1) {
    const conflict = await params.adapter.checkConflict({
      destDirPath: params.rootDir,
      pathSegments: [params.folderName],
      fileName: candidate,
    });
    if (!conflict.exists) {
      return candidate;
    }
    candidate = `${safeStem}_${suffix}.${ext}`;
  }
  return `${safeStem}_${Date.now()}.${ext}`;
}

export function formatSignedReportDocument(params: {
  projectName: string;
  deliverable: SavedDeliverable;
  format: ReferenceDocumentFormat;
  agentLabels?: Partial<Record<AIServiceId, string>>;
}): string {
  const { projectName, deliverable, format, agentLabels } = params;
  const assigned = deliverable.agentIds
    .map((id) => agentLabels?.[id] ?? id.toUpperCase())
    .join(', ');
  const signedAt = deliverable.signedAt ?? deliverable.savedAt;
  const reportBody = (deliverable.finalReport || deliverable.content || '').trim();
  const refs = deliverable.artifactReferences ?? [];
  const workLogs = deliverable.workLogs ?? [];
  const handoffs = deliverable.handoffRecords ?? [];

  if (format === 'txt') {
    const lines: string[] = [
      `[업무 완료 보고서] ${deliverable.title}`,
      `프로젝트: ${projectName}`,
      `업무 ID: ${deliverable.taskId}`,
      `담당 직원: ${assigned || '미지정'}`,
      `서명 승인: ${deliverable.signedBy ?? '관리자'} (${signedAt})`,
      '',
      '=== 최종 결과 보고 ===',
      reportBody || '(내용 없음)',
    ];
    if (refs.length > 0) {
      lines.push('', '=== 참조 경로 ===', ...refs.map((r) => `- ${r}`));
    }
    if (workLogs.length > 0) {
      lines.push('', `=== 작업일지 (${workLogs.length}건) ===`);
      for (const wl of workLogs) {
        lines.push(`- [${wl.workedAt}] ${wl.workSummary}`);
        if (wl.modifiedFiles.length > 0) {
          lines.push(`  수정 파일: ${wl.modifiedFiles.join(', ')}`);
        }
        if (wl.testVerificationResult) {
          lines.push(`  검증 결과: ${wl.testVerificationResult}`);
        }
      }
    }
    if (handoffs.length > 0) {
      lines.push('', `=== 인수인계 기록 (${handoffs.length}건) ===`);
      for (const ho of handoffs) {
        lines.push(
          `- [${ho.createdAt}] ${ho.fromAgentId} -> ${ho.toAgentId ?? '미지정'}: ${ho.summary}`
        );
      }
    }
    return `${lines.join('\n')}\n`;
  }

  const lines: string[] = [
    `# ${deliverable.title}`,
    '',
    `- **프로젝트**: ${projectName}`,
    `- **업무 ID**: \`${deliverable.taskId}\``,
    `- **담당 직원**: ${assigned || '미지정'}`,
    `- **서명 승인**: ${deliverable.signedBy ?? '관리자'} (${signedAt})`,
    '',
    '## 최종 결과 보고',
    '',
    reportBody || '(내용 없음)',
  ];
  if (refs.length > 0) {
    lines.push('', '## 참조 경로', '', ...refs.map((r) => `- \`${r}\``));
  }
  if (workLogs.length > 0) {
    lines.push('', `## 작업일지 (${workLogs.length}건)`, '');
    for (const wl of workLogs) {
      lines.push(`- **${wl.workedAt}**: ${wl.workSummary}`);
      if (wl.modifiedFiles.length > 0) {
        lines.push(`  - 수정 파일: \`${wl.modifiedFiles.join('`, `')}\``);
      }
      if (wl.testVerificationResult) {
        lines.push(`  - 검증 결과: ${wl.testVerificationResult}`);
      }
    }
  }
  if (handoffs.length > 0) {
    lines.push('', `## 인수인계 기록 (${handoffs.length}건)`, '');
    for (const ho of handoffs) {
      lines.push(
        `- **${ho.createdAt}** (${ho.fromAgentId} → ${ho.toAgentId ?? '미지정'}): ${ho.summary}`
      );
    }
  }
  return `${lines.join('\n')}\n`;
}

export async function saveSignedReportToProjectFolder(params: {
  adapter: ReferenceLibraryFsAdapter;
  rootDir: string | null | undefined;
  project: ReferenceProject;
  deliverable: SavedDeliverable;
  format: ReferenceDocumentFormat;
  agentLabels?: Partial<Record<AIServiceId, string>>;
}): Promise<{
  saved: boolean;
  skippedNoStorageDir?: boolean;
  skippedDuplicate?: boolean;
  skippedUnavailable?: boolean;
  folderName?: string;
  fileName?: string;
  filePath?: string;
  content?: string;
}> {
  const trimmedRoot = params.rootDir?.trim();
  if (!trimmedRoot) {
    return { saved: false, skippedNoStorageDir: true };
  }
  if (!params.adapter.isAvailable()) {
    return { saved: false, skippedUnavailable: true };
  }

  // Prevent duplicate export for the same signed taskId within the target project
  const duplicateDoc = params.project.documents.find(
    (doc) => doc.sourceTaskId === params.deliverable.taskId
  );
  if (duplicateDoc) {
    return {
      saved: false,
      skippedDuplicate: true,
      fileName: duplicateDoc.fileName,
      filePath: duplicateDoc.filePath,
    };
  }
  if (
    params.deliverable.exportedFilePath &&
    params.deliverable.projectId === params.project.id
  ) {
    return {
      saved: false,
      skippedDuplicate: true,
      filePath: params.deliverable.exportedFilePath,
    };
  }

  const folderResult = await ensureProjectSubfolder(
    params.adapter,
    trimmedRoot,
    resolveProjectFolderName(params.project)
  );
  if (!folderResult.ok) {
    return { saved: false, skippedUnavailable: true };
  }

  const stamp = formatReportTimestamp(
    params.deliverable.signedAt ?? params.deliverable.savedAt
  );
  const titleSlug = sanitizeWindowsEntryName(
    params.deliverable.title,
    'report'
  ).slice(0, 48);
  const fileName = await buildUniqueReportFileName({
    adapter: params.adapter,
    rootDir: trimmedRoot,
    folderName: folderResult.folderName,
    baseStem: `${stamp}_${titleSlug}`,
    format: params.format,
  });

  const content = formatSignedReportDocument({
    projectName: params.project.name,
    deliverable: params.deliverable,
    format: params.format,
    agentLabels: params.agentLabels,
  });

  const written = await params.adapter.writeFileUtf8({
    destDirPath: trimmedRoot,
    pathSegments: [folderResult.folderName],
    fileName,
    content,
  });

  return {
    saved: true,
    folderName: folderResult.folderName,
    fileName,
    filePath: written.filePath,
    content,
  };
}

export async function writeManualDocumentToProjectFolder(params: {
  adapter: ReferenceLibraryFsAdapter;
  rootDir: string | null | undefined;
  project: ReferenceProject;
  title: string;
  format: ReferenceDocumentFormat;
  content: string;
  existingFileName?: string;
}): Promise<{
  saved: boolean;
  folderName?: string;
  fileName?: string;
  filePath?: string;
}> {
  const trimmedRoot = params.rootDir?.trim();
  if (!trimmedRoot || !params.adapter.isAvailable()) {
    return { saved: false };
  }

  const folderResult = await ensureProjectSubfolder(
    params.adapter,
    trimmedRoot,
    resolveProjectFolderName(params.project)
  );
  if (!folderResult.ok) {
    return { saved: false };
  }

  const ext = params.format === 'txt' ? 'txt' : 'md';
  const fileName = params.existingFileName
    ? sanitizeWindowsEntryName(params.existingFileName, `doc.${ext}`)
    : await buildUniqueReportFileName({
        adapter: params.adapter,
        rootDir: trimmedRoot,
        folderName: folderResult.folderName,
        baseStem: sanitizeWindowsEntryName(params.title, 'document'),
        format: params.format,
      });

  const written = await params.adapter.writeFileUtf8({
    destDirPath: trimmedRoot,
    pathSegments: [folderResult.folderName],
    fileName,
    content: params.content,
  });

  return {
    saved: true,
    folderName: folderResult.folderName,
    fileName,
    filePath: written.filePath,
  };
}
