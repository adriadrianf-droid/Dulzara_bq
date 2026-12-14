const CANONICAL_ORIGIN = 'https://dulzara.vercel.app';
const FIRESTORE_PROJECT_ID = 'turing-valor-007pf';
const FIRESTORE_DATABASE_ID =
  'ai-studio-dulzaratiendadem-a5afeb1e-af60-4534-9811-a82e4d0c9908';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIRESTORE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents`;

interface ApiRequestLike {
  method?: string;
  url?: string;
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
  timestampValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
  updateTime?: string;
}

interface FirestoreRunQueryRow {
  document?: FirestoreDocument;
}

function toSlug(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getStringField(
  fields: Record<string, FirestoreValue> | undefined,
  key: string
): string {
  const val = fields?.[key];
  if (!val) return '';
  if (typeof val.stringValue === 'string') return val.stringValue;
  if (typeof val.timestampValue === 'string') return val.timestampValue;
  return '';
}

function getNumberField(
  fields: Record<string, FirestoreValue> | undefined,
  key: string
): number {
  const val = fields?.[key];
  if (!val) return 0;
  if (typeof val.integerValue === 'string') return Number(val.integerValue) || 0;
  if (typeof val.doubleValue === 'number') return val.doubleValue;
  return 0;
}

function getBoolField(
  fields: Record<string, FirestoreValue> | undefined,
  key: string
): boolean {
  return Boolean(fields?.[key]?.booleanValue);
}

function toIsoDate(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) return fallback;
  return new Date(parsed).toISOString().slice(0, 10);
}

function isProductAvailableDoc(fields: Record<string, FirestoreValue> | undefined): boolean {
  const catalogAvailability = getStringField(fields, 'catalogAvailability').trim();
  if (catalogAvailability === 'unavailable') return false;

  const shadesValues = fields?.shades?.arrayValue?.values;
  if (Array.isArray(shadesValues) && shadesValues.length > 0) {
    if (catalogAvailability === 'available') {
      return shadesValues.some((entry) => {
        const sf = entry.mapValue?.fields;
        if (!sf) return false;
        if (sf.available !== undefined) {
          return Boolean(sf.available.booleanValue);
        }
        return true;
      });
    }
    return shadesValues.some((entry) => getNumberField(entry.mapValue?.fields, 'stock') > 0);
  }

  if (catalogAvailability === 'available') return true;
  return getNumberField(fields, 'stock') > 0;
}

async function fetchCollection(
  collectionName: string,
  maxLimit: number,
  fieldPaths?: string[]
): Promise<{ docs: FirestoreDocument[]; ok: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: collectionName }],
      limit: maxLimit,
    };
    if (fieldPaths && fieldPaths.length > 0) {
      structuredQuery.select = {
        fields: fieldPaths.map((fieldPath) => ({ fieldPath })),
      };
    }
    const res = await fetch(`${FIRESTORE_BASE}:runQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { docs: [], ok: false };
    const rows = (await res.json()) as FirestoreRunQueryRow[];
    const results: FirestoreDocument[] = [];
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row && row.document) {
          results.push(row.document);
        }
      }
    }
    return { docs: results, ok: true };
  } catch {
    clearTimeout(timer);
    return { docs: [], ok: false };
  }
}

const SITEMAP_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours in-memory cache

interface CachedSitemapData {
  brandDocs: FirestoreDocument[];
  categoryDocs: FirestoreDocument[];
  productDocs: FirestoreDocument[];
  fetchedAt: number;
}

let cachedSitemapData: CachedSitemapData | null = null;
let inflightSitemapFetch: Promise<{
  brandDocs: FirestoreDocument[];
  categoryDocs: FirestoreDocument[];
  productDocs: FirestoreDocument[];
  canCache: boolean;
}> | null = null;

interface SitemapPlainSnapshot {
  brands: Array<Record<string, unknown>>;
  categories: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
}

function encodePlainValue(val: unknown): FirestoreValue {
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodePlainValue(item)) } };
  }
  if (val && typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined && v !== null) {
        fields[k] = encodePlainValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return {};
}

function plainListToFirestoreDocs(
  collectionName: string,
  items: Array<Record<string, unknown>>
): FirestoreDocument[] {
  return items.map((item, idx) => {
    const id = String(item.id || `${collectionName}-${idx}`).trim();
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(item)) {
      if (v !== undefined && v !== null) {
        fields[k] = encodePlainValue(v);
      }
    }
    return {
      name: `${FIRESTORE_BASE}/${collectionName}/${id}`,
      fields,
      updateTime: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
    };
  });
}

