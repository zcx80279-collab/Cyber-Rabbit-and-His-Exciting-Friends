import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  VAULT_ASSET_NAME,
  VAULT_FORMAT,
  VAULT_RELEASE_NAME,
  VAULT_RELEASE_TAG,
  VAULT_VERSION,
  decodeAndroidKeystoreBase64,
  decryptKeystoreVault,
  encryptKeystoreVault,
  normalizeBase64Input,
  parseVaultEnvelope,
  serializeVaultEnvelope,
  validateVaultPassword,
} from '../scripts/android-keystore-vault.mjs';
import {
  GPG_VAULT_ASSET_NAME,
  findVaultReleases,
  stripUploadUrlTemplate,
} from '../scripts/github-vault-release.mjs';
import {
  buildGpgBatchKeyParams,
  normalizeArmoredGpgInput,
  parseGpgKeyColons,
} from '../scripts/gpg-signing.mjs';
import { buildReleaseManifest } from '../scripts/publish-gpg-signed-release.mjs';

const FAST_TEST_KDF = { N: 1024, r: 8, p: 1, keyLen: 32 };
const VALID_VAULT_PASSWORD = 'CyberRabbit-Vault-Master-2026!';

function makeFakePkcs12Bytes(length = 96) {
  const bytes = Buffer.alloc(length, 0x42);
  bytes[0] = 0x30;
  bytes[1] = 0x82;
  bytes[2] = 0x01;
  bytes[3] = 0x00;
  return bytes;
}

function makeFakeJksBytes(length = 96) {
  const bytes = Buffer.alloc(length, 0x55);
  bytes[0] = 0xfe;
  bytes[1] = 0xed;
  bytes[2] = 0xfe;
  bytes[3] = 0xed;
  return bytes;
}

test('decodeAndroidKeystoreBase64 decodes standard, whitespace-wrapped, certutil PEM, URL-safe, and double-encoded keystores', () => {
  const pkcs12 = makeFakePkcs12Bytes();
  const standardB64 = pkcs12.toString('base64');

  assert.deepEqual(decodeAndroidKeystoreBase64(standardB64), pkcs12);

  const messy = `\uFEFF"data:application/octet-stream;base64,${standardB64.slice(0, 12)}\r\n ${standardB64.slice(12)}\t"`;
  assert.deepEqual(decodeAndroidKeystoreBase64(messy), pkcs12);

  const certutilWrapped = [
    '-----BEGIN CERTIFICATE-----',
    standardB64.slice(0, 32),
    standardB64.slice(32),
    '-----END CERTIFICATE-----',
  ].join('\r\n');
  assert.deepEqual(decodeAndroidKeystoreBase64(certutilWrapped), pkcs12);

  const jks = makeFakeJksBytes(97);
  const urlSafeNoPad = jks.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.deepEqual(decodeAndroidKeystoreBase64(urlSafeNoPad), jks);

  const doubleEncoded = Buffer.from(standardB64, 'utf8').toString('base64');
  assert.deepEqual(decodeAndroidKeystoreBase64(doubleEncoded), pkcs12);

  assert.throws(() => normalizeBase64Input('abcde'), /길이가 유효한 Base64 형식이 아닙니다/);
});

test('encryptKeystoreVault and decryptKeystoreVault round-trip PKCS12, JKS, and optional GPG key pair bundle', () => {
  const pkcs12 = makeFakePkcs12Bytes();
  const envelope = encryptKeystoreVault({
    keystoreBytes: pkcs12,
    storePassword: 'RandomStorePassword1234567890abcd',
    keyAlias: 'rabbit-key',
    keyPassword: 'RandomStorePassword1234567890abcd',
    gpg: {
      privateKeyArmored: '-----BEGIN PGP PRIVATE KEY BLOCK-----\nFAKEKEY\n-----END PGP PRIVATE KEY BLOCK-----\n',
      publicKeyArmored: '-----BEGIN PGP PUBLIC KEY BLOCK-----\nFAKEPUB\n-----END PGP PUBLIC KEY BLOCK-----\n',
      passphrase: 'GpgPassphraseForTest1234',
      keyId: '0123456789ABCDEF0123456789ABCDEF01234567',
      uid: 'Cyber Rabbit OS Release Bot <zcx80279@gmail.com>',
    },
    vaultPassword: VALID_VAULT_PASSWORD,
    kdfParams: FAST_TEST_KDF,
    metadata: {
      packageName: 'com.cyberrabbit.os',
      storeType: 'PKCS12',
      sha1: 'AA:BB:CC:DD',
      sha256: '11:22:33:44',
      validUntil: '2054-01-01T00:00:00Z',
    },
  });

  assert.equal(envelope.format, VAULT_FORMAT);
  assert.equal(envelope.version, VAULT_VERSION);
  assert.equal(envelope.cipher, 'aes-256-gcm');
  assert.equal(envelope.metadata.hasGpgKeyPair, true);

  const serialized = serializeVaultEnvelope(envelope);
  const decrypted = decryptKeystoreVault(serialized, VALID_VAULT_PASSWORD);
  assert.deepEqual(decrypted.keystoreBytes, pkcs12);
  assert.equal(decrypted.storePassword, 'RandomStorePassword1234567890abcd');
  assert.equal(decrypted.keyAlias, 'rabbit-key');
  assert.equal(decrypted.gpg?.passphrase, 'GpgPassphraseForTest1234');
  assert.equal(decrypted.gpg?.keyId, '0123456789ABCDEF0123456789ABCDEF01234567');

  const base64Wrapped = Buffer.from(serialized, 'utf8').toString('base64');
  const decryptedFromB64 = decryptKeystoreVault(base64Wrapped, VALID_VAULT_PASSWORD);
  assert.deepEqual(decryptedFromB64.keystoreBytes, pkcs12);
});

