import crypto from 'crypto';
import type { Express, Request, Response, NextFunction } from 'express';

export const PROGRAM_LINK_PROTOCOL_NAME = 'CyberRabbitProgramLink';
export const PROGRAM_LINK_PROTOCOL_VERSION = '1.0.0';

export type ProgramLinkId = 'cyber_rabbit_os' | 'diary' | 'lovey_talk' | (string & {});

export type ProgramLinkErrorCode =
  | 'AUTH_CODE_INVALID'
  | 'AUTH_CODE_EXPIRED'
  | 'AUTH_CODE_ALREADY_USED'
  | 'CONNECTION_REJECTED'
  | 'AUTH_INVALID_TOKEN'
  | 'TARGET_NOT_CONFIGURED'
  | 'TARGET_NOT_CONNECTED'
  | 'TARGET_MISMATCH'
  | 'FEATURE_NOT_SUPPORTED'
  | 'PERMISSION_DENIED'
  | 'DUPLICATE_REQUEST'
  | 'REQUEST_TIMEOUT'
  | 'REMOTE_LAUNCH_RESTRICTED'
  | 'VERSION_INCOMPATIBLE'
  | 'NETWORK_RELAY_UNAVAILABLE';

export interface RelayPeerEndpoint {
  programId: ProgramLinkId;
  programName: string;
  deviceId: string;
  deviceName: string;
  platform: string;
  protocolVersion: string;
  supportedFeatures?: string[];
}

export interface RelayOtpRecord {
  code: string;
  formattedCode: string;
  issuer: RelayPeerEndpoint;
  issuedAt: number;
  expiresAt: number;
  status: 'ACTIVE' | 'REQUESTED' | 'CONSUMED' | 'EXPIRED';
  requestId?: string;
}

export interface RelayPairingRequest {
  requestId: string;
  code: string;
  issuer: RelayPeerEndpoint;
  requester: RelayPeerEndpoint;
  createdAt: number;
  expiresAt: number;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED';
  connectionId?: string;
  authToken?: string;
}

export interface RelayActiveSession {
  connectionId: string;
  authToken: string;
  peerA: RelayPeerEndpoint;
  peerB: RelayPeerEndpoint;
  createdAt: number;
  active: boolean;
  disconnectedAt?: number;
  disconnectedByDeviceId?: string;
}

export interface RelayCommandEnvelope {
  protocol: string;
  version: string;
  requestId: string;
  idempotencyKey: string;
  connectionId: string;
  authToken: string;
  timestamp: number;
  timeoutMs: number;
  featureId: string;
  requiresApproval?: boolean;
  source: RelayPeerEndpoint;
  target: RelayPeerEndpoint;
  payload?: Record<string, unknown>;
}

export interface RelayResponseEnvelope {
  protocol: string;
  version: string;
  requestId: string;
  idempotencyKey: string;
  connectionId: string;
  timestamp: number;
  status: 'SUCCESS' | 'ERROR';
  result?: unknown;
  error?: {
    code: ProgramLinkErrorCode;
    message: string;
  } | null;
}

export const OTP_CODE_REGEX = /^\d{6}$/;

export function normalizeOtpCode(raw: string): string {
  return String(raw ?? '').trim();
}

export function isCompatibleProtocolVersion(version: string): boolean {
  const major = String(version || '').trim().split('.')[0];
  return major === '1';
}

export class ProgramLinkRelayHub {
  private otps = new Map<string, RelayOtpRecord>();
  private pairingRequests = new Map<string, RelayPairingRequest>();
  private sessions = new Map<string, RelayActiveSession>();
  private presenceByDevice = new Map<string, { lastSeenAt: number; endpoint: RelayPeerEndpoint }>();
  private inboxByDevice = new Map<string, RelayCommandEnvelope[]>();
  private responsesByRequestId = new Map<string, RelayResponseEnvelope>();
  private processedIdempotencyKeys = new Map<string, { timestamp: number; requestId: string }>();

  private nowFn: () => number;

  constructor(nowFn: () => number = () => Date.now()) {
    this.nowFn = nowFn;
  }

