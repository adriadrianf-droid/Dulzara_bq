import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
  token_uri?: string;
  project_id?: string;
}

interface FirebaseBotCredentials {
  email: string;
  password: string;
  apiKey: string;
}

export type ServerAuthMode = 'service_account' | 'firebase_bot' | 'none';

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
  credentialFingerprint: string;
}

const TOKEN_SCOPE = 'https://www.googleapis.com/auth/datastore';
const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const IDENTITY_TOOLKIT_SIGNIN_BASE =
  'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword';
const DEFAULT_FIREBASE_WEB_API_KEY = 'AIzaSyAKbZM-TzZLRl7e-N136iCxMvy9SUNOFRw';
const REFRESH_MARGIN_MS = 5 * 60 * 1000; // Refresh 5 minutes before expiry

let cachedToken: CachedToken | null = null;
let cachedAppletApiKey: string | null | undefined;

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function resolveFirebaseWebApiKey(): string {
  const fromEnv = String(process.env.FIREBASE_WEB_API_KEY || '').trim();
  if (fromEnv) return fromEnv;

  if (cachedAppletApiKey === undefined) {
    cachedAppletApiKey = null;
    try {
      const moduleDir = path.dirname(fileURLToPath(import.meta.url));
      const cfgPath = path.resolve(moduleDir, '..', '..', 'firebase-applet-config.json');
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: unknown };
        const key = String(parsed?.apiKey || '').trim();
        if (key) cachedAppletApiKey = key;
      }
    } catch {
      cachedAppletApiKey = null;
    }
  }

  return cachedAppletApiKey || DEFAULT_FIREBASE_WEB_API_KEY;
}

function parseServiceAccountCredentials(raw: string): ServiceAccountCredentials | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const candidates: string[] = [trimmed];
  if (!trimmed.startsWith('{')) {
    try {
      const decoded = Buffer.from(trimmed, 'base64').toString('utf8').trim();
      if (decoded.startsWith('{')) candidates.unshift(decoded);
    } catch {
      // Ignore invalid base64
    }
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>;
      const clientEmail = String(parsed?.client_email || '').trim();
      let privateKey = String(parsed?.private_key || '').trim();
      if (privateKey.includes('\\n')) {
        privateKey = privateKey.replace(/\\n/g, '\n');
      }
      if (!clientEmail || !privateKey.includes('BEGIN')) continue;
      const tokenUri = String(parsed?.token_uri || '').trim() || DEFAULT_TOKEN_URI;
      const projectId = String(parsed?.project_id || '').trim() || undefined;
      return {
        client_email: clientEmail,
        private_key: privateKey,
        token_uri: tokenUri,
        project_id: projectId,
      };
    } catch {
      // Try next candidate
    }
  }

  return null;
}

function getConfiguredCredentials(): ServiceAccountCredentials | null {
  const raw = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  return parseServiceAccountCredentials(raw);
}

function getConfiguredBotCredentials(): FirebaseBotCredentials | null {
  const email = String(process.env.FIREBASE_SERVER_BOT_EMAIL || '').trim();
  const password = String(process.env.FIREBASE_SERVER_BOT_PASSWORD || '').trim();
  if (!email || !email.includes('@') || password.length < 6) return null;
  const apiKey = resolveFirebaseWebApiKey();
  if (!apiKey) return null;
  return { email, password, apiKey };
}

/**
 * Reports which server-side Firestore authentication mode is configured.
 * Prioritizes GCP Service Account IAM JSON, falling back to least-privilege Firebase Auth bot credentials.
 */
export function getServerAuthMode(): ServerAuthMode {
  if (getConfiguredCredentials() !== null) return 'service_account';
  if (getConfiguredBotCredentials() !== null) return 'firebase_bot';
  return 'none';
}

/**
 * Returns true if either `FIREBASE_SERVICE_ACCOUNT_JSON` or least-privilege Firebase Auth bot
 * credentials (`FIREBASE_SERVER_BOT_EMAIL` + `FIREBASE_SERVER_BOT_PASSWORD`) are configured.
 * Never exposes credential material.
 */
export function isServiceAccountConfigured(): boolean {
  return getServerAuthMode() !== 'none';
}

