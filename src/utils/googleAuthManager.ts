import {
  detectGoogleAuthDriver,
  extractFirebaseAuthErrorDetails,
  isValidGoogleOAuthClientId,
  logGoogleAuthDiagnostic,
  normalizeGoogleOAuthClientId,
  type GoogleAccountProfile,
  type GoogleAuthDiagnosticInfo,
  type GoogleAuthErrorCode,
  type GoogleAuthPlatformDriver,
  type GoogleAuthPlatformKind,
  type GoogleConnectionStatus,
  type GoogleDriveAccessInfo,
  type GoogleOAuthClientIdSource,
} from './googleAuthPlatform';

export type GoogleAuthBusyAction =
  | 'init'
  | 'signin'
  | 'verify-drive'
  | 'disconnect'
  | 'save-config'
  | null;

export interface GoogleAuthState {
  initialized: boolean;
  platform: GoogleAuthPlatformKind;
  clientConfigured: boolean;
  configuredClientId?: string;
  clientIdSource?: GoogleOAuthClientIdSource;
  configFilePath?: string;
  hasEnvClientIdOverride?: boolean;
  status: GoogleConnectionStatus;
  account: GoogleAccountProfile | null;
  driveAccess: GoogleDriveAccessInfo | null;
  needsReauth: boolean;
  isBusy: boolean;
  busyAction: GoogleAuthBusyAction;
  lastError: string | null;
  lastErrorCode: GoogleAuthErrorCode | null;
  returnFailed: boolean;
  lastNotice: string | null;
  setupGuideHint?: string;
  diagnosticInfo?: GoogleAuthDiagnosticInfo;
}

export interface GoogleAuthManagerOptions {
  driver?: GoogleAuthPlatformDriver;
}

export class GoogleAuthManager {
  private driver: GoogleAuthPlatformDriver;
  private listeners = new Set<(state: GoogleAuthState) => void>();
  private state: GoogleAuthState;
  private unsubscribeExternal: (() => void) | null = null;
  private disposed = false;
  private pendingRefresh: Promise<GoogleAuthState> | null = null;

  constructor(options: GoogleAuthManagerOptions = {}) {
    this.driver = options.driver ?? detectGoogleAuthDriver();
    this.state = {
      initialized: false,
      platform: this.driver.kind,
      clientConfigured: true,
      status: 'disconnected',
      account: null,
      driveAccess: null,
      needsReauth: false,
      isBusy: false,
      busyAction: null,
      lastError: null,
      lastErrorCode: null,
      returnFailed: false,
      lastNotice: null,
    };
  }

  getState(): GoogleAuthState {
    return this.state;
  }

  subscribe(listener: (state: GoogleAuthState) => void): () => void {
    this.listeners.add(listener);
    this.ensureExternalStateSubscribed();
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private ensureExternalStateSubscribed(): void {
    if (this.disposed || this.unsubscribeExternal || !this.driver.subscribeExternalState) {
      return;
    }
    this.unsubscribeExternal = this.driver.subscribeExternalState((snap) => {
      if (this.disposed || this.state.isBusy) return;
      const prevEmail = this.state.account?.email || '';
      const nextEmail = snap.account?.email || '';
      const sameAccount = Boolean(prevEmail && nextEmail && prevEmail === nextEmail);
      const preservedDriveAccess =
        snap.driveAccess ??
        (sameAccount && snap.status === 'connected' && !snap.needsReauth
          ? this.state.driveAccess
          : null);
      this.setState({
        initialized: true,
        platform: snap.platform,
        clientConfigured: snap.clientConfigured,
        configuredClientId: snap.configuredClientId ?? this.state.configuredClientId,
        clientIdSource: snap.clientIdSource ?? this.state.clientIdSource,
        configFilePath: snap.configFilePath ?? this.state.configFilePath,
        hasEnvClientIdOverride: snap.hasEnvClientIdOverride ?? false,
        status: snap.status,
        account: snap.account,
        driveAccess: preservedDriveAccess,
        needsReauth: snap.needsReauth,
        setupGuideHint: snap.setupGuideHint,
        diagnosticInfo: snap.diagnosticInfo,
        lastError: snap.lastError,
        lastErrorCode: snap.lastError ? this.state.lastErrorCode : null,
        returnFailed: false,
      });
    });
  }

  private setState(patch: Partial<GoogleAuthState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch (err) {
        console.warn('[GoogleAuth] Listener error:', err);
      }
    }
  }