async function fetchFromCachedCatalogApi(): Promise<SitemapPlainSnapshot | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${CANONICAL_ORIGIN}/api/catalog`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      products?: Array<Record<string, unknown>>;
      brands?: Array<Record<string, unknown>>;
      categories?: Array<Record<string, unknown>>;
    };
    if (!data || !data.ok || !Array.isArray(data.products) || data.products.length === 0) {
      return null;
    }
    return {
      brands: Array.isArray(data.brands) ? data.brands : [],
      categories: Array.isArray(data.categories) ? data.categories : [],
      products: data.products,
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function getSitemapData() {
  const now = Date.now();
  if (cachedSitemapData && now - cachedSitemapData.fetchedAt < SITEMAP_CACHE_TTL_MS) {
    return {
      brandDocs: cachedSitemapData.brandDocs,
      categoryDocs: cachedSitemapData.categoryDocs,
      productDocs: cachedSitemapData.productDocs,
      canCache: true,
    };
  }

  if (inflightSitemapFetch) {
    return inflightSitemapFetch;
  }

  inflightSitemapFetch = (async () => {
    try {
      // 1. Prefer shared Edge-cached /api/catalog snapshot (0 extra Firestore Read Units!)
      const edgeSnapshot = await fetchFromCachedCatalogApi();
      if (edgeSnapshot) {
        const brandDocs = plainListToFirestoreDocs('brands', edgeSnapshot.brands);
        const categoryDocs = plainListToFirestoreDocs('categories', edgeSnapshot.categories);
        const productDocs = plainListToFirestoreDocs('products', edgeSnapshot.products);
        cachedSitemapData = {
          brandDocs,
          categoryDocs,
          productDocs,
          fetchedAt: Date.now(),
        };
        return {
          brandDocs,
          categoryDocs,
          productDocs,
          canCache: true,
        };
      }

      // 2. Direct Firestore fallback only if /api/catalog is unreachable
      const [brandsRes, categoriesRes, productsRes] = await Promise.all([
        fetchCollection('brands', 200, ['name', 'slug', 'updatedAt', 'createdAt']),
        fetchCollection('categories', 200, ['name', 'slug', 'subcategories', 'updatedAt', 'createdAt']),
        fetchCollection('products', 500, [
          'name',
          'slug',
          'category',
          'subcategory',
          'isRecognizedBrand',
          'brandId',
          'catalogAvailability',
          'stock',
          'shades',
          'updatedAt',
          'createdAt',
        ]),
      ]);

      if (brandsRes.ok && categoriesRes.ok && productsRes.ok) {
        cachedSitemapData = {
          brandDocs: brandsRes.docs,
          categoryDocs: categoriesRes.docs,
          productDocs: productsRes.docs,
          fetchedAt: Date.now(),
        };
        return {
          brandDocs: brandsRes.docs,
          categoryDocs: categoriesRes.docs,
          productDocs: productsRes.docs,
          canCache: true,
        };
      }

      if (cachedSitemapData) {
        return {
          brandDocs: cachedSitemapData.brandDocs,
          categoryDocs: cachedSitemapData.categoryDocs,
          productDocs: cachedSitemapData.productDocs,
          canCache: true,
        };
      }

      return {
        brandDocs: brandsRes.docs,
        categoryDocs: categoriesRes.docs,
        productDocs: productsRes.docs,
        canCache: false,
      };
    } finally {
      inflightSitemapFetch = null;
    }
  })();

  return inflightSitemapFetch;
}

interface SitemapEntry {
  loc: string;
  lastmod: string;
  changefreq: 'daily' | 'weekly' | 'monthly';
  priority: string;
}

export default async function handler(
  _req: ApiRequestLike,
  res: ApiResponseLike
) {
  const today = new Date().toISOString().slice(0, 10);

  const { brandDocs, categoryDocs, productDocs, canCache } =
    await getSitemapData();

  // Index available products first so we only publish non-empty brands, categories & subcategories
  const availableProducts: Array<{
    slug: string;
    categorySlug: string;
    subcategorySlug: string;
    brandId: string;
    isRecognizedBrand: boolean;
    lastmod: string;
  }> = [];

  const activeCategorySlugs = new Set<string>();
  const activeSubcategoryKeys = new Set<string>();
  const activeBrandIds = new Set<string>();

  for (const doc of productDocs) {
    const fields = doc.fields;
    if (!isProductAvailableDoc(fields)) continue;

    const docId = doc.name ? doc.name.split('/').pop() || '' : '';
    const name = getStringField(fields, 'name').trim();
    const rawSlug = getStringField(fields, 'slug').trim();
    const slug = toSlug(rawSlug || name || docId);
    if (!slug) continue;

    const categoryName = getStringField(fields, 'category').trim();
    const categorySlug = toSlug(categoryName);
    const subcategoryName = getStringField(fields, 'subcategory').trim();
    const subcategorySlug = toSlug(subcategoryName);
    const isRecognizedBrand = getBoolField(fields, 'isRecognizedBrand');
    const brandId = getStringField(fields, 'brandId').trim();

    if (categorySlug) {
      activeCategorySlugs.add(categorySlug);
      if (subcategorySlug) {
        activeSubcategoryKeys.add(`${categorySlug}::${subcategorySlug}`);
      }
    }
    if (isRecognizedBrand && brandId) {
      activeBrandIds.add(brandId);
    }

    const lastmod = toIsoDate(
      getStringField(fields, 'updatedAt') ||
        getStringField(fields, 'createdAt') ||
        doc.updateTime,
      today
    );

    availableProducts.push({
      slug,
      categorySlug,
      subcategorySlug,
      brandId,
      isRecognizedBrand,
      lastmod,
    });
  }

  const entries: SitemapEntry[] = [
    {
      loc: `${CANONICAL_ORIGIN}/`,
      lastmod: today,
      changefreq: 'daily',
      priority: '1.0',
    },
    {
      loc: `${CANONICAL_ORIGIN}/catalogo`,
      lastmod: today,
      changefreq: 'daily',
      priority: '0.95',
    },
    {
      loc: `${CANONICAL_ORIGIN}/categorias`,
      lastmod: today,
      changefreq: 'daily',
      priority: '0.9',
    },
    {
      loc: `${CANONICAL_ORIGIN}/marcas`,
      lastmod: today,
      changefreq: 'daily',
      priority: '0.9',
    },
  ];

  const seenLocs = new Set<string>(entries.map((e) => e.loc));

  const pushEntry = (entry: SitemapEntry) => {
    if (seenLocs.has(entry.loc)) return;
    seenLocs.add(entry.loc);
    entries.push(entry);
  };

  // Canonical Categories & Subcategories (only non-empty)
  for (const doc of categoryDocs) {
    const fields = doc.fields;
    const name = getStringField(fields, 'name').trim();
    const rawSlug = getStringField(fields, 'slug').trim();
    const slug = toSlug(rawSlug || name);
    const nameSlug = toSlug(name);
    if (!slug) continue;

    const hasCatProducts =
      activeCategorySlugs.has(slug) || activeCategorySlugs.has(nameSlug);
    if (!hasCatProducts) continue;

    const lastmod = toIsoDate(
      getStringField(fields, 'updatedAt') ||
        getStringField(fields, 'createdAt') ||
        doc.updateTime,
      today
    );

    pushEntry({
      loc: `${CANONICAL_ORIGIN}/categorias/${slug}`,
      lastmod,
      changefreq: 'weekly',
      priority: '0.85',
    });

    const subValues = fields?.subcategories?.arrayValue?.values || [];
    for (const subVal of subValues) {
      const sf = subVal.mapValue?.fields;
      const subName = getStringField(sf, 'name').trim();
      const subRawSlug = getStringField(sf, 'slug').trim();
      const subSlug = toSlug(subRawSlug || subName);
      const subNameSlug = toSlug(subName);
      if (!subSlug) continue;

      const hasSubProducts =
        activeSubcategoryKeys.has(`${slug}::${subSlug}`) ||
        activeSubcategoryKeys.has(`${nameSlug}::${subNameSlug}`) ||
        activeSubcategoryKeys.has(`${nameSlug}::${subSlug}`);
      if (!hasSubProducts) continue;

      pushEntry({
        loc: `${CANONICAL_ORIGIN}/categorias/${slug}/${subSlug}`,
        lastmod,
        changefreq: 'weekly',
        priority: '0.8',
      });
    }
  }

  // Fallback for any active product category/subcategory not yet registered in /categories
  for (const catSlug of activeCategorySlugs) {
    pushEntry({
      loc: `${CANONICAL_ORIGIN}/categorias/${catSlug}`,
      lastmod: today,
      changefreq: 'weekly',
      priority: '0.85',
    });
  }
  for (const pair of activeSubcategoryKeys) {
    const [catSlug, subSlug] = pair.split('::');
    if (catSlug && subSlug) {
      pushEntry({
        loc: `${CANONICAL_ORIGIN}/categorias/${catSlug}/${subSlug}`,
        lastmod: today,
        changefreq: 'weekly',
        priority: '0.8',
      });
    }
  }

  // Canonical Brands (only non-empty)
  for (const doc of brandDocs) {
    const fields = doc.fields;
    const docId = doc.name ? doc.name.split('/').pop() || '' : '';
    if (!docId || !activeBrandIds.has(docId)) continue;

    const name = getStringField(fields, 'name').trim();
    const rawSlug = getStringField(fields, 'slug').trim();
    const slug = toSlug(rawSlug || name || docId);
    if (!slug) continue;

    const lastmod = toIsoDate(
      getStringField(fields, 'updatedAt') ||
        getStringField(fields, 'createdAt') ||
        doc.updateTime,
      today
    );

    pushEntry({
      loc: `${CANONICAL_ORIGIN}/marcas/${slug}`,
      lastmod,
      changefreq: 'weekly',
      priority: '0.85',
    });
  }

  // Canonical Product Detail Pages (available products only)
  for (const prod of availableProducts) {
    pushEntry({
      loc: `${CANONICAL_ORIGIN}/productos/${prod.slug}`,
      lastmod: prod.lastmod,
      changefreq: 'weekly',
      priority: '0.8',
    });
  }

  const xmlLines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map(
      (entry) =>
        `  <url>\n    <loc>${escapeXml(entry.loc)}</loc>\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>\n    <changefreq>${entry.changefreq}</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`
    ),
    '</urlset>',
  ];

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader(
    'Cache-Control',
    canCache ? 'public, s-maxage=21600, stale-while-revalidate=86400' : 'no-store'
  );
  res.status(200).send(xmlLines.join('\n'));
}
