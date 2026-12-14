const FIRESTORE_PROJECT_ID = 'turing-valor-007pf';
const FIRESTORE_DATABASE_ID =
  'ai-studio-dulzaratiendadem-a5afeb1e-af60-4534-9811-a82e4d0c9908';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIRESTORE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents`;

const CATALOG_CACHE_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours in-memory cache per warm serverless instance

const PRIVATE_PRODUCT_FIELDS = new Set([
  'supplierCost',
  'supplierStatus',
  'supplierName',
  'source',
  'physicalStockBackup',
]);

interface ApiRequestLike {
  method?: string;
}

interface ApiResponseLike {
  status: (code: number) => ApiResponseLike;
  setHeader: (name: string, value: string) => void;
  send: (body: string) => void;
}

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  nullValue?: null;
  timestampValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}

interface FirestoreRunQueryRow {
  document?: FirestoreDocument;
}

interface CachedCatalogPayload {
  products: Record<string, unknown>[];
  brands: Record<string, unknown>[];
  categories: Record<string, unknown>[];
  settings: Record<string, unknown> | null;
  fetchedAt: number;
}

let cachedPayload: CachedCatalogPayload | null = null;
let inflightRefresh: Promise<{ payload: CachedCatalogPayload; stale: boolean } | null> | null =
  null;

function decodeFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val && val.stringValue !== undefined) return val.stringValue;
  if ('booleanValue' in val && val.booleanValue !== undefined) return val.booleanValue;
  if ('integerValue' in val && val.integerValue !== undefined) {
    const num = Number(val.integerValue);
    return Number.isFinite(num) ? num : 0;
  }
  if ('doubleValue' in val && val.doubleValue !== undefined) return val.doubleValue;
  if ('timestampValue' in val && val.timestampValue !== undefined) return val.timestampValue;
  if ('nullValue' in val) return null;
  if (val.arrayValue) {
    const items = val.arrayValue.values || [];
    return items.map((entry) => decodeFirestoreValue(entry));
  }
  if (val.mapValue) {
    const fields = val.mapValue.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      const decoded = decodeFirestoreValue(v);
      if (decoded !== undefined) {
        out[k] = decoded;
      }
    }
    return out;
  }
  return undefined;
}

function decodeDocument(
  doc: FirestoreDocument,
  stripPrivateFields = false
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const docId = doc.name ? doc.name.split('/').pop() || '' : '';
  const fields = doc.fields || {};
  for (const [key, val] of Object.entries(fields)) {
    if (stripPrivateFields && PRIVATE_PRODUCT_FIELDS.has(key)) continue;
    const decoded = decodeFirestoreValue(val);
    if (decoded !== undefined) {
      out[key] = decoded;
    }
  }
  if (!out.id && docId) {
    out.id = docId;
  }
  return out;
}

async function fetchCollection(
  collectionName: string,
  maxLimit: number
): Promise<{ docs: FirestoreDocument[]; ok: boolean }> {
  // Attempt once + 1 quick retry for cold-start/5xx blips (never retry 429/403 quota/permission errors)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      // Firestore Enterprise requires POST :runQuery for public unauthenticated collection reads
      // (GET /documents/{collection} returns 403 PERMISSION_DENIED even when allow list: if true).
      const res = await fetch(`${FIRESTORE_BASE}:runQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: collectionName }],
            limit: maxLimit,
          },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        if (attempt === 0 && res.status >= 500) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        return { docs: [], ok: false };
      }
      const rows = (await res.json()) as FirestoreRunQueryRow[];
      const docs: FirestoreDocument[] = [];
      if (Array.isArray(rows)) {
        for (const row of rows) {
          if (row && row.document) {
            docs.push(row.document);
          }
        }
      }
      return { docs, ok: true };
    } catch {
      clearTimeout(timer);
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      return { docs: [], ok: false };
    }
  }
  return { docs: [], ok: false };
}

