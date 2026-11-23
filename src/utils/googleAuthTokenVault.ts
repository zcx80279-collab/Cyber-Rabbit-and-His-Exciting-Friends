import type { GoogleAccountProfile, GoogleDriveAccessInfo } from './googleAuthPlatform';

export const GOOGLE_AUTH_VAULT_DB_NAME = 'CyberRabbitSecureAuthDB';
export const GOOGLE_AUTH_VAULT_DB_VERSION = 1;
export const GOOGLE_AUTH_VAULT_KEY_STORE = 'vault_keys';
export const GOOGLE_AUTH_VAULT_TOKEN_STORE = 'vault_tokens';

const MASTER_KEY_ID = 'master_aes_gcm_key_v1';
const VAULT_AAD_PREFIX = 'cyberrabbit-google-auth-vault:v1';
const TOKEN_SAFETY_BUFFER_MS = 60 * 1000;

export type SecureVaultPlatform = 'windows-electron' | 'android-native';

export interface SecureGoogleTokenPayload {
  platform: SecureVaultPlatform;
  accessToken: string;
  expiresAt: number;
  account: GoogleAccountProfile;
  driveAccess: GoogleDriveAccessInfo | null;
  savedAt: string;
}

export interface EncryptedVaultKeyRecord {
  id: string;
  key: CryptoKey;
  createdAt: string;
}

export interface EncryptedVaultTokenRecord {
  id: string;
  version: 1;
  platform: SecureVaultPlatform;
  algorithm: 'AES-GCM';
  iv: Uint8Array;
  ciphertext: Uint8Array;
  updatedAt: number;
  expiresAt: number;
}

export interface VaultBackingStore {
  getKey: (id: string) => Promise<EncryptedVaultKeyRecord | null>;
  putKey: (record: EncryptedVaultKeyRecord) => Promise<void>;
  deleteKey: (id: string) => Promise<void>;
  getToken: (id: string) => Promise<EncryptedVaultTokenRecord | null>;
  putToken: (record: EncryptedVaultTokenRecord) => Promise<void>;
  deleteToken: (id: string) => Promise<void>;
  clearAll: () => Promise<void>;
}

export interface VaultReadResult {
  status: 'valid' | 'expired' | 'missing' | 'corrupted' | 'unavailable';
  payload: SecureGoogleTokenPayload | null;
}

export interface GoogleAuthTokenVault {
  isSupported: () => boolean;
  saveToken: (payload: SecureGoogleTokenPayload) => Promise<boolean>;
  readToken: (platform: SecureVaultPlatform, nowMs?: number) => Promise<VaultReadResult>;
  clearToken: (platform: SecureVaultPlatform) => Promise<void>;
  wipeAll: () => Promise<void>;
}

function getRecordId(platform: SecureVaultPlatform): string {
  return `google_auth_token:${platform}`;
}

function buildAadBytes(platform: SecureVaultPlatform, recordId: string): Uint8Array {
  return new TextEncoder().encode(`${VAULT_AAD_PREFIX}:${platform}:${recordId}`);
}

function isSupportedPlatform(platform: string): platform is SecureVaultPlatform {
  return platform === 'windows-electron' || platform === 'android-native';
}

function getWebCrypto(customCrypto?: Crypto): Crypto | null {
  const c = customCrypto ?? (typeof globalThis !== 'undefined' ? globalThis.crypto : undefined);
  if (!c || !c.subtle || typeof c.getRandomValues !== 'function') {
    return null;
  }
  return c;
}

