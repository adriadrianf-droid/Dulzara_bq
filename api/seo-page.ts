import {
  getWarmCatalogSnapshot,
  loadServerCatalog,
  loadStaticOrExternalBackup,
} from './_lib/catalogCore.js';
import {
  BRAND_CANONICAL_NAME,
  BRAND_INSTITUTIONAL_DEFINITION,
  CLUB_DULZARA_URL,
  LOCAL_TRUST_STRIP_TEXT,
  RETURN_POLICY_SECTION,
  SEMANTIC_HUBS,
  SEMANTIC_HUB_LIST,
  resolveCanonicalOrigin,
  isSemanticHubSlug,
  selectProductsForSemanticHub,
  buildHomeFaqs,
  buildHubFaqs,
  buildHubAnswerFirstSummary,
  buildHubComparisonTable,
  buildClimateRoutineSuggestion,
  buildCategoryFaqs,
  buildCategoryComparisonTable,
  buildBrandFaqs,
  buildBrandComparisonTable,
  buildStoreOrganizationNode,
  buildWebSiteNode,
  buildProductOrGroupSchema,
  buildApiWhatsAppUrl,
  formatCatalogUpdatedDate,
  formatCopCompact,
  resolveFreeShippingThreshold,
  type AeoFaqItem,
  type AeoComparisonTable,
  type SeoShadeLike,
  type SeoStoreSettingsLike,
} from './_lib/seoAeoContent.js';

const DEFAULT_INDEX_ROBOTS =
  'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

const HOME_TITLE = 'Dulzara | Maquillaje Original y Skincare en Barranquilla';
const HOME_DESCRIPTION =
  'Dulzara (antes Dulzara Store): maquillaje original y skincare en Barranquilla y Soledad. Empaque perfumado, asesoría por WhatsApp y envíos a Colombia.';

const CATEGORY_SEO_FALLBACK: Record<
  string,
  { name: string; slug: string; title: string; description: string }
> = {
  rostro: {
    name: 'Rostro',
    slug: 'rostro',
    title: 'Maquillaje para Rostro | Dulzara',
    description:
      'Compra bases, correctores, polvos, rubores e iluminadores originales en Dulzara con domicilios en Barranquilla y Soledad y envíos a Colombia.',
  },
  'ojos-y-cejas': {
    name: 'Ojos y Cejas',
    slug: 'ojos-y-cejas',
    title: 'Maquillaje para Ojos y Cejas | Dulzara',
    description:
      'Encuentra pestañinas, delineadores de larga duración y geles de cejas originales en Dulzara con entrega rápida en Barranquilla y Soledad.',
  },
  labios: {
    name: 'Labios',
    slug: 'labios',
    title: 'Tintas de Labios, Labiales y Gloss | Dulzara',
    description:
      'Descubre tintas de labios, labiales, delineadores y gloss hidratantes originales en Dulzara con domicilios en Barranquilla y Soledad.',
  },
  'skincare-y-cuidado': {
    name: 'Skincare y Cuidado',
    slug: 'skincare-y-cuidado',
    title: 'Skincare y Cuidado Facial | Dulzara',
    description:
      'Cuida tu piel con sérums, mascarillas, hidratantes y cuidado facial original en Dulzara con envíos rápidos en Barranquilla, Soledad y Colombia.',
  },
  'kits-y-accesorios': {
    name: 'Kits y Accesorios',
    slug: 'kits-y-accesorios',
    title: 'Kits de Maquillaje y Accesorios | Dulzara',
    description:
      'Complementa tu rutina con brochas, esponjas, kits de maquillaje y accesorios originales en Dulzara con entrega en Barranquilla y Soledad.',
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
  shades: SeoShadeLike[];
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
  if (product.catalogAvailability === 'unavailable' || product.catalogAvailability === 'out_of_stock') {
    return false;
  }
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

function toSafeNumberOrUndefined(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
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
    freeShippingThreshold: toSafeNumberOrUndefined(raw.freeShippingThreshold),
    barranquillaShippingCost: toSafeNumberOrUndefined(raw.barranquillaShippingCost),
    soledadShippingCost: toSafeNumberOrUndefined(raw.soledadShippingCost),
    standardShippingCost: toSafeNumberOrUndefined(raw.standardShippingCost),
    catalogUpdatedAt:
      typeof raw.catalogUpdatedAt === 'string' ? raw.catalogUpdatedAt : undefined,
  };
}

// Direct unpaginated Firestore queries removed: SEO pages strictly share /api/catalog and catalogCore backups.
const SEO_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface SeoDataSnapshot {
  brands: BrandRecord[];
  categories: CategoryRecord[];
  products: ProductRecord[];
  settings: SeoStoreSettingsLike;
  generatedAt: string;
  fetchedAt: number;
}

let cachedSeoSnapshot: SeoDataSnapshot | null = null;
let inflightSeoFetch: Promise<{
  brands: BrandRecord[];
  categories: CategoryRecord[];
  products: ProductRecord[];
  settings: SeoStoreSettingsLike;
  generatedAt: string;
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
      const shades: SeoShadeLike[] = [];
      const shadeNames: string[] = [];
      let hasAvailableShade = false;

      for (let i = 0; i < rawShades.length; i += 1) {
        const s = (rawShades[i] || {}) as Record<string, unknown>;
        const sName = String(s.name || '').trim();
        const sStock = Number(s.stock) || 0;
        const sAvailable = s.available === undefined ? undefined : Boolean(s.available);
        if (sName) {
          shadeNames.push(sName);
          shades.push({
            id: String(s.id || `${i + 1}`).trim(),
            name: sName,
            colorHex: typeof s.colorHex === 'string' ? s.colorHex.trim() : undefined,
            finish: typeof s.finish === 'string' ? s.finish.trim() : undefined,
            imageUrl: typeof s.imageUrl === 'string' ? s.imageUrl.trim() : undefined,
            stock: sStock,
            available: sAvailable,
          });
        }
        if (catalogAvailability === 'available') {
          if (s.available === undefined || Boolean(s.available)) {
            hasAvailableShade = true;
          }
        } else if (sStock > 0) {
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
        shades,
        shadeNames,
        hasAvailableShade,
        hasShades,
        createdAt: String(p.createdAt || '').trim(),
      };
    })
    .filter((p) => Boolean(p.id && p.name && p.slug));
}