  async initialize(options?: { verifyDrive?: boolean }): Promise<GoogleAuthState> {
    if (this.disposed) return this.state;
    this.ensureExternalStateSubscribed();
    return this.refreshStatus(options);
  }

  async refreshStatus(options?: { verifyDrive?: boolean }): Promise<GoogleAuthState> {
    if (this.disposed) return this.state;
    this.ensureExternalStateSubscribed();

    if (!options?.verifyDrive && this.pendingRefresh) {
      return this.pendingRefresh;
    }
    if (options?.verifyDrive && this.pendingRefresh) {
      await this.pendingRefresh.catch(() => {});
      if (this.disposed) return this.state;
    }

    const job = (async (): Promise<GoogleAuthState> => {
      this.setState({
        isBusy: true,
        busyAction: 'init',
      });

      try {
        const snap = await this.driver.getStatus(options);
        this.setState({
          initialized: true,
          platform: snap.platform,
          clientConfigured: snap.clientConfigured,
          configuredClientId: snap.configuredClientId,
          clientIdSource: snap.clientIdSource,
          configFilePath: snap.configFilePath,
          hasEnvClientIdOverride: Boolean(snap.hasEnvClientIdOverride),
          status: snap.status,
          account: snap.account,
          driveAccess: snap.driveAccess,
          needsReauth: snap.needsReauth,
          lastError: snap.lastError,
          lastErrorCode: snap.lastError ? this.state.lastErrorCode : null,
          returnFailed: false,
          setupGuideHint: snap.setupGuideHint,
          diagnosticInfo: snap.diagnosticInfo,
          isBusy: false,
          busyAction: null,
        });
      } catch (err: any) {
        this.setState({
          initialized: true,
          status: 'error',
          lastError: err?.message || 'Google 연결 상태를 불러오지 못했어요.',
          isBusy: false,
          busyAction: null,
        });
      }

      return this.state;
    })();

    this.pendingRefresh = job;
    try {
      return await job;
    } finally {
      if (this.pendingRefresh === job) {
        this.pendingRefresh = null;
      }
    }
  }

