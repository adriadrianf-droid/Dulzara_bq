import {
  CANONICAL_ORIGIN,
  getWarmCatalogSnapshot,
  loadServerCatalog,
  loadStaticOrExternalBackup,
} from './_lib/catalogCore.js';
import {
  SITE_DEFAULT_OG_IMAGE,
  SEMANTIC_HUBS,
  SEMANTIC_HUB_LIST,
  isSemanticHubSlug,
  selectProductsForSemanticHub,
  buildHomeFaqs,
  buildHubFaqs,
  buildCategoryFaqs,
  buildBrandFaqs,
  buildStoreOrganizationNode,
  buildWebSiteNode,
  buildOfferShippingDetails,
  buildFaqPageNode,
  type AeoFaqItem,
  type SeoStoreSettingsLike,
} from './_lib/seoAeoContent.js';

const DEFAULT_OG_IMAGE = SITE_DEFAULT_OG_IMAGE;
const DEFAULT_INDEX_ROBOTS =
  'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

const HOME_TITLE = 'Dulzara Store | Maquillaje Original en Barranquilla';
const HOME_DESCRIPTION =
  'Compra maquillaje original y skincare en Barranquilla y Soledad. Domicilios rápidos, asesoría de tonos por WhatsApp y marcas top en Dulzara Store.';

const CATEGORY_SEO_FALLBACK: Record<
  string,
  { name: string; slug: string; title: string; description: string }
> = {
  rostro: {
    name: 'Rostro',
    slug: 'rostro',
    title: 'Maquillaje para Rostro en Barranquilla | Dulzara Store',
    description:
      'Compra bases, correctores, polvos, rubores e iluminadores originales en Dulzara Store con domicilios rápidos en Barranquilla y Soledad.',
  },
  'ojos-y-cejas': {
    name: 'Ojos y Cejas',
    slug: 'ojos-y-cejas',
    title: 'Maquillaje para Ojos y Cejas | Dulzara Barranquilla',
    description:
      'Encuentra pestañinas, delineadores de larga duración y geles de cejas originales en Dulzara Store con entrega rápida en Barranquilla y Soledad.',
  },
  labios: {
    name: 'Labios',
    slug: 'labios',
    title: 'Tintas de Labios, Labiales y Gloss | Dulzara Store',
    description:
      'Descubre tintas de labios, labiales, delineadores y gloss hidratantes originales en Dulzara Store con domicilios en Barranquilla y Soledad.',
  },
  'skincare-y-cuidado': {
    name: 'Skincare y Cuidado',
    slug: 'skincare-y-cuidado',
    title: 'Skincare y Cuidado Facial en Barranquilla | Dulzara',
    description:
      'Cuida tu piel con sérums, mascarillas, hidratantes y cuidado facial original en Dulzara Store con envíos rápidos en Barranquilla y Soledad.',
  },
  'kits-y-accesorios': {
    name: 'Kits y Accesorios',
    slug: 'kits-y-accesorios',
    title: 'Kits de Maquillaje y Accesorios | Dulzara Barranquilla',
    description:
      'Complementa tu rutina con brochas, esponjas, kits de maquillaje y accesorios originales en Dulzara Store con entrega en Barranquilla y Soledad.',
  },
};

interface ApiRequestLike {
  method?: string;
  url?: string;
  query?: Record<string, string | string[] | undefined>;
}

