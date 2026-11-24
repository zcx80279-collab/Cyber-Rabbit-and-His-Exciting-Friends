# Android 영구 서명 키 & GPG 서명 릴리스 관리 가이드 (GitHub App 설치 토큰 기반)

## 1. 핵심 구조 (PAT 미사용 · Artifact 미사용 · 재사용 가능)

HTTP 401(`gh: Bad credentials`)과 GitHub Actions Artifact 용량 제한을 제거하고, 여러 앱 저장소에서 그대로 재사용할 수 있도록 구성했습니다.

1. **권한 분리 및 GitHub App 설치 토큰 (`KEYSTORE_APP_ID`, `KEYSTORE_APP_PRIVATE_KEY`)**
   - GitHub 기본 `GITHUB_TOKEN`은 보안상 Repository Secrets 쓰기가 불가능하지만, `Secrets: Read and write` 권한을 가진 **GitHub App 설치 토큰**(`actions/create-github-app-token@v1`)으로 안전하게 Secret을 자동 등록·복구합니다.
   - 코드 체크아웃, 비공개 Draft Release 백업/복구, 서명 태그·릴리스 게시는 워크플로의 `GITHUB_TOKEN`(`permissions: contents: write`)을 사용하므로 GitHub App에 추가 `Contents` 권한을 열지 않아도 정상 동작합니다.
2. **이중 암호화 백업 (Draft Release Vault + GPG)**
   - **`ANDROID_KEYSTORE_BACKUP_PASSPHRASE`**(AES-256-GCM + `scrypt`)로 Android 키스토어와 GPG 비밀키 전체를 `cyberrabbit-keystore.vault.enc`에 통합 암호화하고, 비공개 Draft Release(`android-signing-vault`)에 보관합니다.
   - Actions Artifact 업로드(`actions/upload-artifact`)는 전혀 사용하지 않습니다.
3. **재사용 가능한 워크플로 구조**
   - `.github/workflows/generate-android-keystore.yml`: 키 생성(`generate`) · 백업 복구(`restore`) · 무결성 검증(`verify`) 통합 워크플로 (`workflow_dispatch` + `workflow_call`)
   - `.github/workflows/reusable-android-apk-build.yml`: 고정 서명 키 검증, APK 빌드, `apksigner` 교차 검증, GPG 분리 서명 및 Release 게시를 수행하는 단일 재사용 엔진 (`workflow_call`)
   - `.github/workflows/build-apk.yml`: `main`/`release` 푸시 및 수동 실행 시 `reusable-android-apk-build.yml`을 호출하는 진입점

---

## 2. 필수 Repository Secrets (최초 1회 등록)

저장소 **Settings → Secrets and variables → Actions → Repository secrets**에 다음 3개를 등록합니다.

| Secret 이름 | 설명 |
| --- | --- |
| `KEYSTORE_APP_ID` | 설치한 GitHub App의 App ID (예: `5903771`) |
| `KEYSTORE_APP_PRIVATE_KEY` | GitHub App에서 발급받은 `.pem` 개인 키 전체 내용 |
| `ANDROID_KEYSTORE_BACKUP_PASSPHRASE` | 암호화 볼트 백업·복구용 마스터 비밀번호 (최소 8자, 16자 이상 권장) |

> GitHub App에는 **Repository permissions → `Secrets: Read and write`**만 부여하고 대상 저장소에 설치하면 됩니다.

---

## 3. 영구 서명 키 생성 · 백업 (`mode: generate`)

1. **Actions** → **Manage Android Signing Key & GPG Keys (GitHub App)** → **Run workflow**
2. `mode`: **`generate`** 선택 후 실행
3. 완료 시 자동 처리 항목:
   - `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` 자동 등록
   - `GPG_PRIVATE_KEY`, `GPG_PASSPHRASE`, `GPG_KEY_ID`, `GPG_PUBLIC_KEY` 자동 등록
   - 비공개 Draft Release(`android-signing-vault`)에 `cyberrabbit-keystore.vault.enc`, `cyberrabbit-keystore-gpg.asc`, `SHA_FINGERPRINTS.txt` 저장 (**절대 Publish 금지**)
4. 실행 Summary에 표시된 **Android 고정 SHA-1**을 Google Cloud Console Android OAuth 클라이언트 설정에 등록하세요.

---

## 4. 백업 복구 (`mode: restore`) 및 검증 (`mode: verify`)

- **복구 (`restore`)**: Secret이 삭제되었거나 새 저장소로 이전한 경우, 위 3개 Secret(`KEYSTORE_APP_ID`, `KEYSTORE_APP_PRIVATE_KEY`, `ANDROID_KEYSTORE_BACKUP_PASSPHRASE`)만 등록한 뒤 `mode: restore`로 실행하면 Draft Release(또는 `vault_backup_payload` 입력값)에서 모든 키와 Secret을 복원합니다.
- **검증 (`verify`)**: 현재 Repository Secrets의 키스토어 무결성(`SHA-1`/`SHA-256`), GPG 키 검증, 비공개 Draft Release 존재 여부를 한 번에 점검합니다.

---

## 5. 다른 앱 저장소에서 동일한 방식 재사용하기

두 가지 방법 중 편한 방식을 선택할 수 있습니다. (앱 이름과 `applicationId`는 각 저장소의 `capacitor.config.json` 및 `package.json`에서 자동으로 읽어옵니다.)

### 방법 A: 파일 템플릿 복사 (권장 — 저장소 독립 실행)
1. 새 Capacitor Android 저장소에 아래 파일들을 그대로 복사합니다.
   - `.github/workflows/generate-android-keystore.yml`
   - `.github/workflows/reusable-android-apk-build.yml`
   - `.github/workflows/build-apk.yml`
   - `scripts/android-keystore-vault.mjs`, `scripts/github-vault-release.mjs`, `scripts/gpg-signing.mjs`, `scripts/publish-gpg-signed-release.mjs`, `scripts/VerifyAndroidKeystore.java`
2. 새 저장소에 기존 GitHub App을 추가 설치하고 `KEYSTORE_APP_ID`, `KEYSTORE_APP_PRIVATE_KEY`, `ANDROID_KEYSTORE_BACKUP_PASSPHRASE`만 등록하면 즉시 동작합니다.

### 방법 B: `workflow_call`로 직접 호출 (같은 GitHub 조직/계정 내 공개 또는 내부 저장소)
```yaml
jobs:
  build-apk:
    uses: zcx80279-collab/Magic-Rabbit/.github/workflows/reusable-android-apk-build.yml@main
    with:
      app_id: 'com.example.myapp'
      app_name: 'My App'
      default_key_alias: 'myapp-key'
    secrets: inherit
```