async function fetchFromCachedCatalogApi(origin: string): Promise<SeoDataSnapshot | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${origin}/api/catalog`, {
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
      settings?: Record<string, unknown> | null;
    };
    if (!data || !data.ok || !Array.isArray(data.products) || data.products.length === 0) {
      return null;
    }
    const settings = extractPublicSettings(data.settings);
    return {
      brands: mapPlainBrands(Array.isArray(data.brands) ? data.brands : []),
      categories: mapPlainCategories(Array.isArray(data.categories) ? data.categories : []),
      products: mapPlainProducts(data.products),
      settings,
      generatedAt:
        typeof data.generatedAt === 'string' && data.generatedAt
          ? data.generatedAt
          : settings.catalogUpdatedAt || new Date().toISOString(),
      fetchedAt: Date.now(),
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function getSeoData(origin: string): Promise<{
  brands: BrandRecord[];
  categories: CategoryRecord[];
  products: ProductRecord[];
  settings: SeoStoreSettingsLike;
  generatedAt: string;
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
      generatedAt: cachedSeoSnapshot.generatedAt,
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
        const settings = extractPublicSettings(warmCore.settings);
        const snapshot: SeoDataSnapshot = {
          brands: mapPlainBrands(warmCore.brands),
          categories: mapPlainCategories(warmCore.categories),
          products: mapPlainProducts(warmCore.products),
          settings,
          generatedAt: warmCore.generatedAt || settings.catalogUpdatedAt || new Date().toISOString(),
          fetchedAt: Date.now(),
        };
        cachedSeoSnapshot = snapshot;
        return {
          brands: snapshot.brands,
          categories: snapshot.categories,
          products: snapshot.products,
          settings: snapshot.settings,
          generatedAt: snapshot.generatedAt,
          brandsOk: true,
          productsOk: true,
          canCache: true,
        };
      }

      // 1. Prefer the shared Edge-cached /api/catalog snapshot (0 extra Firestore Read Units for crawlers!)
      const edgeSnapshot = await fetchFromCachedCatalogApi(origin);
      if (edgeSnapshot) {
        cachedSeoSnapshot = edgeSnapshot;
        return {
          brands: edgeSnapshot.brands,
          categories: edgeSnapshot.categories,
          products: edgeSnapshot.products,
          settings: edgeSnapshot.settings,
          generatedAt: edgeSnapshot.generatedAt,
          brandsOk: true,
          productsOk: true,
          canCache: true,
        };
      }

      // 2. Persistent static/external backup fallback FIRST (0 Firestore reads if /api/catalog failed due to quota!)
      const backup = await loadStaticOrExternalBackup();
      if (backup && backup.products.length > 0) {
        const settings = extractPublicSettings(backup.settings);
        const snapshot: SeoDataSnapshot = {
          brands: mapPlainBrands(backup.brands),
          categories: mapPlainCategories(backup.categories),
          products: mapPlainProducts(backup.products),
          settings,
          generatedAt: backup.generatedAt || settings.catalogUpdatedAt || new Date().toISOString(),
          fetchedAt: Date.now(),
        };
        cachedSeoSnapshot = snapshot;
        return {
          brands: snapshot.brands,
          categories: snapshot.categories,
          products: snapshot.products,
          settings: snapshot.settings,
          generatedAt: snapshot.generatedAt,
          brandsOk: true,
          productsOk: true,
          canCache: true,
        };
      }

      // 3. Last resort: shared paginated catalogCore loader
      const coreCatalog = await loadServerCatalog({ preferSharedBackupOnColdStart: true });
      if (coreCatalog && coreCatalog.products.length > 0) {
        const settings = extractPublicSettings(coreCatalog.settings);
        const snapshot: SeoDataSnapshot = {
          brands: mapPlainBrands(coreCatalog.brands),
          categories: mapPlainCategories(coreCatalog.categories),
          products: mapPlainProducts(coreCatalog.products),
          settings,
          generatedAt:
            coreCatalog.generatedAt || settings.catalogUpdatedAt || new Date().toISOString(),
          fetchedAt: Date.now(),
        };
        cachedSeoSnapshot = snapshot;
        return {
          brands: snapshot.brands,
          categories: snapshot.categories,
          products: snapshot.products,
          settings: snapshot.settings,
          generatedAt: snapshot.generatedAt,
          brandsOk: true,
          productsOk: true,
          canCache: !coreCatalog.stale,
        };
      }

      if (cachedSeoSnapshot) {
        return {
          brands: cachedSeoSnapshot.brands,
          categories: cachedSeoSnapshot.categories,
          products: cachedSeoSnapshot.products,
          settings: cachedSeoSnapshot.settings,
          generatedAt: cachedSeoSnapshot.generatedAt,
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
        generatedAt: new Date().toISOString(),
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
  settings: SeoStoreSettingsLike | undefined,
  origin: string
): Record<string, unknown> {
  const productUrl = `${origin}/productos/${product.slug}`;
  const brand =
    product.isRecognizedBrand && product.brandId
      ? brandsById.get(product.brandId)
      : undefined;

  return buildProductOrGroupSchema({
    product,
    canonicalUrl: productUrl,
    brand: brand || null,
    settings,
    availabilityUrl: getSchemaAvailabilityUrl(product),
    origin,
  });
}

function renderComparisonTableHtml(table: AeoComparisonTable | null): string {
  if (!table || table.rows.length === 0) return '';
  const headersHtml = table.headers
    .map(
      (h) =>
        `<th style="text-align:left;padding:10px 12px;background:#F7ECEF;color:#592B40;border-bottom:1px solid rgba(222,192,202,0.7);font-size:13px;">${escapeHtml(h)}</th>`
    )
    .join('');
  const rowsHtml = table.rows
    .map(
      (row) =>
        `<tr>${row
          .map(
            (cell) =>
              `<td style="padding:10px 12px;border-bottom:1px solid rgba(222,192,202,0.45);color:#592B40;font-size:13px;vertical-align:top;">${escapeHtml(cell)}</td>`
          )
          .join('')}</tr>`
    )
    .join('');

  return `<section${table.id ? ` id="${escapeHtml(table.id)}"` : ''} style="margin-top:28px;"><h2>${escapeHtml(table.title)}</h2>${table.caption ? `<p style="color:#7A4E63;font-size:14px;">${escapeHtml(table.caption)}</p>` : ''}<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;background:#FFFDFB;border:1px solid rgba(222,192,202,0.6);border-radius:12px;"><thead><tr>${headersHtml}</tr></thead><tbody>${rowsHtml}</tbody></table></div></section>`;
}

/**
 * Visible semantic HTML AEO section (H2 8+ word questions + self-contained <p> answers).
 * Zero hidden-JS walls so Googlebot, OAI-SearchBot, PerplexityBot, and Claude-SearchBot
 * can extract direct citations straight from raw HTML.
 */
