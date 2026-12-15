import { loadServerCatalog } from './_lib/catalogCore.js';

interface ApiRequestLike {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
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

export default async function handler(req: ApiRequestLike, res: ApiResponseLike) {
  // Public read-only catalog (contains zero PII or private inventory fields).
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.status(204).send('');
    return;
  }

  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.status(405).send(JSON.stringify({ ok: false, error: 'Method not allowed' }));
    return;
  }

  const result = await loadServerCatalog({ preferSharedBackupOnColdStart: true });

  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (!result) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(503).send(JSON.stringify({ ok: false, error: 'Catalog temporarily unavailable' }));
    return;
  }

  const etag = `W/"${result.checksum.slice(0, 24)}"`;
  res.setHeader('ETag', etag);

  // Controlled Edge caching:
  // - 10-min s-maxage paired with the 1-RU settings sentinel + cold-start backup check in catalogCore
  //   keeps Firestore reads near zero across thousands of visitors while admin edits propagate quickly.
  // - 24-hour stale-while-revalidate + stale-if-error shields visitors during Firestore outages or quota exhaustion.
  if (result.stale) {
    res.setHeader(
      'Cache-Control',
      'public, max-age=60, s-maxage=180, stale-while-revalidate=86400, stale-if-error=86400'
    );
  } else {
    res.setHeader(
      'Cache-Control',
      'public, max-age=120, s-maxage=600, stale-while-revalidate=86400, stale-if-error=86400'
    );
  }

  const ifNoneMatch = getHeader(req.headers, 'if-none-match');
  if (ifNoneMatch && ifNoneMatch === etag) {
    res.status(304).send('');
    return;
  }

  res.status(200).send(
    JSON.stringify({
      ok: true,
      stale: result.stale,
      source: result.source,
      version: result.version,
      checksum: result.checksum,
      generatedAt: result.generatedAt,
      fetchedAt: result.fetchedAt,
      products: result.products,
      brands: result.brands,
      categories: result.categories,
      settings: result.settings,
    })
  );
}
