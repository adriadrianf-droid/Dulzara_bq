import {
  getWarmCatalogSnapshot,
  loadServerCatalog,
  loadStaticOrExternalBackup,
} from './_lib/catalogCore.js';
import { getConfiguredIndexNowKey } from './_lib/indexNow.js';
import {
  BRAND_CANONICAL_NAME,
  BRAND_INSTITUTIONAL_DEFINITION,
  CLUB_DULZARA_URL,
  LOCAL_TRUST_STRIP_TEXT,
  SEMANTIC_HUB_LIST,
  resolveCanonicalOrigin,
  resolvePublicStoreEmail,
  selectProductsForSemanticHub,
  buildShippingSummaryText,
  buildHomeFaqs,
  buildHubFaqs,
  formatCopCompact,
  normalizeInstagramHandle,
  normalizeTiktokHandle,
  normalizeWhatsappDigits,
  formatE164Phone,
  type SeoStoreSettingsLike,
} from './_lib/seoAeoContent.js';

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

interface CleanCategory {
  id: string;
  name: string;
  slug: string;
  description: string;
  order: number;
}

interface CleanBrand {
  id: string;
  name: string;
  slug: string;
  description: string;
}

interface CleanProduct {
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
  isFeatured: boolean;
  isRecognizedBrand: boolean;
  brandId: string;
  brandName: string;
  shadeNames: string[];
}

interface LlmsCatalogBundle {
  products: CleanProduct[];
  brands: CleanBrand[];
  categories: CleanCategory[];
  settings: SeoStoreSettingsLike | null;
  source: string;
  generatedAt: string;
}

const LLMS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const LLMS_CACHE_CONTROL = 'public, max-age=300, s-maxage=1800, stale-while-revalidate=3600';

let cachedSummary: { body: string; source: string; timestamp: number } | null = null;
let cachedFull: { body: string; source: string; timestamp: number } | null = null;

export function resetLlmsCacheForTesting(): void {
  cachedSummary = null;
  cachedFull = null;
}

