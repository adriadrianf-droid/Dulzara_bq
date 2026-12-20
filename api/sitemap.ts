import {
  CANONICAL_ORIGIN,
  FIRESTORE_BASE,
  getWarmCatalogSnapshot,
  loadServerCatalog,
  loadStaticOrExternalBackup,
} from './_lib/catalogCore.js';
import {
  SEMANTIC_HUB_LIST,
  SITE_DEFAULT_OG_IMAGE,
} from './_lib/seoAeoContent.js';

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

function isSafeHttpUrl(url: string | undefined | null): url is string {
  return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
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

function getStringArrayField(
  fields: Record<string, FirestoreValue> | undefined,
  key: string
): string[] {
  const vals = fields?.[key]?.arrayValue?.values;
  if (!Array.isArray(vals)) return [];
  return vals
    .map((v) => (typeof v.stringValue === 'string' ? v.stringValue.trim() : ''))
    .filter(Boolean);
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

const SITEMAP_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours in-memory cache

interface CachedSitemapData {
  brandDocs: FirestoreDocument[];
  categoryDocs: FirestoreDocument[];
  productDocs: FirestoreDocument[];
  generatedAt: string;
  fetchedAt: number;
}

let cachedSitemapData: CachedSitemapData | null = null;
let inflightSitemapFetch: Promise<{
  brandDocs: FirestoreDocument[];
  categoryDocs: FirestoreDocument[];
  productDocs: FirestoreDocument[];
  generatedAt: string;
  canCache: boolean;
}> | null = null;

export function resetSitemapCacheForTesting(): void {
  cachedSitemapData = null;
  inflightSitemapFetch = null;
}

interface SitemapPlainSnapshot {
  brands: Array<Record<string, unknown>>;
  categories: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
  generatedAt: string;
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
      generatedAt?: string;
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
      generatedAt: typeof data.generatedAt === 'string' ? data.generatedAt : '',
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
      generatedAt: cachedSitemapData.generatedAt,
      canCache: true,
    };
  }

  if (inflightSitemapFetch) {
    return inflightSitemapFetch;
  }

  inflightSitemapFetch = (async () => {
    try {
      // 0. Reuse warm in-process catalogCore snapshot if co-located (0 HTTP hops, 0 Firestore reads)
      const warmCore = getWarmCatalogSnapshot();
      if (warmCore && warmCore.products.length > 0) {
        const brandDocs = plainListToFirestoreDocs('brands', warmCore.brands);
        const categoryDocs = plainListToFirestoreDocs('categories', warmCore.categories);
        const productDocs = plainListToFirestoreDocs('products', warmCore.products);
        const generatedAt = warmCore.generatedAt || '';
        cachedSitemapData = {
          brandDocs,
          categoryDocs,
          productDocs,
          generatedAt,
          fetchedAt: Date.now(),
        };
        return { brandDocs, categoryDocs, productDocs, generatedAt, canCache: true };
      }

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
          generatedAt: edgeSnapshot.generatedAt,
          fetchedAt: Date.now(),
        };
        return {
          brandDocs,
          categoryDocs,
          productDocs,
          generatedAt: edgeSnapshot.generatedAt,
          canCache: true,
        };
      }

      // 2. Fallback to persistent static/external backup first (0 Firestore reads during outage!)
      const backup = await loadStaticOrExternalBackup();
      if (backup && backup.products.length > 0) {
        const brandDocs = plainListToFirestoreDocs('brands', backup.brands);
        const categoryDocs = plainListToFirestoreDocs('categories', backup.categories);
        const productDocs = plainListToFirestoreDocs('products', backup.products);
        const generatedAt = backup.generatedAt || '';
        cachedSitemapData = {
          brandDocs,
          categoryDocs,
          productDocs,
          generatedAt,
          fetchedAt: Date.now(),
        };
        return { brandDocs, categoryDocs, productDocs, generatedAt, canCache: true };
      }

      // 3. Last resort: shared paginated catalogCore loader (no 500-doc truncation)
      const coreCatalog = await loadServerCatalog({ preferSharedBackupOnColdStart: true });
      if (coreCatalog && coreCatalog.products.length > 0) {
        const brandDocs = plainListToFirestoreDocs('brands', coreCatalog.brands);
        const categoryDocs = plainListToFirestoreDocs('categories', coreCatalog.categories);
        const productDocs = plainListToFirestoreDocs('products', coreCatalog.products);
        const generatedAt = coreCatalog.generatedAt || '';
        cachedSitemapData = {
          brandDocs,
          categoryDocs,
          productDocs,
          generatedAt,
          fetchedAt: Date.now(),
        };
        return {
          brandDocs,
          categoryDocs,
          productDocs,
          generatedAt,
          canCache: !coreCatalog.stale,
        };
      }

      if (cachedSitemapData) {
        return {
          brandDocs: cachedSitemapData.brandDocs,
          categoryDocs: cachedSitemapData.categoryDocs,
          productDocs: cachedSitemapData.productDocs,
          generatedAt: cachedSitemapData.generatedAt,
          canCache: true,
        };
      }

      return {
        brandDocs: [],
        categoryDocs: [],
        productDocs: [],
        generatedAt: '',
        canCache: false,
      };
    } finally {
      inflightSitemapFetch = null;
    }
  })();

  return inflightSitemapFetch;
}

