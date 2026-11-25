# 공통 프로그램 연동 규격 문서 (CyberRabbitProgramLink V1)

- **규격 이름**: `CyberRabbitProgramLink`
- **버전**: `1.0.0` (`v1`)
- **적용 대상**: `CyberRabbit OS`, `다이어리 (Diary)`, `러비러비톡 (LoveyLoveyTalk)` 및 향후 확장 프로그램
- **제외 대상**: 라비 (AI 비서) — 본 V1 규격 및 구현 범위에서 제외

---

## 1. 설계 목적 및 기본 원칙

1. **비종속 대칭형 피어 구조 (Peer-to-Peer / Hub-Independent)**
   - 특정 프로그램(예: CyberRabbit OS)이 반드시 켜져 있어야 다른 프로그램(다이어리, 러비러비톡)을 사용할 수 있는 종속 구조를 배제합니다.
   - 모든 프로그램은 동일한 자격을 가진 독립 노드(`Peer`)로서 일회용 인증번호를 생성하거나 입력하여 연결을 요청·수락·거절·해제할 수 있습니다.
2. **단일 공통 규격**
   - 모든 프로그램은 본 문서에 정의된 동일한 데이터 봉투(Envelope), 인증 절차, 기능 식별자, 오류 코드, 중복 방지 규격을 사용합니다.
3. **네트워크 및 기기 독립성**
   - 동일 기기(탭/창/PWA/데스크톱 로컬) 내에서는 `BroadcastChannel` 및 로컬 스토리지 시그널링 버스를 통해 즉시 통신합니다.
   - 서로 다른 기기(PC, 태블릿, 모바일) 및 서로 다른 네트워크 간에는 HTTPS/WebSocket 기반 중계 엔드포인트(`/api/program-link/*` 또는 사용자 지정 릴레이 서버 URL)를 통해 동일한 규격으로 통신합니다.
4. **기능별 단일 대상 원칙**
   - 같은 종류의 프로그램(예: PC 다이어리, 모바일 다이어리)이 여러 기기에 설치·연결되어 있더라도, **각 연동 기능(`featureId`)별로는 반드시 1개의 대상 기기(연결)만 지정**할 수 있습니다.

---

## 2. 프로그램 식별자 및 기기 식별자

### 2.1 프로그램 식별자 (`ProgramId`)

| 프로그램 식별자 (`programId`) | 표시 이름 (`programName`) | 설명 |
| :--- | :--- | :--- |
| `cyber_rabbit_os` | `CyberRabbit OS` | 사이버 토끼 OS 메인 데스크톱/모바일 환경 |
| `diary` | `다이어리` | 일정·달력·기록 관리 독립 프로그램 |
| `lovey_talk` | `러비러비톡` | 메신저·대화 독립 프로그램 |

> 향후 신규 프로그램 추가 시 소문자 스네이크 케이스(`^[a-z0-9_]{2,32}$`) 식별자를 등록하여 기존 구조를 수정하지 않고 확장할 수 있습니다.

### 2.2 기기 식별자 (`DeviceEndpoint`)

각 프로그램 실행 인스턴스는 최초 실행 시 고유한 `deviceId`를 생성하여 영구 저장소에 보존합니다.

```json
{
  "programId": "cyber_rabbit_os",
  "programName": "CyberRabbit OS",
  "deviceId": "dev_cr_9f8a7b6c5d4e",
  "deviceName": "내 메인 PC",
  "platform": "web",
  "protocolVersion": "1.0.0",
  "supportedFeatures": [
    "app.launch",
    "diary.calendar.read"
  ]
}
```

- `platform`: `"windows"` | `"android"` | `"web"` | `"tablet"` | `"other"`
- `deviceName`: 사용자가 환경설정에서 식별 및 변경 가능한 기기 표시 이름

---

## 3. 일회용 인증번호(OTP) 및 세션 토큰 구조

### 3.1 일회용 인증번호 (`OneTimeAuthCode`)