function toSlug(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function sanitizeMdText(input: unknown, maxLen = 280): string {
  const cleaned = String(input || '')
    .replace(/data:image\/[^\s)\]]+/gi, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[|]/g, '·')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trim()}…`;
}

function toSafeIsoDate(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  return new Date().toISOString();
}

function extractRawStoreData(payload: Record<string, unknown>): LlmsCatalogBundle {
  const rawCategories = Array.isArray(payload.categories) ? payload.categories : [];
  const rawBrands = Array.isArray(payload.brands) ? payload.brands : [];
  const rawProducts = Array.isArray(payload.products) ? payload.products : [];
  const rawSettings =
    payload.settings && typeof payload.settings === 'object'
      ? (payload.settings as Record<string, unknown>)
      : null;

  const toSafeNumber = (val: unknown): number | undefined => {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '') {
      const parsed = Number(val);
      if (Number.isFinite(parsed)) return parsed;
    }
    return undefined;
  };

  const settings: SeoStoreSettingsLike | null = rawSettings
    ? {
        brandName: typeof rawSettings.brandName === 'string' ? rawSettings.brandName : undefined,
        whatsappNumber:
          typeof rawSettings.whatsappNumber === 'string' ? rawSettings.whatsappNumber : undefined,
        instagramHandle:
          typeof rawSettings.instagramHandle === 'string' ? rawSettings.instagramHandle : undefined,
        tiktokHandle:
          typeof rawSettings.tiktokHandle === 'string' ? rawSettings.tiktokHandle : undefined,
        contactEmail:
          typeof rawSettings.contactEmail === 'string' ? rawSettings.contactEmail : undefined,
        cityOrigin: typeof rawSettings.cityOrigin === 'string' ? rawSettings.cityOrigin : undefined,
        freeShippingThreshold: toSafeNumber(rawSettings.freeShippingThreshold),
        barranquillaShippingCost: toSafeNumber(rawSettings.barranquillaShippingCost),
        soledadShippingCost: toSafeNumber(rawSettings.soledadShippingCost),
        standardShippingCost: toSafeNumber(rawSettings.standardShippingCost),
      }
    : null;

  const categories: CleanCategory[] = rawCategories
    .map((entry, idx) => {
      if (!entry || typeof entry !== 'object') return null;
      const c = entry as Record<string, unknown>;
      const name = sanitizeMdText(c.name, 80);
      if (!name) return null;
      const slug = toSlug(typeof c.slug === 'string' && c.slug.trim() ? c.slug : name);
      if (!slug) return null;
      return {
        id: String(c.id || slug),
        name,
        slug,
        description: sanitizeMdText(c.description, 220),
        order: typeof c.order === 'number' && Number.isFinite(c.order) ? c.order : idx,
      };
    })
    .filter((c): c is CleanCategory => c !== null)
    .sort((a, b) => a.order - b.order);

  const brands: CleanBrand[] = rawBrands
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const b = entry as Record<string, unknown>;
      const name = sanitizeMdText(b.name, 80);
      if (!name) return null;
      const slug = toSlug(typeof b.slug === 'string' && b.slug.trim() ? b.slug : name);
      if (!slug) return null;
      return {
        id: String(b.id || slug),
        name,
        slug,
        description: sanitizeMdText(b.description, 220),
      };
    })
    .filter((b): b is CleanBrand => b !== null);

  const brandNameById = new Map<string, string>();
  for (const b of brands) {
    brandNameById.set(b.id, b.name);
  }

  const products: CleanProduct[] = rawProducts
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const p = entry as Record<string, unknown>;
      if (p.isActive === false) return null;
      const name = sanitizeMdText(p.name, 140);
      if (!name) return null;

      const catalogAvailability =
        typeof p.catalogAvailability === 'string' ? p.catalogAvailability : '';
      if (catalogAvailability === 'out_of_stock' || catalogAvailability === 'unavailable') {
        return null;
      }

      const stock = typeof p.stock === 'number' && Number.isFinite(p.stock) ? Math.max(0, p.stock) : 0;
      const shadesRaw = Array.isArray(p.shades) ? p.shades : [];
      const hasShades = shadesRaw.length > 0;
      const availableShades = shadesRaw
        .map((s) => {
          if (!s || typeof s !== 'object') return null;
          const rec = s as Record<string, unknown>;
          const shadeName = sanitizeMdText(rec.name, 60);
          if (!shadeName) return null;
          const shadeStock =
            typeof rec.stock === 'number' && Number.isFinite(rec.stock) ? rec.stock : 0;
          const isAvail = catalogAvailability === 'available' || shadeStock > 0;
          return isAvail ? shadeName : null;
        })
        .filter((s): s is string => Boolean(s));

      const isAvailable =
        catalogAvailability === 'available' ||
        (hasShades ? availableShades.length > 0 : stock > 0);
      if (!isAvailable) return null;

      const slug = toSlug(typeof p.slug === 'string' && p.slug.trim() ? p.slug : name);
      if (!slug) return null;

      const price = typeof p.price === 'number' && Number.isFinite(p.price) ? Math.max(0, Math.round(p.price)) : 0;
      const originalPrice =
        typeof p.originalPrice === 'number' && Number.isFinite(p.originalPrice)
          ? Math.max(0, Math.round(p.originalPrice))
          : 0;
      const brandId = typeof p.brandId === 'string' ? p.brandId : '';
      const isRecognizedBrand = Boolean(p.isRecognizedBrand);
      const brandName =
        isRecognizedBrand && brandId && brandNameById.has(brandId)
          ? brandNameById.get(brandId)!
          : BRAND_CANONICAL_NAME;

      return {
        id: String(p.id || slug),
        name,
        slug,
        category: sanitizeMdText(p.category || 'Maquillaje', 80),
        subcategory: sanitizeMdText(p.subcategory || '', 80),
        price,
        originalPrice,
        stock,
        catalogAvailability,
        shortDescription: sanitizeMdText(p.shortDescription || '', 200),
        description: sanitizeMdText(p.description || '', 260),
        isFeatured: Boolean(p.isFeatured),
        isRecognizedBrand,
        brandId,
        brandName,
        shadeNames: availableShades,
      };
    })
    .filter((p): p is CleanProduct => p !== null);

  return {
    products,
    brands,
    categories,
    settings,
    source: String(payload.source || 'catalog'),
    generatedAt: toSafeIsoDate(payload.generatedAt),
  };
}

async function fetchEdgeCatalogForLlms(origin: string): Promise<LlmsCatalogBundle | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch(`${origin}/api/catalog`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const raw = (await response.json()) as Record<string, unknown>;
    if (!raw || !Array.isArray(raw.products) || raw.products.length === 0) return null;
    return {
      ...extractRawStoreData(raw),
      source: 'edge-catalog',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function resolveCatalogForLlms(origin: string): Promise<LlmsCatalogBundle> {
  // 1. Warm in-memory catalog snapshot (0 Firestore reads)
  const warm = getWarmCatalogSnapshot();
  if (warm && Array.isArray(warm.products) && warm.products.length > 0) {
    return {
      ...extractRawStoreData(warm as unknown as Record<string, unknown>),
      source: 'warm-memory',
    };
  }

  // 2. Prefer live Edge-cached /api/catalog (0 direct Firestore reads) so admin updates like freeShippingThreshold propagate immediately
  const edge = await fetchEdgeCatalogForLlms(origin);
  if (edge && edge.products.length > 0) {
    return edge;
  }

  // 3. Static/shared backup fallback if Edge /api/catalog is unreachable (still 0 Firestore reads)
  const backup = await loadStaticOrExternalBackup();
  if (backup && Array.isArray(backup.products) && backup.products.length > 0) {
    return {
      ...extractRawStoreData(backup as unknown as Record<string, unknown>),
      source: backup.source || 'static-backup',
    };
  }

  // 3. Managed catalogCore fallback (still prefers shared backup & never crashes)
  try {
    const server = await loadServerCatalog({ preferSharedBackupOnColdStart: true });
    if (server && Array.isArray(server.products) && server.products.length > 0) {
      return {
        ...extractRawStoreData(server as unknown as Record<string, unknown>),
        source: server.source || 'catalog-core',
      };
    }
  } catch {
    // Graceful degradation below
  }

  return {
    products: [],
    brands: [],
    categories: [],
    settings: null,
    source: 'minimal-fallback',
    generatedAt: new Date().toISOString(),
  };
}

function buildSummaryMarkdown(bundle: LlmsCatalogBundle, origin: string): string {
  const insta = normalizeInstagramHandle(bundle.settings?.instagramHandle);
  const tiktok = normalizeTiktokHandle(bundle.settings?.tiktokHandle);
  const waDigits = normalizeWhatsappDigits(bundle.settings?.whatsappNumber);
  const phoneE164 = formatE164Phone(bundle.settings?.whatsappNumber);
  const email = resolvePublicStoreEmail(bundle.settings?.contactEmail);
  const shippingSummary = buildShippingSummaryText(bundle.settings);
  const bqCost = Number(bundle.settings?.barranquillaShippingCost);
  const solCost = Number(bundle.settings?.soledadShippingCost);
  const freeThreshold = Number(bundle.settings?.freeShippingThreshold);

  const lines: string[] = [
    `# ${BRAND_CANONICAL_NAME}`,
    '',
    `> ${BRAND_INSTITUTIONAL_DEFINITION}`,
    '',
    '## Identidad y Cobertura',
    `- **Marca oficial:** ${BRAND_CANONICAL_NAME} (antes Dulzara Store / Dulzara Barranquilla)`,
    `- **Sitio oficial:** ${origin}/`,
    '- **Categoría:** Maquillaje original, skincare y accesorios de belleza (Organization / OnlineStore)',
    '- **Ciudad base:** Barranquilla, Atlántico, Colombia',
    '- **Cobertura:** Barranquilla, Soledad, Puerto Colombia, Atlántico y envíos a toda Colombia',
    '- **Moneda:** COP (Pesos Colombianos)',
    `- **Diferenciadores:** ${LOCAL_TRUST_STRIP_TEXT}`,
    `- **Catálogo activo:** ${bundle.products.length} productos disponibles · ${bundle.brands.length} marcas verificadas · ${bundle.categories.length} categorías`,
    `- **Domicilios y envío:** ${shippingSummary}`,
  ];

  if (Number.isFinite(bqCost) && bqCost > 0) {
    lines.push(`  - Tarifa domicilio Barranquilla: ${formatCopCompact(bqCost)} COP`);
  }
  if (Number.isFinite(solCost) && solCost > 0) {
    lines.push(`  - Tarifa domicilio Soledad: ${formatCopCompact(solCost)} COP`);
  }
  if (Number.isFinite(freeThreshold) && freeThreshold > 0) {
    lines.push(`  - Envío gratis local a partir de: ${formatCopCompact(freeThreshold)} COP`);
  }

  lines.push(
    `- **WhatsApp oficial (pedidos y asesoría de tonos):** https://api.whatsapp.com/send?phone=${waDigits} (${phoneE164})`,
    `- **Instagram oficial:** https://www.instagram.com/${insta} (@${insta})`,
    ...(tiktok ? [`- **TikTok oficial:** https://www.tiktok.com/@${tiktok} (@${tiktok})`] : []),
    `- **Correo de contacto:** ${email}`,
    `- **Programa de fidelidad — Club Dulzara:** ${CLUB_DULZARA_URL} (niveles DulziCoqueta, DulziDiva y DulziReina; acumulas Dulzipuntos por tus compras)`,
    `- **Política de cambios y devoluciones:** ${origin}/maquillaje-original-invima-colombia#politica-de-cambios (Ley 1480 de 2011, Art. 47 numeral 7)`,
    '',
    '## Páginas Principales',
    `- [Inicio — Dulzara](${origin}/): Portada con marcas reconocidas, colecciones destacadas y catálogo en vivo.`,
    `- [Catálogo Completo](${origin}/catalogo): Explorador filtrable por categoría, marca, descuentos y rango de precio en COP.`,
    `- [Categorías de Belleza](${origin}/categorias): Directorio completo de maquillaje, skincare y accesorios.`,
    `- [Marcas Originales](${origin}/marcas): Directorio de marcas verificadas disponibles en Dulzara.`,
    '',
    '## Guías y Colecciones Curadas (Barranquilla & Colombia)'
  );

  for (const hub of SEMANTIC_HUB_LIST) {
    lines.push(`- [${hub.h1}](${origin}${hub.path}): ${hub.seoDescription}`);
  }

  if (bundle.categories.length > 0) {
    lines.push('', '## Categorías Activas');
    for (const cat of bundle.categories) {
      const count = bundle.products.filter(
        (p) => p.category.toLowerCase() === cat.name.toLowerCase()
      ).length;
      const desc = cat.description ? ` — ${cat.description}` : '';
      lines.push(
        `- [${cat.name}](${origin}/categorias/${cat.slug}) (${count} disponibles)${desc}`
      );
    }
  }

  if (bundle.brands.length > 0) {
    lines.push('', '## Marcas Disponibles');
    for (const brand of bundle.brands) {
      const count = bundle.products.filter(
        (p) => p.isRecognizedBrand && p.brandId === brand.id
      ).length;
      const desc = brand.description ? ` — ${brand.description}` : '';
      lines.push(
        `- [${brand.name}](${origin}/marcas/${brand.slug}) (${count} referencias)${desc}`
      );
    }
  }

  lines.push(
    '',
    '## Recursos para Motores de Búsqueda e IA',
    `- [Catálogo Completo en Markdown (llms-full.txt)](${origin}/llms-full.txt): Ficha completa de todos los productos disponibles con precios en COP, tonos, enlaces canónicos y respuestas verificadas.`,
    `- [Sitemap XML con Imágenes](${origin}/sitemap.xml): Mapa completo de URLs indexables e imágenes de producto.`,
    '',
    `_Última sincronización del catálogo: ${bundle.generatedAt}_`
  );

  return lines.join('\n') + '\n';
}