  private touchPresence(endpoint: RelayPeerEndpoint | undefined): void {
    if (!endpoint?.deviceId) return;
    this.presenceByDevice.set(endpoint.deviceId, {
      lastSeenAt: this.nowFn(),
      endpoint,
    });
  }

  private pruneExpired(): void {
    const now = this.nowFn();
    for (const [, otp] of this.otps) {
      if (otp.status === 'ACTIVE' && now > otp.expiresAt) {
        otp.status = 'EXPIRED';
      }
    }
    for (const [, req] of this.pairingRequests) {
      if (req.status === 'PENDING' && now > req.expiresAt) {
        req.status = 'EXPIRED';
      }
    }
    for (const [key, entry] of this.processedIdempotencyKeys) {
      if (now - entry.timestamp > 5 * 60 * 1000) {
        this.processedIdempotencyKeys.delete(key);
      }
    }
  }

  registerOtp(params: {
    code: string;
    formattedCode?: string;
    issuer: RelayPeerEndpoint;
    issuedAt?: number;
    expiresAt: number;
  }): RelayOtpRecord {
    this.pruneExpired();
    const normalized = normalizeOtpCode(params.code);
    if (!OTP_CODE_REGEX.test(normalized)) {
      throw { code: 'AUTH_CODE_INVALID' as ProgramLinkErrorCode, message: '인증번호는 숫자 6자리여야 합니다.' };
    }
    if (!isCompatibleProtocolVersion(params.issuer?.protocolVersion || '1.0.0')) {
      throw { code: 'VERSION_INCOMPATIBLE' as ProgramLinkErrorCode, message: '호환되지 않는 프로토콜 버전입니다.' };
    }
    this.touchPresence(params.issuer);
    const record: RelayOtpRecord = {
      code: normalized,
      formattedCode: normalized,
      issuer: params.issuer,
      issuedAt: params.issuedAt ?? this.nowFn(),
      expiresAt: params.expiresAt,
      status: 'ACTIVE',
    };
    this.otps.set(normalized, record);
    return record;
  }

  requestConnection(params: {
    code: string;
    requester: RelayPeerEndpoint;
    requestId?: string;
  }): RelayPairingRequest {
    this.pruneExpired();
    const normalized = normalizeOtpCode(params.code);
    if (!OTP_CODE_REGEX.test(normalized)) {
      throw { code: 'AUTH_CODE_INVALID' as ProgramLinkErrorCode, message: '숫자 6자리 일회용 인증번호를 입력해 주세요.' };
    }
    const otp = this.otps.get(normalized);
    if (!otp) {
      throw { code: 'AUTH_CODE_INVALID' as ProgramLinkErrorCode, message: '일치하는 인증번호를 찾을 수 없습니다.' };
    }
    const now = this.nowFn();
    if (otp.status === 'EXPIRED' || now > otp.expiresAt) {
      otp.status = 'EXPIRED';
      throw { code: 'AUTH_CODE_EXPIRED' as ProgramLinkErrorCode, message: '인증번호 유효시간이 만료되었습니다.' };
    }
    if (otp.status !== 'ACTIVE') {
      throw { code: 'AUTH_CODE_ALREADY_USED' as ProgramLinkErrorCode, message: '이미 사용되었거나 처리 중인 일회용 인증번호입니다.' };
    }
    if (!isCompatibleProtocolVersion(params.requester?.protocolVersion || '1.0.0')) {
      throw { code: 'VERSION_INCOMPATIBLE' as ProgramLinkErrorCode, message: '호환되지 않는 프로토콜 버전입니다.' };
    }

    this.touchPresence(params.requester);
    const requestId = params.requestId || `pair_req_${now}_${crypto.randomBytes(4).toString('hex')}`;
    otp.status = 'REQUESTED';
    otp.requestId = requestId;

    const pairingReq: RelayPairingRequest = {
      requestId,
      code: normalized,
      issuer: otp.issuer,
      requester: params.requester,
      createdAt: now,
      expiresAt: otp.expiresAt,
      status: 'PENDING',
    };
    this.pairingRequests.set(requestId, pairingReq);
    return pairingReq;
  }

