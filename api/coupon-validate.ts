import { loadServerCatalog, resolveAllowedCorsOrigin } from './_lib/catalogCore.js';
import { fetchAndValidateCouponServer, isCouponValidationFailure } from './_lib/coupons.js';
import { computeOrderPricing } from './_lib/pricing.js';
import { isServiceAccountConfigured } from './_lib/serviceAccount.js';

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

const ipWindowMap = new Map<string, number[]>();
const RATE_WINDOW_MS = 5 * 60 * 1000;
const MAX_CHECKS_PER_WINDOW = 25;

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

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const timestamps = (ipWindowMap.get(ip) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (timestamps.length >= MAX_CHECKS_PER_WINDOW) {
    ipWindowMap.set(ip, timestamps);
    const oldest = timestamps[0] || now;
    return {
      allowed: false,
      retryAfterSec: Math.max(10, Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000)),
    };
  }
  timestamps.push(now);
  ipWindowMap.set(ip, timestamps);
  if (ipWindowMap.size > 2000) {
    for (const [k, v] of ipWindowMap.entries()) {
      const fresh = v.filter((ts) => now - ts < RATE_WINDOW_MS);
      if (fresh.length === 0) ipWindowMap.delete(k);
      else ipWindowMap.set(k, fresh);
    }
  }
  return { allowed: true };
}

export function resetCouponValidateStateForTesting(): void {
  ipWindowMap.clear();
}

export default async function handler(req: ApiRequestLike, res: ApiResponseLike) {
  const origin = resolveAllowedCorsOrigin(getHeader(req.headers, 'origin'));
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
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

  if (!isServiceAccountConfigured()) {
    res.status(503).send(
      JSON.stringify({
        ok: false,
        errorCode: 'coupons-unavailable',
        error: 'Cupones no disponibles por ahora',
      })
    );
    return;
  }

  const rate = checkRateLimit(getClientIp(req));
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec || 60));
    res.status(429).send(
      JSON.stringify({
        ok: false,
        errorCode: 'rate-limited',
        error: 'Demasiados intentos. Espera un momento e intenta de nuevo.',
      })
    );
    return;
  }

  let body: { code?: unknown; subtotal?: unknown; city?: unknown };
  try {
    if (typeof req.body === 'string') {
      body = JSON.parse(req.body);
    } else if (req.body && typeof req.body === 'object') {
      body = req.body as { code?: unknown; subtotal?: unknown; city?: unknown };
    } else {
      res.status(400).send(JSON.stringify({ ok: false, error: 'Solicitud inválida' }));
      return;
    }
  } catch {
    res.status(400).send(JSON.stringify({ ok: false, error: 'JSON inválido' }));
    return;
  }

  const subtotal = Math.max(0, Math.round(Number(body.subtotal) || 0));
  const city = String(body.city || 'Barranquilla').trim().slice(0, 80);

  const validation = await fetchAndValidateCouponServer(body.code, subtotal);
  if (isCouponValidationFailure(validation)) {
    res.status(validation.status).send(
      JSON.stringify({
        ok: false,
        errorCode: validation.errorCode,
        error: validation.error,
      })
    );
    return;
  }

  const catalog = await loadServerCatalog().catch(() => null);
  const pricing = computeOrderPricing({
    subtotal,
    city,
    settings: catalog?.settings || null,
    coupon: validation.coupon,
  });

  res.status(200).send(
    JSON.stringify({
      ok: true,
      coupon: {
        code: validation.coupon.code,
        type: validation.coupon.type,
        value: validation.coupon.value,
        minSubtotal: validation.coupon.minSubtotal,
        ...(validation.coupon.expiresAt ? { expiresAt: validation.coupon.expiresAt } : {}),
      },
      pricing,
    })
  );
}
