import crypto from 'node:crypto';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { sanitizeSecretPayload } from './secretSanitizer.ts';

export interface CompanionRouteRule {
  method: 'GET' | 'POST' | 'DELETE';
  pattern: RegExp;
}

export const COMPANION_ALLOWED_ROUTES: readonly CompanionRouteRule[] = [
  { method: 'GET', pattern: /^\/api\/control-center\/runtime$/ },
  { method: 'GET', pattern: /^\/api\/control-center\/companion\/summary$/ },
  { method: 'GET', pattern: /^\/api\/control-center\/work-orders$/ },
  { method: 'POST', pattern: /^\/api\/control-center\/work-orders$/ },
  { method: 'POST', pattern: /^\/api\/control-center\/work-orders\/assign$/ },
  { method: 'POST', pattern: /^\/api\/control-center\/work-orders\/[^/]+\/approve$/ },
  { method: 'POST', pattern: /^\/api\/control-center\/work-orders\/[^/]+\/revise$/ },
  { method: 'POST', pattern: /^\/api\/control-center\/work-orders\/[^/]+\/permission\/grant$/ },
  { method: 'POST', pattern: /^\/api\/control-center\/work-orders\/[^/]+\/permission\/deny$/ },
  { method: 'POST', pattern: /^\/api\/control-center\/work-orders\/[^/]+\/restart$/ },
  { method: 'POST', pattern: /^\/api\/control-center\/work-orders\/[^/]+\/cancel$/ },
  { method: 'POST', pattern: /^\/api\/control-center\/usage-limits\/[^/]+\/refresh$/ },
  { method: 'GET', pattern: /^\/api\/control-center\/mailbox$/ },
  { method: 'POST', pattern: /^\/api\/control-center\/mailbox\/send$/ },
  { method: 'DELETE', pattern: /^\/api\/control-center\/mailbox\/[^/]+$/ },
  { method: 'GET', pattern: /^\/api\/control-center\/mailbox\/auto-approve$/ },
  { method: 'POST', pattern: /^\/api\/control-center\/mailbox\/auto-approve$/ },
  { method: 'POST', pattern: /^\/api\/control-center\/mailbox\/[^/]+\/ack$/ },
  { method: 'POST', pattern: /^\/api\/control-center\/mailbox\/[^/]+\/approve$/ },
  { method: 'POST', pattern: /^\/api\/control-center\/mailbox\/[^/]+\/reject$/ },
];

const ALLOWED_CORS_ORIGINS = new Set([
  'https://localhost',
  'capacitor://localhost',
  'http://localhost',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
]);

function safeTokenEqual(expected: string, actual: string): boolean {
  const expectedHash = crypto.createHash('sha256').update(expected, 'utf8').digest();
  const actualHash = crypto.createHash('sha256').update(actual, 'utf8').digest();
  return crypto.timingSafeEqual(expectedHash, actualHash);
}

export function isCompanionRouteAllowed(method: string, path: string): boolean {
  const upperMethod = method.toUpperCase();
  return COMPANION_ALLOWED_ROUTES.some(
    (rule) => rule.method === upperMethod && rule.pattern.test(path)
  );
}

export interface CreateCompanionAppOptions {
  companionToken?: string;
  getExtraSecrets?: () => string[];
  /** 휴대폰용 웹 화면(정적 파일) 폴더. 데이터 API는 계속 토큰이 필요합니다. */
  webDir?: string;
}

export function createCompanionApp(options: CreateCompanionAppOptions = {}): Express {
  const app = express();
  const resolvedToken = (options.companionToken ?? '').trim();

  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (typeof origin === 'string' && ALLOWED_CORS_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Cache-Control', 'no-store');

    if (req.method.toUpperCase() === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Only the built web UI files are public; anything else falls through to the auth check.
  if (options.webDir) {
    const serveWeb = express.static(options.webDir, { redirect: false });
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (/^\/api(\/|$)/i.test(req.path)) return next();
      serveWeb(req, res, next);
    });
  }

  // Dedicated companion port enforces Bearer auth on EVERY API request regardless of Origin or IP.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!resolvedToken) {
      res.status(503).json({
        ok: false,
        error: 'Companion access token is not configured.',
      });
      return;
    }

    const authHeader = req.headers.authorization;
    if (typeof authHeader !== 'string') {
      res.status(401).json({
        ok: false,
        error: 'Companion Bearer authorization required.',
      });
      return;
    }

    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    const providedToken = match?.[1]?.trim() ?? '';
    if (!providedToken || !safeTokenEqual(resolvedToken, providedToken)) {
      res.status(403).json({
        ok: false,
        error: 'Invalid companion token.',
      });
      return;
    }

    if (!isCompanionRouteAllowed(req.method, req.path)) {
      res.status(403).json({
        ok: false,
        error: 'Route is not allowed on the companion port.',
      });
      return;
    }

    next();
  });

  app.use(express.json({ limit: '2mb' }));

  // Sanitize all JSON responses on the companion port so secrets never leak.
  app.use((_req: Request, res: Response, next: NextFunction) => {
    const originalJson = res.json.bind(res);
    res.json = (body: unknown) => {
      const secrets = [
        ...(resolvedToken ? [resolvedToken] : []),
        ...(options.getExtraSecrets ? options.getExtraSecrets() : []),
      ];
      return originalJson(sanitizeSecretPayload(body, secrets));
    };
    next();
  });

  return app;
}