  async signIn(): Promise<boolean> {
    if (this.state.isBusy) return false;
    this.setState({
      isBusy: true,
      busyAction: 'signin',
      lastError: null,
      lastErrorCode: null,
      returnFailed: false,
      lastNotice: null,
      setupGuideHint: undefined,
      diagnosticInfo: undefined,
      status: this.state.account ? this.state.status : 'connecting',
    });

    try {
      const res = await this.driver.signIn();
      if (res.returnFailed || res.errorCode === 'APP_RETURN_FAILED') {
        this.setState({
          isBusy: false,
          busyAction: null,
          clientConfigured: res.clientConfigured,
          status: res.account ? (res.needsReauth ? 'reauth-required' : 'connected') : 'error',
          account: res.account,
          driveAccess: res.driveAccess,
          needsReauth: res.needsReauth,
          lastError:
            res.lastError ||
            'Google 인증 완료 후 앱으로 자동 복귀하지 못했어요. 다시 로그인 버튼을 눌러 시도해 주세요.',
          lastErrorCode: 'APP_RETURN_FAILED',
          returnFailed: true,
          lastNotice: null,
          setupGuideHint: res.setupGuideHint,
          diagnosticInfo: res.diagnosticInfo,
        });
        return false;
      }

      if (res.canceled) {
        logGoogleAuthDiagnostic({
          platform: this.driver.kind,
          stage: 'manager-signin',
          canceled: true,
          errorCode: res.rawErrorCode || res.errorCode || 'CANCELED',
          errorMessage: res.rawErrorMessage || res.lastError || 'Google 로그인이 취소되었어요.',
          mappedErrorCode: 'CANCELED',
          userMessage: res.lastError || 'Google 로그인이 취소되었어요.',
        });
        this.setState({
          isBusy: false,
          busyAction: null,
          clientConfigured: res.clientConfigured,
          status: res.account ? (res.needsReauth ? 'reauth-required' : 'connected') : 'disconnected',
          account: res.account,
          driveAccess: res.driveAccess,
          needsReauth: res.needsReauth,
          lastError: null,
          lastErrorCode: 'CANCELED',
          returnFailed: false,
          lastNotice: res.lastError || 'Google 로그인이 취소되었어요.',
          setupGuideHint: res.setupGuideHint,
          diagnosticInfo: res.diagnosticInfo,
        });
        return false;
      }

      if (!res.ok) {
        logGoogleAuthDiagnostic({
          platform: this.driver.kind,
          stage: 'manager-signin',
          canceled: false,
          errorCode: res.rawErrorCode || res.errorCode || 'AUTH_FAILED',
          errorMessage: res.rawErrorMessage || res.lastError || 'Google 계정을 연결하지 못했어요.',
          mappedErrorCode: res.errorCode ?? 'AUTH_FAILED',
          userMessage: res.lastError || 'Google 계정을 연결하지 못했어요.',
        });
        this.setState({
          isBusy: false,
          busyAction: null,
          clientConfigured: res.clientConfigured,
          status: res.status,
          account: res.account,
          driveAccess: res.driveAccess,
          needsReauth: res.needsReauth,
          lastError: res.lastError || 'Google 계정을 연결하지 못했어요.',
          lastErrorCode: res.errorCode ?? 'AUTH_FAILED',
          returnFailed: false,
          setupGuideHint: res.setupGuideHint,
          diagnosticInfo: res.diagnosticInfo,
        });
        return false;
      }

      this.setState({
        isBusy: false,
        busyAction: null,
        clientConfigured: res.clientConfigured,
        status: res.status,
        account: res.account,
        driveAccess: res.driveAccess,
        needsReauth: res.needsReauth,
        lastError: null,
        lastErrorCode: null,
        returnFailed: false,
        lastNotice: `Google 계정「${res.account?.email || res.account?.displayName || '연결됨'}」과 Drive 접근 권한을 확인했어요.`,
        setupGuideHint: res.setupGuideHint,
        diagnosticInfo: undefined,
      });
      return true;
    } catch (err: any) {
      const rawErr = extractFirebaseAuthErrorDetails(err);
      logGoogleAuthDiagnostic({
        platform: this.driver.kind,
        stage: 'manager-signin-exception',
        canceled:
          rawErr.errorCode === 'auth/popup-closed-by-user' ||
          rawErr.errorCode === 'auth/cancelled-popup-request' ||
          rawErr.errorCode === 'CANCELED',
        errorCode: rawErr.errorCode,
        errorMessage: rawErr.errorMessage,
        mappedErrorCode: 'AUTH_FAILED',
        userMessage: err?.message || 'Google 로그인 중 오류가 발생했어요.',
      });
      this.setState({
        isBusy: false,
        busyAction: null,
        status: this.state.account ? this.state.status : 'error',
        lastError: err?.message || 'Google 로그인 중 오류가 발생했어요.',
        lastErrorCode: 'AUTH_FAILED',
        returnFailed: false,
      });
      return false;
    }
  }

  async cancelSignIn(): Promise<void> {
    if (this.driver.cancelPendingSignIn) {
      await this.driver.cancelPendingSignIn().catch(() => {});
    }
  }

