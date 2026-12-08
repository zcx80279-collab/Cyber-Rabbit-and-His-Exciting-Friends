import fs from 'node:fs/promises';
import path from 'node:path';
import type { SharedControlStore } from '../../../src/modules/controlCenter/types/controlCenter.ts';

const DATA_DIR = path.resolve(process.env.CYBERRABBIT_PRIVATE_DIR || path.join(process.cwd(), 'data'));
const STORE_PATH = path.resolve(DATA_DIR, 'control-center-store.json');

const BACKUP_PATH = `${STORE_PATH}.bak`;

/** 파일이 없으면 null, 읽을 수 없거나 깨졌으면 오류를 던집니다. */
async function readStoreFile(file: string): Promise<SharedControlStore | null> {
  let raw: string;
  try {
    raw = await fs.readFile(file, 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  const parsed = JSON.parse(raw) as SharedControlStore;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.agents)) {
    throw new Error('control-center store is damaged');
  }
  return parsed;
}

// 깨진 파일을 "설정 없음"으로 보면 화면이 기본값을 저장해 설정이 영구히 지워집니다.
export async function readLocalStore(): Promise<SharedControlStore | null> {
  try {
    return (await readStoreFile(STORE_PATH)) ?? (await readStoreFile(BACKUP_PATH));
  } catch (error) {
    const backup = await readStoreFile(BACKUP_PATH);
    if (backup) return backup;
    throw error;
  }
}

let writeQueue: Promise<unknown> = Promise.resolve();

export function writeLocalStore(store: SharedControlStore): Promise<SharedControlStore> {
  const job = writeQueue.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const normalized: SharedControlStore = {
      ...store,
      lastSavedAt: new Date().toISOString(),
    };
    // 직전의 정상 파일을 보관하고, 새 내용은 임시 파일에 다 쓴 뒤 바꿔치기합니다.
    if (await readStoreFile(STORE_PATH).catch(() => null)) {
      await fs.copyFile(STORE_PATH, BACKUP_PATH);
    }
    await fs.writeFile(`${STORE_PATH}.tmp`, JSON.stringify(normalized, null, 2), 'utf-8');
    await fs.rename(`${STORE_PATH}.tmp`, STORE_PATH);
    return normalized;
  });
  writeQueue = job.catch(() => {});
  return job;
}

export async function clearLocalStore(): Promise<void> {
  await fs.rm(STORE_PATH, { force: true });
  await fs.rm(BACKUP_PATH, { force: true });
}
