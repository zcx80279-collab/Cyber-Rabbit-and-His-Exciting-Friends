# Cyber Rabbit OS Android 고정 서명 키 관리 가이드

## 1. 기존 임시 서명 키 복구 가능 여부 및 앱 데이터 보존 안내

### 기존 서명 키 복구 불가 사유
- 기존 `build-apk.yml`은 `ANDROID_KEYSTORE_BASE64` Secret이 없을 때 매 빌드마다 GitHub Actions 러너 내부에서 임시 키(`keytool -genkey`)를 생성한 뒤 러너 종료와 함께 폐기했습니다.
- APK에는 공개 인증서만 포함되어 있고 개인 키(Private Key)는 포함되지 않으므로, 과거 임시 빌드에서 생성된 개인 키는 복구할 수 없습니다.

### 기존 앱 데이터 보존 방법 (고정 서명 키 최초 1회 전환 시 필수)
- Android 보안 정책상 동일한 패키지명(`com.cyberrabbit.os`)이라도 서명 키가 변경되면 기존 앱 위로 덮어쓰기 업데이트 설치가 거부됩니다.
- **최초 1회 고정 서명 키 APK로 전환할 때만** 아래 순서로 기존 데이터를 안전하게 보존한 뒤 앱을 재설치하세요:
  1. 현재 기기에 설치된 기존 앱을 실행 → **설정 → 백업/복원**에서 **로컬 JSON 수동 백업**(또는 자동 저장 백업)을 기기 외부 폴더(문서/다운로드 등)에 저장합니다. (로컬 백업 파일은 앱 외부 SAF 저장소에 보관되므로 앱 삭제 후에도 유지됩니다.)
  2. Google Drive가 연결되어 있는 경우 Google Drive 백업도 함께 실행해 이중 백업합니다.
  3. 기존 앱을 제거합니다.
  4. 고정 서명 키로 빌드된 새 APK를 설치합니다.
  5. 새 앱 실행 → **설정 → 로컬 백업 복원**(또는 고정 SHA-1 등록 후 Google Drive 복원)으로 기존 데이터를 복구합니다.
- **한 번 고정 서명 키 APK로 전환한 이후부터는** 모든 빌드가 동일한 서명 키를 사용하므로 앱 삭제 없이 덮어쓰기 업데이트가 가능하고 SHA-1도 영구적으로 유지됩니다.

---

## 2. 영구 고정 서명 키 생성 방법 (최초 1회)

1. GitHub 저장소 상단 **Actions** 탭으로 이동합니다.
2. 좌측 워크플로우 목록에서 **Generate or Verify Fixed Android Signing Keystore**를 선택합니다.
3. 우측 **Run workflow** 버튼을 클릭하고 아래 옵션으로 실행합니다:
   - `mode`: **`generate`**
   - `key_alias`: **`rabbit-key`** (기본값 유지 권장)
   - `validity_days`: **`10000`** (약 27년)
   - `artifact_retention_days`: **`1`** (보안을 위해 1일 권장)
   - `allow_overwrite`: 체크 해제 유지
4. 워크플로우가 완료되면 실행 결과 페이지의 **Summary**에서 고정 `SHA-1` / `SHA-256` 지문을 확인하고, 하단 **Artifacts**에서 `cyber-rabbit-os-android-keystore-backup` 압축 파일을 다운로드합니다.

> 보안상 키스토어 파일, Base64 문자열, 비밀번호는 워크플로우 로그에 출력되지 않습니다.

---

## 3. 안전한 백업 절차 (매우 중요)

다운로드한 `cyber-rabbit-os-android-keystore-backup.zip` 안에는 다음 파일이 들어 있습니다:
- `cyberrabbit-release.jks`: 영구 서명 키스토어 원본 파일 (PKCS12)
- `ANDROID_KEYSTORE_BASE64.txt`: `ANDROID_KEYSTORE_BASE64` Secret 등록용 단일 행 Base64 문자열
- `KEYSTORE_CREDENTIALS.txt`: `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` 및 체크섬 정보
- `SHA_FINGERPRINTS.txt`: 고정 `SHA-1`, `SHA-256` 지문 및 Google Cloud Console 안내
- `SETUP_GUIDE.md`: 오프라인 확인용 요약 안내서

