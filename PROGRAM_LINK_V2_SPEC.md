# CyberRabbit Ecosystem — Google 계정 기반 공통 프로그램 연동 V2 기술 규격서 (`PROGRAM_LINK_V2_SPEC`)

- **규격 버전**: `2.0.0` (`PROGRAM_LINK_V2_SCHEMA_VERSION = 2`)
- **포맷 식별자**: `cyberrabbit-google-program-link-v2`
- **적용 프로그램**:
  1. **CyberRabbit OS** (`programId: "cyberrabbit_os"`, `programCategory: "OS"`, `programName: "CyberRabbit OS"`)
  2. **사이버 다이어리** (`programId: "cyber_diary"`, `programCategory: "DIARY"`, `programName: "사이버 다이어리"`)
  3. **러비러비톡** (`programId: "lovey_dovey_talk"`, `programCategory: "TALK"`, `programName: "러비러비톡"`)
- **적용 플랫폼**: Windows EXE (Electron) / Android APK (Capacitor) / Web

---

## 1. 설계 원칙 및 보안 규칙

1. **일회용 인증번호 폐기 · 고정 6자리 고유번호 채택**
   - 기존 일회용 인증번호 방식을 사용하지 않는다.
   - 각 프로그램 설치본(`accountEmail + programId + deviceId`)은 최초 Google 계정 등록 시 **앞자리 `0`을 허용하는 숫자 6자리 고유번호(`"000000"` ~ `"999999"`, 정규식 `/^\d{6}$/`)**를 자동 발급받는다.
   - 발급된 6자리 고유번호는 최초 등록 이후 **영구 고정**되며, 앱 재실행·기기 재부팅·`[프로그램 등록]` 버튼 재클릭 시에도 절대 새 번호를 생성하지 않고 기존 번호를 유지한다.
2. **기존 Google 서비스 재사용**
   - 현재 구축된 Google OAuth 2.0 인증(`openid`, `email`, `profile`, `https://www.googleapis.com/auth/drive.file`) 및 Google Drive API v3 멀티파트 업로드/다운로드 클라이언트를 그대로 재사용한다.
   - 별도의 신규 외부 클라우드 서비스나 OAuth 권한 범위(Scope)를 추가하지 않는다.
   - OAuth 액세스 토큰, 리프레시 토큰, 클라이언트 시크릿 등 민감 인증 정보는 레지스트리 파일이나 로컬 백업에 절대 포함하지 않는다.

---

## 2. 프로그램 및 기기 식별 데이터 모델 (`RegisteredProgramEntryV2`)

Google 계정에 프로그램을 등록할 때 다음 6가지 필수 식별 정보를 연결한다.

| 필드명 | 타입 | 설명 | 예시 |
| :--- | :--- | :--- | :--- |
| `programId` | `'cyberrabbit_os' \| 'cyber_diary' \| 'lovey_dovey_talk'` | 프로그램 고유 식별자 | `"cyberrabbit_os"` |
| `programCategory` | `'OS' \| 'DIARY' \| 'TALK'` | 프로그램 구분 (OS / 다이어리 / 러비러비톡 명확 식별) | `"OS"` |
| `programName` | `string` | 사용자 표시용 프로그램 이름 | `"CyberRabbit OS"` |
| `deviceId` | `string` | 설치 기기 고유 식별자 (최초 실행 시 생성 후 고정) | `"dev-win-9f2a4c10e8b1"` |
| `deviceName` | `string` | 사용자 구분용 기기 이름 | `"Windows 데스크톱 PC"` |
| `osPlatform` | `'Windows' \| 'Android' \| 'Web'` | 실행 운영체제 | `"Windows"` |
| `uniqueCode` | `string` (`^\d{6}$`) | 숫자 6자리 고정 고유번호 (앞자리 `0` 허용) | `"042819"` |
| `accountEmail` | `string` | 연결된 Google 계정 이메일 | `"rabbit@gmail.com"` |
| `registrationKey` | `string` | 복합 기본키 (`${email.toLowerCase()}::${programId}::${deviceId}`) | `"rabbit@gmail.com::cyberrabbit_os::dev-win-..."` |
| `registeredAt` | `string` (ISO 8601) | 최초 등록 시각 (불변) | `"2026-11-25T02:00:00.000Z"` |
| `lastSeenAt` | `string` (ISO 8601) | 최근 확인·동기화 시각 | `"2026-11-25T02:10:00.000Z"` |

---

## 3. 고정 6자리 고유번호 생성 및 중복 방지 알고리즘