  getPendingForIssuer(issuerDeviceId: string): RelayPairingRequest[] {
    this.pruneExpired();
    const list: RelayPairingRequest[] = [];
    for (const req of this.pairingRequests.values()) {
      if (req.issuer.deviceId === issuerDeviceId && req.status === 'PENDING') {
        list.push(req);
      }
    }
    return list;
  }

  getPairingRequestStatus(requestId: string): RelayPairingRequest | null {
    this.pruneExpired();
    return this.pairingRequests.get(requestId) || null;
  }

  decidePairingRequest(params: {
    requestId: string;
    issuerDeviceId: string;
    accept: boolean;
    connectionId?: string;
    authToken?: string;
  }): RelayPairingRequest {
    this.pruneExpired();
    const req = this.pairingRequests.get(params.requestId);
    if (!req) {
      throw { code: 'AUTH_CODE_INVALID' as ProgramLinkErrorCode, message: '연결 요청을 찾을 수 없습니다.' };
    }
    if (req.issuer.deviceId !== params.issuerDeviceId) {
      throw { code: 'TARGET_MISMATCH' as ProgramLinkErrorCode, message: '인증번호 발급 기기가 일치하지 않습니다.' };
    }
    if (req.status === 'EXPIRED') {
      throw { code: 'AUTH_CODE_EXPIRED' as ProgramLinkErrorCode, message: '연결 요청 유효시간이 만료되었습니다.' };
    }
    if (req.status !== 'PENDING') {
      throw { code: 'AUTH_CODE_ALREADY_USED' as ProgramLinkErrorCode, message: '이미 수락 또는 거절 처리된 연결 요청입니다.' };
    }

    const otp = this.otps.get(req.code);
    if (otp) {
      otp.status = 'CONSUMED';
    }

    if (!params.accept) {
      req.status = 'REJECTED';
      return req;
    }

    const now = this.nowFn();
    const connectionId = params.connectionId || `conn_${now}_${crypto.randomBytes(6).toString('hex')}`;
    const authToken = params.authToken || `pltok_${crypto.randomBytes(24).toString('hex')}`;

    req.status = 'ACCEPTED';
    req.connectionId = connectionId;
    req.authToken = authToken;

    this.sessions.set(connectionId, {
      connectionId,
      authToken,
      peerA: req.issuer,
      peerB: req.requester,
      createdAt: now,
      active: true,
    });
    this.touchPresence(req.issuer);
    this.touchPresence(req.requester);
    return req;
  }

  registerExistingSession(params: {
    connectionId: string;
    authToken: string;
    peerA: RelayPeerEndpoint;
    peerB: RelayPeerEndpoint;
  }): void {
    const existing = this.sessions.get(params.connectionId);
    if (existing && existing.disconnectedAt) {
      return;
    }
    this.sessions.set(params.connectionId, {
      connectionId: params.connectionId,
      authToken: params.authToken,
      peerA: params.peerA,
      peerB: params.peerB,
      createdAt: existing?.createdAt ?? this.nowFn(),
      active: true,
    });
  }

  heartbeat(params: {
    endpoint: RelayPeerEndpoint;
    connectionId?: string;
    authToken?: string;
    onlineWindowMs?: number;
  }): {
    ok: boolean;
    sessionStatus?: 'CONNECTED' | 'OFFLINE' | 'DISCONNECTED';
    peerLastSeenAt?: number | null;
    errorCode?: ProgramLinkErrorCode;
  } {
    this.touchPresence(params.endpoint);
    if (!params.connectionId) {
      return { ok: true };
    }

    const session = this.sessions.get(params.connectionId);
    if (!session) {
      return {
        ok: false,
        sessionStatus: 'OFFLINE',
        peerLastSeenAt: null,
      };
    }
    if (!session.active || session.authToken !== params.authToken) {
      return {
        ok: false,
        sessionStatus: 'DISCONNECTED',
        errorCode: 'AUTH_INVALID_TOKEN',
      };
    }

    const isPeerA = session.peerA.deviceId === params.endpoint.deviceId;
    const isPeerB = session.peerB.deviceId === params.endpoint.deviceId;
    if (!isPeerA && !isPeerB) {
      return {
        ok: false,
        sessionStatus: 'DISCONNECTED',
        errorCode: 'TARGET_MISMATCH',
      };
    }

    const counterpart = isPeerA ? session.peerB : session.peerA;
    const presence = this.presenceByDevice.get(counterpart.deviceId);
    const windowMs = params.onlineWindowMs ?? 45_000;
    const now = this.nowFn();
    const isOnline = Boolean(presence && now - presence.lastSeenAt <= windowMs);

    return {
      ok: true,
      sessionStatus: isOnline ? 'CONNECTED' : 'OFFLINE',
      peerLastSeenAt: presence?.lastSeenAt ?? null,
    };
  }

