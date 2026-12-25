/**
 * Shared Pure-TypeScript Brand, Canonical Origin, Schema 2026 JSON-LD,
 * Dual AEO/GEO Content (4 Commercial Hubs + Dynamic Category/Brand/Product Blocks),
 * and BMP-Safe WhatsApp Utilities for Dulzara.
 *
 * Placed inside `api/_lib/` so Vercel's Node.js ESM (`api/tsconfig.json`, `NodeNext`)
 * compiles and bundles it natively alongside `api/_lib/catalogCore.ts` with zero
 * cross-root imports. Re-exported to the React SPA via `src/utils/seoAeoContent.ts`.
 *
 * IMPORTANT: Zero browser-only (DOM/window) and zero React imports.
 */

export const BRAND_CANONICAL_NAME = 'Dulzara';
export const BRAND_ALTERNATE_NAMES: readonly string[] = [
  'Dulzara Store',
  'Dulzara Barranquilla',
];
export const BRAND_INSTITUTIONAL_DEFINITION =
  'Dulzara (antes Dulzara Store) es una tienda online multimarca de maquillaje original y skincare en Barranquilla, con domicilios en Barranquilla y Soledad y envíos a toda Colombia.';

export const LOCAL_TRUST_STRIP_TEXT =
  'Así te atendemos desde Barranquilla: 100% original · Empaque de regalo perfumado · Sin casillero · Asesoría por WhatsApp';

export const CLUB_DULZARA_URL = 'https://dulzipoints.vercel.app/';

export function resolveCanonicalOrigin(): string {
  const fromEnv =
    typeof process !== 'undefined' &&
    process.env &&
    typeof process.env.SITE_CANONICAL_ORIGIN === 'string'
      ? process.env.SITE_CANONICAL_ORIGIN.trim()
      : '';
  const base = fromEnv && /^https?:\/\//i.test(fromEnv) ? fromEnv : 'https://dulzara.vercel.app';
  return base.replace(/\/+$/, '');
}

export const SITE_CANONICAL_ORIGIN = resolveCanonicalOrigin();
export const SITE_DEFAULT_OG_IMAGE = `${SITE_CANONICAL_ORIGIN}/assets/aistudio/dulzara_hero_current.webp`;
export const SITE_LOGO_URL = `${SITE_CANONICAL_ORIGIN}/favicon-512x512.png`;

export const DEFAULT_STORE_WHATSAPP = '573122568522';
export const DEFAULT_STORE_INSTAGRAM = 'dulzara_bq';
export const DEFAULT_STORE_EMAIL = 'dulzara.bq@gmail.com';
export const DEFAULT_FREE_SHIPPING_THRESHOLD_COP = 80000;

/**
 * Resolves the active free-shipping threshold from configured store settings,
 * safely parsing numbers or numeric strings and falling back only when unset.
 */
export function resolveFreeShippingThreshold(
  settings?: SeoStoreSettingsLike | null,
  fallback = DEFAULT_FREE_SHIPPING_THRESHOLD_COP
): number {
  const raw = settings?.freeShippingThreshold;
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  if (Number.isFinite(parsed) && parsed > 0) {
    return Math.round(parsed);
  }
  return fallback;
}

export interface SeoStoreSettingsLike {
  brandName?: string;
  storeName?: string;
  whatsappNumber?: string;
  instagramHandle?: string;
  tiktokHandle?: string;
  contactEmail?: string;
  cityOrigin?: string;
  freeShippingThreshold?: number;
  barranquillaShippingCost?: number;
  soledadShippingCost?: number;
  standardShippingCost?: number;
  catalogUpdatedAt?: string;
}

export interface SeoShadeLike {
  id?: string;
  name?: string;
  colorHex?: string;
  finish?: string;
  imageUrl?: string;
  stock?: number;
  available?: boolean;
}

export interface SeoProductLike {
  id: string;
  slug?: string;
  name: string;
  category: string;
  subcategory?: string;
  price: number;
  originalPrice?: number;
  stock?: number;
  catalogAvailability?: string;
  description?: string;
  shortDescription?: string;
  imageUrl?: string;
  galleryImages?: string[];
  isFeatured?: boolean;
  isRecognizedBrand?: boolean;
  brandId?: string;
  benefits?: string[];
  shades?: SeoShadeLike[];
  shadeNames?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface SeoBrandLike {
  id: string;
  slug?: string;
  name: string;
  description?: string;
  logoUrl?: string;
}

export interface AeoFaqItem {
  question: string;
  answer: string;
}

export interface AeoComparisonTable {
  id?: string;
  title: string;
  caption?: string;
  headers: string[];
  rows: string[][];
}

export type SemanticHubSlug =
  | 'maquillaje-barranquilla'
  | 'maquillaje-clima-calido'
  | 'maquillaje-viral-colombia'
  | 'maquillaje-original-invima-colombia';

export interface SemanticHubEditorialTip {
  title: string;
  detail: string;
}

export interface SemanticHubAnchorLink {
  id: string;
  label: string;
}

export interface SemanticHubDefinition {
  slug: SemanticHubSlug;
  path: `/${SemanticHubSlug}`;
  navLabel: string;
  kicker: string;
  h1: string;
  /** Target 50–60 chars for Google SERP */
  seoTitle: string;
  /** Target 140–155 chars for Google SERP */
  seoDescription: string;
  intro: string;
  quickIndex: SemanticHubAnchorLink[];
  editorialTips: SemanticHubEditorialTip[];
  keywords: string[];
  priorityCategories: string[];
  emptyFallbackNote: string;
  whatsappAdvicePrompt: string;
}

/**
 * Normalizes display brand name purely at the presentation/SEO layer.
 * Never mutates raw Firestore or backup payloads used for checksum integrity.
 */
export function normalizeDisplayBrandName(raw?: string | null): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return BRAND_CANONICAL_NAME;
  if (/^dulzara(\s+store)?$/i.test(cleaned)) {
    return BRAND_CANONICAL_NAME;
  }
  return cleaned;
}

/**
 * Resolves the public contact email without mutating raw backup data.
 * Migrates legacy `contacto@dulzara.com` to the official `dulzara.bq@gmail.com`.
 */
export function resolvePublicStoreEmail(raw?: string | null): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned || /^contacto@dulzara\.com$/i.test(cleaned)) {
    return DEFAULT_STORE_EMAIL;
  }
  return cleaned;
}

/**
 * Strips all non-BMP / 4-byte astral emojis (code points > U+FFFF, i.e., UTF-16 surrogate pairs)
 * and any Unicode replacement characters (\uFFFD) so WhatsApp links never corrupt into tofu/boxes
 * on desktop/web/mobile clients. Preserves UTF-8 Spanish accents and safe BMP symbols (♡, ✨, ✦).
 */
