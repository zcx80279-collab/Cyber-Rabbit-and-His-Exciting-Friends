# 사이버토끼 모니터 (`com.cyberrabbit.companion`)

사이버 토끼 OS(`Magic-Rabbit-dot`)의 중앙통제실 작업 현황, AI 직원 상태·사용량, 우체통을 외출 중에도 Tailscale 사설망으로 안전하게 확인하고 승인·수정 요청할 수 있는 경량 Android 컴패니언 앱입니다.

## 1. PC 서버 설정 (Tailscale)

1. `Magic-Rabbit-dot/.env`에 컴패니언 전용 토큰과 포트를 설정합니다.
   ```env
   CYBERRABBIT_COMPANION_TOKEN=여기에_충분히_긴_무작위_토큰을_입력
   CYBERRABBIT_COMPANION_PORT=3001
   ```
2. 사이버 토끼 OS(데스크톱 앱 또는 `npm run start`)를 실행하면 기본 포트(`3000`)와 분리된 **컴패니언 전용 포트(`127.0.0.1:3001`)** 가 함께 열리며, 데스크톱 서버와 동일한 작업·우체통 상태를 공유합니다.
3. Tailscale Serve로 HTTPS 프록시를 연결합니다.
   ```powershell
   tailscale serve --bg 3001
   ```
4. 생성된 `https://<pc-name>.<tailnet>.ts.net` 주소와 `CYBERRABBIT_COMPANION_TOKEN`을 앱의 **설정** 탭에 입력합니다.

## 2. Android APK 빌드 방법

> 본 앱은 `com.cyberrabbit.companion` 패키지 ID를 사용하므로 기존 `Cyber Rabbit OS` (`com.cyberrabbit.os`) 및 다이어리 앱과 독립적으로 설치됩니다.

1. 웹 번들 빌드 및 Android 프로젝트 동기화:
   ```powershell
   npm --prefix companion-app run cap:sync
   ```
2. Android SDK + JDK 17+가 설치된 환경(또는 Android Studio에서 `companion-app/android` 폴더 열기)에서 APK 생성:
   ```powershell
   cd companion-app\android
   .\gradlew.bat assembleDebug
   ```
   생성된 APK 위치: `companion-app/android/app/build/outputs/apk/debug/app-debug.apk`