function renderAeoQuestionsSectionHtml(
  sectionTitle: string,
  faqs: AeoFaqItem[],
  sectionId?: string
): string {
  if (!faqs || faqs.length === 0) return '';
  const itemsHtml = faqs
    .map(
      (faq) =>
        `<article style="border:1px solid rgba(222,192,202,0.6);border-radius:14px;padding:14px 18px;margin-bottom:12px;background:#FFFDFB;"><h2 style="margin:0 0 8px;font-size:18px;color:#592B40;">${escapeHtml(faq.question)}</h2><p style="margin:0;color:#6E4357;font-size:14px;line-height:1.6;">${escapeHtml(faq.answer)}</p></article>`
    )
    .join('');
  return `<section${sectionId ? ` id="${escapeHtml(sectionId)}"` : ''} aria-label="${escapeHtml(sectionTitle)}" style="margin-top:32px;padding-top:20px;border-top:1px solid rgba(222,192,202,0.5);"><p style="text-transform:uppercase;letter-spacing:0.12em;font-size:11px;font-weight:700;color:#A84B68;margin:0 0 12px;">${escapeHtml(sectionTitle)}</p>${itemsHtml}</section>`;
}

function renderHtmlDocument(opts: {
  origin: string;
  title: string;
  description: string;
  canonicalUrl: string;
  ogImage: string;
  ogImageAlt?: string;
  ogType?: string;
  robots?: string;
  jsonLd: unknown;
  navCategories: Array<{ name: string; slug: string }>;
  bodyHtml: string;
}): string {
  const {
    origin,
    title,
    description,
    canonicalUrl,
    ogImage,
    ogImageAlt = title,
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
        `<a href="${origin}/categorias/${escapeHtml(cat.slug)}" style="color:#A84B68;text-decoration:none;">${escapeHtml(cat.name)}</a>`
    )
    .join('');

  const hubLinksHtml = SEMANTIC_HUB_LIST.map(
    (hub) =>
      `<a href="${origin}${escapeHtml(hub.path)}" style="color:#A84B68;text-decoration:none;">${escapeHtml(hub.navLabel)}</a>`
  ).join(' · ');

  return `<!doctype html>
<html lang="es-CO">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="application-name" content="${BRAND_CANONICAL_NAME}" />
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
  <meta property="og:site_name" content="${BRAND_CANONICAL_NAME}" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:image" content="${escapeHtml(ogImage)}" />
  <meta property="og:image:alt" content="${escapeHtml(ogImageAlt)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <meta name="twitter:image" content="${escapeHtml(ogImage)}" />
  <meta name="twitter:image:alt" content="${escapeHtml(ogImageAlt)}" />
  <script id="dulzara-seo-schema" type="application/ld+json">${safeJsonLd(jsonLd)}</script>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#FCF8FA;color:#592B40;margin:0;padding:24px;line-height:1.6;">
  <header style="max-width:980px;margin:0 auto 24px;border-bottom:1px solid rgba(222,192,202,0.5);padding-bottom:16px;">
    <a href="${origin}/" style="font-size:22px;font-weight:700;color:#592B40;text-decoration:none;">${BRAND_CANONICAL_NAME}</a>
    <nav aria-label="Navegación principal" style="margin-top:10px;display:flex;gap:16px;flex-wrap:wrap;font-size:14px;">
      <a href="${origin}/" style="color:#A84B68;text-decoration:none;">Inicio</a>
      <a href="${origin}/catalogo" style="color:#A84B68;text-decoration:none;">Catálogo</a>
      <a href="${origin}/categorias" style="color:#A84B68;text-decoration:none;">Categorías</a>
      <a href="${origin}/marcas" style="color:#A84B68;text-decoration:none;">Marcas</a>
      ${navLinksHtml}
    </nav>
  </header>
  <main style="max-width:980px;margin:0 auto;">
    ${bodyHtml}
  </main>
  <footer style="max-width:980px;margin:40px auto 0;border-top:1px solid rgba(222,192,202,0.5);padding-top:16px;font-size:13px;color:#7A4E63;">
    <p><strong>Guías y colecciones:</strong> ${hubLinksHtml}</p>
    <p>${escapeHtml(BRAND_INSTITUTIONAL_DEFINITION)}</p>
    <p><a href="${CLUB_DULZARA_URL}" rel="noopener noreferrer" style="color:#A84B68;">Club Dulzara (Programa de Dulzipuntos)</a> · <a href="${origin}/maquillaje-original-invima-colombia#politica-de-cambios" style="color:#A84B68;">Política de cambios y devoluciones</a></p>
  </footer>
</body>
</html>`;
}