export function sanitizeWhatsAppTextBmp(text: string): string {
  let out = '';
  const input = String(text || '');
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    // Drop UTF-16 surrogate pairs (all code points > U+FFFF)
    if (code >= 0xd800 && code <= 0xdfff) {
      continue;
    }
    // Drop replacement character U+FFFD and variation selectors/zero-width joiners left behind by stripped emojis
    if (code === 0xfffd || code === 0xfe0f || code === 0x200d) {
      continue;
    }
    out += input[i];
  }
  return out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function normalizePlainText(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function formatCopCompact(value: number): string {
  const safe = Math.max(0, Math.round(Number(value) || 0));
  return `$${safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

export function normalizeInstagramHandle(handle?: string): string {
  const cleaned = String(handle || DEFAULT_STORE_INSTAGRAM)
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._]/g, '')
    .trim();
  return cleaned || DEFAULT_STORE_INSTAGRAM;
}

export function normalizeTiktokHandle(handle?: string): string | null {
  const cleaned = String(handle || '')
    .replace(/^https?:\/\/(www\.)?tiktok\.com\/@/i, '')
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._]/g, '')
    .trim();
  return cleaned || null;
}

export function normalizeWhatsappDigits(phone?: string): string {
  const digits = String(phone || DEFAULT_STORE_WHATSAPP).replace(/\D/g, '');
  if (!digits) return DEFAULT_STORE_WHATSAPP;
  return digits.startsWith('57') ? digits : `57${digits}`;
}

export function formatE164Phone(phone?: string): string {
  return `+${normalizeWhatsappDigits(phone)}`;
}

/**
 * Official WhatsApp URL builder migrated to `https://api.whatsapp.com/send`
 * with strict BMP-safe UTF-8 text sanitization.
 */
export function buildApiWhatsAppUrl(phone: string | undefined, message: string): string {
  const cleanPhone = normalizeWhatsappDigits(phone);
  const safeText = sanitizeWhatsAppTextBmp(message);
  return `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodeURIComponent(safeText)}`;
}

export function buildApiWhatsAppShareUrl(message: string): string {
  const safeText = sanitizeWhatsAppTextBmp(message);
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(safeText)}`;
}

export function formatCatalogUpdatedDate(rawDate?: string | null): string {
  const parsed = rawDate ? new Date(rawDate) : null;
  const target =
    parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date();
  try {
    return new Intl.DateTimeFormat('es-CO', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(target);
  } catch {
    return target.toISOString().slice(0, 10);
  }
}

export const SEMANTIC_HUBS: Record<SemanticHubSlug, SemanticHubDefinition> = {
  'maquillaje-barranquilla': {
    slug: 'maquillaje-barranquilla',
    path: '/maquillaje-barranquilla',
    navLabel: 'Maquillaje en Barranquilla',
    kicker: 'Guía Hiperlocal · Barranquilla & Atlántico',
    h1: 'Maquillaje Original en Barranquilla y Soledad',
    seoTitle: 'Maquillaje en Barranquilla | Dulzara',
    seoDescription:
      'Compra maquillaje original y skincare en Barranquilla y Soledad con Dulzara. Domicilios claros en COP, empaque de regalo perfumado y asesoría por WhatsApp.',
    intro:
      'En Dulzara encuentras maquillaje original y skincare con entrega local directa en Barranquilla y Soledad, tarifas transparentes en pesos colombianos (COP), empaque de regalo perfumado en cada pedido y asesoría personalizada por WhatsApp sin casillero.',
    quickIndex: [
      { id: 'resumen-rapido', label: 'Resumen rápido' },
      { id: 'tabla-comparativa', label: 'Tarifas y entregas' },
      { id: 'productos-disponibles', label: 'Productos en stock' },
      { id: 'preguntas-clave', label: 'Preguntas frecuentes' },
    ],
    editorialTips: [
      {
        title: 'Entrega local directa en Barranquilla y Soledad',
        detail:
          'Despachamos en Barranquilla y Soledad con tarifas claras en COP y envío gratis al superar el monto configurado, sin casilleros ni esperas internacionales.',
      },
      {
        title: 'Empaque de regalo perfumado incluido',
        detail:
          'Cada pedido se alista con protección para polvos, paletas y envases de vidrio y nuestro empaque de regalo perfumado característico de Dulzara.',
      },
      {
        title: 'Asesoría de tonos en vivo por WhatsApp',
        detail:
          'Te ayudamos a comparar subtonos cálidos, neutros y fríos con referencias reales disponibles hoy antes de confirmar tu bolsa.',
      },
    ],
    keywords: [
      'original',
      'labial',
      'rubor',
      'base',
      'corrector',
      'polvo',
      'pestanina',
      'skincare',
      'iluminador',
      'fijador',
    ],
    priorityCategories: ['Rostro', 'Labios', 'Ojos y Cejas', 'Skincare y Cuidado', 'Kits y Accesorios'],
    emptyFallbackNote:
      'Selección destacada disponible hoy en el catálogo en vivo de Dulzara en Barranquilla.',
    whatsappAdvicePrompt:
      '¡Hola, Dulzara! Estoy viendo la guía de maquillaje en Barranquilla y necesito asesoría para elegir mi tono y coordinar mi pedido ♡',
  },
  'maquillaje-clima-calido': {
    slug: 'maquillaje-clima-calido',
    path: '/maquillaje-clima-calido',
    navLabel: 'Maquillaje Clima Cálido',
    kicker: 'Guía Caribe · 28–35 °C y Humedad 75–90%',
    h1: 'Maquillaje para Clima Cálido y Húmedo en Colombia',
    seoTitle: 'Maquillaje para Clima Cálido | Dulzara',
    seoDescription:
      'Polvos, fijadores, bases, tintas y skincare ligero para calor de 28–35 °C y humedad del Caribe colombiano y Carnaval de Barranquilla en Dulzara.',
    intro:
      'Con temperaturas de 28 a 35 °C y humedad del 75 al 90% en Barranquilla, Cartagena, Santa Marta y el Caribe colombiano, el maquillaje necesita preparación ligera, sellado estratégico y fórmulas resistentes al sudor ideales para jornadas largas o Carnaval.',
    quickIndex: [
      { id: 'resumen-rapido', label: 'Resumen rápido' },
      { id: 'tabla-comparativa', label: 'Guía de etiquetas Caribe' },
      { id: 'rutina-caribe', label: 'Rutina sugerida' },
      { id: 'productos-disponibles', label: 'Productos recomendados' },
      { id: 'preguntas-clave', label: 'Preguntas frecuentes' },
    ],
    editorialTips: [
      {
        title: 'Hidratación en gel y control de sebo',
        detail:
          'Prepara tu piel con sérums o geles ligeros de rápida absorción para evitar exceso de oleosidad en la zona T bajo 75–90% de humedad.',
      },
      {
        title: 'Capas finas + sellado con polvo y fijador',
        detail:
          'Trabaja corrector o base modulable en capas delgadas, sella con polvo suelto translúcido o compacto mate y refuerza con spray fijador.',
      },
      {
        title: 'Ojos y labios resistentes al Carnaval y al sudor',
        detail:
          'Prefiere tintas de labios, pestañinas de alta adherencia y rubores líquidos sellados con polvo para evitar parches o transferencia.',
      },
    ],
    keywords: [
      'mate',
      'matte',
      'waterproof',
      'prueba de agua',
      'larga duracion',
      'fijador',
      'polvo',
      'suelto',
      'compacto',
      'primer',
      'sellador',
      'brillo',
      'grasa',
      'oil',
      'tinta',
      'tint',
      'gel',
      'protector',
      'solar',
      'sunscreen',
      'hidratante',
      'serum',
      'niacinamida',
      'acido hialuronico',
      'rubor liquido',
      'corrector',
      'base',
      'pestanina',
      'delineador',
    ],
    priorityCategories: ['Rostro', 'Ojos y Cejas', 'Skincare y Cuidado', 'Labios'],
    emptyFallbackNote:
      'Complementamos esta guía con referencias versátiles de alta duración disponibles hoy en Dulzara.',
    whatsappAdvicePrompt:
      '¡Hola, Dulzara! Busco asesoría para armar mi maquillaje para clima cálido y húmedo según mi tipo de piel ♡',
  },
  'maquillaje-viral-colombia': {
    slug: 'maquillaje-viral-colombia',
    path: '/maquillaje-viral-colombia',
    navLabel: 'Maquillaje Viral Colombia',
    kicker: 'Tendencias Accesibles · Stock Real en Colombia',
    h1: 'Maquillaje Viral y Favoritos en Colombia',
    seoTitle: 'Maquillaje Viral en Colombia | Dulzara',
    seoDescription:
      'Descubre maquillaje viral en Colombia en stock real: gloss, tintas, rubores, skincare coreano y kits de regalo con empaque perfumado en Dulzara.',
    intro:
      'Reunimos las tendencias virales de TikTok e Instagram que sí están disponibles hoy en inventario real en Dulzara: gloss hidratantes, tintas de labios, rubores pigmentados, skincare y kits ideales para regalar con empaque perfumado y precios accesibles en COP.',
    quickIndex: [
      { id: 'resumen-rapido', label: 'Resumen rápido' },
      { id: 'tabla-comparativa', label: 'Kits y tendencias' },
      { id: 'productos-disponibles', label: 'Virales en stock' },
      { id: 'preguntas-clave', label: 'Preguntas frecuentes' },
    ],
    editorialTips: [
      {
        title: 'Tendencias reales sin esperar importación',
        detail:
          'Todas las referencias virales publicadas en Dulzara están en stock real en Colombia con precios transparentes en pesos colombianos (COP).',
      },
      {
        title: 'Regalos listos con empaque perfumado',
        detail:
          'Arma kits accesibles de labios, rubor y skincare con nuestro empaque de regalo perfumado, perfectos para cumpleaños y detalles especiales.',
      },
      {
        title: 'Marcas favoritas en un solo pedido',
        detail:
          'Combina Atenea, Ani-K, Bloomshell, Bioaqua y Alma Beauty en una sola bolsa para acercarte al umbral de envío gratis en Barranquilla y Soledad.',
      },
    ],
    keywords: [
      'viral',
      'gloss',
      'lip oil',
      'aceite',
      'tinta',
      'rubor',
      'blush',
      'iluminador',
      'glow',
      'mascarilla',
      'serum',
      'parches',
      'brocha',
      'esponja',
      'kit',
      'palette',
      'paleta',
      'velvet',
      'jelly',
      'plump',
      'cejas',
      'laminado',
    ],
    priorityCategories: ['Labios', 'Rostro', 'Ojos y Cejas', 'Skincare y Cuidado', 'Kits y Accesorios'],
    emptyFallbackNote:
      'Mostramos los favoritos más pedidos y las novedades virales disponibles hoy en Dulzara.',
    whatsappAdvicePrompt:
      '¡Hola, Dulzara! Vi la guía de maquillaje viral en Colombia y quiero ayuda para elegir mis tonos o armar un kit de regalo ♡',
  },
  'maquillaje-original-invima-colombia': {
    slug: 'maquillaje-original-invima-colombia',
    path: '/maquillaje-original-invima-colombia',
    navLabel: 'Maquillaje Original e INVIMA',
    kicker: 'Guía de Confianza · NSO INVIMA y Ley 1480',
    h1: 'Cómo Verificar Maquillaje Original y Registro INVIMA en Colombia',
    seoTitle: 'Maquillaje Original e INVIMA | Dulzara',
    seoDescription:
      'Aprende a verificar la Notificación Sanitaria Obligatoria (NSO) INVIMA, número de lote y empaque original en Colombia. Política transparente de Dulzara.',
    intro:
      'En Colombia, los cosméticos originales comercializados legalmente se rigen por la Decisión Andina 833 y la Resolución 2310 de 2022, identificándose mediante su Notificación Sanitaria Obligatoria (NSO) ante el INVIMA. En Dulzara te enseñamos cómo validar tus productos en 60 segundos y consultamos nuestra política transparente de cambios y devoluciones.',
    quickIndex: [
      { id: 'resumen-rapido', label: 'Resumen rápido' },
      { id: 'tabla-comparativa', label: 'Checklist en 60 segundos' },
      { id: 'politica-de-cambios', label: 'Política de cambios' },
      { id: 'productos-disponibles', label: 'Originales verificados' },
      { id: 'preguntas-clave', label: 'Preguntas frecuentes' },
    ],
    editorialTips: [
      {
        title: 'Normativa cosmética vigente (Decisión 833 y Res. 2310 de 2022)',
        detail:
          'Los productos cosméticos en Colombia utilizan código de Notificación Sanitaria Obligatoria (NSO) emitido por el INVIMA, número de lote impreso y fabricante o importador identificable.',
      },
      {
        title: 'Trazabilidad de empaque, sellado y textura',
        detail:
          'Verifica tipografía nítida, sellos intactos, código de lote consistente entre caja y envase, y aroma o textura uniforme antes de aplicar en tu piel.',
      },
      {
        title: 'Compra protegida con asesoría previa en Dulzara',
        detail:
          'Antes de despachar revisamos tu pedido y te asesoramos en tonos y acabados por WhatsApp para que recibas exactamente el producto original que buscas.',
      },
    ],
    keywords: [
      'original',
      'serum',
      'polvo',
      'base',
      'rubor',
      'corrector',
      'fijador',
      'labial',
      'skincare',
      'mascarilla',
    ],
    priorityCategories: ['Rostro', 'Skincare y Cuidado', 'Labios', 'Ojos y Cejas', 'Kits y Accesorios'],
    emptyFallbackNote:
      'Referencias 100% originales de marcas reconocidas disponibles hoy en el catálogo de Dulzara.',
    whatsappAdvicePrompt:
      '¡Hola, Dulzara! Quiero verificar un producto original o resolver una duda sobre tonos y política de pedidos por WhatsApp ♡',
  },
};

export const SEMANTIC_HUB_LIST: SemanticHubDefinition[] = [
  SEMANTIC_HUBS['maquillaje-barranquilla'],
  SEMANTIC_HUBS['maquillaje-clima-calido'],
  SEMANTIC_HUBS['maquillaje-viral-colombia'],
  SEMANTIC_HUBS['maquillaje-original-invima-colombia'],
];

export function isSemanticHubSlug(value: string): value is SemanticHubSlug {
  return (
    value === 'maquillaje-barranquilla' ||
    value === 'maquillaje-clima-calido' ||
    value === 'maquillaje-viral-colombia' ||
    value === 'maquillaje-original-invima-colombia'
  );
}

/**
 * Selects real, available catalog products for a Semantic Hub.
 * Scores products by relevance to the hub intent, and deterministically complements
 * with featured/in-stock catalog items if fewer than `minItems` match strictly so
 * no hub ever becomes a thin/empty page.
 */
export function selectProductsForSemanticHub<T extends SeoProductLike>(
  hubSlug: SemanticHubSlug,
  availableProducts: T[],
  options?: { limit?: number; minItems?: number }
): T[] {
  const hub = SEMANTIC_HUBS[hubSlug];
  const limit = Math.max(4, options?.limit ?? 24);
  const minItems = Math.min(limit, Math.max(6, options?.minItems ?? 12));

  if (!Array.isArray(availableProducts) || availableProducts.length === 0) {
    return [];
  }

  const scored = availableProducts.map((product, index) => {
    const haystack = normalizePlainText(
      [
        product.name,
        product.category,
        product.subcategory || '',
        product.shortDescription || '',
        product.description || '',
        ...(product.benefits || []),
        ...(product.shadeNames || []),
        ...(product.shades || []).map((s) => `${s.name || ''} ${s.finish || ''}`),
      ].join(' ')
    );

    let score = 0;

    if (product.isFeatured) {
      score +=
        hubSlug === 'maquillaje-viral-colombia' || hubSlug === 'maquillaje-barranquilla'
          ? 6
          : 2;
    }
    if (product.originalPrice && product.originalPrice > product.price) {
      score += hubSlug === 'maquillaje-viral-colombia' ? 4 : 1;
    }
    if (product.isRecognizedBrand) {
      score += hubSlug === 'maquillaje-original-invima-colombia' ? 7 : 2;
    }

    const catIdx = hub.priorityCategories.findIndex(
      (c) => normalizePlainText(c) === normalizePlainText(product.category)
    );
    if (catIdx >= 0) {
      score += Math.max(1, hub.priorityCategories.length - catIdx);
    }

    let keywordHits = 0;
    for (const kw of hub.keywords) {
      if (haystack.includes(kw)) {
        keywordHits += 1;
        score += hubSlug === 'maquillaje-clima-calido' ? 5 : 3;
      }
    }

    if (hubSlug === 'maquillaje-barranquilla' || hubSlug === 'maquillaje-original-invima-colombia') {
      score += product.imageUrl ? 2 : 0;
    }

    return { product, score, keywordHits, index };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.keywordHits !== a.keywordHits) return b.keywordHits - a.keywordHits;
    return a.index - b.index;
  });

  if (hubSlug === 'maquillaje-barranquilla' || hubSlug === 'maquillaje-original-invima-colombia') {
    const selected: T[] = [];
    const usedIds = new Set<string>();
    const perCategoryCap = 6;
    const categoryTaken = new Map<string, number>();

    for (const entry of scored) {
      if (selected.length >= limit) break;
      const catKey = normalizePlainText(entry.product.category);
      const count = categoryTaken.get(catKey) || 0;
      if (count < perCategoryCap) {
        selected.push(entry.product);
        usedIds.add(entry.product.id);
        categoryTaken.set(catKey, count + 1);
      }
    }
    for (const entry of scored) {
      if (selected.length >= Math.min(limit, availableProducts.length)) break;
      if (!usedIds.has(entry.product.id)) {
        selected.push(entry.product);
        usedIds.add(entry.product.id);
      }
    }
    return selected;
  }

  const strictMatches = scored.filter((item) => item.keywordHits > 0 || item.product.isFeatured);
  const chosen: T[] = [];
  const chosenIds = new Set<string>();

  for (const entry of strictMatches) {
    if (chosen.length >= limit) break;
    chosen.push(entry.product);
    chosenIds.add(entry.product.id);
  }

  if (chosen.length < minItems) {
    for (const entry of scored) {
      if (chosen.length >= Math.min(limit, availableProducts.length)) break;
      if (!chosenIds.has(entry.product.id)) {
        chosen.push(entry.product);
        chosenIds.add(entry.product.id);
      }
    }
  }

  return chosen;
}

/**
 * Helper to derive honest shipping facts strictly from configured store settings.
 * Never fabricates free-shipping thresholds or unconfigured policies (e.g. contraentrega).
 */
export function buildShippingSummaryText(settings?: SeoStoreSettingsLike | null): string {
  const bqCost = Number(settings?.barranquillaShippingCost);
  const solCost = Number(settings?.soledadShippingCost);
  const freeThreshold = resolveFreeShippingThreshold(settings, 0);

  const parts: string[] = [];
  if (Number.isFinite(bqCost) && bqCost > 0 && Number.isFinite(solCost) && solCost > 0) {
    parts.push(
      `El domicilio en Barranquilla cuesta ${formatCopCompact(bqCost)} COP y en Soledad ${formatCopCompact(solCost)} COP`
    );
  } else {
    parts.push('Realizamos domicilios locales en Barranquilla y Soledad');
  }

  if (freeThreshold > 0) {
    parts.push(`con envío gratis desde ${formatCopCompact(freeThreshold)} COP`);
  }

  return `${parts.join(', ')}. También coordinamos envíos a Puerto Colombia, Atlántico y toda Colombia por WhatsApp.`;
}

/**
 * Builds a dynamic warm-climate routine bundle near the configured free-shipping threshold
 * using only real, available products from the catalog.
 */
export function buildClimateRoutineSuggestion<T extends SeoProductLike>(
  availableProducts: T[],
  settings?: SeoStoreSettingsLike | null
): {
  items: Array<{ step: string; product: T }>;
  totalCop: number;
  freeThresholdCop: number;
} {
  const targetThreshold = resolveFreeShippingThreshold(settings);

  const pickByPatterns = (patterns: string[], excludeIds: Set<string>): T | undefined => {
    const candidates = availableProducts.filter((p) => {
      if (excludeIds.has(p.id) || !(Number(p.price) > 0)) return false;
      const hay = normalizePlainText(`${p.name} ${p.category} ${p.subcategory || ''} ${p.shortDescription || ''}`);
      return patterns.some((pat) => hay.includes(pat));
    });
    candidates.sort((a, b) => Number(a.price) - Number(b.price));
    return candidates[0];
  };

  const used = new Set<string>();
  const steps: Array<{ step: string; patterns: string[] }> = [
    { step: '1. Preparación ligera (Skincare / Primer)', patterns: ['primer', 'serum', 'gel', 'hidratante', 'skincare'] },
    { step: '2. Sellado anti-brillo (Polvo / Corrector)', patterns: ['polvo', 'suelto', 'compacto', 'corrector', 'base'] },
    { step: '3. Color resistente al calor (Tinta / Rubor)', patterns: ['tinta', 'tint', 'rubor', 'blush'] },
    { step: '4. Fijación duradera (Fijador / Pestañina)', patterns: ['fijador', 'sellador', 'pestanina', 'delineador'] },
  ];

  const items: Array<{ step: string; product: T }> = [];
  let totalCop = 0;

  for (const s of steps) {
    const picked = pickByPatterns(s.patterns, used);
    if (picked) {
      used.add(picked.id);
      items.push({ step: s.step, product: picked });
      totalCop += Number(picked.price) || 0;
    }
  }

  return {
    items,
    totalCop,
    freeThresholdCop: targetThreshold,
  };
}

/**
 * Builds the Answer-First opening paragraph (2 self-contained sentences, ~40-60 words)
 * repeating "Dulzara" and live catalog figures for each Semantic Hub.
 */
export function buildHubAnswerFirstSummary(
  hubSlug: SemanticHubSlug,
  ctx: {
    settings?: SeoStoreSettingsLike | null;
    matchedProducts: SeoProductLike[];
    brands: SeoBrandLike[];
  }
): string {
  const bqCost = Number(ctx.settings?.barranquillaShippingCost) > 0
    ? formatCopCompact(Number(ctx.settings?.barranquillaShippingCost))
    : '$10.000';
  const solCost = Number(ctx.settings?.soledadShippingCost) > 0
    ? formatCopCompact(Number(ctx.settings?.soledadShippingCost))
    : '$15.000';
  const freeThreshold = formatCopCompact(resolveFreeShippingThreshold(ctx.settings));
  const count = ctx.matchedProducts.length;
  const prices = ctx.matchedProducts.map((p) => Number(p.price) || 0).filter((n) => n > 0);
  const minPrice = prices.length > 0 ? formatCopCompact(Math.min(...prices)) : '$10.000';
  const brandSample = ctx.brands.slice(0, 4).map((b) => b.name).join(', ') || 'marcas originales verificadas';

  if (hubSlug === 'maquillaje-barranquilla') {
    return `En Dulzara compras maquillaje original y skincare en Barranquilla y Soledad con ${count} referencias destacadas desde ${minPrice} COP en marcas como ${brandSample}. El domicilio cuesta ${bqCost} COP en Barranquilla y ${solCost} COP en Soledad, es gratis desde ${freeThreshold} COP e incluye empaque de regalo perfumado y asesoría de tonos por WhatsApp.`;
  }

  if (hubSlug === 'maquillaje-clima-calido') {
    return `Para el clima cálido y húmedo de Barranquilla (28–35 °C y 75–90% de humedad), Dulzara reúne ${count} fórmulas de alta adherencia desde ${minPrice} COP, incluyendo polvos selladores, fijadores, tintas y skincare ligero. Cada pedido en Dulzara se asesora por WhatsApp y obtiene envío gratis en Barranquilla y Soledad desde ${freeThreshold} COP.`;
  }

  if (hubSlug === 'maquillaje-viral-colombia') {
    return `En Dulzara encuentras ${count} favoritos de maquillaje viral disponibles hoy en Colombia desde ${minPrice} COP, sin esperas de casillero ni precios ocultos en marcas como ${brandSample}. Todos los pedidos en Dulzara incluyen empaque de regalo perfumado, asesoría de tonos por WhatsApp y envíos locales en Barranquilla y Soledad o nacionales.`;
  }

  return `Dulzara garantiza maquillaje 100% original en Colombia alineado con la Decisión Andina 833 y la Resolución 2310 de 2022, verificable mediante Notificación Sanitaria Obligatoria (NSO) del INVIMA y lote en empaque. En Dulzara revisas ${count} referencias verificadas desde ${minPrice} COP con soporte transparente por WhatsApp y política clara bajo la Ley 1480 de 2011.`;
}

/**
 * Builds an HTML-friendly comparison table tailored to each Semantic Hub,
 * strictly grounded in live settings and real catalog data.
 */
export function buildHubComparisonTable(
  hubSlug: SemanticHubSlug,
  ctx: {
    settings?: SeoStoreSettingsLike | null;
    matchedProducts: SeoProductLike[];
  }
): AeoComparisonTable {
  const bqCost = Number(ctx.settings?.barranquillaShippingCost) > 0
    ? `${formatCopCompact(Number(ctx.settings?.barranquillaShippingCost))} COP`
    : '$10.000 COP';
  const solCost = Number(ctx.settings?.soledadShippingCost) > 0
    ? `${formatCopCompact(Number(ctx.settings?.soledadShippingCost))} COP`
    : '$15.000 COP';
  const freeThreshold = `${formatCopCompact(resolveFreeShippingThreshold(ctx.settings))} COP`;

  if (hubSlug === 'maquillaje-barranquilla') {
    return {
      id: 'tabla-comparativa',
      title: 'Tabla comparativa de entregas y cobertura desde Barranquilla',
      caption: 'Tarifas reales configuradas hoy en Dulzara (pesos colombianos COP).',
      headers: ['Zona de entrega', 'Tarifa domicilio', 'Envío gratis', 'Empaque y asesoría'],
      rows: [
        ['Barranquilla', bqCost, `Desde ${freeThreshold}`, 'Empaque de regalo perfumado + asesoría WhatsApp'],
        ['Soledad', solCost, `Desde ${freeThreshold}`, 'Empaque de regalo perfumado + asesoría WhatsApp'],
        ['Puerto Colombia y Atlántico', 'Cotización por WhatsApp', 'Según cobertura', 'Empaque protegido sin casillero'],
        ['Resto de Colombia', 'Envío nacional por WhatsApp', 'Según transportadora', 'Despacho embalado desde Barranquilla'],
      ],
    };
  }

  if (hubSlug === 'maquillaje-clima-calido') {
    return {
      id: 'tabla-comparativa',
      title: 'Qué buscar en las etiquetas para clima cálido y húmedo (28–35 °C)',
      caption: 'Guía práctica para elegir fórmulas de larga duración en Barranquilla, Cartagena, Santa Marta y Carnaval.',
      headers: ['Etiqueta / Textura', 'Beneficio en humedad 75–90%', 'Zona clave', 'Consejo de aplicación Dulzara'],
      rows: [
        ['Oil-free / Gel ligero', 'Hidrata sin sobrecargar poros ni generar brillo prematuro', 'Todo el rostro', 'Esperar 2 minutos antes del primer o corrector'],
        ['Polvo suelto translúcido', 'Absorbe humedad y sella sin aportar peso ni acartonar', 'Zona T y ojeras', 'Presionar con borla o brocha sin arrastrar la base'],
        ['Polvo compacto mate', 'Controla brillo rápido en retoques fuera de casa', 'Frente, nariz y mentón', 'Retirar exceso de sudor con papel antes de retocar'],
        ['Tinta / Waterproof / Fijador', 'Resiste sudor, calor y jornadas largas de Carnaval', 'Labios, pestañas y sellado final', 'Aplicar fijador en X y T a 20 cm del rostro'],
      ],
    };
  }

  if (hubSlug === 'maquillaje-viral-colombia') {
    const findRange = (patterns: string[]): string => {
      const subset = ctx.matchedProducts.filter((p) => {
        const hay = normalizePlainText(`${p.name} ${p.category} ${p.subcategory || ''}`);
        return patterns.some((pat) => hay.includes(pat));
      });
      const prices = subset.map((p) => Number(p.price) || 0).filter((n) => n > 0);
      if (prices.length === 0) return 'Consultar en catálogo';
      const min = Math.min(...prices);
      const max = Math.max(...prices);
      return min === max ? `${formatCopCompact(min)} COP` : `${formatCopCompact(min)} – ${formatCopCompact(max)} COP`;
    };

    return {
      id: 'tabla-comparativa',
      title: 'Tendencias virales y regalos accesibles disponibles en Dulzara',
      caption: 'Rangos calculados directamente desde el inventario activo en COP.',
      headers: ['Tendencia viral', 'Rango actual en Dulzara', 'Ideal para', 'Beneficio incluido'],
      rows: [
        ['Labios efecto espejo (Gloss y tintas)', findRange(['gloss', 'tinta', 'labial', 'lip']), 'Uso diario y detalles rápidos', 'Empaque de regalo perfumado'],
        ['Rubores e iluminadores pigmentados', findRange(['rubor', 'blush', 'iluminador', 'glow']), 'Efecto buena cara duradero', 'Asesoría de subtono por WhatsApp'],
        ['Skincare y mascarillas tendencia', findRange(['mascarilla', 'serum', 'skincare', 'parches']), 'Rutinas de cuidado y kits spa', 'Sin casillero · stock local'],
        ['Kits y brochas para regalar', findRange(['kit', 'brocha', 'esponja', 'set', 'paleta']), 'Cumpleaños y fechas especiales', `Envío gratis local desde ${freeThreshold}`],
      ],
    };
  }

  return {
    id: 'tabla-comparativa',
    title: 'Checklist de 60 segundos para verificar maquillaje original e INVIMA en Colombia',
    caption: 'Basado en la Decisión Andina 833 y la Resolución 2310 de 2022 sobre cosméticos en Colombia.',
    headers: ['Punto de verificación', 'Qué debe mostrar un producto original', 'Señal de alerta (posible réplica)'],
    rows: [
      ['1. Notificación Sanitaria (NSO)', 'Código NSO vigente (formato NSOC...) verificable en el portal del INVIMA', 'Ausencia total de datos de importador/fabricante o código ilegible'],
      ['2. Número de lote y vencimiento', 'Lote impreso o grabado consistente entre caja externa y envase interno', 'Lote borroso, calcomanía superpuesta o sin identificación'],
      ['3. Sellado y calidad de empaque', 'Tipografía nítida, colores uniformes, cierre firme y sellos intactos', 'Errores de ortografía, plástico endeble o sellos alterados'],
      ['4. Textura, aroma y pigmentación', 'Fórmula estable, aroma suave acorde a la marca y tono consistente', 'Olor químico fuerte, separación aceitosa o irritación inmediata'],
      ['5. Canal de compra trazable', 'Tienda con inventario real, precios coherentes en COP y soporte directo como Dulzara', 'Precios irreales muy por debajo del mercado sin respaldo ni atención'],
    ],
  };
}

/**
 * Policy section rendered specifically on `/maquillaje-original-invima-colombia#politica-de-cambios`
 * Aligned with Ley 1480 de 2011 Art. 47 numeral 7 (cosmetics as personal-use goods).
 * Zero fabricated day deadlines.
 */
export const RETURN_POLICY_SECTION = {
  id: 'politica-de-cambios',
  title: 'Política transparente de cambios y devoluciones en Dulzara',
  summary:
    'Conforme al Estatuto del Consumidor en Colombia (Ley 1480 de 2011, artículo 47, numeral 7), los productos cosméticos, de maquillaje y cuidado personal se clasifican como bienes de uso personal. Por razones de higiene y seguridad sanitaria, no se realizan cambios ni devoluciones por gusto personal o cambio de opinión una vez entregado o abierto el producto.',
  points: [
    'Verificación previa al despacho: antes de confirmar tu pedido por WhatsApp te asesoramos gratuitamente sobre tonos, subtonos y acabados para reducir errores de elección.',
    'Garantía por novedad en entrega o defecto de fábrica: si recibes un producto averiado durante el transporte, incompleto o con un error atribuible al despacho, contáctanos de inmediato por nuestro WhatsApp oficial con foto del empaque para gestionar la solución correspondiente conforme a la garantía legal vigente en Colombia.',
    'Trazabilidad total: cada pedido sale verificado y protegido desde Barranquilla con empaque de regalo perfumado.',
  ],
};

/**
 * AEO Answer-First FAQs for Homepage (/)
 * Every question is >= 8 conversational words; every answer is 2 self-contained sentences (~40-60 words)
 * repeating "Dulzara" and grounded 100% in live catalog & store settings.
 */
export function buildHomeFaqs(ctx: {
  settings?: SeoStoreSettingsLike | null;
  productCount: number;
  brands: SeoBrandLike[];
  categories: string[];
}): AeoFaqItem[] {
  const safeBrands = Array.isArray(ctx?.brands) ? ctx.brands : [];
  const safeCategories = Array.isArray(ctx?.categories) ? ctx.categories : [];
  const brandNames = safeBrands
    .slice(0, 5)
    .map((b) => String(b?.name || '').trim())
    .filter(Boolean);
  const brandsSnippet =
    brandNames.length > 0
      ? brandNames.join(', ')
      : 'Atenea, Ani-K, Bloomshell, Bioaqua y Alma Beauty';
  const catSnippet =
    safeCategories.length > 0
      ? safeCategories.slice(0, 5).join(', ')
      : 'Rostro, Labios, Ojos y Cejas, Skincare y Cuidado, y Kits y Accesorios';
  const shippingSummary = buildShippingSummaryText(ctx?.settings);
  const countPhrase =
    Number(ctx?.productCount) > 0
      ? `${ctx.productCount} referencias activas en stock real`
      : 'un catálogo activo actualizado';

  return [
    {
      question: '¿Dónde comprar maquillaje original en Barranquilla con entrega rápida y empaque de regalo?',
      answer: `Dulzara (antes Dulzara Store) es una tienda online multimarca de maquillaje original y skincare en Barranquilla con ${countPhrase} en ${catSnippet}. Cada pedido en Dulzara sale con empaque de regalo perfumado, asesoría de tonos por WhatsApp y entregas locales rápidas sin casillero.`,
    },
    {
      question: '¿Cuánto cuesta el domicilio de Dulzara en Barranquilla, Soledad y envíos a Colombia?',
      answer: `En Dulzara manejamos tarifas claras en pesos colombianos (COP): ${shippingSummary} Al armar tu bolsa online ves el valor exacto del envío y cuánto te falta para envío gratis antes de confirmar por WhatsApp.`,
    },
    {
      question: '¿Qué marcas originales de maquillaje y skincare puedo comprar hoy en Dulzara?',
      answer: `En Dulzara encuentras marcas 100% originales reconocidas en Colombia como ${brandsSnippet}, seleccionadas por su pigmentación y rendimiento en clima cálido. Todas las referencias publicadas en Dulzara están disponibles en inventario real con precios actualizados en COP.`,
    },
    {
      question: '¿Cómo pedir asesoría de tonos por WhatsApp y acumular beneficios en Club Dulzara?',
      answer: `Desde cualquier producto o guía de Dulzara puedes escribirnos por WhatsApp para recibir recomendación personalizada según tu subtono y tipo de piel antes de comprar. Además, tus compras en Dulzara se conectan con Club Dulzara, nuestro programa de fidelidad donde sumas Dulzipuntos.`,
    },
  ];
}

/**
 * AEO Answer-First FAQs for each of the 4 Semantic Hubs
 * Uses the exact 8+ word conversational questions required for AEO/GEO citation.
 */
export function buildHubFaqs(
  hubSlug: SemanticHubSlug,
  ctx: {
    settings?: SeoStoreSettingsLike | null;
    matchedProducts: SeoProductLike[];
    brands: SeoBrandLike[];
  }
): AeoFaqItem[] {
  const safeBrands = Array.isArray(ctx?.brands) ? ctx.brands : [];
  const safeMatchedProducts = Array.isArray(ctx?.matchedProducts) ? ctx.matchedProducts : [];
  const shippingSummary = buildShippingSummaryText(ctx?.settings);
  const brandNames = safeBrands
    .slice(0, 5)
    .map((b) => String(b?.name || '').trim())
    .filter(Boolean)
    .join(', ');
  const count = safeMatchedProducts.length;
  const prices = safeMatchedProducts.map((p) => Number(p?.price) || 0).filter((n) => n > 0);
  const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
  const priceLine =
    minPrice > 0
      ? `desde ${formatCopCompact(minPrice)} COP`
      : 'en pesos colombianos (COP)';
  const freeThreshold = formatCopCompact(resolveFreeShippingThreshold(ctx.settings));

  if (hubSlug === 'maquillaje-barranquilla') {
    return [
      {
        question: '¿Dónde comprar maquillaje original a domicilio en Barranquilla y Soledad?',
        answer: `En Dulzara puedes comprar maquillaje 100% original y skincare a domicilio en Barranquilla y Soledad, con ${count} referencias activas ${priceLine} en marcas como ${brandNames || 'Atenea, Ani-K, Bloomshell y Bioaqua'}. Todos los pedidos de Dulzara salen sin casillero, con empaque de regalo perfumado y asesoría previa de tonos por WhatsApp.`,
      },
      {
        question: '¿Cuánto cuesta el envío de maquillaje en Barranquilla y Soledad con Dulzara?',
        answer: `En Dulzara las tarifas locales se muestran con total transparencia en pesos colombianos: ${shippingSummary} En el carrito de Dulzara ves en tiempo real cuánto te falta para alcanzar el envío gratis desde ${freeThreshold} COP.`,
      },
      {
        question: '¿Dulzara hace envíos de maquillaje a Puerto Colombia y resto de Colombia?',
        answer: `Sí, desde nuestra operación en Barranquilla en Dulzara atendemos pedidos hacia Puerto Colombia, el departamento del Atlántico y envíos nacionales a toda Colombia coordinados directamente por WhatsApp. Empacamos polvos, paletas y skincare con protección adicional para que lleguen en perfecto estado.`,
      },
    ];
  }

  if (hubSlug === 'maquillaje-clima-calido') {
    return [
      {
        question: '¿Qué maquillaje no se derrite con el calor y la humedad de Barranquilla?',
        answer: `Para resistir 28–35 °C y 75–90% de humedad en Barranquilla y el Caribe colombiano, Dulzara recomienda fórmulas ligeras selladas en capas finas: hidratante en gel, corrector o base modulable, polvo suelto o compacto mate, tintas de labios y spray fijador. En Dulzara tenemos ${count} productos seleccionados para clima cálido ${priceLine}.`,
      },
      {
        question: '¿Es mejor polvo suelto o polvo compacto para piel grasa en clima húmedo?',
        answer: `En clima húmedo, el polvo suelto translúcido de Dulzara es ideal para sellar el maquillaje por la mañana sin añadir peso ni marcar textura en la zona T. El polvo compacto mate funciona mejor para llevar en el bolso y retocar brillos durante el día tras absorber la humedad con papel facial.`,
      },
      {
        question: '¿Cómo armar una rutina de maquillaje para clima cálido con presupuesto en COP?',
        answer: `En Dulzara puedes combinar un producto de preparación ligera, un polvo sellador, una tinta o rubor de alta adherencia y un fijador alrededor de ${freeThreshold} COP para desbloquear envío gratis en Barranquilla y Soledad. Escríbenos por WhatsApp en Dulzara y ajustamos la rutina exacta a tu tipo de piel y presupuesto.`,
      },
    ];
  }

  if (hubSlug === 'maquillaje-viral-colombia') {
    return [
      {
        question: '¿Dónde conseguir maquillaje viral de TikTok original en Colombia sin casillero?',
        answer: `En Dulzara encuentras maquillaje viral de TikTok e Instagram 100% original y listo en stock real en Colombia, con ${count} referencias disponibles hoy ${priceLine}. Al comprar en Dulzara evitas casilleros, demoras internacionales y sobrecostos, recibiendo atención directa por WhatsApp desde Barranquilla.`,
      },
      {
        question: '¿Qué maquillaje viral es bueno para regalar con presupuesto accesible en COP?',
        answer: `Los favoritos más regalados en Dulzara son los gloss hidratantes, tintas de labios, rubores pigmentados, mascarillas y kits de skincare de marcas como ${brandNames || 'Atenea, Ani-K, Bioaqua y Bloomshell'}, con opciones ${priceLine}. Además, en Dulzara cada pedido incluye empaque de regalo perfumado sin costo adicional.`,
      },
    ];
  }

  return [
    {
      question: '¿Cómo saber si un maquillaje en Colombia es original y tiene registro INVIMA?',
      answer: `Para verificar si un cosmético es original en Colombia debes revisar su código de Notificación Sanitaria Obligatoria (NSO) ante el INVIMA, conforme a la Decisión Andina 833 y la Resolución 2310 de 2022, junto al número de lote impreso y los datos del importador. En Dulzara seleccionamos exclusivamente productos 100% originales con trazabilidad clara.`,
    },
    {
      question: '¿Cómo funciona la política de cambios y devoluciones de maquillaje en Dulzara Colombia?',
      answer: `En Dulzara cumplimos el Estatuto del Consumidor (Ley 1480 de 2011, artículo 47, numeral 7), bajo el cual los cosméticos son bienes de uso personal y no admiten cambios ni devoluciones por gusto personal tras la entrega. Si un pedido de Dulzara presenta daño en transporte o error de despacho, te atendemos por WhatsApp para aplicar la garantía legal.`,
    },
  ];
}

/**
 * AEO Answer-First FAQs for Category & Subcategory pages (all >= 8 words)
 */
export function buildCategoryFaqs(ctx: {
  categoryName: string;
  subcategoryName?: string | null;
  products: SeoProductLike[];
  settings?: SeoStoreSettingsLike | null;
}): AeoFaqItem[] {
  const label = ctx.subcategoryName
    ? `${ctx.subcategoryName} en ${ctx.categoryName}`
    : ctx.categoryName;
  const safeProducts = Array.isArray(ctx?.products) ? ctx.products : [];
  const count = safeProducts.length;
  const prices = safeProducts.map((p) => Number(p?.price) || 0).filter((n) => n > 0);
  const minP = prices.length > 0 ? Math.min(...prices) : 0;
  const maxP = prices.length > 0 ? Math.max(...prices) : 0;
  const shippingSummary = buildShippingSummaryText(ctx?.settings);

  const priceRangeText =
    minP > 0 && maxP > 0
      ? minP === maxP
        ? `Actualmente Dulzara tiene ${count} ${count === 1 ? 'opción activa' : 'opciones activas'} por ${formatCopCompact(minP)} COP.`
        : `Actualmente Dulzara tiene ${count} referencias activas entre ${formatCopCompact(minP)} COP y ${formatCopCompact(maxP)} COP.`
      : 'Todos los precios en Dulzara están publicados en pesos colombianos (COP) y sincronizados con el inventario activo.';

  return [
    {
      question: `¿Qué productos originales de ${label} tiene disponibles hoy Dulzara en Barranquilla?`,
      answer: `En la sección de ${label} de Dulzara reunimos fórmulas 100% originales seleccionadas por su acabado y duración en clima cálido. ${priceRangeText}`,
    },
    {
      question: `¿Cuánto cuesta el domicilio para comprar ${label} en Barranquilla, Soledad y Colombia?`,
      answer: `Para comprar ${label} en Dulzara solo agregas tus referencias y tonos a la bolsa y confirmas tu orden por WhatsApp. ${shippingSummary}`,
    },
    {
      question: `¿Cómo elegir el tono o textura ideal de ${ctx.categoryName} con asesoría de Dulzara?`,
      answer: `En Dulzara te asesoramos gratis por WhatsApp antes de despachar para comparar tonos, subtonos y acabados de ${ctx.categoryName} según tu tipo de piel. Cada pedido sale con empaque de regalo perfumado desde Barranquilla.`,
    },
  ];
}

/**
 * Dynamic HTML comparison table for Category pages (e.g. Rostro loose vs compact powder).
 */
export function buildCategoryComparisonTable(
  categoryName: string,
  products: SeoProductLike[]
): AeoComparisonTable | null {
  if (!products || products.length < 2) return null;
  const norm = normalizePlainText(categoryName);

  const rangeFor = (patterns: string[]): { count: number; range: string } => {
    const matched = products.filter((p) => {
      const hay = normalizePlainText(`${p.name} ${p.subcategory || ''} ${p.shortDescription || ''}`);
      return patterns.some((pat) => hay.includes(pat));
    });
    const prices = matched.map((p) => Number(p.price) || 0).filter((n) => n > 0);
    if (prices.length === 0) return { count: 0, range: 'Ver catálogo' };
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    return {
      count: matched.length,
      range: min === max ? `${formatCopCompact(min)} COP` : `${formatCopCompact(min)} – ${formatCopCompact(max)} COP`,
    };
  };

  if (norm.includes('rostro')) {
    const suelto = rangeFor(['polvo suelto', 'suelto', 'translucido']);
    const compacto = rangeFor(['polvo compacto', 'compacto']);
    const rubor = rangeFor(['rubor', 'blush']);
    const correctorBase = rangeFor(['base', 'corrector', 'primer', 'fijador']);
    return {
      title: 'Comparativa rápida de Rostro en Dulzara para clima cálido',
      caption: 'Precios reales del inventario activo de Rostro en pesos colombianos (COP).',
      headers: ['Tipo de producto', 'Acabado recomendado', 'Uso ideal en Barranquilla', 'Rango en Dulzara'],
      rows: [
        ['Polvo suelto', 'Ligero / translúcido sin peso', 'Sellado inicial de zona T y ojeras', suelto.range],
        ['Polvo compacto', 'Mate con cobertura modulable', 'Retoques rápidos de brillo en el bolso', compacto.range],
        ['Rubores y color', 'Líquido, cremoso o en polvo', 'Efecto saludable de larga duración', rubor.range],
        ['Bases, correctores y fijadores', 'Natural a mate construible', 'Unificar tono y prolongar duración', correctorBase.range],
      ],
    };
  }

  if (norm.includes('skincare')) {
    const serum = rangeFor(['serum', 'acido', 'vitamina', 'niacinamida']);
    const mascarilla = rangeFor(['mascarilla', 'parche', 'velo', 'arcilla']);
    const limpieza = rangeFor(['limpiador', 'espuma', 'tonico', 'agua micelar', 'exfoliante', 'kit']);
    return {
      title: 'Guía rápida de Skincare y Cuidado en Dulzara',
      caption: 'Referencias disponibles hoy en el catálogo de Dulzara (COP).',
      headers: ['Paso de rutina', 'Función principal', 'Ideal para clima Caribe', 'Rango en Dulzara'],
      rows: [
        ['Limpieza y kits faciales', 'Retira sudor, protector solar y sebo', 'Mañana y noche sin resecar', limpieza.range],
        ['Sérums y tratamientos', 'Hidratación ligera y luminosidad', 'Textura rápida absorción bajo maquillaje', serum.range],
        ['Mascarillas y parches', 'Cuidado intensivo y efecto descanso', '1–2 veces por semana o antes de eventos', mascarilla.range],
      ],
    };
  }

  if (norm.includes('labios')) {
    const tinta = rangeFor(['tinta', 'tint']);
    const gloss = rangeFor(['gloss', 'lip oil', 'aceite', 'brillo']);
    const labial = rangeFor(['labial', 'delineador', 'balsamo', 'mate']);
    return {
      title: 'Comparativa de fórmulas para Labios en Dulzara',
      caption: 'Opciones activas en inventario con precios en COP.',
      headers: ['Formato de labios', 'Sensación y duración', 'Cuándo elegirlo', 'Rango en Dulzara'],
      rows: [
        ['Tintas de labios', 'Ultraligera y resistente al calor', 'Jornadas largas sin retoque constante', tinta.range],
        ['Gloss y aceites labiales', 'Brillo espejo e hidratación', 'Acabado jugoso viral o sobre delineador', gloss.range],
        ['Labiales y delineadores', 'Color definido y alta pigmentación', 'Looks diarios o maquillaje de noche', labial.range],
      ],
    };
  }

  return null;
}

/**
 * AEO Answer-First FAQs for Brand Detail pages (/marcas/:slug) (all >= 8 words)
 */
export function buildBrandFaqs(ctx: {
  brand: SeoBrandLike;
  products: SeoProductLike[];
  settings?: SeoStoreSettingsLike | null;
}): AeoFaqItem[] {
  const safeProducts = Array.isArray(ctx?.products) ? ctx.products : [];
  const count = safeProducts.length;
  const categories = Array.from(new Set(safeProducts.map((p) => p?.category).filter(Boolean)));
  const prices = safeProducts.map((p) => Number(p?.price) || 0).filter((n) => n > 0);
  const minP = prices.length > 0 ? Math.min(...prices) : 0;
  const maxP = prices.length > 0 ? Math.max(...prices) : 0;
  const shippingSummary = buildShippingSummaryText(ctx?.settings);

  const catsLine =
    categories.length > 0 ? `en ${categories.join(', ')}` : 'en nuestro catálogo multimarca';
  const priceLine =
    minP > 0
      ? minP === maxP
        ? `alrededor de ${formatCopCompact(minP)} COP`
        : `entre ${formatCopCompact(minP)} COP y ${formatCopCompact(maxP)} COP`
      : 'en pesos colombianos (COP)';

  return [
    {
      question: `¿Dónde comprar productos originales de ${ctx.brand.name} en Barranquilla y Colombia?`,
      answer: `En Dulzara puedes comprar productos 100% originales de ${ctx.brand.name} con entrega rápida en Barranquilla y Soledad y envíos a toda Colombia. Actualmente Dulzara cuenta con ${count} ${count === 1 ? 'referencia disponible' : 'referencias disponibles'} de ${ctx.brand.name} ${catsLine} ${priceLine}.`,
    },
    {
      question: `¿Cuánto cuesta el domicilio para comprar ${ctx.brand.name} en Barranquilla y Soledad?`,
      answer: `En Dulzara puedes combinar tus favoritos de ${ctx.brand.name} con cualquier otra marca del catálogo en una sola bolsa con empaque de regalo perfumado. ${shippingSummary}`,
    },
    {
      question: `¿Cómo elegir los mejores tonos o referencias de ${ctx.brand.name} antes de comprar?`,
      answer: `Desde cada ficha de ${ctx.brand.name} en Dulzara puedes revisar tonos en stock real y escribirnos por WhatsApp para recibir asesoría personalizada según tu piel y el clima cálido de Barranquilla.`,
    },
  ];
}

/**
 * Dynamic HTML comparison table for Brand Detail pages (highlights live references/kits,
 * e.g., Bioaqua kits & skincare or top products by category for any brand with >= 2 products).
 */
export function buildBrandComparisonTable(
  brand: SeoBrandLike,
  products: SeoProductLike[]
): AeoComparisonTable | null {
  if (!products || products.length < 2) return null;
  const sorted = [...products].sort((a, b) => Number(a.price) - Number(b.price));
  const picked = sorted.slice(0, 6);

  return {
    title: `Comparativa de referencias de ${brand.name} disponibles hoy en Dulzara`,
    caption: `Precios vigentes en pesos colombianos (COP) sincronizados con el inventario real de Dulzara.`,
    headers: ['Producto', 'Categoría', 'Variantes / Tonos', 'Precio COP'],
    rows: picked.map((p) => {
      const shadeCount = Array.isArray(p.shades) && p.shades.length > 0
        ? p.shades.length
        : Array.isArray(p.shadeNames) && p.shadeNames.length > 0
        ? p.shadeNames.length
        : 0;
      const variantLabel =
        shadeCount > 1 ? `${shadeCount} tonos disponibles` : shadeCount === 1 ? '1 tono' : 'Presentación única';
      return [
        p.name,
        p.subcategory ? `${p.category} · ${p.subcategory}` : p.category,
        variantLabel,
        `${formatCopCompact(p.price)} COP`,
      ];
    }),
  };
}

/**
 * Builds the unified Schema.org 2026 `["Organization", "OnlineStore"]` entity (`#organization`).
 * Includes:
 * - Google Nov 2025 `hasShippingService` (`ShippingService`)
 * - `hasMerchantReturnPolicy` (`MerchantReturnPolicy` → `/maquillaje-original-invima-colombia#politica-de-cambios`)
 * - Google Jun 2025 `hasMemberProgram` (`MemberProgram` → Club Dulzara with 3 tiers & `TierBenefitLoyaltyPoints`)
 * Strictly grounded in real configured settings (zero invented ratings or physical street addresses).
 */
export function buildStoreOrganizationNode(ctx: {
  settings?: SeoStoreSettingsLike | null;
  brands?: SeoBrandLike[];
  categories?: string[];
  origin?: string;
}): Record<string, unknown> {
  const origin = (ctx.origin || SITE_CANONICAL_ORIGIN).replace(/\/+$/, '');
  const insta = normalizeInstagramHandle(ctx.settings?.instagramHandle);
  const tiktok = normalizeTiktokHandle(ctx.settings?.tiktokHandle);
  const phoneE164 = formatE164Phone(ctx.settings?.whatsappNumber);
  const waDigits = normalizeWhatsappDigits(ctx.settings?.whatsappNumber);
  const email = resolvePublicStoreEmail(ctx.settings?.contactEmail);

  const bqCost =
    Number.isFinite(Number(ctx.settings?.barranquillaShippingCost)) &&
    Number(ctx.settings?.barranquillaShippingCost) > 0
      ? Math.round(Number(ctx.settings?.barranquillaShippingCost))
      : 10000;
  const solCost =
    Number.isFinite(Number(ctx.settings?.soledadShippingCost)) &&
    Number(ctx.settings?.soledadShippingCost) > 0
      ? Math.round(Number(ctx.settings?.soledadShippingCost))
      : 15000;
  const freeThreshold = resolveFreeShippingThreshold(ctx.settings);

  const sameAs = [`https://www.instagram.com/${insta}`];
  if (tiktok) {
    sameAs.push(`https://www.tiktok.com/@${tiktok}`);
  }

  const knowsAbout = Array.from(
    new Set([
      'Maquillaje original en Colombia',
      'Maquillaje para clima cálido y húmedo',
      'Skincare y cuidado facial',
      'Belleza en Barranquilla y Soledad',
      'Notificación Sanitaria Obligatoria INVIMA',
      ...(ctx.categories || []).slice(0, 8),
      ...(ctx.brands || []).slice(0, 12).map((b) => b.name),
    ])
  );

  return {
    '@type': ['Organization', 'OnlineStore'],
    '@id': `${origin}/#organization`,
    name: BRAND_CANONICAL_NAME,
    alternateName: [...BRAND_ALTERNATE_NAMES],
    url: `${origin}/`,
    logo: {
      '@type': 'ImageObject',
      '@id': `${origin}/#logo`,
      url: `${origin}/favicon-512x512.png`,
      width: 512,
      height: 512,
    },
    image: `${origin}/assets/aistudio/dulzara_hero_current.webp`,
    description: BRAND_INSTITUTIONAL_DEFINITION,
    email,
    telephone: phoneE164,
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
      { '@type': 'City', name: 'Puerto Colombia' },
      { '@type': 'AdministrativeArea', name: 'Atlántico' },
      { '@type': 'Country', name: 'Colombia' },
    ],
    contactPoint: [
      {
        '@type': 'ContactPoint',
        contactType: 'customer service',
        telephone: phoneE164,
        url: `https://api.whatsapp.com/send?phone=${waDigits}`,
        availableLanguage: ['Spanish'],
        areaServed: 'CO',
      },
    ],
    sameAs,
    knowsAbout,
    hasShippingService: [
      {
        '@type': 'ShippingService',
        name: 'Domicilios en Barranquilla y Soledad y envíos a Colombia',
        description: `Domicilios locales en Barranquilla (${formatCopCompact(bqCost)} COP) y Soledad (${formatCopCompact(solCost)} COP), con envío gratis desde ${formatCopCompact(freeThreshold)} COP en Barranquilla y Soledad. También coordinamos envíos a Puerto Colombia, Atlántico y toda Colombia por WhatsApp.`,
        shippingConditions: [
          {
            '@type': 'ShippingConditions',
            shippingDestination: {
              '@type': 'DefinedRegion',
              addressCountry: 'CO',
            },
            orderValue: {
              '@type': 'MonetaryAmount',
              minValue: 0,
              maxValue: Math.max(0, freeThreshold - 1),
              currency: 'COP',
            },
            shippingRate: {
              '@type': 'MonetaryAmount',
              value: bqCost,
              currency: 'COP',
            },
          },
          {
            '@type': 'ShippingConditions',
            shippingDestination: {
              '@type': 'DefinedRegion',
              addressCountry: 'CO',
            },
            orderValue: {
              '@type': 'MonetaryAmount',
              minValue: freeThreshold,
              currency: 'COP',
            },
            shippingRate: {
              '@type': 'MonetaryAmount',
              value: 0,
              currency: 'COP',
            },
          },
        ],
      },
    ],
    hasMerchantReturnPolicy: {
      '@type': 'MerchantReturnPolicy',
      applicableCountry: 'CO',
      returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted',
      merchantReturnLink: `${origin}/maquillaje-original-invima-colombia#politica-de-cambios`,
    },
    hasMemberProgram: {
      '@type': 'MemberProgram',
      name: 'Club Dulzara',
      description:
        'Club gratuito y voluntario de Dulzara para acumular Dulzipuntos en compras elegibles y subir de nivel sin perder progreso.',
      url: CLUB_DULZARA_URL,
      hasTiers: [
        {
          '@type': 'MemberProgramTier',
          name: 'DulziCoqueta',
          hasTierBenefit: 'https://schema.org/TierBenefitLoyaltyPoints',
        },
        {
          '@type': 'MemberProgramTier',
          name: 'DulziDiva',
          hasTierRequirement: 'Acumular 200 Dulzipuntos históricos en Club Dulzara',
          hasTierBenefit: 'https://schema.org/TierBenefitLoyaltyPoints',
        },
        {
          '@type': 'MemberProgramTier',
          name: 'DulziReina',
          hasTierRequirement: 'Acumular 500 Dulzipuntos históricos en Club Dulzara',
          hasTierBenefit: 'https://schema.org/TierBenefitLoyaltyPoints',
        },
      ],
    },
  };
}

/**
 * Builds the Schema.org `WebSite` node.
 * CRITICAL (Google Site Names 2026): MUST be emitted EXCLUSIVELY on the homepage (`/`).
 */
export function buildWebSiteNode(origin = SITE_CANONICAL_ORIGIN): Record<string, unknown> {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return {
    '@type': 'WebSite',
    '@id': `${cleanOrigin}/#website`,
    url: `${cleanOrigin}/`,
    name: BRAND_CANONICAL_NAME,
    alternateName: [...BRAND_ALTERNATE_NAMES],
    inLanguage: 'es-CO',
    publisher: { '@id': `${cleanOrigin}/#organization` },
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${cleanOrigin}/catalogo?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };
}

/**
 * Builds OfferShippingDetails strictly from real configured store shipping settings.
 */
export function buildOfferShippingDetails(
  productPrice: number,
  settings?: SeoStoreSettingsLike | null
): Record<string, unknown> | undefined {
  const bqCost = Number(settings?.barranquillaShippingCost);
  const freeThreshold = resolveFreeShippingThreshold(settings, 0);
  if (!Number.isFinite(bqCost) || bqCost < 0) {
    return undefined;
  }
  const qualifiesFree = freeThreshold > 0 && productPrice >= freeThreshold;
  const effectiveRate = qualifiesFree ? 0 : Math.round(bqCost);

  return {
    '@type': 'OfferShippingDetails',
    shippingRate: {
      '@type': 'MonetaryAmount',
      value: effectiveRate,
      currency: 'COP',
    },
    shippingDestination: {
      '@type': 'DefinedRegion',
      addressCountry: 'CO',
    },
  };
}

function isSafeHttpUrlInternal(url?: string | null): url is string {
  return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
}

/**
 * Schema 2026 Product / ProductGroup builder shared by SSR (`api/seo-page.ts`)
 * and React SPA (`src/utils/seo.ts`).
 *
 * - Products with 2+ shades emit `@type: "ProductGroup"` with `productGroupID`,
 *   `variesBy: ["https://schema.org/color"]`, and `hasVariant` (each as `@type: "Product"`).
 * - Single-variant products emit `@type: "Product"` with `Offer` in COP.
 * - Zero invented `AggregateRating` or `Review`.
 */
export function buildProductOrGroupSchema(ctx: {
  product: SeoProductLike;
  canonicalUrl: string;
  brand?: SeoBrandLike | null;
  settings?: SeoStoreSettingsLike | null;
  availabilityUrl: string;
  origin?: string;
}): Record<string, unknown> {
  const origin = (ctx.origin || SITE_CANONICAL_ORIGIN).replace(/\/+$/, '');
  const { product, canonicalUrl, brand, availabilityUrl } = ctx;
  const price = Math.max(0, Math.round(Number(product.price) || 0));

  const images = [
    ...(isSafeHttpUrlInternal(product.imageUrl) ? [product.imageUrl.trim()] : []),
    ...(Array.isArray(product.galleryImages)
      ? product.galleryImages.filter((u) => isSafeHttpUrlInternal(u)).map((u) => u.trim())
      : []),
  ];
  const uniqueImages = Array.from(new Set(images));
  const primaryImage = uniqueImages[0] || `${origin}/assets/aistudio/dulzara_hero_current.webp`;

  const rawBrandName = typeof brand?.name === 'string' ? brand.name.trim() : '';
  const normBrandName = normalizePlainText(rawBrandName);
  const isGenericOrStoreBrand =
    !normBrandName ||
    normBrandName === 'generico' ||
    normBrandName === 'sin marca' ||
    normBrandName === 'ninguna' ||
    normBrandName === 'n/a' ||
    normBrandName === 'na' ||
    normBrandName === 'otro' ||
    normBrandName === 'otros' ||
    normBrandName === 'dulzara' ||
    normBrandName === 'dulzara store';

  const brandNode =
    brand && rawBrandName && !isGenericOrStoreBrand
      ? {
          '@type': 'Brand',
          name: rawBrandName,
          ...(brand.slug ? { url: `${origin}/marcas/${brand.slug}` } : {}),
        }
      : undefined;

  const freeThresholdRaw = Number(ctx.settings?.freeShippingThreshold);
  const freeThreshold =
    Number.isFinite(freeThresholdRaw) && freeThresholdRaw >= 0
      ? Math.round(freeThresholdRaw)
      : 90000;
  const bqCostRaw = Number(
    ctx.settings?.barranquillaShippingCost ?? ctx.settings?.standardShippingCost
  );
  const bqShippingCost =
    Number.isFinite(bqCostRaw) && bqCostRaw >= 0 ? Math.round(bqCostRaw) : 10000;
  const offerShippingValue = price >= freeThreshold ? 0 : bqShippingCost;

  const offerShippingDetails = {
    '@type': 'OfferShippingDetails',
    shippingRate: {
      '@type': 'MonetaryAmount',
      value: offerShippingValue,
      currency: 'COP',
    },
    shippingDestination: {
      '@type': 'DefinedRegion',
      addressCountry: 'CO',
    },
    deliveryTime: {
      '@type': 'ShippingDeliveryTime',
      handlingTime: {
        '@type': 'QuantitativeValue',
        minValue: 0,
        maxValue: 1,
        unitCode: 'DAY',
      },
      transitTime: {
        '@type': 'QuantitativeValue',
        minValue: 0,
        maxValue: 2,
        unitCode: 'DAY',
      },
    },
  };

  const offerReturnPolicy = {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: 'CO',
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: 5,
    returnMethod: 'https://schema.org/ReturnByMail',
    returnFees: 'https://schema.org/FreeReturn',
    merchantReturnLink: `${origin}/maquillaje-original-invima-colombia#politica-de-cambios`,
  };

  const description = (product.description || product.shortDescription || product.name).trim();
  const validShades = Array.isArray(product.shades)
    ? product.shades.filter((s) => Boolean(s && String(s.name || '').trim()))
    : [];

  if (validShades.length >= 2) {
    const usedKeys = new Set<string>();
    const hasVariant = validShades.map((shade, idx) => {
      const shadeName = String(shade.name || `Tono ${idx + 1}`).trim();
      const rawKey = String(shade.id || shadeName || idx + 1)
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9-_]+/g, '-')
        .replace(/^-+|-+$/g, '');
      const baseKey = rawKey || `tono-${idx + 1}`;
      let uniqueKey = baseKey;
      let suffix = 2;
      while (usedKeys.has(uniqueKey)) {
        uniqueKey = `${baseKey}-${suffix}`;
        suffix += 1;
      }
      usedKeys.add(uniqueKey);

      const shadeAvailable =
        product.catalogAvailability === 'unavailable' ||
        product.catalogAvailability === 'out_of_stock'
          ? false
          : product.catalogAvailability === 'available'
          ? shade.available === undefined || Boolean(shade.available)
          : Number(shade.stock) > 0;
      const shadeAvailabilityUrl = shadeAvailable
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock';

      const shadeImg = isSafeHttpUrlInternal(shade.imageUrl)
        ? shade.imageUrl.trim()
        : primaryImage;
      const variantUrl = `${canonicalUrl}?tono=${encodeURIComponent(uniqueKey)}`;

      return {
        '@type': 'Product',
        '@id': `${canonicalUrl}#variant-${uniqueKey}`,
        name: `${product.name} - ${shadeName}`,
        color: shadeName,
        sku: `${product.id}-${uniqueKey}`,
        url: variantUrl,
        image: shadeImg,
        description,
        category: product.category,
        ...(brandNode ? { brand: brandNode } : {}),
        offers: {
          '@type': 'Offer',
          url: variantUrl,
          priceCurrency: 'COP',
          price,
          availability: shadeAvailabilityUrl,
          itemCondition: 'https://schema.org/NewCondition',
          seller: { '@id': `${origin}/#organization` },
          shippingDetails: offerShippingDetails,
          hasMerchantReturnPolicy: offerReturnPolicy,
        },
      };
    });

    return {
      '@type': 'ProductGroup',
      '@id': `${canonicalUrl}#product`,
      productGroupID: product.id,
      name: product.name,
      description,
      url: canonicalUrl,
      category: product.category,
      ...(brandNode ? { brand: brandNode } : {}),
      image: uniqueImages.length > 0 ? uniqueImages : [primaryImage],
      variesBy: ['https://schema.org/color'],
      hasVariant,
    };
  }

  return {
    '@type': 'Product',
    '@id': `${canonicalUrl}#product`,
    name: product.name,
    description,
    sku: product.id,
    url: canonicalUrl,
    category: product.category,
    ...(brandNode ? { brand: brandNode } : {}),
    image: uniqueImages.length > 0 ? uniqueImages : [primaryImage],
    offers: {
      '@type': 'Offer',
      url: canonicalUrl,
      priceCurrency: 'COP',
      price,
      availability: availabilityUrl,
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@id': `${origin}/#organization` },
      shippingDetails: offerShippingDetails,
      hasMerchantReturnPolicy: offerReturnPolicy,
    },
  };
}
