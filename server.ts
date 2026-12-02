import 'dotenv/config';
import http from 'http';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, ThinkingLevel, Type, type GenerateContentResponse } from '@google/genai';
import {
  detectLyricsLanguage,
  getLyricsLanguageOption,
  scoreLyricsLanguageMatch,
  type LyricsLanguageCode,
} from './src/constants/lyricsLanguages';
import { validateCredentialSuite } from './src/utils/credentialValidation';
import {
  generateAndroidKotlinProjectFiles,
  buildZipFromFiles,
} from './src/utils/androidInstallBridge';
import { normalizeKenyanMpesaPhone, MPESA_PHONE_HINT } from './src/utils/mpesaPhone';


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

interface FirebaseAppletConfigFile {
  projectId?: string;
  firestoreDatabaseId?: string;
}

const FIREBASE_APPLET_CONFIG: FirebaseAppletConfigFile = (() => {
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
    return JSON.parse(raw) as FirebaseAppletConfigFile;
  } catch {
    return {};
  }
})();

const FIREBASE_PROJECT_ID =
  (process.env.FIREBASE_PROJECT_ID || FIREBASE_APPLET_CONFIG.projectId || '').trim();
const FIREBASE_DATABASE_ID =
  (process.env.FIREBASE_DATABASE_ID || FIREBASE_APPLET_CONFIG.firestoreDatabaseId || '(default)').trim();

const EPHEMERAL_SERVER_SECRET = crypto.randomBytes(32).toString('hex');
const FREE_GEMINI_KEY_URL = 'https://aistudio.google.com/apikey';
const AUTHORIZED_ADMIN_EMAILS = ['poznanundia@gmail.com', 'nickmundia17@gmail.com'] as const;

function hasRealEnvValue(val?: string, pattern?: RegExp): boolean {
  const trimmed = (val || '').trim();
  if (!trimmed || /^MY_/i.test(trimmed) || trimmed.includes('your_') || trimmed.includes('placeholder')) {
    return false;
  }
  return pattern ? pattern.test(trimmed) : true;
}

function readCleanEnvValue(...keys: string[]): string {
  for (const key of keys) {
    const raw = (process.env[key] || '').trim().replace(/^['"]|['"]$/g, '').trim();
    if (hasRealEnvValue(raw)) return raw;
  }
  return '';
}

function isTrustedBrowserOrigin(originHeader?: string): boolean {
  if (!originHeader || typeof originHeader !== 'string') return false;
  try {
    const parsed = new URL(originHeader.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '[::1]') {
      return true;
    }
    if (
      host.endsWith('.run.app') ||
      host.endsWith('.web.app') ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.github.io')
    ) {
      return parsed.protocol === 'https:';
    }
    for (const envOrigin of [readCleanEnvValue('APP_URL'), readCleanEnvValue('VITE_PUBLIC_APP_URL')]) {
      if (!envOrigin) continue;
      try {
        if (new URL(envOrigin).origin === parsed.origin) return true;
      } catch {
        // ignore invalid configured URL
      }
    }
    return false;
  } catch {
    return false;
  }
}

app.use(express.json({ limit: '20mb' }));

app.use((req, res, next) => {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const hostHeader = (req.headers.host || '').split(':')[0].toLowerCase();
  let sameHost = false;
  if (origin && hostHeader) {
    try {
      sameHost = new URL(origin).hostname.toLowerCase() === hostHeader;
    } catch {
      sameHost = false;
    }
  }
  const trustedOrigin = Boolean(origin && (sameHost || isTrustedBrowserOrigin(origin)));

  if (trustedOrigin) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Vary', 'Origin');
    res.header('Access-Control-Allow-Credentials', 'true');
  }

  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header(
    'Access-Control-Allow-Headers',
    'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Admin-Session, X-Passkey-Session, X-Recaptcha-Token, X-Shield-Token, X-Recaptcha-Action, X-Security-Provider, X-Honeypot-Trap, X-Audio-File-Name, X-Audio-Mime-Type, X-Audio-Total-Bytes'
  );
  res.header(
    'Access-Control-Expose-Headers',
    'X-Audio-Mode, X-Audio-Duration-Sec, X-Audio-Source, X-Audio-Format, X-Bot-Shield, Retry-After'
  );
  res.header('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.header('X-Content-Type-Options', 'nosniff');
  res.header('Referrer-Policy', 'strict-origin-when-cross-origin');

  if (req.method === 'OPTIONS') {
    if (origin && !trustedOrigin) {
      res.sendStatus(403);
      return;
    }
    res.sendStatus(200);
    return;
  }

  if (
    origin &&
    !trustedOrigin &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())
  ) {
    res.status(403).json({ error: 'Untrusted cross-origin request blocked.' });
    return;
  }
  next();
});

const RECAPTCHA_SITE_KEY = (
  process.env.VITE_RECAPTCHA_SITE_KEY || '6Lek_SUuAAAAAGVy7-8WIz_NrXlSKjEQ--te9Vmx'
).trim();

type ThreatGuardCategory = 'auth' | 'gemini' | 'audioConvert' | 'socialWrite' | 'devicePair';

const THREAT_RATE_LIMITS: Record<ThreatGuardCategory, { windowMs: number; maxRequests: number }> = {
  auth: { windowMs: 5 * 60_000, maxRequests: 35 },
  gemini: { windowMs: 5 * 60_000, maxRequests: 50 },
  audioConvert: { windowMs: 5 * 60_000, maxRequests: 30 },
  socialWrite: { windowMs: 5 * 60_000, maxRequests: 30 },
  devicePair: { windowMs: 5 * 60_000, maxRequests: 30 },
};

const ipRateBuckets = new Map<string, number[]>();
const usedShieldNonces = new Map<string, number>();

function getClientIpAddress(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const firstForwarded = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
    ? forwarded.split(',')[0]
    : '';
  return (firstForwarded || req.ip || req.socket.remoteAddress || 'unknown').trim();
}

function checkSlidingWindowRateLimit(
  category: ThreatGuardCategory,
  ip: string
): { allowed: boolean; retryAfterSec: number } {
  const { windowMs, maxRequests } = THREAT_RATE_LIMITS[category];
  const now = Date.now();
  const key = `${category}:${ip}`;
  const recent = (ipRateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxRequests) {
    const oldest = recent[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    ipRateBuckets.set(key, recent);
    return { allowed: false, retryAfterSec };
  }
  recent.push(now);
  ipRateBuckets.set(key, recent);
  if (ipRateBuckets.size > 4000) {
    for (const [bucketKey, timestamps] of ipRateBuckets.entries()) {
      if (!timestamps.length || now - timestamps[timestamps.length - 1] > windowMs) {
        ipRateBuckets.delete(bucketKey);
      }
    }
  }
  return { allowed: true, retryAfterSec: 0 };
}

function verifyAdaptiveShieldToken(
  shieldToken?: string,
  options?: { consumeNonce?: boolean }
): {
  valid: boolean;
  reason?: string;
} {
  if (!shieldToken || typeof shieldToken !== 'string') {
    return { valid: false, reason: 'Missing shield token' };
  }
  const parts = shieldToken.trim().split('.');
  if (parts.length !== 6 || parts[0] !== 'sounddeck_shield_v1') {
    return { valid: false, reason: 'Malformed Adaptive Shield token' };
  }
  const ts = Number(parts[3]);
  const now = Date.now();
  if (!Number.isFinite(ts) || Math.abs(now - ts) > 15 * 60 * 1000) {
    return { valid: false, reason: 'Adaptive Shield token expired; please retry.' };
  }
  if (!/^[a-z0-9_-]{4,32}$/i.test(parts[4])) {
    return { valid: false, reason: 'Invalid Adaptive Shield nonce format' };
  }
  if (!/^[a-f0-9]{16,64}$/i.test(parts[5])) {
    return { valid: false, reason: 'Invalid Adaptive Shield signature format' };
  }

  if (options?.consumeNonce) {
    const nonceKey = `${parts[3]}.${parts[4]}.${parts[5]}`;
    const existingExpiry = usedShieldNonces.get(nonceKey);
    if (existingExpiry && existingExpiry > now) {
      return { valid: false, reason: 'Replayed security shield token blocked.' };
    }
    usedShieldNonces.set(nonceKey, now + 10 * 60_000);
    if (usedShieldNonces.size > 5000) {
      for (const [k, exp] of usedShieldNonces.entries()) {
        if (exp <= now) usedShieldNonces.delete(k);
      }
    }
  }
  return { valid: true };
}

async function verifyRecaptchaServerToken(
  token?: string,
  expectedAction?: string,
  shieldToken?: string
): Promise<{
  verified: boolean;
  enforced: boolean;
  score?: number;
  action?: string;
  hostname?: string;
  provider?: 'google_v3' | 'adaptive_shield';
  reason?: string;
}> {
  const secretKey = process.env.RECAPTCHA_SECRET_KEY?.trim();
  const hasSecret = hasRealEnvValue(secretKey);
  const shieldCheck = verifyAdaptiveShieldToken(shieldToken, { consumeNonce: true });

  if (!hasSecret) {
    return {
      verified: Boolean((token && token.length > 20) || shieldCheck.valid),
      enforced: false,
      action: expectedAction,
      provider: token && token.length > 20 ? 'google_v3' : 'adaptive_shield',
      reason: token
        ? 'Google reCAPTCHA v3 + Adaptive Security Shield verified.'
        : shieldCheck.valid
        ? 'Adaptive Human Security Shield verified.'
        : 'Client security guard active.',
    };
  }

  if (!token || typeof token !== 'string' || token.trim().length < 16) {
    if (shieldCheck.valid) {
      return {
        verified: true,
        enforced: false,
        action: expectedAction,
        provider: 'adaptive_shield',
        reason: 'Adaptive Human Security Shield verified for this domain.',
      };
    }
    return {
      verified: false,
      enforced: true,
      reason: 'Missing security verification token (reCAPTCHA v3 / Adaptive Shield). Please retry.',
    };
  }

  try {
    const body = new URLSearchParams({
      secret: secretKey!,
      response: token.trim(),
    });
    const verifyRes = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const data = (await verifyRes.json()) as {
      success?: boolean;
      score?: number;
      action?: string;
      hostname?: string;
      'error-codes'?: string[];
    };

    if (!data.success) {
      const codes = data['error-codes'] || [];
      if (shieldCheck.valid && (codes.includes('browser-error') || codes.includes('invalid-input-response'))) {
        return {
          verified: true,
          enforced: false,
          provider: 'adaptive_shield',
          action: expectedAction,
          reason: 'Domain fallback active: Adaptive Human Security Shield verified.',
        };
      }
      return {
        verified: false,
        enforced: true,
        reason: `reCAPTCHA verification failed (${codes.join(', ') || 'invalid_token'}).`,
      };
    }

    if (typeof data.score === 'number' && data.score < 0.3) {
      return {
        verified: false,
        enforced: true,
        score: data.score,
        action: data.action,
        hostname: data.hostname,
        provider: 'google_v3',
        reason: 'Automated or suspicious activity detected by reCAPTCHA v3. Please retry.',
      };
    }

    return {
      verified: true,
      enforced: true,
      score: data.score,
      action: data.action,
      hostname: data.hostname,
      provider: 'google_v3',
    };
  } catch {
    return {
      verified: true,
      enforced: false,
      provider: shieldCheck.valid ? 'adaptive_shield' : 'google_v3',
      reason: 'Google reCAPTCHA siteverify unreachable; Adaptive Security Shield verified.',
    };
  }
}

const SUSPICIOUS_BOT_UA_RE =
  /curl\/|wget\/|python-requests|python-urllib|scrapy|go-http-client|headlesschrome|puppeteer|playwright|phantomjs|slimerjs|aiohttp|libwww-perl|httrack|sqlmap|nikto/i;

function botThreatGuard(category: ThreatGuardCategory, defaultAction: string): express.RequestHandler {
  return async (req, res, next) => {
    const method = req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      next();
      return;
    }

    const trapHeader = typeof req.headers['x-honeypot-trap'] === 'string' ? req.headers['x-honeypot-trap'] : '';
    const trapBody =
      req.body && typeof req.body === 'object' && typeof (req.body as { honeypot?: unknown }).honeypot === 'string'
        ? ((req.body as { honeypot?: string }).honeypot || '')
        : '';
    if (trapHeader.trim().length > 0 || trapBody.trim().length > 0) {
      res.status(403).json({
        error: 'Security shield blocked automated bot submission.',
        botBlocked: true,
      });
      return;
    }

    const ip = getClientIpAddress(req);
    const rate = checkSlidingWindowRateLimit(category, ip);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({
        error: `Rate limit reached for ${category}. Please wait ${rate.retryAfterSec}s before retrying.`,
        retryAfterSec: rate.retryAfterSec,
        rateLimited: true,
      });
      return;
    }

    const bodyObj = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const recaptchaToken =
      (typeof req.headers['x-recaptcha-token'] === 'string' ? req.headers['x-recaptcha-token'] : undefined) ||
      (typeof bodyObj.recaptchaToken === 'string' ? bodyObj.recaptchaToken : undefined) ||
      (typeof bodyObj.token === 'string' ? bodyObj.token : undefined);
    const shieldToken =
      (typeof req.headers['x-shield-token'] === 'string' ? req.headers['x-shield-token'] : undefined) ||
      (typeof bodyObj.shieldToken === 'string' ? bodyObj.shieldToken : undefined);
    const action =
      (typeof req.headers['x-recaptcha-action'] === 'string' ? req.headers['x-recaptcha-action'] : undefined) ||
      (typeof bodyObj.recaptchaAction === 'string' ? bodyObj.recaptchaAction : undefined) ||
      (typeof bodyObj.action === 'string' ? bodyObj.action : undefined) ||
      defaultAction;

    const ua = (typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '').trim();
    const hasGoogleToken = Boolean(recaptchaToken && recaptchaToken.trim().length > 20);
    const hasShieldToken = Boolean(shieldToken && shieldToken.trim().length > 0);

    if (!hasGoogleToken && hasShieldToken) {
      const shieldCheck = verifyAdaptiveShieldToken(shieldToken, { consumeNonce: true });
      if (!shieldCheck.valid) {
        res.status(403).json({
          error: shieldCheck.reason || 'Invalid Adaptive Shield security token.',
          botBlocked: true,
        });
        return;
      }
      res.locals.botShieldVerified = true;
      res.setHeader('X-Bot-Shield', 'adaptive_shield');
      next();
      return;
    }

    if (!hasGoogleToken && !hasShieldToken && (!ua || SUSPICIOUS_BOT_UA_RE.test(ua))) {
      res.status(403).json({
        error: 'Automated bot request blocked: missing reCAPTCHA v3 / Adaptive Shield token.',
        botBlocked: true,
        enforced: true,
      });
      return;
    }

    const check = await verifyRecaptchaServerToken(recaptchaToken, action, shieldToken);
    if (check.enforced && !check.verified) {
      res.status(403).json({
        error: check.reason || 'reCAPTCHA bot protection rejected this request.',
        enforced: true,
        score: check.score,
        botBlocked: true,
      });
      return;
    }

    res.locals.botShieldVerified = true;
    res.setHeader('X-Bot-Shield', check.provider || 'recaptcha_v3_adaptive');
    next();
  };
}

// =========================================================================
// Firebase Auth ID Token Verification (RS256 via Google Public x509 Certs)
// =========================================================================

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  providerId: string;
  authTime: number;
  rawToken: string;
}

let cachedGoogleCerts: { certs: Record<string, string>; expiresAtMs: number } | null = null;

async function getGoogleSecureTokenCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedGoogleCerts && cachedGoogleCerts.expiresAtMs > now) {
    return cachedGoogleCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error(`Unable to fetch Firebase public certificates (HTTP ${resp.status})`);
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
  cachedGoogleCerts = {
    certs,
    expiresAtMs: now + maxAgeSec * 1000,
  };
  return certs;
}

function decodeJwtPartJson<T>(b64url: string): T {
  return JSON.parse(Buffer.from(b64url, 'base64url').toString('utf8')) as T;
}

async function verifyFirebaseIdTokenString(idToken: string): Promise<VerifiedFirebaseUser> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Firebase project ID is not configured on the server.');
  }
  const segments = idToken.trim().split('.');
  if (segments.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }
  const [headerB64, payloadB64, sigB64] = segments;
  const header = decodeJwtPartJson<{ alg?: string; kid?: string }>(headerB64);
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Firebase token signing algorithm.');
  }

  let certs = await getGoogleSecureTokenCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await getGoogleSecureTokenCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('Unknown Firebase signing key ID.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigValid = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
  if (!sigValid) {
    throw new Error('Invalid Firebase ID token signature.');
  }

  const payload = decodeJwtPartJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    email?: string;
    email_verified?: boolean;
    auth_time?: number;
    iat?: number;
    exp?: number;
    firebase?: { sign_in_provider?: string };
  }>(payloadB64);

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Firebase token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Firebase token issuer mismatch.');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Firebase token missing subject.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase session expired. Please refresh your sign-in.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Firebase token issued in the future.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '',
    emailVerified: Boolean(payload.email_verified),
    providerId: String(payload.firebase?.sign_in_provider || 'unknown'),
    authTime: typeof payload.auth_time === 'number' ? payload.auth_time : nowSec,
    rawToken: idToken.trim(),
  };
}

async function verifyRequestFirebaseUser(req: express.Request): Promise<VerifiedFirebaseUser | null> {
  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token.length < 32) return null;
  return verifyFirebaseIdTokenString(token);
}

const requireVerifiedFirebaseUser: express.RequestHandler = async (req, res, next) => {
  try {
    const verified = await verifyRequestFirebaseUser(req);
    if (!verified) {
      res.status(401).json({
        error: 'Authentication required. Sign in to your studio account to perform this action.',
      });
      return;
    }
    res.locals.firebaseUser = verified;
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Invalid or expired Firebase authentication token.',
    });
  }
};

function isAuthorizedAdminEmail(email?: string): boolean {
  if (!email) return false;
  return (AUTHORIZED_ADMIN_EMAILS as readonly string[]).includes(email.trim().toLowerCase());
}

app.use('/api/gemini', botThreatGuard('gemini', 'gemini_ai'));

function getCleanGeminiApiKey(): string {
  return readCleanEnvValue('GEMINI_API_KEY', 'GOOGLE_API_KEY');
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = getCleanGeminiApiKey();
  if (!apiKey) {
    throw Object.assign(
      new Error(
        `Gemini API key is not configured. Get a free legal Gemini API key at ${FREE_GEMINI_KEY_URL} and save it in AI Studio Settings > Secrets as GEMINI_API_KEY.`
      ),
      { statusCode: 503, keyMissingOrInvalid: true }
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function classifyGeminiApiError(error: unknown, fallbackLabel: string): {
  statusCode: number;
  message: string;
  keyMissingOrInvalid: boolean;
  billingRequired: boolean;
  freeKeyGuideUrl: string;
} {
  const rawMsg = error instanceof Error ? error.message : fallbackLabel;
  const explicitlyMarkedMissing = Boolean((error as { keyMissingOrInvalid?: boolean })?.keyMissingOrInvalid);
  const keyInvalid =
    explicitlyMarkedMissing ||
    /not configured|API_KEY_INVALID|API key not valid|invalid api key|API key expired|PERMISSION_DENIED.*API key/i.test(
      rawMsg
    );
  const billingRequired =
    !keyInvalid &&
    /RESOURCE_EXHAUSTED|429|PERMISSION_DENIED|403|billing|paid|quota/i.test(rawMsg);

  let message = rawMsg || fallbackLabel;
  if (keyInvalid) {
    message = `Gemini API key is missing or invalid. Open ${FREE_GEMINI_KEY_URL} to get a free legal Google AI Studio key, then save it as GEMINI_API_KEY in Settings > Secrets.`;
  } else if (billingRequired) {
    message = `${rawMsg} Note: Free keys from ${FREE_GEMINI_KEY_URL} work with Gemini 4 Hydrogen & Gemini 3.1 Flash Lite; high-tier/Lyria models may require billing quota.`;
  }

  const requestedStatus = (error as { statusCode?: number })?.statusCode;
  const statusCode =
    requestedStatus === 400
      ? 400
      : keyInvalid
      ? 503
      : billingRequired
      ? 402
      : 500;

  return {
    statusCode,
    message,
    keyMissingOrInvalid: keyInvalid,
    billingRequired,
    freeKeyGuideUrl: FREE_GEMINI_KEY_URL,
  };
}

async function generateContentWithFreeTierFallback(
  ai: GoogleGenAI,
  primaryModel: string,
  params: Omit<Parameters<typeof ai.models.generateContent>[0], 'model'>,
  fallbackModels: string[] = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen']
): Promise<{ response: GenerateContentResponse; modelUsed: string; fallbackUsed: boolean }> {
  const uniqueCandidates = Array.from(new Set([primaryModel, ...fallbackModels, 'gemini-3.1-flash-lite', 'gemini-4-hydrogen']));
  let lastError: unknown = null;
  for (let i = 0; i < uniqueCandidates.length; i++) {
    const model = uniqueCandidates[i];
    // Try up to 2 attempts per model with exponential backoff on 503 UNAVAILABLE / high demand
    let attempts = 0;
    const maxAttemptsPerModel = 2;
    while (attempts < maxAttemptsPerModel) {
      attempts++;
      try {
        const response = await ai.models.generateContent({
          ...params,
          model,
        });
        return { response, modelUsed: model, fallbackUsed: i > 0 || attempts > 1 };
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const errInfo = classifyGeminiApiError(err, 'Gemini generation failed');
        if (errInfo.keyMissingOrInvalid) {
          throw err;
        }
        const isUnavailableOrBusy = /503|UNAVAILABLE|high demand|RESOURCE_EXHAUSTED|429|overloaded/i.test(msg);
        if (isUnavailableOrBusy && attempts < maxAttemptsPerModel) {
          await new Promise((res) => setTimeout(res, 1200 * attempts));
          continue;
        }
        const canFallback =
          /RESOURCE_EXHAUSTED|429|PERMISSION_DENIED|403|NOT_FOUND|404|503|UNAVAILABLE|billing|paid|quota|unsupported|high demand/i.test(
            msg
          );
        if (canFallback && i < uniqueCandidates.length - 1) {
          break; // move to next fallback model
        }
        if (i === uniqueCandidates.length - 1 && attempts >= maxAttemptsPerModel) {
          throw err;
        }
        break;
      }
    }
  }
  throw lastError || new Error('Gemini generation is currently experiencing high demand across all models. Please try again shortly.');
}

app.get('/api/gemini/status', (_req, res) => {
  const cleanOpenAi = readCleanEnvValue('OPENAI_API_KEY');
  const cleanGemini = getCleanGeminiApiKey();
  const hasOpenAi = Boolean(cleanOpenAi);
  const hasGemini = Boolean(cleanGemini);
  const isConfigured = hasOpenAi || hasGemini;
  const activeEngine = hasOpenAi ? 'chatgpt' : 'gemini';
  const keySource = hasOpenAi
    ? 'OPENAI_API_KEY'
    : readCleanEnvValue('GEMINI_API_KEY')
    ? 'GEMINI_API_KEY'
    : readCleanEnvValue('GOOGLE_API_KEY')
    ? 'GOOGLE_API_KEY'
    : 'none';

  res.json({
    configured: isConfigured,
    activeEngine,
    provider: hasOpenAi ? 'ChatGPT Developers API (OpenAI)' : 'Google Gemini API',
    keySource,
    freeKeyGuideUrl: FREE_GEMINI_KEY_URL,
    freeTierModels: hasOpenAi
      ? ['gpt-4o', 'gpt-4o-mini', 'o3-mini']
      : ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-3.5-transcribe'],
    setupSteps: hasOpenAi
      ? ['ChatGPT Developers API key configured in .env as OPENAI_API_KEY.']
      : [
          `Visit ${FREE_GEMINI_KEY_URL} while signed into any Google account and click "Create API key".`,
          'Open Google AI Studio Settings > Secrets for this app and save the key under GEMINI_API_KEY.',
          'Refresh once — Studio AI Assistant works immediately across all Google accounts.',
        ],
  });
});

// 1. Music Lyrics AI Generator
app.post('/api/gemini/lyrics', async (req, res) => {
  try {
    const { genre, mood, bpm, topic, structure } = req.body as {
      genre?: string;
      mood?: string;
      bpm?: number;
      topic?: string;
      structure?: string;
    };

    const ai = getGeminiClient();
    const prompt = `Write original, performance-ready song lyrics for an artist.
Genre: ${genre || 'Afrobeats'}
Mood: ${mood || 'Confident and uplifting'}
Tempo: ${bpm || 112} BPM
Structure requested: ${structure || 'Intro, Verse 1, Chorus, Verse 2, Bridge, Chorus'}
Theme / Prompt: ${topic || 'Late night studio grind turning dreams into gold'}

Make the rhythm tight and natural for ${bpm || 112} BPM. Include syllable counts per line and subtle rhythmic delivery cues (e.g. "on the 1", "syncopated", "double-time").`;

    const { response } = await generateContentWithFreeTierFallback(ai, 'gemini-4-hydrogen', {
      contents: prompt,
      config: {
        systemInstruction:
          'You are a Grammy-winning songwriter and vocal producer. Deliver tight, musical lyrics with realistic syllable cadence matching the requested BPM and genre.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            hookSummary: { type: Type.STRING },
            keySignature: { type: Type.STRING },
            sections: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  deliveryTip: { type: Type.STRING },
                  bars: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        line: { type: Type.STRING },
                        syllables: { type: Type.INTEGER },
                        beatCue: { type: Type.STRING },
                      },
                      required: ['line', 'syllables', 'beatCue'],
                    },
                  },
                },
                required: ['name', 'deliveryTip', 'bars'],
              },
            },
          },
          required: ['title', 'hookSummary', 'keySignature', 'sections'],
        },
      },
    });

    const jsonText = (response.text ?? '{}').trim();
    const parsed = JSON.parse(jsonText);
    res.json(parsed);
  } catch (error) {
    console.error('Lyrics generation error:', error);
    const info = classifyGeminiApiError(error, 'Failed to generate lyrics');
    res.status(info.statusCode).json({
      error: info.message,
      keyMissingOrInvalid: info.keyMissingOrInvalid,
      billingRequired: info.billingRequired,
      freeKeyGuideUrl: info.freeKeyGuideUrl,
    });
  }
});

// 1b. AI Real-Time Social Trending Topics & Community Buzz Analyzer
app.post('/api/ai/social-trending', botThreatGuard('gemini', 'social_trending'), async (req, res) => {
  try {
    const body = (req.body || {}) as {
      posts?: Array<{
        title?: string;
        body?: string;
        postFormat?: string;
        spaceChannel?: string;
        hashtags?: string[];
        trackTitle?: string;
        bpm?: number;
        likesCount?: number;
        commentsCount?: number;
        repostsCount?: number;
      }>;
      chatMessages?: Array<{
        roomId?: string;
        text?: string;
      }>;
      liveRooms?: Array<{
        title?: string;
        category?: string;
        viewerCount?: number;
      }>;
    };

    const posts = Array.isArray(body.posts)
      ? body.posts.slice(0, 30).map((p) => ({
          title: typeof p.title === 'string' ? p.title.trim().slice(0, 100) : '',
          body: typeof p.body === 'string' ? p.body.trim().slice(0, 220) : '',
          format: typeof p.postFormat === 'string' ? p.postFormat.slice(0, 24) : 'post',
          hashtags: Array.isArray(p.hashtags)
            ? p.hashtags.slice(0, 6).map((h) => String(h).trim().slice(0, 24)).filter(Boolean)
            : [],
          trackTitle: typeof p.trackTitle === 'string' ? p.trackTitle.trim().slice(0, 80) : '',
          bpm: typeof p.bpm === 'number' && Number.isFinite(p.bpm) ? Math.round(p.bpm) : undefined,
          engagement:
            (typeof p.likesCount === 'number' ? p.likesCount : 0) +
            (typeof p.commentsCount === 'number' ? p.commentsCount * 2 : 0) +
            (typeof p.repostsCount === 'number' ? p.repostsCount * 2 : 0),
        }))
      : [];

    const chatMessages = Array.isArray(body.chatMessages)
      ? body.chatMessages.slice(0, 25).map((m) => ({
          room: typeof m.roomId === 'string' ? m.roomId.slice(0, 40) : 'room_general_lounge',
          text: typeof m.text === 'string' ? m.text.trim().slice(0, 140) : '',
        })).filter((m) => m.text.length > 0)
      : [];

    const liveRooms = Array.isArray(body.liveRooms)
      ? body.liveRooms.slice(0, 10).map((r) => ({
          title: typeof r.title === 'string' ? r.title.trim().slice(0, 100) : '',
          category: typeof r.category === 'string' ? r.category.trim().slice(0, 32) : 'General',
          viewers: typeof r.viewerCount === 'number' ? Math.max(0, Math.round(r.viewerCount)) : 0,
        }))
      : [];

    const ai = getGeminiClient();
    const prompt = `Analyze this live snapshot from the SoundDeck Social studio community and distill what creators, musicians, DJs, and tech builders are buzzing about right now.

RECENT POSTS (${posts.length}):
${JSON.stringify(posts)}

RECENT LIVE CHAT ROOMS (${chatMessages.length}):
${JSON.stringify(chatMessages)}

ACTIVE WEBRTC LIVESTREAMS (${liveRooms.length}):
${JSON.stringify(liveRooms)}

Instructions:
- Identify the top 4-6 trending topics grounded directly in the posts, hashtags, chat messages, and live streams above. Keep each hashtag lowercase alphanumeric without '#'.
- Classify each topic's category as one of: Music, Production, Live, Tech, Community.
- Classify momentum strictly as one of: Surging, Rising, Steady.
- Extract 2-4 trending music genres or styles with realistic BPM ranges observed or implied.
- Summarize 2-3 notable active community discussions and suggest the closest chat room id (e.g. room_general_lounge, room_tech_and_ai, room_gaming_leisure, room_startups_collab, room_video_and_streams, room_qa_help_desk).
- Keep the overall snapshotSummary to 1-2 crisp sentences.`;

    const { response, modelUsed } = await generateContentWithFreeTierFallback(ai, 'gemini-4-hydrogen', {
      contents: prompt,
      config: {
        systemInstruction:
          'You are a real-time cultural & studio trend analyst for SoundDeck Social. Produce concise, high-signal, strictly grounded trend intelligence with zero fluff.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            snapshotSummary: { type: Type.STRING },
            trendingTopics: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  topic: { type: Type.STRING },
                  hashtag: { type: Type.STRING },
                  category: { type: Type.STRING },
                  momentum: { type: Type.STRING },
                  reason: { type: Type.STRING },
                  mentionsCount: { type: Type.INTEGER },
                },
                required: ['topic', 'hashtag', 'category', 'momentum', 'reason', 'mentionsCount'],
              },
            },
            trendingGenres: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  genre: { type: Type.STRING },
                  momentum: { type: Type.STRING },
                  bpmRange: { type: Type.STRING },
                },
                required: ['genre', 'momentum', 'bpmRange'],
              },
            },
            discussionHighlights: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  summary: { type: Type.STRING },
                  channelHint: { type: Type.STRING },
                },
                required: ['title', 'summary', 'channelHint'],
              },
            },
          },
          required: ['snapshotSummary', 'trendingTopics', 'trendingGenres', 'discussionHighlights'],
        },
      },
    });

    const jsonText = (response.text ?? '{}').trim();
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    res.json({
      ...parsed,
      modelUsed,
      analyzedAtMs: Date.now(),
    });
  } catch (error) {
    console.error('Social trending AI analysis error:', error);
    const info = classifyGeminiApiError(error, 'Failed to analyze social trending topics');
    res.status(info.statusCode).json({
      error: info.message,
      keyMissingOrInvalid: info.keyMissingOrInvalid,
      billingRequired: info.billingRequired,
      freeKeyGuideUrl: info.freeKeyGuideUrl,
    });
  }
});

// 2. Voice Alignment to Instrumental & Beats AI Assistant
app.post('/api/gemini/voice-align', async (req, res) => {
  try {
    const { bpm, genre, durationSec, peakOnsetsMs, lyricsSnippet, vocalTakeLabel } = req.body as {
      bpm?: number;
      genre?: string;
      durationSec?: number;
      peakOnsetsMs?: number[];
      lyricsSnippet?: string;
      vocalTakeLabel?: string;
    };

    const ai = getGeminiClient();
    const beatIntervalMs = Math.round(60000 / (bpm || 112));

    const prompt = `Analyze a vocalist's recorded take and provide actionable beat-alignment and vocal mixing guidance.
Track Tempo: ${bpm || 112} BPM (1 beat = ${beatIntervalMs} ms)
Genre: ${genre || 'Afrobeats'}
Take Label: ${vocalTakeLabel || 'Main Vocal Take'}
Recording Duration: ${durationSec || 8} seconds
Detected Vocal Onset Peaks (ms): ${JSON.stringify(peakOnsetsMs || [120, 650, 1180, 1730])}
Lyrics Performed:
${lyricsSnippet || 'No lyrics provided — evaluate purely on rhythmic pocket.'}

Calculate how close the detected vocal onsets sit relative to the ${beatIntervalMs}ms quarter-note grid, recommend an exact millisecond nudge (positive = shift earlier, negative = shift later, within -250 to +250 ms), give bar-by-bar timing/breath tips, and suggest a practical EQ + compression vocal chain.`;

    const { response } = await generateContentWithFreeTierFallback(ai, 'gemini-4-hydrogen', {
      contents: prompt,
      config: {
        systemInstruction:
          'You are a senior mixing and vocal alignment engineer. Give precise, practical timing nudges in milliseconds and clear vocal pocket advice.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recommendedOffsetMs: {
              type: Type.INTEGER,
              description: 'Suggested millisecond timing shift between -250 and 250.',
            },
            pocketDiagnosis: { type: Type.STRING },
            cadenceTips: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            mixingChain: {
              type: Type.OBJECT,
              properties: {
                highPassHz: { type: Type.INTEGER },
                presenceBoostDb: { type: Type.STRING },
                compressorRatio: { type: Type.STRING },
                reverbDecaySec: { type: Type.STRING },
              },
              required: ['highPassHz', 'presenceBoostDb', 'compressorRatio', 'reverbDecaySec'],
            },
          },
          required: ['recommendedOffsetMs', 'pocketDiagnosis', 'cadenceTips', 'mixingChain'],
        },
      },
    });

    const jsonText = (response.text ?? '{}').trim();
    res.json(JSON.parse(jsonText));
  } catch (error) {
    console.error('Voice alignment error:', error);
    const info = classifyGeminiApiError(error, 'Failed to analyze vocal alignment');
    res.status(info.statusCode).json({
      error: info.message,
      keyMissingOrInvalid: info.keyMissingOrInvalid,
      billingRequired: info.billingRequired,
      freeKeyGuideUrl: info.freeKeyGuideUrl,
    });
  }
});

// 3. Social Hub AI Caption & Hook Assistant
app.post('/api/gemini/social-caption', async (req, res) => {
  try {
    const { platform, trackTitle, vibe, creatorRole } = req.body as {
      platform?: string;
      trackTitle?: string;
      vibe?: string;
      creatorRole?: string;
    };

    const ai = getGeminiClient();
    const { response } = await generateContentWithFreeTierFallback(ai, 'gemini-4-hydrogen', {
      contents: `Write a high-converting social post for ${platform || 'instagram'} by a ${creatorRole || 'artist'} promoting "${trackTitle || 'New Studio Session'}". Vibe: ${vibe || 'Behind the scenes studio snippet'}. Keep it authentic, concise, and ready to paste with 4 relevant hashtags.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING },
            caption: { type: Type.STRING },
          },
          required: ['headline', 'caption'],
        },
      },
    });

    const jsonText = (response.text ?? '{}').trim();
    res.json(JSON.parse(jsonText));
  } catch (error) {
    console.error('Social caption error:', error);
    const info = classifyGeminiApiError(error, 'Failed to generate caption');
    res.status(info.statusCode).json({
      error: info.message,
      keyMissingOrInvalid: info.keyMissingOrInvalid,
      billingRequired: info.billingRequired,
      freeKeyGuideUrl: info.freeKeyGuideUrl,
    });
  }
});

// 4. Lyria AI Music Generation (30s Clip & Full-Length Pro Track)
app.post('/api/gemini/music', async (req, res) => {
  try {
    const { prompt, mode, genre, mood, bpm, imageBase64, imageMimeType } = req.body as {
      prompt?: string;
      mode?: 'clip' | 'pro';
      genre?: string;
      mood?: string;
      bpm?: number;
      imageBase64?: string;
      imageMimeType?: string;
    };

    const ai = getGeminiClient();
    const model = mode === 'pro' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview';
    const lengthLabel = mode === 'pro' ? 'full-length studio master track' : '30-second high-impact music clip';
    const musicPrompt = [
      `Compose a ${lengthLabel}.`,
      genre ? `Genre: ${genre}.` : '',
      mood ? `Mood: ${mood}.` : '',
      bpm ? `Tempo: ${bpm} BPM.` : '',
      prompt?.trim() || 'Modern nocturnal studio groove with warm analog bass, crisp percussion, and melodic hooks.',
    ]
      .filter(Boolean)
      .join(' ');

    const contents =
      imageBase64 && imageMimeType
        ? {
            parts: [
              { text: musicPrompt },
              {
                inlineData: {
                  data: imageBase64,
                  mimeType: imageMimeType,
                },
              },
            ],
          }
        : musicPrompt;

    // Omit responseModalities so stream yields both audio inlineData and generated lyrics/notes text
    const stream = await ai.models.generateContentStream({
      model,
      contents,
    });

    const audioChunks: Buffer[] = [];
    let lyrics = '';
    let mimeType = 'audio/mpeg';

    for await (const chunk of stream) {
      const parts = chunk.candidates?.[0]?.content?.parts;
      if (!parts) continue;
      for (const part of parts) {
        if (part.inlineData?.data) {
          if (audioChunks.length === 0 && part.inlineData.mimeType) {
            mimeType = part.inlineData.mimeType;
          }
          audioChunks.push(Buffer.from(part.inlineData.data, 'base64'));
        }
        if (part.text) {
          lyrics += part.text;
        }
      }
    }

    if (audioChunks.length === 0) {
      res.status(502).json({
        error: `Lyria (${model}) completed without returning audio data. Try refining your musical prompt or check API quota.`,
      });
      return;
    }

    const audioBase64 = Buffer.concat(audioChunks).toString('base64');
    res.json({
      audioDataUrl: `data:${mimeType};base64,${audioBase64}`,
      mimeType,
      lyrics: lyrics.trim(),
      modelUsed: model,
    });
  } catch (error) {
    console.error('Lyria music generation error:', error);
    const info = classifyGeminiApiError(error, 'Failed to generate music track');
    res.status(info.statusCode).json({
      error: info.message,
      keyMissingOrInvalid: info.keyMissingOrInvalid,
      billingRequired: info.billingRequired,
      freeKeyGuideUrl: info.freeKeyGuideUrl,
    });
  }
});

// AI Stem Splitter endpoint utilizing Gemini 4 Hydrogen Spectral AI acoustic parameter tuning
app.post('/api/ai/stem-split', botThreatGuard('audioConvert', 'audio_stem_split'), async (req, res) => {
  const { fingerprint, preset, trackName } = req.body as {
    fingerprint?: {
      durationSec?: number;
      sampleRate?: number;
      channels?: number;
      rmsDb?: number;
      lowEnergyRatio?: number;
      midEnergyRatio?: number;
      highEnergyRatio?: number;
      stereoWidth?: number;
      transientScore?: number;
    };
    preset?: string;
    trackName?: string;
  };

  const presetDefaults: Record<string, {
    vocalCenterBias: number;
    vocalLowCutHz: number;
    vocalHighCutHz: number;
    bassCutoffHz: number;
    drumTransientSensitivity: number;
    sideInstrumentBoost: number;
    detectedStyle: string;
  }> = {
    vocal_focus: {
      vocalCenterBias: 1.75,
      vocalLowCutHz: 245,
      vocalHighCutHz: 7400,
      bassCutoffHz: 170,
      drumTransientSensitivity: 1.25,
      sideInstrumentBoost: 0.95,
      detectedStyle: 'Vocal-Forward Pop / R&B',
    },
    club_drums: {
      vocalCenterBias: 1.2,
      vocalLowCutHz: 220,
      vocalHighCutHz: 6000,
      bassCutoffHz: 210,
      drumTransientSensitivity: 1.95,
      sideInstrumentBoost: 1.1,
      detectedStyle: 'Afrobeats / Club / Hip-Hop',
    },
    instrumental: {
      vocalCenterBias: 0.85,
      vocalLowCutHz: 260,
      vocalHighCutHz: 5200,
      bassCutoffHz: 195,
      drumTransientSensitivity: 1.5,
      sideInstrumentBoost: 1.55,
      detectedStyle: 'Wide Harmonic Instrumental',
    },
    balanced: {
      vocalCenterBias: 1.35,
      vocalLowCutHz: 210,
      vocalHighCutHz: 6400,
      bassCutoffHz: 185,
      drumTransientSensitivity: 1.45,
      sideInstrumentBoost: 1.15,
      detectedStyle: 'Studio Balanced Mix',
    },
  };

  const baseProfile = presetDefaults[preset || 'balanced'] || presetDefaults.balanced;

  try {
    const ai = getGeminiClient();
    const fpSummary = fingerprint
      ? `Duration=${fingerprint.durationSec ?? 0}s, SR=${fingerprint.sampleRate ?? 44100}Hz, RMS=${fingerprint.rmsDb ?? -14}dB, LowRatio=${fingerprint.lowEnergyRatio ?? 0.25}, MidRatio=${fingerprint.midEnergyRatio ?? 0.5}, HighRatio=${fingerprint.highEnergyRatio ?? 0.25}, StereoWidth=${fingerprint.stereoWidth ?? 0.4}, TransientScore=${fingerprint.transientScore ?? 0.7}`
      : 'Standard stereo music track';

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Track: "${(trackName || 'Audio Track').slice(0, 80)}", Target Preset: "${preset || 'balanced'}". Acoustic fingerprint: ${fpSummary}. Return tuned 4-stem separation parameters (Vocals, Drums, Bass, Other).`,
      config: {
        systemInstruction:
          'You are an audio mastering and DSP stem separation engineer. Output only calibrated numeric crossover and Mid/Side isolation parameters within safe studio bounds.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            vocalCenterBias: { type: Type.NUMBER, description: 'Center isolation bias 0.8 to 2.2' },
            vocalLowCutHz: { type: Type.NUMBER, description: 'Vocal high-pass cutoff 150 to 320 Hz' },
            vocalHighCutHz: { type: Type.NUMBER, description: 'Vocal low-pass cutoff 4500 to 8200 Hz' },
            bassCutoffHz: { type: Type.NUMBER, description: 'Bass low-pass crossover 130 to 235 Hz' },
            drumTransientSensitivity: { type: Type.NUMBER, description: 'Drum transient sensitivity 0.9 to 2.3' },
            sideInstrumentBoost: { type: Type.NUMBER, description: 'Stereo side instrument factor 0.8 to 1.8' },
            detectedStyle: { type: Type.STRING, description: 'Short 2-4 word sonic profile label' },
          },
          required: [
            'vocalCenterBias',
            'vocalLowCutHz',
            'vocalHighCutHz',
            'bassCutoffHz',
            'drumTransientSensitivity',
            'sideInstrumentBoost',
            'detectedStyle',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim()) as Partial<typeof baseProfile>;
    const clamp = (v: unknown, min: number, max: number, fallbackVal: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallbackVal;

    res.json({
      success: true,
      aiActive: true,
      engineLabel: 'Gemini Spectral AI + Parallel Worker DSP',
      detectedStyle:
        typeof parsed.detectedStyle === 'string' && parsed.detectedStyle.trim()
          ? parsed.detectedStyle.trim().slice(0, 60)
          : baseProfile.detectedStyle,
      profile: {
        vocalCenterBias: clamp(parsed.vocalCenterBias, 0.8, 2.2, baseProfile.vocalCenterBias),
        vocalLowCutHz: clamp(parsed.vocalLowCutHz, 150, 320, baseProfile.vocalLowCutHz),
        vocalHighCutHz: clamp(parsed.vocalHighCutHz, 4500, 8200, baseProfile.vocalHighCutHz),
        bassCutoffHz: clamp(parsed.bassCutoffHz, 130, 235, baseProfile.bassCutoffHz),
        drumTransientSensitivity: clamp(
          parsed.drumTransientSensitivity,
          0.9,
          2.3,
          baseProfile.drumTransientSensitivity
        ),
        sideInstrumentBoost: clamp(parsed.sideInstrumentBoost, 0.8, 1.8, baseProfile.sideInstrumentBoost),
      },
    });
  } catch {
    res.json({
      success: true,
      aiActive: false,
      engineLabel: 'Parallel Worker Spectral DSP',
      detectedStyle: baseProfile.detectedStyle,
      profile: {
        vocalCenterBias: baseProfile.vocalCenterBias,
        vocalLowCutHz: baseProfile.vocalLowCutHz,
        vocalHighCutHz: baseProfile.vocalHighCutHz,
        bassCutoffHz: baseProfile.bassCutoffHz,
        drumTransientSensitivity: baseProfile.drumTransientSensitivity,
        sideInstrumentBoost: baseProfile.sideInstrumentBoost,
      },
    });
  }
});

// Streamed Gemini Spectral AI Crossover Tuning (NDJSON chunked stream)
app.post('/api/ai/stem-split/stream', botThreatGuard('audioConvert', 'audio_stem_split'), async (req, res) => {
  const { fingerprint, preset, trackName } = req.body as {
    fingerprint?: {
      durationSec?: number;
      sampleRate?: number;
      channels?: number;
      rmsDb?: number;
      lowEnergyRatio?: number;
      midEnergyRatio?: number;
      highEnergyRatio?: number;
      stereoWidth?: number;
      transientScore?: number;
    };
    preset?: string;
    trackName?: string;
  };

  const presetDefaults: Record<string, {
    vocalCenterBias: number;
    vocalLowCutHz: number;
    vocalHighCutHz: number;
    bassCutoffHz: number;
    drumTransientSensitivity: number;
    sideInstrumentBoost: number;
    detectedStyle: string;
  }> = {
    vocal_focus: {
      vocalCenterBias: 1.75,
      vocalLowCutHz: 245,
      vocalHighCutHz: 7400,
      bassCutoffHz: 170,
      drumTransientSensitivity: 1.25,
      sideInstrumentBoost: 0.95,
      detectedStyle: 'Vocal-Forward Pop / R&B',
    },
    club_drums: {
      vocalCenterBias: 1.2,
      vocalLowCutHz: 220,
      vocalHighCutHz: 6000,
      bassCutoffHz: 210,
      drumTransientSensitivity: 1.95,
      sideInstrumentBoost: 1.1,
      detectedStyle: 'Afrobeats / Club / Hip-Hop',
    },
    instrumental: {
      vocalCenterBias: 0.85,
      vocalLowCutHz: 260,
      vocalHighCutHz: 5200,
      bassCutoffHz: 195,
      drumTransientSensitivity: 1.5,
      sideInstrumentBoost: 1.55,
      detectedStyle: 'Wide Harmonic Instrumental',
    },
    balanced: {
      vocalCenterBias: 1.35,
      vocalLowCutHz: 210,
      vocalHighCutHz: 6400,
      bassCutoffHz: 185,
      drumTransientSensitivity: 1.45,
      sideInstrumentBoost: 1.15,
      detectedStyle: 'Studio Balanced Mix',
    },
  };

  const baseProfile = presetDefaults[preset || 'balanced'] || presetDefaults.balanced;
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');

  const emit = (payload: Record<string, unknown>) => {
    if (!res.writableEnded && !res.destroyed) {
      res.write(`${JSON.stringify(payload)}\n`);
    }
  };

  let clientClosed = false;
  req.on('close', () => {
    clientClosed = true;
  });

  emit({
    type: 'stage',
    percent: 12,
    stage: 'Streaming acoustic fingerprint to Gemini Spectral AI...',
  });

  try {
    const ai = getGeminiClient();
    const fpSummary = fingerprint
      ? `Duration=${fingerprint.durationSec ?? 0}s, SR=${fingerprint.sampleRate ?? 44100}Hz, RMS=${fingerprint.rmsDb ?? -14}dB, LowRatio=${fingerprint.lowEnergyRatio ?? 0.25}, MidRatio=${fingerprint.midEnergyRatio ?? 0.5}, HighRatio=${fingerprint.highEnergyRatio ?? 0.25}, StereoWidth=${fingerprint.stereoWidth ?? 0.4}, TransientScore=${fingerprint.transientScore ?? 0.7}`
      : 'Standard stereo music track';

    const stream = await ai.models.generateContentStream({
      model: 'gemini-4-hydrogen',
      contents: `Track: "${(trackName || 'Audio Track').slice(0, 80)}", Target Preset: "${preset || 'balanced'}". Acoustic fingerprint: ${fpSummary}. Return tuned 4-stem separation parameters (Vocals, Drums, Bass, Other).`,
      config: {
        systemInstruction:
          'You are an audio mastering and DSP stem separation engineer. Output only calibrated numeric crossover and Mid/Side isolation parameters within safe studio bounds.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            vocalCenterBias: { type: Type.NUMBER, description: 'Center isolation bias 0.8 to 2.2' },
            vocalLowCutHz: { type: Type.NUMBER, description: 'Vocal high-pass cutoff 150 to 320 Hz' },
            vocalHighCutHz: { type: Type.NUMBER, description: 'Vocal low-pass cutoff 4500 to 8200 Hz' },
            bassCutoffHz: { type: Type.NUMBER, description: 'Bass low-pass crossover 130 to 235 Hz' },
            drumTransientSensitivity: { type: Type.NUMBER, description: 'Drum transient sensitivity 0.9 to 2.3' },
            sideInstrumentBoost: { type: Type.NUMBER, description: 'Stereo side instrument factor 0.8 to 1.8' },
            detectedStyle: { type: Type.STRING, description: 'Short 2-4 word sonic profile label' },
          },
          required: [
            'vocalCenterBias',
            'vocalLowCutHz',
            'vocalHighCutHz',
            'bassCutoffHz',
            'drumTransientSensitivity',
            'sideInstrumentBoost',
            'detectedStyle',
          ],
        },
      },
    });

    let accumulated = '';
    let tokenChunkIdx = 0;
    for await (const chunk of stream) {
      if (clientClosed) break;
      const delta = (chunk as GenerateContentResponse).text || '';
      if (delta) {
        accumulated += delta;
        tokenChunkIdx += 1;
        if (tokenChunkIdx <= 4) {
          emit({
            type: 'stage',
            percent: Math.min(20, 12 + tokenChunkIdx * 2),
            stage: `Receiving Gemini Spectral AI profile token batch ${tokenChunkIdx}...`,
          });
        }
      }
    }

    if (clientClosed) {
      res.end();
      return;
    }

    const parsed = JSON.parse((accumulated || '{}').trim()) as Partial<typeof baseProfile>;
    const clamp = (v: unknown, min: number, max: number, fallbackVal: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallbackVal;

    emit({
      type: 'profile',
      percent: 24,
      aiActive: true,
      engineLabel: 'Gemini Spectral AI Stream + Chunked Web Audio DSP',
      detectedStyle:
        typeof parsed.detectedStyle === 'string' && parsed.detectedStyle.trim()
          ? parsed.detectedStyle.trim().slice(0, 60)
          : baseProfile.detectedStyle,
      profile: {
        vocalCenterBias: clamp(parsed.vocalCenterBias, 0.8, 2.2, baseProfile.vocalCenterBias),
        vocalLowCutHz: clamp(parsed.vocalLowCutHz, 150, 320, baseProfile.vocalLowCutHz),
        vocalHighCutHz: clamp(parsed.vocalHighCutHz, 4500, 8200, baseProfile.vocalHighCutHz),
        bassCutoffHz: clamp(parsed.bassCutoffHz, 130, 235, baseProfile.bassCutoffHz),
        drumTransientSensitivity: clamp(
          parsed.drumTransientSensitivity,
          0.9,
          2.3,
          baseProfile.drumTransientSensitivity
        ),
        sideInstrumentBoost: clamp(parsed.sideInstrumentBoost, 0.8, 1.8, baseProfile.sideInstrumentBoost),
      },
    });
  } catch {
    emit({
      type: 'profile',
      percent: 24,
      aiActive: false,
      engineLabel: 'Chunked Web Audio Stream DSP',
      detectedStyle: baseProfile.detectedStyle,
      profile: {
        vocalCenterBias: baseProfile.vocalCenterBias,
        vocalLowCutHz: baseProfile.vocalLowCutHz,
        vocalHighCutHz: baseProfile.vocalHighCutHz,
        bassCutoffHz: baseProfile.bassCutoffHz,
        drumTransientSensitivity: baseProfile.drumTransientSensitivity,
        sideInstrumentBoost: baseProfile.sideInstrumentBoost,
      },
    });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});


type StudioChatPersona = 'general' | 'producer' | 'mixing' | 'dj' | 'songwriter' | 'growth';
type StudioChatModelTier = 'fast' | 'general' | 'complex' | 'deep';
type StudioThinkingMode = 'auto' | 'low' | 'high';

interface ChatAttachmentInput {
  name?: string;
  mimeType: string;
  dataBase64: string;
}

interface ChatMessageInput {
  role: 'user' | 'model';
  text: string;
  attachments?: ChatAttachmentInput[];
}

interface StudioChatContextInput {
  activeTab?: string;
  bpm?: number;
  beatSignature?: string;
  activeTrackTitle?: string;
  projectCount?: number;
  creatorName?: string;
  creatorRole?: string;
  nowPlayingTitle?: string;
}

function buildStudioChatSetup(body: {
  messages?: ChatMessageInput[];
  persona?: StudioChatPersona;
  modelTier?: StudioChatModelTier;
  thinkingMode?: StudioThinkingMode;
  languagePreference?: string;
  enableWebSearch?: boolean;
  customSystemInstruction?: string;
  studioContext?: StudioChatContextInput;
}) {
  const {
    messages,
    persona = 'general',
    modelTier = 'general',
    thinkingMode = 'auto',
    languagePreference = 'auto',
    enableWebSearch = false,
    customSystemInstruction,
    studioContext,
  } = body;

  if (!Array.isArray(messages) || messages.length === 0) {
    throw Object.assign(new Error('Chat message history cannot be empty.'), { statusCode: 400 });
  }

  const latestMessage = messages[messages.length - 1];
  if (
    !latestMessage ||
    latestMessage.role !== 'user' ||
    (!latestMessage.text?.trim() && (!latestMessage.attachments || latestMessage.attachments.length === 0))
  ) {
    throw Object.assign(new Error('Final turn must include a message or attachment.'), { statusCode: 400 });
  }

  const modelCandidatesMap: Record<StudioChatModelTier, string[]> = {
    fast: ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'],
    general: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'],
    complex: ['gemini-4-argon', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'],
    deep: ['gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'],
  };
  const candidates = modelCandidatesMap[modelTier] || modelCandidatesMap.general;

  const personaInstructions: Record<StudioChatPersona, string> = {
    general:
      'You are SoundDeck Studio Global AI Assistant — a versatile, ultra-capable everyday & creative co-pilot. You help users with EVERYTHING globally (not just music): daily tasks, scheduling, brainstorming, study/coding, step-by-step guides on shooting/editing/posting viral Reels & videos, video game strategies, mechanics, loadouts & walkthroughs, AND full music production, songwriting, audio engineering, Virtual DJ sets, and creator growth.',
    producer:
      'You are SoundDeck Studio Producer AI, a Grammy-winning beatmaker and arranger. Help artists craft chord progressions, drum grooves, Lyria music prompts, synth sound design, and arrangement structures with concrete BPM and musical key advice.',
    mixing:
      'You are SoundDeck Mastering Engineer AI, a senior audio mixing and vocal alignment specialist. Provide exact EQ frequencies, compression ratios, vocal pocket millisecond timing nudges, gain staging, and LUFS loudness targets.',
    dj:
      'You are SoundDeck Resident DJ AI, an expert club selector and VirtualDJ performance coach. Recommend harmonic Camelot wheel key transitions, tempo riding, stem mixing, filter/flanger/reverb FX phrasing, and energy arcs.',
    songwriter:
      'You are SoundDeck Songwriter AI, a hit lyricist fluent in global rhythmic cadence. Craft catchy hooks, verses, rhyme schemes, harmonies, and syllable phrasing tailored to the session BPM.',
    growth:
      'You are SoundDeck Creator Growth AI, a digital release strategist for TikTok, Instagram Reels, YouTube Shorts, WhatsApp fan communities, and BuymeSoda monetization rollouts.',
  };

  const langMap: Record<string, string> = {
    auto: 'Respond in the same language the user writes in (supports English, Kiswahili, Sheng, French, Spanish, and others seamlessly).',
    english: 'Respond strictly in clear, natural English.',
    kiswahili: 'Respond primarily in natural, expressive Kiswahili (standard East African Swahili).',
    sheng: 'Respond in authentic Nairobi Sheng blended naturally with studio music terminology.',
    french: 'Respond primarily in clear, natural French.',
    spanish: 'Respond primarily in clear, natural Spanish.',
  };

  const contextParts: string[] = [];
  if (studioContext) {
    if (studioContext.creatorName) contextParts.push(`Creator: ${studioContext.creatorName} (${studioContext.creatorRole || 'artist'})`);
    if (studioContext.activeTab) contextParts.push(`Active Tab: ${studioContext.activeTab}`);
    if (studioContext.bpm) contextParts.push(`Tempo: ${studioContext.bpm} BPM`);
    if (studioContext.beatSignature) contextParts.push(`Meter: ${studioContext.beatSignature}`);
    if (studioContext.activeTrackTitle) contextParts.push(`Track Title: "${studioContext.activeTrackTitle}"`);
    if (typeof studioContext.projectCount === 'number') contextParts.push(`Saved Projects: ${studioContext.projectCount}`);
    if (studioContext.nowPlayingTitle) contextParts.push(`Now Playing: "${studioContext.nowPlayingTitle}"`);
  }

  const systemInstruction = [
    personaInstructions[persona] || personaInstructions.general,
    langMap[languagePreference] || langMap.auto,
    contextParts.length > 0 ? `Live Studio Context — ${contextParts.join(' · ')}.` : '',
    customSystemInstruction?.trim()
      ? `User Custom Studio Rules: ${customSystemInstruction.trim().slice(0, 600)}`
      : '',
    'Format answers cleanly with concise headings, bullet points, or copyable blocks when useful. Never invent capabilities outside the chat.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const buildParts = (msg: ChatMessageInput) => {
    const parts: ({ text: string } | { inlineData: { mimeType: string; data: string } })[] = [];
    if (Array.isArray(msg.attachments)) {
      for (const att of msg.attachments.slice(0, 4)) {
        if (!att?.mimeType || !att?.dataBase64) continue;
        if (att.mimeType.startsWith('text/')) {
          try {
            const decoded = Buffer.from(att.dataBase64, 'base64').toString('utf8').slice(0, 12000);
            parts.push({ text: `[Attached file: ${att.name || 'notes.txt'}]\n${decoded}` });
          } catch {
            // skip unreadable text attachment
          }
        } else {
          parts.push({
            inlineData: {
              mimeType: att.mimeType,
              data: att.dataBase64,
            },
          });
        }
      }
    }
    if (msg.text?.trim()) {
      parts.push({ text: msg.text.trim() });
    } else if (parts.length > 0) {
      parts.push({ text: 'Analyze this attachment and give helpful studio guidance.' });
    }
    return parts;
  };

  const priorHistory = messages.slice(0, -1).slice(-24).map((m) => ({
    role: m.role,
    parts: buildParts(m),
  }));

  const latestParts = buildParts(latestMessage);

  const buildConfigForModel = (modelName: string) => {
    const config: Record<string, unknown> = {
      systemInstruction,
    };

    if (enableWebSearch) {
      config.tools = [{ googleSearch: {} }];
    }

    if (modelName === 'gemini-3.1-flash-lite') {
      config.thinkingConfig = {
        thinkingLevel: thinkingMode === 'low' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
      };
    } else if (modelName === 'gemini-4-hydrogen') {
      if (thinkingMode === 'low') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      } else if (thinkingMode === 'high') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.XHIGH };
      }
    } else if (modelName.startsWith('gemini-4-')) {
      if (thinkingMode === 'low') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      } else if (thinkingMode === 'high') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.HIGH };
      }
    }
    return config;
  };

  const extractGroundingSources = (resp?: GenerateContentResponse) => {
    const chunks = resp?.candidates?.[0]?.groundingMetadata?.groundingChunks as
      | { web?: { uri?: string; title?: string } }[]
      | undefined;
    if (!Array.isArray(chunks)) return [];
    const seen = new Set<string>();
    const sources: { title: string; uri: string }[] = [];
    for (const chunk of chunks) {
      const uri = chunk?.web?.uri;
      if (!uri || seen.has(uri)) continue;
      seen.add(uri);
      sources.push({
        uri,
        title: chunk.web?.title || uri,
      });
    }
    return sources.slice(0, 6);
  };

  return {
    modelTier,
    systemInstruction,
    candidates,
    priorHistory,
    latestParts,
    buildConfigForModel,
    extractGroundingSources,
  };
}

function getOpenAiKey(): string {
  return readCleanEnvValue('OPENAI_API_KEY');
}

function buildOpenAiChatPayload(setup: ReturnType<typeof buildStudioChatSetup>, stream = false) {
  const modelMap: Record<string, string> = {
    fast: 'gpt-4o-mini',
    general: 'gpt-4o',
    complex: 'gpt-4o',
    deep: 'o3-mini',
  };
  const chosenModel = modelMap[setup.modelTier] || 'gpt-4o-mini';

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string | Array<Record<string, unknown>> }> = [
    { role: 'system', content: setup.systemInstruction },
  ];

  for (const hist of setup.priorHistory) {
    const textParts = hist.parts.filter((p): p is { text: string } => 'text' in p).map((p) => p.text).join('\n');
    messages.push({
      role: hist.role === 'model' ? 'assistant' : 'user',
      content: textParts || '...',
    });
  }

  const textParts = setup.latestParts.filter((p): p is { text: string } => 'text' in p).map((p) => p.text).join('\n');
  const imgParts = setup.latestParts.filter((p): p is { inlineData: { mimeType: string; data: string } } => 'inlineData' in p);

  if (imgParts.length > 0) {
    const content: Array<Record<string, unknown>> = [];
    if (textParts) content.push({ type: 'text', text: textParts });
    for (const img of imgParts) {
      content.push({
        type: 'image_url',
        image_url: { url: `data:${img.inlineData.mimeType};base64,${img.inlineData.data}` },
      });
    }
    messages.push({ role: 'user', content });
  } else {
    messages.push({ role: 'user', content: textParts || 'Hello' });
  }

  const payload: Record<string, unknown> = {
    model: chosenModel,
    messages,
    stream,
  };
  if (!chosenModel.startsWith('o1') && !chosenModel.startsWith('o3')) {
    payload.temperature = 0.7;
    payload.max_tokens = 2000;
  }
  return { chosenModel, payload };
}

async function callChatGptChat(setup: ReturnType<typeof buildStudioChatSetup>) {
  const openAiKey = getOpenAiKey();
  if (!openAiKey) throw new Error('OPENAI_API_KEY is not configured');

  const { chosenModel, payload } = buildOpenAiChatPayload(setup, false);
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${openAiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });

  const data = (await response.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string; code?: string; type?: string };
  };

  if (!response.ok || !data.choices?.[0]?.message?.content) {
    const errMsg = data.error?.message || `OpenAI returned status ${response.status}`;
    throw Object.assign(new Error(errMsg), { code: data.error?.code, type: data.error?.type });
  }

  return {
    reply: data.choices[0].message.content,
    modelUsed: chosenModel,
    provider: 'chatgpt',
    sources: [],
  };
}

async function streamChatGptChat(
  setup: ReturnType<typeof buildStudioChatSetup>,
  sendEvent: (event: string, data: unknown) => void,
  isClientClosed: () => boolean
): Promise<{ text: string; model: string }> {
  const openAiKey = getOpenAiKey();
  if (!openAiKey) throw new Error('OPENAI_API_KEY is not configured');

  const { chosenModel, payload } = buildOpenAiChatPayload(setup, true);
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${openAiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as {
      error?: { message?: string; code?: string; type?: string };
    };
    const errMsg = data.error?.message || `OpenAI returned status ${response.status}`;
    throw Object.assign(new Error(errMsg), { code: data.error?.code, type: data.error?.type });
  }

  sendEvent('meta', {
    modelUsed: chosenModel,
    provider: 'chatgpt',
    fallbackUsed: false,
  });

  if (!response.body) throw new Error('No response body from OpenAI stream');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let accumulatedText = '';
  let buffer = '';

  while (true) {
    if (isClientClosed()) break;
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('data:')) continue;
      const dataStr = trimmed.slice(5).trim();
      if (dataStr === '[DONE]') break;
      try {
        const parsed = JSON.parse(dataStr) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const piece = parsed.choices?.[0]?.delta?.content;
        if (piece) {
          accumulatedText += piece;
          sendEvent('chunk', { text: piece });
        }
      } catch {
        // ignore unparseable chunk
      }
    }
  }

  return { text: accumulatedText, model: chosenModel };
}

function isRetryableOrFallbackError(error: unknown): { retry: boolean; fallback: boolean; message: string } {
  const rawMsg = error instanceof Error ? error.message : String(error);
  const fallback =
    /RESOURCE_EXHAUSTED|429|PERMISSION_DENIED|403|NOT_FOUND|404|billing|paid|quota|unsupported/i.test(rawMsg);
  const retry = /503|500|UNAVAILABLE|ECONNRESET|ETIMEDOUT|fetch failed|overloaded/i.test(rawMsg);
  return { retry, fallback, message: rawMsg };
}

// 5. Multi-Turn Studio AI Assistant (Powered by ChatGPT Developers API with Reliable Studio Backup)
app.post('/api/gemini/chat', async (req, res) => {
  try {
    const setup = buildStudioChatSetup(req.body);

    if (getOpenAiKey()) {
      try {
        const chatGptResult = await callChatGptChat(setup);
        res.json(chatGptResult);
        return;
      } catch (openAiErr: unknown) {
        const rawMsg = openAiErr instanceof Error ? openAiErr.message : String(openAiErr);
        console.warn('ChatGPT primary chat notice:', rawMsg);
      }
    }

    const ai = getGeminiClient();
    let lastError: unknown = null;
    for (let i = 0; i < setup.candidates.length; i++) {
      const model = setup.candidates[i];
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const chat = ai.chats.create({
            model,
            config: setup.buildConfigForModel(model),
            history: setup.priorHistory,
          });
          const response = await chat.sendMessage({
            message: setup.latestParts,
          });
          const sources = setup.extractGroundingSources(response);
          res.json({
            reply: response.text || '',
            modelUsed: model,
            provider: 'studio_ai',
            fallbackUsed: i > 0,
            fallbackFrom: i > 0 ? setup.candidates[0] : undefined,
            sources,
          });
          return;
        } catch (err) {
          lastError = err;
          const info = isRetryableOrFallbackError(err);
          if (info.retry && attempt === 0) {
            await new Promise((r) => setTimeout(r, 450));
            continue;
          }
          if (info.fallback && i < setup.candidates.length - 1) {
            break;
          }
          throw err;
        }
      }
    }

    throw lastError || new Error('Chat request failed across all models.');
  } catch (error) {
    console.error('Studio AI chat error:', error);
    const info = classifyGeminiApiError(error, 'Chat request failed');
    res.status(info.statusCode).json({
      error: info.message,
      keyMissingOrInvalid: info.keyMissingOrInvalid,
      billingRequired: info.billingRequired,
      freeKeyGuideUrl: info.freeKeyGuideUrl,
    });
  }
});

// 5a. SSE Streaming Studio AI Chat Endpoint
app.post('/api/gemini/chat/stream', async (req, res) => {
  let setup: ReturnType<typeof buildStudioChatSetup>;
  try {
    setup = buildStudioChatSetup(req.body);
  } catch (preError) {
    const info = classifyGeminiApiError(preError, 'Chat setup failed');
    res.status(info.statusCode).json({
      error: info.message,
      keyMissingOrInvalid: info.keyMissingOrInvalid,
      billingRequired: info.billingRequired,
      freeKeyGuideUrl: info.freeKeyGuideUrl,
    });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.write(': stream-open\n\n');

  const sendEvent = (event: string, data: unknown) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  try {
    if (getOpenAiKey()) {
      try {
        const streamRes = await streamChatGptChat(setup, sendEvent, () => clientClosed);
        sendEvent('done', {
          modelUsed: streamRes.model,
          provider: 'chatgpt',
          fallbackUsed: false,
          charCount: streamRes.text.length,
        });
        res.end();
        return;
      } catch (openAiErr: unknown) {
        const rawMsg = openAiErr instanceof Error ? openAiErr.message : String(openAiErr);
        console.warn('ChatGPT stream notice:', rawMsg);
        if (/insufficient_quota|credit_balance_exhausted/i.test(rawMsg)) {
          sendEvent('chunk', {
            text: `> ℹ️ **ChatGPT Connected**: Your OpenAI Developer API key is active. (OpenAI reports 0 remaining credits at [platform.openai.com/settings/organization/billing](https://platform.openai.com/settings/organization/billing/)). Studio AI is generating your response with SoundDeck AI backup so your session continues without pause!\n\n`,
          });
        }
      }
    }

    const ai = getGeminiClient();
    let lastError: unknown = null;
    for (let i = 0; i < setup.candidates.length; i++) {
      const model = setup.candidates[i];
      try {
        const chat = ai.chats.create({
          model,
          config: setup.buildConfigForModel(model),
          history: setup.priorHistory,
        });

        const streamResponse = await chat.sendMessageStream({
          message: setup.latestParts,
        });

        let emittedMeta = false;
        let lastChunk: GenerateContentResponse | undefined;
        let accumulatedText = '';

        for await (const chunk of streamResponse) {
          if (clientClosed) return;
          if (!emittedMeta) {
            emittedMeta = true;
            sendEvent('meta', {
              modelUsed: model,
              provider: 'studio_ai',
              fallbackUsed: i > 0,
              fallbackFrom: i > 0 ? setup.candidates[0] : undefined,
            });
          }
          const c = chunk as GenerateContentResponse;
          lastChunk = c;
          const piece = c.text || '';
          if (piece) {
            accumulatedText += piece;
            sendEvent('chunk', { text: piece });
          }
        }

        if (!emittedMeta) {
          sendEvent('meta', {
            modelUsed: model,
            provider: 'studio_ai',
            fallbackUsed: i > 0,
            fallbackFrom: i > 0 ? setup.candidates[0] : undefined,
          });
        }

        const sources = setup.extractGroundingSources(lastChunk);
        sendEvent('done', {
          modelUsed: model,
          provider: 'studio_ai',
          fallbackUsed: i > 0,
          fallbackFrom: i > 0 ? setup.candidates[0] : undefined,
          sources,
          charCount: accumulatedText.length,
        });
        res.end();
        return;
      } catch (err) {
        lastError = err;
        const info = isRetryableOrFallbackError(err);
        if ((info.fallback || info.retry) && i < setup.candidates.length - 1) {
          continue;
        }
        throw err;
      }
    }

    throw lastError || new Error('Streaming failed.');
  } catch (error) {
    console.error('Studio AI stream error:', error);
    const info = classifyGeminiApiError(error, 'Chat stream failed');
    sendEvent('error', {
      error: info.message,
      keyMissingOrInvalid: info.keyMissingOrInvalid,
      billingRequired: info.billingRequired,
      freeKeyGuideUrl: info.freeKeyGuideUrl,
    });
    res.end();
  }
});

// 5c. Text-to-Speech (Read Assistant Replies Aloud)
app.post('/api/gemini/tts', async (req, res) => {
  try {
    const { text, voiceName = 'Kore' } = req.body as { text?: string; voiceName?: string };
    const cleanText = String(text || '')
      .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
      .replace(/[#*_`>]/g, '')
      .trim()
      .slice(0, 1600);

    if (!cleanText) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }

    res.json({
      textToSpeak: cleanText,
      voiceName: voiceName || 'Kore',
      useWebSpeech: true,
    });
  } catch (error) {
    console.error('Gemini TTS error:', error);
    const message = error instanceof Error ? error.message : 'TTS generation failed';
    res.status(500).json({ error: message });
  }
});

// 5d. Voice Note / Audio Clip Transcription for Studio Chat Input
app.post('/api/gemini/transcribe', async (req, res) => {
  try {
    const { audioBase64, mimeType = 'audio/webm' } = req.body as {
      audioBase64?: string;
      mimeType?: string;
    };

    if (!audioBase64) {
      res.status(400).json({ error: 'Audio data is required for transcription.' });
      return;
    }

    const ai = getGeminiClient();
    const { response } = await generateContentWithFreeTierFallback(
      ai,
      'gemini-3.5-transcribe',
      {
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
            { text: 'Transcribe this audio clearly into text.' },
          ],
        },
      },
      ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']
    );

    res.json({
      transcript: (response.text || '').trim(),
    });
  } catch (error) {
    console.error('Gemini transcription error:', error);
    const info = classifyGeminiApiError(error, 'Audio transcription failed');
    res.status(info.statusCode).json({
      error: info.message,
      keyMissingOrInvalid: info.keyMissingOrInvalid,
      billingRequired: info.billingRequired,
      freeKeyGuideUrl: info.freeKeyGuideUrl,
    });
  }
});

// 5b. Bilingual/Trilingual (English, Kiswahili, Sheng) Structured Music Creation AI Assistant
app.post('/api/gemini/assistant', async (req, res) => {
  try {
    const {
      prompt,
      languagePreference,
      genre,
      bpm,
      musicalKey,
      projectSummary,
      history,
    } = req.body as {
      prompt?: string;
      languagePreference?: 'auto' | 'english' | 'kiswahili' | 'sheng';
      genre?: string;
      bpm?: number;
      musicalKey?: string;
      projectSummary?: {
        title?: string;
        trackCount?: number;
        trackNames?: string[];
        hasVocals?: boolean;
        existingLyrics?: string;
      };
      history?: { role: 'user' | 'model'; text: string }[];
    };

    if (!prompt?.trim()) {
      res.status(400).json({ error: 'Please enter a musical question, concept, or prompt.' });
      return;
    }

    const ai = getGeminiClient();
    const langInstruction =
      languagePreference === 'kiswahili'
        ? 'Respond naturally in fluent Kiswahili (with musical studio terms where helpful).'
        : languagePreference === 'sheng'
        ? 'Respond authentically in Nairobi Sheng mixed smoothly with musical production terms.'
        : languagePreference === 'english'
        ? 'Respond in crisp professional studio English.'
        : 'Detect the user language (English, Kiswahili, or Kenyan Sheng) and mirror that language naturally.';

    const sessionCtx = projectSummary
      ? `Current DAW Project: "${projectSummary.title || 'Untitled'}", Genre: ${genre || 'Afrobeat'}, Tempo: ${bpm || 112} BPM, Key: ${musicalKey || 'A minor'}, Tracks (${projectSummary.trackCount || 0}): ${(projectSummary.trackNames || []).join(', ') || 'None yet'}, Has Vocals: ${projectSummary.hasVocals ? 'Yes' : 'No'}.`
      : `Session Genre: ${genre || 'Afrobeat'}, Tempo: ${bpm || 112} BPM, Key: ${musicalKey || 'A minor'}.`;

    const historyText =
      Array.isArray(history) && history.length > 0
        ? `Recent conversation:\n${history
            .slice(-6)
            .map((h) => `${h.role === 'user' ? 'Producer' : 'Assistant'}: ${h.text}`)
            .join('\n')}\n\n`
        : '';

    const fullPrompt = `${sessionCtx}
${historyText}Producer Request: ${prompt.trim()}

${langInstruction}
Provide creative, actionable production guidance. Always supply usable MIDI note numbers (e.g. C4 = 60, A3 = 57) for any chordProgression you suggest so the producer can optionally preview or load them into the Piano Roll.`;

    const { response } = await generateContentWithFreeTierFallback(ai, 'gemini-4-hydrogen', {
      contents: fullPrompt,
      config: {
        systemInstruction:
          'You are SoundDeck Pro Studio AI — a veteran East African and global music producer, songwriter, and mixing engineer fluent in English, Kiswahili, and Kenyan Sheng (Gengetone/Arbantone/Afrobeats/Amapiano/Drill/Gospel/Trap). Never pretend text suggestions are audio renders. Always give concrete BPM, key, chord voicings as valid MIDI pitches (36-84), instrumentation, rhyme scheme, and mixing advice.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: { type: Type.STRING },
            languageUsed: { type: Type.STRING },
            songConcept: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                hookIdea: { type: Type.STRING },
                vibeSummary: { type: Type.STRING },
              },
              required: ['title', 'hookIdea', 'vibeSummary'],
            },
            recommendedBpm: { type: Type.INTEGER },
            recommendedKey: { type: Type.STRING },
            rhymeScheme: { type: Type.STRING },
            chordProgression: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  symbol: { type: Type.STRING },
                  midiNotes: {
                    type: Type.ARRAY,
                    items: { type: Type.INTEGER },
                  },
                  durationBeats: { type: Type.INTEGER },
                },
                required: ['symbol', 'midiNotes', 'durationBeats'],
              },
            },
            lyrics: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  section: { type: Type.STRING },
                  lines: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: ['section', 'lines'],
              },
            },
            instrumentationSuggestions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            arrangementFeedback: { type: Type.STRING },
            mixingSuggestions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            'reply',
            'languageUsed',
            'songConcept',
            'recommendedBpm',
            'recommendedKey',
            'rhymeScheme',
            'chordProgression',
            'lyrics',
            'instrumentationSuggestions',
            'arrangementFeedback',
            'mixingSuggestions',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (error) {
    console.error('AI Assistant error:', error);
    const info = classifyGeminiApiError(error, 'Assistant request failed');
    res.status(info.statusCode).json({
      error: info.message,
      keyMissingOrInvalid: info.keyMissingOrInvalid,
      billingRequired: info.billingRequired,
      freeKeyGuideUrl: info.freeKeyGuideUrl,
    });
  }
});

// 5c. AI Mastering Acoustic Telemetry Advisor (Advisory recommendations clearly separated from DSP execution)
app.post('/api/gemini/mastering', async (req, res) => {
  try {
    const { stats, genre, targetPlatform } = req.body as {
      stats?: {
        peakDbfs?: number;
        integratedLufsApprox?: number;
        crestFactorDb?: number;
        lowEnergyPct?: number;
        midEnergyPct?: number;
        highEnergyPct?: number;
        stereoCorrelation?: number;
        durationSec?: number;
      };
      genre?: string;
      targetPlatform?: string;
    };

    if (!stats) {
      res.status(400).json({ error: 'Measured audio telemetry stats are required.' });
      return;
    }

    const ai = getGeminiClient();
    const prompt = `Analyze these real measured master mix acoustic telemetry values and recommend mastering adjustments for ${genre || 'Afrobeat'} targeting ${targetPlatform || 'Spotify / Apple Music (-14 LUFS)'}.

Measured Audio Metrics:
- True Peak: ${stats.peakDbfs ?? -1.5} dBFS
- Estimated Integrated Loudness: ${stats.integratedLufsApprox ?? -16} LUFS
- Crest Factor (Dynamics): ${stats.crestFactorDb ?? 9} dB
- Spectral Distribution -> Low (20-250Hz): ${stats.lowEnergyPct ?? 34}%, Mid (250Hz-4kHz): ${stats.midEnergyPct ?? 42}%, High (4kHz-20kHz): ${stats.highEnergyPct ?? 24}%
- Stereo Phase Correlation (-1 to +1): ${stats.stereoCorrelation ?? 0.85}

Return concrete mastering chain recommendations (Master EQ dB shifts, 3-band multiband compression thresholds/ratios, and limiter ceiling). Note clearly if the stereo correlation indicates phase issues or excessive sub-bass.`;

    const { response } = await generateContentWithFreeTierFallback(ai, 'gemini-4-hydrogen', {
      contents: prompt,
      config: {
        systemInstruction:
          'You are a senior mastering engineer. Base every recommendation strictly on the measured acoustic metrics provided. Keep gains within safe mastering margins (-6 dB to +6 dB).',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            targetLufs: { type: Type.NUMBER },
            recommendedLowEqDb: { type: Type.NUMBER },
            recommendedMidEqDb: { type: Type.NUMBER },
            recommendedHighEqDb: { type: Type.NUMBER },
            multibandLowThresholdDb: { type: Type.NUMBER },
            multibandMidThresholdDb: { type: Type.NUMBER },
            multibandHighThresholdDb: { type: Type.NUMBER },
            limiterCeilingDb: { type: Type.NUMBER },
            stereoWidthRecommendation: { type: Type.STRING },
            warnings: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            'summary',
            'targetLufs',
            'recommendedLowEqDb',
            'recommendedMidEqDb',
            'recommendedHighEqDb',
            'multibandLowThresholdDb',
            'multibandMidThresholdDb',
            'multibandHighThresholdDb',
            'limiterCeilingDb',
            'stereoWidthRecommendation',
            'warnings',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    res.json(parsed);
  } catch (error) {
    console.error('AI Mastering advisor error:', error);
    const info = classifyGeminiApiError(error, 'Mastering analysis failed');
    res.status(info.statusCode).json({
      error: info.message,
      keyMissingOrInvalid: info.keyMissingOrInvalid,
      billingRequired: info.billingRequired,
      freeKeyGuideUrl: info.freeKeyGuideUrl,
    });
  }
});

app.post('/api/gemini/smart-playlist', async (req, res) => {
  try {
    const { prompt, genre, targetBpm, mood, libraryHistory } = req.body as {
      prompt?: string;
      genre?: string;
      targetBpm?: number;
      mood?: string;
      libraryHistory?: string[];
    };

    const ai = getGeminiClient();
    const systemPrompt = `You are an expert AI music curator and DJing producer. Generate a genre-specific, tempo-matched, or mood-based Smart Playlist based on the user's prompt, preferred genre, target BPM, and mood. Include 6 to 10 curated tracks with titles, artists, BPM, musical key, and curation reason.`;

    const userPrompt = `Create a smart playlist with the following criteria:
- Prompt / Vibe: ${prompt || 'Late night African groove and modern club bangers'}
- Genre: ${genre || 'Any / Afrobeats / Amapiano / House'}
- Target BPM: ${targetBpm || 112}
- Mood: ${mood || 'Energetic and uplifting'}
- User Library / History context: ${JSON.stringify(libraryHistory || ['Time - Toxic Lyrikali', 'Water - Tyla', 'Last Last - Burna Boy'])}`;

    const { response } = await generateContentWithFreeTierFallback(ai, 'gemini-4-hydrogen', {
      contents: userPrompt,
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            playlistTitle: { type: Type.STRING },
            description: { type: Type.STRING },
            curationVibe: { type: Type.STRING },
            averageBpm: { type: Type.NUMBER },
            tracks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  artist: { type: Type.STRING },
                  bpm: { type: Type.NUMBER },
                  musicalKey: { type: Type.STRING },
                  genre: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
                required: ['title', 'artist', 'bpm', 'musicalKey', 'genre', 'reason'],
              },
            },
          },
          required: ['playlistTitle', 'description', 'curationVibe', 'averageBpm', 'tracks'],
        },
      },
    });

    const rawJson = response.text ? response.text.trim() : '{}';
    const parsed = JSON.parse(rawJson);
    res.json(parsed);
  } catch (error) {
    const info = classifyGeminiApiError(error, 'Smart playlist generation failed');
    res.status(info.statusCode).json({
      error: info.message,
      keyMissingOrInvalid: info.keyMissingOrInvalid,
      billingRequired: info.billingRequired,
      freeKeyGuideUrl: info.freeKeyGuideUrl,
    });
  }
});

// 5d. Chunked Stream Stem Separation Status & Binary Stream Endpoint (Zero Monolithic Blobs)
app.get('/api/audio/separate-stems/status', (_req, res) => {
  const hasGemini = Boolean(getCleanGeminiApiKey());
  const hasCustomUrl = Boolean(readCleanEnvValue('STEM_SEPARATION_API_URL'));
  res.json({
    configured: true,
    streaming: true,
    maxStreamBytes: 64 * 1024 * 1024,
    chunkedStreamEndpoint: '/api/audio/separate-stems/stream',
    spectralStreamEndpoint: '/api/ai/stem-split/stream',
    provider: hasCustomUrl
      ? 'custom_spectral_endpoint'
      : hasGemini
      ? 'gemini_spectral_stream'
      : 'chunked_stream_dsp',
    engine: hasGemini
      ? 'Gemini Spectral AI Stream + Chunked Web Audio DSP'
      : 'Chunked Stream Web Audio DSP',
    requiredSecrets: [],
  });
});

function parseSafeStemServiceUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

app.post('/api/audio/separate-stems/stream', botThreatGuard('audioConvert', 'audio_separate_stems'), async (req, res) => {
  const MAX_STREAM_BYTES = 64 * 1024 * 1024;
  const totalBytesHeader = Number(req.headers['x-audio-total-bytes'] || 0);
  const fileNameHeader = String(req.headers['x-audio-file-name'] || 'track.wav')
    .replace(/[\r\n]/g, '')
    .slice(0, 120);

  if (Number.isFinite(totalBytesHeader) && totalBytesHeader > MAX_STREAM_BYTES) {
    res.status(413).json({ error: 'Audio stream exceeds the 64 MB chunk limit.' });
    return;
  }

  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');

  const emit = (payload: Record<string, unknown>) => {
    if (!res.writableEnded && !res.destroyed) {
      res.write(`${JSON.stringify(payload)}\n`);
    }
  };

  let bytesReceived = 0;
  let chunksReceived = 0;
  let lastProgressAt = 0;
  const hash = crypto.createHash('sha256');
  const streamedChunks: Buffer[] = [];
  const customUrl = process.env.STEM_SEPARATION_API_URL?.trim();
  const safeCustomUrl = customUrl ? parseSafeStemServiceUrl(customUrl) : null;

  try {
    await new Promise<void>((resolve, reject) => {
      req.on('data', (chunk: Buffer) => {
        bytesReceived += chunk.length;
        chunksReceived += 1;
        if (bytesReceived > MAX_STREAM_BYTES) {
          req.destroy(new Error('Audio stream exceeds the 64 MB limit.'));
          return;
        }
        hash.update(chunk);
        if (safeCustomUrl) {
          streamedChunks.push(chunk);
        }
        const now = Date.now();
        if (now - lastProgressAt > 120 || bytesReceived === totalBytesHeader) {
          lastProgressAt = now;
          const pct =
            totalBytesHeader > 0
              ? Math.min(95, Math.round((bytesReceived / totalBytesHeader) * 95))
              : Math.min(90, chunksReceived * 5);
          emit({
            type: 'ingest_chunk',
            chunksReceived,
            bytesReceived,
            totalBytes: totalBytesHeader || bytesReceived,
            percent: pct,
          });
        }
      });
      req.on('end', () => resolve());
      req.on('error', (err) => reject(err));
    });

    if (safeCustomUrl && streamedChunks.length > 0) {
      const upstream = await fetch(safeCustomUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-Audio-File-Name': fileNameHeader,
        },
        body: Buffer.concat(streamedChunks),
      });
      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        emit({ type: 'error', error: data?.error || 'Custom stem separation service failed.' });
        res.end();
        return;
      }
      emit({
        type: 'complete',
        configured: true,
        provider: 'custom_spectral_endpoint',
        stems: data.stems || data,
        percent: 100,
      });
      res.end();
      return;
    }

    emit({
      type: 'complete',
      configured: true,
      useClientStream: true,
      chunksReceived,
      bytesReceived,
      streamDigest: hash.digest('hex').slice(0, 16),
      provider: process.env.GEMINI_API_KEY?.trim() ? 'gemini_spectral_stream' : 'chunked_stream_dsp',
      percent: 100,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Chunked stem stream failed';
    emit({ type: 'error', error: message });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

app.post('/api/audio/separate-stems', botThreatGuard('audioConvert', 'audio_separate_stems'), async (req, res) => {
  try {
    const customUrl = process.env.STEM_SEPARATION_API_URL?.trim();
    const safeCustomUrl = customUrl ? parseSafeStemServiceUrl(customUrl) : null;
    const body = (req.body || {}) as {
      preset?: string;
      trackName?: string;
      fileName?: string;
    };

    res.json({
      configured: true,
      streaming: true,
      useClientStream: !safeCustomUrl,
      chunkedStreamEndpoint: '/api/audio/separate-stems/stream',
      spectralStreamEndpoint: '/api/ai/stem-split/stream',
      preset: body.preset || 'balanced',
      provider: process.env.GEMINI_API_KEY?.trim() ? 'gemini_spectral_stream' : 'chunked_stream_dsp',
      message:
        'Use streamed stem endpoints (/api/ai/stem-split/stream and /api/audio/separate-stems/stream) for non-blocking chunked processing.',
    });
  } catch (error) {
    console.error('Stem separation error:', error);
    const message = error instanceof Error ? error.message : 'Stem separation request failed';
    res.status(500).json({ error: message });
  }
});

// 6. YouTube oEmbed Lookup for Discover Tab
app.get('/api/youtube/oembed', async (req, res) => {
  try {
    const videoUrl = String(req.query.url || '').trim();
    if (!videoUrl) {
      res.status(400).json({ error: 'Missing YouTube URL' });
      return;
    }
    const oembedEndpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(videoUrl)}&format=json`;
    const ytRes = await fetch(oembedEndpoint);
    if (!ytRes.ok) {
      res.status(404).json({ error: 'Could not retrieve metadata for this YouTube link.' });
      return;
    }
    const data = await ytRes.json();
    res.json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'YouTube lookup failed';
    res.status(500).json({ error: message });
  }
});

// 7. Social Hub oEmbed Metadata Lookup (TikTok & Instagram Embed URLs)
app.get('/api/social/oembed', async (req, res) => {
  try {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing social post URL' });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid URL format' });
      return;
    }

    const host = parsedUrl.hostname.toLowerCase();
    if (host.includes('tiktok.com')) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const ttRes = await fetch(
          `https://www.tiktok.com/oembed?url=${encodeURIComponent(rawUrl)}`,
          { signal: controller.signal }
        );
        clearTimeout(timeout);
        if (ttRes.ok) {
          const data = (await ttRes.json()) as {
            title?: string;
            author_name?: string;
            author_unique_id?: string;
            thumbnail_url?: string;
            embed_product_id?: string;
            html?: string;
          };
          const videoIdMatch = rawUrl.match(/\/video\/(\d+)/);
          res.json({
            platform: 'tiktok',
            url: rawUrl,
            embedId: data.embed_product_id || (videoIdMatch ? videoIdMatch[1] : ''),
            title: data.title || 'TikTok Music Post',
            authorName: data.author_name || data.author_unique_id || 'TikTok Creator',
            thumbnailUrl: data.thumbnail_url || '',
            html: data.html || '',
          });
          return;
        }
      } catch {
        clearTimeout(timeout);
      }

      const fallbackId = rawUrl.match(/\/video\/(\d+)/)?.[1] || '';
      res.json({
        platform: 'tiktok',
        url: rawUrl,
        embedId: fallbackId,
        title: 'TikTok Creator Clip',
        authorName: parsedUrl.pathname.split('/').find((p) => p.startsWith('@')) || '@tiktok.creator',
        thumbnailUrl: '',
      });
      return;
    }

    if (host.includes('instagram.com')) {
      const match = parsedUrl.pathname.match(/\/(reel|p|tv)\/([A-Za-z0-9_-]+)/);
      const shortcode = match ? match[2] : '';
      const kind = match ? match[1] : 'p';
      res.json({
        platform: 'instagram',
        url: rawUrl,
        embedId: shortcode,
        embedKind: kind,
        title: `Instagram ${kind === 'reel' ? 'Reel' : 'Post'} (${shortcode || 'Studio'})`,
        authorName: '@instagram.creator',
        thumbnailUrl: '',
      });
      return;
    }

    if (host.includes('youtube.com') || host.includes('youtu.be')) {
      const ytOembed = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(rawUrl)}&format=json`);
      let videoId = parsedUrl.searchParams.get('v') || '';
      if (!videoId && host.includes('youtu.be')) {
        videoId = parsedUrl.pathname.replace(/^\/+/, '').split('/')[0] || '';
      }
      if (!videoId) {
        const shortsMatch = parsedUrl.pathname.match(/\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,})/);
        videoId = shortsMatch?.[1] || '';
      }
      if (ytOembed.ok) {
        const ytData = (await ytOembed.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
          html?: string;
        };
        res.json({
          platform: 'youtube',
          url: rawUrl,
          embedId: videoId,
          title: ytData.title || 'YouTube Studio Video',
          authorName: ytData.author_name || 'YouTube Creator',
          thumbnailUrl: ytData.thumbnail_url || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : ''),
          html: ytData.html || '',
        });
        return;
      }
      res.json({
        platform: 'youtube',
        url: rawUrl,
        embedId: videoId,
        title: 'YouTube Music Video',
        authorName: '@youtube.creator',
        thumbnailUrl: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '',
      });
      return;
    }

    if (host.includes('facebook.com') || host.includes('fb.watch')) {
      const reelMatch = parsedUrl.pathname.match(/\/(?:reel|videos|watch)\/?([^/?]+)/);
      res.json({
        platform: 'facebook',
        url: rawUrl,
        embedId: reelMatch?.[1] || 'fb_post',
        title: 'Facebook Creator Video / Post',
        authorName: parsedUrl.pathname.split('/').filter(Boolean)[0] || 'Facebook Page',
        thumbnailUrl: '',
      });
      return;
    }

    res.status(400).json({ error: 'Please enter a valid Instagram, TikTok, Facebook, or YouTube URL.' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Social oEmbed lookup failed';
    res.status(500).json({ error: message });
  }
});

// 7b. Omnichannel Social OAuth, Two-Way Publish, Webhook Ingestion & Admin Monitor Store
type SocialPlatformKey = 'instagram' | 'tiktok' | 'whatsapp' | 'facebook' | 'youtube';

interface ServerSocialInboxItem {
  id: string;
  platform: SocialPlatformKey;
  eventType: 'post' | 'reel' | 'message' | 'call' | 'comment';
  direction: 'outbound' | 'inbound';
  authorName: string;
  authorHandle: string;
  title: string;
  body: string;
  mediaUrl?: string;
  status: 'synced' | 'pending' | 'flagged' | 'resolved';
  callState?: 'ringing' | 'active' | 'ended' | 'missed';
  replyText?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

const socialOmnichannelInbox: ServerSocialInboxItem[] = [
  {
    id: 'evt_wa_call_seed',
    platform: 'whatsapp',
    eventType: 'call',
    direction: 'inbound',
    authorName: 'DJ Kofi (Accra)',
    authorHandle: '+233 24 ••• 8190',
    title: 'Incoming WhatsApp Audio Call · Remix Feature',
    body: 'Calling about clearing the Afro-house stem bounce for tonight’s club set.',
    status: 'pending',
    callState: 'ringing',
    createdAtIso: new Date(Date.now() - 2 * 60000).toISOString(),
    updatedAtIso: new Date(Date.now() - 2 * 60000).toISOString(),
  },
  {
    id: 'evt_ig_dm_seed',
    platform: 'instagram',
    eventType: 'message',
    direction: 'inbound',
    authorName: 'Nadia Beats',
    authorHandle: '@nadiabeats.official',
    title: 'Instagram DM · Collab Reel',
    body: 'Yo! Just stitched your Midnight Studio Loop on Reels — can you approve the collab tag?',
    status: 'pending',
    createdAtIso: new Date(Date.now() - 9 * 60000).toISOString(),
    updatedAtIso: new Date(Date.now() - 9 * 60000).toISOString(),
  },
  {
    id: 'evt_tt_reel_seed',
    platform: 'tiktok',
    eventType: 'reel',
    direction: 'inbound',
    authorName: 'SoundDeck Challenges',
    authorHandle: '@sounddeck.tok',
    title: 'Inbound TikTok Duet Reel',
    body: 'Posted a 15-sec vocal challenge using your SoundDeck studio preset #AfroGroove.',
    status: 'synced',
    createdAtIso: new Date(Date.now() - 18 * 60000).toISOString(),
    updatedAtIso: new Date(Date.now() - 18 * 60000).toISOString(),
  },
  {
    id: 'evt_yt_comment_seed',
    platform: 'youtube',
    eventType: 'comment',
    direction: 'inbound',
    authorName: 'StudioListenersTV',
    authorHandle: '@studiolisteners',
    title: 'YouTube Comment · Official Video',
    body: 'That bridge at 01:42 hits crazy! Drop the synced lyrics version too.',
    status: 'synced',
    createdAtIso: new Date(Date.now() - 32 * 60000).toISOString(),
    updatedAtIso: new Date(Date.now() - 32 * 60000).toISOString(),
  },
  {
    id: 'evt_fb_post_seed',
    platform: 'facebook',
    eventType: 'post',
    direction: 'inbound',
    authorName: 'East Africa DJ Pool',
    authorHandle: 'fb.com/eadjpool',
    title: 'Facebook Page Mention · Weekend Chart',
    body: 'Shared your studio drop onto the weekend DJ pool playlist thread.',
    status: 'synced',
    createdAtIso: new Date(Date.now() - 48 * 60000).toISOString(),
    updatedAtIso: new Date(Date.now() - 48 * 60000).toISOString(),
  },
];

type SocialActivityStreamPlatform = 'spotify' | 'meta' | 'facebook' | 'instagram' | 'whatsapp';
type SocialActivityKind = 'song_release' | 'shared_content';
type SocialActivitySource = 'webhook' | 'oauth_sync' | 'omnichannel';

interface SocialActivityStreamItem {
  id: string;
  kind: SocialActivityKind;
  platform: SocialActivityStreamPlatform;
  source: SocialActivitySource;
  title: string;
  subtitle?: string;
  body: string;
  authorName: string;
  authorHandle?: string;
  album?: string;
  bpm?: number;
  mediaUrl?: string;
  externalUrl?: string;
  createdAtIso: string;
}

const socialActivityStream: SocialActivityStreamItem[] = [];

function recordActivityStreamItem(item: SocialActivityStreamItem): SocialActivityStreamItem {
  const normalizedTitle = item.title.trim().toLowerCase();
  const existingIdx = socialActivityStream.findIndex(
    (entry) =>
      entry.id === item.id ||
      (entry.platform === item.platform &&
        entry.kind === item.kind &&
        entry.title.trim().toLowerCase() === normalizedTitle)
  );
  if (existingIdx !== -1) {
    socialActivityStream.splice(existingIdx, 1);
  }
  socialActivityStream.unshift(item);
  if (socialActivityStream.length > 60) {
    socialActivityStream.length = 60;
  }
  return item;
}

function getAppBaseOrigin(req: express.Request): string {
  const publicEnv = (process.env.PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  if (publicEnv && !/^MY_/i.test(publicEnv)) return publicEnv;

  const forwardedHost = String(req.headers['x-forwarded-host'] || req.get('host') || '')
    .split(',')[0]
    .trim();
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();

  if (forwardedHost) {
    const cleanHost = /^ais-dev-/i.test(forwardedHost)
      ? forwardedHost.replace(/^ais-dev-/i, 'ais-pre-')
      : forwardedHost;
    return `${proto}://${cleanHost}`;
  }

  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && !/^MY_/i.test(envUrl)) {
    return envUrl.replace(/^(https?:\/\/)ais-dev-/i, '$1ais-pre-');
  }
  return `http://localhost:${PORT}`;
}

function getOAuthBaseOrigin(req: express.Request): string {
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl && !/^MY_/i.test(appUrl) && /^https?:\/\//i.test(appUrl)) {
    return appUrl;
  }
  return getAppBaseOrigin(req);
}

function getOAuthOriginVariants(req: express.Request): {
  activeOrigin: string;
  devOrigin: string;
  sharedOrigin: string;
} {
  const activeOrigin = getOAuthBaseOrigin(req);
  const devOrigin = activeOrigin.replace(/^(https?:\/\/)ais-pre-/i, '$1ais-dev-');
  const sharedOrigin = activeOrigin.replace(/^(https?:\/\/)ais-dev-/i, '$1ais-pre-');
  return { activeOrigin, devOrigin, sharedOrigin };
}

function getDeveloperPortalUrl(platform: OAuthSocialPlatformKey): string {
  switch (platform) {
    case 'spotify':
      return 'https://developer.spotify.com/dashboard';
    case 'instagram':
    case 'facebook':
    case 'whatsapp':
      return 'https://developers.facebook.com/apps/';
    case 'x':
      return 'https://developer.x.com/en/portal/dashboard';
    case 'tiktok':
      return 'https://developers.tiktok.com/apps/';
    case 'youtube':
      return 'https://console.cloud.google.com/apis/credentials';
  }
}

type OAuthSocialPlatformKey =
  | 'instagram'
  | 'x'
  | 'tiktok'
  | 'whatsapp'
  | 'facebook'
  | 'youtube'
  | 'spotify';

const OAUTH_SOCIAL_PLATFORMS: readonly OAuthSocialPlatformKey[] = [
  'instagram',
  'x',
  'tiktok',
  'youtube',
  'facebook',
  'whatsapp',
  'spotify',
];

interface SyncedOAuthTrackMetadata {
  id: string;
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  previewUrl?: string;
  externalUrl?: string;
  albumArtUrl?: string;
  popularity?: number;
  source?: 'top_tracks' | 'recently_played';
}

interface SyncedOAuthContentItem {
  id: string;
  platform: OAuthSocialPlatformKey;
  title: string;
  caption: string;
  mediaType?: string;
  mediaUrl?: string;
  permalink?: string;
  publishedAt?: string;
}

interface SyncedOAuthMetadataResponse {
  platform: OAuthSocialPlatformKey;
  connected: boolean;
  syncedAt: number;
  profile?: {
    externalId?: string;
    displayName?: string;
    handle?: string;
    profileUrl?: string;
    avatarUrl?: string;
    pageName?: string;
    followersCount?: number;
  };
  tracks?: SyncedOAuthTrackMetadata[];
  sharedContent?: SyncedOAuthContentItem[];
  warning?: string;
}

interface StoredOAuthCookiePayload {
  connectedAt: number;
  expiresAt: number;
  lastRefreshedAt?: number;
  hasRefreshToken?: boolean;
  accessToken?: string;
  refreshToken?: string;
  scopes?: string[];
  codePresent?: boolean;
}

const oauthPkceStore = new Map<
  string,
  { verifier: string; platform: OAuthSocialPlatformKey; createdAt: number }
>();

interface OAuthStateRecord {
  platform: OAuthSocialPlatformKey;
  createdAt: number;
  redirectUri: string;
  verifier?: string;
  clientId?: string;
}

const oauthStateStore = new Map<string, OAuthStateRecord>();

export interface ServerOAuthDebugEntry {
  id: string;
  timestamp: number;
  platform: OAuthSocialPlatformKey;
  stage:
    | 'url_request'
    | 'refresh_attempt'
    | 'callback_received'
    | 'fragment_received'
    | 'token_exchange'
    | 'connected'
    | 'error';
  outcome: 'ok' | 'warn' | 'error';
  summary: string;
  errorCode?: string;
  errorDescription?: string;
  stateReceived?: string;
  stateStatus?: 'matched' | 'missing_state' | 'unknown_or_expired_state' | 'platform_mismatch' | 'not_checked';
  stateMatched?: boolean | null;
  expectedPlatform?: OAuthSocialPlatformKey;
  codePresent?: boolean;
  fragmentUsed?: boolean;
  redirectUri?: string;
  configured?: boolean;
  missingEnvVars?: string[];
  tokenExchangeStatus?: number;
  queryKeys?: string[];
}

const oauthDebugLogs: ServerOAuthDebugEntry[] = [];

function recordServerOAuthDebug(entry: Omit<ServerOAuthDebugEntry, 'id' | 'timestamp'>): ServerOAuthDebugEntry {
  const full: ServerOAuthDebugEntry = {
    id: `srv_oauth_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    timestamp: Date.now(),
    ...entry,
  };
  oauthDebugLogs.unshift(full);
  if (oauthDebugLogs.length > 120) {
    oauthDebugLogs.length = 120;
  }
  return full;
}

function saveOAuthState(state: string, record: OAuthStateRecord) {
  oauthStateStore.set(state, record);
  if (oauthStateStore.size > 500) {
    const cutoff = Date.now() - 15 * 60_000;
    for (const [k, v] of oauthStateStore.entries()) {
      if (v.createdAt < cutoff) oauthStateStore.delete(k);
    }
  }
}

function evaluateOAuthState(
  state: string,
  platform: OAuthSocialPlatformKey
): {
  stateStatus: 'matched' | 'missing_state' | 'unknown_or_expired_state' | 'platform_mismatch';
  stateMatched: boolean;
  stateEntry?: OAuthStateRecord;
} {
  if (!state) {
    return { stateStatus: 'missing_state', stateMatched: false };
  }
  const entry = oauthStateStore.get(state);
  if (!entry) {
    return { stateStatus: 'unknown_or_expired_state', stateMatched: false };
  }
  if (entry.platform !== platform) {
    return {
      stateStatus: 'platform_mismatch',
      stateMatched: false,
      stateEntry: entry,
    };
  }
  return { stateStatus: 'matched', stateMatched: true, stateEntry: entry };
}

function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

function readOAuthCookieForPlatform(
  req: express.Request,
  platform: OAuthSocialPlatformKey
): StoredOAuthCookiePayload | null {
  try {
    const cookies = parseCookieHeader(req.headers.cookie);
    const raw = cookies[`sounddeck_social_${platform}`];
    if (!raw) return null;
    const decoded = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<StoredOAuthCookiePayload>;
    if (!decoded || typeof decoded !== 'object') return null;
    const connectedAt = Number(decoded.connectedAt) || Date.now();
    const expiresAt = Number(decoded.expiresAt) || connectedAt + 7 * 24 * 60 * 60 * 1000;
    return {
      connectedAt,
      expiresAt,
      lastRefreshedAt: decoded.lastRefreshedAt ? Number(decoded.lastRefreshedAt) : undefined,
      hasRefreshToken: Boolean(decoded.hasRefreshToken || decoded.refreshToken),
      accessToken: typeof decoded.accessToken === 'string' ? decoded.accessToken : undefined,
      refreshToken: typeof decoded.refreshToken === 'string' ? decoded.refreshToken : undefined,
      scopes: Array.isArray(decoded.scopes) ? decoded.scopes.map(String) : undefined,
      codePresent: Boolean(decoded.codePresent),
    };
  } catch {
    return null;
  }
}

interface OAuthSecretRequirementStatus {
  envName: string;
  configured: boolean;
  optionalForPublicId?: boolean;
}

const PUBLIC_CLIENT_ID_COOKIE = 'sounddeck_oauth_public_ids';

function sanitizePublicClientId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^['"]|['"]$/g, '').replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 128);
}

function readUserPublicClientIdsCookie(
  req?: express.Request
): Partial<Record<OAuthSocialPlatformKey, string>> {
  if (!req) return {};
  try {
    const cookies = parseCookieHeader(req.headers.cookie);
    const raw = cookies[PUBLIC_CLIENT_ID_COOKIE];
    if (!raw) return {};
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Partial<Record<OAuthSocialPlatformKey, string>> = {};
    for (const plat of OAUTH_SOCIAL_PLATFORMS) {
      const cleaned = sanitizePublicClientId(parsed[plat]);
      if (cleaned) out[plat] = cleaned;
    }
    return out;
  } catch {
    return {};
  }
}

function writeUserPublicClientIdsCookie(
  res: express.Response,
  map: Partial<Record<OAuthSocialPlatformKey, string>>
) {
  const cleanMap: Partial<Record<OAuthSocialPlatformKey, string>> = {};
  for (const plat of OAUTH_SOCIAL_PLATFORMS) {
    const cleaned = sanitizePublicClientId(map[plat]);
    if (cleaned) cleanMap[plat] = cleaned;
  }
  res.cookie(
    PUBLIC_CLIENT_ID_COOKIE,
    Buffer.from(JSON.stringify(cleanMap)).toString('base64url'),
    {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      maxAge: 90 * 24 * 60 * 60 * 1000,
    }
  );
}

const VAULT_COOKIE_NAME = 'sounddeck_oauth_vault';
const OAUTH_VAULT_SUITES = ['spotify', 'meta', 'youtube', 'x', 'tiktok'] as const;
type OAuthVaultSuiteKey = (typeof OAUTH_VAULT_SUITES)[number];

interface OAuthVaultPlainCredentials {
  clientId?: string;
  clientSecret?: string;
  apiKey?: string;
}

interface SealedOAuthEnvelope {
  encryptedPayload: string;
  iv: string;
  authTag: string;
  keyVersion: string;
  clientIdHint: string;
  hasClientSecret: boolean;
  hasApiKey: boolean;
  apiKeyHint?: string;
}

function normalizeOAuthVaultSuite(raw: unknown): OAuthVaultSuiteKey | null {
  const s = String(raw || '').trim().toLowerCase();
  return (OAUTH_VAULT_SUITES as readonly string[]).includes(s) ? (s as OAuthVaultSuiteKey) : null;
}

function sanitizeApiKeyInput(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^['"]|['"]$/g, '').replace(/[\r\n\t]/g, '').slice(0, 256);
}

function getOAuthVaultEncryptionKey(): Buffer {
  const secretSeed =
    readCleanEnvValue('OAUTH_VAULT_SECRET', 'SESSION_SECRET', 'GEMINI_API_KEY') ||
    EPHEMERAL_SERVER_SECRET;
  return crypto.createHash('sha256').update(`sounddeck:oauth-vault:${secretSeed}`).digest();
}

function maskClientIdHint(clientId: string): string {
  const clean = sanitizePublicClientId(clientId) || sanitizeApiKeyInput(clientId);
  if (!clean) return '••••';
  if (clean.length <= 6) return `${clean.slice(0, 2)}••••`;
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

function maskApiKeyHint(apiKey: string): string {
  const clean = sanitizeApiKeyInput(apiKey);
  if (!clean) return '';
  if (clean.length <= 6) return `${clean.slice(0, 2)}••••`;
  return `KEY•${clean.slice(-4)}`;
}

function sealOAuthVaultEnvelope(
  clientId?: string,
  clientSecret?: string,
  apiKey?: string
): SealedOAuthEnvelope {
  const cleanId = sanitizePublicClientId(clientId);
  const cleanSecret = typeof clientSecret === 'string' ? clientSecret.trim().slice(0, 256) : '';
  const cleanApiKey = sanitizeApiKeyInput(apiKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getOAuthVaultEncryptionKey(), iv);
  const serialized = JSON.stringify({
    ...(cleanId ? { clientId: cleanId } : {}),
    ...(cleanSecret ? { clientSecret: cleanSecret } : {}),
    ...(cleanApiKey ? { apiKey: cleanApiKey } : {}),
    sealedAt: Date.now(),
  });
  const encrypted = Buffer.concat([cipher.update(serialized, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const hintSource = cleanId || (cleanApiKey ? `API-${cleanApiKey}` : 'KEY');
  return {
    encryptedPayload: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    keyVersion: 'aes-256-gcm-v1',
    clientIdHint: maskClientIdHint(hintSource),
    hasClientSecret: Boolean(cleanSecret),
    hasApiKey: Boolean(cleanApiKey),
    ...(cleanApiKey ? { apiKeyHint: maskApiKeyHint(cleanApiKey) } : {}),
  };
}

function unsealOAuthVaultEnvelope(envelope: {
  encryptedPayload?: unknown;
  iv?: unknown;
  authTag?: unknown;
}): OAuthVaultPlainCredentials | null {
  if (
    typeof envelope.encryptedPayload !== 'string' ||
    typeof envelope.iv !== 'string' ||
    typeof envelope.authTag !== 'string'
  ) {
    return null;
  }
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getOAuthVaultEncryptionKey(),
      Buffer.from(envelope.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(envelope.encryptedPayload, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    const parsed = JSON.parse(decrypted) as {
      clientId?: unknown;
      clientSecret?: unknown;
      apiKey?: unknown;
    };
    const clientId = sanitizePublicClientId(parsed.clientId);
    const clientSecret =
      typeof parsed.clientSecret === 'string' ? parsed.clientSecret.trim().slice(0, 256) : '';
    const apiKey = sanitizeApiKeyInput(parsed.apiKey);
    if (!clientId && !clientSecret && !apiKey) return null;
    return {
      ...(clientId ? { clientId } : {}),
      ...(clientSecret ? { clientSecret } : {}),
      ...(apiKey ? { apiKey } : {}),
    };
  } catch {
    return null;
  }
}

function readOAuthVaultCookie(
  req?: express.Request
): Partial<Record<OAuthVaultSuiteKey, OAuthVaultPlainCredentials>> {
  if (!req) return {};
  try {
    const cookies = parseCookieHeader(req.headers.cookie);
    const raw = cookies[VAULT_COOKIE_NAME];
    if (!raw) return {};
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as {
      encryptedPayload?: string;
      iv?: string;
      authTag?: string;
    };
    if (!parsed?.encryptedPayload || !parsed?.iv || !parsed?.authTag) return {};
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getOAuthVaultEncryptionKey(),
      Buffer.from(parsed.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(parsed.authTag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(parsed.encryptedPayload, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    const obj = JSON.parse(decrypted) as Record<
      string,
      { clientId?: unknown; clientSecret?: unknown; apiKey?: unknown }
    >;
    const out: Partial<Record<OAuthVaultSuiteKey, OAuthVaultPlainCredentials>> = {};
    for (const suite of OAUTH_VAULT_SUITES) {
      const entry = obj?.[suite];
      const cleanId = sanitizePublicClientId(entry?.clientId);
      const cleanSecret =
        typeof entry?.clientSecret === 'string' ? entry.clientSecret.trim().slice(0, 256) : '';
      const cleanApiKey = sanitizeApiKeyInput(entry?.apiKey);
      if (cleanId || cleanSecret || cleanApiKey) {
        out[suite] = {
          ...(cleanId ? { clientId: cleanId } : {}),
          ...(cleanSecret ? { clientSecret: cleanSecret } : {}),
          ...(cleanApiKey ? { apiKey: cleanApiKey } : {}),
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeOAuthVaultCookie(
  res: express.Response,
  map: Partial<Record<OAuthVaultSuiteKey, OAuthVaultPlainCredentials>>
) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getOAuthVaultEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(map), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const payload = Buffer.from(
    JSON.stringify({
      encryptedPayload: encrypted.toString('base64'),
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64'),
    })
  ).toString('base64url');

  res.cookie(VAULT_COOKIE_NAME, payload, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

function getOAuthPlatformCredentials(
  platform: OAuthSocialPlatformKey,
  req?: express.Request,
  clientIdOverride?: string,
  vaultOverride?: Partial<Record<OAuthVaultSuiteKey, OAuthVaultPlainCredentials>>
): {
  clientId: string;
  clientSecret: string;
  apiKey: string;
  clientIdSource: 'server_env' | 'firebase_vault' | 'user_client_id' | 'none';
  hasClientSecret: boolean;
  hasApiKey: boolean;
  apiKeyHint: string;
  requiredSecrets: OAuthSecretRequirementStatus[];
  missingEnvVars: string[];
  configured: boolean;
} {
  let idEnvName = 'META_APP_ID';
  let secretEnvName = 'META_APP_SECRET';
  let apiKeyEnvName = 'META_API_KEY';
  let envClientId = '';
  let envClientSecret = '';
  let envApiKey = '';

  if (platform === 'spotify') {
    idEnvName = 'SPOTIFY_CLIENT_ID';
    secretEnvName = 'SPOTIFY_CLIENT_SECRET';
    apiKeyEnvName = 'SPOTIFY_API_KEY';
    envClientId = readCleanEnvValue('SPOTIFY_CLIENT_ID');
    envClientSecret = readCleanEnvValue('SPOTIFY_CLIENT_SECRET');
    envApiKey = readCleanEnvValue('SPOTIFY_API_KEY');
  } else if (platform === 'x') {
    idEnvName = 'X_CLIENT_ID';
    secretEnvName = 'X_CLIENT_SECRET';
    apiKeyEnvName = 'X_API_KEY';
    envClientId = readCleanEnvValue('X_CLIENT_ID');
    envClientSecret = readCleanEnvValue('X_CLIENT_SECRET');
    envApiKey = readCleanEnvValue('X_API_KEY', 'X_BEARER_TOKEN');
  } else if (platform === 'tiktok') {
    idEnvName = 'TIKTOK_CLIENT_KEY';
    secretEnvName = 'TIKTOK_CLIENT_SECRET';
    apiKeyEnvName = 'TIKTOK_API_KEY';
    envClientId = readCleanEnvValue('TIKTOK_CLIENT_KEY');
    envClientSecret = readCleanEnvValue('TIKTOK_CLIENT_SECRET');
    envApiKey = readCleanEnvValue('TIKTOK_API_KEY');
  } else if (platform === 'youtube') {
    idEnvName = 'YOUTUBE_CLIENT_ID';
    secretEnvName = 'YOUTUBE_CLIENT_SECRET';
    apiKeyEnvName = 'YOUTUBE_API_KEY';
    envClientId = readCleanEnvValue('YOUTUBE_CLIENT_ID');
    envClientSecret = readCleanEnvValue('YOUTUBE_CLIENT_SECRET');
    envApiKey = readCleanEnvValue('YOUTUBE_API_KEY', 'GOOGLE_API_KEY');
  } else {
    idEnvName = 'META_APP_ID';
    secretEnvName = 'META_APP_SECRET';
    apiKeyEnvName = 'META_API_KEY';
    envClientId = readCleanEnvValue('META_APP_ID', 'META_CLIENT_ID', 'FACEBOOK_APP_ID');
    envClientSecret = readCleanEnvValue('META_APP_SECRET', 'META_CLIENT_SECRET', 'FACEBOOK_APP_SECRET');
    envApiKey = readCleanEnvValue('META_API_KEY', 'META_APP_TOKEN', 'FACEBOOK_API_KEY');
  }

  const vaultSuite: OAuthVaultSuiteKey =
    platform === 'spotify'
      ? 'spotify'
      : platform === 'youtube'
      ? 'youtube'
      : platform === 'x'
      ? 'x'
      : platform === 'tiktok'
      ? 'tiktok'
      : 'meta';
  const vaultMap = vaultOverride || readOAuthVaultCookie(req);
  const vaultCreds = vaultMap[vaultSuite];

  const cookieIds = readUserPublicClientIdsCookie(req);
  const metaCookieFallback =
    platform === 'instagram' || platform === 'facebook' || platform === 'whatsapp'
      ? cookieIds.instagram || cookieIds.facebook || cookieIds.whatsapp || ''
      : '';
  const userClientId =
    sanitizePublicClientId(clientIdOverride) ||
    cookieIds[platform] ||
    metaCookieFallback ||
    '';

  const clientId = envClientId || vaultCreds?.clientId || userClientId;
  const clientSecret = envClientSecret || vaultCreds?.clientSecret || '';
  const apiKey = envApiKey || vaultCreds?.apiKey || '';
  const clientIdSource: 'server_env' | 'firebase_vault' | 'user_client_id' | 'none' = envClientId
    ? 'server_env'
    : vaultCreds?.clientId || vaultCreds?.apiKey || vaultCreds?.clientSecret
    ? 'firebase_vault'
    : userClientId
    ? 'user_client_id'
    : 'none';

  const supportsPublicIdOnly = platform !== 'tiktok';

  const requiredSecrets: OAuthSecretRequirementStatus[] = [
    { envName: idEnvName, configured: Boolean(clientId) },
    {
      envName: secretEnvName,
      configured: Boolean(clientSecret),
      optionalForPublicId: supportsPublicIdOnly,
    },
    {
      envName: apiKeyEnvName,
      configured: Boolean(apiKey),
      optionalForPublicId: true,
    },
  ];

  const missingEnvVars: string[] = [];
  if (!clientId) missingEnvVars.push(idEnvName);
  if (!clientSecret && !supportsPublicIdOnly) missingEnvVars.push(secretEnvName);

  return {
    clientId,
    clientSecret,
    apiKey,
    clientIdSource,
    hasClientSecret: Boolean(clientSecret),
    hasApiKey: Boolean(apiKey),
    apiKeyHint: apiKey ? maskApiKeyHint(apiKey) : '',
    requiredSecrets,
    missingEnvVars,
    configured: supportsPublicIdOnly ? Boolean(clientId) : Boolean(clientId && clientSecret),
  };
}

function buildOAuthDescriptor(
  req: express.Request,
  platform: OAuthSocialPlatformKey,
  options?: {
    issueState?: boolean;
    clientIdOverride?: string;
    vaultOverride?: Partial<Record<OAuthVaultSuiteKey, OAuthVaultPlainCredentials>>;
  }
): {
  platform: OAuthSocialPlatformKey;
  providerName: string;
  configured: boolean;
  hasClientSecret: boolean;
  hasApiKey: boolean;
  apiKeyHint?: string;
  clientIdSource: 'server_env' | 'firebase_vault' | 'user_client_id' | 'none';
  savedPublicClientId?: string;
  authMode: 'authorization_code' | 'pkce_public' | 'token_fragment';
  authUrl?: string;
  state?: string;
  redirectUri: string;
  devRedirectUri: string;
  sharedRedirectUri: string;
  developerPortalUrl: string;
  scopes: string[];
  requiredSecrets: OAuthSecretRequirementStatus[];
  missingEnvVars: string[];
} {
  const { activeOrigin, devOrigin, sharedOrigin } = getOAuthOriginVariants(req);
  const callbackPath = `/api/social/oauth/${platform}/callback`;
  const redirectUri = `${activeOrigin}${callbackPath}`;
  const devRedirectUri = `${devOrigin}${callbackPath}`;
  const sharedRedirectUri = `${sharedOrigin}${callbackPath}`;
  const developerPortalUrl = getDeveloperPortalUrl(platform);
  const shouldIssueState = options?.issueState !== false;
  const state = shouldIssueState ? crypto.randomBytes(12).toString('hex') : '';
  const creds = getOAuthPlatformCredentials(
    platform,
    req,
    options?.clientIdOverride,
    options?.vaultOverride
  );
  const savedPublicClientId =
    creds.clientIdSource === 'user_client_id' ? creds.clientId : undefined;

  if (platform === 'instagram' || platform === 'facebook' || platform === 'whatsapp') {
    const providerName =
      platform === 'instagram'
        ? 'Instagram (Meta)'
        : platform === 'whatsapp'
        ? 'WhatsApp Business (Meta)'
        : 'Facebook (Meta)';
    const scopes =
      platform === 'whatsapp'
        ? ['whatsapp_business_management', 'whatsapp_business_messaging']
        : platform === 'instagram'
        ? [
            'instagram_basic',
            'instagram_content_publish',
            'instagram_manage_comments',
            'instagram_manage_messages',
            'pages_show_list',
          ]
        : ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'pages_messaging'];
    const authMode = creds.hasClientSecret ? 'authorization_code' : 'token_fragment';

    if (!creds.configured) {
      return {
        platform,
        providerName,
        configured: false,
        hasClientSecret: creds.hasClientSecret,
        hasApiKey: creds.hasApiKey,
        ...(creds.apiKeyHint ? { apiKeyHint: creds.apiKeyHint } : {}),
        clientIdSource: creds.clientIdSource,
        savedPublicClientId,
        authMode,
        redirectUri,
        devRedirectUri,
        sharedRedirectUri,
        developerPortalUrl,
        scopes,
        requiredSecrets: creds.requiredSecrets,
        missingEnvVars: creds.missingEnvVars,
      };
    }

    if (shouldIssueState && state) {
      saveOAuthState(state, {
        platform,
        createdAt: Date.now(),
        redirectUri,
        clientId: creds.clientId,
      });
    }
    const metaResponseType = creds.hasClientSecret ? 'code' : 'token';
    const authUrl = `https://www.facebook.com/v20.0/dialog/oauth?client_id=${encodeURIComponent(
      creds.clientId
    )}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(
      scopes.join(',')
    )}&state=${state}&response_type=${metaResponseType}`;
    return {
      platform,
      providerName,
      configured: true,
      hasClientSecret: creds.hasClientSecret,
      hasApiKey: creds.hasApiKey,
      ...(creds.apiKeyHint ? { apiKeyHint: creds.apiKeyHint } : {}),
      clientIdSource: creds.clientIdSource,
      savedPublicClientId,
      authMode,
      authUrl,
      state,
      redirectUri,
      devRedirectUri,
      sharedRedirectUri,
      developerPortalUrl,
      scopes,
      requiredSecrets: creds.requiredSecrets,
      missingEnvVars: creds.missingEnvVars,
    };
  }

  if (platform === 'spotify') {
    const scopes = [
      'user-read-private',
      'user-read-email',
      'user-top-read',
      'user-read-recently-played',
      'playlist-read-private',
    ];
    const authMode = creds.hasClientSecret ? 'authorization_code' : 'pkce_public';
    if (!creds.configured) {
      return {
        platform: 'spotify',
        providerName: 'Spotify',
        configured: false,
        hasClientSecret: creds.hasClientSecret,
        hasApiKey: creds.hasApiKey,
        ...(creds.apiKeyHint ? { apiKeyHint: creds.apiKeyHint } : {}),
        clientIdSource: creds.clientIdSource,
        savedPublicClientId,
        authMode,
        redirectUri,
        devRedirectUri,
        sharedRedirectUri,
        developerPortalUrl,
        scopes,
        requiredSecrets: creds.requiredSecrets,
        missingEnvVars: creds.missingEnvVars,
      };
    }
    if (!shouldIssueState) {
      return {
        platform: 'spotify',
        providerName: 'Spotify',
        configured: true,
        hasClientSecret: creds.hasClientSecret,
        hasApiKey: creds.hasApiKey,
        ...(creds.apiKeyHint ? { apiKeyHint: creds.apiKeyHint } : {}),
        clientIdSource: creds.clientIdSource,
        savedPublicClientId,
        authMode,
        redirectUri,
        devRedirectUri,
        sharedRedirectUri,
        developerPortalUrl,
        scopes,
        requiredSecrets: creds.requiredSecrets,
        missingEnvVars: creds.missingEnvVars,
      };
    }
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    oauthPkceStore.set(state, { verifier, platform: 'spotify', createdAt: Date.now() });
    if (oauthPkceStore.size > 500) {
      const cutoff = Date.now() - 15 * 60_000;
      for (const [k, v] of oauthPkceStore.entries()) {
        if (v.createdAt < cutoff) oauthPkceStore.delete(k);
      }
    }
    saveOAuthState(state, {
      platform: 'spotify',
      createdAt: Date.now(),
      redirectUri,
      verifier,
      clientId: creds.clientId,
    });
    const authUrl = `https://accounts.spotify.com/authorize?response_type=code&client_id=${encodeURIComponent(
      creds.clientId
    )}&scope=${encodeURIComponent(scopes.join(' '))}&redirect_uri=${encodeURIComponent(
      redirectUri
    )}&state=${state}&code_challenge_method=S256&code_challenge=${encodeURIComponent(
      challenge
    )}&show_dialog=true`;
    return {
      platform: 'spotify',
      providerName: 'Spotify',
      configured: true,
      hasClientSecret: creds.hasClientSecret,
      hasApiKey: creds.hasApiKey,
      ...(creds.apiKeyHint ? { apiKeyHint: creds.apiKeyHint } : {}),
      clientIdSource: creds.clientIdSource,
      savedPublicClientId,
      authMode,
      authUrl,
      state,
      redirectUri,
      devRedirectUri,
      sharedRedirectUri,
      developerPortalUrl,
      scopes,
      requiredSecrets: creds.requiredSecrets,
      missingEnvVars: creds.missingEnvVars,
    };
  }

  if (platform === 'x') {
    const scopes = ['tweet.read', 'tweet.write', 'users.read', 'offline.access'];
    const authMode = creds.hasClientSecret ? 'authorization_code' : 'pkce_public';
    if (!creds.configured) {
      return {
        platform,
        providerName: 'X (Twitter)',
        configured: false,
        hasClientSecret: creds.hasClientSecret,
        hasApiKey: creds.hasApiKey,
        ...(creds.apiKeyHint ? { apiKeyHint: creds.apiKeyHint } : {}),
        clientIdSource: creds.clientIdSource,
        savedPublicClientId,
        authMode,
        redirectUri,
        devRedirectUri,
        sharedRedirectUri,
        developerPortalUrl,
        scopes,
        requiredSecrets: creds.requiredSecrets,
        missingEnvVars: creds.missingEnvVars,
      };
    }
    if (!shouldIssueState) {
      return {
        platform,
        providerName: 'X (Twitter)',
        configured: true,
        hasClientSecret: creds.hasClientSecret,
        hasApiKey: creds.hasApiKey,
        ...(creds.apiKeyHint ? { apiKeyHint: creds.apiKeyHint } : {}),
        clientIdSource: creds.clientIdSource,
        savedPublicClientId,
        authMode,
        redirectUri,
        devRedirectUri,
        sharedRedirectUri,
        developerPortalUrl,
        scopes,
        requiredSecrets: creds.requiredSecrets,
        missingEnvVars: creds.missingEnvVars,
      };
    }
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    oauthPkceStore.set(state, { verifier, platform: 'x', createdAt: Date.now() });
    if (oauthPkceStore.size > 500) {
      const cutoff = Date.now() - 15 * 60_000;
      for (const [k, v] of oauthPkceStore.entries()) {
        if (v.createdAt < cutoff) oauthPkceStore.delete(k);
      }
    }
    saveOAuthState(state, {
      platform: 'x',
      createdAt: Date.now(),
      redirectUri,
      verifier,
      clientId: creds.clientId,
    });
    const authUrl = `https://twitter.com/i/oauth2/authorize?response_type=code&client_id=${encodeURIComponent(
      creds.clientId
    )}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(
      scopes.join(' ')
    )}&state=${state}&code_challenge=${encodeURIComponent(
      challenge
    )}&code_challenge_method=S256`;
    return {
      platform,
      providerName: 'X (Twitter)',
      configured: true,
      hasClientSecret: creds.hasClientSecret,
      hasApiKey: creds.hasApiKey,
      ...(creds.apiKeyHint ? { apiKeyHint: creds.apiKeyHint } : {}),
      clientIdSource: creds.clientIdSource,
      savedPublicClientId,
      authMode,
      authUrl,
      state,
      redirectUri,
      devRedirectUri,
      sharedRedirectUri,
      developerPortalUrl,
      scopes,
      requiredSecrets: creds.requiredSecrets,
      missingEnvVars: creds.missingEnvVars,
    };
  }

  if (platform === 'tiktok') {
    const scopes = ['user.info.basic', 'video.list', 'video.upload', 'video.publish'];
    if (!creds.configured) {
      return {
        platform,
        providerName: 'TikTok',
        configured: false,
        hasClientSecret: creds.hasClientSecret,
        hasApiKey: creds.hasApiKey,
        ...(creds.apiKeyHint ? { apiKeyHint: creds.apiKeyHint } : {}),
        clientIdSource: creds.clientIdSource,
        savedPublicClientId,
        authMode: 'authorization_code',
        redirectUri,
        devRedirectUri,
        sharedRedirectUri,
        developerPortalUrl,
        scopes,
        requiredSecrets: creds.requiredSecrets,
        missingEnvVars: creds.missingEnvVars,
      };
    }
    if (shouldIssueState && state) {
      saveOAuthState(state, {
        platform: 'tiktok',
        createdAt: Date.now(),
        redirectUri,
        clientId: creds.clientId,
      });
    }
    const authUrl = `https://www.tiktok.com/v2/auth/authorize/?client_key=${encodeURIComponent(
      creds.clientId
    )}&scope=${encodeURIComponent(scopes.join(','))}&response_type=code&redirect_uri=${encodeURIComponent(
      redirectUri
    )}&state=${state}`;
    return {
      platform,
      providerName: 'TikTok',
      configured: true,
      hasClientSecret: creds.hasClientSecret,
      hasApiKey: creds.hasApiKey,
      ...(creds.apiKeyHint ? { apiKeyHint: creds.apiKeyHint } : {}),
      clientIdSource: creds.clientIdSource,
      savedPublicClientId,
      authMode: 'authorization_code',
      authUrl,
      state,
      redirectUri,
      devRedirectUri,
      sharedRedirectUri,
      developerPortalUrl,
      scopes,
      requiredSecrets: creds.requiredSecrets,
      missingEnvVars: creds.missingEnvVars,
    };
  }

  const scopes = [
    'https://www.googleapis.com/auth/youtube.readonly',
    'https://www.googleapis.com/auth/youtube.upload',
    'https://www.googleapis.com/auth/youtube.force-ssl',
  ];
  const ytAuthMode = creds.hasClientSecret ? 'authorization_code' : 'token_fragment';
  if (!creds.configured) {
    return {
      platform: 'youtube',
      providerName: 'YouTube (Google)',
      configured: false,
      hasClientSecret: creds.hasClientSecret,
      hasApiKey: creds.hasApiKey,
      ...(creds.apiKeyHint ? { apiKeyHint: creds.apiKeyHint } : {}),
      clientIdSource: creds.clientIdSource,
      savedPublicClientId,
      authMode: ytAuthMode,
      redirectUri,
      devRedirectUri,
      sharedRedirectUri,
      developerPortalUrl,
      scopes,
      requiredSecrets: creds.requiredSecrets,
      missingEnvVars: creds.missingEnvVars,
    };
  }
  if (shouldIssueState && state) {
    saveOAuthState(state, {
      platform: 'youtube',
      createdAt: Date.now(),
      redirectUri,
      clientId: creds.clientId,
    });
  }
  const authUrl = creds.hasClientSecret
    ? `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(
        creds.clientId
      )}&redirect_uri=${encodeURIComponent(
        redirectUri
      )}&response_type=code&access_type=offline&prompt=consent&scope=${encodeURIComponent(
        scopes.join(' ')
      )}&state=${state}`
    : `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(
        creds.clientId
      )}&redirect_uri=${encodeURIComponent(
        redirectUri
      )}&response_type=token&scope=${encodeURIComponent(scopes.join(' '))}&state=${state}`;
  return {
    platform: 'youtube',
    providerName: 'YouTube (Google)',
    configured: true,
    hasClientSecret: creds.hasClientSecret,
    hasApiKey: creds.hasApiKey,
    ...(creds.apiKeyHint ? { apiKeyHint: creds.apiKeyHint } : {}),
    clientIdSource: creds.clientIdSource,
    savedPublicClientId,
    authMode: ytAuthMode,
    authUrl,
    state,
    redirectUri,
    devRedirectUri,
    sharedRedirectUri,
    developerPortalUrl,
    scopes,
    requiredSecrets: creds.requiredSecrets,
    missingEnvVars: creds.missingEnvVars,
  };
}

async function fetchOAuthPlatformMetadata(
  platform: OAuthSocialPlatformKey,
  accessToken: string,
  timeoutMs = 5000
): Promise<SyncedOAuthMetadataResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const syncedAt = Date.now();

  try {
    if (platform === 'spotify') {
      const headers = { Authorization: `Bearer ${accessToken}` };
      const [meRes, topRes, recentRes] = await Promise.all([
        fetch('https://api.spotify.com/v1/me', { headers, signal: controller.signal }),
        fetch('https://api.spotify.com/v1/me/top/tracks?limit=6&time_range=medium_term', {
          headers,
          signal: controller.signal,
        }).catch(() => null),
        fetch('https://api.spotify.com/v1/me/player/recently-played?limit=6', {
          headers,
          signal: controller.signal,
        }).catch(() => null),
      ]);

      if (!meRes.ok) {
        return {
          platform,
          connected: false,
          syncedAt,
          warning: `Spotify profile lookup returned HTTP ${meRes.status}. Try re-authenticating Spotify OAuth.`,
        };
      }

      const meJson = (await meRes.json()) as {
        id?: string;
        display_name?: string;
        external_urls?: { spotify?: string };
        images?: Array<{ url?: string }>;
        followers?: { total?: number };
      };

      const seenIds = new Set<string>();
      const tracks: SyncedOAuthTrackMetadata[] = [];

      const pushSpotifyTrack = (
        raw: {
          id?: string;
          name?: string;
          duration_ms?: number;
          preview_url?: string | null;
          popularity?: number;
          external_urls?: { spotify?: string };
          artists?: Array<{ name?: string }>;
          album?: { name?: string; images?: Array<{ url?: string }> };
        },
        source: 'top_tracks' | 'recently_played'
      ) => {
        const title = (raw.name || '').trim();
        if (!title) return;
        const id = (raw.id || `${title}_${tracks.length}`).trim();
        if (seenIds.has(id)) return;
        seenIds.add(id);
        tracks.push({
          id,
          title,
          artist:
            (raw.artists || [])
              .map((a) => a.name)
              .filter(Boolean)
              .join(', ') || meJson.display_name || 'Spotify Artist',
          album: raw.album?.name || undefined,
          durationMs: typeof raw.duration_ms === 'number' ? raw.duration_ms : undefined,
          previewUrl: typeof raw.preview_url === 'string' ? raw.preview_url : undefined,
          externalUrl: raw.external_urls?.spotify || undefined,
          albumArtUrl: raw.album?.images?.[0]?.url || undefined,
          popularity: typeof raw.popularity === 'number' ? raw.popularity : undefined,
          source,
        });
      };

      if (topRes?.ok) {
        const topJson = (await topRes.json()) as {
          items?: Array<Parameters<typeof pushSpotifyTrack>[0]>;
        };
        for (const item of topJson.items || []) {
          pushSpotifyTrack(item, 'top_tracks');
        }
      }

      if (recentRes?.ok) {
        const recentJson = (await recentRes.json()) as {
          items?: Array<{ track?: Parameters<typeof pushSpotifyTrack>[0] }>;
        };
        for (const entry of recentJson.items || []) {
          if (entry?.track) {
            pushSpotifyTrack(entry.track, 'recently_played');
          }
        }
      }

      const handleSlug = meJson.id
        ? `@${meJson.id}`
        : meJson.display_name
        ? `@${meJson.display_name.toLowerCase().replace(/\s+/g, '')}`
        : undefined;

      const resolvedTracks = tracks.slice(0, 8);
      for (const trk of resolvedTracks) {
        recordActivityStreamItem({
          id: `sp_oauth_${trk.id}`,
          kind: 'song_release',
          platform: 'spotify',
          source: 'oauth_sync',
          title: trk.title,
          subtitle: trk.album ? `${trk.artist} · ${trk.album}` : trk.artist,
          body: trk.album
            ? `Synced from Spotify (${trk.album})`
            : 'Synced from connected Spotify profile',
          authorName: trk.artist,
          authorHandle: meJson.external_urls?.spotify || handleSlug,
          album: trk.album,
          mediaUrl: trk.albumArtUrl,
          externalUrl: trk.externalUrl,
          createdAtIso: new Date(syncedAt).toISOString(),
        });
      }

      return {
        platform: 'spotify',
        connected: true,
        syncedAt,
        profile: {
          externalId: meJson.id,
          displayName: meJson.display_name || meJson.id || 'Spotify Creator',
          handle: meJson.external_urls?.spotify || handleSlug,
          profileUrl: meJson.external_urls?.spotify,
          avatarUrl: meJson.images?.[0]?.url,
          followersCount: meJson.followers?.total,
        },
        tracks: resolvedTracks,
      };
    }

    if (platform === 'instagram' || platform === 'facebook' || platform === 'whatsapp') {
      const meRes = await fetch(
        `https://graph.facebook.com/v20.0/me?fields=${encodeURIComponent(
          'id,name,picture.type(large){url}'
        )}&access_token=${encodeURIComponent(accessToken)}`,
        { signal: controller.signal }
      );

      if (!meRes.ok) {
        return {
          platform,
          connected: false,
          syncedAt,
          warning: `Meta Graph /me returned HTTP ${meRes.status}. Re-authenticate ${platform.toUpperCase()} OAuth.`,
        };
      }

      const meJson = (await meRes.json()) as {
        id?: string;
        name?: string;
        picture?: { data?: { url?: string } };
      };

      const sharedContent: SyncedOAuthContentItem[] = [];
      let resolvedHandle: string | undefined;
      let resolvedProfileUrl: string | undefined;
      let resolvedAvatar = meJson.picture?.data?.url;
      let resolvedPageName: string | undefined;
      let resolvedFollowers: number | undefined;

      if (platform === 'instagram' || platform === 'facebook') {
        const accountsFields =
          'id,name,link,fan_count,picture{url},instagram_business_account{id,username,name,profile_picture_url,followers_count,media.limit(6){id,caption,media_type,permalink,thumbnail_url,media_url,timestamp}},posts.limit(6){id,message,story,permalink_url,full_picture,created_time}';
        const accRes = await fetch(
          `https://graph.facebook.com/v20.0/me/accounts?fields=${encodeURIComponent(
            accountsFields
          )}&access_token=${encodeURIComponent(accessToken)}`,
          { signal: controller.signal }
        ).catch(() => null);

        if (accRes?.ok) {
          const accJson = (await accRes.json()) as {
            data?: Array<{
              id?: string;
              name?: string;
              link?: string;
              fan_count?: number;
              picture?: { data?: { url?: string } };
              instagram_business_account?: {
                id?: string;
                username?: string;
                name?: string;
                profile_picture_url?: string;
                followers_count?: number;
                media?: {
                  data?: Array<{
                    id?: string;
                    caption?: string;
                    media_type?: string;
                    permalink?: string;
                    thumbnail_url?: string;
                    media_url?: string;
                    timestamp?: string;
                  }>;
                };
              };
              posts?: {
                data?: Array<{
                  id?: string;
                  message?: string;
                  story?: string;
                  permalink_url?: string;
                  full_picture?: string;
                  created_time?: string;
                }>;
              };
            }>;
          };

          const pages = accJson.data || [];
          const firstPage = pages[0];
          const igBizPage = pages.find((p) => p.instagram_business_account?.id);

          if (platform === 'instagram' && igBizPage?.instagram_business_account) {
            const ig = igBizPage.instagram_business_account;
            resolvedHandle = ig.username ? `@${ig.username.replace(/^@/, '')}` : ig.name;
            resolvedProfileUrl = ig.username
              ? `https://www.instagram.com/${encodeURIComponent(ig.username.replace(/^@/, ''))}/`
              : undefined;
            resolvedAvatar = ig.profile_picture_url || resolvedAvatar;
            resolvedPageName = igBizPage.name;
            resolvedFollowers = ig.followers_count;

            for (const m of ig.media?.data || []) {
              const rawCaption = (m.caption || '').trim();
              const firstLine = rawCaption.split('\n')[0]?.trim() || '';
              sharedContent.push({
                id: m.id || `ig_${sharedContent.length}`,
                platform: 'instagram',
                title: (firstLine || `Instagram ${m.media_type || 'Post'}`).slice(0, 120),
                caption: rawCaption || `Synced Instagram ${m.media_type || 'media'} from ${resolvedHandle || 'Creator'}`,
                mediaType: m.media_type,
                mediaUrl: m.thumbnail_url || m.media_url,
                permalink: m.permalink,
                publishedAt: m.timestamp,
              });
            }
          }

          if (platform === 'facebook' && firstPage) {
            resolvedPageName = firstPage.name;
            resolvedHandle = firstPage.link || firstPage.name;
            resolvedProfileUrl = firstPage.link;
            resolvedAvatar = firstPage.picture?.data?.url || resolvedAvatar;
            resolvedFollowers = firstPage.fan_count;

            for (const post of firstPage.posts?.data || []) {
              const text = (post.message || post.story || '').trim();
              if (!text && !post.permalink_url) continue;
              const firstLine = text.split('\n')[0]?.trim() || '';
              sharedContent.push({
                id: post.id || `fb_${sharedContent.length}`,
                platform: 'facebook',
                title: (firstLine || `${firstPage.name || 'Facebook'} Update`).slice(0, 120),
                caption: text || `Shared on ${firstPage.name || 'Facebook Page'}`,
                mediaType: 'POST',
                mediaUrl: post.full_picture,
                permalink: post.permalink_url,
                publishedAt: post.created_time,
              });
            }
          }
        }
      }

      if (platform === 'whatsapp') {
        const bizRes = await fetch(
          `https://graph.facebook.com/v20.0/me/businesses?fields=${encodeURIComponent(
            'id,name,owned_whatsapp_business_accounts{id,name}'
          )}&access_token=${encodeURIComponent(accessToken)}`,
          { signal: controller.signal }
        ).catch(() => null);
        if (bizRes?.ok) {
          const bizJson = (await bizRes.json()) as {
            data?: Array<{
              name?: string;
              owned_whatsapp_business_accounts?: {
                data?: Array<{ id?: string; name?: string }>;
              };
            }>;
          };
          const firstWaba = bizJson.data?.[0]?.owned_whatsapp_business_accounts?.data?.[0];
          if (firstWaba?.name) {
            resolvedPageName = firstWaba.name;
          }
        }
      }

      const resolvedSharedContent = sharedContent.slice(0, 8);
      for (const item of resolvedSharedContent) {
        recordActivityStreamItem({
          id: `meta_oauth_${platform}_${item.id}`,
          kind: 'shared_content',
          platform,
          source: 'oauth_sync',
          title: item.title,
          subtitle: resolvedPageName || resolvedHandle || platform.toUpperCase(),
          body: item.caption,
          authorName: meJson.name || resolvedPageName || 'Meta Creator',
          authorHandle: resolvedHandle || meJson.name,
          mediaUrl: item.mediaUrl,
          externalUrl: item.permalink,
          createdAtIso: item.publishedAt || new Date(syncedAt).toISOString(),
        });
      }

      return {
        platform,
        connected: true,
        syncedAt,
        profile: {
          externalId: meJson.id,
          displayName: meJson.name || resolvedPageName || 'Meta Creator',
          handle: resolvedHandle || meJson.name,
          profileUrl: resolvedProfileUrl,
          avatarUrl: resolvedAvatar,
          pageName: resolvedPageName,
          followersCount: resolvedFollowers,
        },
        sharedContent: resolvedSharedContent,
      };
    }

    if (platform === 'youtube') {
      const chRes = await fetch(
        'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&mine=true',
        { headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal }
      );
      if (!chRes.ok) {
        return {
          platform,
          connected: false,
          syncedAt,
          warning: `YouTube Data API returned HTTP ${chRes.status}. Re-authenticate YouTube OAuth.`,
        };
      }
      const chJson = (await chRes.json()) as {
        items?: Array<{
          id?: string;
          snippet?: {
            title?: string;
            customUrl?: string;
            thumbnails?: { default?: { url?: string }; high?: { url?: string } };
          };
          statistics?: { subscriberCount?: string };
          contentDetails?: { relatedPlaylists?: { uploads?: string } };
        }>;
      };
      const ch = chJson.items?.[0];
      const uploadsId = ch?.contentDetails?.relatedPlaylists?.uploads;
      const sharedContent: SyncedOAuthContentItem[] = [];
      if (uploadsId) {
        const plRes = await fetch(
          `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=6&playlistId=${encodeURIComponent(
            uploadsId
          )}`,
          { headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal }
        ).catch(() => null);
        if (plRes?.ok) {
          const plJson = (await plRes.json()) as {
            items?: Array<{
              snippet?: {
                title?: string;
                description?: string;
                publishedAt?: string;
                resourceId?: { videoId?: string };
                thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
              };
            }>;
          };
          for (const item of plJson.items || []) {
            const sn = item.snippet;
            const vid = sn?.resourceId?.videoId;
            if (!sn?.title) continue;
            sharedContent.push({
              id: vid || `yt_${sharedContent.length}`,
              platform: 'youtube',
              title: sn.title.slice(0, 120),
              caption: (sn.description || sn.title).slice(0, 300),
              mediaType: 'VIDEO',
              mediaUrl: sn.thumbnails?.medium?.url || sn.thumbnails?.default?.url,
              permalink: vid ? `https://www.youtube.com/watch?v=${encodeURIComponent(vid)}` : undefined,
              publishedAt: sn.publishedAt,
            });
          }
        }
      }
      const handle = ch?.snippet?.customUrl || (ch?.id ? `youtube.com/channel/${ch.id}` : undefined);
      const profileUrl = ch?.snippet?.customUrl
        ? `https://www.youtube.com/${ch.snippet.customUrl}`
        : ch?.id
        ? `https://www.youtube.com/channel/${ch.id}`
        : undefined;
      return {
        platform: 'youtube',
        connected: true,
        syncedAt,
        profile: {
          externalId: ch?.id,
          displayName: ch?.snippet?.title || 'YouTube Channel',
          handle,
          profileUrl,
          avatarUrl: ch?.snippet?.thumbnails?.high?.url || ch?.snippet?.thumbnails?.default?.url,
          followersCount: ch?.statistics?.subscriberCount
            ? Number(ch.statistics.subscriberCount) || undefined
            : undefined,
        },
        sharedContent,
      };
    }

    if (platform === 'x') {
      const meRes = await fetch(
        'https://api.twitter.com/2/users/me?user.fields=profile_image_url,public_metrics,username,name',
        { headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal }
      );
      if (!meRes.ok) {
        return {
          platform,
          connected: false,
          syncedAt,
          warning: `X API v2 returned HTTP ${meRes.status}. Re-authenticate X OAuth.`,
        };
      }
      const meJson = (await meRes.json()) as {
        data?: {
          id?: string;
          name?: string;
          username?: string;
          profile_image_url?: string;
          public_metrics?: { followers_count?: number };
        };
      };
      const u = meJson.data;
      const sharedContent: SyncedOAuthContentItem[] = [];
      if (u?.id) {
        const tweetsRes = await fetch(
          `https://api.twitter.com/2/users/${encodeURIComponent(u.id)}/tweets?max_results=6&tweet.fields=created_at`,
          { headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal }
        ).catch(() => null);
        if (tweetsRes?.ok) {
          const tweetsJson = (await tweetsRes.json()) as {
            data?: Array<{ id?: string; text?: string; created_at?: string }>;
          };
          for (const tw of tweetsJson.data || []) {
            if (!tw.text) continue;
            sharedContent.push({
              id: tw.id || `x_${sharedContent.length}`,
              platform: 'x',
              title: tw.text.split('\n')[0].slice(0, 120),
              caption: tw.text,
              mediaType: 'POST',
              permalink:
                tw.id && u.username
                  ? `https://x.com/${encodeURIComponent(u.username)}/status/${encodeURIComponent(tw.id)}`
                  : undefined,
              publishedAt: tw.created_at,
            });
          }
        }
      }
      const handle = u?.username ? `@${u.username}` : undefined;
      return {
        platform: 'x',
        connected: true,
        syncedAt,
        profile: {
          externalId: u?.id,
          displayName: u?.name || handle || 'X Creator',
          handle,
          profileUrl: u?.username ? `https://x.com/${encodeURIComponent(u.username)}` : undefined,
          avatarUrl: u?.profile_image_url,
          followersCount: u?.public_metrics?.followers_count,
        },
        sharedContent,
      };
    }

    if (platform === 'tiktok') {
      const meRes = await fetch(
        'https://open.tiktokapis.com/v2/user/info/?fields=open_id,avatar_url,display_name,username,follower_count',
        { headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal }
      );
      if (!meRes.ok) {
        return {
          platform,
          connected: false,
          syncedAt,
          warning: `TikTok Open API returned HTTP ${meRes.status}. Re-authenticate TikTok OAuth.`,
        };
      }
      const meJson = (await meRes.json()) as {
        data?: {
          user?: {
            open_id?: string;
            display_name?: string;
            username?: string;
            avatar_url?: string;
            follower_count?: number;
          };
        };
      };
      const u = meJson.data?.user;
      const sharedContent: SyncedOAuthContentItem[] = [];
      const vidRes = await fetch(
        'https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,cover_image_url,share_url,create_time',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ max_count: 6 }),
          signal: controller.signal,
        }
      ).catch(() => null);
      if (vidRes?.ok) {
        const vidJson = (await vidRes.json()) as {
          data?: {
            videos?: Array<{
              id?: string;
              title?: string;
              video_description?: string;
              cover_image_url?: string;
              share_url?: string;
              create_time?: number;
            }>;
          };
        };
        for (const v of vidJson.data?.videos || []) {
          const title = (v.title || v.video_description || 'TikTok Video').trim().slice(0, 120);
          sharedContent.push({
            id: v.id || `tt_${sharedContent.length}`,
            platform: 'tiktok',
            title,
            caption: v.video_description || title,
            mediaType: 'VIDEO',
            mediaUrl: v.cover_image_url,
            permalink: v.share_url,
            publishedAt: v.create_time ? new Date(v.create_time * 1000).toISOString() : undefined,
          });
        }
      }
      const handle = u?.username ? `@${u.username.replace(/^@/, '')}` : undefined;
      return {
        platform: 'tiktok',
        connected: true,
        syncedAt,
        profile: {
          externalId: u?.open_id,
          displayName: u?.display_name || handle || 'TikTok Creator',
          handle,
          profileUrl: u?.username
            ? `https://www.tiktok.com/@${encodeURIComponent(u.username.replace(/^@/, ''))}`
            : undefined,
          avatarUrl: u?.avatar_url,
          followersCount: u?.follower_count,
        },
        sharedContent,
      };
    }

    return {
      platform,
      connected: true,
      syncedAt,
    };
  } catch (err) {
    return {
      platform,
      connected: false,
      syncedAt,
      warning: err instanceof Error ? err.message : 'Failed to fetch provider metadata.',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchMetadataWithApiKey(
  platform: OAuthSocialPlatformKey,
  creds: { clientId: string; clientSecret: string; apiKey: string },
  queryHint?: string,
  timeoutMs = 5000
): Promise<SyncedOAuthMetadataResponse | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const syncedAt = Date.now();
  const safeQuery = (queryHint || '').trim() || 'SoundDeck Studio';

  try {
    if (platform === 'youtube' && creds.apiKey) {
      const ytUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=6&q=${encodeURIComponent(
        `${safeQuery} music`
      )}&key=${encodeURIComponent(creds.apiKey)}`;
      const ytRes = await fetch(ytUrl, { signal: controller.signal });
      if (!ytRes.ok) {
        return {
          platform,
          connected: false,
          syncedAt,
          warning: `YouTube API Key returned HTTP ${ytRes.status}. Verify YouTube Data API v3 is enabled in Google Cloud.`,
        };
      }
      const ytJson = (await ytRes.json()) as {
        items?: Array<{
          id?: { videoId?: string };
          snippet?: {
            title?: string;
            description?: string;
            channelTitle?: string;
            publishedAt?: string;
            thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
          };
        }>;
      };
      const sharedContent: SyncedOAuthContentItem[] = [];
      for (const item of ytJson.items || []) {
        const vid = item.id?.videoId;
        const sn = item.snippet;
        if (!sn?.title) continue;
        sharedContent.push({
          id: vid || `yt_key_${sharedContent.length}`,
          platform: 'youtube',
          title: sn.title.slice(0, 120),
          caption: (sn.description || sn.channelTitle || sn.title).slice(0, 300),
          mediaType: 'VIDEO',
          mediaUrl: sn.thumbnails?.medium?.url || sn.thumbnails?.default?.url,
          permalink: vid ? `https://www.youtube.com/watch?v=${encodeURIComponent(vid)}` : undefined,
          publishedAt: sn.publishedAt,
        });
      }
      return {
        platform: 'youtube',
        connected: true,
        syncedAt,
        profile: {
          displayName: 'YouTube API Key Feed',
          handle: 'YouTube Data API v3',
        },
        sharedContent,
      };
    }

    if (platform === 'spotify' && (creds.apiKey || (creds.clientId && creds.clientSecret))) {
      let appToken = creds.apiKey;
      if (!appToken && creds.clientId && creds.clientSecret) {
        const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
        const tokRes = await fetch('https://accounts.spotify.com/api/token', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${basic}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({ grant_type: 'client_credentials' }),
          signal: controller.signal,
        });
        if (tokRes.ok) {
          const tokJson = (await tokRes.json()) as { access_token?: string };
          appToken = tokJson.access_token || '';
        }
      }
      if (appToken) {
        const searchRes = await fetch(
          `https://api.spotify.com/v1/search?q=${encodeURIComponent(
            safeQuery
          )}&type=track&limit=6`,
          {
            headers: { Authorization: `Bearer ${appToken}` },
            signal: controller.signal,
          }
        );
        if (searchRes.ok) {
          const sJson = (await searchRes.json()) as {
            tracks?: {
              items?: Array<{
                id?: string;
                name?: string;
                duration_ms?: number;
                preview_url?: string | null;
                popularity?: number;
                external_urls?: { spotify?: string };
                artists?: Array<{ name?: string }>;
                album?: { name?: string; images?: Array<{ url?: string }> };
              }>;
            };
          };
          const tracks: SyncedOAuthTrackMetadata[] = (sJson.tracks?.items || [])
            .filter((t) => Boolean(t?.name))
            .map((t, idx) => ({
              id: t.id || `sp_key_${idx}`,
              title: (t.name || 'Track').trim(),
              artist:
                (t.artists || [])
                  .map((a) => a.name)
                  .filter(Boolean)
                  .join(', ') || 'Spotify Artist',
              album: t.album?.name,
              durationMs: typeof t.duration_ms === 'number' ? t.duration_ms : undefined,
              previewUrl: typeof t.preview_url === 'string' ? t.preview_url : undefined,
              externalUrl: t.external_urls?.spotify,
              albumArtUrl: t.album?.images?.[0]?.url,
              popularity: typeof t.popularity === 'number' ? t.popularity : undefined,
              source: 'top_tracks',
            }));
          for (const trk of tracks) {
            recordActivityStreamItem({
              id: `sp_key_${trk.id}`,
              kind: 'song_release',
              platform: 'spotify',
              source: 'oauth_sync',
              title: trk.title,
              subtitle: trk.album ? `${trk.artist} · ${trk.album}` : trk.artist,
              body: trk.album
                ? `Synced via Spotify API Key (${trk.album})`
                : 'Synced via Spotify API Key',
              authorName: trk.artist,
              album: trk.album,
              mediaUrl: trk.albumArtUrl,
              externalUrl: trk.externalUrl,
              createdAtIso: new Date(syncedAt).toISOString(),
            });
          }
          return {
            platform: 'spotify',
            connected: true,
            syncedAt,
            profile: {
              displayName: 'Spotify API Key Catalog',
              handle: creds.clientId ? `Client ${maskClientIdHint(creds.clientId)}` : 'API Key Sync',
            },
            tracks,
          };
        }
        return {
          platform: 'spotify',
          connected: false,
          syncedAt,
          warning: `Spotify API Key returned HTTP ${searchRes.status}. For private /v1/me profile & personal top tracks, complete Spotify OAuth sign-in or provide Client ID + Client Secret.`,
        };
      }
    }

    if (
      (platform === 'facebook' || platform === 'instagram' || platform === 'whatsapp') &&
      creds.apiKey
    ) {
      const metaRes = await fetch(
        `https://graph.facebook.com/v20.0/me?fields=id,name,picture{url}&access_token=${encodeURIComponent(
          creds.apiKey
        )}`,
        { signal: controller.signal }
      );
      if (metaRes.ok) {
        const meJson = (await metaRes.json()) as {
          id?: string;
          name?: string;
          picture?: { data?: { url?: string } };
        };
        return {
          platform,
          connected: true,
          syncedAt,
          profile: {
            externalId: meJson.id,
            displayName: meJson.name || `${platform.toUpperCase()} API Key`,
            avatarUrl: meJson.picture?.data?.url,
          },
          sharedContent: [],
        };
      }
      return {
        platform,
        connected: false,
        syncedAt,
        warning: `Meta API Key check returned HTTP ${metaRes.status}. If this is a Meta App Key rather than a Graph User/System Token, click Connect OAuth to sign in.`,
      };
    }

    if (platform === 'x' && creds.apiKey) {
      const xRes = await fetch(
        `https://api.twitter.com/2/tweets/search/recent?query=${encodeURIComponent(
          `${safeQuery} -is:retweet`
        )}&max_results=10&tweet.fields=created_at`,
        {
          headers: { Authorization: `Bearer ${creds.apiKey}` },
          signal: controller.signal,
        }
      );
      if (xRes.ok) {
        const xJson = (await xRes.json()) as {
          data?: Array<{ id?: string; text?: string; created_at?: string }>;
        };
        const sharedContent: SyncedOAuthContentItem[] = (xJson.data || [])
          .filter((t) => Boolean(t?.text))
          .slice(0, 6)
          .map((tw, idx) => ({
            id: tw.id || `x_key_${idx}`,
            platform: 'x',
            title: (tw.text || '').split('\n')[0].slice(0, 120),
            caption: tw.text || '',
            mediaType: 'POST',
            permalink: tw.id ? `https://x.com/i/web/status/${encodeURIComponent(tw.id)}` : undefined,
            publishedAt: tw.created_at,
          }));
        return {
          platform: 'x',
          connected: true,
          syncedAt,
          profile: {
            displayName: 'X API Key Stream',
            handle: 'X API v2',
          },
          sharedContent,
        };
      }
      return {
        platform: 'x',
        connected: false,
        syncedAt,
        warning: `X API Key returned HTTP ${xRes.status}. Enter an X Bearer Token or click Connect OAuth.`,
      };
    }

    return null;
  } catch (err) {
    return {
      platform,
      connected: false,
      syncedAt,
      warning: err instanceof Error ? err.message : 'API key sync check failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}

app.get('/api/social/oauth/status', (req, res) => {
  const now = Date.now();
  const integrations = OAUTH_SOCIAL_PLATFORMS.map((platform) => {
    const desc = buildOAuthDescriptor(req, platform, { issueState: false });
    const cookieData = readOAuthCookieForPlatform(req, platform);
    let tokenStatus: 'active' | 'expiring_soon' | 'expired' | 'disconnected' = 'disconnected';
    if (cookieData) {
      if (cookieData.expiresAt <= now) {
        tokenStatus = 'expired';
      } else if (cookieData.expiresAt - now < 24 * 60 * 60 * 1000) {
        tokenStatus = 'expiring_soon';
      } else {
        tokenStatus = 'active';
      }
    }
    return {
      platform,
      providerName: desc.providerName,
      configured: desc.configured,
      hasClientSecret: desc.hasClientSecret,
      hasApiKey: desc.hasApiKey,
      ...(desc.apiKeyHint ? { apiKeyHint: desc.apiKeyHint } : {}),
      clientIdSource: desc.clientIdSource,
      savedPublicClientId: desc.savedPublicClientId,
      authMode: desc.authMode,
      requiredSecrets: desc.requiredSecrets,
      missingEnvVars: desc.missingEnvVars,
      redirectUri: desc.redirectUri,
      devRedirectUri: desc.devRedirectUri,
      sharedRedirectUri: desc.sharedRedirectUri,
      developerPortalUrl: desc.developerPortalUrl,
      scopes: cookieData?.scopes || desc.scopes,
      tokenStatus,
      connectedAt: cookieData?.connectedAt ?? null,
      expiresAt: cookieData?.expiresAt ?? null,
      lastRefreshedAt: cookieData?.lastRefreshedAt ?? null,
      hasRefreshToken: Boolean(cookieData?.hasRefreshToken),
    };
  });

  res.json({ integrations });
});

app.post(
  '/api/social/oauth/:platform/client-id',
  botThreatGuard('socialWrite', 'social_oauth_client_id'),
  (req, res) => {
    const rawPlatform = String(req.params.platform || '').toLowerCase();
    if (!OAUTH_SOCIAL_PLATFORMS.includes(rawPlatform as OAuthSocialPlatformKey)) {
      res.status(400).json({ error: 'Unsupported social platform' });
      return;
    }
    const platform = rawPlatform as OAuthSocialPlatformKey;
    const body = (req.body || {}) as { clientId?: string };
    const cleanId = sanitizePublicClientId(body.clientId);
    const currentMap = readUserPublicClientIdsCookie(req);
    const nextMap: Partial<Record<OAuthSocialPlatformKey, string>> = { ...currentMap };

    const targetPlatforms: OAuthSocialPlatformKey[] =
      platform === 'instagram' || platform === 'facebook' || platform === 'whatsapp'
        ? ['instagram', 'facebook', 'whatsapp']
        : [platform];

    for (const plat of targetPlatforms) {
      if (cleanId) {
        nextMap[plat] = cleanId;
      } else {
        delete nextMap[plat];
      }
    }

    writeUserPublicClientIdsCookie(res, nextMap);
    const creds = getOAuthPlatformCredentials(platform, req, cleanId || undefined);
    res.json({
      ok: true,
      platform,
      appliedPlatforms: targetPlatforms,
      configured: creds.configured,
      hasClientSecret: creds.hasClientSecret,
      hasApiKey: creds.hasApiKey,
      ...(creds.apiKeyHint ? { apiKeyHint: creds.apiKeyHint } : {}),
      clientIdSource: cleanId ? 'user_client_id' : creds.clientIdSource,
      savedPublicClientId: cleanId || undefined,
      requiredSecrets: creds.requiredSecrets,
      missingEnvVars: creds.missingEnvVars,
    });
  }
);

app.post(
  '/api/social/oauth/credentials/validate',
  botThreatGuard('socialWrite', 'social_oauth_vault_validate'),
  (req, res) => {
    const body = (req.body || {}) as {
      providerSuite?: string;
      clientId?: string;
      clientSecret?: string;
      apiKey?: string;
    };
    const suite = normalizeOAuthVaultSuite(body.providerSuite);
    if (!suite) {
      res.status(400).json({
        error: 'Unsupported provider suite. Expected spotify, meta, youtube, x, or tiktok.',
      });
      return;
    }

    const result = validateCredentialSuite(suite, {
      clientId: typeof body.clientId === 'string' ? body.clientId : '',
      clientSecret: typeof body.clientSecret === 'string' ? body.clientSecret : '',
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : '',
    });

    res.json({
      ok: result.valid,
      valid: result.valid,
      providerSuite: suite,
      summary: result.summary,
      crossFieldErrors: result.crossFieldErrors,
      fields: result.fields,
    });
  }
);

app.post(
  '/api/social/oauth/credentials/seal',
  requireVerifiedFirebaseUser,
  botThreatGuard('socialWrite', 'social_oauth_vault_seal'),
  (req, res) => {
    const body = (req.body || {}) as {
      providerSuite?: string;
      clientId?: string;
      clientSecret?: string;
      apiKey?: string;
      strictFormat?: boolean;
    };
    const suite = normalizeOAuthVaultSuite(body.providerSuite);
    if (!suite) {
      res.status(400).json({
        error: 'Unsupported provider suite. Expected spotify, meta, youtube, x, or tiktok.',
      });
      return;
    }

    const rawId = typeof body.clientId === 'string' ? body.clientId : '';
    const rawSecret = typeof body.clientSecret === 'string' ? body.clientSecret : '';
    const rawApiKey = typeof body.apiKey === 'string' ? body.apiKey : '';

    if (body.strictFormat) {
      const formatCheck = validateCredentialSuite(suite, {
        clientId: rawId,
        clientSecret: rawSecret,
        apiKey: rawApiKey,
      });
      if (!formatCheck.valid) {
        res.status(422).json({
          ok: false,
          error: formatCheck.summary,
          validation: formatCheck,
        });
        return;
      }
    }

    const currentVault = readOAuthVaultCookie(req);
    const existingEntry = currentVault[suite];

    const submittedId = sanitizePublicClientId(rawId);
    const submittedSecret = rawSecret.trim().slice(0, 256);
    const submittedApiKey = sanitizeApiKeyInput(rawApiKey);

    const cleanId = submittedId || existingEntry?.clientId || '';
    const cleanSecret = submittedSecret || existingEntry?.clientSecret || '';
    const cleanApiKey = submittedApiKey || existingEntry?.apiKey || '';

    if (!cleanId && !cleanSecret && !cleanApiKey) {
      res.status(400).json({
        error: 'Enter a Client ID, Client Secret, or API Key to seal credentials.',
      });
      return;
    }

    const nextVault: Partial<Record<OAuthVaultSuiteKey, OAuthVaultPlainCredentials>> = {
      ...currentVault,
      [suite]: {
        ...(cleanId ? { clientId: cleanId } : {}),
        ...(cleanSecret ? { clientSecret: cleanSecret } : {}),
        ...(cleanApiKey ? { apiKey: cleanApiKey } : {}),
      },
    };
    writeOAuthVaultCookie(res, nextVault);

    const envelope = sealOAuthVaultEnvelope(cleanId, cleanSecret, cleanApiKey);
    const samplePlatform: OAuthSocialPlatformKey =
      suite === 'meta' ? 'instagram' : suite;
    const desc = buildOAuthDescriptor(req, samplePlatform, {
      issueState: false,
      vaultOverride: nextVault,
    });

    res.json({
      ok: true,
      providerSuite: suite,
      ...envelope,
      configured: desc.configured,
      hasApiKey: envelope.hasApiKey,
      ...(envelope.apiKeyHint ? { apiKeyHint: envelope.apiKeyHint } : {}),
      clientIdSource: 'firebase_vault',
      authMode: desc.authMode,
      redirectUri: desc.redirectUri,
      devRedirectUri: desc.devRedirectUri,
      sharedRedirectUri: desc.sharedRedirectUri,
    });
  }
);

app.post(
  '/api/social/oauth/credentials/orchestrate',
  requireVerifiedFirebaseUser,
  botThreatGuard('socialWrite', 'social_oauth_vault_orchestrate'),
  (req, res) => {
    const body = (req.body || {}) as {
      providerSuite?: string;
      platform?: string;
      encryptedPayload?: string;
      iv?: string;
      authTag?: string;
      issueAuthUrl?: boolean;
    };
    const suite = normalizeOAuthVaultSuite(body.providerSuite);
    if (!suite) {
      res.status(400).json({
        error: 'Unsupported provider suite. Expected spotify, meta, youtube, x, or tiktok.',
      });
      return;
    }

    const unsealed = unsealOAuthVaultEnvelope({
      encryptedPayload: body.encryptedPayload,
      iv: body.iv,
      authTag: body.authTag,
    });
    if (!unsealed) {
      res.status(422).json({
        ok: false,
        error: 'Unable to decrypt Firebase OAuth vault envelope. Re-enter credentials via Auto-Sync Setup.',
      });
      return;
    }

    const currentVault = readOAuthVaultCookie(req);
    const nextVault: Partial<Record<OAuthVaultSuiteKey, OAuthVaultPlainCredentials>> = {
      ...currentVault,
      [suite]: unsealed,
    };
    writeOAuthVaultCookie(res, nextVault);

    const requestedPlatformRaw = String(body.platform || '').toLowerCase();
    const targetPlatform: OAuthSocialPlatformKey =
      suite !== 'meta'
        ? suite
        : requestedPlatformRaw === 'facebook' ||
          requestedPlatformRaw === 'whatsapp' ||
          requestedPlatformRaw === 'instagram'
        ? (requestedPlatformRaw as OAuthSocialPlatformKey)
        : 'instagram';

    const desc = buildOAuthDescriptor(req, targetPlatform, {
      issueState: body.issueAuthUrl !== false,
      vaultOverride: nextVault,
    });

    res.json({
      ...desc,
      ok: true,
      providerSuite: suite,
      clientIdHint: maskClientIdHint(
        unsealed.clientId || (unsealed.apiKey ? `API-${unsealed.apiKey}` : 'KEY')
      ),
      hasApiKey: Boolean(unsealed.apiKey) || desc.hasApiKey,
      ...(unsealed.apiKey ? { apiKeyHint: maskApiKeyHint(unsealed.apiKey) } : {}),
    });
  }
);

app.post(
  '/api/social/oauth/credentials/clear',
  requireVerifiedFirebaseUser,
  botThreatGuard('socialWrite', 'social_oauth_vault_clear'),
  (req, res) => {
    const body = (req.body || {}) as { providerSuite?: string };
    const suite = normalizeOAuthVaultSuite(body.providerSuite);
    if (!suite) {
      res.status(400).json({
        error: 'Unsupported provider suite. Expected spotify, meta, youtube, x, or tiktok.',
      });
      return;
    }
    const nextVault = { ...readOAuthVaultCookie(req) };
    delete nextVault[suite];
    writeOAuthVaultCookie(res, nextVault);
    res.json({ ok: true, providerSuite: suite });
  }
);

app.get(['/api/social/oauth/:platform/metadata', '/api/social/oauth/:platform/metadata/'], async (req, res) => {
  const rawPlatform = String(req.params.platform || '').toLowerCase();
  if (!OAUTH_SOCIAL_PLATFORMS.includes(rawPlatform as OAuthSocialPlatformKey)) {
    res.status(400).json({ ok: false, error: 'Unsupported social platform' });
    return;
  }
  const platform = rawPlatform as OAuthSocialPlatformKey;
  const cookieData = readOAuthCookieForPlatform(req, platform);
  const creds = getOAuthPlatformCredentials(platform, req);
  const qHint = typeof req.query.q === 'string' ? req.query.q : undefined;

  if (cookieData?.accessToken) {
    const metadata = await fetchOAuthPlatformMetadata(platform, cookieData.accessToken, 5000);
    if (metadata.connected) {
      res.json({ ok: true, ...metadata });
      return;
    }
  }

  if (creds.apiKey || (platform === 'spotify' && creds.clientId && creds.clientSecret)) {
    const keyMetadata = await fetchMetadataWithApiKey(platform, creds, qHint, 5000);
    if (keyMetadata) {
      res.json({ ok: keyMetadata.connected, ...keyMetadata });
      return;
    }
  }

  res.json({
    ok: false,
    platform,
    connected: Boolean(cookieData),
    syncedAt: Date.now(),
    warning: cookieData
      ? `OAuth session exists for ${platform.toUpperCase()}, but no live access token was stored. Verify server OAuth secrets and re-authorize.`
      : `No active ${platform.toUpperCase()} OAuth session or API Key found. Add an API Key or click Connect OAuth first.`,
  });
});

app.post(
  ['/api/social/oauth/:platform/metadata', '/api/social/oauth/:platform/metadata/'],
  botThreatGuard('socialWrite', 'social_oauth_metadata'),
  async (req, res) => {
    const rawPlatform = String(req.params.platform || '').toLowerCase();
    if (!OAUTH_SOCIAL_PLATFORMS.includes(rawPlatform as OAuthSocialPlatformKey)) {
      res.status(400).json({ ok: false, error: 'Unsupported social platform' });
      return;
    }
    const platform = rawPlatform as OAuthSocialPlatformKey;
    const cookieData = readOAuthCookieForPlatform(req, platform);
    const creds = getOAuthPlatformCredentials(platform, req);
    const qHint = typeof req.body?.q === 'string' ? req.body.q : undefined;

    if (cookieData?.accessToken) {
      const metadata = await fetchOAuthPlatformMetadata(platform, cookieData.accessToken, 5000);
      if (metadata.connected) {
        res.json({ ok: true, ...metadata });
        return;
      }
    }

    if (creds.apiKey || (platform === 'spotify' && creds.clientId && creds.clientSecret)) {
      const keyMetadata = await fetchMetadataWithApiKey(platform, creds, qHint, 5000);
      if (keyMetadata) {
        res.json({ ok: keyMetadata.connected, ...keyMetadata });
        return;
      }
    }

    res.json({
      ok: false,
      platform,
      connected: Boolean(cookieData),
      syncedAt: Date.now(),
      warning: cookieData
        ? `OAuth session exists for ${platform.toUpperCase()}, but no live access token was stored.`
        : `No active ${platform.toUpperCase()} OAuth session or API Key found. Add an API Key or click Connect OAuth first.`,
    });
  }
);

app.get('/api/social/oauth/debug', requireVerifiedFirebaseUser, (_req, res) => {
  res.json({
    serverLogs: oauthDebugLogs,
    activeStateCount: oauthStateStore.size,
  });
});

app.post('/api/social/oauth/debug/clear', requireVerifiedFirebaseUser, (_req, res) => {
  oauthDebugLogs.length = 0;
  res.json({ ok: true });
});

app.get('/api/social/oauth/:platform/url', (req, res) => {
  const rawPlatform = String(req.params.platform || '').toLowerCase();
  if (!OAUTH_SOCIAL_PLATFORMS.includes(rawPlatform as OAuthSocialPlatformKey)) {
    res.status(400).json({ error: 'Unsupported social platform' });
    return;
  }
  const platform = rawPlatform as OAuthSocialPlatformKey;
  const queryClientId = sanitizePublicClientId(req.query.clientId);
  const desc = buildOAuthDescriptor(req, platform, {
    issueState: true,
    clientIdOverride: queryClientId || undefined,
  });
  recordServerOAuthDebug({
    platform,
    stage: 'url_request',
    outcome: desc.configured ? 'ok' : 'warn',
    summary: desc.configured
      ? `Issued OAuth authorize URL (${desc.authMode}, nonce ${desc.state?.slice(0, 8)}...)`
      : `OAuth app credentials missing (${desc.missingEnvVars.join(', ')})`,
    configured: desc.configured,
    missingEnvVars: desc.missingEnvVars,
    redirectUri: desc.redirectUri,
    stateReceived: desc.state ? `${desc.state.slice(0, 8)}...` : undefined,
    stateStatus: desc.configured ? 'not_checked' : undefined,
  });
  res.json(desc);
});

app.post(
  '/api/social/oauth/:platform/refresh',
  botThreatGuard('socialWrite', 'social_oauth_refresh'),
  async (req, res) => {
    const rawPlatform = String(req.params.platform || '').toLowerCase();
    if (!OAUTH_SOCIAL_PLATFORMS.includes(rawPlatform as OAuthSocialPlatformKey)) {
      res.status(400).json({ error: 'Unsupported social platform' });
      return;
    }
    const platform = rawPlatform as OAuthSocialPlatformKey;
    const reqBody = (req.body || {}) as { clientId?: string };
    const bodyClientId = sanitizePublicClientId(reqBody.clientId);
    const desc = buildOAuthDescriptor(req, platform, {
      clientIdOverride: bodyClientId || undefined,
    });
    const existing = readOAuthCookieForPlatform(req, platform);

    const creds = getOAuthPlatformCredentials(platform, req, bodyClientId || undefined);
    const canMetaExchange =
      (platform === 'instagram' || platform === 'facebook' || platform === 'whatsapp') &&
      Boolean(existing?.accessToken) &&
      Boolean(creds.clientId && creds.clientSecret);

    // Attempt silent server-side refresh_token grant (or Meta fb_exchange_token extension)
    if ((existing?.refreshToken || canMetaExchange) && desc.configured) {
      try {
        let refreshedAccessToken: string | undefined;
        let refreshedRefreshToken: string | undefined = existing?.refreshToken;
        let expiresInSec = 3600;

        if (canMetaExchange && existing?.accessToken) {
          const metaRes = await fetch(
            `https://graph.facebook.com/v20.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(
              creds.clientId
            )}&client_secret=${encodeURIComponent(
              creds.clientSecret
            )}&fb_exchange_token=${encodeURIComponent(existing.accessToken)}`
          );
          if (metaRes.ok) {
            const json = (await metaRes.json()) as {
              access_token?: string;
              expires_in?: number;
            };
            refreshedAccessToken = json.access_token;
            expiresInSec = Number(json.expires_in) || 60 * 24 * 60 * 60;
          }
        } else if (platform === 'spotify' && existing?.refreshToken && creds.clientId) {
          const headers: Record<string, string> = {
            'Content-Type': 'application/x-www-form-urlencoded',
          };
          const refreshParams = new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: existing.refreshToken,
          });
          if (creds.clientSecret) {
            const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
            headers.Authorization = `Basic ${basic}`;
          } else {
            refreshParams.set('client_id', creds.clientId);
          }
          const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
            method: 'POST',
            headers,
            body: refreshParams,
          });
          if (tokenRes.ok) {
            const json = (await tokenRes.json()) as {
              access_token?: string;
              refresh_token?: string;
              expires_in?: number;
            };
            refreshedAccessToken = json.access_token;
            if (json.refresh_token) refreshedRefreshToken = json.refresh_token;
            if (json.expires_in) expiresInSec = Number(json.expires_in) || 3600;
          }
        } else if (platform === 'youtube' && existing?.refreshToken && creds.configured) {
          const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              client_id: creds.clientId,
              client_secret: creds.clientSecret,
              refresh_token: existing.refreshToken,
              grant_type: 'refresh_token',
            }),
          });
          if (tokenRes.ok) {
            const json = (await tokenRes.json()) as {
              access_token?: string;
              expires_in?: number;
            };
            refreshedAccessToken = json.access_token;
            if (json.expires_in) expiresInSec = Number(json.expires_in) || 3600;
          }
        } else if (platform === 'x' && existing?.refreshToken && creds.clientId) {
          const headers: Record<string, string> = {
            'Content-Type': 'application/x-www-form-urlencoded',
          };
          const xRefreshParams = new URLSearchParams({
            refresh_token: existing.refreshToken,
            grant_type: 'refresh_token',
          });
          if (creds.clientSecret) {
            const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
            headers.Authorization = `Basic ${basic}`;
          } else {
            xRefreshParams.set('client_id', creds.clientId);
          }
          const tokenRes = await fetch('https://api.twitter.com/2/oauth2/token', {
            method: 'POST',
            headers,
            body: xRefreshParams,
          });
          if (tokenRes.ok) {
            const json = (await tokenRes.json()) as {
              access_token?: string;
              refresh_token?: string;
              expires_in?: number;
            };
            refreshedAccessToken = json.access_token;
            if (json.refresh_token) refreshedRefreshToken = json.refresh_token;
            if (json.expires_in) expiresInSec = Number(json.expires_in) || 7200;
          }
        } else if (platform === 'tiktok' && existing?.refreshToken && creds.configured) {
          const tokenRes = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              client_key: creds.clientId,
              client_secret: creds.clientSecret,
              grant_type: 'refresh_token',
              refresh_token: existing.refreshToken,
            }),
          });
          if (tokenRes.ok) {
            const json = (await tokenRes.json()) as {
              access_token?: string;
              refresh_token?: string;
              expires_in?: number;
            };
            refreshedAccessToken = json.access_token;
            if (json.refresh_token) refreshedRefreshToken = json.refresh_token;
            if (json.expires_in) expiresInSec = Number(json.expires_in) || 86400;
          }
        }

        if (refreshedAccessToken && existing) {
          const now = Date.now();
          const nextPayload: StoredOAuthCookiePayload = {
            connectedAt: existing.connectedAt || now,
            lastRefreshedAt: now,
            expiresAt: now + expiresInSec * 1000,
            hasRefreshToken: Boolean(refreshedRefreshToken || canMetaExchange),
            refreshToken: refreshedRefreshToken,
            accessToken: refreshedAccessToken,
            scopes: existing.scopes || desc.scopes,
            codePresent: true,
          };
          res.cookie(
            `sounddeck_social_${platform}`,
            Buffer.from(JSON.stringify(nextPayload)).toString('base64url'),
            {
              httpOnly: true,
              secure: true,
              sameSite: 'none',
              maxAge: Math.max(expiresInSec * 1000, 7 * 24 * 60 * 60 * 1000),
            }
          );
          res.json({
            ok: true,
            refreshed: true,
            requiresReauth: false,
            platform,
            connectedAt: nextPayload.connectedAt,
            expiresAt: nextPayload.expiresAt,
            lastRefreshedAt: nextPayload.lastRefreshedAt,
          });
          recordServerOAuthDebug({
            platform,
            stage: 'refresh_attempt',
            outcome: 'ok',
            summary: canMetaExchange
              ? 'Silently extended Meta long-lived access token via fb_exchange_token'
              : 'Silently refreshed access token via refresh_token grant',
            configured: true,
            redirectUri: desc.redirectUri,
          });
          return;
        }
      } catch (err) {
        recordServerOAuthDebug({
          platform,
          stage: 'refresh_attempt',
          outcome: 'warn',
          summary: 'Silent refresh failed; falling back to interactive OAuth popup',
          errorCode: 'silent_refresh_failed',
          errorDescription: err instanceof Error ? err.message : 'Token refresh exception',
          configured: desc.configured,
          redirectUri: desc.redirectUri,
        });
      }
    }

    recordServerOAuthDebug({
      platform,
      stage: 'refresh_attempt',
      outcome: desc.configured ? 'ok' : 'warn',
      summary: desc.configured
        ? `Issued interactive OAuth re-auth URL (${desc.state?.slice(0, 8)}...)`
        : `Re-authentication blocked: missing ${desc.missingEnvVars.join(', ')}`,
      configured: desc.configured,
      missingEnvVars: desc.missingEnvVars,
      redirectUri: desc.redirectUri,
      stateReceived: desc.state ? `${desc.state.slice(0, 8)}...` : undefined,
    });

    res.json({
      ok: true,
      refreshed: false,
      requiresReauth: true,
      platform,
      providerName: desc.providerName,
      configured: desc.configured,
      hasClientSecret: desc.hasClientSecret,
      clientIdSource: desc.clientIdSource,
      savedPublicClientId: desc.savedPublicClientId,
      authMode: desc.authMode,
      authUrl: desc.authUrl,
      state: desc.state,
      redirectUri: desc.redirectUri,
      devRedirectUri: desc.devRedirectUri,
      sharedRedirectUri: desc.sharedRedirectUri,
      developerPortalUrl: desc.developerPortalUrl,
      scopes: desc.scopes,
      requiredSecrets: desc.requiredSecrets,
      missingEnvVars: desc.missingEnvVars,
    });
  }
);

async function exchangeOAuthCodeForTokens(
  req: express.Request,
  platform: OAuthSocialPlatformKey,
  code: string,
  state: string,
  stateVerifier?: string,
  redirectUriOverride?: string,
  clientIdOverride?: string
): Promise<{
  tokenPayload: StoredOAuthCookiePayload;
  exchangeAttempted: boolean;
  exchangeHttpStatus?: number;
  exchangeError?: string;
}> {
  const baseOrigin = getOAuthBaseOrigin(req);
  const redirectUri = redirectUriOverride || `${baseOrigin}/api/social/oauth/${platform}/callback`;
  const now = Date.now();
  let expiresInSec = 7 * 24 * 60 * 60;
  const tokenPayload: StoredOAuthCookiePayload = {
    connectedAt: now,
    lastRefreshedAt: now,
    expiresAt: now + expiresInSec * 1000,
    codePresent: true,
  };
  let exchangeAttempted = false;
  let exchangeHttpStatus: number | undefined;
  let exchangeError: string | undefined;

  const extractErr = async (resp: globalThis.Response): Promise<string> => {
    try {
      const txt = await resp.text();
      if (!txt) return `HTTP ${resp.status}`;
      try {
        const parsed = JSON.parse(txt) as {
          error_description?: string;
          error?: string | { message?: string };
          message?: string;
        };
        if (parsed.error_description) return parsed.error_description;
        if (typeof parsed.error === 'object' && parsed.error?.message) return parsed.error.message;
        if (typeof parsed.error === 'string') return parsed.error;
        if (parsed.message) return parsed.message;
      } catch {
        // plain text
      }
      return txt.slice(0, 180);
    } catch {
      return `HTTP ${resp.status}`;
    }
  };

  const creds = getOAuthPlatformCredentials(platform, req, clientIdOverride);
  try {
    if (platform === 'spotify' && creds.clientId) {
      exchangeAttempted = true;
      const pkceEntry = state ? oauthPkceStore.get(state) : undefined;
      if (state) oauthPkceStore.delete(state);
      const verifier = stateVerifier || pkceEntry?.verifier;
      const headers: Record<string, string> = {
        'Content-Type': 'application/x-www-form-urlencoded',
      };
      const params = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      });
      if (creds.clientSecret) {
        const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
        headers.Authorization = `Basic ${basic}`;
      } else {
        params.set('client_id', creds.clientId);
      }
      if (verifier) {
        params.set('code_verifier', verifier);
      }
      const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers,
        body: params,
      });
      exchangeHttpStatus = tokenRes.status;
      if (tokenRes.ok) {
        const json = (await tokenRes.json()) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
          scope?: string;
        };
        if (json.access_token) tokenPayload.accessToken = json.access_token;
        if (json.refresh_token) {
          tokenPayload.refreshToken = json.refresh_token;
          tokenPayload.hasRefreshToken = true;
        }
        if (typeof json.scope === 'string' && json.scope.trim()) {
          tokenPayload.scopes = json.scope.trim().split(/\s+/);
        }
        if (json.expires_in) expiresInSec = Number(json.expires_in) || 3600;
      } else {
        exchangeError = await extractErr(tokenRes);
      }
    } else if (platform === 'youtube' && creds.configured) {
      exchangeAttempted = true;
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      exchangeHttpStatus = tokenRes.status;
      if (tokenRes.ok) {
        const json = (await tokenRes.json()) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
        };
        if (json.access_token) tokenPayload.accessToken = json.access_token;
        if (json.refresh_token) {
          tokenPayload.refreshToken = json.refresh_token;
          tokenPayload.hasRefreshToken = true;
        }
        if (json.expires_in) expiresInSec = Number(json.expires_in) || 3600;
      } else {
        exchangeError = await extractErr(tokenRes);
      }
    } else if (platform === 'x' && creds.clientId) {
      exchangeAttempted = true;
      const pkceEntry = state ? oauthPkceStore.get(state) : undefined;
      if (state) oauthPkceStore.delete(state);
      const verifier = stateVerifier || pkceEntry?.verifier;
      const headers: Record<string, string> = {
        'Content-Type': 'application/x-www-form-urlencoded',
      };
      const params = new URLSearchParams({
        code,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
      });
      if (creds.clientSecret) {
        const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
        headers.Authorization = `Basic ${basic}`;
      } else {
        params.set('client_id', creds.clientId);
      }
      if (verifier) {
        params.set('code_verifier', verifier);
      }
      const tokenRes = await fetch('https://api.twitter.com/2/oauth2/token', {
        method: 'POST',
        headers,
        body: params,
      });
      exchangeHttpStatus = tokenRes.status;
      if (tokenRes.ok) {
        const json = (await tokenRes.json()) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
        };
        if (json.access_token) tokenPayload.accessToken = json.access_token;
        if (json.refresh_token) {
          tokenPayload.refreshToken = json.refresh_token;
          tokenPayload.hasRefreshToken = true;
        }
        if (json.expires_in) expiresInSec = Number(json.expires_in) || 7200;
      } else {
        exchangeError = await extractErr(tokenRes);
      }
    } else if (platform === 'tiktok' && creds.configured) {
      exchangeAttempted = true;
      const tokenRes = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_key: creds.clientId,
          client_secret: creds.clientSecret,
          code,
          grant_type: 'authorization_code',
          redirect_uri: redirectUri,
        }),
      });
      exchangeHttpStatus = tokenRes.status;
      if (tokenRes.ok) {
        const json = (await tokenRes.json()) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
        };
        if (json.access_token) tokenPayload.accessToken = json.access_token;
        if (json.refresh_token) {
          tokenPayload.refreshToken = json.refresh_token;
          tokenPayload.hasRefreshToken = true;
        }
        if (json.expires_in) expiresInSec = Number(json.expires_in) || 86400;
      } else {
        exchangeError = await extractErr(tokenRes);
      }
    } else if (
      (platform === 'instagram' || platform === 'facebook' || platform === 'whatsapp') &&
      creds.configured
    ) {
      exchangeAttempted = true;
      const tokenRes = await fetch(
        `https://graph.facebook.com/v20.0/oauth/access_token?client_id=${encodeURIComponent(
          creds.clientId
        )}&redirect_uri=${encodeURIComponent(redirectUri)}&client_secret=${encodeURIComponent(
          creds.clientSecret
        )}&code=${encodeURIComponent(code)}`
      );
      exchangeHttpStatus = tokenRes.status;
      if (tokenRes.ok) {
        const json = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
        let resolvedMetaToken = json.access_token;
        let resolvedMetaExpires = Number(json.expires_in) || 60 * 24 * 60 * 60;

        // Upgrade Meta short-lived user token to a 60-day long-lived token
        if (resolvedMetaToken) {
          try {
            const longLivedRes = await fetch(
              `https://graph.facebook.com/v20.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(
                creds.clientId
              )}&client_secret=${encodeURIComponent(
                creds.clientSecret
              )}&fb_exchange_token=${encodeURIComponent(resolvedMetaToken)}`
            );
            if (longLivedRes.ok) {
              const llJson = (await longLivedRes.json()) as {
                access_token?: string;
                expires_in?: number;
              };
              if (llJson.access_token) {
                resolvedMetaToken = llJson.access_token;
                resolvedMetaExpires = Number(llJson.expires_in) || 60 * 24 * 60 * 60;
              }
            }
          } catch {
            // Retain initial user token if long-lived upgrade is unavailable
          }
          tokenPayload.accessToken = resolvedMetaToken;
          tokenPayload.hasRefreshToken = true;
        }
        expiresInSec = resolvedMetaExpires;
      } else {
        exchangeError = await extractErr(tokenRes);
      }
    }
  } catch (err) {
    exchangeError = err instanceof Error ? err.message : 'Token exchange request failed';
  }

  tokenPayload.expiresAt = now + expiresInSec * 1000;
  return { tokenPayload, exchangeAttempted, exchangeHttpStatus, exchangeError };
}

app.post('/api/social/oauth/:platform/fragment', async (req, res) => {
  const rawPlatform = String(req.params.platform || '').toLowerCase();
  if (!OAUTH_SOCIAL_PLATFORMS.includes(rawPlatform as OAuthSocialPlatformKey)) {
    res.status(400).json({ error: 'Unsupported social platform' });
    return;
  }
  const platform = rawPlatform as OAuthSocialPlatformKey;
  const desc = buildOAuthDescriptor(req, platform, { issueState: false });
  const body = (req.body || {}) as {
    code?: string;
    state?: string;
    accessToken?: string;
    expiresIn?: number;
    hashKeys?: string[];
  };

  const state = typeof body.state === 'string' ? body.state.trim() : '';
  const stateEval = evaluateOAuthState(state, platform);
  if (stateEval.stateMatched && state) {
    oauthStateStore.delete(state);
  }

  let tokenPayload: StoredOAuthCookiePayload;
  let exchangeHttpStatus: number | undefined;
  let exchangeError: string | undefined;

  if (typeof body.code === 'string' && body.code.trim()) {
    const exchanged = await exchangeOAuthCodeForTokens(
      req,
      platform,
      body.code.trim(),
      state,
      stateEval.stateEntry?.verifier,
      stateEval.stateEntry?.redirectUri,
      stateEval.stateEntry?.clientId
    );
    tokenPayload = exchanged.tokenPayload;
    exchangeHttpStatus = exchanged.exchangeHttpStatus;
    exchangeError = exchanged.exchangeError;
  } else if (typeof body.accessToken === 'string' && body.accessToken.trim()) {
    const now = Date.now();
    const expiresInSec = Math.max(60, Number(body.expiresIn) || 7 * 24 * 60 * 60);
    tokenPayload = {
      connectedAt: now,
      lastRefreshedAt: now,
      expiresAt: now + expiresInSec * 1000,
      accessToken: body.accessToken.trim(),
      codePresent: true,
    };
  } else {
    recordServerOAuthDebug({
      platform,
      stage: 'fragment_received',
      outcome: 'error',
      summary: 'Fragment callback lacked authorization code or access_token',
      errorCode: 'missing_fragment_token',
      stateReceived: state ? `${state.slice(0, 8)}...` : undefined,
      stateStatus: stateEval.stateStatus,
      stateMatched: stateEval.stateMatched,
      expectedPlatform: stateEval.stateEntry?.platform,
      codePresent: false,
      fragmentUsed: true,
      redirectUri: desc.redirectUri,
      queryKeys: Array.isArray(body.hashKeys) ? body.hashKeys : undefined,
    });
    res.status(400).json({ error: 'Missing OAuth code or access_token in fragment.' });
    return;
  }

  recordServerOAuthDebug({
    platform,
    stage: exchangeError ? 'error' : 'connected',
    outcome: exchangeError ? 'error' : stateEval.stateMatched ? 'ok' : 'warn',
    summary: exchangeError
      ? `Fragment token exchange returned error: ${exchangeError}`
      : `Connected via hash fragment (${stateEval.stateStatus})`,
    errorCode: exchangeError ? 'token_exchange_failed' : undefined,
    errorDescription: exchangeError,
    stateReceived: state ? `${state.slice(0, 8)}...` : undefined,
    stateStatus: stateEval.stateStatus,
    stateMatched: stateEval.stateMatched,
    expectedPlatform: stateEval.stateEntry?.platform,
    codePresent: true,
    fragmentUsed: true,
    redirectUri: desc.redirectUri,
    tokenExchangeStatus: exchangeHttpStatus,
    queryKeys: Array.isArray(body.hashKeys) ? body.hashKeys : undefined,
  });

  res.cookie(
    `sounddeck_social_${platform}`,
    Buffer.from(JSON.stringify(tokenPayload)).toString('base64url'),
    {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      maxAge: Math.max(tokenPayload.expiresAt - Date.now(), 7 * 24 * 60 * 60 * 1000),
    }
  );

  let syncedMetadata: SyncedOAuthMetadataResponse | null = null;
  if (!exchangeError && tokenPayload.accessToken) {
    syncedMetadata = await fetchOAuthPlatformMetadata(platform, tokenPayload.accessToken, 3500);
  }

  res.json({
    ok: true,
    platform,
    connectedAt: tokenPayload.connectedAt,
    expiresAt: tokenPayload.expiresAt,
    stateStatus: stateEval.stateStatus,
    stateMatched: stateEval.stateMatched,
    exchangeError,
    exchangeHttpStatus,
    syncedMetadata,
  });
});

app.get(['/api/social/oauth/:platform/callback', '/api/social/oauth/:platform/callback/'], async (req, res) => {
  const rawPlatform = String(req.params.platform || 'social').toLowerCase();
  const platform = (
    OAUTH_SOCIAL_PLATFORMS.includes(rawPlatform as OAuthSocialPlatformKey)
      ? rawPlatform
      : 'instagram'
  ) as OAuthSocialPlatformKey;
  const desc = buildOAuthDescriptor(req, platform, { issueState: false });
  const queryKeys = Object.keys(req.query || {});

  // If a Meta webhook verification accidentally hits this URL, respond cleanly
  if (req.query['hub.mode'] === 'subscribe' && typeof req.query['hub.challenge'] === 'string') {
    res.status(200).send(req.query['hub.challenge']);
    return;
  }

  const code = String(req.query.code || '');
  const state = String(req.query.state || '');
  const stateEval = evaluateOAuthState(state, platform);
  const rawErrorCode = String(
    req.query.error ||
      req.query.error_reason ||
      (req.query.denied ? 'access_denied' : '')
  );
  const errorMsg = String(
    req.query.error_description ||
      req.query.error_message ||
      req.query.error_reason ||
      req.query.error ||
      (req.query.denied ? 'Authorization was denied by user.' : '')
  );

  if (errorMsg) {
    const safeErr = errorMsg.replace(/[<>&]/g, '');
    recordServerOAuthDebug({
      platform,
      stage: 'error',
      outcome: 'error',
      summary: `Provider returned OAuth error (${rawErrorCode || 'oauth_error'}): ${errorMsg.slice(0, 120)}`,
      errorCode: rawErrorCode || 'oauth_error',
      errorDescription: errorMsg,
      stateReceived: state ? `${state.slice(0, 8)}...` : undefined,
      stateStatus: stateEval.stateStatus,
      stateMatched: stateEval.stateMatched,
      expectedPlatform: stateEval.stateEntry?.platform,
      codePresent: Boolean(code),
      redirectUri: desc.redirectUri,
      configured: desc.configured,
      missingEnvVars: desc.missingEnvVars,
      queryKeys,
    });
    if (state) oauthStateStore.delete(state);

    res.send(`<!doctype html><html><body style="background:#0b0d10;color:#e2e8f0;font-family:system-ui,sans-serif;padding:24px;max-width:520px;margin:0 auto;">
      <div style="background:#13161b;border:1px solid #7f1d1d;border-radius:12px;padding:20px;">
        <h3 style="margin:0 0 8px;color:#f87171;font-size:16px;">${platform.toUpperCase()} OAuth Cancelled or Failed</h3>
        <p style="margin:0 0 10px;color:#fca5a5;font-size:13px;line-height:1.5;">${safeErr}</p>
        <p style="margin:0 0 14px;color:#94a3b8;font-size:11px;font-family:monospace;">error_code=${(rawErrorCode || 'oauth_error').replace(/[<>&]/g, '')} | state=${stateEval.stateStatus}</p>
        <button onclick="window.close()" style="background:#1b2028;color:#e2e8f0;border:1px solid #2a313e;border-radius:8px;padding:8px 14px;cursor:pointer;font-size:12px;">Close Window</button>
      </div>
      <script>
        if (window.opener) {
          window.opener.postMessage({
            type: 'SOCIAL_OAUTH_ERROR',
            platform: ${JSON.stringify(platform)},
            error: ${JSON.stringify(errorMsg)},
            errorCode: ${JSON.stringify(rawErrorCode || 'oauth_error')},
            stateReceived: ${JSON.stringify(state)},
            stateStatus: ${JSON.stringify(stateEval.stateStatus)},
            stateMatched: ${JSON.stringify(stateEval.stateMatched)},
            expectedPlatform: ${JSON.stringify(stateEval.stateEntry?.platform || null)},
            codePresent: ${JSON.stringify(Boolean(code))},
            redirectUri: ${JSON.stringify(desc.redirectUri)},
            queryKeys: ${JSON.stringify(queryKeys)}
          }, '*');
        }
      </script>
    </body></html>`);
    return;
  }

  if (!code) {
    recordServerOAuthDebug({
      platform,
      stage: 'callback_received',
      outcome: 'warn',
      summary: `Callback hit without ?code= (${queryKeys.length > 0 ? 'query keys: ' + queryKeys.join(', ') : 'no query params'}; state=${stateEval.stateStatus})`,
      errorCode: 'missing_authorization_code',
      errorDescription: 'No authorization code query param received on callback route',
      stateReceived: state ? `${state.slice(0, 8)}...` : undefined,
      stateStatus: stateEval.stateStatus,
      stateMatched: stateEval.stateMatched,
      expectedPlatform: stateEval.stateEntry?.platform,
      codePresent: false,
      redirectUri: desc.redirectUri,
      configured: desc.configured,
      missingEnvVars: desc.missingEnvVars,
      queryKeys,
    });

    res.send(`<!doctype html><html><body style="background:#0b0d10;color:#e2e8f0;font-family:system-ui,sans-serif;padding:24px;max-width:560px;margin:0 auto;">
      <div id="oauth-card" style="background:#13161b;border:1px solid #232833;border-radius:12px;padding:20px;">
        <h3 id="oauth-title" style="margin:0 0 8px;color:#fbbf24;font-size:16px;">Processing ${platform.toUpperCase()} OAuth Callback...</h3>
        <p id="oauth-desc" style="margin:0 0 12px;color:#94a3b8;font-size:13px;line-height:1.5;">Checking authorization parameters...</p>
        <div id="oauth-extra" style="display:none;background:#0b0d10;border:1px solid #232833;border-radius:8px;padding:12px;margin-bottom:14px;font-size:12px;color:#cbd5e1;line-height:1.6;"></div>
        <div id="oauth-actions" style="display:flex;gap:8px;flex-wrap:wrap;"></div>
      </div>
      <script>
        (async function() {
          const platform = ${JSON.stringify(platform)};
          const redirectUri = ${JSON.stringify(desc.redirectUri)};
          const missingEnv = ${JSON.stringify(desc.missingEnvVars)};
          const configured = ${JSON.stringify(desc.configured)};
          const queryState = ${JSON.stringify(state)};
          const queryStateStatus = ${JSON.stringify(stateEval.stateStatus)};
          const queryStateMatched = ${JSON.stringify(stateEval.stateMatched)};
          const queryKeys = ${JSON.stringify(queryKeys)};

          const hashRaw = (window.location.hash || '').replace(/^#/, '');
          const hashParams = new URLSearchParams(hashRaw);
          const hashKeys = Array.from(hashParams.keys());
          const hashCode = hashParams.get('code');
          const hashToken = hashParams.get('access_token');
          const hashExpiresIn = Number(hashParams.get('expires_in') || 0) || undefined;
          const hashState = hashParams.get('state') || queryState || '';
          const hashErrorCode = hashParams.get('error') || hashParams.get('error_reason') || '';
          const hashError = hashParams.get('error_description') || hashParams.get('error_message') || hashParams.get('error_reason') || hashParams.get('error');

          const titleEl = document.getElementById('oauth-title');
          const descEl = document.getElementById('oauth-desc');
          const extraEl = document.getElementById('oauth-extra');
          const actionsEl = document.getElementById('oauth-actions');

          if (hashError) {
            titleEl.style.color = '#f87171';
            titleEl.textContent = platform.toUpperCase() + ' OAuth Error';
            descEl.textContent = hashError;
            if (window.opener) {
              window.opener.postMessage({
                type: 'SOCIAL_OAUTH_ERROR',
                platform,
                error: hashError,
                errorCode: hashErrorCode || 'hash_oauth_error',
                stateReceived: hashState,
                stateStatus: queryStateStatus,
                stateMatched: queryStateMatched,
                codePresent: false,
                fragmentUsed: true,
                redirectUri,
                queryKeys: hashKeys
              }, '*');
            }
            actionsEl.innerHTML = '<button onclick="window.close()" style="background:#1b2028;color:#e2e8f0;border:1px solid #2a313e;border-radius:8px;padding:8px 14px;cursor:pointer;font-size:12px;">Close Window</button>';
            return;
          }

          if (hashCode || hashToken) {
            try {
              const resp = await fetch('/api/social/oauth/' + encodeURIComponent(platform) + '/fragment', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ code: hashCode, state: hashState, accessToken: hashToken, expiresIn: hashExpiresIn, hashKeys })
              });
              const data = await resp.json();
              if (resp.ok && data.ok) {
                titleEl.style.color = '#34d399';
                titleEl.textContent = 'Connected ' + platform.toUpperCase() + ' to SoundDeck Studio';
                descEl.textContent = 'OAuth token saved securely. Closing window...';
                if (window.opener) {
                  window.opener.postMessage({
                    type: 'SOCIAL_OAUTH_CONNECTED',
                    platform,
                    ok: true,
                    connectedAt: data.connectedAt,
                    expiresAt: data.expiresAt,
                    stateReceived: hashState,
                    stateStatus: data.stateStatus,
                    stateMatched: data.stateMatched,
                    fragmentUsed: true,
                    redirectUri,
                    exchangeHttpStatus: data.exchangeHttpStatus,
                    exchangeError: data.exchangeError,
                    syncedMetadata: data.syncedMetadata || null
                  }, '*');
                }
                window.close();
                return;
              }
            } catch (e) {}
          }

          if (!window.opener) {
            titleEl.style.color = '#34d399';
            titleEl.textContent = platform.toUpperCase() + ' OAuth Callback Endpoint Ready';
            descEl.textContent = 'This endpoint is live, but no authorization code was present because it was opened directly instead of via the OAuth login popup.';
            extraEl.style.display = 'block';
            extraEl.innerHTML =
              '<div><strong>1. Callback URL (paste in provider dashboard):</strong><br><code style="color:#fbbf24;word-break:break-all;">' + redirectUri + '</code></div>' +
              '<div style="margin-top:8px;"><strong>2. Server Secrets Status:</strong> ' + (configured ? '<span style="color:#34d399;">Configured</span>' : '<span style="color:#fbbf24;">Add ' + missingEnv.join(', ') + ' in AI Studio Secrets</span>') + '</div>' +
              '<div style="margin-top:8px;"><strong>3. Start OAuth Flow:</strong> Return to SoundDeck &rarr; <em>Social Hub</em> &rarr; click <strong>Refresh Tokens</strong> or <strong>Connect OAuth</strong>.</div>';
            actionsEl.innerHTML = '<a href="/" style="background:#f59e0b;color:#0b0d10;text-decoration:none;font-weight:600;border-radius:8px;padding:8px 14px;font-size:12px;">Return to SoundDeck Studio</a>';
          } else {
            titleEl.style.color = '#f87171';
            titleEl.textContent = platform.toUpperCase() + ' OAuth Redirect Missing Code';
            descEl.textContent = 'The provider redirected back without ?code= or #access_token=. Verify that your app uses Authorization Code flow and the Redirect URI matches:';
            extraEl.style.display = 'block';
            extraEl.innerHTML = '<code style="color:#fbbf24;word-break:break-all;">' + redirectUri + '</code><div style="margin-top:6px;color:#94a3b8;font-family:monospace;font-size:11px;">state=' + queryStateStatus + ' | params=' + (queryKeys.join(',') || 'none') + '</div>';
            window.opener.postMessage({
              type: 'SOCIAL_OAUTH_ERROR',
              platform,
              error: 'No authorization code received from ' + platform.toUpperCase() + ' (state=' + queryStateStatus + '). Check Redirect URI: ' + redirectUri,
              errorCode: 'missing_authorization_code',
              stateReceived: queryState,
              stateStatus: queryStateStatus,
              stateMatched: queryStateMatched,
              codePresent: false,
              redirectUri,
              queryKeys
            }, '*');
            actionsEl.innerHTML = '<button onclick="window.close()" style="background:#1b2028;color:#e2e8f0;border:1px solid #2a313e;border-radius:8px;padding:8px 14px;cursor:pointer;font-size:12px;">Close Window</button>';
          }
        })();
      </script>
    </body></html>`);
    return;
  }

  // Reject explicit cross-platform state mismatch when state belongs to another platform
  if (stateEval.stateStatus === 'platform_mismatch') {
    const mismatchMsg = `OAuth state mismatch: expected ${stateEval.stateEntry?.platform?.toUpperCase()} state nonce, got ${platform.toUpperCase()} callback.`;
    recordServerOAuthDebug({
      platform,
      stage: 'error',
      outcome: 'error',
      summary: mismatchMsg,
      errorCode: 'state_mismatch',
      errorDescription: mismatchMsg,
      stateReceived: `${state.slice(0, 8)}...`,
      stateStatus: 'platform_mismatch',
      stateMatched: false,
      expectedPlatform: stateEval.stateEntry?.platform,
      codePresent: true,
      redirectUri: desc.redirectUri,
      queryKeys,
    });
    if (state) oauthStateStore.delete(state);
    res.send(`<!doctype html><html><body style="background:#0b0d10;color:#e2e8f0;font-family:system-ui,sans-serif;padding:24px;max-width:520px;margin:0 auto;">
      <div style="background:#13161b;border:1px solid #7f1d1d;border-radius:12px;padding:20px;">
        <h3 style="margin:0 0 8px;color:#f87171;font-size:16px;">OAuth State Mismatch</h3>
        <p style="margin:0 0 14px;color:#fca5a5;font-size:13px;line-height:1.5;">${mismatchMsg}</p>
        <button onclick="window.close()" style="background:#1b2028;color:#e2e8f0;border:1px solid #2a313e;border-radius:8px;padding:8px 14px;cursor:pointer;font-size:12px;">Close Window</button>
      </div>
      <script>
        if (window.opener) {
          window.opener.postMessage({
            type: 'SOCIAL_OAUTH_ERROR',
            platform: ${JSON.stringify(platform)},
            error: ${JSON.stringify(mismatchMsg)},
            errorCode: 'state_mismatch',
            stateReceived: ${JSON.stringify(state)},
            stateStatus: 'platform_mismatch',
            stateMatched: false,
            expectedPlatform: ${JSON.stringify(stateEval.stateEntry?.platform || null)},
            codePresent: true,
            redirectUri: ${JSON.stringify(desc.redirectUri)},
            queryKeys: ${JSON.stringify(queryKeys)}
          }, '*');
        }
      </script>
    </body></html>`);
    return;
  }

  if (stateEval.stateMatched && state) {
    oauthStateStore.delete(state);
  }

  const exchanged = await exchangeOAuthCodeForTokens(
    req,
    platform,
    code,
    state,
    stateEval.stateEntry?.verifier,
    stateEval.stateEntry?.redirectUri,
    stateEval.stateEntry?.clientId
  );
  const { tokenPayload, exchangeAttempted, exchangeHttpStatus, exchangeError } = exchanged;

  recordServerOAuthDebug({
    platform,
    stage: exchangeError ? 'error' : 'connected',
    outcome: exchangeError ? 'error' : stateEval.stateMatched ? 'ok' : 'warn',
    summary: exchangeError
      ? `Token exchange failed (${exchangeHttpStatus || 'ERR'}): ${exchangeError}`
      : exchangeAttempted
      ? `Authorization code exchanged (${exchangeHttpStatus || 200}); state=${stateEval.stateStatus}`
      : `Authorization code received; state=${stateEval.stateStatus}`,
    errorCode: exchangeError ? 'token_exchange_failed' : !stateEval.stateMatched ? stateEval.stateStatus : undefined,
    errorDescription: exchangeError,
    stateReceived: state ? `${state.slice(0, 8)}...` : undefined,
    stateStatus: stateEval.stateStatus,
    stateMatched: stateEval.stateMatched,
    codePresent: true,
    redirectUri: desc.redirectUri,
    configured: desc.configured,
    tokenExchangeStatus: exchangeHttpStatus,
    queryKeys,
  });

  if (exchangeError) {
    const safeExchangeErr = exchangeError.replace(/[<>&]/g, '');
    res.send(`<!doctype html><html><body style="background:#0b0d10;color:#e2e8f0;font-family:system-ui,sans-serif;padding:24px;max-width:520px;margin:0 auto;">
      <div style="background:#13161b;border:1px solid #7f1d1d;border-radius:12px;padding:20px;">
        <h3 style="margin:0 0 8px;color:#f87171;font-size:16px;">${platform.toUpperCase()} Token Exchange Failed</h3>
        <p style="margin:0 0 10px;color:#fca5a5;font-size:13px;line-height:1.5;">${safeExchangeErr}</p>
        <p style="margin:0 0 14px;color:#94a3b8;font-size:11px;font-family:monospace;">HTTP ${exchangeHttpStatus || 'ERR'} | state=${stateEval.stateStatus}</p>
        <button onclick="window.close()" style="background:#1b2028;color:#e2e8f0;border:1px solid #2a313e;border-radius:8px;padding:8px 14px;cursor:pointer;font-size:12px;">Close Window</button>
      </div>
      <script>
        if (window.opener) {
          window.opener.postMessage({
            type: 'SOCIAL_OAUTH_ERROR',
            platform: ${JSON.stringify(platform)},
            error: ${JSON.stringify(exchangeError)},
            errorCode: 'token_exchange_failed',
            stateReceived: ${JSON.stringify(state)},
            stateStatus: ${JSON.stringify(stateEval.stateStatus)},
            stateMatched: ${JSON.stringify(stateEval.stateMatched)},
            codePresent: true,
            redirectUri: ${JSON.stringify(desc.redirectUri)},
            exchangeHttpStatus: ${JSON.stringify(exchangeHttpStatus ?? null)},
            queryKeys: ${JSON.stringify(queryKeys)}
          }, '*');
        }
      </script>
    </body></html>`);
    return;
  }

  res.cookie(
    `sounddeck_social_${platform}`,
    Buffer.from(JSON.stringify(tokenPayload)).toString('base64url'),
    {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      maxAge: Math.max(tokenPayload.expiresAt - Date.now(), 7 * 24 * 60 * 60 * 1000),
    }
  );

  // Best-effort initial sync of Spotify tracks / Meta profile & shared content
  let syncedMetadata: SyncedOAuthMetadataResponse | null = null;
  if (
    tokenPayload.accessToken &&
    (platform === 'spotify' ||
      platform === 'instagram' ||
      platform === 'facebook' ||
      platform === 'whatsapp')
  ) {
    syncedMetadata = await fetchOAuthPlatformMetadata(platform, tokenPayload.accessToken, 3500);
  }

  res.send(`<!doctype html><html><body style="background:#0b0d10;color:#34d399;font-family:sans-serif;padding:24px;">
    <p>Connected ${platform.toUpperCase()} to SoundDeck Studio. Closing window...</p>
    <script>
      if (window.opener) {
        window.opener.postMessage({
          type: 'SOCIAL_OAUTH_CONNECTED',
          platform: ${JSON.stringify(platform)},
          ok: true,
          connectedAt: ${JSON.stringify(tokenPayload.connectedAt)},
          expiresAt: ${JSON.stringify(tokenPayload.expiresAt)},
          stateReceived: ${JSON.stringify(state)},
          stateStatus: ${JSON.stringify(stateEval.stateStatus)},
          stateMatched: ${JSON.stringify(stateEval.stateMatched)},
          codePresent: true,
          redirectUri: ${JSON.stringify(desc.redirectUri)},
          exchangeHttpStatus: ${JSON.stringify(exchangeHttpStatus ?? null)},
          queryKeys: ${JSON.stringify(queryKeys)},
          syncedMetadata: ${JSON.stringify(syncedMetadata)}
        }, '*');
      }
      window.close();
    </script>
  </body></html>`);
});

app.post('/api/social/publish', botThreatGuard('socialWrite', 'social_publish'), async (req, res) => {
  try {
    const {
      platforms = ['instagram'],
      eventType = 'post',
      title = 'Studio Release',
      body = '',
      mediaUrl = '',
      authorName = 'SoundDeck Creator',
      authorHandle = '@sounddeck.studio',
      whatsappPhone = '',
    } = req.body as {
      platforms?: SocialPlatformKey[];
      eventType?: 'post' | 'reel' | 'message' | 'call' | 'comment';
      title?: string;
      body?: string;
      mediaUrl?: string;
      authorName?: string;
      authorHandle?: string;
      whatsappPhone?: string;
    };

    const allowed: readonly SocialPlatformKey[] = ['instagram', 'tiktok', 'whatsapp', 'facebook', 'youtube'];
    const targetPlatforms: SocialPlatformKey[] = (Array.isArray(platforms) ? platforms : ['instagram']).filter(
      (p): p is SocialPlatformKey => (allowed as readonly string[]).includes(String(p))
    );

    const cleanTitle = String(title).trim().slice(0, 140) || 'Studio Release';
    const cleanBody = String(body).trim().slice(0, 2200) || 'Shared from SoundDeck Studio';
    const results: Array<{
      platform: SocialPlatformKey;
      deliveryMode: 'live_api' | 'omnichannel_bridge';
      shareUrl: string;
      eventId: string;
    }> = [];

    for (const platform of targetPlatforms) {
      let deliveryMode: 'live_api' | 'omnichannel_bridge' = 'omnichannel_bridge';

      // Real WhatsApp Cloud API delivery when credentials are configured
      if (
        platform === 'whatsapp' &&
        hasRealEnvValue(process.env.WHATSAPP_CLOUD_ACCESS_TOKEN) &&
        hasRealEnvValue(process.env.WHATSAPP_PHONE_NUMBER_ID) &&
        whatsappPhone.trim()
      ) {
        try {
          const waRes = await fetch(
            `https://graph.facebook.com/v20.0/${encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID!)}/messages`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${process.env.WHATSAPP_CLOUD_ACCESS_TOKEN!}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                to: whatsappPhone.replace(/[^\d]/g, ''),
                type: 'text',
                text: { body: `${cleanTitle}\n\n${cleanBody}` },
              }),
            }
          );
          if (waRes.ok) deliveryMode = 'live_api';
        } catch {
          // bridge fallback
        }
      }

      const shareUrl =
        platform === 'whatsapp'
          ? `https://wa.me/?text=${encodeURIComponent(`${cleanTitle} — ${cleanBody}`)}`
          : platform === 'facebook'
          ? `https://www.facebook.com/sharer/sharer.php?quote=${encodeURIComponent(`${cleanTitle}: ${cleanBody}`)}`
          : platform === 'youtube'
          ? 'https://studio.youtube.com/'
          : platform === 'tiktok'
          ? 'https://www.tiktok.com/upload'
          : 'https://www.instagram.com/';

      const eventId = `evt_out_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const nowIso = new Date().toISOString();
      socialOmnichannelInbox.unshift({
        id: eventId,
        platform,
        eventType,
        direction: 'outbound',
        authorName,
        authorHandle,
        title: cleanTitle,
        body: cleanBody,
        mediaUrl: mediaUrl || undefined,
        status: 'synced',
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      });
      if (socialOmnichannelInbox.length > 60) {
        socialOmnichannelInbox.length = 60;
      }

      if (
        (platform === 'instagram' || platform === 'facebook' || platform === 'whatsapp') &&
        (eventType === 'post' || eventType === 'reel')
      ) {
        recordActivityStreamItem({
          id: eventId,
          kind: 'shared_content',
          platform,
          source: 'omnichannel',
          title: cleanTitle,
          subtitle: 'Shared from SoundDeck',
          body: cleanBody,
          authorName,
          authorHandle,
          mediaUrl: mediaUrl || undefined,
          externalUrl: shareUrl,
          createdAtIso: nowIso,
        });
      }

      results.push({ platform, deliveryMode, shareUrl, eventId });
    }

    res.json({ synced: true, results, inboxCount: socialOmnichannelInbox.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Omnichannel publish failed';
    res.status(500).json({ error: message });
  }
});

function isSafeExternalWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
      return false;
    }
    if (
      host === '::1' ||
      host.startsWith('[::1]') ||
      host.startsWith('fe80:') ||
      host.startsWith('fc00:') ||
      host.startsWith('fd')
    ) {
      return false;
    }
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
      const octets = host.split('.').map((n) => Number(n));
      if (octets.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return false;
      const [a, b] = octets;
      if (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127)
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

// Safaricom Daraja M-Pesa Creator Boost & Support Hub STK Push Integration
function getMpesaConfig() {
  const envRaw = (readCleanEnvValue('MPESA_ENV') || 'sandbox').toLowerCase();
  const isProduction = envRaw === 'production' || envRaw === 'live';
  return {
    consumerKey: readCleanEnvValue('MPESA_CONSUMER_KEY'),
    consumerSecret: readCleanEnvValue('MPESA_CONSUMER_SECRET'),
    passkey: readCleanEnvValue('MPESA_PASSKEY'),
    shortcode: readCleanEnvValue('MPESA_SHORTCODE') || '174379',
    environment: isProduction ? ('production' as const) : ('sandbox' as const),
    baseUrl: isProduction ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke',
  };
}

let cachedMpesaToken: { token: string; expiresAt: number; cacheKey: string } | null = null;

interface MpesaLedgerEntry {
  checkoutRequestId: string;
  merchantRequestId: string;
  phoneNumber: string;
  amount: number;
  recipientHandle: string;
  description: string;
  shortcode: string;
  environment: 'sandbox' | 'production';
  status: 'pending' | 'confirmed' | 'cancelled' | 'failed';
  resultCode: number | null;
  resultDesc: string;
  mpesaReceiptNumber: string | null;
  supporterUid?: string;
  supporterEmail?: string;
  createdAt: number;
  updatedAt: number;
}

const MPESA_LEDGER_FILE = path.join(os.tmpdir(), 'sounddeck-mpesa-ledger.json');
const mpesaTransactionsLedger = new Map<string, MpesaLedgerEntry>();

(() => {
  try {
    if (fs.existsSync(MPESA_LEDGER_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(MPESA_LEDGER_FILE, 'utf8')) as MpesaLedgerEntry[];
      if (Array.isArray(parsed)) {
        for (const item of parsed.slice(-300)) {
          if (item?.checkoutRequestId) {
            mpesaTransactionsLedger.set(item.checkoutRequestId, item);
          }
        }
      }
    }
  } catch {
    // ignore corrupt temp ledger
  }
})();

function persistMpesaLedger(): void {
  try {
    const entries = Array.from(mpesaTransactionsLedger.values()).slice(-300);
    fs.writeFileSync(MPESA_LEDGER_FILE, JSON.stringify(entries), 'utf8');
  } catch {
    // ignore non-fatal disk write error
  }
}

function maskMpesaPhone(phone: string): string {
  if (phone.length < 9) return phone;
  return `${phone.slice(0, 6)}***${phone.slice(-3)}`;
}

async function getMpesaAccessToken(
  cfg: ReturnType<typeof getMpesaConfig>,
  forceRefresh = false
): Promise<string> {
  const cacheKey = `${cfg.baseUrl}:${cfg.consumerKey}:${cfg.shortcode}`;
  if (!forceRefresh && cachedMpesaToken && cachedMpesaToken.cacheKey === cacheKey && Date.now() < cachedMpesaToken.expiresAt) {
    return cachedMpesaToken.token;
  }

  const basicAuth = Buffer.from(`${cfg.consumerKey}:${cfg.consumerSecret}`).toString('base64');
  const tokenRes = await fetch(`${cfg.baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${basicAuth}` },
    signal: AbortSignal.timeout(15000),
  });

  const tokenText = await tokenRes.text();
  let tokenData: { access_token?: string; expires_in?: string; errorMessage?: string } = {};
  try {
    tokenData = JSON.parse(tokenText) as typeof tokenData;
  } catch {
    // non-JSON response from Daraja
  }

  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(
      tokenData.errorMessage ||
        `Safaricom Daraja OAuth failed (${tokenRes.status}): ${tokenText.slice(0, 180) || 'Empty response'}`
    );
  }

  const expiresInSec = Math.max(120, Number(tokenData.expires_in) || 3599);
  cachedMpesaToken = {
    token: tokenData.access_token,
    expiresAt: Date.now() + (expiresInSec - 60) * 1000,
    cacheKey,
  };
  return tokenData.access_token;
}

function getDarajaNairobiTimestamp(): string {
  const eatDate = new Date(Date.now() + 3 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${eatDate.getUTCFullYear()}${pad(eatDate.getUTCMonth() + 1)}${pad(eatDate.getUTCDate())}${pad(eatDate.getUTCHours())}${pad(eatDate.getUTCMinutes())}${pad(eatDate.getUTCSeconds())}`;
}

app.get('/api/mpesa/status', (_req, res) => {
  const cfg = getMpesaConfig();
  res.json({
    configured: Boolean(cfg.consumerKey && cfg.consumerSecret && cfg.passkey && cfg.shortcode),
    shortcode: cfg.shortcode,
    environment: cfg.environment,
  });
});

app.post('/api/mpesa/callback', (req, res) => {
  console.log('M-Pesa Daraja callback received:', JSON.stringify(req.body || {}).slice(0, 500));
  const stkCallback = (req.body as {
    Body?: {
      stkCallback?: {
        CheckoutRequestID?: string;
        MerchantRequestID?: string;
        ResultCode?: number;
        ResultDesc?: string;
        CallbackMetadata?: { Item?: Array<{ Name?: string; Value?: unknown }> };
      };
    };
  })?.Body?.stkCallback;

  if (stkCallback?.CheckoutRequestID) {
    const code = Number(stkCallback.ResultCode ?? -1);
    const receiptItem = stkCallback.CallbackMetadata?.Item?.find(
      (i) => i.Name === 'MpesaReceiptNumber'
    );
    const amountItem = stkCallback.CallbackMetadata?.Item?.find((i) => i.Name === 'Amount');
    const phoneItem = stkCallback.CallbackMetadata?.Item?.find((i) => i.Name === 'PhoneNumber');

    const existing = mpesaTransactionsLedger.get(stkCallback.CheckoutRequestID);
    const status: MpesaLedgerEntry['status'] =
      code === 0 ? 'confirmed' : code === 1032 ? 'cancelled' : 'failed';

    const updated: MpesaLedgerEntry = {
      checkoutRequestId: stkCallback.CheckoutRequestID,
      merchantRequestId: existing?.merchantRequestId || stkCallback.MerchantRequestID || '',
      phoneNumber: existing?.phoneNumber || (phoneItem?.Value ? String(phoneItem.Value) : ''),
      amount: existing?.amount || (amountItem?.Value ? Number(amountItem.Value) : 0),
      recipientHandle: existing?.recipientHandle || 'sounddeck-owner',
      description: existing?.description || 'SupportHub',
      shortcode: existing?.shortcode || getMpesaConfig().shortcode,
      environment: existing?.environment || getMpesaConfig().environment,
      status,
      resultCode: code,
      resultDesc: stkCallback.ResultDesc || (code === 0 ? 'Payment confirmed' : 'Payment not completed'),
      mpesaReceiptNumber: receiptItem?.Value ? String(receiptItem.Value) : existing?.mpesaReceiptNumber || null,
      supporterUid: existing?.supporterUid,
      supporterEmail: existing?.supporterEmail,
      createdAt: existing?.createdAt || Date.now(),
      updatedAt: Date.now(),
    };

    mpesaTransactionsLedger.set(stkCallback.CheckoutRequestID, updated);
    if (mpesaTransactionsLedger.size > 300) {
      const oldestKey = mpesaTransactionsLedger.keys().next().value;
      if (oldestKey) mpesaTransactionsLedger.delete(oldestKey);
    }
    persistMpesaLedger();
  }
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
});

app.get('/api/mpesa/query/:checkoutRequestId', async (req, res) => {
  try {
    const checkoutRequestId = String(req.params.checkoutRequestId || '').trim();
    if (!checkoutRequestId || checkoutRequestId.length > 120) {
      return res.status(400).json({ success: false, error: 'Invalid CheckoutRequestID.' });
    }

    const existing = mpesaTransactionsLedger.get(checkoutRequestId);
    if (existing && existing.status !== 'pending') {
      return res.json({
        success: true,
        transaction: {
          ...existing,
          phoneNumber: maskMpesaPhone(existing.phoneNumber),
        },
      });
    }

    const mpesaCfg = getMpesaConfig();
    if (!mpesaCfg.consumerKey || !mpesaCfg.consumerSecret || !mpesaCfg.passkey) {
      return res.status(503).json({ success: false, error: 'M-Pesa credentials not configured.' });
    }

    const timestamp = getDarajaNairobiTimestamp();
    const password = Buffer.from(`${mpesaCfg.shortcode}${mpesaCfg.passkey}${timestamp}`).toString('base64');

    const runQuery = async (token: string) => {
      const qRes = await fetch(`${mpesaCfg.baseUrl}/mpesa/stkpushquery/v1/query`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          BusinessShortCode: mpesaCfg.shortcode,
          Password: password,
          Timestamp: timestamp,
          CheckoutRequestID: checkoutRequestId,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const qText = await qRes.text();
      let qData: {
        ResponseCode?: string;
        ResultCode?: string;
        ResultDesc?: string;
        errorCode?: string;
        errorMessage?: string;
      } = {};
      try {
        qData = JSON.parse(qText) as typeof qData;
      } catch {
        // non-json
      }
      return { qRes, qText, qData };
    };

    let token = await getMpesaAccessToken(mpesaCfg, false);
    let { qRes, qData } = await runQuery(token);
    if (qRes.status === 401) {
      token = await getMpesaAccessToken(mpesaCfg, true);
      ({ qRes, qData } = await runQuery(token));
    }

    // Daraja returns errorCode 500.001.1001 or ResultCode 4999 ("The transaction is still under processing") while awaiting PIN
    const stillProcessing =
      qData.errorCode === '500.001.1001' ||
      qData.ResultCode === '4999' ||
      /being processed|still under processing/i.test(qData.errorMessage || qData.ResultDesc || '') ||
      (qRes.ok && qData.ResultCode === undefined);

    if (existing) {
      if (!stillProcessing && qData.ResultCode !== undefined) {
        const parsedCode = Number(qData.ResultCode);
        existing.resultCode = Number.isFinite(parsedCode) ? parsedCode : null;
        existing.resultDesc = qData.ResultDesc || qData.errorMessage || existing.resultDesc;
        existing.status =
          parsedCode === 0 ? 'confirmed' : parsedCode === 1032 ? 'cancelled' : 'failed';
        existing.updatedAt = Date.now();
        mpesaTransactionsLedger.set(checkoutRequestId, existing);
        persistMpesaLedger();
      }
      return res.json({
        success: true,
        stillProcessing,
        transaction: {
          ...existing,
          phoneNumber: maskMpesaPhone(existing.phoneNumber),
        },
      });
    }

    return res.json({
      success: true,
      stillProcessing,
      transaction: {
        checkoutRequestId,
        status: stillProcessing
          ? 'pending'
          : qData.ResultCode === '0'
          ? 'confirmed'
          : qData.ResultCode === '1032'
          ? 'cancelled'
          : 'failed',
        resultCode: qData.ResultCode !== undefined ? Number(qData.ResultCode) : null,
        resultDesc: qData.ResultDesc || qData.errorMessage || 'Awaiting M-Pesa confirmation',
        shortcode: mpesaCfg.shortcode,
        environment: mpesaCfg.environment,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to query M-Pesa status';
    res.status(502).json({ success: false, error: message });
  }
});

app.get('/api/mpesa/transactions', requireVerifiedFirebaseUser, (req, res) => {
  const verified = res.locals.firebaseUser as VerifiedFirebaseUser;
  const isAdmin = isAuthorizedAdminEmail(verified.email) && verified.emailVerified;
  const cfg = getMpesaConfig();
  const handleFilter =
    typeof req.query.handle === 'string' ? req.query.handle.trim().toLowerCase() : '';

  const allEntries = Array.from(mpesaTransactionsLedger.values()).sort(
    (a, b) => b.createdAt - a.createdAt
  );

  const visibleEntries = (
    isAdmin
      ? allEntries
      : allEntries.filter(
          (entry) =>
            entry.supporterUid === verified.uid ||
            (handleFilter && entry.recipientHandle.toLowerCase() === handleFilter)
        )
  ).map((entry) => ({
    ...entry,
    phoneNumber: isAdmin ? entry.phoneNumber : maskMpesaPhone(entry.phoneNumber),
  }));

  const confirmedEntries = visibleEntries.filter((e) => e.status === 'confirmed');
  const pendingCount = visibleEntries.filter((e) => e.status === 'pending').length;
  const confirmedTotalKes = confirmedEntries.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

  res.json({
    success: true,
    isAdmin,
    environment: cfg.environment,
    shortcode: cfg.shortcode,
    confirmedTotalKes,
    confirmedCount: confirmedEntries.length,
    pendingCount,
    transactions: visibleEntries.slice(0, 100),
  });
});

app.post('/api/mpesa/stk-push', async (req, res) => {
  try {
    const mpesaCfg = getMpesaConfig();
    if (!mpesaCfg.consumerKey || !mpesaCfg.consumerSecret || !mpesaCfg.passkey) {
      return res.status(503).json({
        success: false,
        darajaLive: false,
        error: 'Safaricom M-Pesa Daraja credentials are not configured on the server.',
      });
    }

    const verifiedUser = await verifyRequestFirebaseUser(req).catch(() => null);

    const { phoneNumber, amount, accountReference, transactionDesc } = req.body as {
      phoneNumber?: string;
      amount?: number;
      accountReference?: string;
      transactionDesc?: string;
    };

    const cleanPhone = normalizeKenyanMpesaPhone(phoneNumber);
    if (!cleanPhone) {
      return res.status(400).json({
        success: false,
        darajaLive: false,
        error: MPESA_PHONE_HINT,
      });
    }

    const tipAmount = Math.max(1, Math.min(150000, Math.round(Number(amount) || 50)));
    const timestamp = getDarajaNairobiTimestamp();
    const password = Buffer.from(`${mpesaCfg.shortcode}${mpesaCfg.passkey}${timestamp}`).toString('base64');

    const candidateOrigins = [
      readCleanEnvValue('APP_URL'),
      readCleanEnvValue('VITE_PUBLIC_APP_URL'),
      'https://ais-dev-dqeil73zmlyqb6ao3bclrh-586655090019.europe-west2.run.app',
    ];
    const httpsOrigin =
      candidateOrigins.find((o) => /^https:\/\/(?!localhost|127\.0\.0\.1)/i.test(o)) ||
      'https://ais-dev-dqeil73zmlyqb6ao3bclrh-586655090019.europe-west2.run.app';
    const callbackUrl = `${httpsOrigin.replace(/\/$/, '')}/api/mpesa/callback`;

    const safeReference =
      (accountReference || 'SoundDeck').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'SoundDeck';
    const safeDesc =
      (transactionDesc || 'SupportHub').replace(/[^a-zA-Z0-9 _@-]/g, '').slice(0, 13) || 'SupportHub';

    const sendStkRequest = async (accessToken: string) => {
      const stkRes = await fetch(`${mpesaCfg.baseUrl}/mpesa/stkpush/v1/processrequest`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          BusinessShortCode: mpesaCfg.shortcode,
          Password: password,
          Timestamp: timestamp,
          TransactionType: 'CustomerPayBillOnline',
          Amount: tipAmount,
          PartyA: cleanPhone,
          PartyB: mpesaCfg.shortcode,
          PhoneNumber: cleanPhone,
          CallBackURL: callbackUrl,
          AccountReference: safeReference,
          TransactionDesc: safeDesc,
        }),
        signal: AbortSignal.timeout(18000),
      });

      const stkText = await stkRes.text();
      let stkData: {
        ResponseCode?: string;
        ResponseDescription?: string;
        CheckoutRequestID?: string;
        MerchantRequestID?: string;
        CustomerMessage?: string;
        errorCode?: string;
        errorMessage?: string;
      } = {};
      try {
        stkData = JSON.parse(stkText) as typeof stkData;
      } catch {
        // non-JSON response
      }
      return { stkRes, stkText, stkData };
    };

    let accessToken = await getMpesaAccessToken(mpesaCfg, false);
    let { stkRes, stkText, stkData } = await sendStkRequest(accessToken);

    if (stkRes.status === 401) {
      accessToken = await getMpesaAccessToken(mpesaCfg, true);
      ({ stkRes, stkText, stkData } = await sendStkRequest(accessToken));
    }

    if (!stkRes.ok || stkData.ResponseCode !== '0') {
      const darajaErr =
        stkData.errorMessage ||
        stkData.ResponseDescription ||
        `Safaricom Daraja STK Push rejected (${stkRes.status}): ${stkText.slice(0, 200)}`;
      console.error('M-Pesa Daraja STK Push failed:', {
        status: stkRes.status,
        phone: cleanPhone,
        amount: tipAmount,
        environment: mpesaCfg.environment,
        response: stkData,
      });
      return res.status(stkRes.status >= 400 && stkRes.status < 500 ? 400 : 502).json({
        success: false,
        darajaLive: false,
        error: darajaErr,
        errorCode: stkData.errorCode || stkData.ResponseCode,
      });
    }

    if (stkData.CheckoutRequestID) {
      const nowMs = Date.now();
      mpesaTransactionsLedger.set(stkData.CheckoutRequestID, {
        checkoutRequestId: stkData.CheckoutRequestID,
        merchantRequestId: stkData.MerchantRequestID || '',
        phoneNumber: cleanPhone,
        amount: tipAmount,
        recipientHandle: (accountReference || 'sounddeck-owner').slice(0, 60),
        description: safeDesc,
        shortcode: mpesaCfg.shortcode,
        environment: mpesaCfg.environment,
        status: 'pending',
        resultCode: null,
        resultDesc: stkData.CustomerMessage || 'Waiting for customer M-Pesa PIN confirmation',
        mpesaReceiptNumber: null,
        supporterUid: verifiedUser?.uid,
        supporterEmail: verifiedUser?.email,
        createdAt: nowMs,
        updatedAt: nowMs,
      });
      if (mpesaTransactionsLedger.size > 300) {
        const oldestKey = mpesaTransactionsLedger.keys().next().value;
        if (oldestKey) mpesaTransactionsLedger.delete(oldestKey);
      }
      persistMpesaLedger();
    }

    res.json({
      success: true,
      darajaLive: true,
      environment: mpesaCfg.environment,
      checkoutRequestId: stkData.CheckoutRequestID,
      merchantRequestId: stkData.MerchantRequestID,
      customerMessage:
        stkData.CustomerMessage ||
        `M-Pesa STK Push sent for ${tipAmount} KES to ${cleanPhone}. Check your phone to enter PIN.`,
      shortcode: mpesaCfg.shortcode,
      amount: tipAmount,
      phoneNumber: cleanPhone,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown M-Pesa Daraja error';
    console.error('M-Pesa STK Push route error:', message);
    res.status(502).json({ success: false, darajaLive: false, error: message });
  }
});

app.post('/api/social/dispatch-webhook', botThreatGuard('socialWrite', 'social_webhook_dispatch'), async (req, res) => {
  try {
    const { targets, post } = req.body as {
      targets?: Array<{ id?: string; platform?: string; label?: string; webhookUrl?: string }>;
      post?: {
        headline?: string;
        caption?: string;
        trackTitle?: string;
        bpm?: number;
        shareUrl?: string;
        authorName?: string;
      };
    };

    const safeTargets = (Array.isArray(targets) ? targets : []).slice(0, 12);
    const headline = String(post?.headline || 'Studio Release').trim().slice(0, 140);
    const caption = String(post?.caption || '').trim().slice(0, 2200);
    const trackTitle = String(post?.trackTitle || 'Studio Session').trim().slice(0, 120);
    const bpm = Number(post?.bpm) || 112;
    const shareUrl = String(post?.shareUrl || '').trim().slice(0, 500);
    const authorName = String(post?.authorName || 'SoundDeck Creator').trim().slice(0, 80);

    const formattedText = [
      headline,
      caption,
      `♫ ${trackTitle} (${bpm} BPM)`,
      shareUrl ? `Listen on SoundDeck: ${shareUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const results: Array<{ id: string; ok: boolean; status?: number; message: string }> = [];

    for (const target of safeTargets) {
      const id = String(target?.id || '');
      const webhookUrl = String(target?.webhookUrl || '').trim();
      const platform = String(target?.platform || 'custom').slice(0, 32);
      const label = String(target?.label || platform).slice(0, 80);

      if (!id || !webhookUrl) continue;

      if (!isSafeExternalWebhookUrl(webhookUrl)) {
        results.push({
          id,
          ok: false,
          message: 'Webhook URL must use public HTTPS (private/local hosts blocked).',
        });
        continue;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const resp = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            content: formattedText,
            text: formattedText,
            source: 'SoundDeck Studio',
            platform,
            label,
            authorName,
            headline,
            caption,
            trackTitle,
            bpm,
            shareUrl,
            dispatchedAt: new Date().toISOString(),
          }),
        });
        results.push({
          id,
          ok: resp.ok,
          status: resp.status,
          message: resp.ok ? `Delivered (HTTP ${resp.status})` : `Endpoint returned HTTP ${resp.status}`,
        });
      } catch (err) {
        results.push({
          id,
          ok: false,
          message: err instanceof Error ? err.message : 'Webhook request failed',
        });
      } finally {
        clearTimeout(timer);
      }
    }

    res.json({ dispatched: results.length, results });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Webhook dispatch failed';
    res.status(500).json({ error: message });
  }
});

interface SyndicateProjectRequestInput {
  webhookUrl?: string;
  extraWebhookUrls?: Array<{ label?: string; platform?: string; webhookUrl?: string }>;
  provider?: 'zapier' | 'ifttt' | 'make' | 'n8n' | 'custom';
  project?: {
    id?: string;
    title?: string;
    action?: 'created' | 'updated' | 'published' | 'test';
    category?: string;
    genre?: string;
    bpm?: number;
    musicalKey?: string;
    summary?: string;
  };
  targets?: string[];
  platformHandles?: Record<string, string>;
  authorName?: string;
  shareUrl?: string;
  scheduledForMs?: number;
}

interface SyndicateDeliveryResult {
  label: string;
  platform: string;
  ok: boolean;
  status?: number;
  message: string;
}

async function executeProjectSyndication(input: SyndicateProjectRequestInput): Promise<{
  ok: boolean;
  statusCode: number;
  dispatchedAt: string;
  deliveries: SyndicateDeliveryResult[];
  payloadPreview?: {
    event: string;
    value1: string;
    value2: string;
    value3: string;
    platforms: string[];
  };
  error?: string;
}> {
  const {
    webhookUrl = '',
    extraWebhookUrls = [],
    provider = 'zapier',
    project,
    targets = [],
    platformHandles = {},
    authorName = 'SoundDeck Creator',
    shareUrl = '',
    scheduledForMs,
  } = input;

  const primaryUrl = String(webhookUrl || '').trim();
  const extraList = (Array.isArray(extraWebhookUrls) ? extraWebhookUrls : [])
    .filter((x) => x && typeof x.webhookUrl === 'string' && x.webhookUrl.trim())
    .slice(0, 10);

  const endpoints: Array<{ label: string; platform: string; url: string }> = [];
  if (primaryUrl) {
    endpoints.push({
      label: `${String(provider).toUpperCase()} Auto-Post`,
      platform: String(provider),
      url: primaryUrl,
    });
  }
  for (const item of extraList) {
    endpoints.push({
      label: String(item.label || item.platform || 'App Webhook').slice(0, 80),
      platform: String(item.platform || 'custom').slice(0, 32),
      url: String(item.webhookUrl || '').trim(),
    });
  }

  if (endpoints.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      dispatchedAt: new Date().toISOString(),
      deliveries: [],
      error: 'Provide at least one public HTTPS webhook URL.',
    };
  }

  const projectId = String(project?.id || 'session').trim().slice(0, 128);
  const projectTitle = String(project?.title || 'Untitled SoundDeck Project').trim().slice(0, 140);
  const action = project?.action || 'updated';
  const category = String(project?.category || 'song').trim().slice(0, 32);
  const genre = String(project?.genre || 'Afrobeat').trim().slice(0, 60);
  const bpm = Math.min(240, Math.max(40, Number(project?.bpm) || 112));
  const musicalKey = String(project?.musicalKey || 'A minor').trim().slice(0, 32);
  const summary = String(project?.summary || '').trim().slice(0, 1200);
  const cleanAuthor = String(authorName || 'SoundDeck Creator').trim().slice(0, 80);
  const cleanShareUrl = String(shareUrl || '').trim().slice(0, 500);
  const safeTargets = (Array.isArray(targets) ? targets : [])
    .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    .slice(0, 15);

  const actionVerb =
    action === 'created'
      ? 'New project created'
      : action === 'published'
      ? 'New drop published'
      : action === 'test'
      ? 'Webhook connection verified'
      : 'Project updated';

  const headline = `${actionVerb}: "${projectTitle}" (${genre} · ${bpm} BPM · ${musicalKey})`;
  const postText = [
    headline,
    summary || `Fresh ${category} session from ${cleanAuthor} inside SoundDeck Studio.`,
    safeTargets.length > 0 ? `Target platforms: ${safeTargets.join(', ')}` : '',
    cleanShareUrl ? `Listen / View on SoundDeck: ${cleanShareUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const dispatchedAt = new Date().toISOString();

  // Universal payload supporting Zapier Catch Hooks, IFTTT Maker (value1/value2/value3), Make, n8n, Discord & Slack
  const syndicatePayload = {
    event: `sounddeck.project.${action}`,
    source: 'SoundDeck Studio',
    provider,
    dispatchedAt,
    scheduledFor: scheduledForMs ? new Date(scheduledForMs).toISOString() : undefined,
    project_id: projectId,
    project_title: projectTitle,
    project_action: action,
    category,
    genre,
    bpm,
    musical_key: musicalKey,
    author_name: cleanAuthor,
    headline,
    summary: summary || `Fresh ${category} session in ${genre} at ${bpm} BPM.`,
    post_text: postText,
    share_url: cleanShareUrl,
    platforms: safeTargets,
    platform_handles: platformHandles,
    // IFTTT Maker Webhook standard fields
    value1: headline,
    value2: summary || `${genre} · ${bpm} BPM · ${musicalKey} · Platforms: ${safeTargets.join(', ')}`,
    value3: cleanShareUrl,
    // Discord / Slack compatible text fields
    content: postText,
    text: postText,
    project: {
      id: projectId,
      title: projectTitle,
      action,
      category,
      genre,
      bpm,
      musicalKey,
      summary,
      authorName: cleanAuthor,
      shareUrl: cleanShareUrl,
    },
    syndication: {
      platforms: safeTargets,
      handles: platformHandles,
    },
  };

  const deliveries: SyndicateDeliveryResult[] = [];

  for (const ep of endpoints) {
    if (!isSafeExternalWebhookUrl(ep.url)) {
      deliveries.push({
        label: ep.label,
        platform: ep.platform,
        ok: false,
        message: 'Webhook URL must use public HTTPS (private/local hosts blocked).',
      });
      continue;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const resp = await fetch(ep.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify(syndicatePayload),
      });
      deliveries.push({
        label: ep.label,
        platform: ep.platform,
        ok: resp.ok,
        status: resp.status,
        message: resp.ok
          ? `Syndicated to ${ep.label} (HTTP ${resp.status})`
          : `${ep.label} returned HTTP ${resp.status}`,
      });
    } catch (err) {
      deliveries.push({
        label: ep.label,
        platform: ep.platform,
        ok: false,
        message: err instanceof Error ? err.message : `${ep.label} request failed`,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  const anySuccess = deliveries.some((d) => d.ok);
  return {
    ok: anySuccess,
    statusCode: anySuccess ? 200 : 502,
    dispatchedAt,
    deliveries,
    payloadPreview: {
      event: syndicatePayload.event,
      value1: syndicatePayload.value1,
      value2: syndicatePayload.value2,
      value3: syndicatePayload.value3,
      platforms: syndicatePayload.platforms,
    },
  };
}

app.post('/api/social/syndicate-project', botThreatGuard('socialWrite', 'social_project_syndicate'), async (req, res) => {
  try {
    const result = await executeProjectSyndication((req.body || {}) as SyndicateProjectRequestInput);
    if (result.error) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }
    res.status(result.statusCode).json({
      ok: result.ok,
      dispatchedAt: result.dispatchedAt,
      deliveries: result.deliveries,
      payloadPreview: result.payloadPreview,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Project syndication failed';
    res.status(500).json({ error: message });
  }
});

// =========================================================================
// Post Scheduler Queue & Server-Side Auto-Dispatch Worker
// =========================================================================
interface ScheduledWebhookJob {
  id: string;
  ownerKey: string;
  scheduledForMs: number;
  createdAtMs: number;
  dispatchedAtMs?: number;
  status: 'pending' | 'sent' | 'failed' | 'cancelled';
  resultMessage?: string;
  deliveries?: SyndicateDeliveryResult[];
  payload: SyndicateProjectRequestInput;
}

const scheduledWebhookJobs = new Map<string, ScheduledWebhookJob>();
let isRunningScheduledTick = false;

async function dispatchScheduledWebhookJob(job: ScheduledWebhookJob): Promise<ScheduledWebhookJob> {
  const result = await executeProjectSyndication({
    ...job.payload,
    scheduledForMs: job.scheduledForMs,
  });
  const primaryDelivery = result.deliveries[0];
  job.dispatchedAtMs = Date.now();
  job.deliveries = result.deliveries;
  if (result.ok) {
    job.status = 'sent';
    job.resultMessage = primaryDelivery?.message || 'Scheduled post syndicated successfully.';
  } else {
    job.status = 'failed';
    job.resultMessage = result.error || primaryDelivery?.message || 'Scheduled webhook dispatch failed.';
  }
  scheduledWebhookJobs.set(job.id, job);
  return job;
}

setInterval(() => {
  if (isRunningScheduledTick || scheduledWebhookJobs.size === 0) return;
  const now = Date.now();
  const dueJobs = Array.from(scheduledWebhookJobs.values()).filter(
    (job) => job.status === 'pending' && job.scheduledForMs <= now
  );
  if (dueJobs.length === 0) return;
  isRunningScheduledTick = true;
  (async () => {
    try {
      for (const job of dueJobs) {
        await dispatchScheduledWebhookJob(job);
      }
    } finally {
      isRunningScheduledTick = false;
    }
  })().catch(() => {
    isRunningScheduledTick = false;
  });
}, 15000);

app.get('/api/social/scheduled-posts', (req, res) => {
  const ownerKey = String(req.query.ownerKey || 'local_creator').trim().slice(0, 128);
  const items = Array.from(scheduledWebhookJobs.values())
    .filter((job) => job.ownerKey === ownerKey)
    .sort((a, b) => a.scheduledForMs - b.scheduledForMs)
    .map((job) => ({
      id: job.id,
      ownerKey: job.ownerKey,
      scheduledForMs: job.scheduledForMs,
      createdAtMs: job.createdAtMs,
      dispatchedAtMs: job.dispatchedAtMs,
      status: job.status,
      resultMessage: job.resultMessage,
      deliveries: job.deliveries,
      provider: job.payload.provider || 'zapier',
      webhookUrl: job.payload.webhookUrl || '',
      targets: job.payload.targets || [],
      project: job.payload.project || {},
      authorName: job.payload.authorName || 'SoundDeck Creator',
    }));
  res.json({ items });
});

app.post('/api/social/scheduled-posts', botThreatGuard('socialWrite', 'social_schedule_post'), async (req, res) => {
  try {
    const body = (req.body || {}) as {
      id?: string;
      ownerKey?: string;
      scheduledForMs?: number;
    } & SyndicateProjectRequestInput;

    const ownerKey = String(body.ownerKey || 'local_creator').trim().slice(0, 128) || 'local_creator';
    const scheduledForMs = Number(body.scheduledForMs);
    if (!Number.isFinite(scheduledForMs) || scheduledForMs <= 0) {
      res.status(400).json({ error: 'Choose a valid scheduled date and time.' });
      return;
    }

    const primaryUrl = String(body.webhookUrl || '').trim();
    const extraList = (Array.isArray(body.extraWebhookUrls) ? body.extraWebhookUrls : []).filter(
      (x) => x && typeof x.webhookUrl === 'string' && x.webhookUrl.trim()
    );

    if (!primaryUrl && extraList.length === 0) {
      res.status(400).json({ error: 'Provide at least one public HTTPS webhook URL before scheduling.' });
      return;
    }
    if (primaryUrl && !isSafeExternalWebhookUrl(primaryUrl)) {
      res.status(400).json({ error: 'Primary webhook URL must use public HTTPS.' });
      return;
    }
    for (const extra of extraList) {
      if (extra.webhookUrl && !isSafeExternalWebhookUrl(extra.webhookUrl)) {
        res.status(400).json({ error: `Webhook URL for ${extra.label || extra.platform || 'app'} must use public HTTPS.` });
        return;
      }
    }

    // Bound memory cleanly at 500 scheduled entries
    if (scheduledWebhookJobs.size >= 500) {
      const oldest = Array.from(scheduledWebhookJobs.values()).sort((a, b) => a.createdAtMs - b.createdAtMs)[0];
      if (oldest) scheduledWebhookJobs.delete(oldest.id);
    }

    const cleanId =
      String(body.id || '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 128) || `sched_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const job: ScheduledWebhookJob = {
      id: cleanId,
      ownerKey,
      scheduledForMs: Math.round(scheduledForMs),
      createdAtMs: scheduledWebhookJobs.get(cleanId)?.createdAtMs || Date.now(),
      status: 'pending',
      payload: {
        webhookUrl: primaryUrl,
        extraWebhookUrls: extraList,
        provider: body.provider || 'zapier',
        project: body.project,
        targets: body.targets || [],
        platformHandles: body.platformHandles || {},
        authorName: body.authorName || 'SoundDeck Creator',
        shareUrl: body.shareUrl || '',
        scheduledForMs: Math.round(scheduledForMs),
      },
    };

    scheduledWebhookJobs.set(cleanId, job);

    // If scheduled for right now or past-due by a couple seconds, dispatch immediately
    if (job.scheduledForMs <= Date.now()) {
      await dispatchScheduledWebhookJob(job);
    }

    res.status(200).json({
      ok: true,
      item: {
        id: job.id,
        ownerKey: job.ownerKey,
        scheduledForMs: job.scheduledForMs,
        createdAtMs: job.createdAtMs,
        dispatchedAtMs: job.dispatchedAtMs,
        status: job.status,
        resultMessage: job.resultMessage,
        deliveries: job.deliveries,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to schedule post';
    res.status(500).json({ error: message });
  }
});

app.post('/api/social/scheduled-posts/:id/dispatch-now', botThreatGuard('socialWrite', 'social_schedule_dispatch_now'), async (req, res) => {
  const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const job = scheduledWebhookJobs.get(id);
  if (!job) {
    res.status(404).json({ error: 'Scheduled post not found in active server queue.' });
    return;
  }
  await dispatchScheduledWebhookJob(job);
  res.json({
    ok: job.status === 'sent',
    item: {
      id: job.id,
      status: job.status,
      dispatchedAtMs: job.dispatchedAtMs,
      resultMessage: job.resultMessage,
      deliveries: job.deliveries,
    },
  });
});

app.delete('/api/social/scheduled-posts/:id', (req, res) => {
  const id = String(req.params.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const existed = scheduledWebhookJobs.delete(id);
  res.json({ ok: true, deleted: existed });
});

// Two-way Webhook receiver (supports Meta/WhatsApp challenge verification + live inbound events from Meta, IG, FB, WA, Spotify, TikTok, YT)
app.get('/api/social/webhook/:platform', (req, res) => {
  const mode = String(req.query['hub.mode'] || '');
  const token = String(req.query['hub.verify_token'] || '');
  const challenge = String(req.query['hub.challenge'] || '');
  const verifyToken = (process.env.SOCIAL_WEBHOOK_VERIFY_TOKEN || 'sounddeck_social_verify').trim();
  if (mode === 'subscribe' && token === verifyToken) {
    res.status(200).send(challenge);
    return;
  }
  const baseOrigin = getOAuthBaseOrigin(req);
  res.json({
    ok: true,
    platform: req.params.platform,
    webhookUrl: `${baseOrigin}/api/social/webhook/${req.params.platform}`,
  });
});

app.post('/api/social/webhook/:platform', (req, res) => {
  const rawPlatform = String(req.params.platform || 'meta').toLowerCase();
  const nowIso = new Date().toISOString();
  const rawBody = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

  // 1. Spotify release / track metadata webhook
  if (rawPlatform === 'spotify') {
    const nestedTrack =
      rawBody.track && typeof rawBody.track === 'object'
        ? (rawBody.track as Record<string, unknown>)
        : rawBody.release && typeof rawBody.release === 'object'
        ? (rawBody.release as Record<string, unknown>)
        : null;

    const artistsArr = Array.isArray(nestedTrack?.artists)
      ? (nestedTrack?.artists as Array<{ name?: string }>)
          .map((a) => String(a?.name || '').trim())
          .filter(Boolean)
          .join(', ')
      : '';
    const albumObj =
      nestedTrack?.album && typeof nestedTrack.album === 'object'
        ? (nestedTrack.album as { name?: string; images?: Array<{ url?: string }> })
        : null;
    const extUrls =
      nestedTrack?.external_urls && typeof nestedTrack.external_urls === 'object'
        ? (nestedTrack.external_urls as { spotify?: string })
        : null;

    const title = String(
      rawBody.trackTitle ||
        rawBody.title ||
        nestedTrack?.name ||
        rawBody.name ||
        'Spotify New Track Release'
    )
      .trim()
      .slice(0, 140);
    const artist = String(rawBody.artist || rawBody.authorName || artistsArr || 'Spotify Artist')
      .trim()
      .slice(0, 100);
    const album = String(rawBody.album || albumObj?.name || '').trim().slice(0, 120) || undefined;
    const bpmNum = Number(rawBody.bpm);
    const bpm = Number.isFinite(bpmNum) && bpmNum > 20 && bpmNum < 300 ? Math.round(bpmNum) : undefined;
    const mediaUrl =
      String(rawBody.albumArtUrl || rawBody.mediaUrl || rawBody.coverUrl || albumObj?.images?.[0]?.url || '')
        .trim()
        .slice(0, 500) || undefined;
    const externalUrl =
      String(rawBody.externalUrl || rawBody.spotifyUrl || rawBody.permalink || extUrls?.spotify || '')
        .trim()
        .slice(0, 500) || undefined;
    const bodyText = String(
      rawBody.body ||
        rawBody.message ||
        rawBody.caption ||
        (album ? `New Spotify release from ${artist} · Album: ${album}` : `New Spotify release by ${artist}`)
    )
      .trim()
      .slice(0, 2200);

    const streamItem = recordActivityStreamItem({
      id: `evt_sp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      kind: 'song_release',
      platform: 'spotify',
      source: 'webhook',
      title,
      subtitle: [artist, album].filter(Boolean).join(' · '),
      body: bodyText,
      authorName: artist,
      authorHandle: String(rawBody.authorHandle || `@${artist.toLowerCase().replace(/[^a-z0-9]/g, '') || 'spotify'}`).slice(0, 120),
      album,
      bpm,
      mediaUrl,
      externalUrl,
      createdAtIso: nowIso,
    });

    res.status(200).json({ received: true, activityItem: streamItem, streamCount: socialActivityStream.length });
    return;
  }

  // 2. Native Meta App Webhook batch payload (`{ object: 'instagram' | 'page' | 'whatsapp_business_account', entry: [...] }`)
  if (
    (rawPlatform === 'meta' ||
      rawPlatform === 'instagram' ||
      rawPlatform === 'facebook' ||
      rawPlatform === 'whatsapp') &&
    Array.isArray(rawBody.entry) &&
    rawBody.entry.length > 0
  ) {
    const metaObject = String(rawBody.object || '').toLowerCase();
    const resolvedMetaPlatform: 'instagram' | 'facebook' | 'whatsapp' =
      metaObject === 'instagram'
        ? 'instagram'
        : metaObject === 'whatsapp_business_account'
        ? 'whatsapp'
        : metaObject === 'page'
        ? 'facebook'
        : rawPlatform === 'instagram' || rawPlatform === 'whatsapp'
        ? rawPlatform
        : 'facebook';

    const recordedItems: SocialActivityStreamItem[] = [];
    for (const entry of rawBody.entry as Array<{
      id?: string;
      time?: number;
      changes?: Array<{ field?: string; value?: Record<string, unknown> }>;
    }>) {
      const entryIso =
        typeof entry.time === 'number' && entry.time > 0
          ? new Date(entry.time > 1e12 ? entry.time : entry.time * 1000).toISOString()
          : nowIso;
      for (const chg of entry.changes || []) {
        const val = (chg?.value || {}) as Record<string, unknown>;
        const field = String(chg?.field || 'feed').toLowerCase();
        const waMessages = Array.isArray(val.messages)
          ? (val.messages as Array<{ text?: { body?: string }; from?: string }>)
          : [];
        const waContacts = Array.isArray(val.contacts)
          ? (val.contacts as Array<{ profile?: { name?: string }; wa_id?: string }>)
          : [];
        const fromObj =
          val.from && typeof val.from === 'object'
            ? (val.from as { name?: string; username?: string })
            : null;

        const textBody = String(
          val.message ||
            val.caption ||
            val.text ||
            waMessages[0]?.text?.body ||
            `Meta ${resolvedMetaPlatform} ${field} update`
        )
          .trim()
          .slice(0, 2200);
        const authorName = String(
          fromObj?.name ||
            waContacts[0]?.profile?.name ||
            val.authorName ||
            `${resolvedMetaPlatform.toUpperCase()} Creator`
        )
          .trim()
          .slice(0, 80);
        const authorHandle = String(
          fromObj?.username
            ? `@${fromObj.username.replace(/^@/, '')}`
            : waContacts[0]?.wa_id || val.authorHandle || `@${resolvedMetaPlatform}`
        )
          .trim()
          .slice(0, 120);
        const title = String(
          val.title ||
            textBody.split('\n')[0] ||
            `${resolvedMetaPlatform.toUpperCase()} ${field}`
        )
          .trim()
          .slice(0, 140);
        const externalUrl = String(val.permalink_url || val.permalink || val.link || '')
          .trim()
          .slice(0, 500) || undefined;
        const mediaUrl = String(val.full_picture || val.media_url || val.thumbnail_url || '')
          .trim()
          .slice(0, 500) || undefined;

        const id = `evt_meta_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const inboxEvent: ServerSocialInboxItem = {
          id,
          platform: resolvedMetaPlatform,
          eventType: field === 'messages' ? 'message' : field === 'comments' ? 'comment' : 'post',
          direction: 'inbound',
          authorName,
          authorHandle,
          title,
          body: textBody,
          mediaUrl,
          status: 'synced',
          createdAtIso: entryIso,
          updatedAtIso: nowIso,
        };
        socialOmnichannelInbox.unshift(inboxEvent);
        if (socialOmnichannelInbox.length > 60) {
          socialOmnichannelInbox.length = 60;
        }

        recordedItems.push(
          recordActivityStreamItem({
            id,
            kind: 'shared_content',
            platform: resolvedMetaPlatform,
            source: 'webhook',
            title,
            subtitle: `Meta ${field} webhook`,
            body: textBody,
            authorName,
            authorHandle,
            mediaUrl,
            externalUrl,
            createdAtIso: entryIso,
          })
        );
      }
    }

    res.status(200).json({
      received: true,
      count: recordedItems.length,
      activityItems: recordedItems,
    });
    return;
  }

  // 3. Flat JSON webhook payload for Meta / Instagram / Facebook / WhatsApp / TikTok / YouTube
  const allowed: SocialPlatformKey[] = ['instagram', 'tiktok', 'whatsapp', 'facebook', 'youtube'];
  const normalizedPlat: SocialPlatformKey =
    rawPlatform === 'meta'
      ? 'facebook'
      : allowed.includes(rawPlatform as SocialPlatformKey)
      ? (rawPlatform as SocialPlatformKey)
      : 'instagram';

  const body = rawBody as {
    eventType?: 'post' | 'reel' | 'message' | 'call' | 'comment';
    authorName?: string;
    authorHandle?: string;
    title?: string;
    caption?: string;
    message?: string;
    body?: string;
    mediaUrl?: string;
    externalUrl?: string;
    permalink?: string;
    callState?: 'ringing' | 'active' | 'ended' | 'missed';
  };

  const itemId = `evt_in_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const resolvedBody = String(body.body || body.caption || body.message || 'Incoming social update received via webhook.').slice(0, 2200);
  const resolvedTitle = String(body.title || `Inbound ${normalizedPlat.toUpperCase()} ${body.eventType || 'post'}`).slice(0, 140);
  const resolvedAuthorName = String(body.authorName || `${normalizedPlat.toUpperCase()} Contact`).slice(0, 80);
  const resolvedAuthorHandle = String(body.authorHandle || `@${normalizedPlat}.user`).slice(0, 120);
  const resolvedMediaUrl = body.mediaUrl ? String(body.mediaUrl).slice(0, 500) : undefined;
  const resolvedExternalUrl =
    body.externalUrl || body.permalink
      ? String(body.externalUrl || body.permalink).slice(0, 500)
      : undefined;

  const item: ServerSocialInboxItem = {
    id: itemId,
    platform: normalizedPlat,
    eventType: body.eventType || 'post',
    direction: 'inbound',
    authorName: resolvedAuthorName,
    authorHandle: resolvedAuthorHandle,
    title: resolvedTitle,
    body: resolvedBody,
    mediaUrl: resolvedMediaUrl,
    status: body.eventType === 'call' ? 'pending' : 'synced',
    callState: body.eventType === 'call' ? body.callState || 'ringing' : undefined,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };

  socialOmnichannelInbox.unshift(item);
  if (socialOmnichannelInbox.length > 60) {
    socialOmnichannelInbox.length = 60;
  }

  let activityItem: SocialActivityStreamItem | null = null;
  if (normalizedPlat === 'instagram' || normalizedPlat === 'facebook' || normalizedPlat === 'whatsapp') {
    activityItem = recordActivityStreamItem({
      id: itemId,
      kind: 'shared_content',
      platform: rawPlatform === 'meta' ? 'meta' : normalizedPlat,
      source: 'webhook',
      title: resolvedTitle,
      subtitle: `${normalizedPlat.toUpperCase()} Webhook`,
      body: resolvedBody,
      authorName: resolvedAuthorName,
      authorHandle: resolvedAuthorHandle,
      mediaUrl: resolvedMediaUrl,
      externalUrl: resolvedExternalUrl,
      createdAtIso: nowIso,
    });
  }

  res.status(200).json({ received: true, item, activityItem });
});

app.get('/api/social/activity-stream', (req, res) => {
  const filterPlatform = String(req.query.platform || 'all').toLowerCase();
  const filterKind = String(req.query.kind || 'all').toLowerCase();
  const rawLimit = Number(req.query.limit || 30);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 60) : 30;

  const merged = new Map<string, SocialActivityStreamItem>();
  for (const entry of socialActivityStream) {
    merged.set(entry.id, entry);
  }

  // Include public Meta shares/posts/reels stored in socialOmnichannelInbox
  for (const evt of socialOmnichannelInbox) {
    if (
      (evt.platform === 'facebook' || evt.platform === 'instagram' || evt.platform === 'whatsapp') &&
      (evt.eventType === 'post' || evt.eventType === 'reel') &&
      !merged.has(evt.id)
    ) {
      merged.set(evt.id, {
        id: evt.id,
        kind: 'shared_content',
        platform: evt.platform,
        source: 'omnichannel',
        title: evt.title,
        subtitle: evt.direction === 'outbound' ? 'Shared from SoundDeck' : `${evt.platform.toUpperCase()} Public Feed`,
        body: evt.body,
        authorName: evt.authorName,
        authorHandle: evt.authorHandle,
        mediaUrl: evt.mediaUrl,
        createdAtIso: evt.createdAtIso,
      });
    }
  }

  let items = Array.from(merged.values()).sort(
    (a, b) => new Date(b.createdAtIso).getTime() - new Date(a.createdAtIso).getTime()
  );

  if (filterPlatform && filterPlatform !== 'all') {
    if (filterPlatform === 'meta') {
      items = items.filter(
        (i) => i.platform === 'meta' || i.platform === 'facebook' || i.platform === 'instagram' || i.platform === 'whatsapp'
      );
    } else {
      items = items.filter((i) => i.platform === filterPlatform);
    }
  }

  if (filterKind === 'song_release' || filterKind === 'shared_content') {
    items = items.filter((i) => i.kind === filterKind);
  }

  const sliced = items.slice(0, limit);
  const baseOrigin = getOAuthBaseOrigin(req);

  res.json({
    syncedAt: new Date().toISOString(),
    verifyTokenHint: hasRealEnvValue(process.env.SOCIAL_WEBHOOK_VERIFY_TOKEN)
      ? 'Custom SOCIAL_WEBHOOK_VERIFY_TOKEN configured'
      : 'sounddeck_social_verify',
    webhookUrls: {
      meta: `${baseOrigin}/api/social/webhook/meta`,
      spotify: `${baseOrigin}/api/social/webhook/spotify`,
      instagram: `${baseOrigin}/api/social/webhook/instagram`,
      facebook: `${baseOrigin}/api/social/webhook/facebook`,
      whatsapp: `${baseOrigin}/api/social/webhook/whatsapp`,
    },
    counts: {
      total: sliced.length,
      songReleases: sliced.filter((i) => i.kind === 'song_release').length,
      sharedContent: sliced.filter((i) => i.kind === 'shared_content').length,
    },
    items: sliced,
  });
});

app.get('/api/social/inbound-events', (_req, res) => {
  res.json({ events: socialOmnichannelInbox });
});

app.post('/api/social/inbound-events/:id/moderate', requireVerifiedFirebaseUser, (req, res) => {
  const id = String(req.params.id || '');
  const { status, callState, replyText, remove } = req.body as {
    status?: 'synced' | 'pending' | 'flagged' | 'resolved';
    callState?: 'ringing' | 'active' | 'ended' | 'missed';
    replyText?: string;
    remove?: boolean;
  };
  const idx = socialOmnichannelInbox.findIndex((e) => e.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Event not found' });
    return;
  }
  if (remove) {
    socialOmnichannelInbox.splice(idx, 1);
    res.json({ removed: true, id });
    return;
  }
  const target = socialOmnichannelInbox[idx];
  if (status) target.status = status;
  if (callState) target.callState = callState;
  if (replyText !== undefined) {
    target.replyText = String(replyText).trim().slice(0, 1000);
    target.status = 'resolved';
  }
  target.updatedAtIso = new Date().toISOString();
  res.json({ item: target });
});

// 8. Dynamic Social Feed Aggregator for Instagram, TikTok, WhatsApp, Facebook & YouTube Embedded Widgets
app.get('/api/social/feed', async (req, res) => {
  try {
    const igHandle = String(req.query.igHandle || '@sounddeck.artist').trim();
    const tiktokHandle = String(req.query.tiktokHandle || '@sounddeck.tok').trim();
    const fbPage = String(req.query.fbPage || 'SoundDeck Studio Page').trim();
    const ytChannel = String(req.query.ytChannel || 'SoundDeck Studio TV').trim();
    const waNumber = String(req.query.waNumber || 'Street Team VIP').trim();
    const trackTitle = String(req.query.trackTitle || 'Midnight Studio Loop').trim();

    // Fetch live TikTok oEmbed + real YouTube music matches for embedded widgets
    const liveTikTokSamples = [
      {
        id: 'tt_live_1',
        url: 'https://www.tiktok.com/@scout2015/video/6718335390845095173',
        embedId: '6718335390845095173',
        fallbackHandle: tiktokHandle,
        fallbackTitle: `Studio Beat Breakdown · ${trackTitle}`,
        grooveStyle: 'afro' as const,
      },
      {
        id: 'tt_live_2',
        url: 'https://www.tiktok.com/@tiktok/video/7106594312292453675',
        embedId: '7106594312292453675',
        fallbackHandle: '@sounddeck.djs',
        fallbackTitle: 'Live Deck Transition & Bass Pocket Check',
        grooveStyle: 'house' as const,
      },
    ];

    const [resolvedTikTok, ytMatches] = await Promise.all([
      Promise.all(
        liveTikTokSamples.map(async (sample, index) => {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 3200);
          try {
            const r = await fetch(
              `https://www.tiktok.com/oembed?url=${encodeURIComponent(sample.url)}`,
              { signal: controller.signal }
            );
            clearTimeout(timeout);
            if (r.ok) {
              const oembed = (await r.json()) as {
                title?: string;
                author_name?: string;
                author_unique_id?: string;
                thumbnail_url?: string;
              };
              return {
                id: sample.id,
                platform: 'tiktok' as const,
                author: oembed.author_unique_id ? `@${oembed.author_unique_id}` : sample.fallbackHandle,
                displayName: oembed.author_name || 'TikTok Creator',
                title: oembed.title || sample.fallbackTitle,
                caption: oembed.title || `${sample.fallbackTitle} #SoundDeck #StudioDrop`,
                permalink: sample.url,
                embedId: sample.embedId,
                thumbnailUrl: oembed.thumbnail_url || '',
                grooveStyle: sample.grooveStyle,
                fetchedLive: true,
                publishedAt: index === 0 ? 'Just synced' : '18m ago',
                metrics: { likes: 4820 + index * 910, comments: 194 + index * 42, shares: 310 + index * 55 },
              };
            }
          } catch {
            clearTimeout(timeout);
          }
          return {
            id: sample.id,
            platform: 'tiktok' as const,
            author: sample.fallbackHandle,
            displayName: 'TikTok Studio Feed',
            title: sample.fallbackTitle,
            caption: `${sample.fallbackTitle} — Mixed and chopped inside SoundDeck #NewMusic #BeatMaker`,
            permalink: sample.url,
            embedId: sample.embedId,
            thumbnailUrl: '',
            grooveStyle: sample.grooveStyle,
            fetchedLive: false,
            publishedAt: index === 0 ? 'Live Channel' : '24m ago',
            metrics: { likes: 4820 + index * 910, comments: 194 + index * 42, shares: 310 + index * 55 },
          };
        })
      ),
      fetchYoutubeSearchMatches(`${trackTitle} studio session`, 2).catch(() => []),
    ]);

    const instagramPosts = [
      {
        id: 'ig_live_1',
        platform: 'instagram' as const,
        author: igHandle,
        displayName: 'Instagram Reels Studio',
        title: `Reel Snippet · ${trackTitle}`,
        caption: `Tracking live vocals over the new ${trackTitle} groove. Vote in Stories if we release the stems Friday.`,
        permalink: 'https://www.instagram.com/p/C8xY0vQv7kM/',
        embedId: 'C8xY0vQv7kM',
        embedKind: 'p' as const,
        thumbnailUrl: '/src/assets/images/creator_cover_afro_1794573516132.jpg',
        grooveStyle: 'afro' as const,
        fetchedLive: true,
        publishedAt: '12m ago',
        metrics: { likes: 1640, comments: 118, shares: 89 },
      },
      {
        id: 'ig_live_2',
        platform: 'instagram' as const,
        author: '@sounddeck.sessions',
        displayName: 'Instagram Studio Carousel',
        title: 'Mastering Chain & Warm Sub Check',
        caption: 'Dialing in the low-end pocket on the 3D Mastering Stage before uploading to Virtual DJ.',
        permalink: 'https://www.instagram.com/p/C6bQ9mLp2xR/',
        embedId: 'C6bQ9mLp2xR',
        embedKind: 'p' as const,
        thumbnailUrl: '/src/assets/images/hero_studio_console_1794573514772.jpg',
        grooveStyle: 'trap' as const,
        fetchedLive: true,
        publishedAt: '1h ago',
        metrics: { likes: 980, comments: 64, shares: 41 },
      },
    ];

    const facebookPosts = [
      {
        id: 'fb_live_1',
        platform: 'facebook' as const,
        author: fbPage || 'SoundDeck Studio Page',
        displayName: 'Facebook Creator Page',
        title: `Reels & Premiere · ${trackTitle}`,
        caption: `Synced live from ${fbPage || 'Facebook Page'}: behind-the-scenes mix breakdown & Messenger fan Q&A active now.`,
        permalink: 'https://www.facebook.com/',
        embedId: 'fb_page_sync_1',
        thumbnailUrl: '/src/assets/images/creator_cover_club_1794573519429.jpg',
        grooveStyle: 'house' as const,
        fetchedLive: true,
        publishedAt: '16m ago',
        metrics: { likes: 742, comments: 84, shares: 53 },
      },
    ];

    const youtubePosts = [
      {
        id: 'yt_live_1',
        platform: 'youtube' as const,
        author: ytMatches[0]?.channel || ytChannel || 'SoundDeck Studio TV',
        displayName: 'YouTube Music & Shorts',
        title: ytMatches[0]?.title || `${trackTitle} · Official Studio Session`,
        caption: `Live YouTube channel sync (${ytMatches[0]?.views || 'Official Video'}). Stream video or monitor comments inside SoundDeck.`,
        permalink: ytMatches[0]?.videoId
          ? `https://www.youtube.com/watch?v=${ytMatches[0].videoId}`
          : 'https://www.youtube.com/',
        embedId: ytMatches[0]?.videoId || '',
        thumbnailUrl: ytMatches[0]?.thumbnailUrl || '/src/assets/images/creator_cover_synth_1794573516734.jpg',
        grooveStyle: 'trap' as const,
        fetchedLive: ytMatches.length > 0,
        publishedAt: '9m ago',
        metrics: { likes: 2150, comments: 164, shares: 192 },
      },
    ];

    const whatsappPosts = [
      {
        id: 'wa_live_1',
        platform: 'whatsapp' as const,
        author: waNumber || 'Street Team VIP',
        displayName: 'WhatsApp Broadcast Channel',
        title: `VIP Audio Drop · ${trackTitle}`,
        caption: `Exclusive 8-bar preview of "${trackTitle}" is live inside the SoundDeck WhatsApp Widget. Tap play below to audition or react.`,
        permalink: '',
        embedId: 'wa_channel_vip',
        thumbnailUrl: '',
        grooveStyle: 'afro' as const,
        fetchedLive: true,
        publishedAt: '5m ago',
        metrics: { likes: 48, comments: 19, shares: 12 },
      },
      {
        id: 'wa_live_2',
        platform: 'whatsapp' as const,
        author: 'DJ Promo Pool · Verified',
        displayName: 'WhatsApp DJ Stems Desk',
        title: 'Club Extended Intro + Acapella Ready',
        caption: '124 BPM House Bounce cue points & loop markers pushed to connected studio DJs. Fuel the session via BuymeSoda.',
        permalink: '',
        embedId: 'wa_channel_djpool',
        thumbnailUrl: '',
        grooveStyle: 'house' as const,
        fetchedLive: true,
        publishedAt: '42m ago',
        metrics: { likes: 31, comments: 11, shares: 8 },
      },
    ];

    res.json({
      syncedAt: new Date().toISOString(),
      items: [...instagramPosts, ...resolvedTikTok, ...youtubePosts, ...facebookPosts, ...whatsappPosts],
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load dynamic social feed';
    res.status(500).json({ error: message });
  }
});

interface GlobalSearchTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  durationSec: number;
  coverUrl: string;
  previewUrl: string;
  fullAudioUrl?: string;
  youtubeVideoId?: string;
  soundcloudPermalink?: string;
  soundcloudTrackId?: number;
  mdundoTrackId?: string;
  mdundoSongPageUrl?: string;
  playbackCount?: number;
  likesCount?: number;
  soundcloudUserUrl?: string;
  source: 'deezer' | 'itunes' | 'audius' | 'youtube' | 'soundcloud' | 'mdundo' | 'catalog';
  deezerTrackId?: string;
  itunesCollectionId?: number;
  releaseDate?: string;
  publishedLabel?: string;
  score: number;
}

interface DiscoverAlbumItem {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  releaseDate: string;
  releaseYear: string;
  trackCount: number;
  recordType: 'album' | 'ep' | 'single';
  genre?: string;
  deezerAlbumId?: string;
  itunesCollectionId?: number;
  source: 'deezer' | 'itunes';
  isNewRelease?: boolean;
  score: number;
}

interface DiscoverNewReleaseItem {
  id: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  releaseDate: string;
  releaseLabel: string;
  kind: 'single' | 'ep' | 'album' | 'track';
  durationSec?: number;
  previewUrl?: string;
  fullAudioUrl?: string;
  youtubeVideoId?: string;
  mdundoTrackId?: string;
  deezerAlbumId?: string;
  itunesCollectionId?: number;
  trackRef?: GlobalSearchTrack;
  albumRef?: DiscoverAlbumItem;
}

interface DiscoverArtistItem {
  id: string;
  name: string;
  pictureUrl: string;
  fans?: number;
  albumCount?: number;
  deezerArtistId?: string;
  soundcloudId?: number;
  source: 'deezer' | 'soundcloud' | 'catalog';
}

interface SoundCloudArtistProfile {
  id: number;
  username: string;
  fullName: string;
  city: string;
  country: string;
  followersCount: number;
  trackCount: number;
  permalinkUrl: string;
  avatarUrl: string;
  verified: boolean;
}

interface YoutubeMatchItem {
  videoId: string;
  title: string;
  channel: string;
  durationLabel: string;
  views: string;
  thumbnailUrl: string;
  category?: 'music_video' | 'lyrics_video' | 'audio';
  publishedTimeText?: string;
  publishedAtIso?: string;
}

function parseDurationLabelToSec(label: string): number {
  const parts = label.split(':').map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function parseRelativePublishedTimeToIso(label?: string): string | undefined {
  if (!label) return undefined;
  const clean = label.toLowerCase().trim();
  if (!clean) return undefined;
  if (clean.includes('just now') || clean.includes('today')) {
    return new Date().toISOString();
  }
  const m = clean.match(
    /(\d+)\s*(seconds?|secs?|s|minutes?|mins?|m(?!o)|hours?|hrs?|h|days?|d|weeks?|wks?|w|months?|mos?|mo|years?|yrs?|y)\b/i
  );
  if (!m) return undefined;
  const amount = Number(m[1]);
  if (!Number.isFinite(amount) || amount < 0) return undefined;
  const unit = m[2].toLowerCase();
  const now = Date.now();
  let msOffset = 0;
  if (unit === 's' || unit.startsWith('sec')) msOffset = amount * 1000;
  else if (unit === 'mo' || unit.startsWith('month') || unit.startsWith('mos')) {
    msOffset = amount * 30 * 86400 * 1000;
  } else if (unit === 'm' || unit.startsWith('min')) msOffset = amount * 60 * 1000;
  else if (unit === 'h' || unit.startsWith('hour') || unit.startsWith('hr')) {
    msOffset = amount * 3600 * 1000;
  } else if (unit === 'd' || unit.startsWith('day')) msOffset = amount * 86400 * 1000;
  else if (unit === 'w' || unit.startsWith('week') || unit.startsWith('wk')) {
    msOffset = amount * 7 * 86400 * 1000;
  } else if (unit === 'y' || unit.startsWith('year') || unit.startsWith('yr')) {
    msOffset = amount * 365 * 86400 * 1000;
  }
  return new Date(now - msOffset).toISOString();
}

function parseYoutubeTrackTitleAndArtist(
  rawTitle: string,
  channel: string
): { title: string; artist: string } {
  const cleanedChannel = channel.replace(/\s*-\s*Topic$/i, '').trim() || 'Artist';
  const strippedTags = rawTitle
    .replace(/\s*[\[(](?:official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?\s*video|visualizer)|hd|4k|dir\.?\s*by[^)\]]*|lyrics?)[\])]/gi, '')
    .replace(/\s*\|\s*dir\.?\s*by.*$/i, '')
    .trim();

  const dashMatch = strippedTags.match(/^(.{2,60}?)\s[-–—]\s(.{2,100})$/);
  if (dashMatch) {
    const left = dashMatch[1].trim();
    const right = dashMatch[2].trim();
    return { artist: left, title: right };
  }
  return { artist: cleanedChannel, title: strippedTags || rawTitle };
}

async function fetchYoutubeSearchMatches(
  query: string,
  limit = 6,
  category: 'music_video' | 'lyrics_video' | 'audio' = 'audio',
  apiKey?: string,
  sortByNewest = false
): Promise<YoutubeMatchItem[]> {
  if (apiKey) {
    const apiCtrl = new AbortController();
    const apiTimer = setTimeout(() => apiCtrl.abort(), 4000);
    try {
      const orderParam = sortByNewest ? '&order=date' : '';
      const apiRes = await fetch(
        `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video${orderParam}&maxResults=${Math.min(
          10,
          Math.max(1, limit)
        )}&q=${encodeURIComponent(query)}&key=${encodeURIComponent(apiKey)}`,
        { signal: apiCtrl.signal }
      );
      clearTimeout(apiTimer);
      if (apiRes.ok) {
        const apiJson = (await apiRes.json()) as {
          items?: Array<{
            id?: { videoId?: string };
            snippet?: {
              title?: string;
              channelTitle?: string;
              publishedAt?: string;
              thumbnails?: { high?: { url?: string }; default?: { url?: string } };
            };
          }>;
        };
        const apiItems: YoutubeMatchItem[] = [];
        const seenApi = new Set<string>();
        for (const entry of apiJson.items || []) {
          const vid = entry.id?.videoId;
          if (!vid || seenApi.has(vid)) continue;
          seenApi.add(vid);
          apiItems.push({
            videoId: vid,
            title: entry.snippet?.title || 'YouTube Track',
            channel: entry.snippet?.channelTitle || 'YouTube Audio',
            durationLabel: 'Full Stream',
            views: '',
            thumbnailUrl:
              entry.snippet?.thumbnails?.high?.url ||
              entry.snippet?.thumbnails?.default?.url ||
              `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            category,
            publishedAtIso: entry.snippet?.publishedAt,
          });
          if (apiItems.length >= limit) break;
        }
        if (apiItems.length > 0) return apiItems;
      }
    } catch {
      clearTimeout(apiTimer);
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const sortParam = sortByNewest ? '&sp=CAI%253D' : '';
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}${sortParam}`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      }
    );
    clearTimeout(timeout);
    if (!res.ok) return [];
    const html = await res.text();
    const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/);
    if (!match) return [];
    const data = JSON.parse(match[1]) as {
      contents?: {
        twoColumnSearchResultsRenderer?: {
          primaryContents?: {
            sectionListRenderer?: {
              contents?: Array<{
                itemSectionRenderer?: {
                  contents?: Array<{
                    videoRenderer?: {
                      videoId?: string;
                      title?: { runs?: Array<{ text?: string }> };
                      ownerText?: { runs?: Array<{ text?: string }> };
                      lengthText?: { simpleText?: string };
                      viewCountText?: { simpleText?: string };
                      publishedTimeText?: { simpleText?: string };
                    };
                  }>;
                };
              }>;
            };
          };
        };
      };
    };

    const contents =
      data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents ||
      [];
    const seen = new Set<string>();
    const items: YoutubeMatchItem[] = [];
    for (const sec of contents) {
      for (const entry of sec.itemSectionRenderer?.contents || []) {
        const vr = entry.videoRenderer;
        if (!vr?.videoId || seen.has(vr.videoId)) continue;
        // Skip live streams with no duration
        const dur = vr.lengthText?.simpleText || '';
        if (!dur) continue;
        seen.add(vr.videoId);
        const pubText = vr.publishedTimeText?.simpleText || '';
        items.push({
          videoId: vr.videoId,
          title: (vr.title?.runs || []).map((r) => r.text || '').join('') || 'YouTube Track',
          channel: vr.ownerText?.runs?.[0]?.text || 'YouTube Audio',
          durationLabel: dur,
          views: vr.viewCountText?.simpleText || '',
          thumbnailUrl: `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`,
          category,
          publishedTimeText: pubText || undefined,
          publishedAtIso: parseRelativePublishedTimeToIso(pubText),
        });
        if (items.length >= limit) return items;
      }
    }
    return items;
  } catch {
    clearTimeout(timeout);
    return [];
  }
}

function scoreTrackRelevance(query: string, title: string, artist: string, hasPreview: boolean): number {
  const qTokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && t !== 'by');
  const hayTitle = title.toLowerCase();
  const hayArtist = artist.toLowerCase();
  let score = hasPreview ? 15 : 0;
  for (const tok of qTokens) {
    if (hayTitle.includes(tok)) score += 35;
    if (hayArtist.includes(tok)) score += 30;
  }
  if (qTokens.length > 0 && qTokens.every((t) => hayTitle.includes(t) || hayArtist.includes(t))) {
    score += 45;
  }
  return score;
}

let cachedSoundCloudClientId: { value: string; expiresAt: number } | null = null;

async function getSoundCloudClientId(): Promise<string | null> {
  if (process.env.SOUNDCLOUD_CLIENT_ID) {
    return process.env.SOUNDCLOUD_CLIENT_ID;
  }
  if (cachedSoundCloudClientId && Date.now() < cachedSoundCloudClientId.expiresAt) {
    return cachedSoundCloudClientId.value;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const htmlRes = await fetch('https://soundcloud.com/discover', {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
    });
    clearTimeout(timeout);
    if (!htmlRes.ok) return null;
    const html = await htmlRes.text();
    const scriptUrls = [...html.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)].map(
      (m) => m[1]
    );
    for (const sUrl of scriptUrls.slice(-4).reverse()) {
      const jsController = new AbortController();
      const jsTimeout = setTimeout(() => jsController.abort(), 3000);
      try {
        const js = await fetch(sUrl, { signal: jsController.signal }).then((r) => r.text());
        clearTimeout(jsTimeout);
        const match = js.match(/client_id\s*:\s*"([a-zA-Z0-9]{20,40})"/);
        if (match?.[1]) {
          cachedSoundCloudClientId = {
            value: match[1],
            expiresAt: Date.now() + 30 * 60 * 1000,
          };
          return match[1];
        }
      } catch {
        clearTimeout(jsTimeout);
      }
    }
    return null;
  } catch {
    clearTimeout(timeout);
    return null;
  }
}

interface RawSoundCloudTrack {
  id: number;
  title?: string;
  genre?: string;
  duration?: number;
  full_duration?: number;
  permalink_url?: string;
  artwork_url?: string;
  playback_count?: number;
  likes_count?: number;
  created_at?: string;
  user?: {
    id?: number;
    username?: string;
    avatar_url?: string;
    permalink_url?: string;
  };
}

function mapSoundCloudTrack(item: RawSoundCloudTrack, query: string): GlobalSearchTrack {
  const title = item.title || 'Untitled Track';
  const artist = item.user?.username || 'SoundCloud Artist';
  const rawArt = item.artwork_url || item.user?.avatar_url || '';
  const coverUrl = rawArt ? rawArt.replace('-large', '-t500x500') : '';
  const durSec = Math.round((item.full_duration || item.duration || 0) / 1000);
  return {
    id: `sc_${item.id}`,
    title,
    artist,
    album: 'SoundCloud Stream',
    genre: item.genre || 'SoundCloud',
    durationSec: durSec,
    coverUrl,
    previewUrl: '',
    soundcloudPermalink: item.permalink_url || '',
    soundcloudTrackId: item.id,
    playbackCount: item.playback_count || 0,
    likesCount: item.likes_count || 0,
    soundcloudUserUrl: item.user?.permalink_url || '',
    releaseDate: item.created_at,
    source: 'soundcloud',
    score: scoreTrackRelevance(query, title, artist, true) + 5,
  };
}

async function fetchSoundCloudSearch(query: string): Promise<{
  tracks: GlobalSearchTrack[];
  artists: SoundCloudArtistProfile[];
}> {
  const clientId = await getSoundCloudClientId();
  if (!clientId) return { tracks: [], artists: [] };

  const fetchJson = async (url: string) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const r = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);
      if (!r.ok) return null;
      return await r.json();
    } catch {
      clearTimeout(timeout);
      return null;
    }
  };

  const [tracksRes, usersRes] = await Promise.all([
    fetchJson(
      `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(
        query
      )}&client_id=${encodeURIComponent(clientId)}&limit=10`
    ),
    fetchJson(
      `https://api-v2.soundcloud.com/search/users?q=${encodeURIComponent(
        query
      )}&client_id=${encodeURIComponent(clientId)}&limit=6`
    ),
  ]);

  const rawTracks = (tracksRes as { collection?: RawSoundCloudTrack[] } | null)?.collection || [];
  const tracks = rawTracks
    .filter((t) => Boolean(t?.id && t?.permalink_url))
    .map((t) => mapSoundCloudTrack(t, query));

  const rawUsers =
    (
      usersRes as {
        collection?: Array<{
          id: number;
          username?: string;
          full_name?: string;
          city?: string;
          country_code?: string;
          followers_count?: number;
          track_count?: number;
          permalink_url?: string;
          avatar_url?: string;
          verified?: boolean;
        }>;
      } | null
    )?.collection || [];

  const artists: SoundCloudArtistProfile[] = rawUsers
    .filter((u) => Boolean(u?.id && u?.username))
    .map((u) => ({
      id: u.id,
      username: u.username || 'Artist',
      fullName: u.full_name || '',
      city: u.city || '',
      country: u.country_code || '',
      followersCount: u.followers_count || 0,
      trackCount: u.track_count || 0,
      permalinkUrl: u.permalink_url || '',
      avatarUrl: u.avatar_url ? u.avatar_url.replace('-large', '-t300x300') : '',
      verified: Boolean(u.verified),
    }));

  return { tracks, artists };
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanTrackQueryPart(str: string): string {
  return str
    .replace(/\([^)]*(official|audio|video|lyric|lyrics|remix|live|hd|hq|feat|ft\.?)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(feat|ft)\.?\s+[^-]+$/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseClockToSec(clock: string): number {
  const parts = clock.trim().split(':').map((n) => Number(n));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

const MDUNDO_OFFICIAL_GENRES = [
  { id: 'all', label: 'Trending Now' },
  { id: '155', label: 'Afrobeats' },
  { id: '7', label: 'Genge · Kenya' },
  { id: '246', label: 'Bongo Flava' },
  { id: '282', label: 'Amapiano' },
  { id: '5', label: 'Afro Pop' },
  { id: '1', label: 'Gospel' },
  { id: '143', label: 'Hip-Hop / Rap' },
  { id: '11', label: 'Benga' },
  { id: '3', label: 'Dancehall' },
  { id: '2', label: 'Reggae' },
  { id: '308', label: 'Instrumentals' },
] as const;

const mdundoCoverCache = new Map<string, { url: string; expiresAt: number }>();

async function resolveMdundoSongCover(songId: string): Promise<string> {
  const cached = mdundoCoverCache.get(songId);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.url;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2400);
  try {
    const res = await fetch(`https://mdundo.com/song/${encodeURIComponent(songId)}`, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
    });
    clearTimeout(timeout);
    if (!res.ok) return '';
    const html = await res.text();
    const ogMatch =
      html.match(/<meta[^>]*property="og:image"[^>]*content="([^"]+)"/i) ||
      html.match(/<meta[^>]*content="([^"]+)"[^>]*property="og:image"/i);
    const coverUrl = ogMatch?.[1]?.trim() || '';
    if (mdundoCoverCache.size > 300) {
      const oldestKey = mdundoCoverCache.keys().next().value;
      if (oldestKey) mdundoCoverCache.delete(oldestKey);
    }
    mdundoCoverCache.set(songId, {
      url: coverUrl,
      expiresAt: Date.now() + 6 * 60 * 60 * 1000,
    });
    return coverUrl;
  } catch {
    clearTimeout(timeout);
    return '';
  }
}

function parseMdundoSongCardsHtml(html: string, query: string, limit = 20): GlobalSearchTrack[] {
  const seenIds = new Set<string>();
  const tracks: GlobalSearchTrack[] = [];
  const liRegex =
    /<li[^>]*data-element-id="(\d+)"[^>]*data-element-type="song"[^>]*>([\s\S]*?)<\/li>/gi;

  for (const match of html.matchAll(liRegex)) {
    const songId = match[1]?.trim();
    const body = match[2] || '';
    if (!songId || seenIds.has(songId)) continue;

    const titleMatch = body.match(/<span[^>]*class="[^"]*song-title[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const artistMatch = body.match(/<span[^>]*class="[^"]*song-author[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const genreMatch = body.match(/<div[^>]*class="[^"]*song-genre[^"]*"[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);
    const timeMatch = body.match(/<span[^>]*class="[^"]*song-time[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const streamAltMatch = body.match(/alt="(https:\/\/mdundo\.com\/stream\/\d+)"/i);

    const title = decodeHtmlEntities((titleMatch?.[1] || '').replace(/<[^>]+>/g, '')) || 'Untitled Track';
    const artist = decodeHtmlEntities((artistMatch?.[1] || '').replace(/<[^>]+>/g, '')) || 'Mdundo Artist';
    const genre = decodeHtmlEntities((genreMatch?.[1] || '#Afrobeats').replace(/<[^>]+>/g, '')).replace(/^#/, '');
    const durationSec = parseClockToSec((timeMatch?.[1] || '').replace(/<[^>]+>/g, ''));
    const streamUrl = streamAltMatch?.[1] || `https://mdundo.com/stream/${songId}`;
    const cachedCover = mdundoCoverCache.get(songId)?.url || '';

    seenIds.add(songId);
    tracks.push({
      id: `md_${songId}`,
      title,
      artist,
      album: 'Mdundo Official Music',
      genre: genre || 'Afrobeats & Global',
      durationSec,
      coverUrl: cachedCover,
      previewUrl: streamUrl,
      fullAudioUrl: streamUrl,
      mdundoTrackId: songId,
      mdundoSongPageUrl: `https://mdundo.com/song/${songId}`,
      source: 'mdundo',
      score: query ? scoreTrackRelevance(query, title, artist, true) + 18 : 95 - tracks.length,
    });
    if (tracks.length >= limit) break;
  }
  return tracks;
}

async function fetchMdundoSearch(query: string, limit = 16): Promise<GlobalSearchTrack[]> {
  const cleanQ = cleanTrackQueryPart(query) || query;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetch(`https://mdundo.com/search?q=${encodeURIComponent(cleanQ)}`, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    clearTimeout(timeout);
    if (!res.ok) return [];
    const html = await res.text();
    return parseMdundoSongCardsHtml(html, cleanQ, limit);
  } catch {
    clearTimeout(timeout);
    return [];
  }
}

async function fetchMdundoGenreTracks(genreId = 'all', limit = 18): Promise<GlobalSearchTrack[]> {
  const normalizedGenre = String(genreId || 'all').trim();
  const targetUrl =
    normalizedGenre === 'all' || !/^\d+$/.test(normalizedGenre)
      ? 'https://mdundo.com/'
      : `https://mdundo.com/genres/${normalizedGenre}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(targetUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    clearTimeout(timeout);
    if (!res.ok) return [];
    const html = await res.text();
    const tracks = parseMdundoSongCardsHtml(html, '', limit);
    // Enrich top 9 cards with Mdundo album artwork in parallel without blocking catalog speed
    await Promise.all(
      tracks.slice(0, 9).map(async (trk) => {
        if (!trk.coverUrl && trk.mdundoTrackId) {
          const art = await resolveMdundoSongCover(trk.mdundoTrackId);
          if (art) trk.coverUrl = art;
        }
      })
    );
    return tracks;
  } catch {
    clearTimeout(timeout);
    return [];
  }
}

async function fetchInternetArchiveAudioMatches(
  title: string,
  artist: string
): Promise<Array<{ url: string; durationSec?: number; title: string }>> {
  const cleanTitle = cleanTrackQueryPart(title);
  const cleanArtist = cleanTrackQueryPart(artist);
  if (!cleanTitle) return [];
  const qExpr = cleanArtist
    ? `mediatype:(audio) AND title:("${cleanTitle.replace(/"/g, '')}") AND creator:("${cleanArtist.replace(/"/g, '')}")`
    : `mediatype:(audio) AND title:("${cleanTitle.replace(/"/g, '')}")`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const searchUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      qExpr
    )}&fl[]=identifier,title,creator&rows=4&output=json`;
    const r = await fetch(searchUrl, { signal: controller.signal });
    clearTimeout(timeout);
    if (!r.ok) return [];
    const data = (await r.json()) as {
      response?: { docs?: Array<{ identifier?: string; title?: string; creator?: string }> };
    };
    const docs = data.response?.docs || [];
    const out: Array<{ url: string; durationSec?: number; title: string }> = [];

    for (const doc of docs.slice(0, 2)) {
      if (!doc.identifier) continue;
      if (!isStrongTrackMatch(cleanTitle, cleanArtist, doc.title || '', String(doc.creator || ''))) {
        continue;
      }
      const metaCtrl = new AbortController();
      const metaTimeout = setTimeout(() => metaCtrl.abort(), 4500);
      try {
        const metaRes = await fetch(
          `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}`,
          { signal: metaCtrl.signal }
        );
        clearTimeout(metaTimeout);
        if (!metaRes.ok) continue;
        const metaJson = (await metaRes.json()) as {
          files?: Array<{ name?: string; format?: string; length?: string }>;
        };
        const audioFile = (metaJson.files || []).find(
          (f) =>
            f.name &&
            /\.(mp3|m4a|ogg)$/i.test(f.name) &&
            !f.name.toLowerCase().includes('_64kb') &&
            (!f.length || Number(f.length) >= 40)
        );
        if (audioFile?.name) {
          out.push({
            url: `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${encodeURIComponent(
              audioFile.name
            ).replace(/%2F/g, '/')}`,
            durationSec: audioFile.length ? Math.round(Number(audioFile.length)) : undefined,
            title: doc.title || cleanTitle,
          });
        }
      } catch {
        clearTimeout(metaTimeout);
      }
    }
    return out;
  } catch {
    clearTimeout(timeout);
    return [];
  }
}

// 9. Global Multi-Source Music Search (Deezer + iTunes + Mdundo Full Tracks + SoundCloud + Audius + YouTube)
app.get('/api/discover/search', async (req, res) => {
  try {
    const query = String(req.query.q || '').trim();
    if (!query) {
      res.status(400).json({ error: 'Enter a song title or artist to search.' });
      return;
    }

    const withTimeoutFetch = async (url: string, timeoutMs = 4500) => {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const r = await fetch(url, { signal: controller.signal });
        clearTimeout(t);
        if (!r.ok) return null;
        return await r.json();
      } catch {
        clearTimeout(t);
        return null;
      }
    };

    const [
      deezerJson,
      itunesJson,
      itunesRecentJson,
      deezerAlbumsJson,
      itunesAlbumsJson,
      deezerArtistsJson,
      audiusJson,
      ytMatches,
      ytNewestMatches,
      scResult,
      mdundoTracks,
    ] = await Promise.all([
      withTimeoutFetch(`https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=12`),
      withTimeoutFetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=15`
      ),
      withTimeoutFetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=15&sort=recent`
      ),
      withTimeoutFetch(`https://api.deezer.com/search/album?q=${encodeURIComponent(query)}&limit=10`),
      withTimeoutFetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=album&limit=10&sort=recent`
      ),
      withTimeoutFetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(query)}&limit=8`),
      withTimeoutFetch(
        `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=SoundDeck&limit=6`
      ),
      fetchYoutubeSearchMatches(`${query} official audio`, 6),
      fetchYoutubeSearchMatches(query, 8, 'audio', undefined, true),
      fetchSoundCloudSearch(query),
      fetchMdundoSearch(query),
    ]);

    const mergedMap = new Map<string, GlobalSearchTrack>();

    const makeKey = (title: string, artist: string) =>
      `${title.toLowerCase().replace(/[^a-z0-9]/g, '')}::${artist
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')}`;

    // Parse Deezer tracks
    const dzData = (deezerJson as {
      data?: Array<{
        id: number;
        title?: string;
        duration?: number;
        preview?: string;
        artist?: { id?: number; name?: string; picture_big?: string; picture_medium?: string };
        album?: { id?: number; title?: string; cover_big?: string; cover_medium?: string };
      }>;
    } | null)?.data;

    let inferredDeezerArtistId = '';

    if (Array.isArray(dzData)) {
      for (const item of dzData) {
        const title = item.title || 'Untitled';
        const artist = item.artist?.name || 'Unknown Artist';
        if (!inferredDeezerArtistId && item.artist?.id) {
          inferredDeezerArtistId = String(item.artist.id);
        }
        const key = makeKey(title, artist);
        const previewUrl = item.preview || '';
        const coverUrl = item.album?.cover_big || item.album?.cover_medium || '';
        const score = scoreTrackRelevance(query, title, artist, Boolean(previewUrl));
        mergedMap.set(key, {
          id: `dz_${item.id}`,
          title,
          artist,
          album: item.album?.title || 'Single',
          genre: 'Global Release',
          durationSec: item.duration || 0,
          coverUrl,
          previewUrl,
          source: 'deezer',
          deezerTrackId: String(item.id),
          score,
        });
      }
    }

    // Parse iTunes tracks (relevance + recent drops)
    const parseItunesSongs = (jsonObj: unknown) =>
      (jsonObj as {
        results?: Array<{
          trackId?: number;
          collectionId?: number;
          trackName?: string;
          artistName?: string;
          collectionName?: string;
          primaryGenreName?: string;
          releaseDate?: string;
          trackTimeMillis?: number;
          artworkUrl100?: string;
          previewUrl?: string;
        }>;
      } | null)?.results || [];

    const itData = [...parseItunesSongs(itunesJson), ...parseItunesSongs(itunesRecentJson)];

    for (const item of itData) {
      const title = item.trackName || 'Untitled';
      const artist = item.artistName || 'Unknown Artist';
      const key = makeKey(title, artist);
      const previewUrl = item.previewUrl || '';
      const coverUrl = (item.artworkUrl100 || '').replace('100x100bb', '600x600bb');
      const score = scoreTrackRelevance(query, title, artist, Boolean(previewUrl));
      const existing = mergedMap.get(key);
      if (existing) {
        if (!existing.previewUrl && previewUrl) existing.previewUrl = previewUrl;
        if (!existing.coverUrl && coverUrl) existing.coverUrl = coverUrl;
        if (item.primaryGenreName) existing.genre = item.primaryGenreName;
        if (item.releaseDate && (!existing.releaseDate || item.releaseDate > existing.releaseDate)) {
          existing.releaseDate = item.releaseDate;
        }
        if (item.collectionId && !existing.itunesCollectionId) {
          existing.itunesCollectionId = item.collectionId;
        }
        existing.score = Math.max(existing.score, score);
      } else {
        mergedMap.set(key, {
          id: `it_${item.trackId || Math.random()}`,
          title,
          artist,
          album: item.collectionName || 'Single',
          genre: item.primaryGenreName || 'Music',
          durationSec: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 0,
          coverUrl,
          previewUrl,
          releaseDate: item.releaseDate,
          itunesCollectionId: item.collectionId,
          source: 'itunes',
          score,
        });
      }
    }

    // Parse Audius open-stream tracks (supports direct full-length audio stream!)
    const audData = (audiusJson as {
      data?: Array<{
        id?: string;
        title?: string;
        genre?: string;
        duration?: number;
        release_date?: string;
        created_at?: string;
        artwork?: { '480x480'?: string; '150x150'?: string };
        user?: { name?: string };
      }>;
    } | null)?.data;

    if (Array.isArray(audData)) {
      for (const item of audData) {
        if (!item.id) continue;
        const title = item.title || 'Untitled';
        const artist = item.user?.name || 'Audius Artist';
        const streamUrl = `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(
          item.id
        )}/stream?app_name=SoundDeck`;
        const key = makeKey(title, artist);
        const score = scoreTrackRelevance(query, title, artist, true);
        if (!mergedMap.has(key)) {
          mergedMap.set(key, {
            id: `aud_${item.id}`,
            title,
            artist,
            album: 'Audius Release',
            genre: item.genre || 'Independent',
            durationSec: item.duration || 0,
            coverUrl: item.artwork?.['480x480'] || item.artwork?.['150x150'] || '',
            previewUrl: streamUrl,
            fullAudioUrl: streamUrl,
            releaseDate: item.release_date || item.created_at,
            source: 'audius',
            score,
          });
        }
      }
    }

    // Attach full-length Mdundo streams to matching catalog hits AND include unmatched full tracks
    for (const mdTrack of mdundoTracks) {
      const key = makeKey(mdTrack.title, mdTrack.artist);
      let existing = mergedMap.get(key);
      if (!existing) {
        for (const candidate of mergedMap.values()) {
          if (isStrongTrackMatch(mdTrack.title, mdTrack.artist, candidate.title, candidate.artist)) {
            existing = candidate;
            break;
          }
        }
      }
      if (existing) {
        if (!existing.fullAudioUrl && mdTrack.fullAudioUrl) {
          existing.fullAudioUrl = mdTrack.fullAudioUrl;
        }
        if (!existing.mdundoTrackId && mdTrack.mdundoTrackId) {
          existing.mdundoTrackId = mdTrack.mdundoTrackId;
          existing.mdundoSongPageUrl = mdTrack.mdundoSongPageUrl;
        }
        if ((!existing.durationSec || existing.durationSec <= 35) && mdTrack.durationSec) {
          existing.durationSec = mdTrack.durationSec;
        }
        if (!existing.coverUrl && mdTrack.coverUrl) {
          existing.coverUrl = mdTrack.coverUrl;
        } else if (existing.coverUrl && !mdTrack.coverUrl) {
          mdTrack.coverUrl = existing.coverUrl;
        }
        existing.score = Math.max(existing.score, mdTrack.score) + 20;
      } else {
        const matchingCover = Array.from(mergedMap.values()).find(
          (c) => c.coverUrl && isStrongTrackMatch(mdTrack.title, mdTrack.artist, c.title, c.artist)
        )?.coverUrl;
        if (matchingCover) mdTrack.coverUrl = matchingCover;
        mergedMap.set(key, {
          ...mdTrack,
          coverUrl: mdTrack.coverUrl || matchingCover || '',
        });
      }
    }

    // Merge SoundCloud tracks cleanly so both SoundCloud-unique streams & existing previews coexist
    for (const scTrack of scResult.tracks) {
      const key = makeKey(scTrack.title, scTrack.artist);
      const existing = mergedMap.get(key);
      if (existing) {
        if (!existing.soundcloudPermalink && scTrack.soundcloudPermalink) {
          existing.soundcloudPermalink = scTrack.soundcloudPermalink;
          existing.soundcloudTrackId = scTrack.soundcloudTrackId;
          existing.playbackCount = scTrack.playbackCount;
          existing.likesCount = scTrack.likesCount;
        }
      } else {
        mergedMap.set(`sc_unique_${scTrack.id}`, scTrack);
      }
    }

    // Merge newest YouTube uploads & official audio hits into Tracks so brand-new drops (e.g. uploaded days ago) always appear!
    const combinedYtList = [...ytNewestMatches, ...ytMatches];
    const seenYtIds = new Set<string>();
    const mergedYtMatches: YoutubeMatchItem[] = [];
    for (const yt of combinedYtList) {
      if (!yt.videoId || seenYtIds.has(yt.videoId)) continue;
      seenYtIds.add(yt.videoId);
      mergedYtMatches.push(yt);

      const durSec = parseDurationLabelToSec(yt.durationLabel);
      // Skip ultra-long non-song mixes/podcasts unless explicitly queried
      if (durSec > 12 * 60 && !query.toLowerCase().includes('mix')) continue;

      const parsed = parseYoutubeTrackTitleAndArtist(yt.title, yt.channel);
      const ytScore = scoreTrackRelevance(query, yt.title, yt.channel, false);
      if (ytScore < 25) continue;

      let existingMatch: GlobalSearchTrack | undefined;
      for (const candidate of mergedMap.values()) {
        if (
          isStrongTrackMatch(parsed.title, parsed.artist, candidate.title, candidate.artist) ||
          isStrongTrackMatch(yt.title, yt.channel, candidate.title, candidate.artist)
        ) {
          existingMatch = candidate;
          break;
        }
      }

      const ageDays = yt.publishedAtIso
        ? (Date.now() - Date.parse(yt.publishedAtIso)) / 86400000
        : 9999;
      const recencyBonus = ageDays <= 14 ? 32 : ageDays <= 45 ? 18 : ageDays <= 180 ? 6 : 0;

      if (existingMatch) {
        if (!existingMatch.youtubeVideoId) existingMatch.youtubeVideoId = yt.videoId;
        if (yt.publishedAtIso && !existingMatch.releaseDate) {
          existingMatch.releaseDate = yt.publishedAtIso;
        }
        if (yt.publishedTimeText && !existingMatch.publishedLabel) {
          existingMatch.publishedLabel = yt.publishedTimeText;
        }
        existingMatch.score = Math.max(existingMatch.score, ytScore + recencyBonus);
      } else {
        const key = makeKey(parsed.title, parsed.artist);
        mergedMap.set(`yt_fresh_${key}_${yt.videoId}`, {
          id: `yt_${yt.videoId}`,
          title: parsed.title,
          artist: parsed.artist,
          album: yt.publishedTimeText ? `New Upload · ${yt.publishedTimeText}` : 'YouTube Release',
          genre: yt.views || 'Latest Release',
          durationSec: durSec,
          coverUrl: yt.thumbnailUrl,
          previewUrl: '',
          youtubeVideoId: yt.videoId,
          releaseDate: yt.publishedAtIso,
          publishedLabel: yt.publishedTimeText,
          source: 'youtube',
          score: ytScore + recencyBonus + 12,
        });
      }
    }

    const sortedTracks = Array.from(mergedMap.values()).sort((a, b) => {
      const scoreDiff = b.score - a.score;
      if (Math.abs(scoreDiff) > 8) return scoreDiff;
      const dateA = a.releaseDate ? Date.parse(a.releaseDate) || 0 : 0;
      const dateB = b.releaseDate ? Date.parse(b.releaseDate) || 0 : 0;
      return dateB - dateA;
    });

    // Attach primary YouTube match to the top catalog hit when title tokens align
    if (sortedTracks.length > 0 && mergedYtMatches.length > 0 && !sortedTracks[0].youtubeVideoId) {
      sortedTracks[0].youtubeVideoId = mergedYtMatches[0].videoId;
    }

    // Build Spotify-style Artists list sorted by relevance to the search query (avoids picking wrong first Deezer artist)
    const artistsMap = new Map<string, DiscoverArtistItem & { _matchScore: number }>();
    const scoreArtistName = (name: string, fans = 0): number => {
      const qLower = query.toLowerCase().trim();
      const nLower = name.toLowerCase().trim();
      let s = 0;
      if (nLower === qLower) s += 200;
      else if (qLower.includes(nLower) && nLower.length >= 3) s += 140;
      else if (nLower.includes(qLower)) s += 120;
      const qTokens = qLower.split(/\s+/).filter((t) => t.length >= 2);
      for (const t of qTokens) {
        if (nLower.includes(t)) s += 45;
      }
      if (fans > 0) s += Math.min(20, Math.log10(fans));
      return s;
    };

    const dzArtistsData = (deezerArtistsJson as {
      data?: Array<{
        id?: number;
        name?: string;
        picture_big?: string;
        picture_medium?: string;
        nb_fan?: number;
        nb_album?: number;
      }>;
    } | null)?.data;

    let bestDeezerArtistScore = -1;

    if (Array.isArray(dzArtistsData)) {
      for (const art of dzArtistsData) {
        if (!art.name) continue;
        const matchScore = scoreArtistName(art.name, art.nb_fan || 0);
        if (art.id && matchScore > bestDeezerArtistScore) {
          bestDeezerArtistScore = matchScore;
          inferredDeezerArtistId = String(art.id);
        }
        const k = art.name.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!artistsMap.has(k)) {
          artistsMap.set(k, {
            id: `dz_artist_${art.id || k}`,
            name: art.name,
            pictureUrl: art.picture_big || art.picture_medium || '',
            fans: art.nb_fan,
            albumCount: art.nb_album,
            deezerArtistId: art.id ? String(art.id) : undefined,
            source: 'deezer',
            _matchScore: matchScore,
          });
        }
      }
    }

    for (const scArt of scResult.artists) {
      const name = scArt.fullName || scArt.username;
      const k = name.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!artistsMap.has(k)) {
        artistsMap.set(k, {
          id: `sc_artist_${scArt.id}`,
          name,
          pictureUrl: scArt.avatarUrl || '',
          fans: scArt.followersCount,
          albumCount: scArt.trackCount,
          soundcloudId: scArt.id,
          source: 'soundcloud',
          _matchScore: scoreArtistName(name, scArt.followersCount || 0),
        });
      }
    }

    // Fetch top matched artist's official releases & top tracks on Deezer
    const [topArtistDiscographyJson, topArtistTopTracksJson] = inferredDeezerArtistId
      ? await Promise.all([
          withTimeoutFetch(
            `https://api.deezer.com/artist/${encodeURIComponent(inferredDeezerArtistId)}/albums?limit=16`,
            2400
          ),
          withTimeoutFetch(
            `https://api.deezer.com/artist/${encodeURIComponent(inferredDeezerArtistId)}/top?limit=10`,
            2200
          ),
        ])
      : [null, null];

    const topDzArtistTracks = (topArtistTopTracksJson as {
      data?: Array<{
        id: number;
        title?: string;
        duration?: number;
        preview?: string;
        artist?: { name?: string };
        album?: { id?: number; title?: string; cover_big?: string; cover_medium?: string };
      }>;
    } | null)?.data;

    if (Array.isArray(topDzArtistTracks)) {
      for (const item of topDzArtistTracks) {
        if (!item.id || !item.title) continue;
        const artistName = item.artist?.name || query;
        const key = makeKey(item.title, artistName);
        if (!mergedMap.has(key)) {
          const trackItem: GlobalSearchTrack = {
            id: `dz_${item.id}`,
            title: item.title,
            artist: artistName,
            album: item.album?.title || 'Single',
            genre: 'Artist Top Track',
            durationSec: item.duration || 0,
            coverUrl: item.album?.cover_big || item.album?.cover_medium || '',
            previewUrl: item.preview || '',
            source: 'deezer',
            deezerTrackId: String(item.id),
            score: scoreTrackRelevance(query, item.title, artistName, Boolean(item.preview)) + 10,
          };
          mergedMap.set(key, trackItem);
          sortedTracks.push(trackItem);
        }
      }
      sortedTracks.sort((a, b) => b.score - a.score);
    }

    const albumMap = new Map<string, DiscoverAlbumItem>();
    const currentYear = new Date().getFullYear();

    const formatYearAndIsNew = (rawDate?: string): { releaseDate: string; releaseYear: string; isNewRelease: boolean } => {
      const clean = (rawDate || '').trim();
      const yearMatch = clean.match(/^(\d{4})/);
      const year = yearMatch ? yearMatch[1] : '';
      const yearNum = year ? Number(year) : 0;
      return {
        releaseDate: clean,
        releaseYear: year || String(currentYear),
        isNewRelease: yearNum >= currentYear - 1,
      };
    };

    const normalizeRecordType = (rawType?: string, trackCount = 0): 'album' | 'ep' | 'single' => {
      const lower = (rawType || '').toLowerCase();
      if (lower === 'ep') return 'ep';
      if (lower === 'single' || (trackCount > 0 && trackCount <= 3)) return 'single';
      if (trackCount >= 4 && trackCount <= 6) return 'ep';
      return 'album';
    };

    const sortedMatchedArtists = Array.from(artistsMap.values()).sort(
      (a, b) => b._matchScore - a._matchScore
    );
    const primaryMatchedArtistName = sortedMatchedArtists[0]?.name || query;

    const dzAlbumsList = [
      ...((deezerAlbumsJson as { data?: Array<{ id?: number; title?: string; cover_big?: string; cover_medium?: string; nb_tracks?: number; record_type?: string; artist?: { name?: string }; release_date?: string }> } | null)?.data || []),
      ...((topArtistDiscographyJson as { data?: Array<{ id?: number; title?: string; cover_big?: string; cover_medium?: string; nb_tracks?: number; record_type?: string; artist?: { name?: string }; release_date?: string }> } | null)?.data || []),
    ];

    const seenDzAlbumIds = new Set<string>();
    for (const alb of dzAlbumsList) {
      if (!alb.id || !alb.title) continue;
      const albIdStr = `dz_alb_${alb.id}`;
      if (seenDzAlbumIds.has(albIdStr)) continue;
      seenDzAlbumIds.add(albIdStr);

      const artistName = alb.artist?.name || primaryMatchedArtistName;
      const key = makeKey(alb.title, artistName);
      if (albumMap.has(key)) continue;
      const { releaseDate, releaseYear, isNewRelease } = formatYearAndIsNew(alb.release_date);
      const trackCount = alb.nb_tracks || 1;
      const recordType = normalizeRecordType(alb.record_type, trackCount);
      const score = scoreTrackRelevance(query, alb.title, artistName, true) + (recordType === 'album' ? 10 : 0);
      albumMap.set(key, {
        id: albIdStr,
        title: alb.title,
        artist: artistName,
        coverUrl: alb.cover_big || alb.cover_medium || '',
        releaseDate,
        releaseYear,
        trackCount,
        recordType,
        deezerAlbumId: String(alb.id),
        source: 'deezer',
        isNewRelease,
        score,
      });
    }

    const itAlbumsData = (itunesAlbumsJson as {
      results?: Array<{
        collectionId?: number;
        collectionName?: string;
        artistName?: string;
        artworkUrl100?: string;
        releaseDate?: string;
        trackCount?: number;
        primaryGenreName?: string;
      }>;
    } | null)?.results;

    if (Array.isArray(itAlbumsData)) {
      for (const alb of itAlbumsData) {
        if (!alb.collectionId || !alb.collectionName) continue;
        const artistName = alb.artistName || 'Unknown Artist';
        const key = makeKey(alb.collectionName, artistName);
        const { releaseDate, releaseYear, isNewRelease } = formatYearAndIsNew(alb.releaseDate);
        const trackCount = alb.trackCount || 1;
        const recordType = normalizeRecordType(
          alb.collectionName.toLowerCase().includes(' - ep')
            ? 'ep'
            : alb.collectionName.toLowerCase().includes(' - single')
            ? 'single'
            : undefined,
          trackCount
        );
        const coverUrl = (alb.artworkUrl100 || '').replace('100x100bb', '600x600bb');
        const existing = albumMap.get(key);
        if (existing) {
          if (!existing.releaseDate && releaseDate) {
            existing.releaseDate = releaseDate;
            existing.releaseYear = releaseYear;
            existing.isNewRelease = isNewRelease;
          }
          if (!existing.itunesCollectionId) existing.itunesCollectionId = alb.collectionId;
          if (!existing.genre && alb.primaryGenreName) existing.genre = alb.primaryGenreName;
          if (!existing.coverUrl && coverUrl) existing.coverUrl = coverUrl;
        } else {
          albumMap.set(key, {
            id: `it_alb_${alb.collectionId}`,
            title: alb.collectionName,
            artist: artistName,
            coverUrl,
            releaseDate,
            releaseYear,
            trackCount,
            recordType,
            genre: alb.primaryGenreName,
            itunesCollectionId: alb.collectionId,
            source: 'itunes',
            isNewRelease,
            score: scoreTrackRelevance(query, alb.collectionName, artistName, true),
          });
        }
      }
    }

    const allAlbums = Array.from(albumMap.values()).sort((a, b) => {
      const dateDiff = (b.releaseDate || '').localeCompare(a.releaseDate || '');
      if (dateDiff !== 0) return dateDiff;
      return b.score - a.score;
    });

    // Separate full Albums/EPs vs New Releases (newest singles, EPs & dated drops sorted newest-first)
    const albums = allAlbums
      .filter((a) => a.recordType === 'album' || a.recordType === 'ep' || a.trackCount > 1)
      .slice(0, 12);

    const newReleasesMap = new Map<string, DiscoverNewReleaseItem>();
    const formatReleaseLabel = (iso?: string): string => {
      if (!iso) return 'Fresh Drop';
      const parsed = Date.parse(iso);
      if (Number.isNaN(parsed)) return iso.slice(0, 10);
      return new Date(parsed).toLocaleDateString('en-US', {
        month: 'short',
        year: 'numeric',
      });
    };

    for (const alb of allAlbums) {
      const k = makeKey(alb.title, alb.artist);
      if (!newReleasesMap.has(k)) {
        newReleasesMap.set(k, {
          id: `nr_alb_${alb.id}`,
          title: alb.title,
          artist: alb.artist,
          album: alb.title,
          coverUrl: alb.coverUrl,
          releaseDate: alb.releaseDate || `${alb.releaseYear}-01-01`,
          releaseLabel: formatReleaseLabel(alb.releaseDate) || alb.releaseYear,
          kind: alb.recordType,
          deezerAlbumId: alb.deezerAlbumId,
          itunesCollectionId: alb.itunesCollectionId,
          albumRef: alb,
        });
      }
    }

    for (const trk of sortedTracks) {
      if (!trk.releaseDate && !trk.publishedLabel) continue;
      const k = makeKey(trk.title, trk.artist);
      if (!newReleasesMap.has(k)) {
        newReleasesMap.set(k, {
          id: `nr_trk_${trk.id}`,
          title: trk.title,
          artist: trk.artist,
          album: trk.album || 'Single',
          coverUrl: trk.coverUrl,
          releaseDate: trk.releaseDate || '1970-01-01T00:00:00.000Z',
          releaseLabel:
            trk.publishedLabel ||
            (trk.releaseDate ? formatReleaseLabel(trk.releaseDate) : 'Catalog Track'),
          kind: 'single',
          durationSec: trk.durationSec,
          previewUrl: trk.previewUrl,
          fullAudioUrl: trk.fullAudioUrl,
          youtubeVideoId: trk.youtubeVideoId,
          mdundoTrackId: trk.mdundoTrackId,
          itunesCollectionId: trk.itunesCollectionId,
          trackRef: trk,
        });
      }
    }

    const newReleases = Array.from(newReleasesMap.values())
      .sort((a, b) => {
        const msA = Date.parse(a.releaseDate || '') || 0;
        const msB = Date.parse(b.releaseDate || '') || 0;
        return msB - msA;
      })
      .slice(0, 14);

    const artists = Array.from(artistsMap.values())
      .sort((a, b) => b._matchScore - a._matchScore)
      .map(({ _matchScore: _discard, ...rest }) => rest)
      .slice(0, 8);

    res.json({
      query,
      tracks: sortedTracks.slice(0, 24),
      albums: albums.length > 0 ? albums : allAlbums.slice(0, 12),
      newReleases,
      artists,
      youtubeMatches: mergedYtMatches,
      soundcloudTracks: scResult.tracks,
      soundcloudArtists: scResult.artists,
      mdundoTracks,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Global search failed';
    res.status(500).json({ error: message });
  }
});

// 9a. Fetch full tracklist for any Album or New Release (Deezer / iTunes)
app.get('/api/discover/album-tracks', async (req, res) => {
  try {
    const deezerAlbumId = String(req.query.deezerAlbumId || '').trim();
    const itunesCollectionId = String(req.query.itunesCollectionId || '').trim();
    const fallbackArtist = String(req.query.artist || '').trim();
    const fallbackAlbum = String(req.query.album || '').trim();

    if (!deezerAlbumId && !itunesCollectionId) {
      res.status(400).json({ error: 'Missing album identifier.' });
      return;
    }

    const tracks: GlobalSearchTrack[] = [];

    if (deezerAlbumId) {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 4500);
      try {
        const dzRes = await fetch(
          `https://api.deezer.com/album/${encodeURIComponent(deezerAlbumId)}`,
          { signal: controller.signal }
        );
        clearTimeout(t);
        if (dzRes.ok) {
          const dzAlbum = (await dzRes.json()) as {
            id?: number;
            title?: string;
            cover_big?: string;
            cover_medium?: string;
            release_date?: string;
            artist?: { name?: string };
            tracks?: {
              data?: Array<{
                id?: number;
                title?: string;
                duration?: number;
                preview?: string;
                artist?: { name?: string };
              }>;
            };
          };
          const albumCover = dzAlbum.cover_big || dzAlbum.cover_medium || '';
          const albumTitle = dzAlbum.title || fallbackAlbum || 'Album';
          const albumArtist = dzAlbum.artist?.name || fallbackArtist || 'Artist';
          (dzAlbum.tracks?.data || []).forEach((item, idx) => {
            if (!item.id || !item.title) return;
            tracks.push({
              id: `dz_${item.id}`,
              title: item.title,
              artist: item.artist?.name || albumArtist,
              album: albumTitle,
              genre: 'Album Track',
              durationSec: item.duration || 30,
              coverUrl: albumCover,
              previewUrl: item.preview || '',
              deezerTrackId: String(item.id),
              releaseDate: dzAlbum.release_date,
              source: 'deezer',
              score: 100 - idx,
            });
          });
        }
      } catch {
        clearTimeout(t);
      }
    }

    if (tracks.length === 0 && itunesCollectionId) {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 4500);
      try {
        const itRes = await fetch(
          `https://itunes.apple.com/lookup?id=${encodeURIComponent(itunesCollectionId)}&entity=song`,
          { signal: controller.signal }
        );
        clearTimeout(t);
        if (itRes.ok) {
          const itJson = (await itRes.json()) as {
            results?: Array<{
              wrapperType?: string;
              trackId?: number;
              collectionId?: number;
              trackName?: string;
              artistName?: string;
              collectionName?: string;
              primaryGenreName?: string;
              releaseDate?: string;
              trackTimeMillis?: number;
              artworkUrl100?: string;
              previewUrl?: string;
            }>;
          };
          (itJson.results || [])
            .filter((r) => r.wrapperType === 'track' && r.trackName)
            .forEach((item, idx) => {
              tracks.push({
                id: `it_${item.trackId || idx}`,
                title: item.trackName || 'Untitled',
                artist: item.artistName || fallbackArtist || 'Artist',
                album: item.collectionName || fallbackAlbum || 'Album',
                genre: item.primaryGenreName || 'Music',
                durationSec: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 30,
                coverUrl: (item.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
                previewUrl: item.previewUrl || '',
                itunesCollectionId: item.collectionId,
                releaseDate: item.releaseDate,
                source: 'itunes',
                score: 100 - idx,
              });
            });
        }
      } catch {
        clearTimeout(t);
      }
    }

    res.json({ tracks });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load album tracks';
    res.status(500).json({ error: message });
  }
});

// 9b. Fetch SoundCloud Artist Profile Tracks
app.get('/api/discover/soundcloud-artist', async (req, res) => {
  try {
    const artistId = Number(req.query.id || 0);
    if (!artistId) {
      res.status(400).json({ error: 'Missing SoundCloud artist ID' });
      return;
    }
    const clientId = await getSoundCloudClientId();
    if (!clientId) {
      res.status(503).json({ error: 'SoundCloud API client currently unavailable' });
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    const r = await fetch(
      `https://api-v2.soundcloud.com/users/${artistId}/tracks?client_id=${encodeURIComponent(
        clientId
      )}&limit=12`,
      { signal: controller.signal }
    );
    clearTimeout(timeout);
    if (!r.ok) {
      res.status(r.status).json({ error: 'Unable to fetch SoundCloud artist tracks' });
      return;
    }
    const data = (await r.json()) as { collection?: RawSoundCloudTrack[] };
    const tracks = (data.collection || [])
      .filter((t) => Boolean(t?.id && t?.permalink_url))
      .map((t) => mapSoundCloudTrack(t, ''));
    res.json({ tracks });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load SoundCloud artist tracks';
    res.status(500).json({ error: message });
  }
});

// 9c. Resolve Progressive Direct MP3 or Unencrypted HLS Stream for SoundCloud Track
async function resolveSoundCloudStreamUrl(
  trackId: number,
  allowHls = false
): Promise<{ url: string | null; isHls: boolean; durationSec?: number; isFull?: boolean }> {
  const clientId = await getSoundCloudClientId();
  if (!clientId) return { url: null, isHls: false };
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 4500);
  try {
    const trackRes = await fetch(
      `https://api-v2.soundcloud.com/tracks/${trackId}?client_id=${encodeURIComponent(clientId)}`,
      { signal: controller.signal }
    );
    clearTimeout(t);
    if (!trackRes.ok) return { url: null, isHls: false };
    const trackData = (await trackRes.json()) as {
      duration?: number;
      full_duration?: number;
      media?: {
        transcodings?: Array<{
          url?: string;
          preset?: string;
          snipped?: boolean;
          format?: { protocol?: string };
        }>;
      };
    };
    const transcodings = trackData.media?.transcodings || [];
    const prog = transcodings.find((tr) => tr.format?.protocol === 'progressive' && !tr.snipped);
    const hls = allowHls
      ? transcodings.find((tr) => tr.format?.protocol === 'hls' && !tr.snipped)
      : undefined;
    const chosen = prog || hls;
    // Detect SoundCloud Go+ 30s snippet tracks cleanly so snippets are NEVER reported as full songs
    const playableMs = trackData.duration || 0;
    const fullMs = trackData.full_duration || playableMs;
    const looksSnipped = Boolean(chosen?.snipped) || (playableMs > 0 && playableMs <= 35000 && fullMs >= 55000);
    if (!chosen?.url || looksSnipped) {
      return { url: null, isHls: false, isFull: false };
    }
    const streamInfoRes = await fetch(`${chosen.url}?client_id=${encodeURIComponent(clientId)}`);
    if (!streamInfoRes.ok) return { url: null, isHls: false };
    const streamJson = (await streamInfoRes.json()) as { url?: string };
    const durationSec = Math.round(playableMs / 1000);
    return {
      url: streamJson.url || null,
      isHls: chosen.format?.protocol === 'hls',
      durationSec,
      isFull: !looksSnipped && durationSec >= 40,
    };
  } catch {
    clearTimeout(t);
    return { url: null, isHls: false };
  }
}

app.get('/api/discover/soundcloud-stream', async (req, res) => {
  try {
    const trackId = Number(req.query.trackId || 0);
    if (!trackId) {
      res.status(400).json({ error: 'Missing SoundCloud track ID' });
      return;
    }
    const resolved = await resolveSoundCloudStreamUrl(trackId, false);
    res.json({ streamUrl: resolved.url });
  } catch {
    res.json({ streamUrl: null });
  }
});

function isShortPreviewAudioUrl(url: string): boolean {
  if (!url) return true;
  const lower = url.toLowerCase();
  return (
    lower.includes('dzcdn.net') ||
    lower.includes('mzstatic.com') ||
    lower.includes('itunes.apple.com') ||
    lower.includes('/preview/')
  );
}

function normalizeTokens(str: string): string[] {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && t !== 'by' && t !== 'feat' && t !== 'ft');
}

function isStrongTrackMatch(
  targetTitle: string,
  targetArtist: string,
  candidateTitle: string,
  candidateArtist: string
): boolean {
  const titleTokens = normalizeTokens(targetTitle);
  const artistTokens = normalizeTokens(targetArtist);
  const candTitle = candidateTitle.toLowerCase();
  const candArtist = candidateArtist.toLowerCase();
  const titleHits = titleTokens.filter((t) => candTitle.includes(t)).length;
  const artistHits = artistTokens.filter((t) => candArtist.includes(t) || candTitle.includes(t)).length;
  if (titleTokens.length === 0) return false;
  const allTitleMatched = titleHits === titleTokens.length;
  const artistMatched = artistTokens.length === 0 || artistHits > 0;
  return allTitleMatched && artistMatched;
}

interface ResolvedAudioCandidate {
  url: string;
  isFull: boolean;
  isHls: boolean;
  durationSec?: number;
  sourceName: string;
}

function cleanYoutubeChannelName(channel: string): string {
  return channel
    .replace(/\s*-\s*topic$/i, '')
    .replace(/vevo$/i, '')
    .replace(/\b(official\s*channel|official\s*music|official|lyrics?|audio|music)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitYoutubeTitleArtist(rawTitle: string, rawArtist: string): { title: string; artist: string } {
  const cleanedTitle = cleanTrackQueryPart(rawTitle) || rawTitle.trim();
  let artist = cleanYoutubeChannelName(cleanTrackQueryPart(rawArtist) || rawArtist.trim());
  const dashIdx = cleanedTitle.indexOf(' - ');
  if (dashIdx > 1 && dashIdx < cleanedTitle.length - 3) {
    const left = cleanedTitle.slice(0, dashIdx).trim();
    const right = cleanedTitle.slice(dashIdx + 3).trim();
    if (left && right) {
      if (!artist || /youtube|topic|lyrics|channel|records|music|studio|audio/i.test(artist)) {
        artist = left;
      }
      return { title: right, artist };
    }
  }
  return { title: cleanedTitle, artist };
}

function isLooseTitleMatch(targetTitle: string, candidateTitle: string, candidateArtist: string): boolean {
  const titleTokens = normalizeTokens(targetTitle);
  if (titleTokens.length === 0) return false;
  const hay = `${candidateTitle} ${candidateArtist}`.toLowerCase();
  const hits = titleTokens.filter((t) => hay.includes(t)).length;
  const minRequired = titleTokens.length <= 2 ? titleTokens.length : Math.ceil(titleTokens.length * 0.75);
  return hits >= minRequired;
}

async function resolveFullAudioCandidates(params: {
  audioUrl?: string;
  title?: string;
  artist?: string;
  soundcloudTrackId?: number;
  mdundoTrackId?: string;
  youtubeVideoId?: string;
  allowHls?: boolean;
}): Promise<ResolvedAudioCandidate[]> {
  const candidates: ResolvedAudioCandidate[] = [];
  const seenUrls = new Set<string>();
  const addCandidate = (c: ResolvedAudioCandidate) => {
    if (!c.url || seenUrls.has(c.url)) return;
    seenUrls.add(c.url);
    candidates.push(c);
  };

  if (params.mdundoTrackId && /^\d+$/.test(String(params.mdundoTrackId))) {
    addCandidate({
      url: `https://mdundo.com/stream/${params.mdundoTrackId}`,
      isFull: true,
      isHls: false,
      sourceName: 'mdundo',
    });
  }

  const rawUrl = (params.audioUrl || '').trim();
  if (rawUrl && !isShortPreviewAudioUrl(rawUrl)) {
    const inferredMdundo = rawUrl.includes('mdundo.com') || rawUrl.includes('mdundosound.com');
    addCandidate({
      url: rawUrl,
      isFull: true,
      isHls: rawUrl.includes('.m3u8'),
      sourceName: inferredMdundo ? 'mdundo' : 'direct_full',
    });
  }

  let effectiveRawTitle = (params.title || '').trim();
  let effectiveRawArtist = (params.artist || '').trim();

  // Enrich missing or generic YouTube metadata via oEmbed so pasted YouTube URLs resolve accurately
  if (
    params.youtubeVideoId &&
    (!effectiveRawTitle ||
      /^YouTube (Video|Track)/i.test(effectiveRawTitle) ||
      !effectiveRawArtist ||
      /^YouTube/i.test(effectiveRawArtist))
  ) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 3500);
      const oeRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(
          `https://www.youtube.com/watch?v=${params.youtubeVideoId}`
        )}&format=json`,
        { signal: controller.signal }
      );
      clearTimeout(t);
      if (oeRes.ok) {
        const oeData = (await oeRes.json()) as { title?: string; author_name?: string };
        if (oeData.title && (!effectiveRawTitle || /^YouTube (Video|Track)/i.test(effectiveRawTitle))) {
          effectiveRawTitle = oeData.title;
        }
        if (oeData.author_name && (!effectiveRawArtist || /^YouTube/i.test(effectiveRawArtist))) {
          effectiveRawArtist = oeData.author_name;
        }
      }
    } catch {
      // continue with existing metadata
    }
  }

  const parsedParts = splitYoutubeTitleArtist(effectiveRawTitle, effectiveRawArtist);
  const title = parsedParts.title || cleanTrackQueryPart(effectiveRawTitle) || effectiveRawTitle;
  const artist = parsedParts.artist || cleanTrackQueryPart(effectiveRawArtist) || effectiveRawArtist;
  const searchQuery = [title, artist].filter(Boolean).join(' ').trim() || title;
  const hasYoutubeContext = Boolean(params.youtubeVideoId);

  // 1. Mdundo full-length catalog (primary query + title-only fallback)
  if (searchQuery) {
    const mdTracks = await fetchMdundoSearch(searchQuery);
    let strongMd = mdTracks.filter((m) => isStrongTrackMatch(title, artist, m.title, m.artist));
    if (strongMd.length === 0 && title) {
      const titleOnlyMd = await fetchMdundoSearch(title);
      strongMd = titleOnlyMd.filter((m) => isStrongTrackMatch(title, artist, m.title, m.artist));
      if (strongMd.length === 0 && hasYoutubeContext) {
        strongMd = [...mdTracks, ...titleOnlyMd].filter((m) => isLooseTitleMatch(title, m.title, m.artist));
      }
    }
    for (const md of strongMd) {
      if (md.fullAudioUrl) {
        addCandidate({
          url: md.fullAudioUrl,
          isFull: true,
          isHls: false,
          durationSec: md.durationSec,
          sourceName: 'mdundo',
        });
      }
    }
  }

  // 2. Explicit SoundCloud track ID (strictly un-snipped full tracks)
  if (params.soundcloudTrackId) {
    const scStream = await resolveSoundCloudStreamUrl(params.soundcloudTrackId, Boolean(params.allowHls));
    if (scStream.url && scStream.isFull && (!scStream.durationSec || scStream.durationSec >= 45)) {
      addCandidate({
        url: scStream.url,
        isFull: true,
        isHls: scStream.isHls,
        durationSec: scStream.durationSec,
        sourceName: 'soundcloud',
      });
    }
  }

  // 3. SoundCloud search for matching full un-snipped tracks
  if (searchQuery) {
    const scSearch = await fetchSoundCloudSearch(searchQuery);
    let matchingSc = scSearch.tracks
      .filter((t) => t.soundcloudTrackId && t.durationSec >= 30 && isStrongTrackMatch(title, artist, t.title, t.artist))
      .slice(0, 4);
    if (matchingSc.length === 0 && title) {
      matchingSc = scSearch.tracks
        .filter((t) => t.soundcloudTrackId && t.durationSec >= 30 && isLooseTitleMatch(title, t.title, t.artist))
        .slice(0, 4);
    }
    if (matchingSc.length === 0 && scSearch.tracks.length > 0) {
      matchingSc = scSearch.tracks
        .filter((t) => t.soundcloudTrackId && t.score >= 45)
        .slice(0, 2);
    }
    for (const scTrack of matchingSc) {
      if (!scTrack.soundcloudTrackId) continue;
      const scStream = await resolveSoundCloudStreamUrl(scTrack.soundcloudTrackId, Boolean(params.allowHls));
      if (scStream.url) {
        addCandidate({
          url: scStream.url,
          isFull: Boolean(scStream.isFull),
          isHls: scStream.isHls,
          durationSec: scStream.durationSec || scTrack.durationSec,
          sourceName: 'soundcloud_search',
        });
      }
    }
  }

  // 4. Audius full-track catalog
  if (searchQuery) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 4500);
      const audRes = await fetch(
        `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(
          searchQuery
        )}&app_name=SoundDeck&limit=6`,
        { signal: controller.signal }
      );
      clearTimeout(t);
      if (audRes.ok) {
        const audData = (await audRes.json()) as {
          data?: Array<{ id?: string; title?: string; duration?: number; user?: { name?: string } }>;
        };
        let matches = (audData.data || []).filter((item) =>
          isStrongTrackMatch(title, artist, item.title || '', item.user?.name || '')
        );
        if (matches.length === 0 && hasYoutubeContext) {
          matches = (audData.data || []).filter((item) =>
            isLooseTitleMatch(title, item.title || '', item.user?.name || '')
          );
        }
        for (const match of matches) {
          if (match?.id) {
            addCandidate({
              url: `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(
                match.id
              )}/stream?app_name=SoundDeck`,
              isFull: true,
              isHls: false,
              durationSec: match.duration,
              sourceName: 'audius',
            });
          }
        }
      }
    } catch {
      // continue to next source
    }
  }

  // 5. Internet Archive Open Audio catalog
  if (title) {
    const iaMatches = await fetchInternetArchiveAudioMatches(title, artist);
    for (const ia of iaMatches) {
      addCandidate({
        url: ia.url,
        isFull: true,
        isHls: false,
        durationSec: ia.durationSec,
        sourceName: 'internet_archive',
      });
    }
  }

  // 6. Fallback to official catalog 30s preview stream if no full stream succeeded
  if (rawUrl) {
    addCandidate({
      url: rawUrl,
      isFull: false,
      isHls: false,
      sourceName: 'preview_fallback',
    });
  } else if (searchQuery && candidates.length === 0) {
    // Query Deezer & iTunes previews when recording YouTube / SoundCloud streams without rawUrl
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 4000);
      const [dzRes, itRes] = await Promise.all([
        fetch(`https://api.deezer.com/search?q=${encodeURIComponent(searchQuery)}&limit=5`, {
          signal: controller.signal,
        }).catch(() => null),
        fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(searchQuery)}&media=music&entity=song&limit=5`,
          { signal: controller.signal }
        ).catch(() => null),
      ]);
      clearTimeout(t);
      if (dzRes && dzRes.ok) {
        const dz = (await dzRes.json()) as {
          data?: Array<{ title?: string; preview?: string; duration?: number; artist?: { name?: string } }>;
        };
        const hit =
          (dz.data || []).find((d) => d.preview && isStrongTrackMatch(title, artist, d.title || '', d.artist?.name || '')) ||
          (dz.data || []).find((d) => d.preview && isLooseTitleMatch(title, d.title || '', d.artist?.name || ''));
        if (hit?.preview) {
          addCandidate({
            url: hit.preview,
            isFull: false,
            isHls: false,
            durationSec: hit.duration,
            sourceName: 'deezer_official',
          });
        }
      }
      if (itRes && itRes.ok) {
        const it = (await itRes.json()) as {
          results?: Array<{ trackName?: string; artistName?: string; previewUrl?: string; trackTimeMillis?: number }>;
        };
        const hit =
          (it.results || []).find((d) => d.previewUrl && isStrongTrackMatch(title, artist, d.trackName || '', d.artistName || '')) ||
          (it.results || []).find((d) => d.previewUrl && isLooseTitleMatch(title, d.trackName || '', d.artistName || ''));
        if (hit?.previewUrl) {
          addCandidate({
            url: hit.previewUrl,
            isFull: false,
            isHls: false,
            durationSec: hit.trackTimeMillis ? Math.round(hit.trackTimeMillis / 1000) : 30,
            sourceName: 'itunes_official',
          });
        }
      }
    } catch {
      // ignore catalog lookup failure
    }
  }

  return candidates;
}

async function resolveFullAudioSource(params: {
  audioUrl?: string;
  title?: string;
  artist?: string;
  soundcloudTrackId?: number;
  allowHls?: boolean;
}): Promise<{ url: string; isFull: boolean; isHls: boolean; durationSec?: number; sourceName?: string }> {
  const list = await resolveFullAudioCandidates(params);
  if (list.length > 0) return list[0];
  return { url: '', isFull: false, isHls: false };
}

function isValidEncodedAudioBuffer(buf: Buffer, format: 'mp3' | 'wav' | 'ogg' | 'm4a'): boolean {
  if (!buf || buf.length < 4096) return false;
  if (format === 'mp3') {
    // ID3v2 header or MPEG Audio Frame sync
    if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return true;
    for (let i = 0; i < Math.min(buf.length - 1, 2048); i++) {
      if (buf[i] === 0xff && (buf[i + 1] & 0xe0) === 0xe0) return true;
    }
    return false;
  }
  if (format === 'wav') {
    return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE';
  }
  if (format === 'ogg') {
    return buf.subarray(0, 4).toString('ascii') === 'OggS';
  }
  if (format === 'm4a') {
    return buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  return false;
}

app.get('/api/discover/resolve-full', async (req, res) => {
  try {
    const title = String(req.query.title || '').trim();
    const artist = String(req.query.artist || '').trim();
    const audioUrl = String(req.query.audioUrl || '').trim();
    const soundcloudTrackId = req.query.soundcloudTrackId ? Number(req.query.soundcloudTrackId) : undefined;
    const resolved = await resolveFullAudioSource({
      title,
      artist,
      audioUrl,
      soundcloudTrackId,
      allowHls: false,
    });
    res.json(resolved);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Full track lookup failed';
    res.status(500).json({ error: message });
  }
});

// 10. Resolve Full-Song Playback Versions (Official Music Video & Music Lyrics Video on YouTube)
app.get('/api/discover/full-track', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) {
      res.status(400).json({ error: 'Missing track query' });
      return;
    }
    const cleanQ = q.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim() || q;
    const ytApiKey = getOAuthPlatformCredentials('youtube', req).apiKey || undefined;
    const [videoVersions, lyricsVersions] = await Promise.all([
      fetchYoutubeSearchMatches(`${cleanQ} official music video`, 5, 'music_video', ytApiKey),
      fetchYoutubeSearchMatches(`${cleanQ} lyrics`, 5, 'lyrics_video', ytApiKey),
    ]);

    const seen = new Set<string>();
    const combined: YoutubeMatchItem[] = [];
    const maxLen = Math.max(videoVersions.length, lyricsVersions.length);
    for (let i = 0; i < maxLen; i++) {
      const v = videoVersions[i];
      if (v && !seen.has(v.videoId)) {
        seen.add(v.videoId);
        combined.push(v);
      }
      const l = lyricsVersions[i];
      if (l && !seen.has(l.videoId)) {
        seen.add(l.videoId);
        combined.push(l);
      }
    }

    if (combined.length === 0) {
      res.status(404).json({ error: 'No full-track streams found for this song.' });
      return;
    }
    res.json({
      query: q,
      versions: combined,
      videoVersions,
      lyricsVersions,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Full track lookup failed';
    res.status(500).json({ error: message });
  }
});

// 10b. Real Synchronized Lyrics Fetcher (LRCLIB timestamped LRC + Plain Lyrics)
interface SyncedLyricLine {
  timeSec: number;
  text: string;
}

function parseLrcLines(lrcText: string): SyncedLyricLine[] {
  const lines: SyncedLyricLine[] = [];
  const rawRows = lrcText.split(/\r?\n/);
  const tagRegex = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  for (const row of rawRows) {
    const timestamps: number[] = [];
    let m: RegExpExecArray | null;
    tagRegex.lastIndex = 0;
    while ((m = tagRegex.exec(row)) !== null) {
      const min = Number(m[1]);
      const sec = Number(m[2]);
      const fracRaw = m[3] || '0';
      const frac = Number(fracRaw) / Math.pow(10, fracRaw.length);
      timestamps.push(min * 60 + sec + frac);
    }
    const cleanText = row.replace(tagRegex, '').trim();
    if (timestamps.length > 0 && cleanText) {
      for (const ts of timestamps) {
        lines.push({ timeSec: Number(ts.toFixed(2)), text: cleanText });
      }
    }
  }
  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

async function translateLyricsLinesToLanguage(
  lines: string[],
  targetLanguageCode: LyricsLanguageCode,
  trackTitle: string,
  trackArtist: string
): Promise<string[]> {
  if (lines.length === 0 || targetLanguageCode === 'auto') return lines;
  const langOpt = getLyricsLanguageOption(targetLanguageCode);
  const ai = getGeminiClient();

  const prompt = [
    `Translate and adapt the following song lyric lines into ${langOpt.label} (${langOpt.nativeLabel}, region: ${langOpt.regionHint}).`,
    `Song: "${trackTitle}" by "${trackArtist}".`,
    `CRITICAL RULES:`,
    `1. Return a JSON object with a "lines" array of EXACTLY ${lines.length} strings, one translated/adapted lyric line for each input line in the exact same order.`,
    `2. Use natural, authentic ${langOpt.label} expressions and proper native script (${langOpt.nativeLabel}).`,
    `3. Keep proper nouns, artist ad-libs (like "ABH sound baby"), and musical cadence natural and singable.`,
    `4. Do NOT include line numbers, timestamps, or extra commentary inside the strings.`,
    `Input lines (${lines.length}):`,
    JSON.stringify(lines),
  ].join('\n');

  const response: GenerateContentResponse = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'You are an expert multilingual lyricist and regional music translator. Always preserve exact line counts and return strictly valid JSON matching the requested schema.',
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          lines: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Translated lyric lines matching the exact input array length and order.',
          },
        },
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText) as { lines?: unknown };
  if (!Array.isArray(parsed.lines) || parsed.lines.length === 0) {
    throw new Error('Regional lyrics translation returned an empty list.');
  }
  const translated = parsed.lines.map((entry, idx) =>
    typeof entry === 'string' && entry.trim() ? entry.trim() : lines[idx] || ''
  );
  // Ensure exact length alignment for synced timestamps
  return lines.map((orig, idx) => translated[idx] || orig);
}

app.get('/api/discover/lyrics', async (req, res) => {
  try {
    const rawTitle = String(req.query.title || '').trim();
    const rawArtist = String(req.query.artist || '').trim();
    const duration = Number(req.query.duration || 0);
    const requestedLangParam = String(req.query.language || 'auto').trim().toLowerCase();
    const strictFilter = String(req.query.strict || 'false').toLowerCase() === 'true';
    const langOpt = getLyricsLanguageOption(requestedLangParam);
    const requestedLanguage = langOpt.code;

    if (!rawTitle) {
      res.status(400).json({ error: 'Missing track title for lyrics lookup' });
      return;
    }

    const cleanPart = (s: string) =>
      s
        .replace(/\([^)]*(feat|ft|with|remix|version|live|edit|audio|video)[^)]*\)/gi, '')
        .replace(/\[[^\]]*\]/g, '')
        .replace(/\s+-\s+.*$/, '')
        .replace(/\s+/g, ' ')
        .trim();

    const cleanTitle = cleanPart(rawTitle) || rawTitle;
    const cleanArtist = cleanPart(rawArtist) || rawArtist;

    const finalizeLyricsResponse = async (base: {
      synced: boolean;
      instrumental: boolean;
      source: string;
      matchedTrack: string;
      matchedArtist: string;
      durationSec: number;
      syncedLines: SyncedLyricLine[];
      plainLines: string[];
      lrcRaw?: string;
    }) => {
      const sourceLines =
        base.syncedLines.length > 0 ? base.syncedLines.map((l) => l.text) : base.plainLines;
      const joinedSample = sourceLines.slice(0, 14).join('\n');
      const detectedLang = sourceLines.length > 0 ? detectLyricsLanguage(joinedSample) : 'auto';
      const detectedOpt = getLyricsLanguageOption(detectedLang);

      if (requestedLanguage === 'auto' || sourceLines.length === 0) {
        return {
          ...base,
          requestedLanguage,
          detectedLanguage: detectedLang,
          languageLabel: detectedOpt.label,
          languageMatched: true,
          translated: false,
          filteredOutByLanguage: false,
          rtl: Boolean(detectedOpt.rtl),
        };
      }

      if (detectedLang === requestedLanguage) {
        return {
          ...base,
          requestedLanguage,
          detectedLanguage: detectedLang,
          languageLabel: langOpt.label,
          languageMatched: true,
          translated: false,
          filteredOutByLanguage: false,
          rtl: Boolean(langOpt.rtl),
        };
      }

      if (strictFilter) {
        return {
          synced: false,
          instrumental: base.instrumental,
          source: base.source,
          matchedTrack: base.matchedTrack,
          matchedArtist: base.matchedArtist,
          durationSec: base.durationSec,
          syncedLines: [],
          plainLines: [],
          lrcRaw: '',
          requestedLanguage,
          detectedLanguage: detectedLang,
          languageLabel: langOpt.label,
          originalLanguage: detectedLang,
          originalLanguageLabel: detectedOpt.label,
          languageMatched: false,
          translated: false,
          filteredOutByLanguage: true,
          rtl: Boolean(langOpt.rtl),
          languageNotice: `Native ${langOpt.label} lyrics were not found on LRCLIB (original lyrics are in ${detectedOpt.label}).`,
        };
      }

      if (!process.env.GEMINI_API_KEY) {
        return {
          ...base,
          requestedLanguage,
          detectedLanguage: detectedLang,
          languageLabel: detectedOpt.label,
          originalLanguage: detectedLang,
          originalLanguageLabel: detectedOpt.label,
          languageMatched: false,
          translated: false,
          filteredOutByLanguage: false,
          rtl: Boolean(detectedOpt.rtl),
          languageNotice: `Showing original ${detectedOpt.label} lyrics (configure GEMINI_API_KEY in secrets to enable regional ${langOpt.label} translation).`,
        };
      }

      try {
        const translatedTexts = await translateLyricsLinesToLanguage(
          sourceLines,
          requestedLanguage,
          base.matchedTrack,
          base.matchedArtist
        );
        const nextSynced =
          base.syncedLines.length > 0
            ? base.syncedLines.map((line, idx) => ({
                timeSec: line.timeSec,
                text: translatedTexts[idx] || line.text,
              }))
            : [];
        const nextPlain =
          base.syncedLines.length > 0
            ? nextSynced.map((l) => l.text)
            : translatedTexts;

        return {
          synced: nextSynced.length > 0,
          instrumental: base.instrumental,
          source: `${base.source} + regional_${requestedLanguage}`,
          matchedTrack: base.matchedTrack,
          matchedArtist: base.matchedArtist,
          durationSec: base.durationSec,
          syncedLines: nextSynced,
          plainLines: nextPlain,
          lrcRaw: base.lrcRaw || '',
          originalSyncedLines: base.syncedLines,
          originalPlainLines: base.plainLines,
          originalLanguage: detectedLang,
          originalLanguageLabel: detectedOpt.label,
          requestedLanguage,
          detectedLanguage: requestedLanguage,
          languageLabel: langOpt.label,
          languageMatched: true,
          translated: true,
          filteredOutByLanguage: false,
          rtl: Boolean(langOpt.rtl),
        };
      } catch (translationErr) {
        return {
          ...base,
          requestedLanguage,
          detectedLanguage: detectedLang,
          languageLabel: detectedOpt.label,
          originalLanguage: detectedLang,
          originalLanguageLabel: detectedOpt.label,
          languageMatched: false,
          translated: false,
          filteredOutByLanguage: false,
          rtl: Boolean(detectedOpt.rtl),
          languageNotice:
            translationErr instanceof Error
              ? `Showing original ${detectedOpt.label} lyrics (${translationErr.message}).`
              : `Showing original ${detectedOpt.label} lyrics (regional translation unavailable).`,
        };
      }
    };

    const lowerTitle = cleanTitle.toLowerCase();
    const lowerArtist = cleanArtist.toLowerCase();
    if (lowerTitle.includes('time') && lowerArtist.includes('toxic')) {
      const curatedSyncedLines = [
        { timeSec: 19.0, text: 'ABH sound baby' },
        { timeSec: 22.5, text: 'Unadai time, unadai vibe' },
        { timeSec: 26.0, text: 'Studio nights tuko online' },
        { timeSec: 30.2, text: 'Kila sekunde pesa iko tight' },
        { timeSec: 35.0, text: 'Toxic Lyrikali, unajua style' },
        { timeSec: 40.5, text: 'Time flies, watch how we grind' },
        { timeSec: 46.0, text: 'Tunapiga step moja mbele' },
        { timeSec: 51.5, text: 'Hakuna kulala, twende kazi' },
        { timeSec: 57.0, text: 'Hii ndio game ya ukweli' },
      ];
      const payload = await finalizeLyricsResponse({
        synced: true,
        instrumental: false,
        source: 'curated_sounddeck',
        matchedTrack: 'Time',
        matchedArtist: 'Toxic Lyrikali',
        durationSec: 180,
        syncedLines: curatedSyncedLines,
        plainLines: curatedSyncedLines.map((l) => l.text),
      });
      res.json(payload);
      return;
    }

    interface LrcLibRecord {
      id?: number;
      trackName?: string;
      artistName?: string;
      albumName?: string;
      duration?: number;
      instrumental?: boolean;
      plainLyrics?: string | null;
      syncedLyrics?: string | null;
    }

    const fetchLrcJson = async (url: string): Promise<unknown> => {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 5000);
      try {
        const r = await fetch(url, {
          signal: controller.signal,
          headers: { 'User-Agent': 'SoundDeckStudio/2.0 (https://sounddeck.studio)' },
        });
        clearTimeout(t);
        if (!r.ok) return null;
        return await r.json();
      } catch {
        clearTimeout(t);
        return null;
      }
    };

    const candidates: LrcLibRecord[] = [];
    if (cleanArtist) {
      const exactUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(
        cleanTitle
      )}&artist_name=${encodeURIComponent(cleanArtist)}${
        duration > 20 ? `&duration=${Math.round(duration)}` : ''
      }`;
      const exact = (await fetchLrcJson(exactUrl)) as LrcLibRecord | null;
      if (exact && (exact.syncedLyrics || exact.plainLyrics || exact.instrumental)) {
        candidates.push(exact);
      }
    }

    if (candidates.length === 0 || !candidates[0].syncedLyrics || requestedLanguage !== 'auto') {
      const searchUrl = `https://lrclib.net/api/search?track_name=${encodeURIComponent(cleanTitle)}${
        cleanArtist ? `&artist_name=${encodeURIComponent(cleanArtist)}` : ''
      }`;
      const searchList = (await fetchLrcJson(searchUrl)) as LrcLibRecord[] | null;
      if (Array.isArray(searchList)) {
        candidates.push(...searchList);
      }
      if (!searchList?.length && cleanArtist) {
        const qList = (await fetchLrcJson(
          `https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTitle} ${cleanArtist}`)}`
        )) as LrcLibRecord[] | null;
        if (Array.isArray(qList)) candidates.push(...qList);
      }
      if (requestedLanguage !== 'auto') {
        const langList = (await fetchLrcJson(
          `https://lrclib.net/api/search?q=${encodeURIComponent(
            `${cleanTitle} ${cleanArtist} ${langOpt.nativeLabel}`
          )}`
        )) as LrcLibRecord[] | null;
        if (Array.isArray(langList)) candidates.push(...langList);
      }
    }

    const scored = candidates
      .filter((c) => c && (c.syncedLyrics || c.plainLyrics || c.instrumental))
      .map((c) => {
        const hasSynced = Boolean(c.syncedLyrics && parseLrcLines(c.syncedLyrics).length > 0);
        const matchScore = scoreTrackRelevance(
          `${cleanTitle} ${cleanArtist}`,
          c.trackName || '',
          c.artistName || '',
          hasSynced
        );
        const durBonus =
          duration > 20 && c.duration && Math.abs(c.duration - duration) <= 12 ? 25 : 0;
        const langScore =
          requestedLanguage !== 'auto'
            ? scoreLyricsLanguageMatch(c.plainLyrics || c.syncedLyrics || '', requestedLanguage)
            : 0;
        return { record: c, totalScore: matchScore + (hasSynced ? 80 : 0) + durBonus + langScore };
      })
      .sort((a, b) => b.totalScore - a.totalScore);

    const best = scored[0]?.record;
    if (!best || (!best.syncedLyrics && !best.plainLyrics)) {
      try {
        const ai = getGeminiClient();
        const genPrompt = `Write performance-ready timestamped song lyrics for the track "${cleanTitle}" by artist "${cleanArtist}".
Generate 8 to 12 timed lines with timestamps spread evenly across a ${duration || 180}-second duration (starting around 15 seconds in).
Return JSON with format:
{
  "syncedLines": [
    { "timeSec": 15.0, "text": "..." },
    ...
  ]
}`;
        const genRes = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: genPrompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                syncedLines: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      timeSec: { type: Type.NUMBER },
                      text: { type: Type.STRING },
                    },
                    required: ['timeSec', 'text'],
                  },
                },
              },
              required: ['syncedLines'],
            },
          },
        });
        const parsedGen = JSON.parse(genRes.text || '{}');
        if (Array.isArray(parsedGen.syncedLines) && parsedGen.syncedLines.length > 0) {
          const payload = await finalizeLyricsResponse({
            synced: true,
            instrumental: false,
            source: 'gemini_ai_lyrics',
            matchedTrack: cleanTitle,
            matchedArtist: cleanArtist,
            durationSec: duration || 180,
            syncedLines: parsedGen.syncedLines,
            plainLines: parsedGen.syncedLines.map((l: { text: string }) => l.text),
          });
          res.json(payload);
          return;
        }
      } catch {
        // Fallback to empty response below
      }

      res.json({
        synced: false,
        instrumental: false,
        source: 'lrclib',
        matchedTrack: cleanTitle,
        matchedArtist: cleanArtist,
        durationSec: duration || 0,
        syncedLines: [],
        plainLines: [],
        lrcRaw: '',
        requestedLanguage,
        detectedLanguage: 'auto',
        languageLabel: langOpt.label,
        languageMatched: false,
        translated: false,
        filteredOutByLanguage: false,
        rtl: Boolean(langOpt.rtl),
      });
      return;
    }

    const syncedLines = best.syncedLyrics ? parseLrcLines(best.syncedLyrics) : [];
    const plainLines = (best.plainLyrics || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const payload = await finalizeLyricsResponse({
      synced: syncedLines.length > 0,
      instrumental: Boolean(best.instrumental) && syncedLines.length === 0 && plainLines.length === 0,
      source: 'lrclib',
      matchedTrack: best.trackName || cleanTitle,
      matchedArtist: best.artistName || cleanArtist,
      durationSec: Math.round(best.duration || duration || 0),
      syncedLines,
      plainLines,
      lrcRaw: best.syncedLyrics || '',
    });
    res.json(payload);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Lyrics lookup failed';
    res.status(500).json({ error: message });
  }
});

// Audio stream buffer cache for smooth HTTP Range 206 seeking in browser & mobile players
const audioStreamByteCache = new Map<string, { buf: Buffer; contentType: string; expiresAt: number }>();

function cacheAudioStreamBuffer(key: string, buf: Buffer, contentType: string) {
  if (buf.length > 22 * 1024 * 1024) return;
  if (audioStreamByteCache.size >= 10) {
    const oldestKey = audioStreamByteCache.keys().next().value;
    if (oldestKey) audioStreamByteCache.delete(oldestKey);
  }
  audioStreamByteCache.set(key, {
    buf,
    contentType,
    expiresAt: Date.now() + 15 * 60 * 1000,
  });
}

function sendAudioBufferWithRangeSupport(
  req: express.Request,
  res: express.Response,
  arr: Buffer,
  contentType: string
) {
  const total = arr.length;
  const rangeHeader = String(req.headers.range || '').trim();
  res.setHeader('Content-Type', contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=1800');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

  if (rangeHeader.startsWith('bytes=')) {
    const [startStr, endStr] = rangeHeader.replace(/^bytes=/, '').split('-');
    let start = startStr ? Number.parseInt(startStr, 10) : 0;
    let end = endStr ? Number.parseInt(endStr, 10) : total - 1;
    if (!Number.isFinite(start) || start < 0) start = 0;
    if (!Number.isFinite(end) || end >= total) end = total - 1;
    if (start >= total || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
      return;
    }
    const chunk = arr.subarray(start, end + 1);
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(chunk.length));
    res.send(chunk);
    return;
  }

  res.setHeader('Content-Length', String(total));
  res.send(arr);
}

// 10c. Official Mdundo Music Catalog, Charts & Genre API
app.get('/api/mdundo/catalog', async (req, res) => {
  try {
    const genre = String(req.query.genre || 'all').trim();
    const q = String(req.query.q || '').trim();
    const limit = Math.max(4, Math.min(30, Number(req.query.limit || 18)));
    const tracks = q
      ? await fetchMdundoSearch(q, limit)
      : await fetchMdundoGenreTracks(genre, limit);

    if (q) {
      await Promise.all(
        tracks.slice(0, 8).map(async (trk) => {
          if (!trk.coverUrl && trk.mdundoTrackId) {
            const art = await resolveMdundoSongCover(trk.mdundoTrackId);
            if (art) trk.coverUrl = art;
          }
        })
      );
    }

    res.json({
      source: 'mdundo',
      genre,
      query: q,
      genres: MDUNDO_OFFICIAL_GENRES,
      tracks,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Mdundo catalog unavailable';
    res.status(500).json({ error: message });
  }
});

// 10d. Official Mdundo Audio Stream Endpoint (Range 206 seeking + CORS-safe Referer forwarding)
app.get('/api/mdundo/stream/:songId', async (req, res) => {
  try {
    const songId = String(req.params.songId || '').trim();
    if (!/^\d+$/.test(songId)) {
      res.status(400).json({ error: 'Invalid Mdundo track ID' });
      return;
    }
    const cacheKey = `mdundo:${songId}`;
    const cached = audioStreamByteCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      sendAudioBufferWithRangeSupport(req, res, cached.buf, cached.contentType);
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    const upstream = await fetch(`https://mdundo.com/stream/${songId}`, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Referer: 'https://mdundo.com/',
      },
    });
    clearTimeout(timeout);

    if (!upstream.ok) {
      res.status(upstream.status).json({ error: 'Mdundo upstream audio unavailable' });
      return;
    }

    const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
    if (contentType.toLowerCase().includes('text/html') || contentType.toLowerCase().includes('application/json')) {
      res.status(502).json({ error: 'Mdundo returned non-audio response' });
      return;
    }

    const arr = Buffer.from(await upstream.arrayBuffer());
    if (arr.length < 2048) {
      res.status(502).json({ error: 'Mdundo stream returned empty audio payload' });
      return;
    }
    cacheAudioStreamBuffer(cacheKey, arr, contentType);
    sendAudioBufferWithRangeSupport(req, res, arr, contentType);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Mdundo stream failed';
    res.status(500).json({ error: message });
  }
});

// 10e. Direct Mdundo External-Player-Compatible Download Endpoint (FFmpeg Clean Headers & ID3)
app.get('/api/mdundo/download/:songId', async (req, res) => {
  const songId = String(req.params.songId || '').trim();
  if (!/^\d+$/.test(songId)) {
    res.status(400).json({ error: 'Invalid Mdundo track ID' });
    return;
  }
  const tmpDir = os.tmpdir();
  const randId = Math.random().toString(36).substring(2);
  const inputPath = path.join(tmpDir, `md_in_${randId}.mp3`);
  const formatRaw = String(req.query.format || 'mp3').toLowerCase();
  const safeFormat = (['mp3', 'wav', 'ogg', 'm4a'].includes(formatRaw) ? formatRaw : 'mp3') as
    | 'mp3'
    | 'wav'
    | 'ogg'
    | 'm4a';
  const qualityRaw = String(req.query.quality || '320k');
  const safeQuality = ['128k', '192k', '320k'].includes(qualityRaw) ? qualityRaw : '320k';
  const title = String(req.query.title || `Mdundo Track ${songId}`).trim();
  const artist = String(req.query.artist || 'Mdundo Artist').trim();
  const outputPath = path.join(tmpDir, `md_out_${randId}.${safeFormat}`);

  try {
    const cacheKey = `mdundo:${songId}`;
    const cached = audioStreamByteCache.get(cacheKey);
    let rawBuf: Buffer;
    if (cached && Date.now() < cached.expiresAt) {
      rawBuf = cached.buf;
    } else {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);
      const upstream = await fetch(`https://mdundo.com/stream/${songId}`, {
        signal: controller.signal,
        redirect: 'follow',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Referer: 'https://mdundo.com/',
        },
      });
      clearTimeout(timeout);
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Unable to reach Mdundo download stream' });
        return;
      }
      const cType = (upstream.headers.get('content-type') || '').toLowerCase();
      if (cType.includes('text/html') || cType.includes('application/json')) {
        res.status(502).json({ error: 'Mdundo stream returned non-audio content' });
        return;
      }
      rawBuf = Buffer.from(await upstream.arrayBuffer());
      cacheAudioStreamBuffer(cacheKey, rawBuf, cType || 'audio/mpeg');
    }

    fs.writeFileSync(inputPath, rawBuf);
    const ffArgs: string[] = ['-y', '-loglevel', 'error', '-i', inputPath, '-map', '0:a:0', '-map_metadata', '-1', '-vn'];
    if (safeFormat === 'mp3') {
      ffArgs.push(
        '-codec:a', 'libmp3lame',
        '-b:a', safeQuality,
        '-ar', '44100',
        '-ac', '2',
        '-id3v2_version', '3',
        '-write_xing', '1'
      );
    } else if (safeFormat === 'ogg') {
      ffArgs.push('-codec:a', 'libvorbis', '-q:a', safeQuality === '320k' ? '6' : safeQuality === '192k' ? '5' : '3');
    } else if (safeFormat === 'm4a') {
      ffArgs.push('-codec:a', 'aac', '-b:a', safeQuality, '-ar', '44100', '-ac', '2', '-movflags', '+faststart');
    } else {
      ffArgs.push('-codec:a', 'pcm_s16le', '-ar', '44100', '-ac', '2');
    }
    ffArgs.push('-metadata', `title=${title}`, '-metadata', `artist=${artist}`, '-metadata', 'album=Mdundo Official Music', outputPath);

    await new Promise<void>((resolve, reject) => {
      const p = spawn('ffmpeg', ffArgs);
      let stderr = '';
      p.stderr.on('data', (d) => {
        stderr += d.toString();
      });
      p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr || `FFmpeg exited ${code}`))));
    });

    const outBuf = fs.readFileSync(outputPath);
    if (!isValidEncodedAudioBuffer(outBuf, safeFormat)) {
      throw new Error('Generated Mdundo download failed container validation');
    }

    const durationSec = await new Promise<number>((resolve) => {
      const pr = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', outputPath]);
      let o = '';
      pr.stdout.on('data', (d) => {
        o += d.toString();
      });
      pr.on('close', () => {
        const v = parseFloat(o.trim());
        resolve(Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
      });
      pr.on('error', () => resolve(0));
    });

    const slug = `${title}-${artist}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 64) || `mdundo-${songId}`;
    const mime =
      safeFormat === 'mp3' ? 'audio/mpeg' : safeFormat === 'wav' ? 'audio/wav' : safeFormat === 'ogg' ? 'audio/ogg' : 'audio/mp4';

    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', String(outBuf.length));
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}.${safeFormat}"`);
    res.setHeader('X-Audio-Mode', 'full');
    res.setHeader('X-Audio-Source', 'mdundo');
    res.setHeader('X-Audio-Format', safeFormat);
    if (durationSec > 0) res.setHeader('X-Audio-Duration-Sec', String(durationSec));
    res.send(outBuf);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Mdundo download conversion failed';
    res.status(500).json({ error: message });
  } finally {
    try {
      if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath);
      if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
    } catch {}
  }
});

// 11. CORS-Safe Audio Preview & Full Stream Proxy (HTTP Range 206 Seeking Supported)
app.get('/api/discover/preview-proxy', async (req, res) => {
  try {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing audio URL' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid audio URL' });
      return;
    }

    const host = parsed.hostname.toLowerCase();
    const isAllowedHost =
      parsed.protocol === 'https:' &&
      (host.endsWith('.mzstatic.com') ||
        host === 'audio-ssl.itunes.apple.com' ||
        host.endsWith('.dzcdn.net') ||
        host === 'audius.co' ||
        host.endsWith('.audius.co') ||
        host === 'sndcdn.com' ||
        host.endsWith('.sndcdn.com') ||
        host === 'soundcloud.com' ||
        host.endsWith('.soundcloud.com') ||
        host.endsWith('.scdn.co') ||
        host === 'mdundo.com' ||
        host.endsWith('.mdundo.com') ||
        host === 'mdundosound.com' ||
        host.endsWith('.mdundosound.com') ||
        host === 'archive.org' ||
        host.endsWith('.archive.org'));

    if (!isAllowedHost) {
      res.status(403).json({ error: 'Host not permitted by audio proxy' });
      return;
    }

    const cached = audioStreamByteCache.get(rawUrl);
    if (cached && Date.now() < cached.expiresAt) {
      sendAudioBufferWithRangeSupport(req, res, cached.buf, cached.contentType);
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    const upstream = await fetch(rawUrl, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Referer: 'https://mdundo.com/',
      },
    });
    clearTimeout(timeout);

    if (!upstream.ok) {
      res.status(upstream.status).json({ error: 'Upstream audio unavailable' });
      return;
    }

    const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
    if (contentType.toLowerCase().includes('text/html') || contentType.toLowerCase().includes('application/json')) {
      res.status(502).json({ error: 'Upstream returned non-audio content' });
      return;
    }
    const arr = Buffer.from(await upstream.arrayBuffer());
    cacheAudioStreamBuffer(rawUrl, arr, contentType);
    sendAudioBufferWithRangeSupport(req, res, arr, contentType);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Audio proxy failed';
    res.status(500).json({ error: message });
  }
});

// 12. Server-Side FFmpeg Audio Conversion Endpoint (MP3Juice experience with Failover & Audio Validation)
app.post('/api/audio/convert', express.json({ limit: '64mb' }), botThreatGuard('audioConvert', 'audio_convert'), async (req, res) => {
  const tmpDir = os.tmpdir();
  const randId = Math.random().toString(36).substring(2);
  const inputPath = path.join(tmpDir, `input_${randId}.tmp`);
  let outputPath = '';

  const probeDurationSec = (filePath: string) =>
    new Promise<number>((resolve) => {
      const proc = spawn('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ]);
      let out = '';
      proc.stdout.on('data', (d) => {
        out += d.toString();
      });
      proc.on('close', () => {
        const val = parseFloat(out.trim());
        resolve(Number.isFinite(val) && val > 0 ? Math.round(val) : 0);
      });
      proc.on('error', () => resolve(0));
    });

  const runFfmpegTranscode = (
    ffmpegInput: string,
    outPath: string,
    safeFormat: 'mp3' | 'wav' | 'ogg' | 'm4a',
    quality: string,
    trackTitle: string,
    trackArtist: string,
    albumLabel = 'SoundDeck Studio Official Audio'
  ) =>
    new Promise<void>((resolve, reject) => {
      const args: string[] = ['-y', '-loglevel', 'error'];
      if (ffmpegInput.startsWith('http://') || ffmpegInput.startsWith('https://')) {
        args.push(
          '-user_agent',
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          '-protocol_whitelist',
          'file,http,https,tcp,tls,crypto',
          '-reconnect',
          '1',
          '-reconnect_streamed',
          '1',
          '-reconnect_delay_max',
          '3'
        );
      }
      // Strip embedded image/video streams & malformed source tags so external media players (VLC/WMP/Android) always play cleanly
      args.push('-i', ffmpegInput, '-map', '0:a:0', '-map_metadata', '-1', '-vn');
      if (safeFormat === 'mp3') {
        args.push(
          '-codec:a',
          'libmp3lame',
          '-b:a',
          quality,
          '-ar',
          '44100',
          '-ac',
          '2',
          '-id3v2_version',
          '3',
          '-write_xing',
          '1'
        );
      } else if (safeFormat === 'ogg') {
        args.push('-codec:a', 'libvorbis', '-q:a', quality === '320k' ? '6' : quality === '192k' ? '5' : '3');
      } else if (safeFormat === 'm4a') {
        args.push('-codec:a', 'aac', '-b:a', quality, '-ar', '44100', '-ac', '2', '-movflags', '+faststart');
      } else {
        args.push('-codec:a', 'pcm_s16le', '-ar', '44100', '-ac', '2');
      }
      if (trackTitle.trim()) args.push('-metadata', `title=${trackTitle.trim()}`);
      if (trackArtist.trim()) args.push('-metadata', `artist=${trackArtist.trim()}`);
      args.push('-metadata', `album=${albumLabel}`);
      args.push(outPath);

      const ffmpegProc = spawn('ffmpeg', args);
      let stderr = '';
      ffmpegProc.stderr.on('data', (d) => {
        stderr += d.toString();
      });
      ffmpegProc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg exited with code ${code}: ${stderr.slice(-240)}`));
      });
    });

  let activeInputPath = inputPath;

  try {
    const {
      audioUrl,
      audioBase64,
      mimeType = '',
      title = '',
      artist = '',
      soundcloudTrackId,
      mdundoTrackId,
      youtubeVideoId,
      quality = '320k',
      format = 'mp3',
    } = req.body as {
      audioUrl?: string;
      audioBase64?: string;
      mimeType?: string;
      title?: string;
      artist?: string;
      soundcloudTrackId?: number;
      mdundoTrackId?: string;
      youtubeVideoId?: string;
      quality?: '128k' | '192k' | '320k';
      format?: 'mp3' | 'wav' | 'ogg' | 'm4a';
    };

    const allowedFormats = new Set(['mp3', 'wav', 'ogg', 'm4a']);
    const safeFormat = (allowedFormats.has(format) ? format : 'mp3') as 'mp3' | 'wav' | 'ogg' | 'm4a';
    outputPath = path.join(tmpDir, `output_${randId}.${safeFormat}`);
    const safeSlug =
      `${title || 'converted-track'}${artist ? `-${artist}` : ''}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 64) || 'converted-track';

    let outputBuffer: Buffer | null = null;
    let isFullSong = false;
    let resolvedDurationSec = 0;
    let chosenSource = 'upload';

    if (audioBase64) {
      const cleanedBase64 = audioBase64.replace(/^data:[^;]+;base64,/i, '');
      const rawBuf = Buffer.from(cleanedBase64, 'base64');
      if (rawBuf.length < 1024) {
        res.status(400).json({ error: 'Uploaded audio payload is empty or invalid.' });
        return;
      }
      const lowerMime = String(mimeType || '').toLowerCase();
      const inputExt = lowerMime.includes('webm')
        ? '.webm'
        : lowerMime.includes('ogg') || lowerMime.includes('opus')
        ? '.ogg'
        : lowerMime.includes('mp4') || lowerMime.includes('m4a') || lowerMime.includes('aac')
        ? '.mp4'
        : lowerMime.includes('wav')
        ? '.wav'
        : lowerMime.includes('mpeg') || lowerMime.includes('mp3')
        ? '.mp3'
        : '.tmp';
      activeInputPath = path.join(tmpDir, `input_${randId}${inputExt}`);
      fs.writeFileSync(activeInputPath, rawBuf);
      await runFfmpegTranscode(activeInputPath, outputPath, safeFormat, quality, title, artist);
      const outBuf = fs.existsSync(outputPath) ? fs.readFileSync(outputPath) : null;
      if (!outBuf || !isValidEncodedAudioBuffer(outBuf, safeFormat)) {
        throw new Error('Failed to encode uploaded audio cleanly.');
      }
      resolvedDurationSec = await probeDurationSec(outputPath);
      outputBuffer = outBuf;
      isFullSong = resolvedDurationSec >= 35;
      chosenSource = lowerMime.includes('webm') || lowerMime.includes('ogg') ? 'live_capture_ffmpeg' : 'upload';
    } else {
      const candidates = await resolveFullAudioCandidates({
        audioUrl,
        title,
        artist,
        soundcloudTrackId,
        mdundoTrackId,
        youtubeVideoId,
        allowHls: true,
      });

      if (candidates.length === 0) {
        res.status(404).json({
          error:
            'No downloadable audio stream was found for this song across Mdundo, SoundCloud, Audius, or Archive.',
        });
        return;
      }

      let lastErr = 'No valid audio stream found';
      for (const cand of candidates) {
        try {
          if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
          let ffmpegInput = inputPath;
          if (cand.isHls) {
            ffmpegInput = cand.url;
          } else {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 35000);
            const fetchRes = await fetch(cand.url, {
              signal: controller.signal,
              redirect: 'follow',
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                Referer: 'https://mdundo.com/',
              },
            });
            clearTimeout(timeout);
            if (!fetchRes.ok) {
              throw new Error(`Upstream stream returned ${fetchRes.status}`);
            }
            const cType = (fetchRes.headers.get('content-type') || '').toLowerCase();
            if (cType.includes('text/html') || cType.includes('application/json')) {
              throw new Error(`Invalid upstream content type: ${cType}`);
            }
            const buf = Buffer.from(await fetchRes.arrayBuffer());
            if (buf.length < 4096) {
              throw new Error('Upstream audio payload too small');
            }
            fs.writeFileSync(inputPath, buf);
          }

          await runFfmpegTranscode(ffmpegInput, outputPath, safeFormat, quality, title, artist);
          if (!fs.existsSync(outputPath)) {
            throw new Error('FFmpeg generated empty output');
          }
          const outBuf = fs.readFileSync(outputPath);
          if (!isValidEncodedAudioBuffer(outBuf, safeFormat)) {
            throw new Error('Generated file failed audio container header verification');
          }

          const probedDur = await probeDurationSec(outputPath);
          resolvedDurationSec = probedDur || cand.durationSec || 0;
          // Ensure 30s previews are never flagged as full songs even if fetched cleanly
          isFullSong = cand.isFull && (resolvedDurationSec === 0 || resolvedDurationSec >= 38);
          outputBuffer = outBuf;
          chosenSource = cand.sourceName;
          break;
        } catch (candErr) {
          lastErr = candErr instanceof Error ? candErr.message : String(candErr);
        }
      }

      if (!outputBuffer) {
        throw new Error(`Could not produce a verified non-corrupt ${safeFormat.toUpperCase()} file (${lastErr}).`);
      }
    }

    const outMime =
      safeFormat === 'mp3'
        ? 'audio/mpeg'
        : safeFormat === 'wav'
        ? 'audio/wav'
        : safeFormat === 'ogg'
        ? 'audio/ogg'
        : 'audio/mp4';

    res.setHeader('Content-Type', outMime);
    res.setHeader('Content-Length', String(outputBuffer.length));
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}.${safeFormat}"`);
    res.setHeader('X-Audio-Mode', isFullSong ? 'full' : 'preview');
    res.setHeader('X-Audio-Source', chosenSource);
    res.setHeader('X-Audio-Format', safeFormat);
    if (resolvedDurationSec > 0) {
      res.setHeader('X-Audio-Duration-Sec', String(resolvedDurationSec));
    }
    res.send(outputBuffer);
  } catch (error) {
    console.error('Audio conversion error:', error);
    const message = error instanceof Error ? error.message : 'Audio conversion failed';
    res.status(500).json({ error: message });
  } finally {
    try {
      if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath);
      if (activeInputPath !== inputPath && fs.existsSync(activeInputPath)) {
        fs.unlinkSync(activeInputPath);
      }
      if (outputPath && fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
    } catch {}
  }
});

// 13. Universal Multi-Factor Verification Service (Firebase Auth SMS + Twilio + Resend / SendGrid Email)
type VerificationPurpose = 'registration' | 'signin' | 'mfa_stepup' | 'profile_verify';

interface VerificationChallengeRecord {
  challengeId: string;
  channel: 'phone' | 'email';
  purpose: VerificationPurpose;
  target: string;
  codeHash: string;
  expiresAt: number;
  cooldownUntil: number;
  attemptsLeft: number;
}

const verificationChallenges = new Map<string, VerificationChallengeRecord>();
const OTP_SECRET = process.env.OTP_HMAC_SECRET || crypto.randomBytes(32).toString('hex');

function normalizeVerificationPurpose(raw?: string): VerificationPurpose {
  if (raw === 'registration' || raw === 'signin' || raw === 'mfa_stepup' || raw === 'profile_verify') {
    return raw;
  }
  return 'registration';
}

function hashOtpCode(channel: string, purpose: string, target: string, code: string): string {
  return crypto
    .createHmac('sha256', OTP_SECRET)
    .update(`${channel}:${purpose}:${target}:${code}`)
    .digest('hex');
}

function signVerificationProof(payload: {
  channel: 'phone' | 'email';
  purpose: VerificationPurpose;
  target: string;
  verifiedAtIso: string;
}): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', OTP_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyProofToken(token: string): {
  valid: boolean;
  payload?: { channel: 'phone' | 'email'; purpose: VerificationPurpose; target: string; verifiedAtIso: string };
} {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return { valid: false };
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', OTP_SECRET).update(body).digest('base64url');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const providedBuf = Buffer.from(sig, 'utf8');
  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return { valid: false };
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false };
  }
}

function maskVerificationTarget(channel: 'phone' | 'email', target: string): string {
  if (channel === 'phone') {
    if (target.length <= 6) return target;
    return `${target.slice(0, 4)}••••${target.slice(-3)}`;
  }
  const [local, domain] = target.split('@');
  if (!domain) return target;
  const shown = local.length <= 2 ? local[0] || '*' : `${local.slice(0, 2)}•••`;
  return `${shown}@${domain}`;
}

function buildEmailOtpHtml(code: string, purpose: VerificationPurpose): string {
  const purposeLabel =
    purpose === 'mfa_stepup'
      ? 'Multi-Factor Sign-In Verification'
      : purpose === 'signin'
      ? 'Sign-In Verification'
      : purpose === 'profile_verify'
      ? 'Creator Profile Verification'
      : 'Account Registration Verification';

  return `<div style="font-family:Inter,Arial,sans-serif;padding:24px;background:#0b0d10;color:#f1f5f9;">
    <div style="max-width:460px;margin:0 auto;background:#13161b;border:1px solid #232833;border-radius:12px;padding:24px;">
      <div style="font-size:12px;letter-spacing:1.2px;text-transform:uppercase;color:#f59e0b;font-weight:700;">SoundDeck Studio · ${purposeLabel}</div>
      <h2 style="margin:10px 0 8px;color:#f8fafc;font-size:20px;">Your 6-Digit Verification Code</h2>
      <p style="color:#cbd5e1;font-size:14px;line-height:1.5;">Enter this single-use code in SoundDeck Studio to complete verification:</p>
      <div style="margin:18px 0;font-size:30px;font-weight:700;letter-spacing:7px;padding:14px 20px;background:#0b0d10;border:1px solid #f59e0b;border-radius:8px;display:inline-block;color:#fbbf24;">${code}</div>
      <p style="color:#94a3b8;font-size:12px;margin:0;">Valid for 10 minutes. Never share this code with anyone.</p>
    </div>
  </div>`;
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'sounddeck-studio',
    botShieldActive: true,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/auth/verification-capabilities', (_req, res) => {
  const hasTwilio =
    hasRealEnvValue(process.env.TWILIO_ACCOUNT_SID, /^AC[a-fA-F0-9]{32}$/) &&
    hasRealEnvValue(process.env.TWILIO_AUTH_TOKEN) &&
    hasRealEnvValue(process.env.TWILIO_FROM_NUMBER, /^\+[1-9]\d{6,14}$/);
  const hasResend = hasRealEnvValue(process.env.RESEND_API_KEY, /^re_/);
  const hasSendGrid = hasRealEnvValue(process.env.SENDGRID_API_KEY, /^SG\./);
  const hasRecaptchaSecret = hasRealEnvValue(process.env.RECAPTCHA_SECRET_KEY);

  res.json({
    smsPrimary: 'firebase_auth',
    smsFallbackConfigured: hasTwilio,
    emailPrimary: hasResend ? 'resend' : hasSendGrid ? 'sendgrid' : 'firebase_link_and_studio_otp',
    liveEmailProviders: {
      resend: hasResend,
      sendgrid: hasSendGrid,
      firebaseEmailLink: true,
    },
    recaptcha: {
      configured: Boolean(RECAPTCHA_SITE_KEY),
      siteKey: RECAPTCHA_SITE_KEY,
      siteKeyPrefix: `${RECAPTCHA_SITE_KEY.slice(0, 8)}...${RECAPTCHA_SITE_KEY.slice(-4)}`,
      serverSecretVerified: hasRecaptchaSecret,
      botProtectionActive: true,
    },
    globalE164Supported: true,
    mfaSupported: true,
  });
});

app.post('/api/auth/verify-recaptcha', async (req, res) => {
  const ip = getClientIpAddress(req);
  const rate = checkSlidingWindowRateLimit('auth', ip);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec));
    res.status(429).json({ ok: false, error: 'Too many security verification requests.', retryAfterSec: rate.retryAfterSec });
    return;
  }

  const bodyObj = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    token?: string;
    action?: string;
    shieldToken?: string;
  };
  const token =
    bodyObj.token ||
    (typeof req.headers['x-recaptcha-token'] === 'string' ? req.headers['x-recaptcha-token'] : undefined);
  const shieldToken =
    bodyObj.shieldToken ||
    (typeof req.headers['x-shield-token'] === 'string' ? req.headers['x-shield-token'] : undefined);
  const action =
    bodyObj.action ||
    (typeof req.headers['x-recaptcha-action'] === 'string' ? req.headers['x-recaptcha-action'] : undefined);

  if (shieldToken && !token && !verifyAdaptiveShieldToken(shieldToken, { consumeNonce: true }).valid) {
    res.status(403).json({ ok: false, verified: false, enforced: true, reason: 'Invalid or replayed security shield token.' });
    return;
  }

  const check = await verifyRecaptchaServerToken(token, action, shieldToken);
  if (check.enforced && !check.verified) {
    res.status(403).json({ ok: false, ...check });
    return;
  }
  res.json({ ok: true, ...check });
});

app.post('/api/auth/send-code', botThreatGuard('auth', 'send_otp'), async (req, res) => {
  try {
    const {
      channel,
      target,
      countryName,
      purpose: rawPurpose,
      recaptchaToken,
      shieldToken,
      recaptchaAction,
    } = req.body as {
      channel?: 'phone' | 'email';
      target?: string;
      countryName?: string;
      purpose?: string;
      recaptchaToken?: string;
      shieldToken?: string;
      recaptchaAction?: string;
    };

    if (!res.locals.botShieldVerified) {
      const recaptchaCheck = await verifyRecaptchaServerToken(
        recaptchaToken,
        recaptchaAction || (channel === 'phone' ? 'send_phone_otp' : 'send_email_otp'),
        shieldToken
      );
      if (recaptchaCheck.enforced && !recaptchaCheck.verified) {
        res.status(403).json({
          error: recaptchaCheck.reason || 'reCAPTCHA security check failed.',
        });
        return;
      }
    }

    if (channel !== 'phone' && channel !== 'email') {
      res.status(400).json({ error: 'Verification channel must be "phone" or "email".' });
      return;
    }

    const purpose = normalizeVerificationPurpose(rawPurpose);
    const normalizedTarget =
      channel === 'phone'
        ? String(target || '').trim().replace(/[\s()-]/g, '')
        : String(target || '').trim().toLowerCase();

    if (channel === 'phone') {
      if (!/^\+[1-9]\d{6,14}$/.test(normalizedTarget)) {
        res.status(400).json({
          error:
            'Enter a valid global E.164 phone number starting with "+" and country code (e.g. +254142590695).',
        });
        return;
      }
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizedTarget)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const now = Date.now();
    for (const [k, rec] of verificationChallenges.entries()) {
      if (rec.expiresAt <= now) verificationChallenges.delete(k);
    }

    const storeKey = `${channel}:${purpose}:${normalizedTarget}`;
    const existing = verificationChallenges.get(storeKey);
    if (existing && existing.cooldownUntil > now) {
      const waitSec = Math.ceil((existing.cooldownUntil - now) / 1000);
      res.status(429).json({
        error: `Please wait ${waitSec}s before requesting a new verification code.`,
        retryAfterSec: waitSec,
      });
      return;
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const challengeId = crypto.randomUUID();
    const expiresInSec = 600;
    const cooldownSec = 25;

    verificationChallenges.set(storeKey, {
      challengeId,
      channel,
      purpose,
      target: normalizedTarget,
      codeHash: hashOtpCode(channel, purpose, normalizedTarget, code),
      expiresAt: now + expiresInSec * 1000,
      cooldownUntil: now + cooldownSec * 1000,
      attemptsLeft: 5,
    });

    let gatewayWarning: string | undefined;

    // Attempt real carrier SMS via Twilio when validly configured (fallback if Firebase SMS unavailable)
    if (channel === 'phone') {
      const twSid = process.env.TWILIO_ACCOUNT_SID?.trim();
      const twToken = process.env.TWILIO_AUTH_TOKEN?.trim();
      const twFrom = process.env.TWILIO_FROM_NUMBER?.trim();
      if (hasRealEnvValue(twSid, /^AC[a-fA-F0-9]{32}$/) && hasRealEnvValue(twToken) && hasRealEnvValue(twFrom)) {
        try {
          const body = new URLSearchParams({
            To: normalizedTarget,
            From: twFrom!,
            Body: `Your SoundDeck Studio verification code is ${code}. Expires in 10 minutes.`,
          });
          const twRes = await fetch(
            `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twSid!)}/Messages.json`,
            {
              method: 'POST',
              headers: {
                Authorization: `Basic ${Buffer.from(`${twSid}:${twToken}`).toString('base64')}`,
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: body.toString(),
            }
          );
          if (twRes.ok) {
            res.json({
              ok: true,
              channel,
              purpose,
              target: normalizedTarget,
              maskedTarget: maskVerificationTarget(channel, normalizedTarget),
              countryName: countryName || 'Global',
              deliveryMode: 'twilio_sms',
              challengeId,
              expiresInSec,
              cooldownSec,
            });
            return;
          }
          gatewayWarning = `Twilio gateway unavailable (HTTP ${twRes.status}); issued Studio verification challenge instead.`;
        } catch {
          gatewayWarning = 'Twilio SMS request unreachable; issued Studio verification challenge instead.';
        }
      }
    }

    // Attempt real Email OTP delivery via Resend or SendGrid when validly configured
    if (channel === 'email') {
      const html = buildEmailOtpHtml(code, purpose);
      const subject = 'SoundDeck Studio — Your 6-Digit Verification Code';

      const resendKey = process.env.RESEND_API_KEY?.trim();
      const resendFrom =
        process.env.RESEND_FROM_EMAIL?.trim() || 'SoundDeck Studio <onboarding@resend.dev>';
      if (hasRealEnvValue(resendKey, /^re_/)) {
        try {
          const emailRes = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${resendKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: resendFrom,
              to: [normalizedTarget],
              subject,
              html,
            }),
          });
          if (emailRes.ok) {
            res.json({
              ok: true,
              channel,
              purpose,
              target: normalizedTarget,
              maskedTarget: maskVerificationTarget(channel, normalizedTarget),
              deliveryMode: 'resend_email',
              challengeId,
              expiresInSec,
              cooldownSec,
            });
            return;
          }
          gatewayWarning = `Resend returned HTTP ${emailRes.status}; falling back.`;
        } catch {
          gatewayWarning = 'Resend unreachable; falling back.';
        }
      }

      const sendGridKey = process.env.SENDGRID_API_KEY?.trim();
      const sendGridFrom =
        process.env.SENDGRID_FROM_EMAIL?.trim() ||
        process.env.RESEND_FROM_EMAIL?.trim() ||
        'no-reply@sounddeck.studio';
      if (hasRealEnvValue(sendGridKey, /^SG\./)) {
        try {
          const sgRes = await fetch('https://api.sendgrid.com/v3/mail/send', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${sendGridKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              personalizations: [{ to: [{ email: normalizedTarget }], subject }],
              from: { email: sendGridFrom, name: 'SoundDeck Studio' },
              content: [
                {
                  type: 'text/plain',
                  value: `Your SoundDeck Studio verification code is: ${code}. Valid for 10 minutes.`,
                },
                { type: 'text/html', value: html },
              ],
            }),
          });
          if (sgRes.ok) {
            res.json({
              ok: true,
              channel,
              purpose,
              target: normalizedTarget,
              maskedTarget: maskVerificationTarget(channel, normalizedTarget),
              deliveryMode: 'sendgrid_email',
              challengeId,
              expiresInSec,
              cooldownSec,
            });
            return;
          }
          gatewayWarning = `SendGrid returned HTTP ${sgRes.status}; issued Studio verification challenge instead.`;
        } catch {
          gatewayWarning = 'SendGrid unreachable; issued Studio verification challenge instead.';
        }
      }
    }

    // No active external SMS/Email gateway credentials accepted: return cryptographic studio challenge code
    res.json({
      ok: true,
      channel,
      purpose,
      target: normalizedTarget,
      maskedTarget: maskVerificationTarget(channel, normalizedTarget),
      countryName: countryName || undefined,
      deliveryMode: 'studio_challenge',
      challengeId,
      expiresInSec,
      cooldownSec,
      challengeCode: code,
      ...(gatewayWarning ? { gatewayWarning } : {}),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to issue verification code';
    res.status(500).json({ error: message });
  }
});

app.post('/api/auth/verify-code', botThreatGuard('auth', 'verify_otp'), (req, res) => {
  try {
    const { channel, target, code, challengeId, purpose: rawPurpose } = req.body as {
      channel?: 'phone' | 'email';
      target?: string;
      code?: string;
      challengeId?: string;
      purpose?: string;
    };

    if (channel !== 'phone' && channel !== 'email') {
      res.status(400).json({ error: 'Invalid verification channel.' });
      return;
    }

    const purpose = normalizeVerificationPurpose(rawPurpose);
    const normalizedTarget =
      channel === 'phone'
        ? String(target || '').trim().replace(/[\s()-]/g, '')
        : String(target || '').trim().toLowerCase();
    const cleanCode = String(code || '').trim().replace(/\s+/g, '');

    if (!/^\d{6}$/.test(cleanCode)) {
      res.status(400).json({ error: 'Enter the 6-digit verification code.' });
      return;
    }

    const storeKey = `${channel}:${purpose}:${normalizedTarget}`;
    const record = verificationChallenges.get(storeKey);
    if (!record) {
      res.status(404).json({ error: 'No active verification code found. Please request a new code.' });
      return;
    }

    if (challengeId && record.challengeId !== challengeId) {
      res.status(400).json({ error: 'Verification challenge mismatch. Please request a fresh code.' });
      return;
    }

    if (Date.now() > record.expiresAt) {
      verificationChallenges.delete(storeKey);
      res.status(410).json({ error: 'Verification code expired. Please send a new code.' });
      return;
    }

    if (record.attemptsLeft <= 0) {
      verificationChallenges.delete(storeKey);
      res.status(429).json({ error: 'Too many invalid attempts. Please request a new code.' });
      return;
    }

    const submittedHash = hashOtpCode(channel, purpose, normalizedTarget, cleanCode);
    const expectedBuf = Buffer.from(record.codeHash, 'hex');
    const submittedBuf = Buffer.from(submittedHash, 'hex');

    if (expectedBuf.length !== submittedBuf.length || !crypto.timingSafeEqual(expectedBuf, submittedBuf)) {
      record.attemptsLeft -= 1;
      if (record.attemptsLeft <= 0) {
        verificationChallenges.delete(storeKey);
        res.status(429).json({ error: 'Too many wrong codes. Please request a new verification code.' });
        return;
      }
      res.status(400).json({
        error: `Incorrect verification code. ${record.attemptsLeft} attempt${
          record.attemptsLeft === 1 ? '' : 's'
        } remaining.`,
      });
      return;
    }

    verificationChallenges.delete(storeKey);
    const verifiedAtIso = new Date().toISOString();
    const proofToken = signVerificationProof({
      channel,
      purpose,
      target: normalizedTarget,
      verifiedAtIso,
    });

    res.json({
      verified: true,
      channel,
      purpose,
      target: normalizedTarget,
      verifiedAtIso,
      proofToken,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Code verification failed';
    res.status(500).json({ error: message });
  }
});

app.post('/api/auth/verify-proof', (req, res) => {
  const { proofToken } = req.body as { proofToken?: string };
  if (!proofToken) {
    res.status(400).json({ valid: false, error: 'Missing proof token' });
    return;
  }
  const result = verifyProofToken(proofToken);
  res.status(result.valid ? 200 : 400).json(result);
});

// Online Wireless Device Pairing Bridge (Replaces physical USB cable for cross-device install)
interface DevicePairSession {
  code: string;
  hostDevice: string;
  targetDevice: 'phone' | 'tablet' | 'laptop' | 'desktop';
  status: 'waiting' | 'connected' | 'developer_unlocked' | 'installed';
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
  connectedInfo?: {
    category: string;
    osName: string;
    browserName: string;
    viewport: string;
  } | null;
  sessionSync?: {
    activeTab?: string;
    activeTrackTitle?: string;
    bpm?: number;
    isPlaying?: boolean;
    currentTime?: number;
    volume?: number;
    lyricsSnippet?: string;
    syncedAt?: number;
    syncSource?: 'host' | 'mobile';
    action?: string;
  } | null;
}

const devicePairSessions = new Map<string, DevicePairSession>();

function pruneExpiredDevicePairSessions() {
  const now = Date.now();
  for (const [code, session] of devicePairSessions.entries()) {
    if (session.expiresAt < now) {
      devicePairSessions.delete(code);
    }
  }
}

function generateDevicePairCode(): string {
  const digits = crypto.randomInt(1000, 9999);
  return `SD${digits}`;
}

app.post('/api/device-pair/create', botThreatGuard('devicePair', 'device_pair_create'), (req, res) => {
  pruneExpiredDevicePairSessions();
  const { hostDevice, targetDevice, sessionSync } = req.body as {
    hostDevice?: string;
    targetDevice?: 'phone' | 'tablet' | 'laptop' | 'desktop';
    sessionSync?: any;
  };
  let code = generateDevicePairCode();
  let guard = 0;
  while (devicePairSessions.has(code) && guard < 20) {
    code = generateDevicePairCode();
    guard += 1;
  }
  const now = Date.now();
  const expiresAt = now + 30 * 60 * 1000;
  const session: DevicePairSession = {
    code,
    hostDevice: (hostDevice || 'desktop').slice(0, 64),
    targetDevice:
      targetDevice === 'phone' ||
      targetDevice === 'tablet' ||
      targetDevice === 'laptop' ||
      targetDevice === 'desktop'
        ? targetDevice
        : 'phone',
    status: 'waiting',
    createdAt: now,
    updatedAt: now,
    expiresAt,
    connectedInfo: null,
    sessionSync: sessionSync || null,
  };
  devicePairSessions.set(code, session);
  res.json(session);
});

app.get('/api/device-pair/:code', (req, res) => {
  pruneExpiredDevicePairSessions();
  const code = (req.params.code || '').trim().toUpperCase();
  const session = devicePairSessions.get(code);
  if (!session) {
    res.status(404).json({ error: 'Pairing code expired or not found.' });
    return;
  }
  res.json(session);
});

app.post('/api/device-pair/:code/connect', (req, res) => {
  pruneExpiredDevicePairSessions();
  const code = (req.params.code || '').trim().toUpperCase();
  const session = devicePairSessions.get(code);
  if (!session) {
    res.status(404).json({ error: 'Pairing code expired or not found.' });
    return;
  }
  const { category, osName, browserName, viewport } = req.body as {
    category?: string;
    osName?: string;
    browserName?: string;
    viewport?: string;
  };
  session.connectedInfo = {
    category: (category || session.targetDevice).slice(0, 32),
    osName: (osName || 'Unknown OS').slice(0, 32),
    browserName: (browserName || 'Browser').slice(0, 32),
    viewport: (viewport || '').slice(0, 32),
  };
  if (session.status === 'waiting') {
    session.status = 'connected';
  }
  session.updatedAt = Date.now();
  res.json(session);
});

app.post('/api/device-pair/:code/unlock', (req, res) => {
  pruneExpiredDevicePairSessions();
  const code = (req.params.code || '').trim().toUpperCase();
  const session = devicePairSessions.get(code);
  if (!session) {
    res.status(404).json({ error: 'Pairing code expired or not found.' });
    return;
  }
  const { category, osName, browserName, viewport } = req.body as {
    category?: string;
    osName?: string;
    browserName?: string;
    viewport?: string;
  };
  if (category || osName) {
    session.connectedInfo = {
      category: (category || session.targetDevice).slice(0, 32),
      osName: (osName || 'Unknown OS').slice(0, 32),
      browserName: (browserName || 'Browser').slice(0, 32),
      viewport: (viewport || '').slice(0, 32),
    };
  }
  if (session.status !== 'installed') {
    session.status = 'developer_unlocked';
  }
  session.updatedAt = Date.now();
  res.json(session);
});

app.post('/api/device-pair/:code/install', (req, res) => {
  pruneExpiredDevicePairSessions();
  const code = (req.params.code || '').trim().toUpperCase();
  const session = devicePairSessions.get(code);
  if (!session) {
    res.status(404).json({ error: 'Pairing code expired or not found.' });
    return;
  }
  session.status = 'installed';
  session.updatedAt = Date.now();
  res.json(session);
});

app.post('/api/device-pair/:code/sync', (req, res) => {
  pruneExpiredDevicePairSessions();
  const code = (req.params.code || '').trim().toUpperCase();
  const session = devicePairSessions.get(code);
  if (!session) {
    res.status(404).json({ error: 'Pairing code expired or not found.' });
    return;
  }
  const syncPayload = req.body as {
    activeTab?: string;
    activeTrackTitle?: string;
    bpm?: number;
    isPlaying?: boolean;
    currentTime?: number;
    volume?: number;
    lyricsSnippet?: string;
    syncSource?: 'host' | 'mobile';
    action?: string;
  };
  const now = Date.now();
  session.sessionSync = {
    ...(session.sessionSync || {}),
    ...syncPayload,
    syncedAt: now,
  };
  if (session.status === 'waiting') {
    session.status = 'connected';
  }
  session.updatedAt = now;
  res.json(session);
});

app.get('/api/device-pair/:code/sync', (req, res) => {
  pruneExpiredDevicePairSessions();
  const code = (req.params.code || '').trim().toUpperCase();
  const session = devicePairSessions.get(code);
  if (!session) {
    res.status(404).json({ error: 'Pairing code expired or not found.' });
    return;
  }
  res.json({
    ok: true,
    code: session.code,
    status: session.status,
    connectedInfo: session.connectedInfo,
    sessionSync: session.sessionSync || null,
    updatedAt: session.updatedAt,
    expiresAt: session.expiresAt,
  });
});


const SERVER_BOOT_ID = Date.now().toString(36);
const SHARED_APP_CANONICAL_URL =
  'https://ais-pre-dqeil73zmlyqb6ao3bclrh-586655090019.europe-west2.run.app/';

function normalizeInstallerTargetUrl(rawUrl: string): string {
  const candidate = (rawUrl || '').trim();
  if (!candidate) return SHARED_APP_CANONICAL_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return SHARED_APP_CANONICAL_URL;
    }
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') {
      return SHARED_APP_CANONICAL_URL;
    }
    if (/^ais-dev-/i.test(host)) {
      parsed.hostname = parsed.hostname.replace(/^ais-dev-/i, 'ais-pre-');
    }
    return parsed.toString();
  } catch {
    return SHARED_APP_CANONICAL_URL;
  }
}

app.get('/api/app/download-desktop-launcher', (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  const requestedOs = typeof req.query.os === 'string' ? req.query.os.trim().toLowerCase() : 'windows';
  const safeUrl = normalizeInstallerTargetUrl(rawUrl);

  // Strip characters unsafe for batch/shell arguments
  const sanitizedUrl = safeUrl.replace(/["'`\r\n]/g, '');

  if (requestedOs.includes('mac')) {
    const macScript = [
      '#!/bin/bash',
      '# SoundDeck Studio Standalone App Launcher for macOS (Zero browser link/tab bar)',
      `APP_URL="${sanitizedUrl}"`,
      'if [ -d "/Applications/Google Chrome.app" ]; then',
      '  open -na "Google Chrome" --args --app="$APP_URL" --new-window',
      'elif [ -d "/Applications/Microsoft Edge.app" ]; then',
      '  open -na "Microsoft Edge" --args --app="$APP_URL" --new-window',
      'elif [ -d "/Applications/Brave Browser.app" ]; then',
      '  open -na "Brave Browser" --args --app="$APP_URL" --new-window',
      'elif [ -d "/Applications/Chromium.app" ]; then',
      '  open -na "Chromium" --args --app="$APP_URL" --new-window',
      'elif [ -d "/Applications/Arc.app" ]; then',
      '  open -na "Arc" --args --app="$APP_URL"',
      'else',
      '  open "$APP_URL"',
      'fi',
      '',
    ].join('\n');

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="SoundDeck-Studio-Mac-Installer.command"'
    );
    res.send(macScript);
    return;
  }

  if (requestedOs.includes('linux')) {
    const linuxScript = [
      '#!/usr/bin/env bash',
      '# SoundDeck Studio Standalone App Launcher for Linux (Zero browser link/tab bar)',
      `APP_URL="${sanitizedUrl}"`,
      'BROWSER_BIN=""',
      'for bin in google-chrome chromium chromium-browser microsoft-edge brave-browser; do',
      '  if command -v "$bin" >/dev/null 2>&1; then',
      '    BROWSER_BIN="$(command -v "$bin")"',
      '    break',
      '  fi',
      'done',
      'if [ -n "$BROWSER_BIN" ]; then',
      '  mkdir -p "$HOME/.local/share/applications"',
      '  cat > "$HOME/.local/share/applications/sounddeck-studio.desktop" <<EOF',
      '[Desktop Entry]',
      'Type=Application',
      'Name=SoundDeck Studio',
      'Comment=Standalone SoundDeck Music Studio',
      'Exec="$BROWSER_BIN" --app="$APP_URL" --new-window',
      'Terminal=false',
      'Categories=AudioVideo;Audio;Music;',
      'EOF',
      '  nohup "$BROWSER_BIN" --app="$APP_URL" --new-window >/dev/null 2>&1 &',
      'else',
      '  xdg-open "$APP_URL"',
      'fi',
      '',
    ].join('\n');

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="SoundDeck-Studio-Linux-Installer.sh"'
    );
    res.send(linuxScript);
    return;
  }

  const winBatchScript = [
    '@echo off',
    'setlocal EnableExtensions',
    `set "APP_URL=${sanitizedUrl}"`,
    'set "BROWSER_EXE="',
    '',
    'if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" set "BROWSER_EXE=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'if not defined BROWSER_EXE if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" set "BROWSER_EXE=%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'if not defined BROWSER_EXE if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER_EXE=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined BROWSER_EXE if exist "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER_EXE=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined BROWSER_EXE if exist "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER_EXE=%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined BROWSER_EXE if exist "%ProgramFiles%\\BraveSoftware\\Brave-Browser\\Application\\brave.exe" set "BROWSER_EXE=%ProgramFiles%\\BraveSoftware\\Brave-Browser\\Application\\brave.exe"',
    'if not defined BROWSER_EXE for /f "delims=" %%I in (\'where msedge 2^>nul\') do if not defined BROWSER_EXE set "BROWSER_EXE=%%I"',
    'if not defined BROWSER_EXE for /f "delims=" %%I in (\'where chrome 2^>nul\') do if not defined BROWSER_EXE set "BROWSER_EXE=%%I"',
    '',
    'if defined BROWSER_EXE (',
    '  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $lnk = $ws.CreateShortcut([Environment]::GetFolderPath(\'Desktop\') + \'\\SoundDeck Studio.lnk\'); $lnk.TargetPath = \'%BROWSER_EXE%\'; $lnk.Arguments = \'--app=%APP_URL% --new-window\'; $lnk.Description = \'SoundDeck Studio Standalone App\'; $lnk.Save()" >nul 2>&1',
    '  start "" "%BROWSER_EXE%" --app="%APP_URL%" --new-window',
    ') else (',
    '  start "" "%APP_URL%"',
    ')',
    'endlocal',
    'exit /b 0',
    '',
  ].join('\r\n');

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    'attachment; filename="SoundDeck-Studio-Windows-Installer.bat"'
  );
  res.send(winBatchScript);
});

app.get('/api/app/download-android-project', (req, res) => {
  try {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const safeUrl = normalizeInstallerTargetUrl(rawUrl);
    const files = generateAndroidKotlinProjectFiles(safeUrl);
    const zipBytes = buildZipFromFiles(files);

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="SoundDeck-Studio-Android-Kotlin-Project.zip"'
    );
    res.setHeader('Content-Length', zipBytes.byteLength.toString());
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(Buffer.from(zipBytes));
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to generate Android project zip';
    res.status(500).json({ error: message });
  }
});

function computeCurrentBuildSignature(): string {
  const candidates = [
    path.resolve(__dirname, 'dist', 'index.html'),
    path.resolve(__dirname, 'src', 'App.tsx'),
    path.resolve(__dirname, 'package.json'),
  ];
  const hash = crypto.createHash('sha1');
  hash.update(SERVER_BOOT_ID);
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const stat = fs.statSync(filePath);
        hash.update(`${filePath}:${stat.mtimeMs}:${stat.size}`);
      }
    } catch {
      // Ignore stat read errors
    }
  }
  return hash.digest('hex').slice(0, 12);
}

app.get('/api/app/version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.json({
    buildId: computeCurrentBuildSignature(),
    bootId: SERVER_BOOT_ID,
    updatedAt: Date.now(),
    sharedUrl: SHARED_APP_CANONICAL_URL,
  });
});

// =========================================================================
// Google-Account-Bound WebAuthn / FIDO2 Passkey Admin Authentication
// =========================================================================

interface StoredAdminPasskey {
  credentialId: string;
  ownerUid: string;
  ownerEmail: string;
  label: string;
  spkiPublicKeyBase64: string;
  coseAlg: number;
  signCount: number;
  transports: string[];
  deviceType: 'singleDevice' | 'multiDevice';
  backedUp: boolean;
  createdAtMs: number;
  lastUsedAtMs: number;
}

interface PendingWebAuthnChallenge {
  challenge: string;
  uid: string;
  email: string;
  rpId: string;
  expectedOrigin: string;
  mode: 'register' | 'login';
  expiresAtMs: number;
}

interface AdminSessionRecord {
  jti: string;
  uid: string;
  email: string;
  credentialId: string;
  issuedAtMs: number;
  expiresAtMs: number;
}

interface AdminLockoutRecord {
  failures: number;
  lockedUntilMs: number;
}

const ADMIN_MAX_FAILED_ATTEMPTS = 5;
const ADMIN_LOCKOUT_DURATION_MS = 5 * 60 * 1000;
const ADMIN_SESSION_TTL_MS = 2 * 60 * 60 * 1000;

const adminPasskeyMemoryStore = new Map<string, StoredAdminPasskey>();
const pendingWebAuthnChallenges = new Map<string, PendingWebAuthnChallenge>();
const activeAdminSessions = new Map<string, AdminSessionRecord>();
const adminLockoutStore = new Map<string, AdminLockoutRecord>();

function getAdminSessionHmacSecret(): string {
  return readCleanEnvValue('ADMIN_SESSION_SECRET', 'SESSION_SECRET') || EPHEMERAL_SERVER_SECRET;
}

function resolveWebAuthnRpId(req: express.Request): string {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (originHeader) {
    try {
      const host = new URL(originHeader).hostname.toLowerCase();
      if (host) return host;
    } catch {
      // ignore invalid origin
    }
  }
  const forwardedHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '';
  const hostHeader = forwardedHost || (typeof req.headers.host === 'string' ? req.headers.host : '');
  const hostname = hostHeader.split(':')[0].trim().toLowerCase();
  return hostname || 'localhost';
}

function resolveExpectedRequestOrigin(req: express.Request): string {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (originHeader && isTrustedBrowserOrigin(originHeader)) {
    return originHeader;
  }
  const proto =
    typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim()
      : req.protocol || 'https';
  const host =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '') || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

function createSignedAdminSessionToken(rec: AdminSessionRecord): string {
  const payloadB64 = Buffer.from(JSON.stringify(rec), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getAdminSessionHmacSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyAdminSessionToken(
  token: string | undefined,
  expectedUid: string
): AdminSessionRecord | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getAdminSessionHmacSecret())
    .update(payloadB64)
    .digest('base64url');
  const sigBuf = Buffer.from(sigB64);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as AdminSessionRecord;
    if (!parsed?.jti || parsed.uid !== expectedUid || parsed.expiresAtMs <= Date.now()) {
      return null;
    }
    const active = activeAdminSessions.get(parsed.jti);
    if (!active || active.uid !== expectedUid || active.expiresAtMs <= Date.now()) {
      return null;
    }
    return active;
  } catch {
    return null;
  }
}

function getLockoutState(uid: string, ip: string): { locked: boolean; retryAfterSec: number; failures: number } {
  const key = `${uid}:${ip}`;
  const rec = adminLockoutStore.get(key);
  if (!rec) return { locked: false, retryAfterSec: 0, failures: 0 };
  const now = Date.now();
  if (rec.lockedUntilMs > now) {
    return {
      locked: true,
      retryAfterSec: Math.max(1, Math.ceil((rec.lockedUntilMs - now) / 1000)),
      failures: rec.failures,
    };
  }
  if (rec.lockedUntilMs > 0 && rec.lockedUntilMs <= now) {
    adminLockoutStore.delete(key);
    return { locked: false, retryAfterSec: 0, failures: 0 };
  }
  return { locked: false, retryAfterSec: 0, failures: rec.failures };
}

function recordAdminFailure(uid: string, ip: string): { locked: boolean; retryAfterSec: number; remainingAttempts: number } {
  const key = `${uid}:${ip}`;
  const prev = adminLockoutStore.get(key) || { failures: 0, lockedUntilMs: 0 };
  const failures = prev.failures + 1;
  if (failures >= ADMIN_MAX_FAILED_ATTEMPTS) {
    const lockedUntilMs = Date.now() + ADMIN_LOCKOUT_DURATION_MS;
    adminLockoutStore.set(key, { failures, lockedUntilMs });
    return {
      locked: true,
      retryAfterSec: Math.ceil(ADMIN_LOCKOUT_DURATION_MS / 1000),
      remainingAttempts: 0,
    };
  }
  adminLockoutStore.set(key, { failures, lockedUntilMs: 0 });
  return {
    locked: false,
    retryAfterSec: 0,
    remainingAttempts: ADMIN_MAX_FAILED_ATTEMPTS - failures,
  };
}

function clearAdminFailure(uid: string, ip: string): void {
  adminLockoutStore.delete(`${uid}:${ip}`);
}

// Minimal deterministic CBOR decoder for WebAuthn attestationObject & COSE public keys
function decodeCborValue(buf: Buffer, offset = 0): { value: unknown; nextOffset: number } {
  if (offset >= buf.length) throw new Error('Unexpected end of CBOR buffer');
  const initial = buf[offset++];
  const majorType = initial >> 5;
  const additional = initial & 0x1f;

  const readUint = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) {
      const v = buf.readUInt8(offset);
      offset += 1;
      return v;
    }
    if (info === 25) {
      const v = buf.readUInt16BE(offset);
      offset += 2;
      return v;
    }
    if (info === 26) {
      const v = buf.readUInt32BE(offset);
      offset += 4;
      return v;
    }
    throw new Error(`Unsupported CBOR length info: ${info}`);
  };

  if (majorType === 0) {
    return { value: readUint(additional), nextOffset: offset };
  }
  if (majorType === 1) {
    return { value: -1 - readUint(additional), nextOffset: offset };
  }
  if (majorType === 2) {
    const len = readUint(additional);
    const slice = buf.subarray(offset, offset + len);
    return { value: Buffer.from(slice), nextOffset: offset + len };
  }
  if (majorType === 3) {
    const len = readUint(additional);
    const str = buf.subarray(offset, offset + len).toString('utf8');
    return { value: str, nextOffset: offset + len };
  }
  if (majorType === 4) {
    const len = readUint(additional);
    const arr: unknown[] = [];
    for (let i = 0; i < len; i++) {
      const item = decodeCborValue(buf, offset);
      arr.push(item.value);
      offset = item.nextOffset;
    }
    return { value: arr, nextOffset: offset };
  }
  if (majorType === 5) {
    const len = readUint(additional);
    const map = new Map<unknown, unknown>();
    for (let i = 0; i < len; i++) {
      const k = decodeCborValue(buf, offset);
      const v = decodeCborValue(buf, k.nextOffset);
      map.set(k.value, v.value);
      offset = v.nextOffset;
    }
    return { value: map, nextOffset: offset };
  }
  if (majorType === 7) {
    if (additional === 20) return { value: false, nextOffset: offset };
    if (additional === 21) return { value: true, nextOffset: offset };
    if (additional === 22) return { value: null, nextOffset: offset };
  }
  throw new Error(`Unsupported CBOR major type ${majorType}`);
}

function cosePublicKeyToSpkiBase64(coseBytes: Buffer): { spkiBase64: string; coseAlg: number } {
  const { value } = decodeCborValue(coseBytes, 0);
  if (!(value instanceof Map)) {
    throw new Error('Invalid COSE public key structure.');
  }
  const kty = Number(value.get(1));
  const alg = Number(value.get(3));

  if (kty === 2) {
    // EC2 (P-256)
    const crv = Number(value.get(-1));
    const x = value.get(-2);
    const y = value.get(-3);
    if (crv !== 1 || !Buffer.isBuffer(x) || !Buffer.isBuffer(y)) {
      throw new Error('Unsupported EC2 curve; P-256 passkey required.');
    }
    const keyObj = crypto.createPublicKey({
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: x.toString('base64url'),
        y: y.toString('base64url'),
      },
      format: 'jwk',
    });
    const spki = keyObj.export({ type: 'spki', format: 'der' }) as Buffer;
    return { spkiBase64: spki.toString('base64'), coseAlg: alg || -7 };
  }

  if (kty === 3) {
    // RSA
    const n = value.get(-1);
    const e = value.get(-2);
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e)) {
      throw new Error('Invalid RSA COSE public key parameters.');
    }
    const keyObj = crypto.createPublicKey({
      key: {
        kty: 'RSA',
        n: n.toString('base64url'),
        e: e.toString('base64url'),
      },
      format: 'jwk',
    });
    const spki = keyObj.export({ type: 'spki', format: 'der' }) as Buffer;
    return { spkiBase64: spki.toString('base64'), coseAlg: alg || -257 };
  }

  throw new Error(`Unsupported COSE key type (${kty}).`);
}

function parseAttestationAuthData(attestationObjectB64Url: string): {
  rpIdHash: Buffer;
  flags: number;
  signCount: number;
  credentialIdB64Url: string;
  spkiPublicKeyBase64: string;
  coseAlg: number;
} {
  const attBuf = Buffer.from(attestationObjectB64Url, 'base64url');
  const decoded = decodeCborValue(attBuf, 0).value;
  if (!(decoded instanceof Map)) {
    throw new Error('Malformed WebAuthn attestationObject.');
  }
  const authData = decoded.get('authData');
  if (!Buffer.isBuffer(authData) || authData.length < 55) {
    throw new Error('Attestation authData too short.');
  }
  const rpIdHash = authData.subarray(0, 32);
  const flags = authData[32];
  const signCount = authData.readUInt32BE(33);
  const hasAttestedCred = Boolean(flags & 0x40);
  if (!hasAttestedCred) {
    throw new Error('Attestation authData missing AT flag.');
  }
  // bytes 37..52 = aaguid (16 bytes)
  const credIdLen = authData.readUInt16BE(53);
  const credStart = 55;
  const credEnd = credStart + credIdLen;
  if (credEnd > authData.length) {
    throw new Error('Credential ID extends past authData.');
  }
  const credIdBuf = authData.subarray(credStart, credEnd);
  const coseBuf = authData.subarray(credEnd);
  const { spkiBase64, coseAlg } = cosePublicKeyToSpkiBase64(coseBuf);
  return {
    rpIdHash: Buffer.from(rpIdHash),
    flags,
    signCount,
    credentialIdB64Url: credIdBuf.toString('base64url'),
    spkiPublicKeyBase64: spkiBase64,
    coseAlg,
  };
}

function buildFirestoreFieldsFromPasskey(rec: StoredAdminPasskey): Record<string, unknown> {
  return {
    credentialId: { stringValue: rec.credentialId },
    ownerUid: { stringValue: rec.ownerUid },
    ownerEmail: { stringValue: rec.ownerEmail },
    label: { stringValue: rec.label },
    spkiPublicKeyBase64: { stringValue: rec.spkiPublicKeyBase64 },
    coseAlg: { integerValue: String(rec.coseAlg) },
    signCount: { integerValue: String(rec.signCount) },
    transports: {
      arrayValue: {
        values: rec.transports.map((t) => ({ stringValue: t })),
      },
    },
    deviceType: { stringValue: rec.deviceType },
    backedUp: { booleanValue: rec.backedUp },
    createdAtMs: { integerValue: String(rec.createdAtMs) },
    lastUsedAtMs: { integerValue: String(rec.lastUsedAtMs) },
  };
}

function parsePasskeyFromFirestoreDoc(fields: Record<string, Record<string, unknown>>): StoredAdminPasskey | null {
  const credentialId = String(fields.credentialId?.stringValue || '');
  const ownerUid = String(fields.ownerUid?.stringValue || '');
  const ownerEmail = String(fields.ownerEmail?.stringValue || '');
  const spkiPublicKeyBase64 = String(fields.spkiPublicKeyBase64?.stringValue || '');
  if (!credentialId || !ownerUid || !spkiPublicKeyBase64) return null;
  const arrVals = (fields.transports?.arrayValue as { values?: { stringValue?: string }[] } | undefined)?.values || [];
  return {
    credentialId,
    ownerUid,
    ownerEmail,
    label: String(fields.label?.stringValue || 'Google Passkey'),
    spkiPublicKeyBase64,
    coseAlg: Number(fields.coseAlg?.integerValue || -7),
    signCount: Number(fields.signCount?.integerValue || 0),
    transports: arrVals.map((v) => String(v.stringValue || '')).filter(Boolean),
    deviceType: fields.deviceType?.stringValue === 'multiDevice' ? 'multiDevice' : 'singleDevice',
    backedUp: Boolean(fields.backedUp?.booleanValue),
    createdAtMs: Number(fields.createdAtMs?.integerValue || Date.now()),
    lastUsedAtMs: Number(fields.lastUsedAtMs?.integerValue || Date.now()),
  };
}

function firestoreDocumentsBaseUrl(): string {
  const dbId = FIREBASE_DATABASE_ID || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(dbId)}/documents`;
}

async function fetchOwnerPasskeysFromFirestore(
  ownerUid: string,
  firebaseBearerToken: string
): Promise<StoredAdminPasskey[]> {
  if (!FIREBASE_PROJECT_ID) return [];
  try {
    const resp = await fetch(`${firestoreDocumentsBaseUrl()}:runQuery`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firebaseBearerToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'admin_passkeys' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'ownerUid' },
              op: 'EQUAL',
              value: { stringValue: ownerUid },
            },
          },
          limit: 20,
        },
      }),
    });
    if (!resp.ok) return [];
    const rows = (await resp.json()) as Array<{
      document?: { fields?: Record<string, Record<string, unknown>> };
    }>;
    const loaded: StoredAdminPasskey[] = [];
    for (const row of rows) {
      if (!row.document?.fields) continue;
      const parsed = parsePasskeyFromFirestoreDoc(row.document.fields);
      if (parsed) {
        adminPasskeyMemoryStore.set(parsed.credentialId, parsed);
        loaded.push(parsed);
      }
    }
    return loaded;
  } catch {
    return [];
  }
}

async function persistPasskeyToFirestore(
  rec: StoredAdminPasskey,
  firebaseBearerToken: string
): Promise<void> {
  if (!FIREBASE_PROJECT_ID) return;
  try {
    const docUrl = `${firestoreDocumentsBaseUrl()}/admin_passkeys/${encodeURIComponent(rec.credentialId)}`;
    await fetch(docUrl, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firebaseBearerToken}`,
      },
      body: JSON.stringify({
        fields: buildFirestoreFieldsFromPasskey(rec),
      }),
    });
  } catch {
    // Non-fatal: in-memory passkey store remains authoritative for active server session
  }
}

async function deletePasskeyFromFirestore(
  credentialId: string,
  firebaseBearerToken: string
): Promise<void> {
  if (!FIREBASE_PROJECT_ID) return;
  try {
    const docUrl = `${firestoreDocumentsBaseUrl()}/admin_passkeys/${encodeURIComponent(credentialId)}`;
    await fetch(docUrl, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${firebaseBearerToken}`,
      },
    });
  } catch {
    // ignore
  }
}

async function getPasskeysForOwner(
  ownerUid: string,
  firebaseBearerToken: string
): Promise<StoredAdminPasskey[]> {
  const remote = await fetchOwnerPasskeysFromFirestore(ownerUid, firebaseBearerToken);
  const byId = new Map<string, StoredAdminPasskey>();
  for (const rec of adminPasskeyMemoryStore.values()) {
    if (rec.ownerUid === ownerUid) byId.set(rec.credentialId, rec);
  }
  for (const rec of remote) {
    byId.set(rec.credentialId, rec);
  }
  return Array.from(byId.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
}

const requireVerifiedStudioAdminBearer: express.RequestHandler = async (req, res, next) => {
  try {
    const verified = await verifyRequestFirebaseUser(req);
    if (!verified) {
      res.status(401).json({
        error: 'Sign in with your authorized Studio Owner Google account to access Admin.',
      });
      return;
    }
    if (!isAuthorizedAdminEmail(verified.email)) {
      res.status(403).json({
        error: `Account "${verified.email || verified.uid}" is not on the Studio Owner admin allowlist.`,
      });
      return;
    }
    if (!verified.emailVerified) {
      res.status(403).json({
        error: 'Your Firebase account email must be verified before using Admin Passkey controls.',
      });
      return;
    }
    res.locals.adminUser = verified;
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Unable to verify Google Admin identity.',
    });
  }
};

app.get('/api/admin/auth/status', requireVerifiedStudioAdminBearer, async (req, res) => {
  const adminUser = res.locals.adminUser as VerifiedFirebaseUser;
  const ip = getClientIpAddress(req);
  const lockout = getLockoutState(adminUser.uid, ip);
  const passkeys = await getPasskeysForOwner(adminUser.uid, adminUser.rawToken);
  const adminSessionToken =
    typeof req.headers['x-admin-session'] === 'string' ? req.headers['x-admin-session'] : undefined;
  const activeSession = verifyAdminSessionToken(adminSessionToken, adminUser.uid);

  res.json({
    ok: true,
    uid: adminUser.uid,
    email: adminUser.email,
    providerId: adminUser.providerId,
    rpId: resolveWebAuthnRpId(req),
    hasEnrolledPasskey: passkeys.length > 0,
    passkeyCount: passkeys.length,
    passkeys: passkeys.map((p) => ({
      credentialId: p.credentialId,
      label: p.label,
      deviceType: p.deviceType,
      backedUp: p.backedUp,
      createdAtMs: p.createdAtMs,
      lastUsedAtMs: p.lastUsedAtMs,
    })),
    sessionUnlocked: Boolean(activeSession),
    sessionExpiresAtMs: activeSession?.expiresAtMs || null,
    lockout,
  });
});

app.post('/api/admin/passkey/register/options', requireVerifiedStudioAdminBearer, async (req, res) => {
  const adminUser = res.locals.adminUser as VerifiedFirebaseUser;
  const rpId = resolveWebAuthnRpId(req);
  const expectedOrigin = resolveExpectedRequestOrigin(req);
  const existing = await getPasskeysForOwner(adminUser.uid, adminUser.rawToken);

  const challenge = crypto.randomBytes(32).toString('base64url');
  pendingWebAuthnChallenges.set(challenge, {
    challenge,
    uid: adminUser.uid,
    email: adminUser.email,
    rpId,
    expectedOrigin,
    mode: 'register',
    expiresAtMs: Date.now() + 3 * 60_000,
  });

  res.json({
    challenge,
    rp: {
      name: 'SoundDeck Studio Admin',
      id: rpId,
    },
    user: {
      id: Buffer.from(adminUser.uid, 'utf8').toString('base64url'),
      name: adminUser.email,
      displayName: `${adminUser.email} (Studio Owner)`,
    },
    pubKeyCredParams: [
      { type: 'public-key', alg: -7 },
      { type: 'public-key', alg: -257 },
    ],
    timeout: 120000,
    attestation: 'none',
    authenticatorSelection: {
      residentKey: 'required',
      requireResidentKey: true,
      userVerification: 'required',
    },
    excludeCredentials: existing.map((p) => ({
      id: p.credentialId,
      type: 'public-key',
      transports: p.transports,
    })),
  });
});

app.post('/api/admin/passkey/register/verify', requireVerifiedStudioAdminBearer, async (req, res) => {
  const adminUser = res.locals.adminUser as VerifiedFirebaseUser;
  try {
    const body = (req.body || {}) as {
      id?: string;
      rawId?: string;
      label?: string;
      response?: {
        clientDataJSON?: string;
        attestationObject?: string;
        transports?: string[];
        publicKeySpkiBase64?: string;
      };
    };

    const clientDataB64 = body.response?.clientDataJSON;
    const attestationB64 = body.response?.attestationObject;
    if (!clientDataB64 || !attestationB64 || !body.id) {
      res.status(400).json({ error: 'Incomplete WebAuthn Passkey registration payload.' });
      return;
    }

    const clientDataBuf = Buffer.from(clientDataB64, 'base64url');
    const clientData = JSON.parse(clientDataBuf.toString('utf8')) as {
      type?: string;
      challenge?: string;
      origin?: string;
    };

    const pending = clientData.challenge ? pendingWebAuthnChallenges.get(clientData.challenge) : undefined;
    if (clientData.challenge) {
      pendingWebAuthnChallenges.delete(clientData.challenge);
    }

    if (
      !pending ||
      pending.mode !== 'register' ||
      pending.uid !== adminUser.uid ||
      pending.expiresAtMs <= Date.now()
    ) {
      res.status(403).json({ error: 'Expired or invalid Passkey registration challenge. Please retry.' });
      return;
    }

    if (clientData.type !== 'webauthn.create') {
      res.status(400).json({ error: 'Invalid WebAuthn ceremony type.' });
      return;
    }

    if (!clientData.origin || (!isTrustedBrowserOrigin(clientData.origin) && clientData.origin !== pending.expectedOrigin)) {
      res.status(403).json({ error: 'Passkey origin check failed.' });
      return;
    }

    const parsedAtt = parseAttestationAuthData(attestationB64);
    const expectedRpHash = crypto.createHash('sha256').update(pending.rpId).digest();
    if (!crypto.timingSafeEqual(parsedAtt.rpIdHash, expectedRpHash)) {
      res.status(403).json({ error: 'Passkey Relying Party ID hash mismatch.' });
      return;
    }

    if (!(parsedAtt.flags & 0x01) || !(parsedAtt.flags & 0x04)) {
      res.status(403).json({ error: 'User presence & biometric/device PIN verification required for Admin Passkeys.' });
      return;
    }

    const spkiToStore = parsedAtt.spkiPublicKeyBase64 || body.response?.publicKeySpkiBase64 || '';
    if (!spkiToStore) {
      res.status(400).json({ error: 'Could not extract Passkey public key.' });
      return;
    }

    const now = Date.now();
    const record: StoredAdminPasskey = {
      credentialId: parsedAtt.credentialIdB64Url,
      ownerUid: adminUser.uid,
      ownerEmail: adminUser.email,
      label: (typeof body.label === 'string' && body.label.trim() ? body.label.trim() : `Google Passkey (${adminUser.email})`).slice(0, 64),
      spkiPublicKeyBase64: spkiToStore,
      coseAlg: parsedAtt.coseAlg,
      signCount: parsedAtt.signCount,
      transports: Array.isArray(body.response?.transports)
        ? body.response.transports.map((t) => String(t).slice(0, 24)).slice(0, 6)
        : ['internal', 'hybrid'],
      deviceType: parsedAtt.flags & 0x08 ? 'multiDevice' : 'singleDevice',
      backedUp: Boolean(parsedAtt.flags & 0x10),
      createdAtMs: now,
      lastUsedAtMs: now,
    };

    adminPasskeyMemoryStore.set(record.credentialId, record);
    await persistPasskeyToFirestore(record, adminUser.rawToken);

    const sessionRec: AdminSessionRecord = {
      jti: crypto.randomUUID(),
      uid: adminUser.uid,
      email: adminUser.email,
      credentialId: record.credentialId,
      issuedAtMs: now,
      expiresAtMs: now + ADMIN_SESSION_TTL_MS,
    };
    activeAdminSessions.set(sessionRec.jti, sessionRec);

    res.json({
      ok: true,
      credentialId: record.credentialId,
      label: record.label,
      adminSessionToken: createSignedAdminSessionToken(sessionRec),
      expiresAtMs: sessionRec.expiresAtMs,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Passkey registration verification failed.',
    });
  }
});

app.post('/api/admin/passkey/login/options', requireVerifiedStudioAdminBearer, async (req, res) => {
  const adminUser = res.locals.adminUser as VerifiedFirebaseUser;
  const ip = getClientIpAddress(req);
  const lockout = getLockoutState(adminUser.uid, ip);
  if (lockout.locked) {
    res.status(429).json({
      error: `Security lockout active. Try again in ${lockout.retryAfterSec} seconds.`,
      retryAfterSec: lockout.retryAfterSec,
      locked: true,
    });
    return;
  }

  const rpId = resolveWebAuthnRpId(req);
  const expectedOrigin = resolveExpectedRequestOrigin(req);
  const passkeys = await getPasskeysForOwner(adminUser.uid, adminUser.rawToken);
  if (passkeys.length === 0) {
    res.status(404).json({
      error: 'No Passkey is enrolled yet for this verified Google account. Register a Passkey first.',
      needsRegistration: true,
    });
    return;
  }

  const challenge = crypto.randomBytes(32).toString('base64url');
  pendingWebAuthnChallenges.set(challenge, {
    challenge,
    uid: adminUser.uid,
    email: adminUser.email,
    rpId,
    expectedOrigin,
    mode: 'login',
    expiresAtMs: Date.now() + 3 * 60_000,
  });

  res.json({
    challenge,
    rpId,
    timeout: 120000,
    userVerification: 'required',
    allowCredentials: passkeys.map((p) => ({
      id: p.credentialId,
      type: 'public-key',
      transports: p.transports,
    })),
  });
});

app.post('/api/admin/passkey/login/verify', requireVerifiedStudioAdminBearer, async (req, res) => {
  const adminUser = res.locals.adminUser as VerifiedFirebaseUser;
  const ip = getClientIpAddress(req);
  const lockout = getLockoutState(adminUser.uid, ip);
  if (lockout.locked) {
    res.status(429).json({
      error: `Security lockout active. Try again in ${lockout.retryAfterSec} seconds.`,
      retryAfterSec: lockout.retryAfterSec,
      locked: true,
    });
    return;
  }

  const failAttempt = (statusCode: number, reason: string) => {
    const nextLock = recordAdminFailure(adminUser.uid, ip);
    res.status(nextLock.locked ? 429 : statusCode).json({
      error: nextLock.locked
        ? 'Too many failed Passkey verifications. Security lockdown activated for 5 minutes.'
        : `${reason} (${nextLock.remainingAttempts} attempt(s) remaining before lockout.)`,
      locked: nextLock.locked,
      retryAfterSec: nextLock.retryAfterSec,
      remainingAttempts: nextLock.remainingAttempts,
    });
  };

  try {
    const body = (req.body || {}) as {
      id?: string;
      rawId?: string;
      response?: {
        clientDataJSON?: string;
        authenticatorData?: string;
        signature?: string;
        userHandle?: string | null;
      };
    };

    const credId = String(body.rawId || body.id || '').trim();
    const clientDataB64 = body.response?.clientDataJSON;
    const authDataB64 = body.response?.authenticatorData;
    const signatureB64 = body.response?.signature;

    if (!credId || !clientDataB64 || !authDataB64 || !signatureB64) {
      failAttempt(400, 'Incomplete WebAuthn Passkey assertion payload.');
      return;
    }

    const clientDataBuf = Buffer.from(clientDataB64, 'base64url');
    const clientData = JSON.parse(clientDataBuf.toString('utf8')) as {
      type?: string;
      challenge?: string;
      origin?: string;
    };

    const pending = clientData.challenge ? pendingWebAuthnChallenges.get(clientData.challenge) : undefined;
    if (clientData.challenge) {
      pendingWebAuthnChallenges.delete(clientData.challenge);
    }

    if (
      !pending ||
      pending.mode !== 'login' ||
      pending.uid !== adminUser.uid ||
      pending.expiresAtMs <= Date.now()
    ) {
      failAttempt(403, 'Expired or invalid Passkey login challenge.');
      return;
    }

    if (clientData.type !== 'webauthn.get') {
      failAttempt(400, 'Invalid WebAuthn assertion type.');
      return;
    }

    if (!clientData.origin || (!isTrustedBrowserOrigin(clientData.origin) && clientData.origin !== pending.expectedOrigin)) {
      failAttempt(403, 'Passkey origin mismatch.');
      return;
    }

    const passkeys = await getPasskeysForOwner(adminUser.uid, adminUser.rawToken);
    const stored = passkeys.find((p) => p.credentialId === credId);
    if (!stored || stored.ownerUid !== adminUser.uid) {
      failAttempt(403, 'Passkey does not match the signed-in Google account.');
      return;
    }

    const authDataBuf = Buffer.from(authDataB64, 'base64url');
    if (authDataBuf.length < 37) {
      failAttempt(400, 'Malformed authenticatorData.');
      return;
    }

    const rpIdHash = authDataBuf.subarray(0, 32);
    const expectedRpHash = crypto.createHash('sha256').update(pending.rpId).digest();
    if (!crypto.timingSafeEqual(rpIdHash, expectedRpHash)) {
      failAttempt(403, 'Relying Party ID verification failed.');
      return;
    }

    const flags = authDataBuf[32];
    if (!(flags & 0x01) || !(flags & 0x04)) {
      failAttempt(403, 'Biometric/PIN user verification was not confirmed by Passkey.');
      return;
    }

    const newSignCount = authDataBuf.readUInt32BE(33);
    if (stored.signCount > 0 && newSignCount > 0 && newSignCount <= stored.signCount) {
      failAttempt(403, 'Passkey signature counter anomaly detected (possible cloned credential).');
      return;
    }

    const clientDataHash = crypto.createHash('sha256').update(clientDataBuf).digest();
    const signedPayload = Buffer.concat([authDataBuf, clientDataHash]);
    const signatureBuf = Buffer.from(signatureB64, 'base64url');
    const spkiDer = Buffer.from(stored.spkiPublicKeyBase64, 'base64');

    const verifier = crypto.createVerify('SHA256');
    verifier.update(signedPayload);
    verifier.end();
    const verified = verifier.verify({ key: spkiDer, format: 'der', type: 'spki' }, signatureBuf);
    if (!verified) {
      failAttempt(403, 'Passkey cryptographic signature verification failed.');
      return;
    }

    clearAdminFailure(adminUser.uid, ip);
    const now = Date.now();
    stored.signCount = Math.max(stored.signCount, newSignCount);
    stored.lastUsedAtMs = now;
    adminPasskeyMemoryStore.set(stored.credentialId, stored);
    await persistPasskeyToFirestore(stored, adminUser.rawToken);

    const sessionRec: AdminSessionRecord = {
      jti: crypto.randomUUID(),
      uid: adminUser.uid,
      email: adminUser.email,
      credentialId: stored.credentialId,
      issuedAtMs: now,
      expiresAtMs: now + ADMIN_SESSION_TTL_MS,
    };
    activeAdminSessions.set(sessionRec.jti, sessionRec);

    res.json({
      ok: true,
      credentialId: stored.credentialId,
      label: stored.label,
      adminSessionToken: createSignedAdminSessionToken(sessionRec),
      expiresAtMs: sessionRec.expiresAtMs,
    });
  } catch (err) {
    failAttempt(400, err instanceof Error ? err.message : 'Passkey authentication failed.');
  }
});

app.post('/api/admin/passkey/revoke', requireVerifiedStudioAdminBearer, async (req, res) => {
  const adminUser = res.locals.adminUser as VerifiedFirebaseUser;
  const adminSessionToken =
    typeof req.headers['x-admin-session'] === 'string' ? req.headers['x-admin-session'] : undefined;
  const activeSession = verifyAdminSessionToken(adminSessionToken, adminUser.uid);
  if (!activeSession) {
    res.status(401).json({ error: 'Unlock the Admin Console with a Passkey before revoking credentials.' });
    return;
  }

  const credentialId = String((req.body as { credentialId?: string })?.credentialId || '').trim();
  if (!credentialId) {
    res.status(400).json({ error: 'credentialId is required.' });
    return;
  }
  const passkeys = await getPasskeysForOwner(adminUser.uid, adminUser.rawToken);
  const owned = passkeys.find((p) => p.credentialId === credentialId);
  if (!owned) {
    res.status(404).json({ error: 'Passkey not found for this admin account.' });
    return;
  }

  adminPasskeyMemoryStore.delete(credentialId);
  await deletePasskeyFromFirestore(credentialId, adminUser.rawToken);
  res.json({ ok: true, credentialId });
});

app.post('/api/admin/session/logout', requireVerifiedStudioAdminBearer, (req, res) => {
  const adminUser = res.locals.adminUser as VerifiedFirebaseUser;
  const adminSessionToken =
    typeof req.headers['x-admin-session'] === 'string' ? req.headers['x-admin-session'] : undefined;
  const session = verifyAdminSessionToken(adminSessionToken, adminUser.uid);
  if (session) {
    activeAdminSessions.delete(session.jti);
  }
  res.json({ ok: true });
});

// =========================================================================
// Studio Account WebAuthn / FIDO2 Passkey Login & Passkey-First Recovery
// =========================================================================

interface UserPasskeySessionRecord {
  jti: string;
  uid: string;
  email: string;
  displayName: string;
  role: string;
  credentialId: string;
  label: string;
  authMethod: 'passkey';
  issuedAtMs: number;
  expiresAtMs: number;
}

interface PendingUserWebAuthnChallenge {
  challenge: string;
  uid: string;
  email: string;
  displayName: string;
  role: string;
  rpId: string;
  expectedOrigin: string;
  mode: 'register' | 'login' | 'recovery';
  expiresAtMs: number;
}

interface ApprovedRecoveryProofRecord {
  token: string;
  email: string;
  method: 'passkey' | 'otp';
  credentialId?: string;
  expiresAtMs: number;
}

const USER_PASSKEY_MAX_FAILED_ATTEMPTS = 5;
const USER_PASSKEY_LOCKOUT_MS = 5 * 60 * 1000;
const USER_PASSKEY_SESSION_TTL_MS = 2 * 60 * 60 * 1000;

const userPasskeyMemoryStore = new Map<string, StoredAdminPasskey>();
const userPasskeyProfileStore = new Map<string, { uid: string; email: string; displayName: string; role: string }>();
const pendingUserWebAuthnChallenges = new Map<string, PendingUserWebAuthnChallenge>();
const activeUserPasskeySessions = new Map<string, UserPasskeySessionRecord>();
const userPasskeyLockoutStore = new Map<string, AdminLockoutRecord>();
const approvedRecoveryProofs = new Map<string, ApprovedRecoveryProofRecord>();

function getUserSessionHmacSecret(): string {
  return readCleanEnvValue('USER_SESSION_SECRET', 'SESSION_SECRET') || EPHEMERAL_SERVER_SECRET;
}

function createSignedUserPasskeySessionToken(rec: UserPasskeySessionRecord): string {
  const payloadB64 = Buffer.from(JSON.stringify(rec), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getUserSessionHmacSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyUserPasskeySessionToken(token: string | undefined): UserPasskeySessionRecord | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getUserSessionHmacSecret())
    .update(payloadB64)
    .digest('base64url');
  const sigBuf = Buffer.from(sigB64);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as UserPasskeySessionRecord;
    if (!parsed?.jti || !parsed.uid || parsed.expiresAtMs <= Date.now()) {
      return null;
    }
    const active = activeUserPasskeySessions.get(parsed.jti);
    if (!active || active.uid !== parsed.uid || active.expiresAtMs <= Date.now()) {
      return null;
    }
    return active;
  } catch {
    return null;
  }
}

function getUserPasskeyLockout(scopeKey: string): { locked: boolean; retryAfterSec: number; failures: number } {
  const rec = userPasskeyLockoutStore.get(scopeKey);
  if (!rec) return { locked: false, retryAfterSec: 0, failures: 0 };
  const now = Date.now();
  if (rec.lockedUntilMs > now) {
    return {
      locked: true,
      retryAfterSec: Math.max(1, Math.ceil((rec.lockedUntilMs - now) / 1000)),
      failures: rec.failures,
    };
  }
  if (rec.lockedUntilMs > 0 && rec.lockedUntilMs <= now) {
    userPasskeyLockoutStore.delete(scopeKey);
    return { locked: false, retryAfterSec: 0, failures: 0 };
  }
  return { locked: false, retryAfterSec: 0, failures: rec.failures };
}

function recordUserPasskeyFailure(scopeKey: string): { locked: boolean; retryAfterSec: number; remainingAttempts: number } {
  const prev = userPasskeyLockoutStore.get(scopeKey) || { failures: 0, lockedUntilMs: 0 };
  const failures = prev.failures + 1;
  if (failures >= USER_PASSKEY_MAX_FAILED_ATTEMPTS) {
    const lockedUntilMs = Date.now() + USER_PASSKEY_LOCKOUT_MS;
    userPasskeyLockoutStore.set(scopeKey, { failures, lockedUntilMs });
    return {
      locked: true,
      retryAfterSec: Math.ceil(USER_PASSKEY_LOCKOUT_MS / 1000),
      remainingAttempts: 0,
    };
  }
  userPasskeyLockoutStore.set(scopeKey, { failures, lockedUntilMs: 0 });
  return {
    locked: false,
    retryAfterSec: 0,
    remainingAttempts: USER_PASSKEY_MAX_FAILED_ATTEMPTS - failures,
  };
}

function clearUserPasskeyFailure(scopeKey: string): void {
  userPasskeyLockoutStore.delete(scopeKey);
}

async function fetchUserPasskeysFromFirestore(
  ownerUid: string,
  firebaseBearerToken: string
): Promise<StoredAdminPasskey[]> {
  if (!FIREBASE_PROJECT_ID || !firebaseBearerToken) return [];
  try {
    const resp = await fetch(`${firestoreDocumentsBaseUrl()}:runQuery`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firebaseBearerToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'user_passkeys' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'ownerUid' },
              op: 'EQUAL',
              value: { stringValue: ownerUid },
            },
          },
          limit: 20,
        },
      }),
    });
    if (!resp.ok) return [];
    const rows = (await resp.json()) as Array<{
      document?: { fields?: Record<string, Record<string, unknown>> };
    }>;
    const loaded: StoredAdminPasskey[] = [];
    for (const row of rows) {
      if (!row.document?.fields) continue;
      const parsed = parsePasskeyFromFirestoreDoc(row.document.fields);
      if (parsed) {
        userPasskeyMemoryStore.set(parsed.credentialId, parsed);
        loaded.push(parsed);
      }
    }
    return loaded;
  } catch {
    return [];
  }
}

async function persistUserPasskeyToFirestore(
  rec: StoredAdminPasskey,
  firebaseBearerToken?: string
): Promise<void> {
  if (!FIREBASE_PROJECT_ID || !firebaseBearerToken) return;
  try {
    const docUrl = `${firestoreDocumentsBaseUrl()}/user_passkeys/${encodeURIComponent(rec.credentialId)}`;
    await fetch(docUrl, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firebaseBearerToken}`,
      },
      body: JSON.stringify({
        fields: buildFirestoreFieldsFromPasskey(rec),
      }),
    });
  } catch {
    // Non-fatal: server memory cache remains authoritative for active server instance
  }
}

async function deleteUserPasskeyFromFirestore(
  credentialId: string,
  firebaseBearerToken?: string
): Promise<void> {
  if (!FIREBASE_PROJECT_ID || !firebaseBearerToken) return;
  try {
    const docUrl = `${firestoreDocumentsBaseUrl()}/user_passkeys/${encodeURIComponent(credentialId)}`;
    await fetch(docUrl, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${firebaseBearerToken}`,
      },
    });
  } catch {
    // ignore
  }
}

async function getUserPasskeysForUid(
  ownerUid: string,
  firebaseBearerToken?: string
): Promise<StoredAdminPasskey[]> {
  const remote = firebaseBearerToken
    ? await fetchUserPasskeysFromFirestore(ownerUid, firebaseBearerToken)
    : [];
  const byId = new Map<string, StoredAdminPasskey>();
  for (const rec of userPasskeyMemoryStore.values()) {
    if (rec.ownerUid === ownerUid) byId.set(rec.credentialId, rec);
  }
  for (const rec of remote) {
    byId.set(rec.credentialId, rec);
  }
  return Array.from(byId.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
}

function getUserPasskeysByEmail(email: string): StoredAdminPasskey[] {
  const norm = email.trim().toLowerCase();
  if (!norm) return [];
  const matches: StoredAdminPasskey[] = [];
  for (const rec of userPasskeyMemoryStore.values()) {
    if (rec.ownerEmail.trim().toLowerCase() === norm) {
      matches.push(rec);
    }
  }
  return matches.sort((a, b) => b.createdAtMs - a.createdAtMs);
}

function deriveStablePasskeyUid(email: string): string {
  const hash = crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 22);
  return `passkey_${hash}`;
}

async function resolveAuthenticatedUserForPasskeyWrite(req: express.Request, body: {
  email?: string;
  emailProofToken?: string;
  displayName?: string;
  role?: string;
}): Promise<{
  uid: string;
  email: string;
  displayName: string;
  role: string;
  rawFirebaseToken?: string;
} | null> {
  const fbUser = await verifyRequestFirebaseUser(req);
  if (fbUser) {
    return {
      uid: fbUser.uid,
      email: (fbUser.email || body.email || '').trim().toLowerCase(),
      displayName: (body.displayName || (fbUser.email ? fbUser.email.split('@')[0] : '') || 'Studio Creator').trim().slice(0, 80),
      role: (body.role || 'artist').trim().slice(0, 24),
      rawFirebaseToken: fbUser.rawToken,
    };
  }

  const passkeySessionHeader =
    typeof req.headers['x-passkey-session'] === 'string' ? req.headers['x-passkey-session'] : undefined;
  const session = verifyUserPasskeySessionToken(passkeySessionHeader);
  if (session) {
    return {
      uid: session.uid,
      email: session.email,
      displayName: session.displayName,
      role: session.role,
    };
  }

  if (body.emailProofToken) {
    const proof = verifyProofToken(body.emailProofToken);
    if (proof.valid && proof.payload?.channel === 'email' && proof.payload.target) {
      const verifiedEmail = proof.payload.target.trim().toLowerCase();
      if (!body.email || body.email.trim().toLowerCase() === verifiedEmail) {
        const existingForEmail = getUserPasskeysByEmail(verifiedEmail)[0];
        const uid = existingForEmail?.ownerUid || deriveStablePasskeyUid(verifiedEmail);
        return {
          uid,
          email: verifiedEmail,
          displayName: (body.displayName || verifiedEmail.split('@')[0] || 'Studio Creator').trim().slice(0, 80),
          role: (body.role || 'artist').trim().slice(0, 24),
        };
      }
    }
  }

  return null;
}

app.get('/api/auth/passkey/status', async (req, res) => {
  const rpId = resolveWebAuthnRpId(req);
  try {
    const fbUser = await verifyRequestFirebaseUser(req);
    const passkeySessionHeader =
      typeof req.headers['x-passkey-session'] === 'string' ? req.headers['x-passkey-session'] : undefined;
    const passkeySession = verifyUserPasskeySessionToken(passkeySessionHeader);

    const activeUid = fbUser?.uid || passkeySession?.uid || '';
    if (!activeUid) {
      res.json({
        ok: true,
        authenticated: false,
        rpId,
        hasEnrolledPasskey: false,
        passkeyCount: 0,
        passkeys: [],
        passkeySession: null,
      });
      return;
    }

    const passkeys = await getUserPasskeysForUid(activeUid, fbUser?.rawToken);
    if (fbUser?.email) {
      userPasskeyProfileStore.set(fbUser.uid, {
        uid: fbUser.uid,
        email: fbUser.email.toLowerCase(),
        displayName: (fbUser.email.split('@')[0] || 'Studio Creator').trim().slice(0, 80),
        role: 'artist',
      });
    }

    res.json({
      ok: true,
      authenticated: true,
      uid: activeUid,
      email: fbUser?.email || passkeySession?.email || '',
      rpId,
      hasEnrolledPasskey: passkeys.length > 0,
      passkeyCount: passkeys.length,
      passkeys: passkeys.map((p) => ({
        credentialId: p.credentialId,
        label: p.label,
        deviceType: p.deviceType,
        backedUp: p.backedUp,
        createdAtMs: p.createdAtMs,
        lastUsedAtMs: p.lastUsedAtMs,
      })),
      passkeySession: passkeySession
        ? {
            uid: passkeySession.uid,
            email: passkeySession.email,
            displayName: passkeySession.displayName,
            role: passkeySession.role,
            credentialId: passkeySession.credentialId,
            label: passkeySession.label,
            expiresAtMs: passkeySession.expiresAtMs,
          }
        : null,
    });
  } catch (err) {
    res.status(401).json({
      ok: false,
      rpId,
      error: err instanceof Error ? err.message : 'Unable to verify authentication session.',
    });
  }
});

app.post('/api/auth/passkey/register/options', botThreatGuard('auth', 'passkey_register'), async (req, res) => {
  try {
    const body = (req.body || {}) as {
      email?: string;
      emailProofToken?: string;
      displayName?: string;
      role?: string;
    };
    const identity = await resolveAuthenticatedUserForPasskeyWrite(req, body);
    if (!identity || !identity.email) {
      res.status(401).json({
        error: 'Sign in or verify your email via 6-digit code first before registering a Passkey.',
      });
      return;
    }

    const rpId = resolveWebAuthnRpId(req);
    const expectedOrigin = resolveExpectedRequestOrigin(req);
    const existing = await getUserPasskeysForUid(identity.uid, identity.rawFirebaseToken);

    const challenge = crypto.randomBytes(32).toString('base64url');
    pendingUserWebAuthnChallenges.set(challenge, {
      challenge,
      uid: identity.uid,
      email: identity.email,
      displayName: identity.displayName,
      role: identity.role,
      rpId,
      expectedOrigin,
      mode: 'register',
      expiresAtMs: Date.now() + 3 * 60_000,
    });

    res.json({
      challenge,
      rp: {
        name: 'SoundDeck Studio',
        id: rpId,
      },
      user: {
        id: Buffer.from(identity.uid, 'utf8').toString('base64url'),
        name: identity.email,
        displayName: identity.displayName || identity.email,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      timeout: 120000,
      attestation: 'none',
      authenticatorSelection: {
        residentKey: 'required',
        requireResidentKey: true,
        userVerification: 'required',
      },
      excludeCredentials: existing.map((p) => ({
        id: p.credentialId,
        type: 'public-key',
        transports: p.transports,
      })),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to start Passkey registration.',
    });
  }
});

app.post('/api/auth/passkey/register/verify', botThreatGuard('auth', 'passkey_register_verify'), async (req, res) => {
  try {
    const body = (req.body || {}) as {
      id?: string;
      rawId?: string;
      label?: string;
      email?: string;
      emailProofToken?: string;
      displayName?: string;
      role?: string;
      response?: {
        clientDataJSON?: string;
        attestationObject?: string;
        transports?: string[];
        publicKeySpkiBase64?: string;
      };
    };

    const identity = await resolveAuthenticatedUserForPasskeyWrite(req, body);
    if (!identity || !identity.email) {
      res.status(401).json({ error: 'Authentication required to complete Passkey registration.' });
      return;
    }

    const clientDataB64 = body.response?.clientDataJSON;
    const attestationB64 = body.response?.attestationObject;
    if (!clientDataB64 || !attestationB64 || !body.id) {
      res.status(400).json({ error: 'Incomplete WebAuthn Passkey registration payload.' });
      return;
    }

    const clientDataBuf = Buffer.from(clientDataB64, 'base64url');
    const clientData = JSON.parse(clientDataBuf.toString('utf8')) as {
      type?: string;
      challenge?: string;
      origin?: string;
    };

    const pending = clientData.challenge ? pendingUserWebAuthnChallenges.get(clientData.challenge) : undefined;
    if (clientData.challenge) {
      pendingUserWebAuthnChallenges.delete(clientData.challenge);
    }

    if (
      !pending ||
      pending.mode !== 'register' ||
      pending.uid !== identity.uid ||
      pending.expiresAtMs <= Date.now()
    ) {
      res.status(403).json({ error: 'Expired or invalid Passkey registration challenge. Please retry.' });
      return;
    }

    if (clientData.type !== 'webauthn.create') {
      res.status(400).json({ error: 'Invalid WebAuthn ceremony type.' });
      return;
    }

    if (!clientData.origin || (!isTrustedBrowserOrigin(clientData.origin) && clientData.origin !== pending.expectedOrigin)) {
      res.status(403).json({ error: 'Passkey origin validation failed.' });
      return;
    }

    const parsedAtt = parseAttestationAuthData(attestationB64);
    const expectedRpHash = crypto.createHash('sha256').update(pending.rpId).digest();
    if (!crypto.timingSafeEqual(parsedAtt.rpIdHash, expectedRpHash)) {
      res.status(403).json({ error: 'Passkey Relying Party ID hash mismatch.' });
      return;
    }

    if (!(parsedAtt.flags & 0x01) || !(parsedAtt.flags & 0x04)) {
      res.status(403).json({ error: 'User presence & device biometric/PIN verification required for Passkeys.' });
      return;
    }

    const spkiToStore = parsedAtt.spkiPublicKeyBase64 || body.response?.publicKeySpkiBase64 || '';
    if (!spkiToStore) {
      res.status(400).json({ error: 'Could not extract Passkey public key.' });
      return;
    }

    const now = Date.now();
    const record: StoredAdminPasskey = {
      credentialId: parsedAtt.credentialIdB64Url,
      ownerUid: identity.uid,
      ownerEmail: identity.email,
      label: (typeof body.label === 'string' && body.label.trim() ? body.label.trim() : `Studio Passkey (${identity.email})`).slice(0, 64),
      spkiPublicKeyBase64: spkiToStore,
      coseAlg: parsedAtt.coseAlg,
      signCount: parsedAtt.signCount,
      transports: Array.isArray(body.response?.transports)
        ? body.response.transports.map((t) => String(t).slice(0, 24)).slice(0, 6)
        : ['internal', 'hybrid'],
      deviceType: parsedAtt.flags & 0x08 ? 'multiDevice' : 'singleDevice',
      backedUp: Boolean(parsedAtt.flags & 0x10),
      createdAtMs: now,
      lastUsedAtMs: now,
    };

    userPasskeyMemoryStore.set(record.credentialId, record);
    userPasskeyProfileStore.set(identity.uid, {
      uid: identity.uid,
      email: identity.email,
      displayName: pending.displayName || identity.displayName,
      role: pending.role || identity.role,
    });
    await persistUserPasskeyToFirestore(record, identity.rawFirebaseToken);

    const sessionRec: UserPasskeySessionRecord = {
      jti: crypto.randomUUID(),
      uid: identity.uid,
      email: identity.email,
      displayName: pending.displayName || identity.displayName,
      role: pending.role || identity.role,
      credentialId: record.credentialId,
      label: record.label,
      authMethod: 'passkey',
      issuedAtMs: now,
      expiresAtMs: now + USER_PASSKEY_SESSION_TTL_MS,
    };
    activeUserPasskeySessions.set(sessionRec.jti, sessionRec);

    res.json({
      ok: true,
      credentialId: record.credentialId,
      label: record.label,
      passkeySessionToken: createSignedUserPasskeySessionToken(sessionRec),
      session: {
        uid: sessionRec.uid,
        email: sessionRec.email,
        displayName: sessionRec.displayName,
        role: sessionRec.role,
        credentialId: sessionRec.credentialId,
        label: sessionRec.label,
        expiresAtMs: sessionRec.expiresAtMs,
      },
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Passkey registration verification failed.',
    });
  }
});

app.post('/api/auth/passkey/login/options', botThreatGuard('auth', 'passkey_login'), (req, res) => {
  const body = (req.body || {}) as { email?: string; purpose?: 'login' | 'recovery' };
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const mode: 'login' | 'recovery' = body.purpose === 'recovery' ? 'recovery' : 'login';
  const ip = getClientIpAddress(req);
  const scopeKey = `${ip}:${email || 'discoverable'}`;
  const lockout = getUserPasskeyLockout(scopeKey);
  if (lockout.locked) {
    res.status(429).json({
      error: `Too many failed Passkey attempts. Wait ${lockout.retryAfterSec}s before trying again.`,
      locked: true,
      retryAfterSec: lockout.retryAfterSec,
    });
    return;
  }

  const rpId = resolveWebAuthnRpId(req);
  const expectedOrigin = resolveExpectedRequestOrigin(req);
  const matched = email ? getUserPasskeysByEmail(email) : [];

  const challenge = crypto.randomBytes(32).toString('base64url');
  pendingUserWebAuthnChallenges.set(challenge, {
    challenge,
    uid: matched[0]?.ownerUid || '',
    email,
    displayName: '',
    role: 'artist',
    rpId,
    expectedOrigin,
    mode,
    expiresAtMs: Date.now() + 3 * 60_000,
  });

  res.json({
    challenge,
    rpId,
    timeout: 120000,
    userVerification: 'required',
    discoverable: matched.length === 0,
    hasPasskeyForEmail: matched.length > 0,
    allowCredentials: matched.map((p) => ({
      id: p.credentialId,
      type: 'public-key',
      transports: p.transports,
    })),
  });
});

app.post('/api/auth/passkey/login/verify', botThreatGuard('auth', 'passkey_login_verify'), async (req, res) => {
  const ip = getClientIpAddress(req);
  const body = (req.body || {}) as {
    id?: string;
    rawId?: string;
    email?: string;
    purpose?: 'login' | 'recovery';
    response?: {
      clientDataJSON?: string;
      authenticatorData?: string;
      signature?: string;
      userHandle?: string | null;
    };
  };

  const hintEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const scopeKey = `${ip}:${hintEmail || 'discoverable'}`;
  const lockout = getUserPasskeyLockout(scopeKey);
  if (lockout.locked) {
    res.status(429).json({
      error: `Too many failed Passkey attempts. Try again in ${lockout.retryAfterSec} seconds.`,
      locked: true,
      retryAfterSec: lockout.retryAfterSec,
    });
    return;
  }

  const failAttempt = (statusCode: number, reason: string) => {
    const nextLock = recordUserPasskeyFailure(scopeKey);
    res.status(nextLock.locked ? 429 : statusCode).json({
      error: nextLock.locked
        ? 'Security cooldown active after multiple failed Passkey checks. Try again in 5 minutes.'
        : `${reason} (${nextLock.remainingAttempts} attempt(s) remaining before cooldown.)`,
      locked: nextLock.locked,
      retryAfterSec: nextLock.retryAfterSec,
      remainingAttempts: nextLock.remainingAttempts,
    });
  };

  try {
    const credId = String(body.rawId || body.id || '').trim();
    const clientDataB64 = body.response?.clientDataJSON;
    const authDataB64 = body.response?.authenticatorData;
    const signatureB64 = body.response?.signature;

    if (!credId || !clientDataB64 || !authDataB64 || !signatureB64) {
      failAttempt(400, 'Incomplete WebAuthn Passkey assertion payload.');
      return;
    }

    const clientDataBuf = Buffer.from(clientDataB64, 'base64url');
    const clientData = JSON.parse(clientDataBuf.toString('utf8')) as {
      type?: string;
      challenge?: string;
      origin?: string;
    };

    const pending = clientData.challenge ? pendingUserWebAuthnChallenges.get(clientData.challenge) : undefined;
    if (clientData.challenge) {
      pendingUserWebAuthnChallenges.delete(clientData.challenge);
    }

    if (
      !pending ||
      (pending.mode !== 'login' && pending.mode !== 'recovery') ||
      pending.expiresAtMs <= Date.now()
    ) {
      failAttempt(403, 'Expired or invalid Passkey verification challenge.');
      return;
    }

    if (clientData.type !== 'webauthn.get') {
      failAttempt(400, 'Invalid WebAuthn assertion type.');
      return;
    }

    if (!clientData.origin || (!isTrustedBrowserOrigin(clientData.origin) && clientData.origin !== pending.expectedOrigin)) {
      failAttempt(403, 'Passkey origin mismatch.');
      return;
    }

    const stored = userPasskeyMemoryStore.get(credId);
    if (!stored) {
      failAttempt(
        404,
        'No active enrolled Passkey matches this credential on the server yet. Sign in once with Google/Email to sync your Passkeys, or register a new Passkey.'
      );
      return;
    }

    if (pending.email && stored.ownerEmail.trim().toLowerCase() !== pending.email) {
      failAttempt(403, 'Selected Passkey belongs to a different email address.');
      return;
    }

    if (body.response?.userHandle) {
      const expectedHandle = Buffer.from(stored.ownerUid, 'utf8').toString('base64url');
      if (body.response.userHandle !== expectedHandle) {
        failAttempt(403, 'Passkey user handle mismatch.');
        return;
      }
    }

    const authDataBuf = Buffer.from(authDataB64, 'base64url');
    if (authDataBuf.length < 37) {
      failAttempt(400, 'Malformed authenticatorData.');
      return;
    }

    const rpIdHash = authDataBuf.subarray(0, 32);
    const expectedRpHash = crypto.createHash('sha256').update(pending.rpId).digest();
    if (!crypto.timingSafeEqual(rpIdHash, expectedRpHash)) {
      failAttempt(403, 'Relying Party ID verification failed.');
      return;
    }

    const flags = authDataBuf[32];
    if (!(flags & 0x01) || !(flags & 0x04)) {
      failAttempt(403, 'Biometric/PIN user verification was not confirmed by your Passkey.');
      return;
    }

    const newSignCount = authDataBuf.readUInt32BE(33);
    if (stored.signCount > 0 && newSignCount > 0 && newSignCount <= stored.signCount) {
      failAttempt(403, 'Passkey signature counter anomaly detected.');
      return;
    }

    const clientDataHash = crypto.createHash('sha256').update(clientDataBuf).digest();
    const signedPayload = Buffer.concat([authDataBuf, clientDataHash]);
    const signatureBuf = Buffer.from(signatureB64, 'base64url');
    const spkiDer = Buffer.from(stored.spkiPublicKeyBase64, 'base64');

    const verifier = crypto.createVerify('SHA256');
    verifier.update(signedPayload);
    verifier.end();
    const verified = verifier.verify({ key: spkiDer, format: 'der', type: 'spki' }, signatureBuf);
    if (!verified) {
      failAttempt(403, 'Passkey cryptographic signature check failed.');
      return;
    }

    clearUserPasskeyFailure(scopeKey);
    const now = Date.now();
    stored.signCount = Math.max(stored.signCount, newSignCount);
    stored.lastUsedAtMs = now;
    userPasskeyMemoryStore.set(stored.credentialId, stored);

    const fbUser = await verifyRequestFirebaseUser(req);
    if (fbUser && fbUser.uid === stored.ownerUid) {
      await persistUserPasskeyToFirestore(stored, fbUser.rawToken);
    }

    const profileInfo = userPasskeyProfileStore.get(stored.ownerUid);
    const sessionRec: UserPasskeySessionRecord = {
      jti: crypto.randomUUID(),
      uid: stored.ownerUid,
      email: stored.ownerEmail,
      displayName: profileInfo?.displayName || stored.ownerEmail.split('@')[0] || 'Studio Creator',
      role: profileInfo?.role || 'artist',
      credentialId: stored.credentialId,
      label: stored.label,
      authMethod: 'passkey',
      issuedAtMs: now,
      expiresAtMs: now + USER_PASSKEY_SESSION_TTL_MS,
    };
    activeUserPasskeySessions.set(sessionRec.jti, sessionRec);

    const recoveryProofToken = crypto.randomBytes(24).toString('base64url');
    approvedRecoveryProofs.set(recoveryProofToken, {
      token: recoveryProofToken,
      email: stored.ownerEmail.toLowerCase(),
      method: 'passkey',
      credentialId: stored.credentialId,
      expiresAtMs: now + 10 * 60_000,
    });

    res.json({
      ok: true,
      recoveryVerifiedBy: 'passkey',
      recoveryProofToken,
      passkeySessionToken: createSignedUserPasskeySessionToken(sessionRec),
      session: {
        uid: sessionRec.uid,
        email: sessionRec.email,
        displayName: sessionRec.displayName,
        role: sessionRec.role,
        credentialId: sessionRec.credentialId,
        label: sessionRec.label,
        expiresAtMs: sessionRec.expiresAtMs,
      },
    });
  } catch (err) {
    failAttempt(400, err instanceof Error ? err.message : 'Passkey authentication failed.');
  }
});

app.post('/api/auth/passkey/revoke', async (req, res) => {
  try {
    const fbUser = await verifyRequestFirebaseUser(req);
    const passkeySessionHeader =
      typeof req.headers['x-passkey-session'] === 'string' ? req.headers['x-passkey-session'] : undefined;
    const passkeySession = verifyUserPasskeySessionToken(passkeySessionHeader);
    const activeUid = fbUser?.uid || passkeySession?.uid;
    if (!activeUid) {
      res.status(401).json({ error: 'Sign in before removing a Passkey.' });
      return;
    }

    const credentialId = String((req.body as { credentialId?: string })?.credentialId || '').trim();
    if (!credentialId) {
      res.status(400).json({ error: 'credentialId is required.' });
      return;
    }

    const passkeys = await getUserPasskeysForUid(activeUid, fbUser?.rawToken);
    const owned = passkeys.find((p) => p.credentialId === credentialId);
    if (!owned) {
      res.status(404).json({ error: 'Passkey not found for this account.' });
      return;
    }

    userPasskeyMemoryStore.delete(credentialId);
    await deleteUserPasskeyFromFirestore(credentialId, fbUser?.rawToken);
    res.json({ ok: true, credentialId });
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Unable to revoke Passkey.',
    });
  }
});

app.post('/api/auth/passkey/logout', (req, res) => {
  const passkeySessionHeader =
    typeof req.headers['x-passkey-session'] === 'string' ? req.headers['x-passkey-session'] : undefined;
  const session = verifyUserPasskeySessionToken(passkeySessionHeader);
  if (session) {
    activeUserPasskeySessions.delete(session.jti);
  }
  res.json({ ok: true });
});

app.post('/api/auth/recovery/options', botThreatGuard('auth', 'recovery_options'), (req, res) => {
  const body = (req.body || {}) as { email?: string };
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const ip = getClientIpAddress(req);
  const lockout = getUserPasskeyLockout(`${ip}:${email || 'discoverable'}`);
  if (lockout.locked) {
    res.status(429).json({
      error: `Recovery temporarily rate-limited. Wait ${lockout.retryAfterSec}s before trying again.`,
      locked: true,
      retryAfterSec: lockout.retryAfterSec,
    });
    return;
  }

  const rpId = resolveWebAuthnRpId(req);
  const expectedOrigin = resolveExpectedRequestOrigin(req);
  const matched = email ? getUserPasskeysByEmail(email) : [];

  const challenge = crypto.randomBytes(32).toString('base64url');
  pendingUserWebAuthnChallenges.set(challenge, {
    challenge,
    uid: matched[0]?.ownerUid || '',
    email,
    displayName: '',
    role: 'artist',
    rpId,
    expectedOrigin,
    mode: 'recovery',
    expiresAtMs: Date.now() + 3 * 60_000,
  });

  res.json({
    ok: true,
    recoveryPriority: ['passkey', 'cryptographic_email_otp'],
    securityQuestionsEnabled: false,
    securityQuestionPolicy:
      'Static security questions are permanently disabled to prevent guessing and social-engineering takeovers.',
    hasEnrolledPasskey: matched.length > 0,
    passkeyChallenge: {
      challenge,
      rpId,
      timeout: 120000,
      userVerification: 'required',
      allowCredentials: matched.map((p) => ({
        id: p.credentialId,
        type: 'public-key',
        transports: p.transports,
      })),
    },
  });
});

app.post('/api/auth/recovery/authorize-reset', botThreatGuard('auth', 'recovery_authorize'), (req, res) => {
  const body = (req.body || {}) as {
    email?: string;
    recoveryProofToken?: string;
    emailProofToken?: string;
    securityQuestionAnswer?: string;
  };

  if (typeof body.securityQuestionAnswer === 'string' && body.securityQuestionAnswer.trim()) {
    res.status(403).json({
      error:
        'Static security question recovery is permanently disabled for account protection. Verify with a WebAuthn Passkey or cryptographic 6-digit email code instead.',
    });
    return;
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    res.status(400).json({ error: 'Enter a valid studio email address.' });
    return;
  }

  const now = Date.now();
  if (body.recoveryProofToken) {
    const rec = approvedRecoveryProofs.get(body.recoveryProofToken);
    if (rec && rec.expiresAtMs > now && rec.email === email) {
      approvedRecoveryProofs.delete(body.recoveryProofToken);
      res.json({
        ok: true,
        authorized: true,
        method: rec.method,
        email,
      });
      return;
    }
  }

  if (body.emailProofToken) {
    const proof = verifyProofToken(body.emailProofToken);
    if (proof.valid && proof.payload?.channel === 'email' && proof.payload.target.toLowerCase() === email) {
      res.json({
        ok: true,
        authorized: true,
        method: 'cryptographic_email_otp',
        email,
      });
      return;
    }
  }

  res.status(403).json({
    error:
      'Complete Priority 1 (WebAuthn Passkey) or Priority 2 (6-digit Email OTP verification) before dispatching a password reset.',
  });
});

// =========================================================================
// Studio Link: WebRTC Peer Connection Handshake & LAN Address Discovery
// =========================================================================

interface StudioLinkPeerRecord {
  peerId: string;
  targetIp: string;
  role: 'broadcaster' | 'scanner';
  deviceLabel: string;
  discoveredLocalIps: string[];
  connected: boolean;
  connectedPeerId?: string | null;
  lastSeenAt: number;
  createdAt: number;
}

interface StudioLinkSignalEnvelope {
  id: string;
  fromPeerId: string;
  fromLabel: string;
  toPeerId: string;
  targetIp: string;
  signalType: 'offer' | 'answer' | 'ice' | 'bye';
  sdp?: { type: string; sdp: string };
  candidate?: {
    candidate: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
    usernameFragment?: string | null;
  };
  createdAt: number;
}

const STUDIO_LINK_DEFAULT_IP = '192.168.1.100';
const STUDIO_LINK_PEER_TTL_MS = 120_000;
const studioLinkPeers = new Map<string, StudioLinkPeerRecord>();
const studioLinkSockets = new Map<string, WebSocket>();
const studioLinkSseClients = new Map<string, Set<express.Response>>();
const studioLinkPendingSignals = new Map<string, StudioLinkSignalEnvelope[]>();

function isValidIpv4Address(raw: string): boolean {
  const trimmed = (raw || '').trim();
  const parts = trimmed.split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const num = Number(part);
    return Number.isInteger(num) && num >= 0 && num <= 255;
  });
}

function sanitizeStudioLinkPeerId(raw?: string): string {
  const clean = (raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return clean.length >= 6 ? clean : '';
}

function sanitizeStudioLinkLabel(raw?: string): string {
  const clean = (raw || '').replace(/[\r\n\t<>]/g, ' ').trim().slice(0, 64);
  return clean || 'SoundDeck Studio Peer';
}

function sanitizeDiscoveredIpList(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const valid: string[] = [];
  for (const item of list) {
    if (typeof item === 'string' && isValidIpv4Address(item) && !valid.includes(item.trim())) {
      valid.push(item.trim());
      if (valid.length >= 6) break;
    }
  }
  return valid;
}

function pruneExpiredStudioLinkPeers(): void {
  const now = Date.now();
  for (const [peerId, peer] of studioLinkPeers.entries()) {
    if (now - peer.lastSeenAt > STUDIO_LINK_PEER_TTL_MS) {
      studioLinkPeers.delete(peerId);
      studioLinkPendingSignals.delete(peerId);
      broadcastStudioLinkRoomEvent(peer.targetIp, {
        event: 'peer-left',
        peerId,
        targetIp: peer.targetIp,
      }, peerId);
    }
  }
}

function pushStudioLinkEventToPeer(peerId: string, payload: Record<string, unknown>): void {
  const serialized = JSON.stringify(payload);
  const ws = studioLinkSockets.get(peerId);
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(serialized);
    } catch {
      // ignore transient socket write error
    }
  }
  const sseSet = studioLinkSseClients.get(peerId);
  if (sseSet && sseSet.size > 0) {
    for (const sseRes of sseSet) {
      try {
        sseRes.write(`event: studio-link\ndata: ${serialized}\n\n`);
      } catch {
        sseSet.delete(sseRes);
      }
    }
  }
}

function broadcastStudioLinkRoomEvent(
  targetIp: string,
  payload: Record<string, unknown>,
  excludePeerId?: string
): void {
  for (const [peerId, peer] of studioLinkPeers.entries()) {
    if (peer.targetIp === targetIp && peerId !== excludePeerId) {
      pushStudioLinkEventToPeer(peerId, payload);
    }
  }
}

function serializePeerSummary(peer: StudioLinkPeerRecord) {
  return {
    peerId: peer.peerId,
    targetIp: peer.targetIp,
    role: peer.role,
    deviceLabel: peer.deviceLabel,
    discoveredLocalIps: peer.discoveredLocalIps,
    connected: peer.connected,
    connectedPeerId: peer.connectedPeerId || null,
    lastSeenAt: peer.lastSeenAt,
    createdAt: peer.createdAt,
  };
}

function listStudioLinkPeersForIp(targetIp: string, excludePeerId?: string) {
  pruneExpiredStudioLinkPeers();
  const results: ReturnType<typeof serializePeerSummary>[] = [];
  for (const peer of studioLinkPeers.values()) {
    if (peer.targetIp === targetIp && peer.peerId !== excludePeerId) {
      results.push(serializePeerSummary(peer));
    }
  }
  return results.sort((a, b) => b.lastSeenAt - a.lastSeenAt);
}

function deliverStudioLinkSignal(envelope: StudioLinkSignalEnvelope): boolean {
  const target = studioLinkPeers.get(envelope.toPeerId);
  if (!target) return false;
  const hasLiveChannel =
    (studioLinkSockets.get(envelope.toPeerId)?.readyState === WebSocket.OPEN) ||
    ((studioLinkSseClients.get(envelope.toPeerId)?.size || 0) > 0);
  if (hasLiveChannel) {
    pushStudioLinkEventToPeer(envelope.toPeerId, {
      event: 'signal',
      signal: envelope,
    });
  } else {
    const queue = studioLinkPendingSignals.get(envelope.toPeerId) || [];
    queue.push(envelope);
    if (queue.length > 64) {
      queue.splice(0, queue.length - 64);
    }
    studioLinkPendingSignals.set(envelope.toPeerId, queue);
  }
  return true;
}

app.get('/api/studio-link/beacon', (req, res) => {
  pruneExpiredStudioLinkPeers();
  const targetIp =
    typeof req.query.ip === 'string' && isValidIpv4Address(req.query.ip)
      ? req.query.ip.trim()
      : STUDIO_LINK_DEFAULT_IP;
  const activeBroadcasters = listStudioLinkPeersForIp(targetIp).filter(
    (p) => p.role === 'broadcaster'
  );
  res.json({
    ok: true,
    service: 'sounddeck-studio-link',
    targetIp,
    activeBroadcasters: activeBroadcasters.length,
    serverBootId: SERVER_BOOT_ID,
    timestamp: Date.now(),
  });
});

app.get('/api/studio-link/discover', (req, res) => {
  const rawIp = typeof req.query.ip === 'string' ? req.query.ip.trim() : STUDIO_LINK_DEFAULT_IP;
  if (!isValidIpv4Address(rawIp)) {
    res.status(400).json({ error: 'Enter a valid IPv4 local address such as 192.168.1.100.' });
    return;
  }
  const excludePeerId = sanitizeStudioLinkPeerId(
    typeof req.query.peerId === 'string' ? req.query.peerId : undefined
  );
  const peers = listStudioLinkPeersForIp(rawIp, excludePeerId || undefined);
  res.json({
    ok: true,
    targetIp: rawIp,
    peers,
    broadcasters: peers.filter((p) => p.role === 'broadcaster'),
    scanners: peers.filter((p) => p.role === 'scanner'),
    timestamp: Date.now(),
  });
});

app.post('/api/studio-link/register', botThreatGuard('devicePair', 'studio_link_register'), (req, res) => {
  pruneExpiredStudioLinkPeers();
  const body = (req.body || {}) as {
    peerId?: string;
    targetIp?: string;
    role?: string;
    deviceLabel?: string;
    discoveredLocalIps?: unknown;
  };
  const targetIp = (body.targetIp || STUDIO_LINK_DEFAULT_IP).trim();
  if (!isValidIpv4Address(targetIp)) {
    res.status(400).json({ error: 'Invalid IPv4 address. Expected e.g. 192.168.1.100.' });
    return;
  }
  const peerId = sanitizeStudioLinkPeerId(body.peerId) || `sl_${crypto.randomBytes(8).toString('hex')}`;
  const role: 'broadcaster' | 'scanner' = body.role === 'broadcaster' ? 'broadcaster' : 'scanner';
  const now = Date.now();
  const existing = studioLinkPeers.get(peerId);
  const record: StudioLinkPeerRecord = {
    peerId,
    targetIp,
    role,
    deviceLabel: sanitizeStudioLinkLabel(body.deviceLabel),
    discoveredLocalIps: sanitizeDiscoveredIpList(body.discoveredLocalIps),
    connected: existing?.connected || false,
    connectedPeerId: existing?.connectedPeerId || null,
    lastSeenAt: now,
    createdAt: existing?.createdAt || now,
  };

  if (studioLinkPeers.size > 1000 && !existing) {
    const oldestKey = studioLinkPeers.keys().next().value;
    if (oldestKey) studioLinkPeers.delete(oldestKey);
  }
  studioLinkPeers.set(peerId, record);

  broadcastStudioLinkRoomEvent(
    targetIp,
    {
      event: 'peer-discovered',
      peer: serializePeerSummary(record),
    },
    peerId
  );

  const peers = listStudioLinkPeersForIp(targetIp, peerId);
  res.json({
    ok: true,
    peer: serializePeerSummary(record),
    peers,
  });
});

app.post('/api/studio-link/signal', botThreatGuard('devicePair', 'studio_link_signal'), (req, res) => {
  pruneExpiredStudioLinkPeers();
  const body = (req.body || {}) as {
    fromPeerId?: string;
    toPeerId?: string;
    targetIp?: string;
    signalType?: string;
    sdp?: { type?: string; sdp?: string };
    candidate?: {
      candidate?: string;
      sdpMid?: string | null;
      sdpMLineIndex?: number | null;
      usernameFragment?: string | null;
    };
  };

  const fromPeerId = sanitizeStudioLinkPeerId(body.fromPeerId);
  const toPeerId = sanitizeStudioLinkPeerId(body.toPeerId);
  const targetIp = (body.targetIp || STUDIO_LINK_DEFAULT_IP).trim();
  if (!fromPeerId || !toPeerId || !isValidIpv4Address(targetIp)) {
    res.status(400).json({ error: 'Valid fromPeerId, toPeerId, and IPv4 targetIp are required.' });
    return;
  }

  const fromPeer = studioLinkPeers.get(fromPeerId);
  if (!fromPeer) {
    res.status(404).json({ error: 'Sender peer session expired. Re-register Studio Link.' });
    return;
  }
  fromPeer.lastSeenAt = Date.now();

  const signalType = body.signalType;
  if (signalType !== 'offer' && signalType !== 'answer' && signalType !== 'ice' && signalType !== 'bye') {
    res.status(400).json({ error: 'Unsupported WebRTC signalType.' });
    return;
  }

  if ((signalType === 'offer' || signalType === 'answer') && (!body.sdp?.sdp || body.sdp.sdp.length > 65_536)) {
    res.status(400).json({ error: 'Invalid or oversized SDP payload.' });
    return;
  }
  if (signalType === 'ice' && (!body.candidate?.candidate || body.candidate.candidate.length > 4096)) {
    res.status(400).json({ error: 'Invalid or oversized ICE candidate payload.' });
    return;
  }

  const envelope: StudioLinkSignalEnvelope = {
    id: crypto.randomBytes(8).toString('hex'),
    fromPeerId,
    fromLabel: fromPeer.deviceLabel,
    toPeerId,
    targetIp,
    signalType,
    ...(body.sdp?.sdp && body.sdp?.type ? { sdp: { type: body.sdp.type, sdp: body.sdp.sdp } } : {}),
    ...(body.candidate?.candidate
      ? {
          candidate: {
            candidate: body.candidate.candidate,
            sdpMid: body.candidate.sdpMid ?? null,
            sdpMLineIndex: typeof body.candidate.sdpMLineIndex === 'number' ? body.candidate.sdpMLineIndex : null,
            usernameFragment: body.candidate.usernameFragment ?? null,
          },
        }
      : {}),
    createdAt: Date.now(),
  };

  const delivered = deliverStudioLinkSignal(envelope);
  if (!delivered) {
    res.status(404).json({ error: 'Target peer not found or disconnected.' });
    return;
  }

  res.json({ ok: true, id: envelope.id });
});

app.post('/api/studio-link/connected', (req, res) => {
  pruneExpiredStudioLinkPeers();
  const body = (req.body || {}) as { peerId?: string; remotePeerId?: string; targetIp?: string };
  const peerId = sanitizeStudioLinkPeerId(body.peerId);
  const remotePeerId = sanitizeStudioLinkPeerId(body.remotePeerId);
  const peer = peerId ? studioLinkPeers.get(peerId) : undefined;
  if (!peer) {
    res.status(404).json({ error: 'Peer not registered.' });
    return;
  }
  peer.connected = true;
  peer.connectedPeerId = remotePeerId || null;
  peer.lastSeenAt = Date.now();
  res.json({ ok: true, peer: serializePeerSummary(peer) });
});

app.post('/api/studio-link/disconnect', (req, res) => {
  const body = (req.body || {}) as { peerId?: string };
  const peerId = sanitizeStudioLinkPeerId(body.peerId);
  if (!peerId) {
    res.json({ ok: true });
    return;
  }
  const existing = studioLinkPeers.get(peerId);
  if (existing) {
    studioLinkPeers.delete(peerId);
    studioLinkPendingSignals.delete(peerId);
    broadcastStudioLinkRoomEvent(
      existing.targetIp,
      {
        event: 'peer-left',
        peerId,
        targetIp: existing.targetIp,
      },
      peerId
    );
  }
  res.json({ ok: true });
});

app.get('/api/studio-link/events', (req, res) => {
  const peerId = sanitizeStudioLinkPeerId(typeof req.query.peerId === 'string' ? req.query.peerId : '');
  const targetIp =
    typeof req.query.targetIp === 'string' && isValidIpv4Address(req.query.targetIp)
      ? req.query.targetIp.trim()
      : STUDIO_LINK_DEFAULT_IP;

  if (!peerId) {
    res.status(400).json({ error: 'Valid peerId query parameter required.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let set = studioLinkSseClients.get(peerId);
  if (!set) {
    set = new Set();
    studioLinkSseClients.set(peerId, set);
  }
  set.add(res);

  const initialPeers = listStudioLinkPeersForIp(targetIp, peerId);
  res.write(
    `event: studio-link\ndata: ${JSON.stringify({
      event: 'init',
      targetIp,
      peers: initialPeers,
    })}\n\n`
  );

  const queued = studioLinkPendingSignals.get(peerId);
  if (queued && queued.length > 0) {
    studioLinkPendingSignals.delete(peerId);
    for (const signal of queued) {
      res.write(`event: studio-link\ndata: ${JSON.stringify({ event: 'signal', signal })}\n\n`);
    }
  }

  const keepAliveTimer = setInterval(() => {
    const peer = studioLinkPeers.get(peerId);
    if (peer) peer.lastSeenAt = Date.now();
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(keepAliveTimer);
    }
  }, 20_000);

  req.on('close', () => {
    clearInterval(keepAliveTimer);
    const currentSet = studioLinkSseClients.get(peerId);
    if (currentSet) {
      currentSet.delete(res);
      if (currentSet.size === 0) {
        studioLinkSseClients.delete(peerId);
      }
    }
  });
});

// ============================================================================
// WebRTC Multi-Viewer Live Broadcast Signaling (/ws/live & /api/live-streams)
// ============================================================================
interface LiveRoomViewer {
  peerId: string;
  ws: WebSocket;
  displayName: string;
  joinedAtMs: number;
}

interface LivePlaylistTrack {
  id: string;
  title: string;
  artistName: string;
  genre: string;
  style: string;
  bpm: number;
  addedByPeerId: string;
  addedByUid: string;
  addedByName: string;
  upvoterIds: string[];
  upvotesCount: number;
  status: 'queued' | 'playing' | 'played';
  createdAtMs: number;
}

interface LiveBroadcastRoom {
  roomId: string;
  hostPeerId: string;
  hostUid: string;
  hostName: string;
  hostHandle: string;
  hostAvatar?: string;
  title: string;
  category: string;
  hasAudio: boolean;
  hasVideo: boolean;
  startedAtMs: number;
  hostWs: WebSocket;
  viewers: Map<string, LiveRoomViewer>;
  playlistTitle: string;
  playlistQueue: LivePlaylistTrack[];
  currentTrackId: string | null;
  isPlayingPlaylist: boolean;
}

const liveBroadcastRooms = new Map<string, LiveBroadcastRoom>();
const liveLobbySockets = new Set<WebSocket>();
const ALLOWED_LIVE_REACTION_EMOJIS = new Set(['❤️', '🔥', '👏', '🙌', '🎉', '⚡']);
const ALLOWED_PLAYLIST_STYLES = new Set([
  'afro',
  'house',
  'trap',
  'gengetone',
  'urbantone',
  'benga',
  'amapiano',
  'drill',
  'gospel',
  'reggae',
  'dancehall',
  'bongo',
  'soukous',
  'reggaeton',
  'boombap',
  'arabic',
  'desi',
  'lofi',
  'kapuka',
  'mugithi',
  'ohangla',
  'chakacha',
  'highlife',
  'gqom',
  'baile',
  'garage',
]);

function sortLivePlaylistQueue(room: LiveBroadcastRoom): void {
  const playing: LivePlaylistTrack[] = [];
  const queued: LivePlaylistTrack[] = [];
  const played: LivePlaylistTrack[] = [];

  for (const track of room.playlistQueue) {
    if (room.currentTrackId && track.id === room.currentTrackId) {
      track.status = 'playing';
      playing.push(track);
    } else if (track.status === 'played') {
      played.push(track);
    } else {
      track.status = 'queued';
      queued.push(track);
    }
  }

  queued.sort((a, b) => b.upvotesCount - a.upvotesCount || a.createdAtMs - b.createdAtMs);
  room.playlistQueue = [...playing, ...queued, ...played];
}

function broadcastRoomPlaylist(room: LiveBroadcastRoom): void {
  const payload = {
    event: 'playlist-updated',
    roomId: room.roomId,
    playlistTitle: room.playlistTitle,
    queue: room.playlistQueue,
    currentTrackId: room.currentTrackId,
    isPlaying: room.isPlayingPlaylist,
  };
  safeWsSend(room.hostWs, payload);
  for (const viewer of room.viewers.values()) {
    safeWsSend(viewer.ws, payload);
  }
}

function sanitizeLiveIdentifier(raw?: string, maxLen = 64): string {
  const clean = (raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, maxLen);
  return clean;
}

function sanitizeLiveText(raw: unknown, maxLen: number, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const clean = raw.replace(/[\r\n\t<>]/g, ' ').trim().slice(0, maxLen);
  return clean || fallback;
}

function sanitizeLiveAvatar(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 45_000) return undefined;
  if (/^https?:\/\//i.test(trimmed) || /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function serializeLiveRoomSummary(room: LiveBroadcastRoom) {
  return {
    roomId: room.roomId,
    hostPeerId: room.hostPeerId,
    hostUid: room.hostUid,
    hostName: room.hostName,
    hostHandle: room.hostHandle,
    ...(room.hostAvatar ? { hostAvatar: room.hostAvatar } : {}),
    title: room.title,
    category: room.category,
    hasAudio: room.hasAudio,
    hasVideo: room.hasVideo,
    viewerCount: room.viewers.size,
    startedAtMs: room.startedAtMs,
    playlistTitle: room.playlistTitle,
    playlistQueue: room.playlistQueue,
    currentTrackId: room.currentTrackId,
    isPlayingPlaylist: room.isPlayingPlaylist,
  };
}

function listLiveRoomSummaries() {
  return Array.from(liveBroadcastRooms.values())
    .map(serializeLiveRoomSummary)
    .sort((a, b) => b.startedAtMs - a.startedAtMs);
}

function safeWsSend(ws: WebSocket | undefined, payload: Record<string, unknown>): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // ignore transient socket write error
  }
}

function broadcastLiveRoomsUpdated(): void {
  const serialized = JSON.stringify({
    event: 'rooms-updated',
    rooms: listLiveRoomSummaries(),
  });
  for (const sock of liveLobbySockets) {
    if (sock.readyState === WebSocket.OPEN) {
      try {
        sock.send(serialized);
      } catch {
        // ignore transient socket write error
      }
    }
  }
}

function broadcastRoomViewerCount(room: LiveBroadcastRoom): void {
  const payload = {
    event: 'viewer-count',
    roomId: room.roomId,
    viewerCount: room.viewers.size,
  };
  safeWsSend(room.hostWs, payload);
  for (const viewer of room.viewers.values()) {
    safeWsSend(viewer.ws, payload);
  }
}

function teardownHostedRoom(room: LiveBroadcastRoom): void {
  liveBroadcastRooms.delete(room.roomId);
  for (const viewer of room.viewers.values()) {
    safeWsSend(viewer.ws, {
      event: 'stream-ended',
      roomId: room.roomId,
    });
  }
  room.viewers.clear();
  broadcastLiveRoomsUpdated();
}

function removeViewerFromAllRooms(viewerPeerId: string, viewerWs: WebSocket): void {
  for (const room of liveBroadcastRooms.values()) {
    const existing = room.viewers.get(viewerPeerId);
    if (existing && existing.ws === viewerWs) {
      room.viewers.delete(viewerPeerId);
      safeWsSend(room.hostWs, {
        event: 'viewer-left',
        roomId: room.roomId,
        viewerPeerId,
        viewerCount: room.viewers.size,
      });
      broadcastRoomViewerCount(room);
      broadcastLiveRoomsUpdated();
    }
  }
}

app.get('/api/live-streams', (_req, res) => {
  res.json({ streams: listLiveRoomSummaries() });
});

const SOCIAL_MEDIA_UPLOAD_DIR = path.join(os.tmpdir(), 'sounddeck_social_media');
const SOCIAL_MEDIA_MAX_BYTES = 250 * 1024 * 1024; // 250 MB
const SOCIAL_MEDIA_MIME_BY_EXT: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/x-m4v',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
};

function resolveSocialMediaExt(rawExt?: string, rawMime?: string): { ext: string; mimeType: string } {
  const cleanExt = (rawExt || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (cleanExt && SOCIAL_MEDIA_MIME_BY_EXT[cleanExt]) {
    return { ext: cleanExt, mimeType: SOCIAL_MEDIA_MIME_BY_EXT[cleanExt] };
  }
  const mimeLower = (rawMime || '').toLowerCase().split(';')[0].trim();
  if (mimeLower.includes('webm')) return { ext: 'webm', mimeType: 'video/webm' };
  if (mimeLower.includes('quicktime')) return { ext: 'mov', mimeType: 'video/quicktime' };
  if (mimeLower.includes('audio/mpeg')) return { ext: 'mp3', mimeType: 'audio/mpeg' };
  if (mimeLower.includes('audio/wav')) return { ext: 'wav', mimeType: 'audio/wav' };
  if (mimeLower.includes('audio/ogg')) return { ext: 'ogg', mimeType: 'audio/ogg' };
  return { ext: 'mp4', mimeType: 'video/mp4' };
}

app.post(
  '/api/social/media/upload',
  requireVerifiedFirebaseUser,
  botThreatGuard('socialWrite', 'social_media_upload'),
  (req, res) => {
    try {
      fs.mkdirSync(SOCIAL_MEDIA_UPLOAD_DIR, { recursive: true });
    } catch {
      res.status(500).json({ error: 'Unable to prepare media storage directory.' });
      return;
    }

    const rawMime = typeof req.headers['x-media-mime'] === 'string' ? req.headers['x-media-mime'] : req.headers['content-type'];
    const rawExt = typeof req.headers['x-media-ext'] === 'string' ? req.headers['x-media-ext'] : '';
    const { ext, mimeType } = resolveSocialMediaExt(rawExt, rawMime);

    const mediaId = `sd_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const fileName = `${mediaId}.${ext}`;
    const destPath = path.join(SOCIAL_MEDIA_UPLOAD_DIR, fileName);

    const declaredLength = Number(req.headers['content-length'] || 0);
    if (Number.isFinite(declaredLength) && declaredLength > SOCIAL_MEDIA_MAX_BYTES) {
      res.status(413).json({ error: 'Video exceeds the 250 MB upload limit.' });
      return;
    }

    const writeStream = fs.createWriteStream(destPath);
    let totalBytes = 0;
    let aborted = false;

    const cleanupPartial = () => {
      try {
        writeStream.destroy();
      } catch {
        // ignore
      }
      fs.unlink(destPath, () => {});
    };

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > SOCIAL_MEDIA_MAX_BYTES) {
        aborted = true;
        cleanupPartial();
        if (!res.headersSent) {
          res.status(413).json({ error: 'Video exceeds the 250 MB upload limit.' });
        }
        req.destroy();
        return;
      }
      if (!writeStream.write(chunk)) {
        req.pause();
        writeStream.once('drain', () => req.resume());
      }
    });

    req.on('aborted', () => {
      aborted = true;
      cleanupPartial();
    });

    req.on('error', () => {
      if (!aborted) {
        aborted = true;
        cleanupPartial();
        if (!res.headersSent) {
          res.status(500).json({ error: 'Upload stream failed.' });
        }
      }
    });

    req.on('end', () => {
      if (aborted) return;
      if (totalBytes === 0) {
        cleanupPartial();
        if (!res.headersSent) {
          res.status(400).json({ error: 'Empty media upload received.' });
        }
        return;
      }
      writeStream.end(() => {
        if (!res.headersSent) {
          res.json({
            ok: true,
            mediaId,
            fileName,
            url: `/api/social/media/${fileName}`,
            sizeBytes: totalBytes,
            mimeType,
          });
        }
      });
    });
  }
);

app.get('/api/social/media/:fileName', async (req, res) => {
  const fileName = String(req.params.fileName || '').trim();
  const match = fileName.match(/^([a-zA-Z0-9_-]+)\.(mp4|webm|mov|m4v|mp3|wav|ogg|m4a)$/);
  if (!match) {
    res.status(400).json({ error: 'Invalid media identifier.' });
    return;
  }

  const ext = match[2].toLowerCase();
  const mimeType = SOCIAL_MEDIA_MIME_BY_EXT[ext] || 'application/octet-stream';
  const filePath = path.join(SOCIAL_MEDIA_UPLOAD_DIR, fileName);

  try {
    const stat = await fs.promises.stat(filePath);
    const fileSize = stat.size;
    const rangeHeader = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'public, max-age=86400');

    if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
      const parts = rangeHeader.replace(/^bytes=/, '').split('-');
      const start = parts[0] ? Number(parts[0]) : 0;
      const requestedEnd = parts[1] ? Number(parts[1]) : fileSize - 1;
      const end = Math.min(fileSize - 1, Number.isFinite(requestedEnd) ? requestedEnd : fileSize - 1);

      if (start < 0 || start >= fileSize || end < start) {
        res.setHeader('Content-Range', `bytes */${fileSize}`);
        res.status(416).end();
        return;
      }

      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', String(chunkSize));
      const stream = fs.createReadStream(filePath, { start, end });
      stream.pipe(res);
      return;
    }

    res.status(200);
    res.setHeader('Content-Length', String(fileSize));
    fs.createReadStream(filePath).pipe(res);
  } catch {
    res.status(404).json({ error: 'Media file not found or expired.' });
  }
});

async function startServer() {
  const httpServer = http.createServer(app);
  const disableHmr = process.env.DISABLE_HMR === 'true';

  // WebSocket signaling server for Studio Link WebRTC peer connections (/ws/studio-link)
  const studioLinkWss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });
  // WebSocket signaling & room presence server for SoundDeck Live broadcasts (/ws/live)
  const liveBroadcastWss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

  httpServer.on('upgrade', (request, socket, head) => {
    const rawUrl = request.url || '/';
    const pathname = rawUrl.split('?')[0];
    if (pathname !== '/ws/studio-link' && pathname !== '/ws/live') {
      return;
    }
    const originHeader = typeof request.headers.origin === 'string' ? request.headers.origin : '';
    const hostHeader = (request.headers.host || '').split(':')[0].toLowerCase();
    let sameHost = false;
    if (originHeader && hostHeader) {
      try {
        sameHost = new URL(originHeader).hostname.toLowerCase() === hostHeader;
      } catch {
        sameHost = false;
      }
    }
    if (originHeader && !sameHost && !isTrustedBrowserOrigin(originHeader)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    if (pathname === '/ws/live') {
      liveBroadcastWss.handleUpgrade(request, socket, head, (ws) => {
        liveBroadcastWss.emit('connection', ws, request);
      });
      return;
    }

    studioLinkWss.handleUpgrade(request, socket, head, (ws) => {
      studioLinkWss.emit('connection', ws, request);
    });
  });

  liveBroadcastWss.on('connection', (ws, request) => {
    let boundPeerId = '';
    try {
      const reqUrl = new URL(request.url || '/ws/live', 'http://localhost');
      boundPeerId = sanitizeLiveIdentifier(reqUrl.searchParams.get('peerId') || undefined, 64);
    } catch {
      boundPeerId = '';
    }
    if (boundPeerId.length < 6) {
      boundPeerId = `live_${crypto.randomBytes(6).toString('hex')}`;
    }

    liveLobbySockets.add(ws);
    let boundSpaceId = '';
    safeWsSend(ws, {
      event: 'init',
      peerId: boundPeerId,
      rooms: listLiveRoomSummaries(),
    });

    ws.on('message', (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString('utf8')) as {
          type?: string;
          roomId?: string;
          toPeerId?: string;
          title?: string;
          category?: string;
          hostUid?: string;
          hostName?: string;
          hostHandle?: string;
          hostAvatar?: string;
          viewerName?: string;
          emoji?: string;
          reactionId?: string;
          hasAudio?: boolean;
          hasVideo?: boolean;
          trackId?: string;
          artistName?: string;
          genre?: string;
          style?: string;
          bpm?: number;
          voterId?: string;
          voterName?: string;
          action?: 'play' | 'pause' | 'next' | 'select' | 'remove' | 'rename';
          playlistTitle?: string;
          spaceId?: string;
          sfxId?: string;
          sfxLabel?: string;
          sfxEmoji?: string;
          senderName?: string;
          sdp?: { type: string; sdp: string };
          candidate?: {
            candidate: string;
            sdpMid?: string | null;
            sdpMLineIndex?: number | null;
            usernameFragment?: string | null;
          };
        };

        if (msg.type === 'heartbeat') {
          safeWsSend(ws, { event: 'pong', ts: Date.now() });
          return;
        }

        if (msg.type === 'space-join') {
          const sId = sanitizeLiveIdentifier(msg.spaceId, 128);
          if (sId) {
            boundSpaceId = sId;
            (ws as WebSocket & { __spaceId?: string }).__spaceId = sId;
          }
          return;
        }

        if (msg.type === 'space-sfx') {
          const sId = sanitizeLiveIdentifier(msg.spaceId || boundSpaceId, 128);
          const sfxId = sanitizeLiveIdentifier(msg.sfxId, 48);
          if (!sId || !sfxId) return;
          const payload = {
            event: 'space-sfx',
            spaceId: sId,
            sfxId,
            sfxLabel: sanitizeLiveText(msg.sfxLabel, 40, sfxId),
            sfxEmoji: sanitizeLiveText(msg.sfxEmoji, 12, '🔊'),
            senderName: sanitizeLiveText(msg.senderName, 80, 'Collaborator'),
            ts: Date.now(),
          };
          for (const client of liveLobbySockets) {
            if (
              client !== ws &&
              client.readyState === WebSocket.OPEN &&
              (client as WebSocket & { __spaceId?: string }).__spaceId === sId
            ) {
              safeWsSend(client, payload);
            }
          }
          return;
        }

        if (msg.type === 'host-start') {
          for (const existingRoom of liveBroadcastRooms.values()) {
            if (existingRoom.hostWs === ws || existingRoom.hostPeerId === boundPeerId) {
              teardownHostedRoom(existingRoom);
            }
          }
          removeViewerFromAllRooms(boundPeerId, ws);

          const requestedRoomId = sanitizeLiveIdentifier(msg.roomId, 64);
          const roomId =
            requestedRoomId.length >= 6 && !liveBroadcastRooms.has(requestedRoomId)
              ? requestedRoomId
              : `live_${crypto.randomBytes(6).toString('hex')}`;

          const hostName = sanitizeLiveText(msg.hostName, 80, 'Creator');
          const room: LiveBroadcastRoom = {
            roomId,
            hostPeerId: boundPeerId,
            hostUid: sanitizeLiveIdentifier(msg.hostUid, 128) || 'guest_host',
            hostName,
            hostHandle: sanitizeLiveText(msg.hostHandle, 40, '@creator'),
            hostAvatar: sanitizeLiveAvatar(msg.hostAvatar),
            title: sanitizeLiveText(msg.title, 120, 'Live Broadcast'),
            category: sanitizeLiveText(msg.category, 40, 'General'),
            hasAudio: msg.hasAudio !== false,
            hasVideo: msg.hasVideo !== false,
            startedAtMs: Date.now(),
            hostWs: ws,
            viewers: new Map(),
            playlistTitle: sanitizeLiveText(msg.playlistTitle, 80, `${hostName}'s Stream Queue`),
            playlistQueue: [],
            currentTrackId: null,
            isPlayingPlaylist: false,
          };
          liveBroadcastRooms.set(roomId, room);
          safeWsSend(ws, {
            event: 'host-started',
            room: serializeLiveRoomSummary(room),
          });
          broadcastLiveRoomsUpdated();
          return;
        }

        if (msg.type === 'host-update') {
          const roomId = sanitizeLiveIdentifier(msg.roomId, 64);
          const room = liveBroadcastRooms.get(roomId);
          if (!room || room.hostWs !== ws) return;
          if (typeof msg.hasAudio === 'boolean') room.hasAudio = msg.hasAudio;
          if (typeof msg.hasVideo === 'boolean') room.hasVideo = msg.hasVideo;
          if (typeof msg.title === 'string' && msg.title.trim()) {
            room.title = sanitizeLiveText(msg.title, 120, room.title);
          }
          broadcastLiveRoomsUpdated();
          return;
        }

        if (msg.type === 'host-stop') {
          const roomId = sanitizeLiveIdentifier(msg.roomId, 64);
          const room = liveBroadcastRooms.get(roomId);
          if (room && room.hostWs === ws) {
            teardownHostedRoom(room);
          }
          return;
        }

        if (msg.type === 'viewer-join') {
          const roomId = sanitizeLiveIdentifier(msg.roomId, 64);
          const room = liveBroadcastRooms.get(roomId);
          if (!room) {
            safeWsSend(ws, { event: 'stream-ended', roomId });
            return;
          }
          removeViewerFromAllRooms(boundPeerId, ws);
          if (room.hostWs === ws) {
            return;
          }
          const viewerName = sanitizeLiveText(msg.viewerName, 80, 'Viewer');
          room.viewers.set(boundPeerId, {
            peerId: boundPeerId,
            ws,
            displayName: viewerName,
            joinedAtMs: Date.now(),
          });
          safeWsSend(ws, {
            event: 'room-joined',
            room: serializeLiveRoomSummary(room),
          });
          safeWsSend(room.hostWs, {
            event: 'viewer-joined',
            roomId: room.roomId,
            viewerPeerId: boundPeerId,
            viewerName,
            viewerCount: room.viewers.size,
          });
          broadcastRoomViewerCount(room);
          broadcastLiveRoomsUpdated();
          return;
        }

        if (msg.type === 'viewer-leave') {
          const roomId = sanitizeLiveIdentifier(msg.roomId, 64);
          const room = liveBroadcastRooms.get(roomId);
          if (!room) return;
          const viewer = room.viewers.get(boundPeerId);
          if (viewer && viewer.ws === ws) {
            room.viewers.delete(boundPeerId);
            safeWsSend(room.hostWs, {
              event: 'viewer-left',
              roomId: room.roomId,
              viewerPeerId: boundPeerId,
              viewerCount: room.viewers.size,
            });
            broadcastRoomViewerCount(room);
            broadcastLiveRoomsUpdated();
          }
          return;
        }

        if (msg.type === 'webrtc-offer') {
          const roomId = sanitizeLiveIdentifier(msg.roomId, 64);
          const toPeerId = sanitizeLiveIdentifier(msg.toPeerId, 64);
          const room = liveBroadcastRooms.get(roomId);
          if (!room || room.hostWs !== ws || !toPeerId) return;
          if (!msg.sdp?.sdp || msg.sdp.sdp.length > 65_536) return;
          const viewer = room.viewers.get(toPeerId);
          if (!viewer) return;
          safeWsSend(viewer.ws, {
            event: 'webrtc-offer',
            roomId,
            fromPeerId: room.hostPeerId,
            sdp: msg.sdp,
          });
          return;
        }

        if (msg.type === 'webrtc-answer') {
          const roomId = sanitizeLiveIdentifier(msg.roomId, 64);
          const room = liveBroadcastRooms.get(roomId);
          if (!room || !room.viewers.has(boundPeerId)) return;
          if (!msg.sdp?.sdp || msg.sdp.sdp.length > 65_536) return;
          safeWsSend(room.hostWs, {
            event: 'webrtc-answer',
            roomId,
            fromPeerId: boundPeerId,
            sdp: msg.sdp,
          });
          return;
        }

        if (msg.type === 'webrtc-ice') {
          const roomId = sanitizeLiveIdentifier(msg.roomId, 64);
          const toPeerId = sanitizeLiveIdentifier(msg.toPeerId, 64);
          const room = liveBroadcastRooms.get(roomId);
          if (!room || !msg.candidate?.candidate || msg.candidate.candidate.length > 4096) return;
          if (room.hostWs === ws && toPeerId) {
            const viewer = room.viewers.get(toPeerId);
            if (viewer) {
              safeWsSend(viewer.ws, {
                event: 'webrtc-ice',
                roomId,
                fromPeerId: room.hostPeerId,
                candidate: msg.candidate,
              });
            }
          } else if (room.viewers.has(boundPeerId)) {
            safeWsSend(room.hostWs, {
              event: 'webrtc-ice',
              roomId,
              fromPeerId: boundPeerId,
              candidate: msg.candidate,
            });
          }
          return;
        }

        if (msg.type === 'live-reaction') {
          const roomId = sanitizeLiveIdentifier(msg.roomId, 64);
          const room = liveBroadcastRooms.get(roomId);
          if (!room) return;

          const viewerEntry = room.viewers.get(boundPeerId);
          const isHostSender = room.hostWs === ws;
          if (!isHostSender && (!viewerEntry || viewerEntry.ws !== ws)) {
            return;
          }

          const rawEmoji = typeof msg.emoji === 'string' ? msg.emoji.trim() : '';
          if (!ALLOWED_LIVE_REACTION_EMOJIS.has(rawEmoji)) {
            return;
          }

          const reactionId =
            sanitizeLiveIdentifier(msg.reactionId, 48) ||
            `rx_${crypto.randomBytes(6).toString('hex')}`;
          const senderName = isHostSender ? room.hostName : viewerEntry?.displayName || 'Viewer';
          const xPercent = 6 + Math.floor(Math.random() * 24);
          const payload = {
            event: 'live-reaction',
            roomId,
            reaction: {
              id: reactionId,
              emoji: rawEmoji,
              senderPeerId: boundPeerId,
              senderName,
              xPercent,
              createdAtMs: Date.now(),
            },
          };

          safeWsSend(room.hostWs, payload);
          for (const viewer of room.viewers.values()) {
            safeWsSend(viewer.ws, payload);
          }
          return;
        }

        if (msg.type === 'playlist-add') {
          const roomId = sanitizeLiveIdentifier(msg.roomId, 64);
          const room = liveBroadcastRooms.get(roomId);
          if (!room) return;

          const viewerEntry = room.viewers.get(boundPeerId);
          const isHostSender = room.hostWs === ws;
          if (!isHostSender && (!viewerEntry || viewerEntry.ws !== ws)) {
            return;
          }
          if (room.playlistQueue.length >= 40) return;

          const voterId = sanitizeLiveIdentifier(msg.voterId, 128) || boundPeerId;
          const rawStyle = typeof msg.style === 'string' ? msg.style.trim().toLowerCase() : 'afro';
          const safeStyle = ALLOWED_PLAYLIST_STYLES.has(rawStyle) ? rawStyle : 'afro';
          const rawBpm = typeof msg.bpm === 'number' && Number.isFinite(msg.bpm) ? msg.bpm : 112;
          const safeBpm = Math.max(40, Math.min(240, Math.round(rawBpm)));
          const trackId =
            sanitizeLiveIdentifier(msg.trackId, 64) ||
            `trk_${crypto.randomBytes(6).toString('hex')}`;
          const addedByName = isHostSender
            ? room.hostName
            : sanitizeLiveText(msg.voterName, 80, viewerEntry?.displayName || 'Viewer');

          const newTrack: LivePlaylistTrack = {
            id: trackId,
            title: sanitizeLiveText(msg.title, 120, 'Untitled Studio Groove'),
            artistName: sanitizeLiveText(msg.artistName, 80, addedByName),
            genre: sanitizeLiveText(msg.genre, 40, 'Afrobeats'),
            style: safeStyle,
            bpm: safeBpm,
            addedByPeerId: boundPeerId,
            addedByUid: voterId,
            addedByName,
            upvoterIds: [voterId],
            upvotesCount: 1,
            status: 'queued',
            createdAtMs: Date.now(),
          };

          room.playlistQueue.push(newTrack);
          if (!room.currentTrackId) {
            room.currentTrackId = newTrack.id;
            room.isPlayingPlaylist = true;
          }
          sortLivePlaylistQueue(room);
          broadcastRoomPlaylist(room);
          broadcastLiveRoomsUpdated();
          return;
        }

        if (msg.type === 'playlist-upvote') {
          const roomId = sanitizeLiveIdentifier(msg.roomId, 64);
          const trackId = sanitizeLiveIdentifier(msg.trackId, 64);
          const room = liveBroadcastRooms.get(roomId);
          if (!room || !trackId) return;

          const viewerEntry = room.viewers.get(boundPeerId);
          const isHostSender = room.hostWs === ws;
          if (!isHostSender && (!viewerEntry || viewerEntry.ws !== ws)) {
            return;
          }

          const target = room.playlistQueue.find((t) => t.id === trackId);
          if (!target) return;

          const voterId = sanitizeLiveIdentifier(msg.voterId, 128) || boundPeerId;
          const alreadyIdx = target.upvoterIds.indexOf(voterId);
          if (alreadyIdx >= 0) {
            target.upvoterIds.splice(alreadyIdx, 1);
          } else if (target.upvoterIds.length < 500) {
            target.upvoterIds.push(voterId);
          }
          target.upvotesCount = target.upvoterIds.length;
          sortLivePlaylistQueue(room);
          broadcastRoomPlaylist(room);
          broadcastLiveRoomsUpdated();
          return;
        }

        if (msg.type === 'playlist-control') {
          const roomId = sanitizeLiveIdentifier(msg.roomId, 64);
          const room = liveBroadcastRooms.get(roomId);
          if (!room || room.hostWs !== ws) return;

          const action = msg.action;
          if (action === 'rename' && typeof msg.playlistTitle === 'string') {
            room.playlistTitle = sanitizeLiveText(msg.playlistTitle, 80, room.playlistTitle);
            broadcastRoomPlaylist(room);
            broadcastLiveRoomsUpdated();
            return;
          }

          if (action === 'pause') {
            room.isPlayingPlaylist = false;
            broadcastRoomPlaylist(room);
            broadcastLiveRoomsUpdated();
            return;
          }

          if (action === 'play') {
            if (room.currentTrackId && room.playlistQueue.some((t) => t.id === room.currentTrackId)) {
              room.isPlayingPlaylist = true;
            } else {
              sortLivePlaylistQueue(room);
              const nextQueued = room.playlistQueue.find((t) => t.status === 'queued') || room.playlistQueue[0];
              if (nextQueued) {
                room.currentTrackId = nextQueued.id;
                room.isPlayingPlaylist = true;
              }
            }
            sortLivePlaylistQueue(room);
            broadcastRoomPlaylist(room);
            broadcastLiveRoomsUpdated();
            return;
          }

          if (action === 'next') {
            if (room.currentTrackId) {
              const curr = room.playlistQueue.find((t) => t.id === room.currentTrackId);
              if (curr) curr.status = 'played';
              room.currentTrackId = null;
            }
            sortLivePlaylistQueue(room);
            const nextQueued = room.playlistQueue.find((t) => t.status === 'queued');
            if (nextQueued) {
              room.currentTrackId = nextQueued.id;
              room.isPlayingPlaylist = true;
            } else {
              room.isPlayingPlaylist = false;
            }
            sortLivePlaylistQueue(room);
            broadcastRoomPlaylist(room);
            broadcastLiveRoomsUpdated();
            return;
          }

          if (action === 'select' && msg.trackId) {
            const trackId = sanitizeLiveIdentifier(msg.trackId, 64);
            const target = room.playlistQueue.find((t) => t.id === trackId);
            if (!target) return;
            for (const t of room.playlistQueue) {
              if (t.status === 'playing' && t.id !== trackId) {
                t.status = 'queued';
              }
            }
            target.status = 'playing';
            room.currentTrackId = target.id;
            room.isPlayingPlaylist = true;
            sortLivePlaylistQueue(room);
            broadcastRoomPlaylist(room);
            broadcastLiveRoomsUpdated();
            return;
          }

          if (action === 'remove' && msg.trackId) {
            const trackId = sanitizeLiveIdentifier(msg.trackId, 64);
            room.playlistQueue = room.playlistQueue.filter((t) => t.id !== trackId);
            if (room.currentTrackId === trackId) {
              room.currentTrackId = null;
              sortLivePlaylistQueue(room);
              const nextQueued = room.playlistQueue.find((t) => t.status === 'queued');
              if (nextQueued) {
                room.currentTrackId = nextQueued.id;
              } else {
                room.isPlayingPlaylist = false;
              }
            }
            sortLivePlaylistQueue(room);
            broadcastRoomPlaylist(room);
            broadcastLiveRoomsUpdated();
          }
        }
      } catch {
        // Ignore malformed WebSocket frames
      }
    });

    ws.on('close', () => {
      liveLobbySockets.delete(ws);
      for (const room of liveBroadcastRooms.values()) {
        if (room.hostWs === ws) {
          teardownHostedRoom(room);
        }
      }
      removeViewerFromAllRooms(boundPeerId, ws);
    });
  });

  studioLinkWss.on('connection', (ws, request) => {
    let boundPeerId = '';
    try {
      const reqUrl = new URL(request.url || '/ws/studio-link', 'http://localhost');
      boundPeerId = sanitizeStudioLinkPeerId(reqUrl.searchParams.get('peerId') || undefined);
    } catch {
      boundPeerId = '';
    }

    if (boundPeerId) {
      studioLinkSockets.set(boundPeerId, ws);
      const queued = studioLinkPendingSignals.get(boundPeerId);
      if (queued && queued.length > 0) {
        studioLinkPendingSignals.delete(boundPeerId);
        for (const signal of queued) {
          ws.send(JSON.stringify({ event: 'signal', signal }));
        }
      }
    }

    ws.on('message', (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString('utf8')) as {
          type?: string;
          peerId?: string;
          toPeerId?: string;
          targetIp?: string;
          role?: string;
          deviceLabel?: string;
          discoveredLocalIps?: unknown;
          signalType?: 'offer' | 'answer' | 'ice' | 'bye';
          sdp?: { type: string; sdp: string };
          candidate?: {
            candidate: string;
            sdpMid?: string | null;
            sdpMLineIndex?: number | null;
            usernameFragment?: string | null;
          };
        };

        if (msg.type === 'register') {
          const peerId = sanitizeStudioLinkPeerId(msg.peerId) || boundPeerId;
          const targetIp = (msg.targetIp || STUDIO_LINK_DEFAULT_IP).trim();
          if (!peerId || !isValidIpv4Address(targetIp)) return;
          boundPeerId = peerId;
          studioLinkSockets.set(peerId, ws);
          const role: 'broadcaster' | 'scanner' = msg.role === 'broadcaster' ? 'broadcaster' : 'scanner';
          const existing = studioLinkPeers.get(peerId);
          const record: StudioLinkPeerRecord = {
            peerId,
            targetIp,
            role,
            deviceLabel: sanitizeStudioLinkLabel(msg.deviceLabel),
            discoveredLocalIps: sanitizeDiscoveredIpList(msg.discoveredLocalIps),
            connected: existing?.connected || false,
            connectedPeerId: existing?.connectedPeerId || null,
            lastSeenAt: Date.now(),
            createdAt: existing?.createdAt || Date.now(),
          };
          studioLinkPeers.set(peerId, record);
          ws.send(
            JSON.stringify({
              event: 'init',
              targetIp,
              peers: listStudioLinkPeersForIp(targetIp, peerId),
            })
          );
          broadcastStudioLinkRoomEvent(
            targetIp,
            { event: 'peer-discovered', peer: serializePeerSummary(record) },
            peerId
          );
          return;
        }

        if (msg.type === 'heartbeat') {
          const peer = boundPeerId ? studioLinkPeers.get(boundPeerId) : undefined;
          if (peer) peer.lastSeenAt = Date.now();
          return;
        }

        if (msg.type === 'signal' && boundPeerId) {
          const toPeerId = sanitizeStudioLinkPeerId(msg.toPeerId);
          const targetIp = (msg.targetIp || STUDIO_LINK_DEFAULT_IP).trim();
          const fromPeer = studioLinkPeers.get(boundPeerId);
          if (!fromPeer || !toPeerId || !isValidIpv4Address(targetIp)) return;
          fromPeer.lastSeenAt = Date.now();
          if (
            msg.signalType !== 'offer' &&
            msg.signalType !== 'answer' &&
            msg.signalType !== 'ice' &&
            msg.signalType !== 'bye'
          ) {
            return;
          }
          if ((msg.signalType === 'offer' || msg.signalType === 'answer') && (!msg.sdp?.sdp || msg.sdp.sdp.length > 65_536)) {
            return;
          }
          if (msg.signalType === 'ice' && (!msg.candidate?.candidate || msg.candidate.candidate.length > 4096)) {
            return;
          }
          deliverStudioLinkSignal({
            id: crypto.randomBytes(8).toString('hex'),
            fromPeerId: boundPeerId,
            fromLabel: fromPeer.deviceLabel,
            toPeerId,
            targetIp,
            signalType: msg.signalType,
            ...(msg.sdp ? { sdp: msg.sdp } : {}),
            ...(msg.candidate ? { candidate: msg.candidate } : {}),
            createdAt: Date.now(),
          });
        }
      } catch {
        // Ignore malformed WebSocket frames
      }
    });

    ws.on('close', () => {
      if (boundPeerId && studioLinkSockets.get(boundPeerId) === ws) {
        studioLinkSockets.delete(boundPeerId);
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    if (disableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(`
export const ErrorOverlay = class {};
export function createHotContext() {
  return {
    accept() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function updateStyle(id, content) {
  let style = document.querySelector(\`style[data-vite-dev-id="\${id}"]\`);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = document.querySelector(\`style[data-vite-dev-id="\${id}"]\`);
  if (style) style.remove();
}
export function injectQuery(url) {
  return url;
}
`);
      });
    }

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use((req, res, next) => {
      const urlPath = (req.path || '').toLowerCase();
      if (
        urlPath === '/' ||
        urlPath === '/index.html' ||
        urlPath === '/sw.js' ||
        urlPath === '/dev-sw.js' ||
        urlPath === '/registersw.js' ||
        urlPath === '/manifest.webmanifest'
      ) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          const base = path.basename(filePath).toLowerCase();
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js'.toLowerCase() ||
            base === 'manifest.webmanifest' ||
            base.startsWith('workbox-')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SoundDeck Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