test('vault rejects weak passwords, wrong passwords, tampered metadata (AAD), and tampered ciphertext', () => {
  assert.throws(() => validateVaultPassword(''), /비어 있습니다/);
  assert.throws(() => validateVaultPassword('short'), /최소 8자/);

  const envelope = encryptKeystoreVault({
    keystoreBytes: makeFakePkcs12Bytes(),
    storePassword: 'StorePassword1234567890',
    keyAlias: 'rabbit-key',
    vaultPassword: VALID_VAULT_PASSWORD,
    kdfParams: FAST_TEST_KDF,
    metadata: { sha1: 'AA:BB:CC' },
  });

  assert.throws(
    () => decryptKeystoreVault(envelope, 'Wrong-Vault-Master-Password-9999!'),
    /ANDROID_KEYSTORE_BACKUP_PASSPHRASE/
  );

  const tamperedMeta = structuredClone(envelope);
  tamperedMeta.metadata.sha1 = 'FF:FF:FF';
  assert.throws(
    () => decryptKeystoreVault(tamperedMeta, VALID_VAULT_PASSWORD),
    /볼트 복호화에 실패했습니다/
  );

  const tamperedCipher = structuredClone(envelope);
  const cipherBuf = Buffer.from(tamperedCipher.ciphertext, 'base64');
  cipherBuf[0] ^= 0xff;
  tamperedCipher.ciphertext = cipherBuf.toString('base64');
  assert.throws(
    () => decryptKeystoreVault(tamperedCipher, VALID_VAULT_PASSWORD),
    /볼트 복호화에 실패했습니다/
  );

  assert.throws(() => parseVaultEnvelope(''), /비어 있습니다/);
  assert.throws(() => parseVaultEnvelope('{"format":"unknown"}'), /지원하지 않는 볼트 포맷/);
});

test('GPG helpers normalize armored keys, build RSA-4096 batch params, parse colons output, and build release manifests', () => {
  const armored = '-----BEGIN PGP PRIVATE KEY BLOCK-----\nABC123\n-----END PGP PRIVATE KEY BLOCK-----';
  const normalized = normalizeArmoredGpgInput(`"${armored.replace(/\n/g, '\\n')}"`);
  assert.ok(normalized.startsWith('-----BEGIN PGP PRIVATE KEY BLOCK-----\n'));
  assert.ok(normalized.endsWith('\n'));

  const b64Armored = Buffer.from(armored, 'utf8').toString('base64');
  assert.equal(normalizeArmoredGpgInput(b64Armored), `${armored}\n`);
  assert.throws(() => normalizeArmoredGpgInput('not a pgp key'), /ASCII-armored PGP 블록/);

  const params = buildGpgBatchKeyParams({
    name: 'Cyber Rabbit OS Bot',
    email: 'zcx80279@gmail.com',
  });
  assert.ok(params.includes('Key-Type: RSA'));
  assert.ok(params.includes('Key-Length: 4096'));
  assert.ok(params.includes('Name-Email: zcx80279@gmail.com'));

  const parsed = parseGpgKeyColons([
    'sec:u:4096:1:1122334455667788:1700000000:::u:::scESC:',
    'fpr:::::::::00112233445566778899AABBCCDDEEFF00112233:',
    'uid:u::::1700000000::HASH::Cyber Rabbit OS Bot <zcx80279@gmail.com>::',
  ].join('\n'));
  assert.equal(parsed.fingerprint, '00112233445566778899AABBCCDDEEFF00112233');
  assert.equal(parsed.name, 'Cyber Rabbit OS Bot');
  assert.equal(parsed.email, 'zcx80279@gmail.com');

  const manifest = buildReleaseManifest({
    tagName: 'android-v1.0.10',
    sourceBranch: 'release',
    sourceSha: 'deadbeef',
    appVersion: '1.0.10',
    versionCode: 1000010,
    apkFilename: 'cyber-rabbit-os-v1.0.10-release-signed.apk',
    apkSha256: 'cafe',
    apkSigningSha1: 'AA:BB',
    apkSigningSha256: 'CC:DD',
    gpgKeyId: parsed.fingerprint,
  });
  assert.equal(manifest.schema, 'cyberrabbit-gpg-signed-release-manifest/v1');
  assert.equal(manifest.gpgSigningKeyId, parsed.fingerprint);
  assert.equal(manifest.versionCode, 1000010);
});