- **형식**: 숫자 6자리 문자열(표시 및 입력 형식 예: `482910`, `048291` — 앞자리 `0` 포함 6자리 유지, 영문·특수문자·하이픈 미사용)
- **유효시간 (TTL)**: 기본 **300초 (5분)** (`expiresAt = issuedAt + 300000`)
- **재사용 금지 (Single-Use)**:
  - 상태 전이: `ACTIVE` -> `REQUESTED` (연결 요청 접수됨) -> `CONSUMED` (수락 또는 거절 완료) / `EXPIRED` (유효시간 만료)
  - 한 번 `REQUESTED` 또는 `CONSUMED` 상태가 된 인증번호로 재요청할 경우 `AUTH_CODE_ALREADY_USED` 오류를 반환하고 즉시 거부합니다.
  - 유효시간이 경과한 인증번호는 `AUTH_CODE_EXPIRED` 오류를 반환합니다.

```json
{
  "code": "482910",
  "formattedCode": "482910",
  "issuer": {
    "programId": "cyber_rabbit_os",
    "programName": "CyberRabbit OS",
    "deviceId": "dev_cr_9f8a7b6c",
    "deviceName": "메인 데스크톱",
    "platform": "web",
    "protocolVersion": "1.0.0"
  },
  "issuedAt": 1732492000000,
  "expiresAt": 1732492300000,
  "status": "ACTIVE"
}
```

### 3.2 연결 요청 및 수락/거절 절차 (Handshake)

1. **인증번호 생성 (`A` 프로그램)**:
   - `A`가 일회용 인증번호를 생성하고 로컬 버스 및 중계 엔드포인트에 등록합니다.
2. **인증번호 입력 및 연결 요청 (`B` 프로그램 -> `A` 프로그램)**:
   - `B`가 인증번호를 입력하고 `ConnectionRequest`를 전송합니다.
   - 인증번호의 유효시간과 미사용 여부를 즉시 검증합니다.
3. **연결 수락 또는 거절 (`A` 프로그램)**:
   - `A`의 화면에 요청 프로그램 이름(`B`), 기기 이름, 플랫폼 정보가 표시됩니다.
   - **수락 (`ACCEPTED`)**: 고유 `connectionId`(`sessionId`)와 256-bit 난수 기반 `sessionToken`이 발급되어 `A`와 `B` 양쪽에 전달됩니다.
   - **거절 (`REJECTED`)**: 인증번호는 즉시 폐기(`CONSUMED`)되며 `B`에게 `CONNECTION_REJECTED`가 전달됩니다.
4. **연결 정보 및 인증 토큰 분리 저장**:
   - **일반 연결 메타데이터** (`connectionId`, 상대 프로그램명, 상대 기기명, 연결 시각, 기능별 연결 대상 매핑):
     - `localStorage` (`omnis_program_link_registry_v1`) 및 `OmnisLoreDB.appData` (`program_link_registry_v1`)에 저장되어 앱 재시작/재부팅 후에도 유지되며 일반 백업과 호환됩니다.
   - **민감 인증 토큰** (`sessionToken`):
     - 백업 제외 키 규칙(`/token|secret|auth|oauth|session/i`)이 적용되는 전용 보안 키(`omnis_program_link_auth_tokens_v1`)에 분리 저장되어 외부 백업 JSON 파일에 평문 토큰이 유출되지 않도록 보호합니다.

---

## 4. 기능 식별자 (`FeatureId`) 및 권한 구분