  async verifyDriveAccess(): Promise<boolean> {
    if (this.state.isBusy) return false;
    this.setState({
      isBusy: true,
      busyAction: 'verify-drive',
      lastError: null,
      lastErrorCode: null,
      returnFailed: false,
      lastNotice: null,
      setupGuideHint: undefined,
      diagnosticInfo: undefined,
    });

    try {
      const res = await this.driver.verifyDriveAccess();
      if (res.returnFailed || res.errorCode === 'APP_RETURN_FAILED') {
        this.setState({
          isBusy: false,
          busyAction: null,
          status: res.account ? 'reauth-required' : 'error',
          account: res.account,
          driveAccess: res.driveAccess,
          needsReauth: true,
          lastError:
            res.lastError ||
            'Drive 권한 승인 화면에서 앱으로 정상 복귀하지 못했어요. 다시 시도해 주세요.',
          lastErrorCode: 'APP_RETURN_FAILED',
          returnFailed: true,
          setupGuideHint: res.setupGuideHint,
          diagnosticInfo: res.diagnosticInfo,
        });
        return false;
      }

      if (res.canceled) {
        logGoogleAuthDiagnostic({
          platform: this.driver.kind,
          stage: 'manager-verify-drive',
          canceled: true,
          errorCode: res.rawErrorCode || res.errorCode || 'CANCELED',
          errorMessage: res.rawErrorMessage || res.lastError || 'Drive 권한 재확인이 취소되었어요.',
          mappedErrorCode: 'CANCELED',
          userMessage: res.lastError || 'Drive 권한 재확인이 취소되었어요.',
        });
        this.setState({
          isBusy: false,
          busyAction: null,
          status: res.account ? (res.needsReauth ? 'reauth-required' : 'connected') : 'disconnected',
          account: res.account,
          driveAccess: res.driveAccess,
          needsReauth: res.needsReauth,
          lastErrorCode: 'CANCELED',
          returnFailed: false,
          lastNotice: res.lastError || 'Drive 권한 재확인이 취소되었어요.',
          setupGuideHint: res.setupGuideHint,
          diagnosticInfo: res.diagnosticInfo,
        });
        return false;
      }

      if (!res.ok) {
        logGoogleAuthDiagnostic({
          platform: this.driver.kind,
          stage: 'manager-verify-drive',
          canceled: false,
          errorCode: res.rawErrorCode || res.errorCode || 'AUTH_FAILED',
          errorMessage: res.rawErrorMessage || res.lastError || 'Google Drive 접근 권한을 확인하지 못했어요.',
          mappedErrorCode: res.errorCode ?? 'AUTH_FAILED',
          userMessage: res.lastError || 'Google Drive 접근 권한을 확인하지 못했어요.',
        });
        this.setState({
          isBusy: false,
          busyAction: null,
          clientConfigured: res.clientConfigured,
          status: res.status,
          account: res.account,
          driveAccess: res.driveAccess,
          needsReauth: res.needsReauth,
          lastError: res.lastError || 'Google Drive 접근 권한을 확인하지 못했어요.',
          lastErrorCode: res.errorCode ?? 'AUTH_FAILED',
          returnFailed: false,
          setupGuideHint: res.setupGuideHint,
          diagnosticInfo: res.diagnosticInfo,
        });
        return false;
      }

      this.setState({
        isBusy: false,
        busyAction: null,
        clientConfigured: res.clientConfigured,
        status: res.status,
        account: res.account,
        driveAccess: res.driveAccess,
        needsReauth: false,
        lastError: null,
        lastErrorCode: null,
        returnFailed: false,
        lastNotice: 'Google Drive API 접근 권한이 정상 확인되었어요.',
        setupGuideHint: res.setupGuideHint,
        diagnosticInfo: undefined,
      });
      return true;
    } catch (err: any) {
      const rawErr = extractFirebaseAuthErrorDetails(err);
      logGoogleAuthDiagnostic({
        platform: this.driver.kind,
        stage: 'manager-verify-drive-exception',
        canceled:
          rawErr.errorCode === 'auth/popup-closed-by-user' ||
          rawErr.errorCode === 'auth/cancelled-popup-request' ||
          rawErr.errorCode === 'CANCELED',
        errorCode: rawErr.errorCode,
        errorMessage: rawErr.errorMessage,
        mappedErrorCode: 'AUTH_FAILED',
        userMessage: err?.message || 'Google Drive 권한 확인 중 오류가 발생했어요.',
      });
      this.setState({
        isBusy: false,
        busyAction: null,
        status: this.state.account ? 'reauth-required' : 'error',
        lastError: err?.message || 'Google Drive 권한 확인 중 오류가 발생했어요.',
        lastErrorCode: 'AUTH_FAILED',
        returnFailed: false,
      });
      return false;
    }
  }

