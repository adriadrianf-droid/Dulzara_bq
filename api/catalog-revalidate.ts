import {
  loadServerCatalog,
  publishPersistentCatalogBackup,
  resolveAllowedCorsOrigin,
  verifyAdminFirebaseToken,
} from './_lib/catalogCore.js';
import { getConfiguredIndexNowKey, notifyIndexNow } from './_lib/indexNow.js';
import { resolveCanonicalOrigin, SEMANTIC_HUB_LIST } from './_lib/seoAeoContent.js';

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

const REVALIDATE_MIN_INTERVAL_MS = 10 * 1000;
const MAX_REVALIDATE_BODY_BYTES = 16 * 1024; // 16 KiB cap for lightweight admin trigger payload
const REVALIDATE_RATE_WINDOW_MS = 60 * 1000;
const MAX_REVALIDATE_REQUESTS_PER_WINDOW = 20;
const revalidateIpWindowMap = new Map<string, number[]>();
let lastRevalidateAt = 0;

function checkRevalidateRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const timestamps = (revalidateIpWindowMap.get(ip) || []).filter(
    (ts) => now - ts < REVALIDATE_RATE_WINDOW_MS
  );
  if (timestamps.length >= MAX_REVALIDATE_REQUESTS_PER_WINDOW) {
    revalidateIpWindowMap.set(ip, timestamps);
    const oldest = timestamps[0] || now;
    return {
      allowed: false,
      retryAfterSec: Math.max(5, Math.ceil((REVALIDATE_RATE_WINDOW_MS - (now - oldest)) / 1000)),
    };
  }
  timestamps.push(now);
  revalidateIpWindowMap.set(ip, timestamps);
  if (revalidateIpWindowMap.size > 2000) {
    for (const [key, list] of revalidateIpWindowMap.entries()) {
      const fresh = list.filter((ts) => now - ts < REVALIDATE_RATE_WINDOW_MS);
      if (fresh.length === 0) revalidateIpWindowMap.delete(key);
      else revalidateIpWindowMap.set(key, fresh);
    }
  }
  return { allowed: true };
}

export function resetCatalogRevalidateStateForTesting(): void {
  revalidateIpWindowMap.clear();
  lastRevalidateAt = 0;
}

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

  // Strict Content-Type validation before auth/Firestore
  const contentType = getHeader(req.headers, 'content-type').toLowerCase();
  if (
    (contentType && !contentType.includes('application/json')) ||
    (!contentType && typeof req.body === 'string' && req.body.trim().length > 0)
  ) {
    res.status(415).send(JSON.stringify({ ok: false, error: 'Unsupported Media Type' }));
    return;
  }

  // Per-IP rate limit before calling IdentityToolkit or Firestore
  const rateCheck = checkRevalidateRateLimit(getClientIp(req));
  if (!rateCheck.allowed) {
    res.setHeader('Retry-After', String(rateCheck.retryAfterSec || 30));
    res.status(429).send(JSON.stringify({ ok: false, error: 'Too many requests' }));
    return;
  }

  // Reject unauthenticated requests locally before touching IdentityToolkit
  const authHeader = getHeader(req.headers, 'authorization').trim();
  if (!authHeader || !/^Bearer\s+\S+$/i.test(authHeader)) {
    res.status(401).send(JSON.stringify({ ok: false, error: 'Unauthorized' }));
    return;
  }

  // Body size limit check before parsing/auth
  let bodyObj: Record<string, unknown> = {};
  try {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_REVALIDATE_BODY_BYTES) {
        res.status(413).send(JSON.stringify({ ok: false, error: 'Payload too large' }));
        return;
      }
      bodyObj = req.body.trim() ? (JSON.parse(req.body) as Record<string, unknown>) : {};
    } else if (req.body && typeof req.body === 'object') {
      if (Buffer.byteLength(JSON.stringify(req.body), 'utf8') > MAX_REVALIDATE_BODY_BYTES) {
        res.status(413).send(JSON.stringify({ ok: false, error: 'Payload too large' }));
        return;
      }
      bodyObj = req.body as Record<string, unknown>;
    }
  } catch {
    res.status(400).send(JSON.stringify({ ok: false, error: 'Malformed JSON body' }));
    return;
  }

  const authCheck = await verifyAdminFirebaseToken(authHeader);
  if (!authCheck.ok) {
    res.status(401).send(JSON.stringify({ ok: false, error: 'Unauthorized' }));
    return;
  }

  const now = Date.now();
  const allowShrink = Boolean(bodyObj.allowShrink);
  const forceBackup = Boolean(bodyObj.forceBackup);

  if (!forceBackup && now - lastRevalidateAt < REVALIDATE_MIN_INTERVAL_MS) {
    res.status(200).send(
      JSON.stringify({
        ok: true,
        coalesced: true,
        message: 'Revalidation coalesced within cooldown window.',
      })
    );
    return;
  }

  lastRevalidateAt = now;
  const fresh = await loadServerCatalog({ forceRefresh: true, allowShrink });
  if (!fresh) {
    res.status(503).send(
      JSON.stringify({ ok: false, error: 'Unable to refresh catalog right now.' })
    );
    return;
  }

  const backupResult =
    fresh.stale || fresh.source !== 'firestore'
      ? { published: false, targets: [], skippedReason: 'stale_or_non_primary_source' }
      : await publishPersistentCatalogBackup(fresh, { force: forceBackup });

  // Non-blocking IndexNow ping (clean no-op if process.env.INDEXNOW_KEY is unset; 2s cap, never throws)
  let indexNowResult: Record<string, unknown> = {
    submitted: false,
    reason: 'missing_key',
    urlCount: 0,
  };
  if (getConfiguredIndexNowKey()) {
    try {
      const canonicalOrigin = resolveCanonicalOrigin();
      const toSlugLite = (raw: unknown): string =>
        String(raw || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '');
      const urlsToSubmit: string[] = [
        `${canonicalOrigin}/`,
        `${canonicalOrigin}/catalogo`,
        `${canonicalOrigin}/categorias`,
        `${canonicalOrigin}/marcas`,
        ...SEMANTIC_HUB_LIST.map((hub) => `${canonicalOrigin}${hub.path}`),
      ];
      for (const cat of fresh.categories.slice(0, 20)) {
        const slug = toSlugLite(cat.slug || cat.name);
        if (slug) urlsToSubmit.push(`${canonicalOrigin}/categorias/${slug}`);
      }
      for (const brand of fresh.brands.slice(0, 40)) {
        const slug = toSlugLite(brand.slug || brand.name);
        if (slug) urlsToSubmit.push(`${canonicalOrigin}/marcas/${slug}`);
      }
      for (const prod of fresh.products.slice(0, 250)) {
        const slug = toSlugLite(prod.slug || prod.name);
        if (slug) urlsToSubmit.push(`${canonicalOrigin}/productos/${slug}`);
      }
      indexNowResult = (await notifyIndexNow(
        urlsToSubmit,
        canonicalOrigin
      )) as unknown as Record<string, unknown>;
    } catch {
      indexNowResult = { submitted: false, reason: 'network_error', urlCount: 0 };
    }
  }

  res.status(200).send(
    JSON.stringify({
      ok: true,
      stale: fresh.stale,
      version: fresh.version,
      generatedAt: fresh.generatedAt,
      checksum: fresh.checksum,
      source: fresh.source,
      counts: {
        products: fresh.products.length,
        brands: fresh.brands.length,
        categories: fresh.categories.length,
      },
      backup: backupResult,
      indexNow: indexNowResult,
    })
  );
}
