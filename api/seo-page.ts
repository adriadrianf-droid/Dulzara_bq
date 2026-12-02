const CANONICAL_ORIGIN = 'https://dulzara.vercel.app';
const FIRESTORE_PROJECT_ID = 'turing-valor-007pf';
const FIRESTORE_DATABASE_ID =
  'ai-studio-dulzaratiendadem-a5afeb1e-af60-4534-9811-a82e4d0c9908';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIRESTORE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents`;
const DEFAULT_OG_IMAGE = `${CANONICAL_ORIGIN}/favicon-512x512.png`;

const HOME_TITLE = 'Dulzara | Maquillaje, belleza y cuidado personal en Barranquilla';
const HOME_DESCRIPTION =
  'Descubre Dulzara, tu tienda multimarca de maquillaje, productos de belleza y cuidado personal con domicilios rápidos y directos en Barranquilla y Soledad. Realiza tu pedido fácilmente por WhatsApp.';

const CATEGORY_SEO_FALLBACK: Record<
  string,
  { name: string; slug: string; title: string; description: string }
> = {
  rostro: {
    name: 'Rostro',
    slug: 'rostro',
    title: 'Maquillaje para el Rostro en Barranquilla y Soledad | Dulzara',
    description:
      'Compra bases líquidas, correctores, rubores, iluminadores y polvos compactos originales en Dulzara con domicilios rápidos en Barranquilla y Soledad.',
  },
  'ojos-y-cejas': {
    name: 'Ojos y Cejas',
    slug: 'ojos-y-cejas',
    title: 'Pestañinas, Delineadores, Ojos y Cejas | Dulzara Barranquilla',
    description:
      'Encuentra pestañinas voluminizadoras, delineadores a prueba de agua y productos para ojos y cejas en Dulzara con domicilios rápidos en Barranquilla y Soledad.',
  },
  labios: {
    name: 'Labios',
    slug: 'labios',
    title: 'Tintas de Labios, Delineadores y Gloss | Dulzara Barranquilla',
    description:
      'Descubre tintas de labios, lápices delineadores, bálsamos y lip gloss hidratantes en Dulzara con domicilios en Barranquilla y Soledad.',
  },
  'skincare-y-cuidado': {
    name: 'Skincare y Cuidado',
    slug: 'skincare-y-cuidado',
    title: 'Skincare y Productos de Cuidado Personal | Dulzara Barranquilla',
    description:
      'Cuida tu piel con hidratantes, sérums faciales y productos de cuidado personal en Dulzara con domicilios rápidos en Barranquilla y Soledad.',
  },
  'kits-y-accesorios': {
    name: 'Kits y Accesorios',
    slug: 'kits-y-accesorios',
    title: 'Kits de Maquillaje y Accesorios de Belleza | Dulzara Barranquilla',
    description:
      'Complementa tu rutina con brochas, esponjas, kits de maquillaje y accesorios de belleza en Dulzara con domicilios en Barranquilla y Soledad.',
  },
};

interface ApiRequestLike {
  url?: string;
  query?: Record<string, string | string[] | undefined>;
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

interface SubcategoryRecord {
  id: string;
  name: string;
  slug: string;
  order: number;
}

interface CategoryRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  imageUrl: string;
  order: number;
  subcategories: SubcategoryRecord[];
}

interface BrandRecord {
  id: string;
  name: string;
  slug: string;
  logoUrl: string;
  description: string;
}

interface ProductRecord {
  id: string;
  name: string;
  slug: string;
  category: string;
  subcategory: string;
  price: number;
  originalPrice: number;
  stock: number;
  catalogAvailability: string;
  shortDescription: string;
  description: string;
  imageUrl: string;
  galleryImages: string[];
  isFeatured: boolean;
  isRecognizedBrand: boolean;
  brandId: string;
  benefits: string[];
  howToUse: string;
  ingredients: string;
  shadeNames: string[];
  hasAvailableShade: boolean;
  hasShades: boolean;
  createdAt: string;
}

function toSlug(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function isSafeHttpUrl(url: string | undefined | null): url is string {
  return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
}

function formatCOP(amount: number): string {
  try {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      maximumFractionDigits: 0,
    }).format(Math.max(0, Math.round(amount || 0)));
  } catch {
    return `$${Math.max(0, Math.round(amount || 0))}`;
  }
}

function getStr(
  fields: Record<string, FirestoreValue> | undefined,
  key: string
): string {
  return fields?.[key]?.stringValue ?? '';
}

function getNum(
  fields: Record<string, FirestoreValue> | undefined,
  key: string
): number {
  const val = fields?.[key];
  if (!val) return 0;
  if (typeof val.integerValue === 'string') return Number(val.integerValue) || 0;
  if (typeof val.doubleValue === 'number') return val.doubleValue;
  return 0;
}

function getBool(
  fields: Record<string, FirestoreValue> | undefined,
  key: string
): boolean {
  return Boolean(fields?.[key]?.booleanValue);
}

function getStringArray(
  fields: Record<string, FirestoreValue> | undefined,
  key: string
): string[] {
  const vals = fields?.[key]?.arrayValue?.values;
  if (!Array.isArray(vals)) return [];
  return vals
    .map((v) => String(v.stringValue || '').trim())
    .filter(Boolean);
}

function isProductAvailable(product: ProductRecord): boolean {
  if (product.catalogAvailability === 'unavailable') return false;
  if (product.hasShades) return product.hasAvailableShade;
  if (product.catalogAvailability === 'available') return true;
  return product.stock > 0;
}

function getSchemaAvailabilityUrl(product: ProductRecord): string {
  if (!isProductAvailable(product)) return 'https://schema.org/OutOfStock';
  if (product.catalogAvailability === 'available') {
    return 'https://schema.org/BackOrder';
  }
  return 'https://schema.org/InStock';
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
    return { docs: [], ok: false };
  }
}

const SEO_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours in-memory cache per warm instance

interface SeoDataSnapshot {
  brands: BrandRecord[];
  categories: CategoryRecord[];
  products: ProductRecord[];
  fetchedAt: number;
}

let cachedSeoSnapshot: SeoDataSnapshot | null = null;
let inflightSeoFetch: Promise<{
  brands: BrandRecord[];
  categories: CategoryRecord[];
  products: ProductRecord[];
  brandsOk: boolean;
  productsOk: boolean;
  canCache: boolean;
}> | null = null;

function mapPlainBrands(rawBrands: Array<Record<string, unknown>>): BrandRecord[] {
  return rawBrands
    .map((b) => {
      const id = String(b.id || '').trim();
      const name = String(b.name || '').trim();
      const rawSlug = String(b.slug || '').trim();
      return {
        id,
        name,
        slug: toSlug(rawSlug || name || id),
        logoUrl: String(b.logoUrl || '').trim(),
        description: String(b.description || '').trim(),
      };
    })
    .filter((b) => Boolean(b.id && b.name && b.slug))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

function mapPlainCategories(rawCats: Array<Record<string, unknown>>): CategoryRecord[] {
  return rawCats
    .map((c, index) => {
      const id = String(c.id || '').trim();
      const name = String(c.name || '').trim();
      const rawSlug = String(c.slug || '').trim();
      const rawSubs = Array.isArray(c.subcategories) ? c.subcategories : [];
      const subcategories: SubcategoryRecord[] = rawSubs
        .map((sub, idx) => {
          const s = (sub || {}) as Record<string, unknown>;
          const subName = String(s.name || '').trim();
          const subSlug = toSlug(String(s.slug || '').trim() || subName);
          return {
            id: String(s.id || '').trim() || `${id}-sub-${idx}`,
            name: subName,
            slug: subSlug,
            order: typeof s.order === 'number' ? s.order : idx,
          };
        })
        .filter((s) => Boolean(s.name && s.slug))
        .sort((a, b) => a.order - b.order);

      return {
        id,
        name,
        slug: toSlug(rawSlug || name || id),
        description: String(c.description || '').trim(),
        imageUrl: String(c.imageUrl || '').trim(),
        order: typeof c.order === 'number' ? c.order : index,
        subcategories,
      };
    })
    .filter((c) => Boolean(c.id && c.name && c.slug))
    .sort((a, b) => a.order - b.order);
}

function mapPlainProducts(rawProducts: Array<Record<string, unknown>>): ProductRecord[] {
  return rawProducts
    .map((p) => {
      const id = String(p.id || '').trim();
      const name = String(p.name || '').trim();
      const rawSlug = String(p.slug || '').trim();
      const catalogAvailability = String(p.catalogAvailability || '').trim();
      const rawShades = Array.isArray(p.shades) ? p.shades : [];
      const hasShades = rawShades.length > 0;
      const shadeNames: string[] = [];
      let hasAvailableShade = false;

      for (const entry of rawShades) {
        const s = (entry || {}) as Record<string, unknown>;
        const sName = String(s.name || '').trim();
        if (sName) shadeNames.push(sName);
        if (catalogAvailability === 'available') {
          if (s.available === undefined || Boolean(s.available)) {
            hasAvailableShade = true;
          }
        } else if (Number(s.stock) > 0) {
          hasAvailableShade = true;
        }
      }

      const rawGallery = Array.isArray(p.galleryImages)
        ? p.galleryImages.map((g) => String(g || '').trim()).filter(Boolean)
        : [];
      const rawBenefits = Array.isArray(p.benefits)
        ? p.benefits.map((b) => String(b || '').trim()).filter(Boolean)
        : [];

      return {
        id,
        name,
        slug: toSlug(rawSlug || name || id),
        category: String(p.category || '').trim() || 'Rostro',
        subcategory: String(p.subcategory || '').trim(),
        price: Number(p.price) || 0,
        originalPrice: Number(p.originalPrice) || 0,
        stock: Number(p.stock) || 0,
        catalogAvailability,
        shortDescription: String(p.shortDescription || '').trim(),
        description: String(p.description || '').trim(),
        imageUrl: String(p.imageUrl || '').trim(),
        galleryImages: rawGallery,
        isFeatured: Boolean(p.isFeatured),
        isRecognizedBrand: Boolean(p.isRecognizedBrand),
        brandId: String(p.brandId || '').trim(),
        benefits: rawBenefits,
        howToUse: String(p.howToUse || '').trim(),
        ingredients: String(p.ingredients || '').trim(),
        shadeNames,
        hasAvailableShade,
        hasShades,
        createdAt: String(p.createdAt || '').trim(),
      };
    })
    .filter((p) => Boolean(p.id && p.name && p.slug));
}

async function fetchFromCachedCatalogApi(): Promise<SeoDataSnapshot | null> {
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
      brands: mapPlainBrands(Array.isArray(data.brands) ? data.brands : []),
      categories: mapPlainCategories(Array.isArray(data.categories) ? data.categories : []),
      products: mapPlainProducts(data.products),
      fetchedAt: Date.now(),
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function getSeoData(): Promise<{
  brands: BrandRecord[];
  categories: CategoryRecord[];
  products: ProductRecord[];
  brandsOk: boolean;
  productsOk: boolean;
  canCache: boolean;
}> {
  const now = Date.now();
  if (cachedSeoSnapshot && now - cachedSeoSnapshot.fetchedAt < SEO_CACHE_TTL_MS) {
    return {
      brands: cachedSeoSnapshot.brands,
      categories: cachedSeoSnapshot.categories,
      products: cachedSeoSnapshot.products,
      brandsOk: true,
      productsOk: true,
      canCache: true,
    };
  }

  if (inflightSeoFetch) {
    return inflightSeoFetch;
  }

  inflightSeoFetch = (async () => {
    try {
      // 1. Prefer the shared Edge-cached /api/catalog snapshot (0 extra Firestore Read Units for crawlers!)
      const edgeSnapshot = await fetchFromCachedCatalogApi();
      if (edgeSnapshot) {
        cachedSeoSnapshot = edgeSnapshot;
        return {
          brands: edgeSnapshot.brands,
          categories: edgeSnapshot.categories,
          products: edgeSnapshot.products,
          brandsOk: true,
          productsOk: true,
          canCache: true,
        };
      }

      // 2. Direct Firestore fallback with strict field projection (skips heavy Base64 gallery/category images)
      const [brandsResult, categoriesResult, productsResult] = await Promise.all([
        fetchCollection('brands', 200, ['name', 'slug', 'description', 'logoUrl']),
        fetchCollection('categories', 200, ['name', 'slug', 'description', 'order', 'subcategories']),
        fetchCollection('products', 500, [
          'name',
          'slug',
          'category',
          'subcategory',
          'price',
          'originalPrice',
          'stock',
          'catalogAvailability',
          'shortDescription',
          'description',
          'isFeatured',
          'isRecognizedBrand',
          'brandId',
          'benefits',
          'howToUse',
          'ingredients',
          'shades',
          'createdAt',
        ]),
      ]);

      if (brandsResult.ok && categoriesResult.ok && productsResult.ok) {
        const snapshot: SeoDataSnapshot = {
          brands: mapBrands(brandsResult.docs),
          categories: mapCategories(categoriesResult.docs),
          products: mapProducts(productsResult.docs),
          fetchedAt: Date.now(),
        };
        cachedSeoSnapshot = snapshot;
        return {
          brands: snapshot.brands,
          categories: snapshot.categories,
          products: snapshot.products,
          brandsOk: true,
          productsOk: true,
          canCache: true,
        };
      }

      // If Firestore returns 429 or transient error, serve last good in-memory snapshot instead of empty HTML
      if (cachedSeoSnapshot) {
        return {
          brands: cachedSeoSnapshot.brands,
          categories: cachedSeoSnapshot.categories,
          products: cachedSeoSnapshot.products,
          brandsOk: true,
          productsOk: true,
          canCache: true,
        };
      }

      return {
        brands: mapBrands(brandsResult.docs),
        categories: mapCategories(categoriesResult.docs),
        products: mapProducts(productsResult.docs),
        brandsOk: brandsResult.ok,
        productsOk: productsResult.ok,
        canCache: false,
      };
    } finally {
      inflightSeoFetch = null;
    }
  })();

  return inflightSeoFetch;
}

function mapBrands(docs: FirestoreDocument[]): BrandRecord[] {
  return docs
    .map((doc) => {
      const id = doc.name ? doc.name.split('/').pop() || '' : '';
      const name = getStr(doc.fields, 'name').trim();
      const rawSlug = getStr(doc.fields, 'slug').trim();
      return {
        id,
        name,
        slug: toSlug(rawSlug || name || id),
        logoUrl: getStr(doc.fields, 'logoUrl').trim(),
        description: getStr(doc.fields, 'description').trim(),
      };
    })
    .filter((b) => Boolean(b.id && b.name && b.slug))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

function mapCategories(docs: FirestoreDocument[]): CategoryRecord[] {
  return docs
    .map((doc, index) => {
      const id = doc.name ? doc.name.split('/').pop() || '' : '';
      const name = getStr(doc.fields, 'name').trim();
      const rawSlug = getStr(doc.fields, 'slug').trim();
      const subValues = doc.fields?.subcategories?.arrayValue?.values || [];
      const subcategories: SubcategoryRecord[] = subValues
        .map((val, idx) => {
          const sf = val.mapValue?.fields;
          const subName = getStr(sf, 'name').trim();
          const subSlug = toSlug(getStr(sf, 'slug').trim() || subName);
          return {
            id: getStr(sf, 'id').trim() || `${id}-sub-${idx}`,
            name: subName,
            slug: subSlug,
            order: getNum(sf, 'order') || idx,
          };
        })
        .filter((s) => Boolean(s.name && s.slug))
        .sort((a, b) => a.order - b.order);

      return {
        id,
        name,
        slug: toSlug(rawSlug || name || id),
        description: getStr(doc.fields, 'description').trim(),
        imageUrl: getStr(doc.fields, 'imageUrl').trim(),
        order: getNum(doc.fields, 'order') || index,
        subcategories,
      };
    })
    .filter((c) => Boolean(c.id && c.name && c.slug))
    .sort((a, b) => a.order - b.order);
}

function mapProducts(docs: FirestoreDocument[]): ProductRecord[] {
  return docs
    .map((doc) => {
      const id = doc.name ? doc.name.split('/').pop() || '' : '';
      const name = getStr(doc.fields, 'name').trim();
      const rawSlug = getStr(doc.fields, 'slug').trim();
      const catalogAvailability = getStr(doc.fields, 'catalogAvailability').trim();
      const shadeValues = doc.fields?.shades?.arrayValue?.values || [];
      const hasShades = shadeValues.length > 0;
      const shadeNames: string[] = [];
      let hasAvailableShade = false;

      for (const sVal of shadeValues) {
        const sf = sVal.mapValue?.fields;
        if (!sf) continue;
        const sName = getStr(sf, 'name').trim();
        if (sName) shadeNames.push(sName);
        if (catalogAvailability === 'available') {
          if (sf.available === undefined || Boolean(sf.available.booleanValue)) {
            hasAvailableShade = true;
          }
        } else if (getNum(sf, 'stock') > 0) {
          hasAvailableShade = true;
        }
      }

      return {
        id,
        name,
        slug: toSlug(rawSlug || name || id),
        category: getStr(doc.fields, 'category').trim() || 'Rostro',
        subcategory: getStr(doc.fields, 'subcategory').trim(),
        price: getNum(doc.fields, 'price'),
        originalPrice: getNum(doc.fields, 'originalPrice'),
        stock: getNum(doc.fields, 'stock'),
        catalogAvailability,
        shortDescription: getStr(doc.fields, 'shortDescription').trim(),
        description: getStr(doc.fields, 'description').trim(),
        imageUrl: getStr(doc.fields, 'imageUrl').trim(),
        galleryImages: getStringArray(doc.fields, 'galleryImages'),
        isFeatured: getBool(doc.fields, 'isFeatured'),
        isRecognizedBrand: getBool(doc.fields, 'isRecognizedBrand'),
        brandId: getStr(doc.fields, 'brandId').trim(),
        benefits: getStringArray(doc.fields, 'benefits'),
        howToUse: getStr(doc.fields, 'howToUse').trim(),
        ingredients: getStr(doc.fields, 'ingredients').trim(),
        shadeNames,
        hasAvailableShade,
        hasShades,
        createdAt: getStr(doc.fields, 'createdAt').trim(),
      };
    })
    .filter((p) => Boolean(p.id && p.name && p.slug));
}

function buildProductSchema(
  product: ProductRecord,
  brandsById: Map<string, BrandRecord>
) {
  const productUrl = `${CANONICAL_ORIGIN}/productos/${product.slug}`;
  const brand =
    product.isRecognizedBrand && product.brandId
      ? brandsById.get(product.brandId)
      : undefined;

  const images: string[] = [];
  if (isSafeHttpUrl(product.imageUrl)) images.push(product.imageUrl);
  for (const extra of product.galleryImages) {
    if (isSafeHttpUrl(extra) && !images.includes(extra)) {
      images.push(extra);
    }
  }
  if (images.length === 0) images.push(DEFAULT_OG_IMAGE);

  return {
    '@type': 'Product',
    '@id': `${productUrl}#product`,
    name: product.name,
    description: product.description || product.shortDescription,
    sku: product.id,
    category: product.subcategory
      ? `${product.category} > ${product.subcategory}`
      : product.category,
    image: images,
    url: productUrl,
    brand: brand
      ? {
          '@type': 'Brand',
          name: brand.name,
          url: `${CANONICAL_ORIGIN}/marcas/${brand.slug}`,
        }
      : {
          '@type': 'Brand',
          name: 'Dulzara',
        },
    offers: {
      '@type': 'Offer',
      url: productUrl,
      priceCurrency: 'COP',
      price: String(Math.max(0, Math.round(product.price || 0))),
      availability: getSchemaAvailabilityUrl(product),
      itemCondition: 'https://schema.org/NewCondition',
      seller: {
        '@type': 'Organization',
        name: 'Dulzara',
      },
    },
  };
}

