import { resolveAllowedCorsOrigin, verifyAdminFirebaseToken } from './_lib/catalogCore.js';
import {
  type IntegrityOrderLike,
  isOrderIntegritySecretConfigured,
  verifyOrderIntegrity,
  type OrderIntegrityVerificationResult,
} from './_lib/orderIntegrity.js';

interface ApiRequestLike {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
  socket?: { remoteAddress?: string };
}

interface ApiResponseLike {
  status: (code: number) => ApiResponseLike;
  setHeader: (name: string, value: string) => void;
  send: (body: string) => void;
}

function getHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string
): string {
  if (!headers) return '';
  const val = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0] || '';
  return val || '';
}

function getClientIp(req: ApiRequestLike): string {
  const fwd = getHeader(req.headers, 'x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = getHeader(req.headers, 'x-real-ip');
  if (realIp) return realIp.trim();
  return req.socket?.remoteAddress || 'unknown';
}

const MAX_ORDERS_PER_VERIFY_BATCH = 500;
const MAX_VERIFY_BODY_BYTES = 1024 * 1024; // 1 MiB (safely fits 500-order admin batch, blocks floods)
const VERIFY_RATE_WINDOW_MS = 60 * 1000;
const MAX_VERIFY_REQUESTS_PER_WINDOW = 60;
const verifyIpWindowMap = new Map<string, number[]>();

function checkVerifyRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const timestamps = (verifyIpWindowMap.get(ip) || []).filter(
    (ts) => now - ts < VERIFY_RATE_WINDOW_MS
  );
  if (timestamps.length >= MAX_VERIFY_REQUESTS_PER_WINDOW) {
    verifyIpWindowMap.set(ip, timestamps);
    const oldest = timestamps[0] || now;
    return {
      allowed: false,
      retryAfterSec: Math.max(5, Math.ceil((VERIFY_RATE_WINDOW_MS - (now - oldest)) / 1000)),
    };
  }
  timestamps.push(now);
  verifyIpWindowMap.set(ip, timestamps);
  if (verifyIpWindowMap.size > 2000) {
    for (const [key, list] of verifyIpWindowMap.entries()) {
      const fresh = list.filter((ts) => now - ts < VERIFY_RATE_WINDOW_MS);
      if (fresh.length === 0) verifyIpWindowMap.delete(key);
      else verifyIpWindowMap.set(key, fresh);
    }
  }
  return { allowed: true };
}

export function resetVerifyOrdersStateForTesting(): void {
  verifyIpWindowMap.clear();
}

/**
 * Authenticated Admin Order Integrity Verification Endpoint.
 * Verifies canonical HMAC-SHA256 `integrityTag` signatures strictly on the server
 * so admin UI never trusts client-declared `verificationStatus` and never receives any secret.
 */
export default async function handler(req: ApiRequestLike, res: ApiResponseLike) {
  const origin = resolveAllowedCorsOrigin(getHeader(req.headers, 'origin'));
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.status(405).send(JSON.stringify({ ok: false, error: 'Method not allowed' }));
    return;
  }

  // Anti-bot Content-Type check before auth/IdentityToolkit calls
  const contentType = getHeader(req.headers, 'content-type').toLowerCase();
  if (
    (contentType && !contentType.includes('application/json')) ||
    (!contentType && typeof req.body === 'string')
  ) {
    res.status(415).send(JSON.stringify({ ok: false, error: 'Unsupported Media Type' }));
    return;
  }

  // Per-IP rate limit before calling Google IdentityToolkit
  const rateCheck = checkVerifyRateLimit(getClientIp(req));
  if (!rateCheck.allowed) {
    res.setHeader('Retry-After', String(rateCheck.retryAfterSec || 30));
    res.status(429).send(JSON.stringify({ ok: false, error: 'Too many requests' }));
    return;
  }

  // Reject unauthenticated requests locally before inspecting body or calling IdentityToolkit
  const authHeader = getHeader(req.headers, 'authorization').trim();
  if (!authHeader || !/^Bearer\s+\S+$/i.test(authHeader)) {
    res.status(401).send(JSON.stringify({ ok: false, error: 'Unauthorized' }));
    return;
  }

  // Payload size guard before parsing/verifying
  let bodyObj: { orders?: IntegrityOrderLike[] } = {};
  try {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_VERIFY_BODY_BYTES) {
        res.status(413).send(JSON.stringify({ ok: false, error: 'Payload too large' }));
        return;
      }
      bodyObj = JSON.parse(req.body) as { orders?: IntegrityOrderLike[] };
    } else if (req.body && typeof req.body === 'object') {
      const serializedSize = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
      if (serializedSize > MAX_VERIFY_BODY_BYTES) {
        res.status(413).send(JSON.stringify({ ok: false, error: 'Payload too large' }));
        return;
      }
      bodyObj = req.body as { orders?: IntegrityOrderLike[] };
    }
  } catch {
    res.status(400).send(JSON.stringify({ ok: false, error: 'Malformed JSON body' }));
    return;
  }

  if (!Array.isArray(bodyObj.orders)) {
    res.status(400).send(JSON.stringify({ ok: false, error: 'Missing orders array' }));
    return;
  }

  const authCheck = await verifyAdminFirebaseToken(authHeader);
  if (!authCheck.ok) {
    res.status(401).send(JSON.stringify({ ok: false, error: 'Unauthorized' }));
    return;
  }

  const boundedOrders = bodyObj.orders.slice(0, MAX_ORDERS_PER_VERIFY_BATCH);
  const secretConfigured = isOrderIntegritySecretConfigured();
  const results: Record<string, OrderIntegrityVerificationResult> = {};

  for (const order of boundedOrders) {
    const id = String(order?.id || '').trim();
    if (!id) continue;
    results[id] = verifyOrderIntegrity(order);
  }

  res.status(200).send(
    JSON.stringify({
      ok: true,
      secretConfigured,
      results,
    })
  );
}