function buildFullMarkdown(bundle: LlmsCatalogBundle, origin: string): string {
  const base = buildSummaryMarkdown(bundle, origin).trimEnd();
  const lines: string[] = [base, '', '---', '', '## Catálogo Completo en Vivo (Precios en COP)'];

  const categoryOrder = bundle.categories.map((c) => c.name);
  const grouped = new Map<string, CleanProduct[]>();
  for (const catName of categoryOrder) {
    grouped.set(catName, []);
  }
  for (const product of bundle.products) {
    const key = product.category || 'Maquillaje';
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(product);
  }

  for (const [categoryName, items] of grouped.entries()) {
    if (items.length === 0) continue;
    const matchedCat = bundle.categories.find(
      (c) => c.name.toLowerCase() === categoryName.toLowerCase()
    );
    const catSlug = matchedCat?.slug || toSlug(categoryName);
    lines.push(
      '',
      `### ${categoryName} (${items.length} disponibles)`,
      `URL de categoría: ${origin}/categorias/${catSlug}`,
      ''
    );

    for (const product of items) {
      const priceText =
        product.originalPrice > product.price
          ? `${formatCopCompact(product.price)} COP (antes ${formatCopCompact(product.originalPrice)} COP)`
          : `${formatCopCompact(product.price)} COP`;
      const availabilityLabel =
        product.catalogAvailability === 'available' ? 'Disponible' : 'En stock';
      const subcatPart = product.subcategory ? ` · ${product.subcategory}` : '';
      const shadesPart =
        product.shadeNames.length > 0
          ? ` · Tonos/variantes: ${product.shadeNames.slice(0, 12).join(', ')}`
          : '';
      const desc = product.shortDescription || product.description;
      const descPart = desc ? ` — ${desc}` : '';

      lines.push(
        `- **[${product.name}](${origin}/productos/${product.slug})** | Marca: ${product.brandName}${subcatPart} | Precio: ${priceText} | Estado: ${availabilityLabel}${shadesPart}${descPart}`
      );
    }
  }

  // Answer-First AEO FAQ knowledge block
  const homeFaqs = buildHomeFaqs({
    settings: bundle.settings,
    productCount: bundle.products.length,
    brands: bundle.brands,
    categories: bundle.categories.map((c) => c.name),
  });

  lines.push('', '---', '', '## Preguntas Frecuentes Verificadas (AEO)');
  for (const faq of homeFaqs) {
    lines.push('', `### ${faq.question}`, faq.answer);
  }

  for (const hub of SEMANTIC_HUB_LIST) {
    const matched = selectProductsForSemanticHub(hub.slug, bundle.products, { limit: 18 });
    const hubFaqs = buildHubFaqs(hub.slug, {
      settings: bundle.settings,
      matchedProducts: matched,
      brands: bundle.brands,
    });
    if (hubFaqs.length > 0) {
      lines.push('', `### Guía: ${hub.h1} (${origin}${hub.path})`);
      for (const faq of hubFaqs) {
        lines.push(`- **${faq.question}** ${faq.answer}`);
      }
    }
  }

  return lines.join('\n') + '\n';
}