1. **형식**: 반드시 길이 6의 숫자 문자열(`String(n).padStart(6, '0')`)로 처리하며, `Number` 타입으로 변환하여 앞자리 `0`이 소실되지 않도록 한다.
2. **중복 방지**:
   - 동일 Google 계정 버킷(`accounts[normalizedEmail].programs`) 내의 모든 `uniqueCode` 집합(`existingCodes`)을 조회한다.
   - `crypto.getRandomValues` 기반 난수로 `000000`~`999999` 중 `existingCodes`에 존재하지 않는 번호를 선택한다.
3. **불변성 보장 (Idempotency)**:
   - `registrationKey` (`${normalizedEmail}::${programId}::${deviceId}`)가 이미 존재할 경우, `registerCurrentProgram()` 호출 시 새 번호를 생성하지 않고 기존 `uniqueCode`와 `registeredAt`을 그대로 반환(`createdNew: false`)하며 등록 정보 팝업을 표시한다.
   - 로컬과 Google Drive 레지스트리 병합(`mergeAccountBucketsV2`) 시에도 `registeredAt`이 앞선 최초 등록의 `uniqueCode`를 우선 보존한다.

---

## 4. 연동 기능별 단일 대상 기기 지정 규칙 (`LinkedFeatureTargetV2`)

각 프로그램은 연동 기능 슬롯별로 **오직 하나의 대상 기기만 지정**할 수 있다.

| 연동 기능 슬롯 (`slot`) | 연결 가능 대상 `programId` | 대상 구분 | 설명 |
| :--- | :--- | :--- | :--- |
| `diary` | `cyber_diary` | `DIARY` (다이어리) | 일정·달력·다이어리 데이터를 연동할 단일 다이어리 기기 |
| `talk` | `lovey_dovey_talk` | `TALK` (러비러비톡) | 캐릭터 대화·메시지를 연동할 단일 러비러비톡 기기 |
| `os_peer` | `cyberrabbit_os` | `OS` (타 기기 OS) | 서브 OS로 연결할 다른 기기의 단일 CyberRabbit OS |

- **단일 대상 교체 규칙**: 특정 `slot`(예: `diary`)에 이미 기기 A(`#019283`)가 연결된 상태에서 기기 B(`#582910`)를 선택하면, `linksBySource[sourceKey]['diary']`가 기기 B로 즉시 교체되어 **동시에 2개 이상의 기기가 동일 연동 기능에 지정되지 않도록 보장**한다.
- **연결 해제**: `unlinkTarget(accountEmail, slot)` 호출 시 해당 슬롯의 매핑을 즉시 제거하고 자동 저장한다.

---

## 5. 저장소 계층 및 Google Drive 공통 레지스트리 파일 규격

### 5.1 로컬 영속화 (재실행·재부팅·APK 업데이트 보존)
- **`localStorage`**:
  - 기기 식별자: `cyberrabbit_program_link_v2_device`
  - 계정별 등록·연결 상태: `cyberrabbit_program_link_v2_state`
- **`IndexedDB` (`OmnisLoreDB` -> `appData` 스토어)**:
  - 기기 식별자: `cyberrabbit_program_link_v2_device`
  - 계정별 등록·연결 상태: `cyberrabbit_program_link_v2_state`
- **Android 네이티브 `SharedPreferences` (`TabletAppLauncherPlugin`, `cyberrabbit_program_link_v2_native_prefs`)**:
  - `program_link_v2_device_identity_json` / `program_link_v2_registry_json` (`commit()` 동기 영속화)
- 앱 시작 및 등록/동기화 직전 `ensureHydrated()` -> `hydrateFromPersistentStorage()`가 3계층(`localStorage` · `IndexedDB` · Android `SharedPreferences`)을 상호 복원·병합하여 APK 업데이트나 WebView 초기화 시에도 기존 `deviceId`, 사용자 지정 `deviceName`, 고정 6자리 고유번호, 연결 정보를 그대로 유지해 중복 기기 등록을 원천 방지한다.
- 고유 기기 식별자(`deviceId`)는 사용자 표시용 기기 이름(`deviceName`)과 완전히 분리 관리되며, 기존에 등록된 사용자 지정 `deviceName`은 플랫폼 기본값으로 덮어쓰지 않는다.

### 5.2 Google Drive 공통 레지스트리 (`drive.file` 범위)
- **Drive 폴더명**: `CyberRabbit ProgramLink V2` (기존 `CyberDiary Backup` 백업 파일 목록과 분리하여 백업 복원 UI 오염 방지)
- **레지스트리 파일명**: `CyberRabbit_ProgramLink_Registry_v2.json`
- **JSON 스키마**:

```json
{
  "format": "cyberrabbit-google-program-link-v2",
  "version": 2,
  "updatedAt": "2026-11-25T02:10:00.000Z",
  "accounts": {
    "user@example.com": {
      "accountEmail": "user@example.com",
      "updatedAt": "2026-11-25T02:10:00.000Z",
      "programs": [
        {
          "registrationKey": "user@example.com::cyberrabbit_os::dev-win-8f3a1b2c9d0e",
          "accountEmail": "user@example.com",
          "programId": "cyberrabbit_os",
          "programCategory": "OS",
          "programName": "CyberRabbit OS",
          "deviceId": "dev-win-8f3a1b2c9d0e",
          "deviceName": "Windows 데스크톱 PC",
          "osPlatform": "Windows",
          "uniqueCode": "042819",
          "registeredAt": "2026-11-25T02:00:00.000Z",
          "lastSeenAt": "2026-11-25T02:10:00.000Z"
        }
      ],
      "linksBySource": {
        "cyberrabbit_os::dev-win-8f3a1b2c9d0e": {
          "diary": {
            "slot": "diary",
            "targetProgramId": "cyber_diary",
            "targetCategory": "DIARY",
            "targetProgramName": "사이버 다이어리",
            "targetDeviceId": "dev-and-112233",
            "targetDeviceName": "갤럭시 탭 다이어리",
            "targetOsPlatform": "Android",
            "targetUniqueCode": "007312",
            "accountEmail": "user@example.com",
            "linkedAt": "2026-11-25T02:05:00.000Z",
            "lastVerifiedAt": "2026-11-25T02:10:00.000Z",
            "connectionStatus": "verified",
            "statusMessage": "정상 연결 확인됨 (Google Drive 레지스트리 동기화 완료 · #007312)"
          }
        }
      }
    }
  }
}
```

---

## 6. 타 토끼 앱(다이어리 · 러비러비톡) 연동 시 메시지 봉투(Envelope) 규격

프로그램 간 데이터를 교환할 때는 반드시 발신 프로그램과 수신 프로그램의 **고정 6자리 고유번호(`uniqueCode`)** 및 **`accountEmail`**을 헤더에 포함하여 검증한다.

```json
{
  "protocol": "cyberrabbit-interapp-envelope-v2",
  "accountEmail": "user@example.com",
  "sender": {
    "programId": "cyber_diary",
    "programCategory": "DIARY",
    "deviceId": "dev-and-112233",
    "uniqueCode": "007312"
  },
  "receiver": {
    "programId": "cyberrabbit_os",
    "programCategory": "OS",
    "deviceId": "dev-win-8f3a1b2c9d0e",
    "uniqueCode": "042819"
  },
  "featureSlot": "diary",
  "sentAt": "2026-11-25T02:15:00.000Z",
  "payload": {}
}
```

수신 측은 다음 조건이 모두 일치할 때만 페이로드를 수락한다:
1. `accountEmail`이 현재 연결된 Google 계정과 일치할 것.
2. `receiver.uniqueCode`가 현재 기기의 고정 6자리 고유번호와 일치할 것.
3. `sender.uniqueCode`가 현재 기기의 해당 `featureSlot` 단일 연결 대상(`targetUniqueCode`)과 일치할 것.
4. `revokedLinks` 및 `removedPrograms` 툼스톤에 의해 해제/삭제되지 않은 활성 연결일 것.

---

## 7. 연결 기기 삭제 및 양방향 연동 해제 규칙 (Mutual Revocation)

연결 기기 목록에서 특정 기기 또는 프로그램을 삭제하거나 연동 슬롯의 연결을 해제하면 **양쪽 프로그램(CyberRabbit OS · 사이버 다이어리) 모두**의 연결 정보와 연동 권한이 함께 해제되어야 한다.

1. **삭제 전 확인 팝업**: 삭제 실행 전 선택 기기 격리 삭제, 오프라인/앱 삭제 기기 즉시 삭제, 양쪽 연동 해제, 원격 실행·달력 동기화 중단, 사용자 데이터 완전 분리·보존 및 6자리 고유번호 재연동 가능 안내를 표시한다.
2. **레지스트리 툼스톤 (`CyberRabbit_ProgramLink_Registry_v2.json`)**:
   - `removedPrograms[registrationKey]`: `{ registrationKey, programId, deviceId, uniqueCode, removedAt, removedByProgramId, removedByDeviceId }`
   - `revokedLinks["${sourceKey}::${slot}"]`: `{ sourceKey, slot, targetProgramId, targetDeviceId, targetUniqueCode, revokedAt, revokedByProgramId, revokedByDeviceId, reason }`
   - 양방향 슬롯(`OS의 diary` 및 `다이어리의 os_peer`) 모두 `linksBySource`에서 제거하고 `revokedLinks`에 기록한다.
   - 병합 시 `removedPrograms`는 `registrationKey` 및 `(programId, uniqueCode)` 기준으로 매칭하며, 오직 사용자의 명시적 재등록(`max(registeredAt, reRegisteredAt) > removedAt`)이 없는 한 단순 `lastSeenAt` 갱신·시계 오차·오프라인 구버전 스냅샷으로 삭제된 기기가 절대 부활하지 않는다.
   - 오프라인 상태에서 삭제된 기기는 로컬에 즉시 반영하고 `pendingDriveSync`를 기록하여 온라인 복구 시 자동으로 Google Drive 레지스트리에 반영한다.
   - 사용자가 선택한 기기/프로그램만 엄격히 삭제하며 다른 기기의 연결 상태에는 전혀 영향을 주지 않는다.