function createIndexedDbBackingStore(): VaultBackingStore | null {
  if (typeof indexedDB === 'undefined' || typeof indexedDB.open !== 'function') {
    return null;
  }

  let dbPromise: Promise<IDBDatabase> | null = null;

  const openVaultDb = (): Promise<IDBDatabase> => {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      try {
        const req = indexedDB.open(GOOGLE_AUTH_VAULT_DB_NAME, GOOGLE_AUTH_VAULT_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(GOOGLE_AUTH_VAULT_KEY_STORE)) {
            db.createObjectStore(GOOGLE_AUTH_VAULT_KEY_STORE, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(GOOGLE_AUTH_VAULT_TOKEN_STORE)) {
            db.createObjectStore(GOOGLE_AUTH_VAULT_TOKEN_STORE, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            db.close();
            dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => {
          dbPromise = null;
          reject(req.error || new Error('CyberRabbitSecureAuthDB를 열지 못했어요.'));
        };
        req.onblocked = () => {
          dbPromise = null;
          reject(new Error('CyberRabbitSecureAuthDB 열기가 차단되었어요.'));
        };
      } catch (err) {
        dbPromise = null;
        reject(err);
      }
    });
    return dbPromise;
  };

  const runRead = async <T>(storeName: string, id: string): Promise<T | null> => {
    const db = await openVaultDb();
    return new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(id);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      tx.onerror = tx.onabort = () => reject(tx.error || req.error);
    });
  };

  const runWrite = async (storeName: string, value: unknown): Promise<void> => {
    const db = await openVaultDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };

  const runDelete = async (storeName: string, id: string): Promise<void> => {
    const db = await openVaultDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };

  return {
    getKey: (id) => runRead<EncryptedVaultKeyRecord>(GOOGLE_AUTH_VAULT_KEY_STORE, id),
    putKey: (record) => runWrite(GOOGLE_AUTH_VAULT_KEY_STORE, record),
    deleteKey: (id) => runDelete(GOOGLE_AUTH_VAULT_KEY_STORE, id),
    getToken: (id) => runRead<EncryptedVaultTokenRecord>(GOOGLE_AUTH_VAULT_TOKEN_STORE, id),
    putToken: (record) => runWrite(GOOGLE_AUTH_VAULT_TOKEN_STORE, record),
    deleteToken: (id) => runDelete(GOOGLE_AUTH_VAULT_TOKEN_STORE, id),
    clearAll: async () => {
      const db = await openVaultDb();
      return new Promise<void>((resolve, reject) => {
        const tx = db.transaction(
          [GOOGLE_AUTH_VAULT_TOKEN_STORE, GOOGLE_AUTH_VAULT_KEY_STORE],
          'readwrite'
        );
        tx.objectStore(GOOGLE_AUTH_VAULT_TOKEN_STORE).clear();
        tx.objectStore(GOOGLE_AUTH_VAULT_KEY_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    },
  };
}

export interface CreateGoogleAuthTokenVaultOptions {
  backingStore?: VaultBackingStore | null;
  cryptoApi?: Crypto;
}

/**
 * Isolated AES-GCM-256 encrypted IndexedDB token vault for Windows (Electron) and Android (APK).
 *
 * Security design:
 * - Stored in a dedicated IndexedDB database (`CyberRabbitSecureAuthDB`), completely separate
 *   from `localStorage`, `OmnisLoreDB`, `OmnisImageDB`, and local backup JSON exports.
 * - Uses a non-extractable WebCrypto `CryptoKey` (`extractable: false`) persisted via IndexedDB
 *   structured clone so JS code can never read or export the raw key bytes.
 * - Uses a fresh 96-bit random IV per write and platform-bound AAD to prevent tampering/swapping.
 * - Fails closed if WebCrypto or IndexedDB is unavailable (never falls back to plaintext).
 */
export function createGoogleAuthTokenVault(
  options: CreateGoogleAuthTokenVaultOptions = {}
): GoogleAuthTokenVault {
  const cryptoApi = getWebCrypto(options.cryptoApi);
  const backingStore =
    options.backingStore !== undefined ? options.backingStore : createIndexedDbBackingStore();

  const isSupported = () => Boolean(cryptoApi && backingStore);

  async function getOrCreateMasterKey(): Promise<CryptoKey | null> {
    if (!cryptoApi || !backingStore) return null;
    const existing = await backingStore.getKey(MASTER_KEY_ID);
    if (existing?.key && existing.key.type === 'secret' && existing.key.algorithm?.name === 'AES-GCM') {
      return existing.key;
    }
    const generatedKey = await cryptoApi.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false, // Non-extractable key: raw bytes can never be exported by JS
      ['encrypt', 'decrypt']
    );
    await backingStore.putKey({
      id: MASTER_KEY_ID,
      key: generatedKey,
      createdAt: new Date().toISOString(),
    });
    return generatedKey;
  }

  return {
    isSupported,

    async saveToken(payload: SecureGoogleTokenPayload): Promise<boolean> {
      if (!isSupported() || !cryptoApi || !backingStore) return false;
      if (!isSupportedPlatform(payload.platform)) return false;
      const token = String(payload.accessToken || '').trim();
      if (!token || !Number.isFinite(payload.expiresAt) || payload.expiresAt <= Date.now()) {
        return false;
      }

      try {
        const key = await getOrCreateMasterKey();
        if (!key) return false;

        const recordId = getRecordId(payload.platform);
        const iv = cryptoApi.getRandomValues(new Uint8Array(12));
        const aad = buildAadBytes(payload.platform, recordId);
        const plainBytes = new TextEncoder().encode(
          JSON.stringify({
            platform: payload.platform,
            accessToken: token,
            expiresAt: payload.expiresAt,
            account: payload.account,
            driveAccess: payload.driveAccess,
            savedAt: payload.savedAt || new Date().toISOString(),
          })
        );

        const encryptedBuffer = await cryptoApi.subtle.encrypt(
          {
            name: 'AES-GCM',
            iv: iv as BufferSource,
            additionalData: aad as BufferSource,
            tagLength: 128,
          },
          key,
          plainBytes as BufferSource
        );

        await backingStore.putToken({
          id: recordId,
          version: 1,
          platform: payload.platform,
          algorithm: 'AES-GCM',
          iv,
          ciphertext: new Uint8Array(encryptedBuffer),
          updatedAt: Date.now(),
          expiresAt: payload.expiresAt,
        });
        return true;
      } catch {
        // Fail closed: never store plaintext in localStorage or unencrypted IndexedDB
        return false;
      }
    },

    async readToken(platform: SecureVaultPlatform, nowMs = Date.now()): Promise<VaultReadResult> {
      if (!isSupported() || !cryptoApi || !backingStore) {
        return { status: 'unavailable', payload: null };
      }
      if (!isSupportedPlatform(platform)) {
        return { status: 'missing', payload: null };
      }

      const recordId = getRecordId(platform);
      let record: EncryptedVaultTokenRecord | null = null;
      try {
        record = await backingStore.getToken(recordId);
      } catch {
        return { status: 'unavailable', payload: null };
      }
      if (!record) {
        return { status: 'missing', payload: null };
      }

      try {
        const keyRecord = await backingStore.getKey(MASTER_KEY_ID);
        if (!keyRecord?.key) {
          await backingStore.deleteToken(recordId).catch(() => {});
          return { status: 'corrupted', payload: null };
        }

        const iv = record.iv instanceof Uint8Array ? record.iv : new Uint8Array(record.iv);
        const ciphertext =
          record.ciphertext instanceof Uint8Array
            ? record.ciphertext
            : new Uint8Array(record.ciphertext);
        const aad = buildAadBytes(platform, recordId);

        const decryptedBuffer = await cryptoApi.subtle.decrypt(
          {
            name: 'AES-GCM',
            iv: iv as BufferSource,
            additionalData: aad as BufferSource,
            tagLength: 128,
          },
          keyRecord.key,
          ciphertext as BufferSource
        );

        const parsed = JSON.parse(new TextDecoder().decode(decryptedBuffer)) as SecureGoogleTokenPayload;
        if (
          !parsed ||
          parsed.platform !== platform ||
          typeof parsed.accessToken !== 'string' ||
          !parsed.accessToken.trim() ||
          !Number.isFinite(parsed.expiresAt) ||
          !parsed.account?.email
        ) {
          await backingStore.deleteToken(recordId).catch(() => {});
          return { status: 'corrupted', payload: null };
        }

        if (parsed.expiresAt <= nowMs + TOKEN_SAFETY_BUFFER_MS) {
          await backingStore.deleteToken(recordId).catch(() => {});
          return {
            status: 'expired',
            payload: {
              ...parsed,
              accessToken: '',
            },
          };
        }

        return { status: 'valid', payload: parsed };
      } catch {
        // Ciphertext tampered, wrong AAD, or unreadable key -> wipe corrupted token record
        await backingStore.deleteToken(recordId).catch(() => {});
        return { status: 'corrupted', payload: null };
      }
    },

    async clearToken(platform: SecureVaultPlatform): Promise<void> {
      if (!backingStore || !isSupportedPlatform(platform)) return;
      await backingStore.deleteToken(getRecordId(platform)).catch(() => {});
    },

    async wipeAll(): Promise<void> {
      if (!backingStore) return;
      await backingStore.clearAll().catch(() => {});
    },
  };
}

let singletonVault: GoogleAuthTokenVault | null = null;

export function getGoogleAuthTokenVault(): GoogleAuthTokenVault {
  if (!singletonVault) {
    singletonVault = createGoogleAuthTokenVault();
  }
  return singletonVault;
}
