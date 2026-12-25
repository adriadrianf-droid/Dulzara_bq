import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildServiceAccountJwt,
  getServerAuthMode,
  getServiceAccountAuthHeader,
  isServiceAccountConfigured,
  resetServiceAccountCacheForTesting,
} from '../../api/_lib/serviceAccount';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const SAMPLE_SA = {
  type: 'service_account',
  project_id: 'demo-dulzara',
  client_email: 'dulzara-bot@demo-dulzara.iam.gserviceaccount.com',
  private_key: privateKey,
  token_uri: 'https://oauth2.googleapis.com/token',
};

describe('serviceAccount helper', () => {
  const originalSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const originalBotEmail = process.env.FIREBASE_SERVER_BOT_EMAIL;
  const originalBotPass = process.env.FIREBASE_SERVER_BOT_PASSWORD;
  const originalWebApiKey = process.env.FIREBASE_WEB_API_KEY;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    delete process.env.FIREBASE_SERVER_BOT_EMAIL;
    delete process.env.FIREBASE_SERVER_BOT_PASSWORD;
    delete process.env.FIREBASE_WEB_API_KEY;
    resetServiceAccountCacheForTesting();
  });

  afterEach(() => {
    if (originalSa === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = originalSa;
    if (originalBotEmail === undefined) delete process.env.FIREBASE_SERVER_BOT_EMAIL;
    else process.env.FIREBASE_SERVER_BOT_EMAIL = originalBotEmail;
    if (originalBotPass === undefined) delete process.env.FIREBASE_SERVER_BOT_PASSWORD;
    else process.env.FIREBASE_SERVER_BOT_PASSWORD = originalBotPass;
    if (originalWebApiKey === undefined) delete process.env.FIREBASE_WEB_API_KEY;
    else process.env.FIREBASE_WEB_API_KEY = originalWebApiKey;
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('returns false and empty header when no server credentials are configured', async () => {
    expect(isServiceAccountConfigured()).toBe(false);
    expect(getServerAuthMode()).toBe('none');
    expect(await getServiceAccountAuthHeader()).toEqual({});
  });

  it('accepts both raw JSON and base64-encoded service account JSON', () => {
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify(SAMPLE_SA);
    expect(isServiceAccountConfigured()).toBe(true);
    expect(getServerAuthMode()).toBe('service_account');

    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = Buffer.from(
      JSON.stringify(SAMPLE_SA),
      'utf8'
    ).toString('base64');
    expect(isServiceAccountConfigured()).toBe(true);
    expect(getServerAuthMode()).toBe('service_account');

    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = 'not-valid-json';
    expect(isServiceAccountConfigured()).toBe(false);
    expect(getServerAuthMode()).toBe('none');
  });

  it('signs a valid RS256 JWT verifiable with the corresponding public key', () => {
    const nowSec = 1_760_000_000;
    const jwt = buildServiceAccountJwt(SAMPLE_SA, nowSec);
    const parts = jwt.split('.');
    expect(parts).toHaveLength(3);

    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));

    expect(header).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(payload.iss).toBe(SAMPLE_SA.client_email);
    expect(payload.scope).toBe('https://www.googleapis.com/auth/datastore');
    expect(payload.aud).toBe('https://oauth2.googleapis.com/token');
    expect(payload.iat).toBe(nowSec);
    expect(payload.exp).toBe(nowSec + 3600);

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const isValid = verifier.verify(publicKey, Buffer.from(sigB64, 'base64url'));
    expect(isValid).toBe(true);
  });

  it('exchanges JWT for access token and caches it across calls', async () => {
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify(SAMPLE_SA);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ access_token: 'tok-test-123', expires_in: 3600 }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const first = await getServiceAccountAuthHeader();
    const second = await getServiceAccountAuthHeader();

    expect(first).toEqual({ Authorization: 'Bearer tok-test-123' });
    expect(second).toEqual({ Authorization: 'Bearer tok-test-123' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://oauth2.googleapis.com/token');
    expect(init.method).toBe('POST');
    expect(String(init.body)).toContain(
      'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer'
    );
  });

  it('supports least-privilege Firebase Auth bot credentials with trimming and token caching', async () => {
    process.env.FIREBASE_SERVER_BOT_EMAIL = ' bot-pedidos@dulzara.app ';
    process.env.FIREBASE_SERVER_BOT_PASSWORD = 'super-strong-password-123\n';
    process.env.FIREBASE_WEB_API_KEY = 'test-web-api-key';

    expect(isServiceAccountConfigured()).toBe(true);
    expect(getServerAuthMode()).toBe('firebase_bot');

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ idToken: 'firebase-id-tok-456', expiresIn: '3600' }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const first = await getServiceAccountAuthHeader();
    const second = await getServiceAccountAuthHeader();

    expect(first).toEqual({ Authorization: 'Bearer firebase-id-tok-456' });
    expect(second).toEqual({ Authorization: 'Bearer firebase-id-tok-456' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=test-web-api-key'
    );
    expect(JSON.parse(String(init.body))).toEqual({
      email: 'bot-pedidos@dulzara.app',
      password: 'super-strong-password-123',
      returnSecureToken: true,
    });

    // Service Account JSON takes precedence if both modes are configured
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify(SAMPLE_SA);
    expect(getServerAuthMode()).toBe('service_account');
  });
});
