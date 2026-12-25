import crypto from 'node:crypto';

interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
  token_uri?: string;
  project_id?: string;
}

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
  credentialFingerprint: string;
}

const TOKEN_SCOPE = 'https://www.googleapis.com/auth/datastore';
const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const REFRESH_MARGIN_MS = 5 * 60 * 1000; // Refresh 5 minutes before expiry

let cachedToken: CachedToken | null = null;

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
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
      return { client_email: clientEmail, private_key: privateKey, token_uri: tokenUri, project_id: projectId };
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

/**
 * Returns true if `FIREBASE_SERVICE_ACCOUNT_JSON` is present and parses as valid service-account JSON.
 * Never exposes credential material.
 */
export function isServiceAccountConfigured(): boolean {
  return getConfiguredCredentials() !== null;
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

/**
 * Exchanges the configured service account key for a cached OAuth2 bearer token
 * and returns an `Authorization` header map. Returns `{}` when not configured.
 */
export async function getServiceAccountAuthHeader(): Promise<Record<string, string>> {
  const credentials = getConfiguredCredentials();
  if (!credentials) return {};

  const fingerprint = crypto
    .createHash('sha256')
    .update(`${credentials.client_email}:${credentials.private_key.slice(0, 80)}:${credentials.private_key.length}`)
    .digest('hex');

  const nowMs = Date.now();
  if (
    cachedToken &&
    cachedToken.credentialFingerprint === fingerprint &&
    nowMs < cachedToken.expiresAtMs - REFRESH_MARGIN_MS
  ) {
    return { Authorization: `Bearer ${cachedToken.accessToken}` };
  }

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