interface SitemapImage {
  loc: string;
  title: string;
}

interface SitemapEntry {
  loc: string;
  lastmod: string;
  changefreq: 'daily' | 'weekly' | 'monthly';
  priority: string;
  images?: SitemapImage[];
}

export default async function handler(
  req: ApiRequestLike,
  res: ApiResponseLike
) {
  if (req?.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.status(405).send(JSON.stringify({ ok: false, error: 'Method not allowed' }));
    return;
  }

  const today = new Date().toISOString().slice(0, 10);

  const { brandDocs, categoryDocs, productDocs, generatedAt, canCache } =
    await getSitemapData();

  const catalogLastmod = toIsoDate(generatedAt, today);

  // Index available products first so we only publish non-empty brands, categories & subcategories
  const availableProducts: Array<{
    slug: string;
    name: string;
    categorySlug: string;
    subcategorySlug: string;
    brandId: string;
    isRecognizedBrand: boolean;
    lastmod: string;
    images: SitemapImage[];
  }> = [];

  const activeCategorySlugs = new Set<string>();
  const activeSubcategoryKeys = new Set<string>();
  const activeBrandIds = new Set<string>();
  const categorySampleImage = new Map<string, SitemapImage>();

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

    const prodImages: SitemapImage[] = [];
    const seenImgLocs = new Set<string>();
    const pushImg = (url: string, title: string) => {
      if (!isSafeHttpUrl(url)) return;
      const trimmed = url.trim();
      if (seenImgLocs.has(trimmed)) return;
      seenImgLocs.add(trimmed);
      prodImages.push({ loc: trimmed, title });
    };

    const primaryImg = getStringField(fields, 'imageUrl').trim();
    pushImg(primaryImg, `${name} | Dulzara Store`);
    for (const extra of getStringArrayField(fields, 'galleryImages').slice(0, 4)) {
      pushImg(extra, `${name} - Vista galería | Dulzara Store`);
    }

    if (categorySlug) {
      activeCategorySlugs.add(categorySlug);
      if (prodImages.length > 0 && !categorySampleImage.has(categorySlug)) {
        categorySampleImage.set(categorySlug, {
          loc: prodImages[0].loc,
          title: `${categoryName} en Dulzara Store`,
        });
      }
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
      catalogLastmod
    );

    availableProducts.push({
      slug,
      name: name || slug,
      categorySlug,
      subcategorySlug,
      brandId,
      isRecognizedBrand,
      lastmod,
      images: prodImages,
    });
  }

  const entries: SitemapEntry[] = [
    {
      loc: `${CANONICAL_ORIGIN}/`,
      lastmod: catalogLastmod,
      changefreq: 'daily',
      priority: '1.0',
      images: [
        {
          loc: SITE_DEFAULT_OG_IMAGE,
          title: 'Dulzara Store · Maquillaje original y belleza en Barranquilla',
        },
      ],
    },
    {
      loc: `${CANONICAL_ORIGIN}/catalogo`,
      lastmod: catalogLastmod,
      changefreq: 'daily',
      priority: '0.95',
    },
    {
      loc: `${CANONICAL_ORIGIN}/categorias`,
      lastmod: catalogLastmod,
      changefreq: 'daily',
      priority: '0.9',
    },
    {
      loc: `${CANONICAL_ORIGIN}/marcas`,
      lastmod: catalogLastmod,
      changefreq: 'daily',
      priority: '0.9',
    },
    // Curated Semantic Hubs (Barranquilla, Clima Cálido, Viral Colombia)
    ...SEMANTIC_HUB_LIST.map((hub) => ({
      loc: `${CANONICAL_ORIGIN}${hub.path}`,
      lastmod: catalogLastmod,
      changefreq: 'weekly' as const,
      priority: '0.9',
      images: [
        {
          loc: SITE_DEFAULT_OG_IMAGE,
          title: hub.h1,
        },
      ],
    })),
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
      catalogLastmod
    );

    const catImg = getStringField(fields, 'imageUrl').trim();
    const fallbackCatImg = categorySampleImage.get(slug) || categorySampleImage.get(nameSlug);
    const catImages: SitemapImage[] = isSafeHttpUrl(catImg)
      ? [{ loc: catImg, title: `${name} en Dulzara Store` }]
      : fallbackCatImg
      ? [fallbackCatImg]
      : [];

    pushEntry({
      loc: `${CANONICAL_ORIGIN}/categorias/${slug}`,
      lastmod,
      changefreq: 'weekly',
      priority: '0.85',
      images: catImages,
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
    const fallbackImg = categorySampleImage.get(catSlug);
    pushEntry({
      loc: `${CANONICAL_ORIGIN}/categorias/${catSlug}`,
      lastmod: catalogLastmod,
      changefreq: 'weekly',
      priority: '0.85',
      images: fallbackImg ? [fallbackImg] : undefined,
    });
  }
  for (const pair of activeSubcategoryKeys) {
    const [catSlug, subSlug] = pair.split('::');
    if (catSlug && subSlug) {
      pushEntry({
        loc: `${CANONICAL_ORIGIN}/categorias/${catSlug}/${subSlug}`,
        lastmod: catalogLastmod,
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
      catalogLastmod
    );
    const logoUrl = getStringField(fields, 'logoUrl').trim();

    pushEntry({
      loc: `${CANONICAL_ORIGIN}/marcas/${slug}`,
      lastmod,
      changefreq: 'weekly',
      priority: '0.85',
      images: isSafeHttpUrl(logoUrl)
        ? [{ loc: logoUrl, title: `${name} original en Dulzara Store` }]
        : undefined,
    });
  }

  // Canonical Product Detail Pages (available products only, with Google Images tags)
  for (const prod of availableProducts) {
    pushEntry({
      loc: `${CANONICAL_ORIGIN}/productos/${prod.slug}`,
      lastmod: prod.lastmod,
      changefreq: 'weekly',
      priority: '0.8',
      images: prod.images,
    });
  }

  const xmlLines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...entries.map((entry) => {
      const imageXml =
        entry.images && entry.images.length > 0
          ? entry.images
              .map(
                (img) =>
                  `\n    <image:image>\n      <image:loc>${escapeXml(img.loc)}</image:loc>\n      <image:title>${escapeXml(img.title)}</image:title>\n    </image:image>`
              )
              .join('')
          : '';
      return `  <url>\n    <loc>${escapeXml(entry.loc)}</loc>\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>\n    <changefreq>${entry.changefreq}</changefreq>\n    <priority>${entry.priority}</priority>${imageXml}\n  </url>`;
    }),
    '</urlset>',
  ];

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader(
    'Cache-Control',
    canCache
      ? 'public, max-age=300, s-maxage=21600, stale-while-revalidate=86400, stale-if-error=86400'
      : productDocs.length > 0
      ? 'public, max-age=30, s-maxage=60, stale-while-revalidate=120, stale-if-error=86400'
      : 'no-store, max-age=0'
  );
  res.status(200).send(xmlLines.join('\n'));
}