| 기능 식별자 (`featureId`) | 표시 이름 | 대상 프로그램 | 민감 작업 승인 필요 (`requiresApproval`) | 설명 |
| :--- | :--- | :--- | :--- | :--- |
| `app.launch` | 프로그램 실행 요청 | 공통 (`diary`, `lovey_talk`, `cyber_rabbit_os`) | `false` | 지정된 대상 기기의 프로그램 실행 또는 포커스 전환 요청 |
| `diary.calendar.read` | 다이어리 달력 데이터 조회 | `diary` | `false` (읽기 전용) | 연결된 다이어리의 일정/달력 엔트리 목록을 읽기 전용으로 조회 |
| `diary.entry.write` | 다이어리 일정 추가/수정 | `diary` | `true` (사용자 확인 필수) | 향후 확장용 쓰기 작업 (수신 측 사용자 승인 필요) |
| `diary.entry.delete` | 다이어리 일정 삭제 | `diary` | `true` (사용자 확인 필수) | 향후 확장용 삭제 작업 (수신 측 사용자 승인 필요) |
| `lovey_talk.launch` | 러비러비톡 실행 요청 | `lovey_talk` | `false` | 연결된 러비러비톡 실행 요청 |
| `lovey_talk.status.read` | 러비러비톡 상태 확인 | `lovey_talk` | `false` | 연결된 러비러비톡 활성 상태 조회 |

### 기능별 단일 연결 대상 매핑 규칙

환경설정에서 관리하는 기능 슬롯(`FeatureTargetSlot`)은 다음과 같이 각 기능별로 **최대 1개의 `connectionId`**만 가리킵니다.

```json
{
  "featureTargets": {
    "diary.launch": "conn_diary_pc_01",
    "diary.calendar.read": "conn_diary_mobile_02",
    "lovey_talk.launch": null
  }
}
```

- 사용자가 `diary.calendar.read`의 연결 대상을 `conn_diary_pc_01`에서 `conn_diary_mobile_02`로 변경하면, 기존 매핑은 즉시 원자적으로 교체되며 이후 달력 조회 요청은 오직 `conn_diary_mobile_02`로만 전송됩니다.

---

## 5. 요청 및 응답 데이터 구조 (Request & Response Envelope)

### 5.1 기능 호출 요청 (`ProgramLinkRequestEnvelope`)

```json
{
  "protocol": "CyberRabbitProgramLink",
  "version": "1.0.0",
  "requestId": "req_1732492100000_a1b2c3d4",
  "idempotencyKey": "idem_diary.calendar.read_conn_01_1732492100000",
  "connectionId": "conn_diary_pc_01",
  "authToken": "tok_9f8e7d6c5b4a3f2e1d0c...",
  "timestamp": 1732492100000,
  "timeoutMs": 8000,
  "featureId": "diary.calendar.read",
  "requiresApproval": false,
  "source": {
    "programId": "cyber_rabbit_os",
    "programName": "CyberRabbit OS",
    "deviceId": "dev_cr_9f8a7b6c",
    "deviceName": "메인 데스크톱",
    "platform": "web"
  },
  "target": {
    "programId": "diary",
    "programName": "다이어리",
    "deviceId": "dev_diary_11223344",
    "deviceName": "갤럭시 탭 다이어리",
    "platform": "android"
  },
  "payload": {
    "IncludeAllSchedules": true
  }
}
```

### 5.2 기능 호출 응답 (`ProgramLinkResponseEnvelope`)

```json
{
  "protocol": "CyberRabbitProgramLink",
  "version": "1.0.0",
  "requestId": "req_1732492100000_a1b2c3d4",
  "idempotencyKey": "idem_diary.calendar.read_conn_01_1732492100000",
  "connectionId": "conn_diary_pc_01",
  "timestamp": 1732492100420,
  "status": "SUCCESS",
  "result": {
    "entries": [
      {
        "id": "entry_01",
        "title": "프로젝트 마감 일정",
        "date": "2026-11-25",
        "content": "V1 연동 테스트 및 검수",
        "importance": "high",
        "category": "개발",
        "updatedAt": 1732492000000
      }
    ],
    "exportedAt": 1732492100400
  },
  "error": null
}
```

### 5.3 프로그램 실행(`app.launch`) 응답 세부 상태