interface ApiResponseLike {
  status: (code: number) => ApiResponseLike;
  setHeader: (name: string, value: string) => void;
  send: (body: string) => void;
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

function clampMetaDescription(raw: string, fallback: string): string {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!clean) return fallback;
  if (clean.length <= 155) return clean;
  return `${clean.slice(0, 152).trimEnd()}...`;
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

function extractPublicSettings(raw: Record<string, unknown> | null | undefined): SeoStoreSettingsLike {
  if (!raw || typeof raw !== 'object') return {};
  return {
    brandName: typeof raw.brandName === 'string' ? raw.brandName : undefined,
    whatsappNumber: typeof raw.whatsappNumber === 'string' ? raw.whatsappNumber : undefined,
    instagramHandle: typeof raw.instagramHandle === 'string' ? raw.instagramHandle : undefined,
    tiktokHandle: typeof raw.tiktokHandle === 'string' ? raw.tiktokHandle : undefined,
    contactEmail: typeof raw.contactEmail === 'string' ? raw.contactEmail : undefined,
    cityOrigin: typeof raw.cityOrigin === 'string' ? raw.cityOrigin : undefined,
    freeShippingThreshold:
      typeof raw.freeShippingThreshold === 'number' ? raw.freeShippingThreshold : undefined,
    barranquillaShippingCost:
      typeof raw.barranquillaShippingCost === 'number' ? raw.barranquillaShippingCost : undefined,
    soledadShippingCost:
      typeof raw.soledadShippingCost === 'number' ? raw.soledadShippingCost : undefined,
    standardShippingCost:
      typeof raw.standardShippingCost === 'number' ? raw.standardShippingCost : undefined,
  };
}

// Direct unpaginated Firestore queries removed: SEO pages strictly share /api/catalog and catalogCore backups.
const SEO_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours in-memory cache per warm instance

interface SeoDataSnapshot {
  brands: BrandRecord[];
  categories: CategoryRecord[];
  products: ProductRecord[];
  settings: SeoStoreSettingsLike;
  fetchedAt: number;
}

let cachedSeoSnapshot: SeoDataSnapshot | null = null;
let inflightSeoFetch: Promise<{
  brands: BrandRecord[];
  categories: CategoryRecord[];
  products: ProductRecord[];
  settings: SeoStoreSettingsLike;
  brandsOk: boolean;
  productsOk: boolean;
  canCache: boolean;
}> | null = null;

export function resetSeoCacheForTesting(): void {
  cachedSeoSnapshot = null;
  inflightSeoFetch = null;
}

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
      settings?: Record<string, unknown> | null;
    };
    if (!data || !data.ok || !Array.isArray(data.products) || data.products.length === 0) {
      return null;
    }
    return {
      brands: mapPlainBrands(Array.isArray(data.brands) ? data.brands : []),
      categories: mapPlainCategories(Array.isArray(data.categories) ? data.categories : []),
      products: mapPlainProducts(data.products),
      settings: extractPublicSettings(data.settings),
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
  settings: SeoStoreSettingsLike;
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
      settings: cachedSeoSnapshot.settings,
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
      // 0. Reuse warm in-process catalogCore snapshot if co-located (0 HTTP hops, 0 Firestore reads)
      const warmCore = getWarmCatalogSnapshot();
      if (warmCore && warmCore.products.length > 0) {
        const snapshot: SeoDataSnapshot = {
          brands: mapPlainBrands(warmCore.brands),
          categories: mapPlainCategories(warmCore.categories),
          products: mapPlainProducts(warmCore.products),
          settings: extractPublicSettings(warmCore.settings),
          fetchedAt: Date.now(),
        };
        cachedSeoSnapshot = snapshot;
        return {
          brands: snapshot.brands,
          categories: snapshot.categories,
          products: snapshot.products,
          settings: snapshot.settings,
          brandsOk: true,
          productsOk: true,
          canCache: true,
        };
      }

      // 1. Prefer the shared Edge-cached /api/catalog snapshot (0 extra Firestore Read Units for crawlers!)
      const edgeSnapshot = await fetchFromCachedCatalogApi();
      if (edgeSnapshot) {
        cachedSeoSnapshot = edgeSnapshot;
        return {
          brands: edgeSnapshot.brands,
          categories: edgeSnapshot.categories,
          products: edgeSnapshot.products,
          settings: edgeSnapshot.settings,
          brandsOk: true,
          productsOk: true,
          canCache: true,
        };
      }

      // 2. Persistent static/external backup fallback FIRST (0 Firestore reads if /api/catalog failed due to quota!)
      const backup = await loadStaticOrExternalBackup();
      if (backup && backup.products.length > 0) {
        const snapshot: SeoDataSnapshot = {
          brands: mapPlainBrands(backup.brands),
          categories: mapPlainCategories(backup.categories),
          products: mapPlainProducts(backup.products),
          settings: extractPublicSettings(backup.settings),
          fetchedAt: Date.now(),
        };
        cachedSeoSnapshot = snapshot;
        return {
          brands: snapshot.brands,
          categories: snapshot.categories,
          products: snapshot.products,
          settings: snapshot.settings,
          brandsOk: true,
          productsOk: true,
          canCache: true,
        };
      }

      // 3. Last resort: shared paginated catalogCore loader (no 500-doc truncation)
      const coreCatalog = await loadServerCatalog({ preferSharedBackupOnColdStart: true });
      if (coreCatalog && coreCatalog.products.length > 0) {
        const snapshot: SeoDataSnapshot = {
          brands: mapPlainBrands(coreCatalog.brands),
          categories: mapPlainCategories(coreCatalog.categories),
          products: mapPlainProducts(coreCatalog.products),
          settings: extractPublicSettings(coreCatalog.settings),
          fetchedAt: Date.now(),
        };
        cachedSeoSnapshot = snapshot;
        return {
          brands: snapshot.brands,
          categories: snapshot.categories,
          products: snapshot.products,
          settings: snapshot.settings,
          brandsOk: true,
          productsOk: true,
          canCache: !coreCatalog.stale,
        };
      }

      // Preserve last good in-memory snapshot instead of empty HTML
      if (cachedSeoSnapshot) {
        return {
          brands: cachedSeoSnapshot.brands,
          categories: cachedSeoSnapshot.categories,
          products: cachedSeoSnapshot.products,
          settings: cachedSeoSnapshot.settings,
          brandsOk: true,
          productsOk: true,
          canCache: true,
        };
      }

      return {
        brands: [],
        categories: [],
        products: [],
        settings: {},
        brandsOk: false,
        productsOk: false,
        canCache: false,
      };
    } finally {
      inflightSeoFetch = null;
    }
  })();

  return inflightSeoFetch;
}