/**
 * Builds an RS256-signed OAuth2 JWT assertion for Google Cloud Firestore REST calls.
 * Exported for unit testing.
 */
export function buildServiceAccountJwt(
  credentials: ServiceAccountCredentials,
  nowSec: number = Math.floor(Date.now() / 1000)
): string {
  const tokenUri = credentials.token_uri || DEFAULT_TOKEN_URI;
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: credentials.client_email,
      scope: TOKEN_SCOPE,
      aud: tokenUri,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(credentials.private_key);
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

export function resetServiceAccountCacheForTesting(): void {
  cachedToken = null;
}

async function exchangeServiceAccountToken(
  credentials: ServiceAccountCredentials,
  fingerprint: string,
  nowMs: number
): Promise<Record<string, string>> {
  const tokenUri = credentials.token_uri || DEFAULT_TOKEN_URI;
  const assertion = buildServiceAccountJwt(credentials, Math.floor(nowMs / 1000));
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  }).toString();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`Service account token exchange failed with HTTP ${res.status}`);
    }

    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    const accessToken = String(data?.access_token || '').trim();
    if (!accessToken) {
      throw new Error('Service account token response missing access_token');
    }
    const expiresInSec = Number(data?.expires_in);
    const validForMs =
      Number.isFinite(expiresInSec) && expiresInSec > 60 ? expiresInSec * 1000 : 3600 * 1000;

    cachedToken = {
      accessToken,
      expiresAtMs: Date.now() + validForMs,
      credentialFingerprint: fingerprint,
    };
    return { Authorization: `Bearer ${accessToken}` };
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

async function exchangeFirebaseBotToken(
  credentials: FirebaseBotCredentials,
  fingerprint: string
): Promise<Record<string, string>> {
  const url = `${IDENTITY_TOOLKIT_SIGNIN_BASE}?key=${encodeURIComponent(credentials.apiKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: credentials.email,
        password: credentials.password,
        returnSecureToken: true,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`Firebase server bot sign-in failed with HTTP ${res.status}`);
    }

    const data = (await res.json()) as { idToken?: string; expiresIn?: string | number };
    const idToken = String(data?.idToken || '').trim();
    if (!idToken) {
      throw new Error('Firebase server bot response missing idToken');
    }
    const expiresInSec = Number(data?.expiresIn);
    const validForMs =
      Number.isFinite(expiresInSec) && expiresInSec > 60 ? expiresInSec * 1000 : 3600 * 1000;

    cachedToken = {
      accessToken: idToken,
      expiresAtMs: Date.now() + validForMs,
      credentialFingerprint: fingerprint,
    };
    return { Authorization: `Bearer ${idToken}` };
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

/**
 * Exchanges configured server credentials (Service Account JSON or least-privilege Firebase Auth
 * bot) for a cached bearer token and returns an `Authorization` header map.
 * Returns `{}` when neither credential mode is configured.
 */
export async function getServiceAccountAuthHeader(): Promise<Record<string, string>> {
  const nowMs = Date.now();
  const saCredentials = getConfiguredCredentials();
  if (saCredentials) {
    const fingerprint = crypto
      .createHash('sha256')
      .update(
        `sa:${saCredentials.client_email}:${saCredentials.private_key.slice(0, 80)}:${saCredentials.private_key.length}`
      )
      .digest('hex');

    if (
      cachedToken &&
      cachedToken.credentialFingerprint === fingerprint &&
      nowMs < cachedToken.expiresAtMs - REFRESH_MARGIN_MS
    ) {
      return { Authorization: `Bearer ${cachedToken.accessToken}` };
    }
    return exchangeServiceAccountToken(saCredentials, fingerprint, nowMs);
  }

  const botCredentials = getConfiguredBotCredentials();
  if (botCredentials) {
    const fingerprint = crypto
      .createHash('sha256')
      .update(`bot:${botCredentials.email}:${botCredentials.password}:${botCredentials.apiKey}`)
      .digest('hex');

    if (
      cachedToken &&
      cachedToken.credentialFingerprint === fingerprint &&
      nowMs < cachedToken.expiresAtMs - REFRESH_MARGIN_MS
    ) {
      return { Authorization: `Bearer ${cachedToken.accessToken}` };
    }
    return exchangeFirebaseBotToken(botCredentials, fingerprint);
  }

  return {};
}