  sendCommand(envelope: RelayCommandEnvelope): { queued: boolean; requestId: string } {
    this.pruneExpired();
    if (envelope.protocol !== PROGRAM_LINK_PROTOCOL_NAME || !isCompatibleProtocolVersion(envelope.version)) {
      throw { code: 'VERSION_INCOMPATIBLE' as ProgramLinkErrorCode, message: '호환되지 않는 프로토콜 버전입니다.' };
    }

    const session = this.sessions.get(envelope.connectionId);
    if (!session || !session.active || session.authToken !== envelope.authToken) {
      throw { code: 'AUTH_INVALID_TOKEN' as ProgramLinkErrorCode, message: '연결 인증 토큰이 유효하지 않거나 해제된 연결입니다.' };
    }

    const validPair =
      (session.peerA.deviceId === envelope.source.deviceId && session.peerB.deviceId === envelope.target.deviceId) ||
      (session.peerB.deviceId === envelope.source.deviceId && session.peerA.deviceId === envelope.target.deviceId);

    if (!validPair) {
      throw { code: 'TARGET_MISMATCH' as ProgramLinkErrorCode, message: '연결 대상 기기 정보가 세션과 일치하지 않습니다.' };
    }

    const dedupKey = `${envelope.connectionId}:${envelope.idempotencyKey || envelope.requestId}`;
    if (this.processedIdempotencyKeys.has(dedupKey)) {
      throw { code: 'DUPLICATE_REQUEST' as ProgramLinkErrorCode, message: '중복된 요청이 감지되어 차단되었습니다.' };
    }

    const now = this.nowFn();
    this.processedIdempotencyKeys.set(dedupKey, {
      timestamp: now,
      requestId: envelope.requestId,
    });
    this.touchPresence(envelope.source);

    const queue = this.inboxByDevice.get(envelope.target.deviceId) || [];
    queue.push(envelope);
    this.inboxByDevice.set(envelope.target.deviceId, queue);

    return { queued: true, requestId: envelope.requestId };
  }

  pullInbox(deviceId: string): RelayCommandEnvelope[] {
    const queue = this.inboxByDevice.get(deviceId) || [];
    if (queue.length > 0) {
      this.inboxByDevice.set(deviceId, []);
    }
    return queue;
  }

  submitResponse(response: RelayResponseEnvelope): void {
    this.responsesByRequestId.set(response.requestId, response);
  }

  getResponse(requestId: string): RelayResponseEnvelope | null {
    const found = this.responsesByRequestId.get(requestId) || null;
    if (found) {
      this.responsesByRequestId.delete(requestId);
    }
    return found;
  }

  disconnectSession(params: {
    connectionId: string;
    authToken?: string;
    deviceId: string;
  }): boolean {
    const session = this.sessions.get(params.connectionId);
    if (!session) return false;
    if (params.authToken && session.authToken !== params.authToken) {
      throw { code: 'AUTH_INVALID_TOKEN' as ProgramLinkErrorCode, message: '인증 토큰이 일치하지 않습니다.' };
    }
    session.active = false;
    session.disconnectedAt = this.nowFn();
    session.disconnectedByDeviceId = params.deviceId;
    return true;
  }
}

export const defaultProgramLinkRelayHub = new ProgramLinkRelayHub();