function buildProductSchema(
  product: ProductRecord,
  brandsById: Map<string, BrandRecord>,
  settings?: SeoStoreSettingsLike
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

  const safePrice = Math.max(0, Math.round(product.price || 0));
  const shippingDetails = buildOfferShippingDetails(safePrice, settings);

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
          '@id': `${CANONICAL_ORIGIN}/marcas/${brand.slug}#brand`,
          name: brand.name,
          url: `${CANONICAL_ORIGIN}/marcas/${brand.slug}`,
        }
      : {
          '@type': 'Brand',
          name: 'Dulzara Store',
        },
    offers: {
      '@type': 'Offer',
      url: productUrl,
      priceCurrency: 'COP',
      price: String(safePrice),
      availability: getSchemaAvailabilityUrl(product),
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@id': `${CANONICAL_ORIGIN}/#store` },
      ...(shippingDetails ? { shippingDetails } : {}),
    },
  };
}

function renderFaqSectionHtml(title: string, faqs: AeoFaqItem[]): string {
  if (!faqs || faqs.length === 0) return '';
  const itemsHtml = faqs
    .map(
      (faq, idx) =>
        `<details${idx === 0 ? ' open' : ''} style="border:1px solid rgba(222,192,202,0.6);border-radius:14px;padding:12px 16px;margin-bottom:10px;background:#FFFDFB;"><summary style="font-weight:600;color:#592B40;cursor:pointer;">${escapeHtml(faq.question)}</summary><p style="margin:8px 0 0;color:#7A4E63;font-size:14px;">${escapeHtml(faq.answer)}</p></details>`
    )
    .join('');
  return `<section aria-label="Preguntas frecuentes" style="margin-top:32px;padding-top:20px;border-top:1px solid rgba(222,192,202,0.5);"><h2>${escapeHtml(title)}</h2>${itemsHtml}</section>`;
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
    robots = DEFAULT_INDEX_ROBOTS,
    jsonLd,
    navCategories,
    bodyHtml,
  } = opts;

  const navLinksHtml = navCategories
    .slice(0, 6)
    .map(
      (cat) =>
        `<a href="${CANONICAL_ORIGIN}/categorias/${escapeHtml(cat.slug)}" style="color:#A84B68;text-decoration:none;">${escapeHtml(cat.name)}</a>`
    )
    .join('');

  const hubLinksHtml = SEMANTIC_HUB_LIST.map(
    (hub) =>
      `<a href="${CANONICAL_ORIGIN}${escapeHtml(hub.path)}" style="color:#A84B68;text-decoration:none;">${escapeHtml(hub.navLabel)}</a>`
  ).join(' · ');

  return `<!doctype html>
<html lang="es-CO">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="geo.region" content="CO-ATL" />
  <meta name="geo.placename" content="Barranquilla, Atlántico, Colombia" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <meta name="robots" content="${escapeHtml(robots)}" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <link rel="alternate" hreflang="es-CO" href="${escapeHtml(canonicalUrl)}" />
  <link rel="alternate" hreflang="x-default" href="${escapeHtml(canonicalUrl)}" />
  <meta property="og:locale" content="es_CO" />
  <meta property="og:type" content="${escapeHtml(ogType)}" />
  <meta property="og:site_name" content="Dulzara Store" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:image" content="${escapeHtml(ogImage)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <meta name="twitter:image" content="${escapeHtml(ogImage)}" />
  <script id="dulzara-seo-schema" type="application/ld+json">${safeJsonLd(jsonLd)}</script>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#FCF8FA;color:#592B40;margin:0;padding:24px;line-height:1.6;">
  <header style="max-width:980px;margin:0 auto 24px;border-bottom:1px solid rgba(222,192,202,0.5);padding-bottom:16px;">
    <a href="${CANONICAL_ORIGIN}/" style="font-size:22px;font-weight:700;color:#592B40;text-decoration:none;">Dulzara Store</a>
    <nav aria-label="Navegación principal" style="margin-top:10px;display:flex;gap:16px;flex-wrap:wrap;font-size:14px;">
      <a href="${CANONICAL_ORIGIN}/" style="color:#A84B68;text-decoration:none;">Inicio</a>
      <a href="${CANONICAL_ORIGIN}/catalogo" style="color:#A84B68;text-decoration:none;">Catálogo</a>
      <a href="${CANONICAL_ORIGIN}/categorias" style="color:#A84B68;text-decoration:none;">Categorías</a>
      <a href="${CANONICAL_ORIGIN}/marcas" style="color:#A84B68;text-decoration:none;">Marcas</a>
      ${navLinksHtml}
    </nav>
  </header>
  <main style="max-width:980px;margin:0 auto;">
    ${bodyHtml}
  </main>
  <footer style="max-width:980px;margin:40px auto 0;border-top:1px solid rgba(222,192,202,0.5);padding-top:16px;font-size:13px;color:#7A4E63;">
    <p><strong>Guías y colecciones:</strong> ${hubLinksHtml}</p>
    <p>Dulzara Store · Tienda multimarca de maquillaje original, skincare y belleza en Barranquilla, Soledad, Puerto Colombia, Atlántico y Colombia.</p>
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
  if (req?.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.status(405).send(JSON.stringify({ ok: false, error: 'Method not allowed' }));
    return;
  }

  const { path: cleanPath, hasFilterQuery } = extractRequestInfo(req);
  const parts = cleanPath.split('/').filter(Boolean);

  const {
    brands,
    categories,
    products,
    settings,
    brandsOk,
    productsOk,
    canCache,
  } = await getSeoData();
  const seoCacheControl = canCache
    ? 'public, max-age=300, s-maxage=21600, stale-while-revalidate=86400, stale-if-error=86400'
    : 'no-store, max-age=0';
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
          `Explora productos originales de ${cat.name} en Dulzara Store.`,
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
          `Explora productos originales de ${prod.category} en Dulzara Store.`,
        subcategories: [],
      });
    }
  }

  const baseGraph: unknown[] = [
    buildStoreOrganizationNode({
      settings,
      brands,
      categories: activeNavCategories.map((c) => c.name),
      origin: CANONICAL_ORIGIN,
    }),
    buildWebSiteNode(CANONICAL_ORIGIN),
  ];

  const defaultRobots = hasFilterQuery ? 'noindex, nofollow' : DEFAULT_INDEX_ROBOTS;

  // Route 0: Curated Semantic Hubs (/maquillaje-barranquilla, /maquillaje-clima-calido, /maquillaje-viral-colombia)
  if (parts.length === 1 && isSemanticHubSlug(parts[0])) {
    const hubSlug = parts[0];
    const hub = SEMANTIC_HUBS[hubSlug];
    const canonicalUrl = `${CANONICAL_ORIGIN}${hub.path}`;
    const matchedProducts = selectProductsForSemanticHub(hubSlug, availableProducts, { limit: 24 });
    const hubFaqs = buildHubFaqs(hubSlug, {
      settings,
      matchedProducts,
      brands,
    });
    const faqNode = buildFaqPageNode(canonicalUrl, hubFaqs);

    const graph: unknown[] = [
      ...baseGraph,
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: hub.seoTitle,
        description: hub.seoDescription,
        inLanguage: 'es-CO',
        isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
        about: { '@id': `${CANONICAL_ORIGIN}/#store` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${CANONICAL_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: hub.navLabel, item: canonicalUrl },
        ],
      },
      ...(matchedProducts.length > 0
        ? [
            {
              '@type': 'ItemList',
              name: hub.h1,
              url: canonicalUrl,
              numberOfItems: matchedProducts.length,
              itemListElement: matchedProducts.map((prod, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                url: `${CANONICAL_ORIGIN}/productos/${prod.slug}`,
                item: buildProductSchema(prod, brandsById, settings),
              })),
            },
          ]
        : []),
      ...(faqNode ? [faqNode] : []),
    ];

    const tipsHtml = `<section><h2>Guía clave</h2><ul>${hub.editorialTips
      .map(
        (tip) =>
          `<li style="margin-bottom:8px;"><strong>${escapeHtml(tip.title)}:</strong> ${escapeHtml(tip.detail)}</li>`
      )
      .join('')}</ul></section>`;

    const productsListHtml =
      matchedProducts.length > 0
        ? `<section><h2>Selección disponible (${matchedProducts.length})</h2><ul>${matchedProducts
            .map((prod) => {
              const brand =
                prod.isRecognizedBrand && prod.brandId ? brandsById.get(prod.brandId) : undefined;
              return `<li style="margin-bottom:12px;"><a href="${CANONICAL_ORIGIN}/productos/${escapeHtml(prod.slug)}" style="font-weight:600;color:#592B40;">${escapeHtml(prod.name)}</a>${brand ? ` · <a href="${CANONICAL_ORIGIN}/marcas/${escapeHtml(brand.slug)}" style="color:#A84B68;">${escapeHtml(brand.name)}</a>` : ''} — <strong>${escapeHtml(formatCOP(prod.price))}</strong></li>`;
            })
            .join('')}</ul></section>`
        : `<p>${escapeHtml(hub.emptyFallbackNote)}</p>`;

    const otherHubsHtml = `<section><h2>Otras guías de Dulzara</h2><p>${SEMANTIC_HUB_LIST.filter(
      (h) => h.slug !== hubSlug
    )
      .map(
        (h) =>
          `<a href="${CANONICAL_ORIGIN}${escapeHtml(h.path)}" style="color:#A84B68;margin-right:14px;">${escapeHtml(h.h1)}</a>`
      )
      .join('')}</p></section>`;

    const html = renderHtmlDocument({
      title: hub.seoTitle,
      description: hub.seoDescription,
      canonicalUrl,
      ogImage: DEFAULT_OG_IMAGE,
      robots: defaultRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${CANONICAL_ORIGIN}/">Inicio</a> / <span>${escapeHtml(hub.navLabel)}</span></nav><h1>${escapeHtml(hub.h1)}</h1><p>${escapeHtml(hub.intro)}</p>${tipsHtml}${productsListHtml}${otherHubsHtml}${renderFaqSectionHtml(`Preguntas frecuentes sobre ${hub.navLabel}`, hubFaqs)}`,
    });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', seoCacheControl);
    res.status(200).send(html);
    return;
  }

  // Route 1: /catalogo
  if (parts.length === 1 && parts[0] === 'catalogo') {
    const canonicalUrl = `${CANONICAL_ORIGIN}/catalogo`;
    const title = 'Catálogo de Maquillaje Original | Dulzara Barranquilla';
    const description =
      'Explora el catálogo completo de maquillaje original, skincare y accesorios en Dulzara Store con domicilios rápidos en Barranquilla y Soledad.';

    const graph: unknown[] = [
      ...baseGraph,
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: title,
        description,
        inLanguage: 'es-CO',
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
              name: 'Catálogo Completo Dulzara Store',
              url: canonicalUrl,
              numberOfItems: availableProducts.length,
              itemListElement: availableProducts.slice(0, 40).map((prod, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                url: `${CANONICAL_ORIGIN}/productos/${prod.slug}`,
                item: buildProductSchema(prod, brandsById, settings),
              })),
            },
          ]
        : []),
    ];

    const productsListHtml = availableProducts
      .slice(0, 60)
      .map((prod) => {
        const brand = prod.isRecognizedBrand && prod.brandId ? brandsById.get(prod.brandId) : undefined;
        return `<li style="margin-bottom:12px;"><a href="${CANONICAL_ORIGIN}/productos/${escapeHtml(prod.slug)}" style="font-weight:600;color:#592B40;">${escapeHtml(prod.name)}</a>${brand ? ` · <a href="${CANONICAL_ORIGIN}/marcas/${escapeHtml(brand.slug)}" style="color:#A84B68;">${escapeHtml(brand.name)}</a>` : ''} — <strong>${escapeHtml(formatCOP(prod.price))}</strong></li>`;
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
    const title = 'Categorías de Maquillaje y Skincare | Dulzara Store';
    const description =
      'Navega por categorías de rostro, labios, ojos y cejas, skincare y accesorios originales disponibles en Dulzara Store Barranquilla y Colombia.';

    const graph: unknown[] = [
      ...baseGraph,
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: title,
        description,
        inLanguage: 'es-CO',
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
              name: 'Categorías de Belleza en Dulzara Store',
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
                  `<a href="${CANONICAL_ORIGIN}/categorias/${escapeHtml(cat.slug)}/${escapeHtml(sub.slug)}" style="color:#A84B68;">${escapeHtml(sub.name)}</a>`
              )
              .join(' · ')}</p>`
          : '';
        return `<li style="margin-bottom:16px;"><h2><a href="${CANONICAL_ORIGIN}/categorias/${escapeHtml(cat.slug)}" style="color:#592B40;">${escapeHtml(cat.name)}</a></h2><p style="margin:4px 0;">${escapeHtml(cat.description)} (${catCount} productos)</p>${subLinks}</li>`;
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
        title: 'Categoría no disponible | Dulzara Store',
        description:
          'Explora las categorías activas de maquillaje y belleza en Dulzara Store Barranquilla.',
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
          description: `Explora productos de ${categoryName} disponibles en Dulzara Store.`,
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
      const title = `${subName} · ${categoryName} | Dulzara Barranquilla`;
      const description = clampMetaDescription(
        `Compra ${subName.toLowerCase()} de ${categoryName} originales en Dulzara Store con domicilios rápidos en Barranquilla y Soledad.`,
        HOME_DESCRIPTION
      );
      const subFaqs = buildCategoryFaqs({
        categoryName,
        subcategoryName: subName,
        products: subProducts,
        settings,
      });
      const faqNode = buildFaqPageNode(canonicalUrl, subFaqs);

      const graph: unknown[] = [
        ...baseGraph,
        {
          '@type': 'CollectionPage',
          '@id': `${canonicalUrl}#webpage`,
          url: canonicalUrl,
          name: title,
          description,
          inLanguage: 'es-CO',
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
          name: `${subName} en ${categoryName} - Dulzara Store`,
          url: canonicalUrl,
          numberOfItems: subProducts.length,
          itemListElement: subProducts.slice(0, 30).map((prod, idx) => ({
            '@type': 'ListItem',
            position: idx + 1,
            url: `${CANONICAL_ORIGIN}/productos/${prod.slug}`,
            item: buildProductSchema(prod, brandsById, settings),
          })),
        },
        ...(faqNode ? [faqNode] : []),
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
          .join('')}</ul>${renderFaqSectionHtml(`Preguntas frecuentes sobre ${subName}`, subFaqs)}`,
      });

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', seoCacheControl);
      res.status(200).send(html);
      return;
    }

    // Category page
    const canonicalUrl = `${CANONICAL_ORIGIN}/categorias/${categorySlug}`;
    const title =
      fallbackMeta?.title || `${categoryName} en Barranquilla | Dulzara Store`;
    const description = clampMetaDescription(
      matchedDynCat?.description ||
        fallbackMeta?.description ||
        `Explora nuestra colección de ${categoryName} original en Dulzara Store con domicilios rápidos en Barranquilla y Soledad.`,
      HOME_DESCRIPTION
    );

    const activeSubs = (matchedDynCat?.subcategories || []).filter((sub) =>
      catProducts.some((p) => toSlug(p.subcategory) === sub.slug)
    );
    const catFaqs = buildCategoryFaqs({
      categoryName,
      products: catProducts,
      settings,
    });
    const faqNode = buildFaqPageNode(canonicalUrl, catFaqs);

    const graph: unknown[] = [
      ...baseGraph,
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: title,
        description,
        inLanguage: 'es-CO',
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
        name: `Catálogo de ${categoryName} - Dulzara Store`,
        url: canonicalUrl,
        numberOfItems: catProducts.length,
        itemListElement: catProducts.slice(0, 36).map((prod, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: `${CANONICAL_ORIGIN}/productos/${prod.slug}`,
          item: buildProductSchema(prod, brandsById, settings),
        })),
      },
      ...(faqNode ? [faqNode] : []),
    ];

    const subNavHtml = activeSubs.length
      ? `<section><h2>Subcategorías de ${escapeHtml(categoryName)}</h2><p>${activeSubs
          .map(
            (sub) =>
              `<a href="${CANONICAL_ORIGIN}/categorias/${escapeHtml(categorySlug)}/${escapeHtml(sub.slug)}" style="color:#A84B68;margin-right:12px;">${escapeHtml(sub.name)}</a>`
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
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${CANONICAL_ORIGIN}/">Inicio</a> / <a href="${CANONICAL_ORIGIN}/categorias">Categorías</a> / <span>${escapeHtml(categoryName)}</span></nav><h1>${escapeHtml(categoryName)} en Dulzara Store</h1><p>${escapeHtml(description)}</p>${subNavHtml}<section><h2>Productos disponibles (${catProducts.length})</h2><ul>${catProducts
        .map(
          (prod) =>
            `<li style="margin-bottom:10px;"><a href="${CANONICAL_ORIGIN}/productos/${escapeHtml(prod.slug)}">${escapeHtml(prod.name)}</a> — <strong>${escapeHtml(formatCOP(prod.price))}</strong></li>`
        )
        .join('')}</ul></section>${renderFaqSectionHtml(`Preguntas frecuentes sobre ${categoryName}`, catFaqs)}`,
    });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', seoCacheControl);
    res.status(200).send(html);
    return;
  }

  // Route 4: /marcas
  if (parts.length === 1 && (parts[0] === 'marcas' || parts[0] === 'marca')) {
    const canonicalUrl = `${CANONICAL_ORIGIN}/marcas`;
    const title = 'Marcas de Maquillaje Original | Dulzara Barranquilla';
    const description =
      'Explora marcas originales de maquillaje y cuidado facial en Dulzara Store. Domicilios rápidos en Barranquilla y Soledad y pedido por WhatsApp.';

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
        inLanguage: 'es-CO',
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
              name: 'Marcas de Belleza Disponibles en Dulzara Store',
              url: canonicalUrl,
              numberOfItems: activeBrands.length,
              itemListElement: activeBrands.map((brand, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                url: `${CANONICAL_ORIGIN}/marcas/${brand.slug}`,
                item: {
                  '@type': 'Brand',
                  '@id': `${CANONICAL_ORIGIN}/marcas/${brand.slug}#brand`,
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
              return `<li style="margin-bottom:14px;"><a href="${CANONICAL_ORIGIN}/marcas/${escapeHtml(brand.slug)}" style="font-weight:600;color:#592B40;">${escapeHtml(brand.name)}</a> (${count} ${count === 1 ? 'producto disponible' : 'productos disponibles'})${brand.description ? `<p style="margin:4px 0 0;color:#7A4E63;">${escapeHtml(brand.description)}</p>` : ''}</li>`;
            })
            .join('')}</ul></section>`
        : '<p>Estamos preparando nuestras colecciones de marcas de belleza en Dulzara Store.</p>';

    const html = renderHtmlDocument({
      title,
      description,
      canonicalUrl,
      ogImage: DEFAULT_OG_IMAGE,
      robots: defaultRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${CANONICAL_ORIGIN}/">Inicio</a> / <span>Marcas</span></nav><h1>Marcas en Dulzara Store</h1><p>${escapeHtml(description)}</p>${brandCardsHtml}`,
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
        title: 'Marca no encontrada | Dulzara Store',
        description:
          'Explora las marcas disponibles en Dulzara Store, tu tienda de maquillaje y belleza en Barranquilla y Soledad.',
        canonicalUrl: `${CANONICAL_ORIGIN}/marcas`,
        ogImage: DEFAULT_OG_IMAGE,
        robots: 'noindex, follow',
        jsonLd: { '@context': 'https://schema.org', '@graph': baseGraph },
        navCategories: activeNavCategories,
        bodyHtml: `<h1>Marca no encontrada</h1><p>Esta marca no se encuentra disponible actualmente en Dulzara Store.</p><p><a href="${CANONICAL_ORIGIN}/marcas">Explorar todas las marcas</a></p>`,
      });
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(brandsOk ? 404 : 200).send(html);
      return;
    }

    const canonicalUrl = `${CANONICAL_ORIGIN}/marcas/${brand.slug}`;
    const title = `${brand.name} Original en Barranquilla | Dulzara`;
    const rawDesc = brand.description
      ? `${brand.description} Compra ${brand.name} original en Dulzara Store con domicilios rápidos en Barranquilla y Soledad.`
      : `Compra productos originales de ${brand.name} en Dulzara Store. Maquillaje y cuidado facial con domicilios en Barranquilla y Soledad.`;
    const description = clampMetaDescription(rawDesc, HOME_DESCRIPTION);
    const ogImage = isSafeHttpUrl(brand.logoUrl) ? brand.logoUrl : DEFAULT_OG_IMAGE;

    const brandProducts = availableProducts.filter(
      (p) => p.isRecognizedBrand && p.brandId === brand.id
    );
    const brandFaqs = buildBrandFaqs({
      brand,
      products: brandProducts,
      settings,
    });
    const faqNode = buildFaqPageNode(canonicalUrl, brandFaqs);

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
        inLanguage: 'es-CO',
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
              name: `Productos de ${brand.name} en Dulzara Store`,
              url: canonicalUrl,
              numberOfItems: brandProducts.length,
              itemListElement: brandProducts.slice(0, 40).map((prod, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                url: `${CANONICAL_ORIGIN}/productos/${prod.slug}`,
                item: buildProductSchema(prod, brandsById, settings),
              })),
            },
          ]
        : []),
      ...(faqNode ? [faqNode] : []),
    ];

    const productsHtml =
      brandProducts.length > 0
        ? `<section><h2>Productos de ${escapeHtml(brand.name)}</h2><ul>${brandProducts
            .map(
              (prod) =>
                `<li style="margin-bottom:14px;"><article><h3><a href="${CANONICAL_ORIGIN}/productos/${escapeHtml(prod.slug)}" style="color:#592B40;">${escapeHtml(prod.name)}</a></h3><p style="margin:4px 0;"><strong>${escapeHtml(formatCOP(prod.price))}</strong> · ${escapeHtml(prod.category)}</p>${prod.shortDescription || prod.description ? `<p style="margin:4px 0;color:#7A4E63;">${escapeHtml(prod.shortDescription || prod.description)}</p>` : ''}</article></li>`
            )
            .join('')}</ul></section>`
        : `<p>Pronto añadiremos nuevas referencias de ${escapeHtml(brand.name)} en Dulzara Store.</p>`;

    const html = renderHtmlDocument({
      title,
      description,
      canonicalUrl,
      ogImage,
      robots: brandRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${CANONICAL_ORIGIN}/">Inicio</a> / <a href="${CANONICAL_ORIGIN}/marcas">Marcas</a> / <span>${escapeHtml(brand.name)}</span></nav><h1>${escapeHtml(brand.name)}</h1><p>${escapeHtml(brand.description || description)}</p>${productsHtml}${renderFaqSectionHtml(`Preguntas frecuentes sobre ${brand.name}`, brandFaqs)}`,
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
        title: 'Producto no encontrado | Dulzara Store',
        description:
          'Explora nuestro catálogo de maquillaje y cuidado personal en Dulzara Store Barranquilla.',
        canonicalUrl: `${CANONICAL_ORIGIN}/catalogo`,
        ogImage: DEFAULT_OG_IMAGE,
        robots: 'noindex, follow',
        jsonLd: { '@context': 'https://schema.org', '@graph': baseGraph },
        navCategories: activeNavCategories,
        bodyHtml: `<h1>Producto no encontrado</h1><p>Este producto no se encuentra disponible actualmente en Dulzara Store.</p><p><a href="${CANONICAL_ORIGIN}/catalogo">Explorar catálogo completo</a></p>`,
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
    const rawTitle = brand
      ? `${product.name} · ${brand.name} | Dulzara`
      : `${product.name} | Dulzara Barranquilla`;
    const title = rawTitle.length > 62 ? `${product.name} | Dulzara` : rawTitle;
    const rawDesc =
      product.shortDescription && product.description
        ? `${product.shortDescription} ${product.description}`
        : product.description || product.shortDescription || title;
    const description = clampMetaDescription(rawDesc, HOME_DESCRIPTION);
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
      {
        '@type': 'WebPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: title,
        description,
        inLanguage: 'es-CO',
        isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
        mainEntity: { '@id': `${canonicalUrl}#product` },
      },
      buildProductSchema(product, brandsById, settings),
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
  const homeFaqs = buildHomeFaqs({
    settings,
    productCount: availableProducts.length,
    brands,
    categories: activeNavCategories.map((c) => c.name),
  });
  const homeFaqNode = buildFaqPageNode(`${CANONICAL_ORIGIN}/`, homeFaqs);

  const homeGraph: unknown[] = [
    ...baseGraph,
    {
      '@type': 'WebPage',
      '@id': `${CANONICAL_ORIGIN}/#webpage`,
      url: `${CANONICAL_ORIGIN}/`,
      name: HOME_TITLE,
      description: HOME_DESCRIPTION,
      inLanguage: 'es-CO',
      isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
      about: { '@id': `${CANONICAL_ORIGIN}/#store` },
    },
    ...(availableProducts.length > 0
      ? [
          {
            '@type': 'ItemList',
            name: 'Catálogo Oficial Dulzara Store - Maquillaje y Cuidado Personal',
            url: `${CANONICAL_ORIGIN}/`,
            numberOfItems: availableProducts.length,
            itemListElement: (featuredProducts.length > 0 ? featuredProducts : recentProducts)
              .slice(0, 16)
              .map((prod, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                url: `${CANONICAL_ORIGIN}/productos/${prod.slug}`,
                item: buildProductSchema(prod, brandsById, settings),
              })),
          },
        ]
      : []),
    ...(homeFaqNode ? [homeFaqNode] : []),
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

  const hubsLinksHtml = `<section><h2>Guías destacadas</h2><ul>${SEMANTIC_HUB_LIST.map(
    (h) =>
      `<li><a href="${CANONICAL_ORIGIN}${escapeHtml(h.path)}">${escapeHtml(h.h1)}</a></li>`
  ).join('')}</ul></section>`;

  const html = renderHtmlDocument({
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    canonicalUrl: `${CANONICAL_ORIGIN}/`,
    ogImage: DEFAULT_OG_IMAGE,
    robots: defaultRobots,
    jsonLd: { '@context': 'https://schema.org', '@graph': homeGraph },
    navCategories: activeNavCategories,
    bodyHtml: `<h1>Dulzara Store · Maquillaje Original y Belleza en Barranquilla</h1><p>${escapeHtml(HOME_DESCRIPTION)}</p><p><a href="${CANONICAL_ORIGIN}/catalogo">Explorar catálogo completo</a> · <a href="${CANONICAL_ORIGIN}/categorias">Ver categorías</a> · <a href="${CANONICAL_ORIGIN}/marcas">Ver marcas</a></p>${featuredHtml}${categoriesLinksHtml}${brandsLinksHtml}${hubsLinksHtml}${renderFaqSectionHtml('Preguntas frecuentes sobre Dulzara Store', homeFaqs)}`,
  });

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', seoCacheControl);
  res.status(200).send(html);
}