async function fetchStoreSettings(): Promise<{
  doc: Record<string, unknown> | null;
  ok: boolean;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`${FIRESTORE_BASE}/settings/store`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 404) {
      return { doc: null, ok: true };
    }
    if (!res.ok) {
      return { doc: null, ok: false };
    }
    const raw = (await res.json()) as FirestoreDocument;
    return { doc: decodeDocument(raw, false), ok: true };
  } catch {
    clearTimeout(timer);
    return { doc: null, ok: false };
  }
}

async function loadCatalogSnapshot(): Promise<{
  payload: CachedCatalogPayload;
  stale: boolean;
} | null> {
  const now = Date.now();
  if (cachedPayload && now - cachedPayload.fetchedAt < CATALOG_CACHE_TTL_MS) {
    return { payload: cachedPayload, stale: false };
  }

  if (inflightRefresh) {
    return inflightRefresh;
  }

  inflightRefresh = (async () => {
    try {
      const [productsRes, brandsRes, categoriesRes, settingsRes] = await Promise.all([
        fetchCollection('products', 500),
        fetchCollection('brands', 200),
        fetchCollection('categories', 200),
        fetchStoreSettings(),
      ]);

      const allCoreOk = productsRes.ok && brandsRes.ok && categoriesRes.ok;

      if (allCoreOk) {
        const nextPayload: CachedCatalogPayload = {
          products: productsRes.docs.map((d) => decodeDocument(d, true)),
          brands: brandsRes.docs.map((d) => decodeDocument(d, false)),
          categories: categoriesRes.docs.map((d) => decodeDocument(d, false)),
          settings: settingsRes.ok ? settingsRes.doc : cachedPayload?.settings ?? null,
          fetchedAt: Date.now(),
        };
        cachedPayload = nextPayload;
        return { payload: nextPayload, stale: false };
      }

      // If Firestore hit quota (429) or transient error, preserve last known good snapshot
      if (cachedPayload) {
        return { payload: cachedPayload, stale: true };
      }

      // Partial recovery: if at least products or brands loaded cleanly, return them as uncached fallback
      if (productsRes.ok || brandsRes.ok || categoriesRes.ok) {
        return {
          payload: {
            products: productsRes.ok
              ? productsRes.docs.map((d) => decodeDocument(d, true))
              : [],
            brands: brandsRes.ok
              ? brandsRes.docs.map((d) => decodeDocument(d, false))
              : [],
            categories: categoriesRes.ok
              ? categoriesRes.docs.map((d) => decodeDocument(d, false))
              : [],
            settings: settingsRes.ok ? settingsRes.doc : null,
            fetchedAt: Date.now(),
          },
          stale: true,
        };
      }

      return null;
    } finally {
      inflightRefresh = null;
    }
  })();

  return inflightRefresh;
}

export default async function handler(
  req: ApiRequestLike,
  res: ApiResponseLike
) {
  // Public read-only catalog (contains zero PII or private inventory fields).
  // Allow cross-origin GET/HEAD so preview environments reuse this cached CDN snapshot instead of querying Firestore.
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

  const result = await loadCatalogSnapshot();

  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (!result) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(503).send(JSON.stringify({ ok: false, error: 'Catalog temporarily unavailable' }));
    return;
  }

  // Browser caches for 5 minutes + Edge CDN caches for 4 hours + serves stale while revalidating for 24 hours,
  // keeping daily Firestore Read Units ultra-low (~6 refreshes/day total) across all visitors, crawlers, and previews.
  if (result.stale) {
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=1800');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=14400, stale-while-revalidate=86400');
  }

  res.status(200).send(
    JSON.stringify({
      ok: true,
      stale: result.stale,
      fetchedAt: result.payload.fetchedAt,
      products: result.payload.products,
      brands: result.payload.brands,
      categories: result.payload.categories,
      settings: result.payload.settings,
    })
  );
}