function renderHtmlDocument(opts: {
  title: string;
  description: string;
  canonicalUrl: string;
  ogImage: string;
  ogType?: string;
  robots?: string;
  jsonLd: unknown;
  navCategories: Array<{ name: string; slug: string }>;
  bodyHtml: string;
}): string {
  const {
    title,
    description,
    canonicalUrl,
    ogImage,
    ogType = 'website',
    robots = 'index, follow, max-image-preview:large',
    jsonLd,
    navCategories,
    bodyHtml,
  } = opts;

  const navLinksHtml = navCategories
    .slice(0, 6)
    .map(
      (cat) =>
        `<a href="${CANONICAL_ORIGIN}/categorias/${escapeHtml(cat.slug)}" style="color:#8F5769;text-decoration:none;">${escapeHtml(cat.name)}</a>`
    )
    .join('');

  return `<!doctype html>
<html lang="es-CO">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <meta name="robots" content="${escapeHtml(robots)}" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <meta property="og:locale" content="es_CO" />
  <meta property="og:type" content="${escapeHtml(ogType)}" />
  <meta property="og:site_name" content="Dulzara" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:image" content="${escapeHtml(ogImage)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <meta name="twitter:image" content="${escapeHtml(ogImage)}" />
  <script type="application/ld+json">${safeJsonLd(jsonLd)}</script>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#FFFDF9;color:#382A30;margin:0;padding:24px;line-height:1.6;">
  <header style="max-width:980px;margin:0 auto 24px;border-bottom:1px solid #F0DFE4;padding-bottom:16px;">
    <a href="${CANONICAL_ORIGIN}/" style="font-size:22px;font-weight:700;color:#382A30;text-decoration:none;">Dulzara</a>
    <nav aria-label="Navegación principal" style="margin-top:10px;display:flex;gap:16px;flex-wrap:wrap;font-size:14px;">
      <a href="${CANONICAL_ORIGIN}/" style="color:#8F5769;text-decoration:none;">Inicio</a>
      <a href="${CANONICAL_ORIGIN}/catalogo" style="color:#8F5769;text-decoration:none;">Catálogo</a>
      <a href="${CANONICAL_ORIGIN}/categorias" style="color:#8F5769;text-decoration:none;">Categorías</a>
      <a href="${CANONICAL_ORIGIN}/marcas" style="color:#8F5769;text-decoration:none;">Marcas</a>
      ${navLinksHtml}
    </nav>
  </header>
  <main style="max-width:980px;margin:0 auto;">
    ${bodyHtml}
  </main>
  <footer style="max-width:980px;margin:40px auto 0;border-top:1px solid #F0DFE4;padding-top:16px;font-size:13px;color:#7D6670;">
    <p>Dulzara · Tienda multimarca de maquillaje, belleza y cuidado personal en Barranquilla y Soledad, Colombia.</p>
  </footer>
</body>
</html>`;
}