  async disconnect(): Promise<boolean> {
    if (this.state.isBusy) return false;
    this.setState({
      isBusy: true,
      busyAction: 'disconnect',
      lastError: null,
      lastErrorCode: null,
      returnFailed: false,
      lastNotice: null,
    });

    try {
      const res = await this.driver.disconnect();
      this.setState({
        isBusy: false,
        busyAction: null,
        clientConfigured: res.clientConfigured,
        configuredClientId: res.configuredClientId ?? this.state.configuredClientId,
        clientIdSource: res.clientIdSource ?? this.state.clientIdSource,
        configFilePath: res.configFilePath ?? this.state.configFilePath,
        hasEnvClientIdOverride: Boolean(res.hasEnvClientIdOverride),
        status: res.clientConfigured ? 'disconnected' : 'not-configured',
        account: null,
        driveAccess: null,
        needsReauth: false,
        lastError: null,
        lastErrorCode: null,
        returnFailed: false,
        lastNotice: 'Google 계정 연결을 해제했어요. 기기 내 백업 데이터는 그대로 유지됩니다.',
        setupGuideHint: res.setupGuideHint,
        diagnosticInfo: undefined,
      });
      return true;
    } catch (err: any) {
      this.setState({
        isBusy: false,
        busyAction: null,
        lastError: err?.message || 'Google 연결 해제 중 오류가 발생했어요.',
        lastErrorCode: 'AUTH_FAILED',
        returnFailed: false,
      });
      return false;
    }
  }

  async saveDesktopClientId(rawClientId: string): Promise<boolean> {
    if (this.state.isBusy) return false;
    const trimmed = String(rawClientId || '').trim();
    if (/^GOCSPX-/i.test(trimmed)) {
      this.setState({
        lastError:
          '클라이언트 보안 비밀번호(Client Secret)가 아니라 Google OAuth 클라이언트 ID(*.apps.googleusercontent.com)를 입력해 주세요.',
        lastErrorCode: 'AUTH_FAILED',
        lastNotice: null,
      });
      return false;
    }
    const normalized = normalizeGoogleOAuthClientId(trimmed);
    if (!normalized || !isValidGoogleOAuthClientId(normalized)) {
      this.setState({
        lastError:
          '올바른 Google OAuth 클라이언트 ID 형식이 아니에요. (예: 1234567890-xxxx.apps.googleusercontent.com)',
        lastErrorCode: 'AUTH_FAILED',
        lastNotice: null,
      });
      return false;
    }
    if (!this.driver.saveDesktopClientId) {
      this.setState({
        lastError: '현재 실행 환경에서는 데스크톱 OAuth 클라이언트 ID 직접 설정을 지원하지 않아요.',
        lastErrorCode: 'AUTH_FAILED',
        lastNotice: null,
      });
      return false;
    }

    this.setState({
      isBusy: true,
      busyAction: 'save-config',
      lastError: null,
      lastErrorCode: null,
      lastNotice: null,
    });

    try {
      const res = await this.driver.saveDesktopClientId(normalized);
      if (!res.ok) {
        this.setState({
          isBusy: false,
          busyAction: null,
          clientConfigured: res.clientConfigured,
          configuredClientId: res.configuredClientId,
          clientIdSource: res.clientIdSource,
          configFilePath: res.configFilePath,
          hasEnvClientIdOverride: Boolean(res.hasEnvClientIdOverride),
          status: res.status,
          account: res.account,
          driveAccess: res.driveAccess,
          needsReauth: res.needsReauth,
          setupGuideHint: res.setupGuideHint,
          lastError: res.lastError || 'OAuth 클라이언트 ID를 저장하지 못했어요.',
          lastErrorCode: res.errorCode ?? 'AUTH_FAILED',
        });
        return false;
      }

      this.setState({
        initialized: true,
        isBusy: false,
        busyAction: null,
        clientConfigured: res.clientConfigured,
        configuredClientId: res.configuredClientId,
        clientIdSource: res.clientIdSource,
        configFilePath: res.configFilePath,
        hasEnvClientIdOverride: Boolean(res.hasEnvClientIdOverride),
        status: res.status,
        account: res.account,
        driveAccess: res.driveAccess,
        needsReauth: res.needsReauth,
        setupGuideHint: res.setupGuideHint,
        lastError: null,
        lastErrorCode: null,
        lastNotice: res.hasEnvClientIdOverride
          ? 'OAuth 클라이언트 ID를 저장했어요. (현재 시스템 환경 변수 GOOGLE_DESKTOP_OAUTH_CLIENT_ID가 우선 적용 중입니다.)'
          : 'Google 데스크톱 OAuth 클라이언트 ID를 저장했어요. 이제 Google 로그인을 시작할 수 있어요.',
      });
      return true;
    } catch (err: any) {
      this.setState({
        isBusy: false,
        busyAction: null,
        lastError: err?.message || 'OAuth 클라이언트 ID 저장 중 오류가 발생했어요.',
        lastErrorCode: 'AUTH_FAILED',
      });
      return false;
    }
  }