function extractRequestInfo(
  req: ApiRequestLike,
  origin: string
): {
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
      const parsed = new URL(req.url, origin);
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

  const origin = resolveCanonicalOrigin();
  const defaultOgImage = `${origin}/assets/aistudio/dulzara_hero_current.webp`;

  const { path: cleanPath, hasFilterQuery } = extractRequestInfo(req, origin);
  const parts = cleanPath.split('/').filter(Boolean);

  const {
    brands,
    categories,
    products,
    settings,
    generatedAt,
    brandsOk,
    productsOk,
    canCache,
  } = await getSeoData(origin);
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
    imageUrl: string;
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
        imageUrl: cat.imageUrl || '',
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
        imageUrl: '',
        subcategories: [],
      });
    }
  }

  // Organization + OnlineStore node for ALL pages.
  // CRITICAL (Google Site Names 2026): WebSite node is ONLY appended on Home (/)!
  const orgNode = buildStoreOrganizationNode({
    settings,
    brands,
    categories: activeNavCategories.map((c) => c.name),
    origin,
  });
  const innerBaseGraph: unknown[] = [orgNode];

  const defaultRobots = hasFilterQuery ? 'noindex, nofollow' : DEFAULT_INDEX_ROBOTS;

  // Route 0: Curated Semantic Hubs (4 hubs including /maquillaje-original-invima-colombia)
  if (parts.length === 1 && isSemanticHubSlug(parts[0])) {
    const hubSlug = parts[0];
    const hub = SEMANTIC_HUBS[hubSlug];
    const canonicalUrl = `${origin}${hub.path}`;
    const matchedProducts = selectProductsForSemanticHub(hubSlug, availableProducts, { limit: 24 });
    const answerFirst = buildHubAnswerFirstSummary(hubSlug, {
      settings,
      matchedProducts,
      brands,
    });
    const comparisonTable = buildHubComparisonTable(hubSlug, {
      settings,
      matchedProducts,
    });
    const hubFaqs = buildHubFaqs(hubSlug, {
      settings,
      matchedProducts,
      brands,
    });
    const updatedLabel = formatCatalogUpdatedDate(settings.catalogUpdatedAt || generatedAt);
    const waAdviceHref = buildApiWhatsAppUrl(settings.whatsappNumber, hub.whatsappAdvicePrompt);

    const graph: unknown[] = [
      ...innerBaseGraph,
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: hub.seoTitle,
        description: hub.seoDescription,
        inLanguage: 'es-CO',
        isPartOf: { '@id': `${origin}/#website` },
        about: { '@id': `${origin}/#organization` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${origin}/` },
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
                url: `${origin}/productos/${prod.slug}`,
                item: buildProductSchema(prod, brandsById, settings, origin),
              })),
            },
          ]
        : []),
    ];

    const quickIndexHtml = `<nav aria-label="En esta guía" style="margin:14px 0 20px;padding:12px 16px;background:#FFFDFB;border:1px solid rgba(222,192,202,0.55);border-radius:12px;font-size:13px;"><strong>En esta guía:</strong> ${hub.quickIndex
      .map(
        (anchor) =>
          `<a href="#${escapeHtml(anchor.id)}" style="color:#A84B68;margin-left:10px;text-decoration:none;">${escapeHtml(anchor.label)}</a>`
      )
      .join(' · ')}</nav>`;

    const answerFirstHtml = `<section id="resumen-rapido" style="background:#FFFDFB;border:1px solid rgba(222,192,202,0.6);border-radius:14px;padding:16px 20px;margin-bottom:20px;"><p style="margin:0 0 6px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#A84B68;">Resumen rápido · Actualizado ${escapeHtml(updatedLabel)}</p><p style="margin:0;color:#592B40;font-size:15px;">${escapeHtml(answerFirst)}</p></section>`;

    const trustStripHtml = `<p style="background:#F7ECEF;border:1px solid rgba(222,192,202,0.6);border-radius:12px;padding:12px 16px;font-size:13px;color:#592B40;"><strong>${escapeHtml(LOCAL_TRUST_STRIP_TEXT)}</strong></p>`;

    let extraHubSectionHtml = '';
    if (hubSlug === 'maquillaje-clima-calido') {
      const routine = buildClimateRoutineSuggestion(availableProducts, settings);
      if (routine.items.length > 0) {
        extraHubSectionHtml = `<section id="rutina-caribe" style="margin-top:24px;padding:16px 20px;background:#FFFDFB;border:1px solid rgba(222,192,202,0.6);border-radius:14px;"><h2>Rutina sugerida para clima cálido (cerca de ${escapeHtml(formatCopCompact(routine.freeThresholdCop))} COP)</h2><ol>${routine.items
          .map(
            (entry) =>
              `<li style="margin-bottom:8px;"><strong>${escapeHtml(entry.step)}:</strong> <a href="${origin}/productos/${escapeHtml(entry.product.slug)}" style="color:#A84B68;">${escapeHtml(entry.product.name)}</a> — <strong>${escapeHtml(formatCOP(entry.product.price))}</strong></li>`
          )
          .join('')}</ol><p style="margin:8px 0 0;font-size:13px;color:#7A4E63;">Total estimado de rutina: <strong>${escapeHtml(formatCOP(routine.totalCop))}</strong> (envío gratis local desde ${escapeHtml(formatCopCompact(routine.freeThresholdCop))} COP).</p></section>`;
      }
    } else if (hubSlug === 'maquillaje-original-invima-colombia') {
      extraHubSectionHtml = `<section id="${escapeHtml(RETURN_POLICY_SECTION.id)}" style="margin-top:28px;padding:18px 20px;background:#FFFDFB;border:1px solid rgba(222,192,202,0.65);border-radius:14px;"><h2>${escapeHtml(RETURN_POLICY_SECTION.title)}</h2><p>${escapeHtml(RETURN_POLICY_SECTION.summary)}</p><ul>${RETURN_POLICY_SECTION.points
        .map((pt) => `<li style="margin-bottom:6px;">${escapeHtml(pt)}</li>`)
        .join('')}</ul></section>`;
    }

    const tipsHtml = `<section style="margin-top:24px;"><h2>Claves de compra en Dulzara</h2><ul>${hub.editorialTips
      .map(
        (tip) =>
          `<li style="margin-bottom:8px;"><strong>${escapeHtml(tip.title)}:</strong> ${escapeHtml(tip.detail)}</li>`
      )
      .join('')}</ul></section>`;

    const productsListHtml =
      matchedProducts.length > 0
        ? `<section id="productos-disponibles" style="margin-top:28px;"><h2>Selección disponible hoy (${matchedProducts.length})</h2><ul>${matchedProducts
            .map((prod) => {
              const brand =
                prod.isRecognizedBrand && prod.brandId ? brandsById.get(prod.brandId) : undefined;
              return `<li style="margin-bottom:12px;"><a href="${origin}/productos/${escapeHtml(prod.slug)}" style="font-weight:600;color:#592B40;">${escapeHtml(prod.name)}</a>${brand ? ` · <a href="${origin}/marcas/${escapeHtml(brand.slug)}" style="color:#A84B68;">${escapeHtml(brand.name)}</a>` : ''} — <strong>${escapeHtml(formatCOP(prod.price))}</strong></li>`;
            })
            .join('')}</ul></section>`
        : `<p>${escapeHtml(hub.emptyFallbackNote)}</p>`;

    const adviceCtaHtml = `<p style="margin-top:20px;"><a href="${escapeHtml(waAdviceHref)}" rel="noopener noreferrer" style="display:inline-block;padding:10px 18px;border-radius:999px;background:#215B44;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;">¿Dudas con tu tono? Te asesoramos por WhatsApp ♡</a></p>`;

    const otherHubsHtml = `<section style="margin-top:28px;"><h2>Otras guías de Dulzara</h2><p>${SEMANTIC_HUB_LIST.filter(
      (h) => h.slug !== hubSlug
    )
      .map(
        (h) =>
          `<a href="${origin}${escapeHtml(h.path)}" style="color:#A84B68;margin-right:14px;">${escapeHtml(h.h1)}</a>`
      )
      .join('')}</p></section>`;

    const html = renderHtmlDocument({
      origin,
      title: hub.seoTitle,
      description: hub.seoDescription,
      canonicalUrl,
      ogImage: defaultOgImage,
      robots: defaultRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${origin}/">Inicio</a> / <span>${escapeHtml(hub.navLabel)}</span></nav><h1>${escapeHtml(hub.h1)}</h1><p>${escapeHtml(hub.intro)}</p>${quickIndexHtml}${answerFirstHtml}${trustStripHtml}${renderComparisonTableHtml(comparisonTable)}${extraHubSectionHtml}${tipsHtml}${productsListHtml}${adviceCtaHtml}${renderAeoQuestionsSectionHtml(`Preguntas clave sobre ${hub.navLabel}`, hubFaqs, 'preguntas-clave')}${otherHubsHtml}`,
    });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', seoCacheControl);
    res.status(200).send(html);
    return;
  }

  // Route 1: /catalogo
  if (parts.length === 1 && parts[0] === 'catalogo') {
    const canonicalUrl = `${origin}/catalogo`;
    const title = 'Catálogo de Maquillaje Original | Dulzara';
    const description =
      'Explora el catálogo completo de maquillaje original, skincare y accesorios en Dulzara con domicilios en Barranquilla y Soledad y envíos a Colombia.';

    const graph: unknown[] = [
      ...innerBaseGraph,
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: title,
        description,
        inLanguage: 'es-CO',
        isPartOf: { '@id': `${origin}/#website` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${origin}/` },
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
                url: `${origin}/productos/${prod.slug}`,
                item: buildProductSchema(prod, brandsById, settings, origin),
              })),
            },
          ]
        : []),
    ];

    const productsListHtml = availableProducts
      .slice(0, 60)
      .map((prod) => {
        const brand = prod.isRecognizedBrand && prod.brandId ? brandsById.get(prod.brandId) : undefined;
        return `<li style="margin-bottom:12px;"><a href="${origin}/productos/${escapeHtml(prod.slug)}" style="font-weight:600;color:#592B40;">${escapeHtml(prod.name)}</a>${brand ? ` · <a href="${origin}/marcas/${escapeHtml(brand.slug)}" style="color:#A84B68;">${escapeHtml(brand.name)}</a>` : ''} — <strong>${escapeHtml(formatCOP(prod.price))}</strong></li>`;
      })
      .join('');

    const html = renderHtmlDocument({
      origin,
      title,
      description,
      canonicalUrl,
      ogImage: defaultOgImage,
      robots: defaultRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${origin}/">Inicio</a> / <span>Catálogo</span></nav><h1>Catálogo Oficial de Maquillaje y Skincare en Dulzara</h1><p>${escapeHtml(description)}</p><section><h2>Productos disponibles (${availableProducts.length})</h2><ul>${productsListHtml}</ul></section>`,
    });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', seoCacheControl);
    res.status(200).send(html);
    return;
  }

  // Route 2: /categorias (Directory)
  if (parts.length === 1 && (parts[0] === 'categorias' || parts[0] === 'categoria')) {
    const canonicalUrl = `${origin}/categorias`;
    const title = 'Categorías de Maquillaje y Skincare | Dulzara';
    const description =
      'Navega por categorías de rostro, labios, ojos y cejas, skincare y accesorios originales disponibles hoy en Dulzara Barranquilla y Colombia.';

    const graph: unknown[] = [
      ...innerBaseGraph,
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: title,
        description,
        inLanguage: 'es-CO',
        isPartOf: { '@id': `${origin}/#website` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${origin}/` },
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
                url: `${origin}/categorias/${cat.slug}`,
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
                  `<a href="${origin}/categorias/${escapeHtml(cat.slug)}/${escapeHtml(sub.slug)}" style="color:#A84B68;">${escapeHtml(sub.name)}</a>`
              )
              .join(' · ')}</p>`
          : '';
        const catImgHtml = isSafeHttpUrl(cat.imageUrl)
          ? `<img src="${escapeHtml(cat.imageUrl)}" alt="Categoría ${escapeHtml(cat.name)} en Dulzara" width="120" height="90" style="width:120px;height:90px;object-fit:cover;border-radius:12px;border:1px solid rgba(222,192,202,0.5);margin-bottom:8px;display:block;" />`
          : '';
        return `<li style="margin-bottom:18px;">${catImgHtml}<h2><a href="${origin}/categorias/${escapeHtml(cat.slug)}" style="color:#592B40;">${escapeHtml(cat.name)}</a></h2><p style="margin:4px 0;">${escapeHtml(cat.description)} (${catCount} productos)</p>${subLinks}</li>`;
      })
      .join('');

    const html = renderHtmlDocument({
      origin,
      title,
      description,
      canonicalUrl,
      ogImage: defaultOgImage,
      robots: defaultRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${origin}/">Inicio</a> / <span>Categorías</span></nav><h1>Categorías de Maquillaje y Skincare en Dulzara</h1><p>${escapeHtml(description)}</p><ul>${categoriesHtml}</ul>`,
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
        origin,
        title: 'Categoría no disponible | Dulzara',
        description:
          'Explora las categorías activas de maquillaje original y skincare en Dulzara Barranquilla.',
        canonicalUrl: `${origin}/categorias`,
        ogImage: defaultOgImage,
        robots: 'noindex, follow',
        jsonLd: { '@context': 'https://schema.org', '@graph': innerBaseGraph },
        navCategories: activeNavCategories,
        bodyHtml: `<h1>Categoría no disponible</h1><p>No encontramos productos disponibles en esta categoría actualmente.</p><p><a href="${origin}/categorias">Ver todas las categorías</a></p>`,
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
          origin,
          title: `${categoryName} | Dulzara`,
          description: `Explora productos de ${categoryName} disponibles en Dulzara.`,
          canonicalUrl: `${origin}/categorias/${categorySlug}`,
          ogImage: defaultOgImage,
          robots: 'noindex, follow',
          jsonLd: { '@context': 'https://schema.org', '@graph': innerBaseGraph },
          navCategories: activeNavCategories,
          bodyHtml: `<h1>Subcategoría no disponible</h1><p>Explora todos los productos disponibles en <a href="${origin}/categorias/${escapeHtml(categorySlug)}">${escapeHtml(categoryName)}</a>.</p>`,
        });
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.status(productsOk ? 404 : 200).send(html);
        return;
      }

      const canonicalUrl = `${origin}/categorias/${categorySlug}/${subSlug}`;
      const title = `${subName} · ${categoryName} | Dulzara`;
      const description = clampMetaDescription(
        `Compra ${subName.toLowerCase()} de ${categoryName} originales en Dulzara con domicilios rápidos en Barranquilla y Soledad y envíos a Colombia.`,
        HOME_DESCRIPTION
      );
      const subFaqs = buildCategoryFaqs({
        categoryName,
        subcategoryName: subName,
        products: subProducts,
        settings,
      });

      const graph: unknown[] = [
        ...innerBaseGraph,
        {
          '@type': 'CollectionPage',
          '@id': `${canonicalUrl}#webpage`,
          url: canonicalUrl,
          name: title,
          description,
          inLanguage: 'es-CO',
          isPartOf: { '@id': `${origin}/#website` },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${origin}/` },
            { '@type': 'ListItem', position: 2, name: 'Categorías', item: `${origin}/categorias` },
            {
              '@type': 'ListItem',
              position: 3,
              name: categoryName,
              item: `${origin}/categorias/${categorySlug}`,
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
            url: `${origin}/productos/${prod.slug}`,
            item: buildProductSchema(prod, brandsById, settings, origin),
          })),
        },
      ];

      const html = renderHtmlDocument({
        origin,
        title,
        description,
        canonicalUrl,
        ogImage: isSafeHttpUrl(matchedDynCat?.imageUrl)
          ? matchedDynCat.imageUrl
          : defaultOgImage,
        robots: defaultRobots,
        jsonLd: { '@context': 'https://schema.org', '@graph': graph },
        navCategories: activeNavCategories,
        bodyHtml: `<nav aria-label="Breadcrumb"><a href="${origin}/">Inicio</a> / <a href="${origin}/categorias">Categorías</a> / <a href="${origin}/categorias/${escapeHtml(categorySlug)}">${escapeHtml(categoryName)}</a> / <span>${escapeHtml(subName)}</span></nav><h1>${escapeHtml(subName)} · ${escapeHtml(categoryName)}</h1><p>${escapeHtml(description)}</p><ul>${subProducts
          .map(
            (prod) =>
              `<li style="margin-bottom:10px;"><a href="${origin}/productos/${escapeHtml(prod.slug)}">${escapeHtml(prod.name)}</a> — <strong>${escapeHtml(formatCOP(prod.price))}</strong></li>`
          )
          .join('')}</ul>${renderAeoQuestionsSectionHtml(`Preguntas frecuentes sobre ${subName}`, subFaqs)}`,
      });

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', seoCacheControl);
      res.status(200).send(html);
      return;
    }

    // Category page
    const canonicalUrl = `${origin}/categorias/${categorySlug}`;
    const title = fallbackMeta?.title || `${categoryName} | Dulzara`;
    const description = clampMetaDescription(
      matchedDynCat?.description ||
        fallbackMeta?.description ||
        `Explora nuestra colección de ${categoryName} original en Dulzara con domicilios rápidos en Barranquilla y Soledad.`,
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
    const catTable = buildCategoryComparisonTable(categoryName, catProducts);

    const graph: unknown[] = [
      ...innerBaseGraph,
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: title,
        description,
        inLanguage: 'es-CO',
        isPartOf: { '@id': `${origin}/#website` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${origin}/` },
          { '@type': 'ListItem', position: 2, name: 'Categorías', item: `${origin}/categorias` },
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
          url: `${origin}/productos/${prod.slug}`,
          item: buildProductSchema(prod, brandsById, settings, origin),
        })),
      },
    ];

    const subNavHtml = activeSubs.length
      ? `<section><h2>Subcategorías de ${escapeHtml(categoryName)}</h2><p>${activeSubs
          .map(
            (sub) =>
              `<a href="${origin}/categorias/${escapeHtml(categorySlug)}/${escapeHtml(sub.slug)}" style="color:#A84B68;margin-right:12px;">${escapeHtml(sub.name)}</a>`
          )
          .join('')}</p></section>`
      : '';

    const categoryCoverImgHtml = isSafeHttpUrl(matchedDynCat?.imageUrl)
      ? `<figure style="margin:14px 0;"><img src="${escapeHtml(matchedDynCat.imageUrl)}" alt="Categoría ${escapeHtml(categoryName)} en Dulzara" style="max-width:420px;width:100%;height:auto;border-radius:16px;border:1px solid rgba(222,192,202,0.5);" /></figure>`
      : '';

    const html = renderHtmlDocument({
      origin,
      title,
      description,
      canonicalUrl,
      ogImage: isSafeHttpUrl(matchedDynCat?.imageUrl)
        ? matchedDynCat.imageUrl
        : defaultOgImage,
      ogImageAlt: `Categoría ${categoryName} en Dulzara`,
      robots: defaultRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${origin}/">Inicio</a> / <a href="${origin}/categorias">Categorías</a> / <span>${escapeHtml(categoryName)}</span></nav><h1>${escapeHtml(categoryName)} en Dulzara</h1>${categoryCoverImgHtml}<p>${escapeHtml(description)}</p>${subNavHtml}<section><h2>Productos disponibles (${catProducts.length})</h2><ul>${catProducts
        .map(
          (prod) =>
            `<li style="margin-bottom:10px;"><a href="${origin}/productos/${escapeHtml(prod.slug)}">${escapeHtml(prod.name)}</a> — <strong>${escapeHtml(formatCOP(prod.price))}</strong></li>`
        )
        .join('')}</ul></section>${renderComparisonTableHtml(catTable)}${renderAeoQuestionsSectionHtml(`Preguntas frecuentes sobre ${categoryName}`, catFaqs)}`,
    });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', seoCacheControl);
    res.status(200).send(html);
    return;
  }

  // Route 4: /marcas
  if (parts.length === 1 && (parts[0] === 'marcas' || parts[0] === 'marca')) {
    const canonicalUrl = `${origin}/marcas`;
    const title = 'Marcas Originales en Barranquilla | Dulzara';
    const description =
      'Explora marcas originales de maquillaje y cuidado facial en Dulzara. Domicilios rápidos en Barranquilla y Soledad y pedido por WhatsApp.';

    const activeBrands = brands.filter((brand) =>
      availableProducts.some((p) => p.isRecognizedBrand && p.brandId === brand.id)
    );

    const graph: unknown[] = [
      ...innerBaseGraph,
      {
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: title,
        description,
        inLanguage: 'es-CO',
        isPartOf: { '@id': `${origin}/#website` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${origin}/` },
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
                url: `${origin}/marcas/${brand.slug}`,
                item: {
                  '@type': 'Brand',
                  '@id': `${origin}/marcas/${brand.slug}#brand`,
                  name: brand.name,
                  url: `${origin}/marcas/${brand.slug}`,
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
              return `<li style="margin-bottom:14px;"><a href="${origin}/marcas/${escapeHtml(brand.slug)}" style="font-weight:600;color:#592B40;">${escapeHtml(brand.name)}</a> (${count} ${count === 1 ? 'producto disponible' : 'productos disponibles'})${brand.description ? `<p style="margin:4px 0 0;color:#7A4E63;">${escapeHtml(brand.description)}</p>` : ''}</li>`;
            })
            .join('')}</ul></section>`
        : '<p>Estamos preparando nuestras colecciones de marcas de belleza en Dulzara.</p>';

    const html = renderHtmlDocument({
      origin,
      title,
      description,
      canonicalUrl,
      ogImage: defaultOgImage,
      robots: defaultRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${origin}/">Inicio</a> / <span>Marcas</span></nav><h1>Marcas en Dulzara</h1><p>${escapeHtml(description)}</p>${brandCardsHtml}`,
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
        origin,
        title: 'Marca no encontrada | Dulzara',
        description:
          'Explora las marcas disponibles en Dulzara, tu tienda de maquillaje original y skincare en Barranquilla y Soledad.',
        canonicalUrl: `${origin}/marcas`,
        ogImage: defaultOgImage,
        robots: 'noindex, follow',
        jsonLd: { '@context': 'https://schema.org', '@graph': innerBaseGraph },
        navCategories: activeNavCategories,
        bodyHtml: `<h1>Marca no encontrada</h1><p>Esta marca no se encuentra disponible actualmente en Dulzara.</p><p><a href="${origin}/marcas">Explorar todas las marcas</a></p>`,
      });
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(brandsOk ? 404 : 200).send(html);
      return;
    }

    const canonicalUrl = `${origin}/marcas/${brand.slug}`;
    const title = `${brand.name} en Barranquilla | Dulzara`;
    const rawDesc = brand.description
      ? `${brand.description} Compra ${brand.name} original en Dulzara con domicilios rápidos en Barranquilla y Soledad y envíos a Colombia.`
      : `Compra productos originales de ${brand.name} en Dulzara. Maquillaje y skincare con domicilios en Barranquilla y Soledad y envíos a Colombia.`;
    const description = clampMetaDescription(rawDesc, HOME_DESCRIPTION);
    const ogImage = isSafeHttpUrl(brand.logoUrl) ? brand.logoUrl : defaultOgImage;

    const brandProducts = availableProducts.filter(
      (p) => p.isRecognizedBrand && p.brandId === brand.id
    );
    const brandFaqs = buildBrandFaqs({
      brand,
      products: brandProducts,
      settings,
    });
    const brandTable = buildBrandComparisonTable(brand, brandProducts);

    const brandRobots =
      brandProducts.length === 0 ? 'noindex, follow' : defaultRobots;

    const graph: unknown[] = [
      ...innerBaseGraph,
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
        isPartOf: { '@id': `${origin}/#website` },
        about: { '@id': `${canonicalUrl}#brand` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${origin}/` },
          { '@type': 'ListItem', position: 2, name: 'Marcas', item: `${origin}/marcas` },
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
                url: `${origin}/productos/${prod.slug}`,
                item: buildProductSchema(prod, brandsById, settings, origin),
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
                `<li style="margin-bottom:14px;"><article><h3><a href="${origin}/productos/${escapeHtml(prod.slug)}" style="color:#592B40;">${escapeHtml(prod.name)}</a></h3><p style="margin:4px 0;"><strong>${escapeHtml(formatCOP(prod.price))}</strong> · ${escapeHtml(prod.category)}</p>${prod.shortDescription || prod.description ? `<p style="margin:4px 0;color:#7A4E63;">${escapeHtml(prod.shortDescription || prod.description)}</p>` : ''}</article></li>`
            )
            .join('')}</ul></section>`
        : `<p>Pronto añadiremos nuevas referencias de ${escapeHtml(brand.name)} en Dulzara.</p>`;

    const html = renderHtmlDocument({
      origin,
      title,
      description,
      canonicalUrl,
      ogImage,
      robots: brandRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${origin}/">Inicio</a> / <a href="${origin}/marcas">Marcas</a> / <span>${escapeHtml(brand.name)}</span></nav><h1>${escapeHtml(brand.name)}</h1><p>${escapeHtml(brand.description || description)}</p>${productsHtml}${renderComparisonTableHtml(brandTable)}${renderAeoQuestionsSectionHtml(`Preguntas frecuentes sobre ${brand.name}`, brandFaqs)}`,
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
        origin,
        title: 'Producto no encontrado | Dulzara',
        description:
          'Explora nuestro catálogo de maquillaje original y skincare en Dulzara Barranquilla.',
        canonicalUrl: `${origin}/catalogo`,
        ogImage: defaultOgImage,
        robots: 'noindex, follow',
        jsonLd: { '@context': 'https://schema.org', '@graph': innerBaseGraph },
        navCategories: activeNavCategories,
        bodyHtml: `<h1>Producto no encontrado</h1><p>Este producto no se encuentra disponible actualmente en Dulzara.</p><p><a href="${origin}/catalogo">Explorar catálogo completo</a></p>`,
      });
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(productsOk ? 404 : 200).send(html);
      return;
    }

    const canonicalUrl = `${origin}/productos/${product.slug}`;
    const catSlug = resolveCategorySlug(product.category);
    const subSlug = toSlug(product.subcategory);
    const brand =
      product.isRecognizedBrand && product.brandId
        ? brandsById.get(product.brandId)
        : undefined;
    const rawTitle = brand
      ? `${product.name} · ${brand.name} | Dulzara`
      : `${product.name} | Dulzara`;
    const title = rawTitle.length > 62 ? `${product.name} | Dulzara` : rawTitle;
    const rawDesc =
      product.shortDescription && product.description
        ? `${product.shortDescription} ${product.description}`
        : product.description || product.shortDescription || title;
    const description = clampMetaDescription(rawDesc, HOME_DESCRIPTION);
    const ogImage = isSafeHttpUrl(product.imageUrl) ? product.imageUrl : defaultOgImage;

    const breadcrumbItems = [
      { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${origin}/` },
      { '@type': 'ListItem', position: 2, name: 'Categorías', item: `${origin}/categorias` },
      {
        '@type': 'ListItem',
        position: 3,
        name: product.category,
        item: `${origin}/categorias/${catSlug}`,
      },
      ...(product.subcategory && subSlug
        ? [
            {
              '@type': 'ListItem',
              position: 4,
              name: product.subcategory,
              item: `${origin}/categorias/${catSlug}/${subSlug}`,
            },
            { '@type': 'ListItem', position: 5, name: product.name, item: canonicalUrl },
          ]
        : [{ '@type': 'ListItem', position: 4, name: product.name, item: canonicalUrl }]),
    ];

    const graph: unknown[] = [
      ...innerBaseGraph,
      {
        '@type': 'WebPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: title,
        description,
        inLanguage: 'es-CO',
        isPartOf: { '@id': `${origin}/#website` },
        mainEntity: { '@id': `${canonicalUrl}#product` },
      },
      buildProductSchema(product, brandsById, settings, origin),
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
        ? `<p><strong>Tonos / variantes disponibles:</strong> ${escapeHtml(product.shadeNames.join(', '))}</p>`
        : '';

    const freeThreshold = formatCopCompact(resolveFreeShippingThreshold(settings));
    const approxPoints = Math.floor((Number(product.price) || 0) / 1000);
    const productTrustHtml = `<section style="margin-top:20px;padding:14px 18px;background:#FFFDFB;border:1px solid rgba(222,192,202,0.6);border-radius:14px;font-size:13px;"><p style="margin:0 0 6px;"><strong>Confianza Dulzara:</strong> Producto 100% original con lote verificable · Empaque de regalo perfumado · Envío gratis en Barranquilla y Soledad desde ${escapeHtml(freeThreshold)} COP · <a href="${origin}/maquillaje-original-invima-colombia#politica-de-cambios" style="color:#A84B68;">Política de cambios y devoluciones</a>.</p>${approxPoints > 0 ? `<p style="margin:0;color:#7A4E63;">Con esta compra sumarías aprox. ${approxPoints} Dulzipuntos en <a href="${CLUB_DULZARA_URL}" rel="noopener noreferrer" style="color:#A84B68;">Club Dulzara ♡</a></p>` : ''}</section>`;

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
                `<li><a href="${origin}/productos/${escapeHtml(p.slug)}">${escapeHtml(p.name)}</a> — ${escapeHtml(formatCOP(p.price))}</li>`
            )
            .join('')}</ul></section>`
        : '';

    const relatedHtml =
      relatedCategoryProducts.length > 0
        ? `<section><h2>Productos relacionados en ${escapeHtml(product.category)}</h2><ul>${relatedCategoryProducts
            .map(
              (p) =>
                `<li><a href="${origin}/productos/${escapeHtml(p.slug)}">${escapeHtml(p.name)}</a> — ${escapeHtml(formatCOP(p.price))}</li>`
            )
            .join('')}</ul></section>`
        : '';

    const productImgHtml = isSafeHttpUrl(product.imageUrl)
      ? `<figure style="margin:16px 0;"><img src="${escapeHtml(product.imageUrl)}" alt="${escapeHtml(brand ? `${product.name} de ${brand.name} — Dulzara` : `${product.name} — Dulzara`)}" style="max-width:420px;width:100%;height:auto;border-radius:16px;border:1px solid rgba(222,192,202,0.5);" /></figure>`
      : '';

    const html = renderHtmlDocument({
      origin,
      title,
      description,
      canonicalUrl,
      ogImage,
      ogImageAlt: brand ? `${product.name} de ${brand.name} — Dulzara` : `${product.name} — Dulzara`,
      ogType: 'product',
      robots: defaultRobots,
      jsonLd: { '@context': 'https://schema.org', '@graph': graph },
      navCategories: activeNavCategories,
      bodyHtml: `<nav aria-label="Breadcrumb"><a href="${origin}/">Inicio</a> / <a href="${origin}/categorias">Categorías</a> / <a href="${origin}/categorias/${escapeHtml(catSlug)}">${escapeHtml(product.category)}</a>${product.subcategory && subSlug ? ` / <a href="${origin}/categorias/${escapeHtml(catSlug)}/${escapeHtml(subSlug)}">${escapeHtml(product.subcategory)}</a>` : ''} / <span>${escapeHtml(product.name)}</span></nav><h1>${escapeHtml(product.name)}</h1>${productImgHtml}${brand ? `<p>Marca: <a href="${origin}/marcas/${escapeHtml(brand.slug)}">${escapeHtml(brand.name)}</a></p>` : ''}<p><strong>${escapeHtml(formatCOP(product.price))}</strong></p><p>${escapeHtml(product.description || product.shortDescription)}</p>${shadesHtml}${productTrustHtml}${benefitsHtml}${product.howToUse ? `<section><h2>Modo de uso</h2><p>${escapeHtml(product.howToUse)}</p></section>` : ''}${product.ingredients ? `<section><h2>Ingredientes</h2><p>${escapeHtml(product.ingredients)}</p></section>` : ''}${sameBrandHtml}${relatedHtml}`,
    });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', seoCacheControl);
    res.status(200).send(html);
    return;
  }

  // Default Route: Home (/) — EXCLUSIVELY includes WebSite node in JSON-LD @graph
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

  const homeGraph: unknown[] = [
    orgNode,
    buildWebSiteNode(origin),
    {
      '@type': 'WebPage',
      '@id': `${origin}/#webpage`,
      url: `${origin}/`,
      name: HOME_TITLE,
      description: HOME_DESCRIPTION,
      inLanguage: 'es-CO',
      isPartOf: { '@id': `${origin}/#website` },
      about: { '@id': `${origin}/#organization` },
    },
    ...(availableProducts.length > 0
      ? [
          {
            '@type': 'ItemList',
            name: 'Catálogo Oficial Dulzara - Maquillaje Original y Skincare',
            url: `${origin}/`,
            numberOfItems: availableProducts.length,
            itemListElement: (featuredProducts.length > 0 ? featuredProducts : recentProducts)
              .slice(0, 16)
              .map((prod, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                url: `${origin}/productos/${prod.slug}`,
                item: buildProductSchema(prod, brandsById, settings, origin),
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
              `<li><a href="${origin}/productos/${escapeHtml(p.slug)}">${escapeHtml(p.name)}</a> — ${escapeHtml(formatCOP(p.price))}</li>`
          )
          .join('')}</ul></section>`
      : '';

  const categoriesLinksHtml =
    activeNavCategories.length > 0
      ? `<section><h2>Categorías principales</h2><ul>${activeNavCategories
          .map(
            (c) =>
              `<li><a href="${origin}/categorias/${escapeHtml(c.slug)}">${escapeHtml(c.name)}</a></li>`
          )
          .join('')}</ul></section>`
      : '';

  const brandsLinksHtml =
    brands.length > 0
      ? `<section><h2>Marcas</h2><ul>${brands
          .slice(0, 12)
          .map(
            (b) =>
              `<li><a href="${origin}/marcas/${escapeHtml(b.slug)}">${escapeHtml(b.name)}</a></li>`
          )
          .join('')}</ul></section>`
      : '';

  const hubsLinksHtml = `<section><h2>Guías destacadas</h2><ul>${SEMANTIC_HUB_LIST.map(
    (h) =>
      `<li><a href="${origin}${escapeHtml(h.path)}">${escapeHtml(h.h1)}</a></li>`
  ).join('')}</ul></section>`;

  const homeHeroImgHtml = `<figure style="margin:16px 0;"><img src="${escapeHtml(defaultOgImage)}" alt="Dulzara · Maquillaje original y skincare en Barranquilla" width="960" height="536" style="max-width:100%;height:auto;border-radius:16px;border:1px solid rgba(222,192,202,0.5);" /></figure>`;

  const html = renderHtmlDocument({
    origin,
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    canonicalUrl: `${origin}/`,
    ogImage: defaultOgImage,
    ogImageAlt: 'Dulzara · Maquillaje original y skincare en Barranquilla',
    robots: defaultRobots,
    jsonLd: { '@context': 'https://schema.org', '@graph': homeGraph },
    navCategories: activeNavCategories,
    bodyHtml: `<h1>Dulzara · Maquillaje Original y Skincare en Barranquilla</h1>${homeHeroImgHtml}<p>${escapeHtml(BRAND_INSTITUTIONAL_DEFINITION)}</p><p><a href="${origin}/catalogo">Explorar catálogo completo</a> · <a href="${origin}/categorias">Ver categorías</a> · <a href="${origin}/marcas">Ver marcas</a></p>${featuredHtml}${categoriesLinksHtml}${brandsLinksHtml}${hubsLinksHtml}${renderAeoQuestionsSectionHtml('Preguntas frecuentes sobre Dulzara', homeFaqs)}`,
  });

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', seoCacheControl);
  res.status(200).send(html);
}
