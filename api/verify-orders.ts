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

const MAX_ORDERS_PER_VERIFY_BATCH = 500;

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
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.status(405).send(JSON.stringify({ ok: false, error: 'Method not allowed' }));
    return;
  }

  const authCheck = await verifyAdminFirebaseToken(getHeader(req.headers, 'authorization'));
  if (!authCheck.ok) {
    res.status(401).send(JSON.stringify({ ok: false, error: 'Unauthorized' }));
    return;
  }

  let bodyObj: { orders?: IntegrityOrderLike[] } = {};
  try {
    if (typeof req.body === 'string') {
      bodyObj = JSON.parse(req.body) as { orders?: IntegrityOrderLike[] };
    } else if (req.body && typeof req.body === 'object') {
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