원격 또는 로컬 기기의 운영체제 정책에 따라 **'실행 요청 전달 완료'**와 **'실제 화면 실행 완료'**를 명확히 구분합니다.

```json
{
  "launchState": "LAUNCHED | REQUEST_DELIVERED | REMOTE_LAUNCH_RESTRICTED",
  "platform": "android | windows | web",
  "osPolicyNotice": "모바일 OS 백그라운드 실행 제한으로 인해 대상 기기에 실행 알림 요청만 전달되었습니다."
}
```

---

## 6. 연결 상태 확인 (Heartbeat & Status Check)

- **실제 연결 확인 원칙**: 단순 저장된 레코드 존재 여부만으로 '연결됨'으로 허위 표시하지 않습니다.
- 상태 확인(`checkConnectionStatus`) 시:
  1. 대상 피어로 `ping` 신호(로컬 `BroadcastChannel` 및 릴레이 `/api/program-link/heartbeat`)를 전송하고 최근 응답 시각(`lastSeenAt`)을 대조합니다.
  2. 최근 유효 응답(또는 즉시 `pong` 응답)이 확인된 경우에만 `CONNECTED` (`연결됨`)로 표시합니다.
  3. 피어가 응답하지 않거나 중계 서버에서 오프라인으로 확인되면 `OFFLINE` (`오프라인 / 응답 없음`), 토큰이 무효화되었거나 상대방이 연결을 해제한 경우 `DISCONNECTED` (`연결 해제됨`)로 정확히 표시합니다.

---

## 7. 표준 오류 코드 (`ProgramLinkErrorCode`)

| 오류 코드 | 설명 |
| :--- | :--- |
| `AUTH_CODE_INVALID` | 인증번호 형식이 올바르지 않거나 존재하지 않음 |
| `AUTH_CODE_EXPIRED` | 인증번호 유효시간(TTL)이 만료됨 |
| `AUTH_CODE_ALREADY_USED` | 이미 사용되었거나 폐기된 일회용 인증번호임 |
| `CONNECTION_REJECTED` | 상대 프로그램에서 연결 요청을 거절함 |
| `AUTH_INVALID_TOKEN` | 세션 토큰이 유효하지 않거나 만료/폐기됨 |
| `TARGET_NOT_CONFIGURED` | 해당 기능(`featureId`)에 지정된 연결 대상 기기가 없음 |
| `TARGET_NOT_CONNECTED` | 대상 기기가 현재 연결되어 있지 않거나 오프라인 상태임 |
| `TARGET_MISMATCH` | 요청의 대상 기기/프로그램 식별자가 수신 측과 일치하지 않음 |
| `FEATURE_NOT_SUPPORTED` | 대상 프로그램이 요청된 기능 식별자를 지원하지 않음 |
| `PERMISSION_DENIED` | 민감한 작업(수정/삭제 등)에 대한 사용자 승인이 거부됨 |
| `DUPLICATE_REQUEST` | 동일한 `requestId` 또는 `idempotencyKey`가 중복 수신되어 차단됨 |
| `REQUEST_TIMEOUT` | 지정된 제한시간(기본 8,000ms) 내에 대상 프로그램의 응답이 없음 |
| `REMOTE_LAUNCH_RESTRICTED` | 대상 운영체제(Android/iOS/브라우저) 보안 정책으로 백그라운드 강제 실행이 제한됨 |
| `VERSION_INCOMPATIBLE` | 호환되지 않는 프로토콜 메이저 버전 |
| `NETWORK_RELAY_UNAVAILABLE` | 중계 서버에 연결할 수 없음 |

---

## 8. 요청 제한시간(Timeout) 및 중복 요청 방지

1. **요청 제한시간 (Timeout)**
   - 일반 기능 호출 및 데이터 조회 요청: 기본 **8,000ms (8초)**
   - 일회용 인증번호 수락 대기 요청: 인증번호 남은 유효시간 또는 최대 **60,000ms (60초)**
   - 제한시간 초과 시 대기 중인 Promise를 즉시 정리하고 `REQUEST_TIMEOUT` 오류를 반환하여 무한 로딩을 방지합니다.
