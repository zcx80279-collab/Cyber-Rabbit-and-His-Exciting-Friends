# Cyber Rabbit and His Exciting Friends

사이버 토끼 OS를 중심으로 기록, 창작, AI 작업을 한 흐름에서 다루는 프로젝트입니다. 프로그램마다 독립된 목적과 저장 공간을 유지하면서, 필요한 자료와 작업만 안전하게 연결하는 방향으로 만들고 있습니다.

## 프로그램

| 프로그램 | 역할과 현재 범위 |
| --- | --- |
| **CyberRabbit OS** | Windows 중심의 개인 작업 환경입니다. 파일·자료 관리, 창작 도구, 프로그램 실행기, 스트리밍 뷰어, 스트림덱, 일정·Notion 연동 및 AI 중앙통제실을 통해 작업과 창작을 한곳에서 관리하는 것을 목표로 합니다. Android 빌드도 별도로 관리합니다. |
| **Cyber Rabbit Mobile** | Android용 개인 생활·기록 앱입니다. 사이버 토끼의 방을 중심으로 기존 다이어리 기능을 통합하는 방향으로 개발하고 있으며, 달력·메모·일기·독서 기록·타로와 캐릭터 요소를 다룹니다. PC 작업 예약 및 외부 서비스 연동도 개발 방향에 포함되지만, 메일·캘린더·Notion 외부 연동은 아직 APK에서 지원하지 않습니다. |
| **Cyber Rabbit Notes** | Android 태블릿 중심의 학습용 필기앱입니다. PDF 및 하이퍼링크, 펜·형광펜·지우개·올가미, 스티커, 손글씨 교정, 일반 화면 분할 및 같은 노트의 독립 페이지 분할 기능을 개발하고 있습니다. 기본 기능과 가능한 AI 처리는 로컬에서 제공하고, 선택적 API 연동으로 음성 질문, 현재 페이지·선택 영역 분석, 설명 및 퀴즈 생성 등을 지원하는 학습 비서를 구현할 계획입니다. AI 기능의 APK 지원 여부는 별도 검증이 필요하며, 외부 API 이용 시 사용자에게 비용이 발생할 수 있습니다. |
| **러비러비톡·라비** | OS와의 연결을 염두에 둔 별도 프로그램입니다. 공통 데이터 형식과 실제 연동 범위는 단계적으로 정하며, 이 README가 출시나 기능 완성을 뜻하지는 않습니다. |

## 방향

- 각 프로그램의 고유한 역할을 유지하고, OS는 프로그램 사이를 오가는 허브가 되도록 합니다.
- 사용자 기록과 창작 자료의 보존, 백업·복원, 충돌 확인을 연결 기능보다 우선합니다.
- AI 작업은 사용자가 지시하고 진행 상황을 확인할 수 있게 만듭니다.
- Windows·Android 빌드는 먼저 검증하고, 배포는 명시적으로 실행합니다.

## 이 브랜치의 역할

`main`은 CyberRabbit OS의 공개 빌드·릴리스 자동화를 관리합니다. 릴리스 워크플로는 필요한 비공개 원본을 GitHub 실행 환경에 임시로 가져오며, 그 원본을 이 브랜치에 커밋하거나 빌드 아티팩트로 공개하지 않습니다. 기본 실행은 검증만 수행하고, 배포는 워크플로에서 명시적으로 요청해야 합니다.

사이버 토끼 OS의 통합 작업 내용은 현재 기본 브랜치인 `integration/ai-manager`에서 볼 수 있습니다.

## CyberRabbit OS 빌드

- Android 앱 ID: `com.cyberrabbit.os`
- Windows 앱 ID: `com.chacha.magicrabbit`
- 릴리스 태그: `cyberrabbit-os/android/vX.Y.Z`, `cyberrabbit-os/windows/vX.Y.Z`
- 업데이트 피드: `update-feeds` 브랜치
- 릴리스 환경: `cyberrabbit-os-release`

[CyberRabbit OS 빌드 운영 안내](docs/CYBERRABBIT_OS_BUILD.md)

## Cyber Rabbit Mobile 빌드

- Android 앱 ID: `com.cyberrabbit.mobile`
- 릴리스 태그: `cyberrabbit-mobile/android/vX.Y.Z`
- 릴리스 환경과 서명 키: CyberRabbit OS와 동일 (`cyberrabbit-os-release`)
- 원본: 비공개 저장소이며 빌드할 때만 가져옵니다.
- 실행: Actions → **Cyber Rabbit Mobile Android** → Run workflow. `publish`를 켜야 Releases에 APK가 올라갑니다.

## Cyber Rabbit Notes 빌드

- Android 앱 ID: `io.github.zcx80279collab.cyberrabbitnotes`
- 릴리스 태그: `cyberrabbit-notes/android/vX.Y.Z`
- 릴리스 환경과 서명 키: CyberRabbit OS와 동일 (`cyberrabbit-os-release`)
- 원본: 비공개 저장소이며 빌드할 때만 가져옵니다.
- 실행: Actions → **Cyber Rabbit Notes Android** → Run workflow. `publish`를 켜야 Releases에 APK가 올라갑니다.