export function installProgramLinkRelay(app: Express, hub: ProgramLinkRelayHub = defaultProgramLinkRelayHub): void {
  app.use('/api/program-link', (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Magic-Rabbit-Desktop');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.post('/api/program-link/otp/register', (req: Request, res: Response) => {
    try {
      const record = hub.registerOtp(req.body || {});
      res.json({ ok: true, otp: record });
    } catch (err: any) {
      res.status(400).json({
        ok: false,
        error: {
          code: err?.code || 'AUTH_CODE_INVALID',
          message: err?.message || '인증번호 등록에 실패했습니다.',
        },
      });
    }
  });

  app.post('/api/program-link/otp/request', (req: Request, res: Response) => {
    try {
      const pairingRequest = hub.requestConnection(req.body || {});
      res.json({ ok: true, request: pairingRequest });
    } catch (err: any) {
      res.status(400).json({
        ok: false,
        error: {
          code: err?.code || 'AUTH_CODE_INVALID',
          message: err?.message || '연결 요청에 실패했습니다.',
        },
      });
    }
  });

  app.get('/api/program-link/otp/pending', (req: Request, res: Response) => {
    const issuerDeviceId = typeof req.query.issuerDeviceId === 'string' ? req.query.issuerDeviceId : '';
    const requestId = typeof req.query.requestId === 'string' ? req.query.requestId : '';
    if (requestId) {
      const status = hub.getPairingRequestStatus(requestId);
      res.json({ ok: true, request: status });
      return;
    }
    if (issuerDeviceId) {
      const pending = hub.getPendingForIssuer(issuerDeviceId);
      res.json({ ok: true, requests: pending });
      return;
    }
    res.status(400).json({ ok: false, error: { code: 'AUTH_CODE_INVALID', message: '조회 조건이 없습니다.' } });
  });

  app.post('/api/program-link/otp/decision', (req: Request, res: Response) => {
    try {
      const updated = hub.decidePairingRequest(req.body || {});
      res.json({ ok: true, request: updated });
    } catch (err: any) {
      res.status(400).json({
        ok: false,
        error: {
          code: err?.code || 'AUTH_CODE_INVALID',
          message: err?.message || '연결 수락/거절 처리에 실패했습니다.',
        },
      });
    }
  });

  app.post('/api/program-link/session/sync', (req: Request, res: Response) => {
    try {
      const { connectionId, authToken, peerA, peerB } = req.body || {};
      if (connectionId && authToken && peerA && peerB) {
        hub.registerExistingSession({ connectionId, authToken, peerA, peerB });
      }
      res.json({ ok: true });
    } catch (err: any) {
      res.status(400).json({ ok: false, error: { code: 'AUTH_INVALID_TOKEN', message: err?.message || '세션 동기화 실패' } });
    }
  });

  app.post('/api/program-link/heartbeat', (req: Request, res: Response) => {
    const result = hub.heartbeat(req.body || {});
    res.json(result);
  });

  app.post('/api/program-link/command', (req: Request, res: Response) => {
    try {
      const result = hub.sendCommand(req.body);
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(400).json({
        ok: false,
        error: {
          code: err?.code || 'TARGET_NOT_CONNECTED',
          message: err?.message || '기능 호출 전달에 실패했습니다.',
        },
      });
    }
  });

  app.get('/api/program-link/inbox', (req: Request, res: Response) => {
    const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId : '';
    if (!deviceId) {
      res.status(400).json({ ok: false, commands: [] });
      return;
    }
    const commands = hub.pullInbox(deviceId);
    res.json({ ok: true, commands });
  });

  app.post('/api/program-link/response', (req: Request, res: Response) => {
    hub.submitResponse(req.body);
    res.json({ ok: true });
  });

  app.get('/api/program-link/response/:requestId', (req: Request, res: Response) => {
    const found = hub.getResponse(req.params.requestId);
    res.json({ ok: true, response: found });
  });

  app.post('/api/program-link/disconnect', (req: Request, res: Response) => {
    try {
      const disconnected = hub.disconnectSession(req.body || {});
      res.json({ ok: true, disconnected });
    } catch (err: any) {
      res.status(400).json({
        ok: false,
        error: {
          code: err?.code || 'AUTH_INVALID_TOKEN',
          message: err?.message || '연결 해제 실패',
        },
      });
    }
  });
}