2. **중복 요청 방지 (Deduplication & Idempotency)**
   - 모든 요청은 고유한 `requestId` 및 작업 단위 `idempotencyKey`를 포함합니다.
   - 발신 측: 동일 `featureId` + `connectionId`에 대해 진행 중인 요청(`inFlightRequests`)이 있을 때 중복 클릭 시 기존 요청을 재사용하거나 `DUPLICATE_REQUEST`로 중복 발송을 차단합니다.
   - 수신 측 및 릴레이 서버: 최근 5분간 처리된 `idempotencyKey` 캐시를 유지하여 네트워크 재전송으로 인한 중복 실행을 방지합니다.

---

## 9. 연결 해제 처리 및 버전 호환 규칙

1. **연결 해제 (`Disconnect`)**
   - 어느 한쪽 프로그램에서 `[연결 해제]`를 실행하면:
     - 즉시 로컬 세션 토큰과 연결 레코드를 삭제하고, 해당 연결을 참조하던 모든 `featureTargets` 슬롯을 `null`로 초기화합니다.
     - 상대방 피어 및 릴레이 서버로 `disconnect` 통지를 전송하여 상대방의 세션 토큰도 즉시 무효화(`AUTH_INVALID_TOKEN`)합니다.
     - 해제 이후에는 이전 토큰으로 데이터 조회나 프로그램 실행 요청이 불가능합니다.
2. **버전 호환 규칙 (Semantic Versioning)**
   - `version` 필드는 `MAJOR.MINOR.PATCH` (`1.0.0`) 형식을 따릅니다.
   - `MAJOR` 버전(`1.x.x`)이 동일한 모든 프로그램은 하위 호환성을 유지하며, 알 수 없는 선택적 필드는 무시하고 표준 필드를 처리합니다.
   - `MAJOR` 버전이 다른 경우 `VERSION_INCOMPATIBLE` 오류와 함께 필요한 프로토콜 버전을 안내합니다.

---

## 10. 다이어리 및 러비러비톡 적용 방법 (외부 앱 연동 가이드)

다이어리 및 러비러비톡 프로젝트에서는 아래 두 가지 방법 중 하나로 본 V1 규격을 동일하게 적용할 수 있습니다.

1. **공통 모듈 복사 또는 패키지 공유**
   - `/src/utils/programLinkManager.ts` 모듈은 특정 UI 프레임워크나 CyberRabbit OS 내부 상태에 종속되지 않도록 `localProgramId` (`'diary'` 또는 `'lovey_talk'`), `localProgramName`, `onFeatureRequest` 핸들러를 주입받아 초기화할 수 있게 설계되어 있습니다.
   - 다이어리 앱에서 초기화 예시:
     ```ts
     const diaryLink = createProgramLinkManager({
       programId: 'diary',
       programName: '다이어리',
       supportedFeatures: ['app.launch', 'diary.calendar.read'],
       relayBaseUrl: 'https://<공통-릴레이-주소>/api/program-link',
       handlers: {
         'diary.calendar.read': async () => ({
           entries: getLocalDiaryEntries(),
           exportedAt: Date.now(),
         }),
         'app.launch': async () => ({
           launchState: 'LAUNCHED',
           platform: 'web',
         }),
       },
     });
     ```
2. **네트워크 중계(Relay) 구성 안내**
   - 동일 기기/브라우저 내에서는 별도 서버 없이 `BroadcastChannel`로 즉시 동작합니다.
   - 서로 다른 기기·네트워크 간 연동을 위해서는 두 프로그램이 접근 가능한 공통 HTTPS Relay 엔드포인트(`/api/program-link/*`) 주소를 환경설정의 **중계 서버 주소(Relay Endpoint)**에 지정하면 동일한 규격으로 즉시 통신합니다.
