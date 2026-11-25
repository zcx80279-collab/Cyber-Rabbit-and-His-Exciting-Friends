import {downloadDriveBackupFileContent, listSharedDriveFiles, type SharedDriveFile} from './googleDriveClient';
import type {SharedProgram} from './sharedStorageConfig';

export const SHARED_FORMAT = 'cyberrabbit-shared-data-v1';
export type SharedSnapshot = {
  format: typeof SHARED_FORMAT;
  program: SharedProgram;
  deviceId: string;
  id: string;
  savedAt: string;
  parentId: string | null;
  schema: string;
  checksum: string;
  data: unknown;
};

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const CHECKSUM = /^[0-9a-f]{64}$/;

export function sharedTime(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value ? time : null;
}

// Canonical object key order allows independent programs to calculate the same digest.
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(object[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function sharedChecksum(schema: string, data: unknown): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJson([schema, data])));
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
}

export function sharedFileProperties(snapshot: SharedSnapshot): Record<string, string> {
  return {
    cyberRabbitShared: '1', program: snapshot.program, snapshotId: snapshot.id,
    savedAt: snapshot.savedAt, checksum: snapshot.checksum,
    deviceId: snapshot.deviceId, parentId: snapshot.parentId ?? '',
  };
}

export function sharedFileName(snapshot: SharedSnapshot): string {
  return `CyberRabbit_${snapshot.program}_${snapshot.savedAt.replace(/:/g, '-')}_${snapshot.id}.json`;
}

export async function verifySharedSnapshot(
  raw: string, program: SharedProgram, properties?: Record<string, string>
): Promise<SharedSnapshot> {
  const snapshot = JSON.parse(raw) as SharedSnapshot;
  if (!snapshot || snapshot.format !== SHARED_FORMAT || snapshot.program !== program ||
    !UUID.test(snapshot.id) || !UUID.test(snapshot.deviceId) ||
    (snapshot.parentId !== null && !UUID.test(snapshot.parentId)) ||
    sharedTime(snapshot.savedAt) === null || typeof snapshot.schema !== 'string' ||
    !snapshot.schema.trim() || !CHECKSUM.test(snapshot.checksum) ||
    !Object.prototype.hasOwnProperty.call(snapshot, 'data')) throw new Error('저장본의 공통 규격이 올바르지 않아요.');
  if (properties && Object.entries(sharedFileProperties(snapshot)).some(([key, value]) => properties[key] !== value)) {
    throw new Error('저장본 메타데이터가 파일 내용과 일치하지 않아요.');
  }
  if (await sharedChecksum(snapshot.schema, snapshot.data) !== snapshot.checksum) {
    throw new Error('저장본의 데이터 검증에 실패했어요.');
  }
  return snapshot;
}

export type SharedCandidate = {file: SharedDriveFile; time: number; id: string; checksum: string; parentId: string; deviceId: string};

export async function sharedCandidates(token: string, folder: string, program: SharedProgram): Promise<SharedCandidate[]> {
  const files = await listSharedDriveFiles(token, folder);
  const candidates = files.filter(file => file.properties?.program === program).map(file => {
    const props = file.properties!;
    const time = sharedTime(props.savedAt);
    if (time === null || !UUID.test(props.snapshotId) || !CHECKSUM.test(props.checksum) ||
      !UUID.test(props.deviceId) || typeof props.parentId !== 'string' ||
      (props.parentId !== '' && !UUID.test(props.parentId))) {
      throw new Error('공동 저장본의 시각 또는 완료 메타데이터가 올바르지 않아요.');
    }
    return {file, time, id: props.snapshotId, checksum: props.checksum, parentId: props.parentId, deviceId: props.deviceId};
  });
  return candidates.sort((a, b) => b.time - a.time || a.id.localeCompare(b.id) || a.file.id.localeCompare(b.file.id));
}

export async function latestSharedSnapshot(
  token: string, program: SharedProgram, candidates: SharedCandidate[]
): Promise<SharedSnapshot | null> {
  if (!candidates.length) return null;
  const latest = candidates[0];
  const tied = candidates.filter(candidate => candidate.time === latest.time);
  if (tied.some(candidate => candidate.checksum !== latest.checksum)) {
    throw new Error('저장 시간이 같은 공동 저장본의 내용이 달라 충돌이 발생했어요.');
  }
  // A failed newest read is surfaced. An older snapshot must never silently replace cached data.
  const raw = await downloadDriveBackupFileContent(token, latest.file.id, true);
  return verifySharedSnapshot(raw, program, latest.file.properties);
}
