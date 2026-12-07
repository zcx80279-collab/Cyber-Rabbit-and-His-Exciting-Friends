import type { SharedControlStore } from '../../src/modules/controlCenter/types/controlCenter.ts';
import { hasControlDir, resolveVaultDir } from './vaultService.ts';
import fs from 'node:fs/promises';
import path from 'node:path';
import { sanitizeSecretsForReport } from '../../src/modules/controlCenter/engine/taskWorkflowEngine.ts';

export interface SaveReportAndBackupParams {
  taskId: string;
  stepNumber?: number;
  reportMarkdown: string;
  taskSnapshot: unknown;
  reportsDir?: string;
  backupDir?: string;
  vaults?: SharedControlStore['storageVaults'];
}

export interface SaveReportAndBackupResult {
  ok: boolean;
  reportPath: string;
  backupPath: string;
  savedAt: string;
  error?: string;
}

function safeFileName(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9가-힣._-]/g, '_').slice(0, 80);
}

/**
 * Writes a sanitized markdown report and JSON backup snapshot to the shared vaults.
 */
export async function saveReportAndBackup(
  params: SaveReportAndBackupParams
): Promise<SaveReportAndBackupResult> {
  const savedAt = new Date().toISOString();
  const stamp = savedAt.replace(/[:.]/g, '-');
  const stepTag = params.stepNumber ? `step${params.stepNumber}` : 'interim';
  const baseName = `${safeFileName(params.taskId)}_${stepTag}_${stamp}`;

  const reportsDir =
    params.reportsDir || path.join(resolveVaultDir('progress_reports', params.vaults), '중간보고');
  const backupDir = params.backupDir || resolveVaultDir('backup', params.vaults);
  const reportPath = path.join(reportsDir, `${baseName}.md`);
  const backupPath = path.join(backupDir, `${baseName}.backup.json`);

  try {
    if (!(params.reportsDir && params.backupDir) && !hasControlDir()) {
      throw new Error('통합저장소 폴더가 없어 저장하지 않았습니다.');
    }
    await fs.mkdir(reportsDir, { recursive: true });
    await fs.mkdir(backupDir, { recursive: true });

    const cleanReport = sanitizeSecretsForReport(params.reportMarkdown);
    const cleanSnapshot = sanitizeSecretsForReport(
      JSON.stringify({ savedAt, taskId: params.taskId, stepNumber: params.stepNumber, snapshot: params.taskSnapshot }, null, 2)
    );

    await fs.writeFile(reportPath, cleanReport, 'utf8');
    await fs.writeFile(backupPath, cleanSnapshot, 'utf8');

    return { ok: true, reportPath, backupPath, savedAt };
  } catch (err: unknown) {
    return {
      ok: false,
      reportPath,
      backupPath,
      savedAt,
      error: err instanceof Error ? err.message : '보고서 및 백업 저장 실패',
    };
  }
}

export async function verifyBackupFile(backupPath: string): Promise<{ ok: boolean; sizeBytes?: number; error?: string }> {
  try {
    const stat = await fs.stat(backupPath);
    if (!stat.isFile() || stat.size === 0) {
      return { ok: false, error: '백업 파일이 비어 있거나 유효하지 않습니다.' };
    }
    const raw = await fs.readFile(backupPath, 'utf8');
    JSON.parse(raw);
    return { ok: true, sizeBytes: stat.size };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : '백업 검증 실패' };
  }
}