  async clearDesktopClientId(): Promise<boolean> {
    if (this.state.isBusy) return false;
    if (!this.driver.clearDesktopClientId) {
      this.setState({
        lastError: '현재 실행 환경에서는 저장된 OAuth 클라이언트 ID 초기화를 지원하지 않아요.',
        lastErrorCode: 'AUTH_FAILED',
        lastNotice: null,
      });
      return false;
    }

    this.setState({
      isBusy: true,
      busyAction: 'save-config',
      lastError: null,
      lastErrorCode: null,
      lastNotice: null,
    });

    try {
      const res = await this.driver.clearDesktopClientId();
      this.setState({
        initialized: true,
        isBusy: false,
        busyAction: null,
        clientConfigured: res.clientConfigured,
        configuredClientId: res.configuredClientId,
        clientIdSource: res.clientIdSource,
        configFilePath: res.configFilePath,
        hasEnvClientIdOverride: Boolean(res.hasEnvClientIdOverride),
        status: res.status,
        account: res.account,
        driveAccess: res.driveAccess,
        needsReauth: res.needsReauth,
        setupGuideHint: res.setupGuideHint,
        lastError: res.ok ? null : res.lastError,
        lastErrorCode: res.ok ? null : (res.errorCode ?? 'AUTH_FAILED'),
        lastNotice: res.ok
          ? res.clientConfigured
            ? '사용자 지정 OAuth 클라이언트 ID를 초기화했어요. (환경 변수 또는 기본 설정이 유지됩니다.)'
            : '저장된 OAuth 클라이언트 ID를 초기화했어요.'
          : null,
      });
      return Boolean(res.ok);
    } catch (err: any) {
      this.setState({
        isBusy: false,
        busyAction: null,
        lastError: err?.message || 'OAuth 클라이언트 ID 초기화 중 오류가 발생했어요.',
        lastErrorCode: 'AUTH_FAILED',
      });
      return false;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribeExternal?.();
    this.unsubscribeExternal = null;
  }
}

let singletonGoogleAuthManager: GoogleAuthManager | null = null;

export function getGoogleAuthManager(): GoogleAuthManager {
  if (!singletonGoogleAuthManager) {
    singletonGoogleAuthManager = new GoogleAuthManager();
  }
  return singletonGoogleAuthManager;
}