test('findVaultReleases selects private draft vault release and detects accidentally published vault releases', () => {
  const releases = [
    { id: 101, tag_name: 'android-v1.0.5', name: 'Cyber Rabbit OS Android v1.0.5', draft: false },
    { id: 102, tag_name: VAULT_RELEASE_TAG, name: VAULT_RELEASE_NAME, draft: false },
    {
      id: 103,
      tag_name: VAULT_RELEASE_TAG,
      name: VAULT_RELEASE_NAME,
      draft: true,
      assets: [
        { id: 500, name: VAULT_ASSET_NAME, size: 4096 },
        { id: 501, name: GPG_VAULT_ASSET_NAME, size: 2048 },
      ],
    },
  ];

  const found = findVaultReleases(releases);
  assert.equal(found.draftRelease?.id, 103);
  assert.equal(found.publishedReleases.length, 1);
  assert.equal(found.publishedReleases[0].id, 102);

  assert.equal(
    stripUploadUrlTemplate('https://uploads.github.com/repos/o/r/releases/103/assets{?name,label}'),
    'https://uploads.github.com/repos/o/r/releases/103/assets'
  );
});

test('GitHub Actions workflows use KEYSTORE_APP_ID GitHub App token, reusable workflow_call, and zero PAT or Artifacts', () => {
  const keystoreYml = fs.readFileSync(
    path.resolve(process.cwd(), '.github/workflows/generate-android-keystore.yml'),
    'utf8'
  );
  assert.ok(keystoreYml.includes('workflow_call:'), 'generate-android-keystore.yml must be reusable via workflow_call');
  assert.ok(keystoreYml.includes('actions/create-github-app-token@v1'), 'must use GitHub App installation token');
  assert.ok(keystoreYml.includes('KEYSTORE_APP_ID'), 'must use KEYSTORE_APP_ID');
  assert.ok(keystoreYml.includes('KEYSTORE_APP_PRIVATE_KEY'), 'must use KEYSTORE_APP_PRIVATE_KEY');
  assert.ok(keystoreYml.includes('ANDROID_KEYSTORE_BACKUP_PASSPHRASE'), 'must use ANDROID_KEYSTORE_BACKUP_PASSPHRASE');
  assert.ok(keystoreYml.includes("- 'generate'"), 'must support generate mode');
  assert.ok(keystoreYml.includes("- 'restore'"), 'must support restore mode');
  assert.ok(keystoreYml.includes("- 'verify'"), 'must support verify mode');
  assert.ok(keystoreYml.includes('gh secret set ANDROID_KEYSTORE_BASE64'), 'must store ANDROID_KEYSTORE_BASE64 secret');
  assert.ok(keystoreYml.includes('gh secret set GPG_PRIVATE_KEY'), 'must store GPG_PRIVATE_KEY secret');
  assert.equal(keystoreYml.includes('actions/upload-artifact'), false, 'must NOT use upload-artifact');
  assert.equal(keystoreYml.includes('Checking PAT'), false, 'must NOT use PAT');

  const reusableYml = fs.readFileSync(
    path.resolve(process.cwd(), '.github/workflows/reusable-android-apk-build.yml'),
    'utf8'
  );
  assert.ok(reusableYml.includes('workflow_call:'), 'reusable-android-apk-build.yml must use workflow_call');
  assert.ok(reusableYml.includes('node scripts/android-keystore-vault.mjs decode-base64'));
  assert.ok(reusableYml.includes('java scripts/VerifyAndroidKeystore.java'));
  assert.ok(reusableYml.includes('node scripts/gpg-signing.mjs setup'));
  assert.ok(reusableYml.includes('node scripts/publish-gpg-signed-release.mjs'));
  assert.ok(reusableYml.includes('softprops/action-gh-release@v3'));
  assert.ok(reusableYml.includes('needs.build-and-release.outputs.log_excerpt'));
  assert.equal(reusableYml.includes('actions/upload-artifact'), false, 'must NOT upload any artifacts');
  assert.equal(reusableYml.includes('Checking PAT'), false, 'must NOT use PAT');

  const buildApkYml = fs.readFileSync(
    path.resolve(process.cwd(), '.github/workflows/build-apk.yml'),
    'utf8'
  );
  assert.ok(
    buildApkYml.includes('uses: ./.github/workflows/reusable-android-apk-build.yml') ||
      buildApkYml.includes('ANDROID_KEYSTORE_BASE64')
  );
  assert.equal(buildApkYml.includes('actions/upload-artifact'), false);

  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), '.github/workflows/android-build.yml')),
    false,
    'duplicate android-build.yml must be removed'
  );
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), '.github/workflows/gpg-release-signing-example.yml')),
    false,
    'stale example workflow must be removed'
  );
});

