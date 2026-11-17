# 사이버토끼OS Android

Android 7 이상에서 설치하는 개인용 APK입니다. React 화면과 자료 보관 기능은 앱에 포함되므로 PC 서버 없이 실행됩니다. AI와 구글 드라이브는 인터넷 연결이 필요합니다.

- PC의 백업 JSON을 Android에서 가져오거나 구글 드라이브로 옮길 수 있습니다.
- 저장 폴더 연결은 Android의 폴더 선택 창에서 사용자가 허용한 폴더만 사용합니다.
- Google 로그인은 일반 브라우저의 임시 localhost 페이지에서 진행됩니다. 기존 Firebase 프로젝트의 localhost 허용 설정을 사용합니다. 로그인용 토큰은 종료 후 보관하지 않습니다.
- Gemini API 키는 앱의 기존 설정 화면에서 입력합니다. Android의 앱별 저장소에 보관되며 APK에 포함하지 않습니다.
- 기존 APK 위에 새 APK를 설치하면 앱의 저장 자료를 유지할 수 있습니다. 같은 서명이 필요하므로 비공개 저장소의 **android-signing-key 초안 릴리스와 그 첨부 파일은 삭제하거나 공유하지 마세요.** 앱을 제거하면 Android가 앱 내부 자료를 삭제하므로 먼저 백업하세요.

`npm ci`, `npm run android:prepare` 후 JDK 21, Android SDK 36, Gradle 8.14.3으로 `gradle -p android :app:assembleDebug`를 실행할 수 있습니다. 커밋된 Android 프로젝트에는 개인 키가 없습니다. Actions는 비공개 초안 첨부 파일로 보관한 전용 서명을 사용합니다.

GitHub의 Android APK release 워크플로는 Android 에뮬레이터에서 앱 로딩·재실행 자료 유지·백업 교체·로그인 전달 경로를 확인한 뒤 APK를 릴리스에 올립니다. Google의 실제 계정 로그인은 설치 후 기기에서 확인합니다. Android 릴리스는 PC의 최신 업데이트 릴리스 지정을 바꾸지 않습니다.
