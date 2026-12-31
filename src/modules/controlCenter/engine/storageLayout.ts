/** 통합저장소(D:\OS 중앙통제실)의 폴더 배치와 직원별 읽기·쓰기 구분. 화면과 서버가 같이 씁니다. */
import type { AIServiceId, StorageVaultKind } from '../types/controlCenter.ts';

export const VAULT_FOLDERS: Record<StorageVaultKind, { folder: string; sub: readonly string[] }> = {
  plan_room: { folder: '계획소', sub: [] },
  progress_reports: { folder: '보고서', sub: ['누적/미분류', '누적/분류됨', '중간보고'] },
  review: { folder: '검수', sub: ['독립검수', '교차검증', '최종수정본'] },
  work_reports: { folder: '작업완료보고서', sub: ['일반팀', '코딩팀', '통합팀'] },
  handoff: { folder: '인수인계', sub: ['작업일지', '인수인계'] },
  backup: { folder: '백업', sub: [] },
  project_hub: { folder: '프로젝트 모음실', sub: [] },
  central_db: { folder: '중앙 데이터베이스', sub: [] },
};

export const VAULT_KINDS = Object.keys(VAULT_FOLDERS) as StorageVaultKind[];

/** AI 커뮤니티 회의록 폴더(통합저장소 루트 바로 아래). 보관소 종류(VAULT_FOLDERS)와는 별개로 둔다. */
export const MEETING_NOTES_FOLDER = '회의록';

/** 우체통에서 쓴 기획안이 쌓이는 폴더 */
export const PROPOSALS_FOLDER = '기획안';

interface VaultAccess {
  read: readonly StorageVaultKind[];
  write: readonly StorageVaultKind[];
}

const GENERAL: VaultAccess = {
  read: ['plan_room', 'project_hub'],
  write: ['progress_reports', 'review'],
};
const CODING: VaultAccess = {
  read: ['plan_room', 'project_hub'],
  write: ['handoff', 'progress_reports'],
};

// 우체통은 직원이 아니라 결과를 수거하는 기능이라 이 표에 없고, 파일 쓰기는 서버 코드가 합니다.
const ACCESS: Partial<Record<AIServiceId, VaultAccess>> = {
  gpt: { read: VAULT_KINDS, write: ['plan_room', 'review', 'progress_reports'] },
  gemini: GENERAL,
  claude: CODING,
  antigravity: CODING,
  gemini_work: { read: ['plan_room'], write: ['progress_reports', 'backup'] },
  tosuni: { read: ['progress_reports'], write: ['review'] },
};

export function canAccessVault(
  agentId: AIServiceId,
  kind: StorageVaultKind,
  mode: 'read' | 'write'
): boolean {
  const access = ACCESS[agentId];
  if (!access) return false;
  return access.write.includes(kind) || (mode === 'read' && access.read.includes(kind));
}

/** 로컬 파일을 직접 열 수 있는 직원. 나머지는 프로그램이 대신 저장합니다. */
export const LOCAL_FILE_AGENTS: readonly AIServiceId[] = ['claude', 'antigravity'];

export function buildStorageGuide(
  agentId: AIServiceId,
  dirOf: (kind: StorageVaultKind) => string
): string {
  const local = LOCAL_FILE_AGENTS.includes(agentId);
  const list = (mode: 'read' | 'write') =>
    VAULT_KINDS.filter(
      (kind) => canAccessVault(agentId, kind, mode) && (mode === 'write' || !canAccessVault(agentId, kind, 'write'))
    ).map((kind) => `- ${local ? dirOf(kind) : VAULT_FOLDERS[kind].folder}`);
  const write = list('write');
  const read = list('read');
  if (write.length + read.length === 0) return '';
  return [
    '[통합저장소 안내] 모든 직원이 함께 쓰는 저장소입니다.',
    write.length ? `쓸 수 있는 폴더:\n${write.join('\n')}` : '',
    read.length ? `읽기만 하는 폴더:\n${read.join('\n')}` : '',
    local
      ? '여기 없는 폴더에는 쓰지 말고, 파일을 삭제·이동하지 마세요.'
      : '당신은 파일을 직접 열 수 없습니다. 저장은 프로그램이 처리합니다.',
  ]
    .filter(Boolean)
    .join('\n');
}