function extractRequestInfo(req: ApiRequestLike): {
  path: string;
  hasFilterQuery: boolean;
} {
  let path = '/';
  let hasFilterQuery = false;

  const queryPath = req.query?.path;
  if (typeof queryPath === 'string' && queryPath.trim()) {
    path = queryPath.trim();
  } else if (Array.isArray(queryPath) && queryPath[0]) {
    path = queryPath[0].trim();
  }

  if (req.url) {
    try {
      const parsed = new URL(req.url, CANONICAL_ORIGIN);
      const p = parsed.searchParams.get('path');
      if (p) path = p.trim();
      else if (path === '/') path = parsed.pathname;

      for (const key of ['q', 'min', 'max', 'sort', 'disp', 'marca']) {
        if (parsed.searchParams.has(key)) {
          hasFilterQuery = true;
          break;
        }
      }
    } catch {
      // Keep defaults
    }
  }

  return {
    path: path.replace(/\/+$/, '') || '/',
    hasFilterQuery,
  };
}

export default async function handler(
  req: ApiRequestLike,
  res: ApiResponseLike
) {
  const { path: cleanPath, hasFilterQuery } = extractRequestInfo(req);
  const parts = cleanPath.split('/').filter(Boolean);

  const {
    brands,
    categories,
    products,
    brandsOk,
    productsOk,
    canCache,
  } = await getSeoData();
  const seoCacheControl = canCache
    ? 'public, s-maxage=21600, stale-while-revalidate=86400'
    : 'no-store';
  const availableProducts = products.filter(isProductAvailable);
  const brandsById = new Map(brands.map((b) => [b.id, b]));

  const resolveCategorySlug = (catName: string): string => {
    const matched = categories.find(
      (c) => c.name.toLowerCase() === catName.toLowerCase() || c.slug === toSlug(catName)
    );
    return matched ? matched.slug : toSlug(catName);
  };

  // Build active categories list for navigation & directory
  const activeNavCategories: Array<{
    name: string;
    slug: string;
    description: string;
    subcategories: SubcategoryRecord[];
  }> = [];

  const seenCatSlugs = new Set<string>();
  for (const cat of categories) {
    const hasProds = availableProducts.some(
      (p) =>
        p.category.toLowerCase() === cat.name.toLowerCase() ||
        toSlug(p.category) === cat.slug
    );
    if (hasProds) {
      seenCatSlugs.add(cat.slug);
      activeNavCategories.push({
        name: cat.name,
        slug: cat.slug,
        description:
          cat.description ||
          CATEGORY_SEO_FALLBACK[cat.slug]?.description ||
          `Explora productos originales de ${cat.name} en Dulzara.`,
        subcategories: cat.subcategories,
      });
    }
  }
  for (const prod of availableProducts) {
    const slug = toSlug(prod.category);
    if (slug && !seenCatSlugs.has(slug)) {
      seenCatSlugs.add(slug);
      activeNavCategories.push({
        name: prod.category,
        slug,
        description:
          CATEGORY_SEO_FALLBACK[slug]?.description ||
          `Explora productos originales de ${prod.category} en Dulzara.`,
        subcategories: [],
      });
    }
  }

  const baseGraph: unknown[] = [
    {
      '@type': 'WebSite',
      '@id': `${CANONICAL_ORIGIN}/#website`,
      name: 'Dulzara',
      alternateName: ['Dulzara Cosméticos', 'Dulzara Barranquilla'],
      url: `${CANONICAL_ORIGIN}/`,
      potentialAction: {
        '@type': 'SearchAction',
        target: {
          '@type': 'EntryPoint',
          urlTemplate: `${CANONICAL_ORIGIN}/catalogo?q={search_term_string}`,
        },
        'query-input': 'required name=search_term_string',
      },
    },
    {
      '@type': ['Organization', 'OnlineStore'],
      '@id': `${CANONICAL_ORIGIN}/#store`,
      name: 'Dulzara',
      alternateName: 'Dulzara Cosméticos',
      url: `${CANONICAL_ORIGIN}/`,
      logo: {
        '@type': 'ImageObject',
        url: DEFAULT_OG_IMAGE,
        width: 512,
        height: 512,
      },
      image: DEFAULT_OG_IMAGE,
      description: HOME_DESCRIPTION,
      currenciesAccepted: 'COP',
      priceRange: '$$',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Barranquilla',
        addressRegion: 'Atlántico',
        addressCountry: 'CO',
      },
      areaServed: [
        { '@type': 'City', name: 'Barranquilla' },
        { '@type': 'City', name: 'Soledad' },
      ],
    },
  ];

  const defaultRobots = hasFilterQuery
    ? 'noindex, follow'
    : 'index, follow, max-image-preview:large';

  // Route 1: /catalogo
  if (parts.length === 1 && parts[0] === 'catalogo') {
    const canonicalUrl = `${CANONICAL_ORIGIN}/catalogo`;
    const title = 'Catálogo de Maquillaje y Belleza en Barranquilla | Dulzara';
    const description =
      'Explora el catálogo completo de maquillaje, skincare, cuidado personal y marcas originales en Dulzara con domicilios rápidos en Barranquilla y Soledad.';

    const graph: unknown[] = [
      ...baseGraph,
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: title,
        description,
        isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${CANONICAL_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'Catálogo', item: canonicalUrl },
        ],
      },
      ...(availableProducts.length > 0
        ? [
            {
              '@type': 'ItemList',
              name: 'Catálogo Completo Dulzara',
              url: canonicalUrl,
              numberOfItems: availableProducts.length,
              itemListElement: availableProducts.slice(0, 40).map((prod, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                url: `${CANONICAL_ORIGIN}/productos/${prod.slug}`,
                item: buildProductSchema(prod, brandsById),
              })),
            },
          ]
        : []),
    ];

    const productsListHtml = availableProducts
      .slice(0, 60)
      .map((prod) => {
        const brand = prod.isRecognizedBrand && prod.brandId ? brandsById.get(prod.brandId) : undefined;
        return `<li style="margin-bottom:12px;"><a href="${CANONICAL_ORIGIN}/productos/${escapeHtml(prod.slug)}" style="font-weight:600;color:#382A30;">${escapeHtml(prod.name)}</a>${brand ? ` · <a href="${CANONICAL_ORIGIN}/marcas/${escapeHtml(brand.slug)}" style="color:#8F5769;">${escapeHtml(brand.name)}</a>` : ''} — <strong>${escapeHtml(formatCOP(prod.price))}</strong></li>`;
      })
      .join('');

    const html = renderHtmlDocument({
      title,
      description,
      canonicalUrl,
      ogImage: DEFAULT_OG_IMAGE,
      robots: defaultRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${CANONICAL_ORIGIN}/">Inicio</a> / <span>Catálogo</span></nav><h1>Catálogo Oficial de Maquillaje y Belleza en Dulzara</h1><p>${escapeHtml(description)}</p><section><h2>Productos disponibles (${availableProducts.length})</h2><ul>${productsListHtml}</ul></section>`,
    });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', seoCacheControl);
    res.status(200).send(html);
    return;
  }

  // Route 2: /categorias (Directory)
  if (parts.length === 1 && (parts[0] === 'categorias' || parts[0] === 'categoria')) {
    const canonicalUrl = `${CANONICAL_ORIGIN}/categorias`;
    const title = 'Categorías de Maquillaje, Skincare y Belleza | Dulzara Barranquilla';
    const description =
      'Navega por todas las categorías y subcategorías de maquillaje, rostro, ojos, labios, skincare y accesorios disponibles en Dulzara Barranquilla.';

    const graph: unknown[] = [
      ...baseGraph,
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: title,
        description,
        isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${CANONICAL_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'Categorías', item: canonicalUrl },
        ],
      },
      ...(activeNavCategories.length > 0
        ? [
            {
              '@type': 'ItemList',
              name: 'Categorías de Belleza en Dulzara',
              url: canonicalUrl,
              numberOfItems: activeNavCategories.length,
              itemListElement: activeNavCategories.map((cat, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                name: cat.name,
                url: `${CANONICAL_ORIGIN}/categorias/${cat.slug}`,
              })),
            },
          ]
        : []),
    ];

    const categoriesHtml = activeNavCategories
      .map((cat) => {
        const catCount = availableProducts.filter(
          (p) => toSlug(p.category) === cat.slug || p.category.toLowerCase() === cat.name.toLowerCase()
        ).length;
        const activeSubs = cat.subcategories.filter((sub) =>
          availableProducts.some(
            (p) =>
              (toSlug(p.category) === cat.slug || p.category.toLowerCase() === cat.name.toLowerCase()) &&
              toSlug(p.subcategory) === sub.slug
          )
        );
        const subLinks = activeSubs.length
          ? `<p style="margin:4px 0 0;font-size:13px;">Subcategorías: ${activeSubs
              .map(
                (sub) =>
                  `<a href="${CANONICAL_ORIGIN}/categorias/${escapeHtml(cat.slug)}/${escapeHtml(sub.slug)}" style="color:#8F5769;">${escapeHtml(sub.name)}</a>`
              )
              .join(' · ')}</p>`
          : '';
        return `<li style="margin-bottom:16px;"><h2><a href="${CANONICAL_ORIGIN}/categorias/${escapeHtml(cat.slug)}" style="color:#382A30;">${escapeHtml(cat.name)}</a></h2><p style="margin:4px 0;">${escapeHtml(cat.description)} (${catCount} productos)</p>${subLinks}</li>`;
      })
      .join('');

    const html = renderHtmlDocument({
      title,
      description,
      canonicalUrl,
      ogImage: DEFAULT_OG_IMAGE,
      robots: defaultRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${CANONICAL_ORIGIN}/">Inicio</a> / <span>Categorías</span></nav><h1>Categorías de Maquillaje y Cuidado Personal</h1><p>${escapeHtml(description)}</p><ul>${categoriesHtml}</ul>`,
    });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', seoCacheControl);
    res.status(200).send(html);
    return;
  }

  // Route 3: /categorias/:slug and /categorias/:slug/:subSlug
  if (parts.length >= 2 && (parts[0] === 'categorias' || parts[0] === 'categoria')) {
    const requestedCatSlug = toSlug(decodeURIComponent(parts[1]));
    const requestedSubSlug = parts[2] ? toSlug(decodeURIComponent(parts[2])) : '';

    const matchedDynCat = categories.find(
      (c) => c.slug === requestedCatSlug || toSlug(c.name) === requestedCatSlug
    );
    const fallbackMeta = CATEGORY_SEO_FALLBACK[requestedCatSlug];
    const matchedFromProducts = availableProducts.find(
      (p) => toSlug(p.category) === requestedCatSlug
    );

    const categoryName =
      matchedDynCat?.name || fallbackMeta?.name || matchedFromProducts?.category || '';
    const categorySlug = matchedDynCat?.slug || fallbackMeta?.slug || requestedCatSlug;

    const catProducts = categoryName
      ? availableProducts.filter(
          (p) =>
            p.category.toLowerCase() === categoryName.toLowerCase() ||
            toSlug(p.category) === categorySlug
        )
      : [];

    if (!categoryName || catProducts.length === 0) {
      const html = renderHtmlDocument({
        title: 'Categoría no disponible | Dulzara',
        description:
          'Explora las categorías activas de maquillaje y belleza en Dulzara Barranquilla.',
        canonicalUrl: `${CANONICAL_ORIGIN}/categorias`,
        ogImage: DEFAULT_OG_IMAGE,
        robots: 'noindex, follow',
        jsonLd: { '@context': 'https://schema.org', '@graph': baseGraph },
        navCategories: activeNavCategories,
        bodyHtml: `<h1>Categoría no disponible</h1><p>No encontramos productos disponibles en esta categoría actualmente.</p><p><a href="${CANONICAL_ORIGIN}/categorias">Ver todas las categorías</a></p>`,
      });
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(productsOk ? 404 : 200).send(html);
      return;
    }

    // Subcategory route handling
    if (requestedSubSlug) {
      const matchedSub = matchedDynCat?.subcategories.find(
        (s) => s.slug === requestedSubSlug || toSlug(s.name) === requestedSubSlug
      );
      const matchedSubProduct = catProducts.find(
        (p) => toSlug(p.subcategory) === requestedSubSlug
      );
      const subName = matchedSub?.name || matchedSubProduct?.subcategory || '';
      const subSlug = matchedSub?.slug || requestedSubSlug;
      const subProducts = subName
        ? catProducts.filter(
            (p) =>
              p.subcategory.toLowerCase() === subName.toLowerCase() ||
              toSlug(p.subcategory) === subSlug
          )
        : [];

      if (!subName || subProducts.length === 0) {
        const html = renderHtmlDocument({
          title: `${categoryName} | Dulzara Barranquilla`,
          description: `Explora productos de ${categoryName} disponibles en Dulzara.`,
          canonicalUrl: `${CANONICAL_ORIGIN}/categorias/${categorySlug}`,
          ogImage: DEFAULT_OG_IMAGE,
          robots: 'noindex, follow',
          jsonLd: { '@context': 'https://schema.org', '@graph': baseGraph },
          navCategories: activeNavCategories,
          bodyHtml: `<h1>Subcategoría no disponible</h1><p>Explora todos los productos disponibles en <a href="${CANONICAL_ORIGIN}/categorias/${escapeHtml(categorySlug)}">${escapeHtml(categoryName)}</a>.</p>`,
        });
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.status(productsOk ? 404 : 200).send(html);
        return;
      }

      const canonicalUrl = `${CANONICAL_ORIGIN}/categorias/${categorySlug}/${subSlug}`;
      const title = `${subName} de ${categoryName} en Barranquilla | Dulzara`;
      const description = `Compra ${subName.toLowerCase()} en nuestra sección de ${categoryName} en Dulzara. Productos originales con domicilios rápidos en Barranquilla y Soledad.`;

      const graph: unknown[] = [
        ...baseGraph,
        {
          '@type': 'CollectionPage',
          '@id': `${canonicalUrl}#webpage`,
          url: canonicalUrl,
          name: title,
          description,
          isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${CANONICAL_ORIGIN}/` },
            { '@type': 'ListItem', position: 2, name: 'Categorías', item: `${CANONICAL_ORIGIN}/categorias` },
            {
              '@type': 'ListItem',
              position: 3,
              name: categoryName,
              item: `${CANONICAL_ORIGIN}/categorias/${categorySlug}`,
            },
            { '@type': 'ListItem', position: 4, name: subName, item: canonicalUrl },
          ],
        },
        {
          '@type': 'ItemList',
          name: `${subName} en ${categoryName} - Dulzara`,
          url: canonicalUrl,
          numberOfItems: subProducts.length,
          itemListElement: subProducts.slice(0, 30).map((prod, idx) => ({
            '@type': 'ListItem',
            position: idx + 1,
            url: `${CANONICAL_ORIGIN}/productos/${prod.slug}`,
            item: buildProductSchema(prod, brandsById),
          })),
        },
      ];

      const html = renderHtmlDocument({
        title,
        description,
        canonicalUrl,
        ogImage: isSafeHttpUrl(matchedDynCat?.imageUrl)
          ? matchedDynCat.imageUrl
          : DEFAULT_OG_IMAGE,
        robots: defaultRobots,
        jsonLd: { '@context': 'https://schema.org', '@graph': graph },
        navCategories: activeNavCategories,
        bodyHtml: `<nav aria-label="Breadcrumb"><a href="${CANONICAL_ORIGIN}/">Inicio</a> / <a href="${CANONICAL_ORIGIN}/categorias">Categorías</a> / <a href="${CANONICAL_ORIGIN}/categorias/${escapeHtml(categorySlug)}">${escapeHtml(categoryName)}</a> / <span>${escapeHtml(subName)}</span></nav><h1>${escapeHtml(subName)} · ${escapeHtml(categoryName)}</h1><p>${escapeHtml(description)}</p><ul>${subProducts
          .map(
            (prod) =>
              `<li style="margin-bottom:10px;"><a href="${CANONICAL_ORIGIN}/productos/${escapeHtml(prod.slug)}">${escapeHtml(prod.name)}</a> — <strong>${escapeHtml(formatCOP(prod.price))}</strong></li>`
          )
          .join('')}</ul>`,
      });

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', seoCacheControl);
      res.status(200).send(html);
      return;
    }

    // Category page
    const canonicalUrl = `${CANONICAL_ORIGIN}/categorias/${categorySlug}`;
    const title =
      fallbackMeta?.title || `${categoryName} en Barranquilla y Soledad | Dulzara`;
    const description =
      matchedDynCat?.description ||
      fallbackMeta?.description ||
      `Explora nuestra colección de ${categoryName} original en Dulzara con domicilios rápidos en Barranquilla y Soledad.`;

    const activeSubs = (matchedDynCat?.subcategories || []).filter((sub) =>
      catProducts.some((p) => toSlug(p.subcategory) === sub.slug)
    );

    const graph: unknown[] = [
      ...baseGraph,
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: title,
        description,
        isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${CANONICAL_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'Categorías', item: `${CANONICAL_ORIGIN}/categorias` },
          { '@type': 'ListItem', position: 3, name: categoryName, item: canonicalUrl },
        ],
      },
      {
        '@type': 'ItemList',
        name: `Catálogo de ${categoryName} - Dulzara`,
        url: canonicalUrl,
        numberOfItems: catProducts.length,
        itemListElement: catProducts.slice(0, 36).map((prod, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: `${CANONICAL_ORIGIN}/productos/${prod.slug}`,
          item: buildProductSchema(prod, brandsById),
        })),
      },
    ];

    const subNavHtml = activeSubs.length
      ? `<section><h2>Subcategorías de ${escapeHtml(categoryName)}</h2><p>${activeSubs
          .map(
            (sub) =>
              `<a href="${CANONICAL_ORIGIN}/categorias/${escapeHtml(categorySlug)}/${escapeHtml(sub.slug)}" style="color:#8F5769;margin-right:12px;">${escapeHtml(sub.name)}</a>`
          )
          .join('')}</p></section>`
      : '';

    const html = renderHtmlDocument({
      title,
      description,
      canonicalUrl,
      ogImage: isSafeHttpUrl(matchedDynCat?.imageUrl)
        ? matchedDynCat.imageUrl
        : DEFAULT_OG_IMAGE,
      robots: defaultRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${CANONICAL_ORIGIN}/">Inicio</a> / <a href="${CANONICAL_ORIGIN}/categorias">Categorías</a> / <span>${escapeHtml(categoryName)}</span></nav><h1>${escapeHtml(categoryName)} en Dulzara</h1><p>${escapeHtml(description)}</p>${subNavHtml}<section><h2>Productos disponibles (${catProducts.length})</h2><ul>${catProducts
        .map(
          (prod) =>
            `<li style="margin-bottom:10px;"><a href="${CANONICAL_ORIGIN}/productos/${escapeHtml(prod.slug)}">${escapeHtml(prod.name)}</a> — <strong>${escapeHtml(formatCOP(prod.price))}</strong></li>`
        )
        .join('')}</ul></section>`,
    });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', seoCacheControl);
    res.status(200).send(html);
    return;
  }

  // Route 4: /marcas
  if (parts.length === 1 && (parts[0] === 'marcas' || parts[0] === 'marca')) {
    const canonicalUrl = `${CANONICAL_ORIGIN}/marcas`;
    const title = 'Marcas de Maquillaje y Belleza en Barranquilla | Dulzara';
    const description =
      'Explora las marcas de maquillaje, skincare y belleza originales disponibles en Dulzara con domicilios rápidos y directos en Barranquilla y Soledad.';

    const activeBrands = brands.filter((brand) =>
      availableProducts.some((p) => p.isRecognizedBrand && p.brandId === brand.id)
    );

    const graph: unknown[] = [
      ...baseGraph,
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: title,
        description,
        isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${CANONICAL_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'Marcas', item: canonicalUrl },
        ],
      },
      ...(activeBrands.length > 0
        ? [
            {
              '@type': 'ItemList',
              name: 'Marcas de Belleza Disponibles en Dulzara',
              url: canonicalUrl,
              numberOfItems: activeBrands.length,
              itemListElement: activeBrands.map((brand, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                url: `${CANONICAL_ORIGIN}/marcas/${brand.slug}`,
                item: {
                  '@type': 'Brand',
                  name: brand.name,
                  url: `${CANONICAL_ORIGIN}/marcas/${brand.slug}`,
                },
              })),
            },
          ]
        : []),
    ];

    const brandCardsHtml =
      activeBrands.length > 0
        ? `<section><h2>Marcas disponibles</h2><ul>${activeBrands
            .map((brand) => {
              const count = availableProducts.filter(
                (p) => p.isRecognizedBrand && p.brandId === brand.id
              ).length;
              return `<li style="margin-bottom:14px;"><a href="${CANONICAL_ORIGIN}/marcas/${escapeHtml(brand.slug)}" style="font-weight:600;color:#382A30;">${escapeHtml(brand.name)}</a> (${count} ${count === 1 ? 'producto disponible' : 'productos disponibles'})${brand.description ? `<p style="margin:4px 0 0;color:#6E5A63;">${escapeHtml(brand.description)}</p>` : ''}</li>`;
            })
            .join('')}</ul></section>`
        : '<p>Estamos preparando nuestras colecciones de marcas de belleza en Dulzara.</p>';

    const html = renderHtmlDocument({
      title,
      description,
      canonicalUrl,
      ogImage: DEFAULT_OG_IMAGE,
      robots: defaultRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${CANONICAL_ORIGIN}/">Inicio</a> / <span>Marcas</span></nav><h1>Marcas en Dulzara</h1><p>${escapeHtml(description)}</p>${brandCardsHtml}`,
    });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', seoCacheControl);
    res.status(200).send(html);
    return;
  }

  // Route 5: /marcas/:slug
  if (parts.length >= 2 && (parts[0] === 'marcas' || parts[0] === 'marca')) {
    const requestedSlug = toSlug(decodeURIComponent(parts[1]));
    const brand = brands.find(
      (b) =>
        b.slug === requestedSlug ||
        toSlug(b.name) === requestedSlug ||
        b.id.toLowerCase() === requestedSlug
    );

    if (!brand) {
      const html = renderHtmlDocument({
        title: 'Marca no encontrada | Dulzara',
        description:
          'Explora las marcas disponibles en Dulzara, tu tienda de maquillaje y belleza en Barranquilla y Soledad.',
        canonicalUrl: `${CANONICAL_ORIGIN}/marcas`,
        ogImage: DEFAULT_OG_IMAGE,
        robots: 'noindex, follow',
        jsonLd: { '@context': 'https://schema.org', '@graph': baseGraph },
        navCategories: activeNavCategories,
        bodyHtml: `<h1>Marca no encontrada</h1><p>Esta marca no se encuentra disponible actualmente en Dulzara.</p><p><a href="${CANONICAL_ORIGIN}/marcas">Explorar todas las marcas</a></p>`,
      });
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(brandsOk ? 404 : 200).send(html);
      return;
    }

    const canonicalUrl = `${CANONICAL_ORIGIN}/marcas/${brand.slug}`;
    const title = `${brand.name} en Dulzara | Maquillaje y Belleza en Barranquilla`;
    const rawDesc = brand.description
      ? `${brand.description} Compra ${brand.name} original en Dulzara con domicilios rápidos en Barranquilla y Soledad.`
      : `Compra productos originales de ${brand.name} en Dulzara. Maquillaje y cuidado personal con domicilios rápidos en Barranquilla y Soledad y pedido fácil por WhatsApp.`;
    const description =
      rawDesc.length > 158 ? `${rawDesc.slice(0, 155).trim()}...` : rawDesc;
    const ogImage = isSafeHttpUrl(brand.logoUrl) ? brand.logoUrl : DEFAULT_OG_IMAGE;

    const brandProducts = availableProducts.filter(
      (p) => p.isRecognizedBrand && p.brandId === brand.id
    );

    const brandRobots =
      brandProducts.length === 0 ? 'noindex, follow' : defaultRobots;

    const graph: unknown[] = [
      ...baseGraph,
      {
        '@type': 'Brand',
        '@id': `${canonicalUrl}#brand`,
        name: brand.name,
        url: canonicalUrl,
        ...(brand.description ? { description: brand.description } : {}),
        ...(isSafeHttpUrl(brand.logoUrl) ? { logo: brand.logoUrl } : {}),
      },
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: title,
        description,
        isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
        about: { '@id': `${canonicalUrl}#brand` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${CANONICAL_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'Marcas', item: `${CANONICAL_ORIGIN}/marcas` },
          { '@type': 'ListItem', position: 3, name: brand.name, item: canonicalUrl },
        ],
      },
      ...(brandProducts.length > 0
        ? [
            {
              '@type': 'ItemList',
              name: `Productos de ${brand.name} en Dulzara`,
              url: canonicalUrl,
              numberOfItems: brandProducts.length,
              itemListElement: brandProducts.slice(0, 40).map((prod, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                url: `${CANONICAL_ORIGIN}/productos/${prod.slug}`,
                item: buildProductSchema(prod, brandsById),
              })),
            },
          ]
        : []),
    ];

    const productsHtml =
      brandProducts.length > 0
        ? `<section><h2>Productos de ${escapeHtml(brand.name)}</h2><ul>${brandProducts
            .map(
              (prod) =>
                `<li style="margin-bottom:14px;"><article><h3><a href="${CANONICAL_ORIGIN}/productos/${escapeHtml(prod.slug)}" style="color:#382A30;">${escapeHtml(prod.name)}</a></h3><p style="margin:4px 0;"><strong>${escapeHtml(formatCOP(prod.price))}</strong> · ${escapeHtml(prod.category)}</p>${prod.shortDescription || prod.description ? `<p style="margin:4px 0;color:#6E5A63;">${escapeHtml(prod.shortDescription || prod.description)}</p>` : ''}</article></li>`
            )
            .join('')}</ul></section>`
        : `<p>Pronto añadiremos nuevas referencias de ${escapeHtml(brand.name)} en Dulzara.</p>`;

    const html = renderHtmlDocument({
      title,
      description,
      canonicalUrl,
      ogImage,
      robots: brandRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${CANONICAL_ORIGIN}/">Inicio</a> / <a href="${CANONICAL_ORIGIN}/marcas">Marcas</a> / <span>${escapeHtml(brand.name)}</span></nav><h1>${escapeHtml(brand.name)}</h1><p>${escapeHtml(brand.description || description)}</p>${productsHtml}`,
    });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', seoCacheControl);
    res.status(200).send(html);
    return;
  }

  // Route 6: /productos/:slug
  if (parts.length >= 2 && (parts[0] === 'productos' || parts[0] === 'producto')) {
    const requestedSlug = toSlug(decodeURIComponent(parts[1]));
    const product = products.find(
      (p) =>
        p.slug === requestedSlug ||
        toSlug(p.name) === requestedSlug ||
        p.id.toLowerCase() === requestedSlug
    );

    if (!product) {
      const html = renderHtmlDocument({
        title: 'Producto no encontrado | Dulzara',
        description:
          'Explora nuestro catálogo de maquillaje y cuidado personal en Dulzara Barranquilla.',
        canonicalUrl: `${CANONICAL_ORIGIN}/catalogo`,
        ogImage: DEFAULT_OG_IMAGE,
        robots: 'noindex, follow',
        jsonLd: { '@context': 'https://schema.org', '@graph': baseGraph },
        navCategories: activeNavCategories,
        bodyHtml: `<h1>Producto no encontrado</h1><p>Este producto no se encuentra disponible actualmente en Dulzara.</p><p><a href="${CANONICAL_ORIGIN}/catalogo">Explorar catálogo completo</a></p>`,
      });
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(productsOk ? 404 : 200).send(html);
      return;
    }

    const canonicalUrl = `${CANONICAL_ORIGIN}/productos/${product.slug}`;
    const catSlug = resolveCategorySlug(product.category);
    const subSlug = toSlug(product.subcategory);
    const brand =
      product.isRecognizedBrand && product.brandId
        ? brandsById.get(product.brandId)
        : undefined;
    const title = brand
      ? `${product.name} · ${brand.name} | Dulzara Barranquilla`
      : `${product.name} | Dulzara Barranquilla`;
    const rawDesc =
      product.shortDescription && product.description
        ? `${product.shortDescription} ${product.description}`
        : product.description || product.shortDescription || title;
    const description =
      rawDesc.length > 158 ? `${rawDesc.slice(0, 155).trim()}...` : rawDesc;
    const ogImage = isSafeHttpUrl(product.imageUrl)
      ? product.imageUrl
      : DEFAULT_OG_IMAGE;

    const breadcrumbItems = [
      { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${CANONICAL_ORIGIN}/` },
      { '@type': 'ListItem', position: 2, name: 'Categorías', item: `${CANONICAL_ORIGIN}/categorias` },
      {
        '@type': 'ListItem',
        position: 3,
        name: product.category,
        item: `${CANONICAL_ORIGIN}/categorias/${catSlug}`,
      },
      ...(product.subcategory && subSlug
        ? [
            {
              '@type': 'ListItem',
              position: 4,
              name: product.subcategory,
              item: `${CANONICAL_ORIGIN}/categorias/${catSlug}/${subSlug}`,
            },
            { '@type': 'ListItem', position: 5, name: product.name, item: canonicalUrl },
          ]
        : [{ '@type': 'ListItem', position: 4, name: product.name, item: canonicalUrl }]),
    ];

    const graph: unknown[] = [
      ...baseGraph,
      buildProductSchema(product, brandsById),
      {
        '@type': 'BreadcrumbList',
        itemListElement: breadcrumbItems,
      },
    ];

    const sameBrandProducts = brand
      ? availableProducts
          .filter((p) => p.id !== product.id && p.isRecognizedBrand && p.brandId === brand.id)
          .slice(0, 5)
      : [];

    const relatedCategoryProducts = availableProducts
      .filter((p) => p.id !== product.id && toSlug(p.category) === catSlug)
      .slice(0, 5);

    const shadesHtml =
      product.shadeNames.length > 0
        ? `<p><strong>Variantes disponibles:</strong> ${escapeHtml(product.shadeNames.join(', '))}</p>`
        : '';

    const benefitsHtml =
      product.benefits.length > 0
        ? `<section><h2>Beneficios</h2><ul>${product.benefits
            .map((b) => `<li>${escapeHtml(b)}</li>`)
            .join('')}</ul></section>`
        : '';

    const sameBrandHtml =
      brand && sameBrandProducts.length > 0
        ? `<section><h2>Más de ${escapeHtml(brand.name)}</h2><ul>${sameBrandProducts
            .map(
              (p) =>
                `<li><a href="${CANONICAL_ORIGIN}/productos/${escapeHtml(p.slug)}">${escapeHtml(p.name)}</a> — ${escapeHtml(formatCOP(p.price))}</li>`
            )
            .join('')}</ul></section>`
        : '';

    const relatedHtml =
      relatedCategoryProducts.length > 0
        ? `<section><h2>Productos relacionados en ${escapeHtml(product.category)}</h2><ul>${relatedCategoryProducts
            .map(
              (p) =>
                `<li><a href="${CANONICAL_ORIGIN}/productos/${escapeHtml(p.slug)}">${escapeHtml(p.name)}</a> — ${escapeHtml(formatCOP(p.price))}</li>`
            )
            .join('')}</ul></section>`
        : '';

    const html = renderHtmlDocument({
      title,
      description,
      canonicalUrl,
      ogImage,
      ogType: 'product',
      robots: defaultRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${CANONICAL_ORIGIN}/">Inicio</a> / <a href="${CANONICAL_ORIGIN}/categorias">Categorías</a> / <a href="${CANONICAL_ORIGIN}/categorias/${escapeHtml(catSlug)}">${escapeHtml(product.category)}</a>${product.subcategory && subSlug ? ` / <a href="${CANONICAL_ORIGIN}/categorias/${escapeHtml(catSlug)}/${escapeHtml(subSlug)}">${escapeHtml(product.subcategory)}</a>` : ''} / <span>${escapeHtml(product.name)}</span></nav><h1>${escapeHtml(product.name)}</h1>${brand ? `<p>Marca: <a href="${CANONICAL_ORIGIN}/marcas/${escapeHtml(brand.slug)}">${escapeHtml(brand.name)}</a></p>` : ''}<p><strong>${escapeHtml(formatCOP(product.price))}</strong></p><p>${escapeHtml(product.description || product.shortDescription)}</p>${shadesHtml}${benefitsHtml}${product.howToUse ? `<section><h2>Modo de uso</h2><p>${escapeHtml(product.howToUse)}</p></section>` : ''}${product.ingredients ? `<section><h2>Ingredientes</h2><p>${escapeHtml(product.ingredients)}</p></section>` : ''}${sameBrandHtml}${relatedHtml}`,
    });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', seoCacheControl);
    res.status(200).send(html);
    return;
  }

  // Default Route: Home (/)
  const featuredProducts = availableProducts.filter((p) => p.isFeatured).slice(0, 8);
  const recentProducts = [...availableProducts]
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, 12);

  const homeGraph: unknown[] = [
    ...baseGraph,
    ...(availableProducts.length > 0
      ? [
          {
            '@type': 'ItemList',
            name: 'Catálogo Oficial Dulzara - Maquillaje y Cuidado Personal',
            url: `${CANONICAL_ORIGIN}/`,
            numberOfItems: availableProducts.length,
            itemListElement: (featuredProducts.length > 0 ? featuredProducts : recentProducts)
              .slice(0, 16)
              .map((prod, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                url: `${CANONICAL_ORIGIN}/productos/${prod.slug}`,
                item: buildProductSchema(prod, brandsById),
              })),
          },
        ]
      : []),
  ];

  const featuredHtml =
    featuredProducts.length > 0
      ? `<section><h2>Destacados</h2><ul>${featuredProducts
          .map(
            (p) =>
              `<li><a href="${CANONICAL_ORIGIN}/productos/${escapeHtml(p.slug)}">${escapeHtml(p.name)}</a> — ${escapeHtml(formatCOP(p.price))}</li>`
          )
          .join('')}</ul></section>`
      : '';

  const categoriesLinksHtml =
    activeNavCategories.length > 0
      ? `<section><h2>Categorías principales</h2><ul>${activeNavCategories
          .map(
            (c) =>
              `<li><a href="${CANONICAL_ORIGIN}/categorias/${escapeHtml(c.slug)}">${escapeHtml(c.name)}</a></li>`
          )
          .join('')}</ul></section>`
      : '';

  const brandsLinksHtml =
    brands.length > 0
      ? `<section><h2>Marcas</h2><ul>${brands
          .slice(0, 12)
          .map(
            (b) =>
              `<li><a href="${CANONICAL_ORIGIN}/marcas/${escapeHtml(b.slug)}">${escapeHtml(b.name)}</a></li>`
          )
          .join('')}</ul></section>`
      : '';

  const html = renderHtmlDocument({
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    canonicalUrl: `${CANONICAL_ORIGIN}/`,
    ogImage: DEFAULT_OG_IMAGE,
    robots: defaultRobots,
    jsonLd: { '@context': 'https://schema.org', '@graph': homeGraph },
    navCategories: activeNavCategories,
    bodyHtml: `<h1>Dulzara · Tienda de Maquillaje y Belleza en Barranquilla</h1><p>${escapeHtml(HOME_DESCRIPTION)}</p><p><a href="${CANONICAL_ORIGIN}/catalogo">Explorar catálogo completo</a> · <a href="${CANONICAL_ORIGIN}/categorias">Ver categorías</a> · <a href="${CANONICAL_ORIGIN}/marcas">Ver marcas</a></p>${featuredHtml}${categoriesLinksHtml}${brandsLinksHtml}`,
  });

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', seoCacheControl);
  res.status(200).send(html);
}
