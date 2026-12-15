# 사이버토끼 모니터 (`com.cyberrabbit.companion`)

사이버 토끼 OS(`Magic-Rabbit-dot`)의 중앙통제실 작업 현황, AI 직원 상태·사용량, 우체통을 외출 중에도 Tailscale 사설망으로 안전하게 확인하고 승인·수정 요청할 수 있는 경량 컴패니언 웹 화면입니다.

## 1. PC 서버 설정 (Tailscale)

1. 컴패니언 전용 토큰을 설정합니다.
   - **설치형 Windows 앱:** `%APPDATA%\MagicRabbitOS\companion.env` 파일을 만들고 아래 내용을 넣은 뒤 앱을 다시 실행합니다.
   - **개발 실행(`npm run start`):** 저장소의 `.env`에 넣습니다.
   ```env
   CYBERRABBIT_COMPANION_TOKEN=여기에_충분히_긴_무작위_토큰을_입력
   CYBERRABBIT_COMPANION_PORT=3001
   ```
2. 사이버 토끼 OS(데스크톱 앱 또는 `npm run start`)를 실행하면 기본 포트(`3000`)와 분리된 **컴패니언 전용 포트(`127.0.0.1:3001`)** 가 함께 열리며, 데스크톱 서버와 동일한 작업·우체통 상태를 공유합니다.
3. Tailscale Serve로 HTTPS 프록시를 연결합니다.
   ```powershell
   tailscale serve --bg 3001
   ```
4. 휴대폰에서 Tailscale을 켜고, 생성된 `https://<pc-name>.<tailnet>.ts.net` 주소를 브라우저로 엽니다.
5. **설정** 탭에 `CYBERRABBIT_COMPANION_TOKEN` 값을 입력해 저장합니다. 브라우저 메뉴의 **홈 화면에 추가**를 누르면 앱처럼 열 수 있습니다.

## 휴대폰 푸시 알림 (Happy)

데스크톱 앱이 실행 중인 PC에 Happy(`npm install -g happy`)가 설치되어 있고 휴대폰과 연결되어 있으면, 업무 시작 · 종료 · 질문 · 권한 요청 · 오류 때 Happy 앱으로 푸시 알림을 보냅니다. 업무 제목 앞 20자가 Happy의 푸시 서비스를 거칩니다. 끄려면 환경 변수 `CYBERRABBIT_HAPPY_PUSH=0` 을 설정합니다.

## 2. 빌드

저장소 루트의 `npm run build`가 웹 화면을 `dist/companion`에 만들고, Windows 설치 파일에 함께 포함됩니다.

`android/` 폴더의 APK 방식은 사용을 중단했습니다.
