/**
 * 통합저장소 파일 쓰기.
 *
 * - 중앙통제실 폴더가 이미 있는 PC에서만 동작합니다. 루트를 새로 만들지 않습니다.
 * - 기존 파일을 지우거나 옮기지 않습니다. 저장에 실패해도 업무는 그대로 진행합니다.
 */
import fs from 'node:fs';
import path from 'node:path';
import type {
  AIServiceId,
  SharedControlStore,
  StorageVaultKind,
} from '../../src/modules/controlCenter/types/controlCenter.ts';
import {
  VAULT_FOLDERS,
  VAULT_KINDS,
  LOCAL_FILE_AGENTS,
  buildStorageGuide,
  canAccessVault,
} from '../../src/modules/controlCenter/engine/storageLayout.ts';
import { redactSecrets, resolveControlDir } from './rawRecordService.ts';
import { safeServerLog } from './security/errorSanitizer.ts';

type Vaults = SharedControlStore['storageVaults'];

/** 사용자가 지정한 D 경로가 있으면 우선, 없으면 <통합저장소>\<폴더명> */
export function resolveVaultDir(kind: StorageVaultKind, vaults?: Vaults): string {
  return vaults?.[kind]?.driveD?.trim() || path.join(resolveControlDir(), VAULT_FOLDERS[kind].folder);
}

export function hasControlDir(): boolean {
  return fs.existsSync(resolveControlDir());
}

/** target이 base 안에 있는지 검사합니다. 링크로 밖을 가리키는 경우도 거부합니다. */
export function isInsideDir(base: string, target: string): boolean {
  const real = (input: string): string => {
    let current = path.resolve(input);
    const rest: string[] = [];
    while (!fs.existsSync(current) && path.dirname(current) !== current) {
      rest.unshift(path.basename(current));
      current = path.dirname(current);
    }
    return path.join(fs.existsSync(current) ? fs.realpathSync(current) : current, ...rest);
  };
  const rel = path.relative(real(base), real(target));
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel));
}

export function ensureVaultFolders(vaults?: Vaults): boolean {
  if (!hasControlDir()) return false;
  for (const kind of VAULT_KINDS) {
    const dir = resolveVaultDir(kind, vaults);
    for (const sub of ['', ...VAULT_FOLDERS[kind].sub]) {
      fs.mkdirSync(path.join(dir, sub), { recursive: true });
    }
  }
  return true;
}

/** 직원이 직접 열 수 있는 보관소 폴더 (CLI의 --add-dir 용) */
export function resolveAgentVaultDirs(agentId: AIServiceId, vaults?: Vaults): string[] {
  if (!LOCAL_FILE_AGENTS.includes(agentId)) return [];
  return VAULT_KINDS.filter((kind) => canAccessVault(agentId, kind, 'read'))
    .map((kind) => resolveVaultDir(kind, vaults))
    .filter((dir) => fs.existsSync(dir));
}

export function storageGuideFor(agentId: AIServiceId, vaults?: Vaults): string {
  return hasControlDir() ? buildStorageGuide(agentId, (kind) => resolveVaultDir(kind, vaults)) : '';
}

function localDate(iso: string | undefined): string {
  const date = new Date(iso ?? '');
  const d = Number.isNaN(date.getTime()) ? new Date() : date;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function safeName(raw: string, max: number): string {
  return raw.replace(/[^a-zA-Z0-9가-힣._-]/g, '_').slice(0, max);
}

const TEAM_FOLDERS = { general_chat: '일반팀', development: '코딩팀', shared_support: '통합팀' } as const;

/**
 * 저장 데이터에 쌓인 보고서·작업일지·인수인계·승인 계획서·검수 결과를 파일로 남깁니다.
 * 서명 보고서·작업일지·인수인계는 한 번만 쓰고, 계획서·검수는 내용이 바뀌면 갱신합니다.
 * 새로 쓴 파일 경로를 돌려줍니다.
 */
export function mirrorStoreToVaults(store: SharedControlStore): string[] {
  const written: string[] = [];
  try {
    if (!ensureVaultFolders(store.storageVaults)) return written;

    const put = (
      kind: StorageVaultKind,
      sub: string,
      date: string | undefined,
      title: string,
      id: string,
      body: string,
      overwrite = false
    ) => {
      try {
        const base = resolveVaultDir(kind, store.storageVaults);
        const file = path.join(base, sub, `${localDate(date)}_${safeName(title, 60)}_${safeName(id, 60)}.md`);
        if (!isInsideDir(base, file)) return;
        const text = redactSecrets(body);
        if (fs.existsSync(file) && (!overwrite || fs.readFileSync(file, 'utf8') === text)) return;
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text, 'utf8');
        written.push(file);
      } catch (err: unknown) {
        safeServerLog('control-center/vault-write', err);
      }
    };

    for (const item of store.savedDeliverables ?? []) {
      if (item.signedBy !== '관리자') continue;
      const department = store.agents.find((a) => a.id === item.agentIds?.[0])?.department;
      const team = TEAM_FOLDERS[department ?? 'general_chat'];
      put('work_reports', path.join(team, localDate(item.savedAt).slice(0, 7)), item.savedAt, item.title,
        item.taskId, `# ${item.title}\n\n${item.finalReport || item.content}\n`);
    }

    for (const log of store.workLogs ?? []) {
      const interim = log.isInterimReport || log.stepNumber !== undefined;
      put(interim ? 'progress_reports' : 'handoff', interim ? '중간보고' : '작업일지', log.workedAt,
        log.taskTitle, log.id, [
          `# ${log.taskTitle}`,
          `담당: ${log.agentIds.join(', ')}`,
          `## 지시받은 내용\n${log.receivedInstruction ?? '-'}`,
          `## 작업 요약\n${log.workSummary}`,
          `## 수정 파일\n${log.modifiedFiles?.join('\n') || '-'}`,
          `## 검증 결과\n${log.testVerificationResult || '-'}`,
          `## 남은 오류\n${log.unresolvedErrors || '-'}`,
          `## 다음 담당자에게\n${log.handoffNoteForNextAgent || '-'}`,
        ].join('\n\n') + '\n');
    }

    for (const record of store.handoffRecords ?? []) {
      put('handoff', '인수인계', record.createdAt, record.taskId, record.id, [
        `# 인수인계 ${record.fromAgentId} → ${record.toAgentId ?? '미지정'}`,
        `## 사유\n${record.reason ?? '-'}`,
        `## 요약\n${record.summary}`,
        `## 다음 할 일\n${record.nextAction}`,
      ].join('\n\n') + '\n');
    }

    for (const plan of store.workPlans ?? []) {
      if (plan.status !== 'APPROVED') continue;
      put('plan_room', '', plan.createdAt, plan.title, plan.id, `# ${plan.title}\n\n${plan.content}\n`, true);
    }

    for (const task of store.tasks ?? []) {
      for (const review of task.independentReviews ?? []) {
        if (review.status === 'IN_PROGRESS') continue;
        put('review', '독립검수', review.createdAt, task.title ?? task.id, review.id,
          `# 독립 검수 (${review.reviewerId}) — ${review.status}\n\n${review.reportText}\n`, true);
      }
    }
  } catch (err: unknown) {
    safeServerLog('control-center/vault-mirror', err);
  }
  return written;
}
