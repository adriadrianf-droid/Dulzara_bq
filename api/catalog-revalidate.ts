import {
  loadServerCatalog,
  publishPersistentCatalogBackup,
  resolveAllowedCorsOrigin,
  verifyAdminFirebaseToken,
} from './_lib/catalogCore.js';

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

const REVALIDATE_MIN_INTERVAL_MS = 10 * 1000;
let lastRevalidateAt = 0;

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

  const now = Date.now();
  const bodyObj =
    typeof req.body === 'string'
      ? (() => {
          try {
            return JSON.parse(req.body) as Record<string, unknown>;
          } catch {
            return {};
          }
        })()
      : (req.body as Record<string, unknown> | undefined) || {};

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
    })
  );
}