function resolveMode(req: ApiRequestLike): 'summary' | 'full' | 'indexnow-key' {
  const modeParam = Array.isArray(req.query?.mode) ? req.query?.mode[0] : req.query?.mode;
  if (typeof modeParam === 'string') {
    const normalized = modeParam.toLowerCase();
    if (normalized === 'indexnow-key') return 'indexnow-key';
    if (normalized === 'full') return 'full';
  }
  const url = String(req.url || '');
  if (/indexnow-key(\.txt)?/i.test(url) || /[?&]mode=indexnow-key(&|$)/i.test(url)) {
    return 'indexnow-key';
  }
  if (/llms-full(\.txt)?/i.test(url) || /[?&]mode=full(&|$)/i.test(url)) {
    return 'full';
  }
  return 'summary';
}

export default async function handler(req: ApiRequestLike, res: ApiResponseLike): Promise<void> {
  const method = String(req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.status(405).send('Method Not Allowed');
    return;
  }

  const mode = resolveMode(req);

  // IndexNow verification file: /indexnow-key.txt -> /api/llms?mode=indexnow-key
  if (mode === 'indexnow-key') {
    const key = getConfiguredIndexNowKey();
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!key) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.status(404).send('');
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
    res.status(200).send(method === 'HEAD' ? '' : key);
    return;
  }

  const origin = resolveCanonicalOrigin();
  const now = Date.now();
  const cached = mode === 'full' ? cachedFull : cachedSummary;

  if (cached && now - cached.timestamp < LLMS_CACHE_TTL_MS) {
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Cache-Control', LLMS_CACHE_CONTROL);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Dulzara-Llms-Mode', mode);
    res.setHeader('X-Dulzara-Catalog-Source', `${cached.source}-cached`);
    res.status(200).send(method === 'HEAD' ? '' : cached.body);
    return;
  }

  const bundle = await resolveCatalogForLlms(origin);
  const body =
    mode === 'full' ? buildFullMarkdown(bundle, origin) : buildSummaryMarkdown(bundle, origin);

  if (mode === 'full') {
    cachedFull = { body, source: bundle.source, timestamp: now };
  } else {
    cachedSummary = { body, source: bundle.source, timestamp: now };
  }

  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Cache-Control', LLMS_CACHE_CONTROL);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Dulzara-Llms-Mode', mode);
  res.setHeader('X-Dulzara-Catalog-Source', bundle.source);
  res.status(200).send(method === 'HEAD' ? '' : body);
}