3. **데이터 보존 및 재연동**:
   - 기기 등록 정보 삭제와 사용자 데이터(일정·기록·아카이브) 삭제는 완전히 분리되며 어느 쪽의 사용자 데이터도 삭제하지 않는다.
   - 상대 기기가 오프라인이거나 기존 앱이 삭제된 상태에서도 즉시 삭제된다.
   - 원격 실행 및 달력 동기화는 즉시 중단된다.
   - 기존 6자리 고정 고유번호로 재등록/재선택하면 새 `reRegisteredAt > removedAt` 및 `linkedAt > revokedAt`으로 권한이 복구되며, 앱별 1기기 연결 정책은 그대로 유지된다.

---

## 8. 양방향 달력 동기화 프로토콜 (`cyberrabbit-calendar-sync-v2`)

CyberRabbit OS(`cyberrabbit_os`)와 사이버 다이어리(`cyber_diary`)가 유효하게 연결된 경우, **달력 일정(`category: "schedule"`)만** 양방향으로 동기화한다.

- **Google Drive 저장 폴더**: `CyberRabbit ProgramLink V2`
- **파일명 규칙**: `CyberRabbit_CalendarSync_v2_${osUniqueCode}_${diaryUniqueCode}.json` (기존 파일이 있으면 `PATCH uploadType=media`로 제자리 갱신)
- **문서 스키마**:

```json
{
  "format": "cyberrabbit-calendar-sync-v2",
  "version": 2,
  "accountEmail": "user@example.com",
  "pairKey": "os_042819__diary_007312",
  "osUniqueCode": "042819",
  "diaryUniqueCode": "007312",
  "revision": 3,
  "updatedAt": "2026-11-25T03:00:00.000Z",
  "lastWriterProgramId": "cyberrabbit_os",
  "lastWriterDeviceId": "dev-win-8f3a1b2c9d0e",
  "checksum": "cs2-...",
  "entries": {
    "uuid-schedule-1": {
      "id": "uuid-schedule-1",
      "date": "2026-11-26",
      "time": "14:00",
      "title": "공동 일정",
      "content": "",
      "completed": false,
      "createdAt": "2026-11-25T01:00:00.000Z",
      "updatedAt": "2026-11-25T02:30:00.000Z",
      "updatedByProgram": "cyber_diary",
      "updatedByDeviceId": "dev-and-112233"
    }
  },
  "tombstones": {
    "uuid-schedule-deleted": {
      "id": "uuid-schedule-deleted",
      "deletedAt": "2026-11-25T02:45:00.000Z",
      "deletedByProgram": "cyberrabbit_os",
      "deletedByDeviceId": "dev-win-8f3a1b2c9d0e"
    }
  }
}
```

### 공통 병합·안전 규칙 (OS 및 다이어리 동일 적용)
1. **최초 연동 통합**: 양쪽의 고유 ID 일정을 합집합으로 병합하여 기존 일정을 모두 보존한다.
2. **충돌 해결 (LWW)**: 동일 `id`의 일정이 양쪽에서 수정된 경우 `updatedAt`(UTC ISO-8601)이 더 최신인 일정을 채택한다.
3. **삭제 추적 (Tombstone)**: 삭제된 일정은 `tombstones[id].deletedAt`을 영구 보관하며 `deletedAt >= entry.updatedAt`이면 삭제 상태를 유지해 재동기화 시 부활하지 않는다.
4. **오프라인 지원**: 오프라인에서 추가·수정·삭제된 일정과 툼스톤은 로컬(`cyberrabbit_calendar_sync_v2_state` + IndexedDB)에 누적 보관되었다가 온라인 복구 시 자동 병합·업로드된다.
5. **무한 동기화 루프 방지**:
   - 원격 병합 결과를 로컬에 반영할 때는 로컬 변경 알림을 억제한다(`withoutDiarySyncNotification`).
   - 정규화 상태 체크섬(`checksum`)을 비교해 로컬과 동일하면 로컬 쓰기를 생략하고, 원격과 동일하면 Drive 업로드를 생략한다.
   - 동기화 실행 전 반드시 `isFeatureLinkAuthorized('diary')` 및 최신 레지스트리의 권한 회수 여부를 확인하여 해제 시 즉시 중단한다.