**필수 보안 수칙:**
1. 압축 파일 전체를 **비공개 안전 저장소 2곳 이상**(예: 비밀번호 관리자, 암호화된 개인 클라우드, 오프라인 USB 등)에 백업하세요.
2. 백업을 마친 즉시 **GitHub Actions 실행 페이지에서 `cyber-rabbit-os-android-keystore-backup` 아티팩트를 삭제**하세요.
3. 위 파일들은 절대 Git 저장소에 커밋하거나 타인과 공유하지 마세요. (`.gitignore`에도 차단 규칙이 등록되어 있습니다.)

---

## 4. `ANDROID_KEYSTORE_BASE64` 및 관련 GitHub Secrets 등록 방법

GitHub 저장소 → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**에서 아래 값을 등록합니다. 빌드 작업은 GitHub Environment를 선택하지 않으므로 저장소의 **Repository secrets**에 등록해야 합니다.

`ANDROID_KEYSTORE_BASE64 Secret이 누락되었습니다` 오류가 나고 기존 고정 키를 사용 중이라면, 백업한 `ANDROID_KEYSTORE_BASE64.txt`의 전체 값으로 같은 이름의 Secret을 복원하세요. 텍스트 백업이 없고 원본 키스토어가 있다면 그 파일의 바이트를 Base64로 인코딩해 등록할 수 있습니다. **기존 앱을 덮어쓰기 업데이트하려면 기존 APK에 사용한 동일한 키스토어와 Alias가 필요합니다.**

| Secret 이름 | 입력할 값 | 필수 여부 |
| --- | --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `ANDROID_KEYSTORE_BASE64.txt` 파일의 전체 문자열 (앞뒤 공백 없이 전체 복사) | **필수** |
| `ANDROID_KEYSTORE_PASSWORD` | `KEYSTORE_CREDENTIALS.txt`의 `ANDROID_KEYSTORE_PASSWORD` 값 | **필수** |
| `ANDROID_KEY_ALIAS` | `KEYSTORE_CREDENTIALS.txt`의 `ANDROID_KEY_ALIAS` 값 (기본: `rabbit-key`) | 권장 |
| `ANDROID_KEY_PASSWORD` | `KEYSTORE_CREDENTIALS.txt`의 `ANDROID_KEY_PASSWORD` 값 | 권장 |

---

## 5. 등록 검증 및 고정 SHA-1 / SHA-256 확인

Secret 등록을 마친 뒤 APK를 빌드하기 전에 10초 만에 정상 등록 여부를 검증할 수 있습니다:

1. **Actions** → **Generate or Verify Fixed Android Signing Keystore** → **Run workflow**
2. `mode`를 **`verify-existing`**으로 선택하고 실행합니다.
3. 실행 결과 **Summary**에 표시되는 `SHA-1` 및 `SHA-256`이 `SHA_FINGERPRINTS.txt`와 100% 일치하면 설정 완료입니다.

---

## 6. Google Cloud Console 고정 SHA-1 반영

- **Google Cloud Console** → **API 및 서비스** → **사용자 인증 정보** → 기존 Android OAuth 2.0 클라이언트(`com.cyberrabbit.os`)에 위 고정 **SHA-1** 지문을 등록합니다.
- 기존 Google OAuth 구조 및 패키지명(`com.cyberrabbit.os`)은 그대로 유지됩니다.

---

## 7. 이후 모든 APK 빌드 동작 (`build-apk.yml`)

- `ANDROID_KEYSTORE_BASE64` 또는 `ANDROID_KEYSTORE_PASSWORD`가 누락되면 **임시 서명 키를 생성하지 않고 빌드 시작 단계에서 즉시 중단**됩니다.
- 빌드 전 키스토어 무결성·비밀번호·Alias를 검증하고, APK 빌드 후 `apksigner`로 실제 APK 서명 인증서의 `SHA-1` / `SHA-256`이 고정 키스토어와 일치하는지 교차 검증합니다.
- 검증을 통과한 APK만 기존과 동일하게 **GitHub Releases**로 직접 배포되며, Release 본문과 Actions Summary에 고정 `SHA-1` / `SHA-256`이 함께 기록됩니다.
