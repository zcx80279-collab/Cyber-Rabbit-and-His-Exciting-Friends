import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeGoogleOAuthRedirectAndWebView,
  probeFirebaseAuthHandlerReachability,
  type CapacitorWebViewAuthConfig,
  type GoogleAuthMode,
} from '../src/utils/googleIdentity.ts';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv: readonly string[]): {
  registeredRedirectUris: string[];
  probe: boolean;
  json: boolean;
  mode: GoogleAuthMode;
} {
  const registeredRedirectUris: string[] = [];
  let probe = false;
  let json = false;
  let mode: GoogleAuthMode = 'android-native';

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--probe') {
      probe = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg.startsWith('--registered=')) {
      const value = arg.slice('--registered='.length);
      for (const item of value.split(',')) {
        const trimmed = item.trim();
        if (trimmed) registeredRedirectUris.push(trimmed);
      }
    } else if (arg === '--registered' && i + 1 < argv.length) {
      i += 1;
      for (const item of argv[i].split(',')) {
        const trimmed = item.trim();
        if (trimmed) registeredRedirectUris.push(trimmed);
      }
    } else if (arg.startsWith('--mode=')) {
      const rawMode = arg.slice('--mode='.length).trim() as GoogleAuthMode;
      if (
        rawMode === 'popup' ||
        rawMode === 'redirect' ||
        rawMode === 'android-native' ||
        rawMode === 'desktop-bridge'
      ) {
        mode = rawMode;
      }
    }
  }

  return { registeredRedirectUris, probe, json, mode };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const capRaw = await fs.readFile(path.join(rootDir, 'capacitor.config.json'), 'utf8');
  const capacitorConfig = JSON.parse(capRaw) as CapacitorWebViewAuthConfig;

  const analysis = analyzeGoogleOAuthRedirectAndWebView({
    registeredRedirectUris:
      args.registeredRedirectUris.length > 0 ? args.registeredRedirectUris : undefined,
    capacitorConfig,
    mode: args.mode,
  });

  const probeResult = args.probe
    ? await probeFirebaseAuthHandlerReachability(analysis.expectedRedirectUri)
    : null;

  if (args.json) {
    console.log(JSON.stringify({ analysis, probe: probeResult }, null, 2));
  } else {
    console.log('=== Cyber Rabbit OS Google OAuth 리디렉션 URI & Android WebView 분석 ===');
    console.log(`- OAuth Web Client ID : ${analysis.oauthClientId ?? '(없음)'}`);
    console.log(`- Firebase authDomain : ${analysis.configuredAuthDomain ?? '(없음)'}`);
    console.log(`- Runtime authDomain  : ${analysis.runtimeAuthDomain ?? '(없음)'} (일치: ${analysis.authDomainMatches})`);
    console.log(`- Expected Redirect URI: ${analysis.expectedRedirectUri ?? '(없음)'}`);
    console.log(`- Redirect URI 형식    : ${analysis.redirectUriFormatValid ? '유효(HTTPS /__/auth/handler)' : '유효하지 않음'}`);
    console.log(`- 분석 대상 Auth Mode  : ${analysis.runtimeMode} (웹 리디렉션 URI 사용: ${analysis.usesWebRedirectUriInCurrentMode ? '예' : '아니오 - 네이티브 Credential Manager 사용'})`);
    console.log('');
    console.log('[1] Google Cloud Console "승인된 리디렉션 URI" 대조');
    if (!analysis.gcpRegisteredUrisProvided) {
      console.log('  * 콘솔 등록 목록 미입력: 아래 URI가 GCP Console OAuth 2.0 클라이언트 ID에 정확히 등록되어 있는지 확인하세요.');
      console.log(`    필수 URI: ${analysis.expectedRedirectUri}`);
      console.log('    실행 예시: npm run auth:analyze -- --registered="https://gen-lang-client-0476966009.firebaseapp.com/__/auth/handler"');
    } else {
      console.log(`  * 정확히 일치 여부: ${analysis.exactRedirectUriMatch ? '일치(PASS)' : '불일치(FAIL)'}`);
      for (const item of analysis.uriComparisons) {
        console.log(
          `    - ${item.registeredUri} -> ${item.exactMatch ? 'MATCH' : `MISMATCH (${item.diffReasons.join(', ')})`}`
        );
      }
    }
    console.log('');
    console.log('[2] Android WebView 내부 브라우저 도메인 인지 여부');
    console.log(`  * WebView Origin       : ${analysis.webViewRecognition.webviewOrigin ?? '(미확인)'}`);
    console.log(`  * HTTP/HTTPS Origin    : ${analysis.webViewRecognition.isHttpOrHttpsOrigin ? '예' : '아니오'}`);
    console.log(`  * Redirect Domain 허용 : ${analysis.webViewRecognition.redirectDomainInAllowNavigation ? '예' : '아니오'} (${analysis.webViewRecognition.redirectDomain ?? '없음'})`);
    console.log(`  * 누락 Google 도메인   : ${analysis.webViewRecognition.requiredGoogleDomainsMissing.length === 0 ? '없음' : analysis.webViewRecognition.requiredGoogleDomainsMissing.join(', ')}`);
    console.log(`  * UA "; wv)" 제거 여부 : ${analysis.webViewRecognition.userAgentStripsWvToken ? '예' : '아니오'}`);
    console.log(`  * WebView 종합 판정    : ${analysis.webViewRecognition.isRecognizableInAndroidWebView ? '인지 가능(PASS)' : '차단/인지 불가 위험(FAIL)'}`);
    for (const reason of analysis.webViewRecognition.reasons) {
      console.log(`    - ${reason}`);
    }

    if (probeResult) {
      console.log('');
      console.log('[3] Firebase Auth Handler HTTPS 도달 가능성 확인 (--probe)');
      console.log(`  * URL        : ${probeResult.url}`);
      console.log(`  * Reachable  : ${probeResult.reachable} (HTTP ${probeResult.status ?? 'N/A'})`);
      console.log(`  * ContentType: ${probeResult.contentType ?? 'N/A'}`);
      if (probeResult.error) {
        console.log(`  * Error      : ${probeResult.error}`);
      }
    }

    if (analysis.warnings.length > 0) {
      console.log('');
      console.log('[참고/경고]');
      for (const warning of analysis.warnings) {
        console.log(`  - ${warning}`);
      }
    }
    if (analysis.errors.length > 0) {
      console.log('');
      console.log('[오류]');
      for (const err of analysis.errors) {
        console.log(`  - ${err}`);
      }
    }
  }

  if (analysis.errors.length > 0) {
    process.exitCode = 1;
  }
}

void main();
