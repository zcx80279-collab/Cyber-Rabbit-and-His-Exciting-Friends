import {isAndroidEnvironment} from './crossPlatformStorage';

export const BACKUP_FILE_NAME = 'siriana_main.json';

export async function loadBackupDirectory(): Promise<null> {
  return null;
}

export async function pickBackupDirectory(): Promise<never> {
  throw new Error('폴더 지정 대신 다운로드 및 파일 선택 방식을 사용합니다.');
}

export function canPickBackupDirectory(): boolean {
  return false;
}

export async function ensureDirectoryPermission(): Promise<boolean> {
  return false;
}

export async function readDirectoryBackup(): Promise<File> {
  throw new Error('파일 직접 읽기를 지원하지 않습니다.');
}
