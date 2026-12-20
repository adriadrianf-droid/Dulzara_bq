/**
 * Shared Pure-TypeScript SEO, AEO (Answer Engine Optimization), and GEO (Generative Engine Optimization)
 * content, semantic hub definitions, and Schema.org JSON-LD entity builders.
 *
 * Placed inside `api/_lib/` so Vercel's Node.js ESM (`api/tsconfig.json`, `NodeNext`) compiles and
 * bundles it natively alongside `api/_lib/catalogCore.ts` with zero cross-root imports.
 * Re-exported to the React SPA via `src/utils/seoAeoContent.ts`.
 *
 * IMPORTANT: Zero browser-only (DOM/window) and zero React imports.
 */

export const SITE_CANONICAL_ORIGIN = 'https://dulzara.vercel.app';
export const SITE_DEFAULT_OG_IMAGE = `${SITE_CANONICAL_ORIGIN}/assets/aistudio/dulzara_hero_current.webp`;
export const SITE_LOGO_URL = `${SITE_CANONICAL_ORIGIN}/favicon-512x512.png`;

export const DEFAULT_STORE_WHATSAPP = '573122568522';
export const DEFAULT_STORE_INSTAGRAM = 'dulzara_bq';
export const DEFAULT_STORE_EMAIL = 'contacto@dulzara.com';

export interface SeoStoreSettingsLike {
  brandName?: string;
  whatsappNumber?: string;
  instagramHandle?: string;
  tiktokHandle?: string;
  contactEmail?: string;
  cityOrigin?: string;
  freeShippingThreshold?: number;
  barranquillaShippingCost?: number;
  soledadShippingCost?: number;
  standardShippingCost?: number;
}

export interface SeoProductLike {
  id: string;
  slug?: string;
  name: string;
  category: string;
  subcategory?: string;
  price: number;
  originalPrice?: number;
  description?: string;
  shortDescription?: string;
  imageUrl?: string;
  isFeatured?: boolean;
  isRecognizedBrand?: boolean;
  brandId?: string;
  benefits?: string[];
  shades?: Array<{ name?: string; finish?: string; stock?: number }>;
  shadeNames?: string[];
  createdAt?: string;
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

export type SemanticHubSlug =
  | 'maquillaje-barranquilla'
  | 'maquillaje-clima-calido'
  | 'maquillaje-viral-colombia';

export interface SemanticHubEditorialTip {
  title: string;
  detail: string;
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
  editorialTips: SemanticHubEditorialTip[];
  keywords: string[];
  priorityCategories: string[];
  emptyFallbackNote: string;
}

export const SEMANTIC_HUBS: Record<SemanticHubSlug, SemanticHubDefinition> = {
  'maquillaje-barranquilla': {
    slug: 'maquillaje-barranquilla',
    path: '/maquillaje-barranquilla',
    navLabel: 'Maquillaje en Barranquilla',
    kicker: 'Cobertura Local · Atlántico',
    h1: 'Maquillaje Original en Barranquilla y Soledad',
    seoTitle: 'Maquillaje Original en Barranquilla | Dulzara Store',
    seoDescription:
      'Compra maquillaje original y skincare en Barranquilla y Soledad. Domicilios rápidos, asesoría de tonos por WhatsApp y marcas verificadas en Dulzara.',
    intro:
      'En Dulzara Store reunimos maquillaje original, skincare y accesorios de belleza con entrega directa en Barranquilla y Soledad, atención personalizada por WhatsApp para elegir tus tonos y cobertura en expansión hacia Puerto Colombia y el Atlántico.',
    editorialTips: [
      {
        title: 'Entrega local directa sin intermediarios',
        detail:
          'Despachamos en Barranquilla y Soledad con tarifa clara en pesos colombianos y empaque protegido para cuidar polvos, paletas y envases de vidrio.',
      },
      {
        title: 'Asesoría real de tonos por WhatsApp',
        detail:
          'Si dudas entre subtonos cálidos, neutros o fríos, te ayudamos a comparar referencias en stock antes de confirmar tu pedido.',
      },
      {
        title: 'Marcas originales verificadas',
        detail:
          'Trabajamos con líneas reconocidas de belleza en Colombia seleccionadas por su pigmentación, acabado y seguridad en piel.',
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
      'Selección destacada disponible hoy en el catálogo en vivo de Dulzara Barranquilla.',
  },
  'maquillaje-clima-calido': {
    slug: 'maquillaje-clima-calido',
    path: '/maquillaje-clima-calido',
    navLabel: 'Maquillaje para Clima Cálido',
    kicker: 'Guía Caribe · Larga Duración',
    h1: 'Maquillaje para Clima Cálido y Húmedo en Colombia',
    seoTitle: 'Maquillaje para Clima Cálido y Húmedo | Dulzara',
    seoDescription:
      'Descubre polvos, fijadores, bases, tintas y pestañinas ideales para el calor y la humedad de Barranquilla y el Caribe colombiano en Dulzara Store.',
    intro:
      'El calor y la humedad de Barranquilla y la costa Caribe exigen fórmulas ligeras, control de brillo inteligente y buena fijación. Aquí agrupamos las referencias del catálogo de Dulzara que mejor rinden durante jornadas largas bajo clima cálido.',
    editorialTips: [
      {
        title: 'Prepara la piel con hidratación ligera',
        detail:
          'Prioriza sérums y geles de rápida absorción antes del maquillaje para equilibrar el sebo sin saturar los poros.',
      },
      {
        title: 'Sella en capas finas y controla el brillo',
        detail:
          'Combina bases o correctores de textura modulable con polvos sueltos o compactos en zona T y un buen fijador.',
      },
      {
        title: 'Ojos y labios a prueba de jornadas largas',
        detail:
          'Las tintas de labios, delineadores de alta adherencia y pestañinas de larga duración evitan transferencias con la humedad.',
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
      'Complementamos esta selección con fórmulas versátiles de alto rendimiento disponibles hoy en Dulzara.',
  },
  'maquillaje-viral-colombia': {
    slug: 'maquillaje-viral-colombia',
    path: '/maquillaje-viral-colombia',
    navLabel: 'Maquillaje Viral Colombia',
    kicker: 'Tendencias & Favoritos',
    h1: 'Maquillaje Viral y Favoritos en Colombia',
    seoTitle: 'Maquillaje Viral y Tendencias Colombia | Dulzara',
    seoDescription:
      'Encuentra el maquillaje viral y los favoritos más pedidos en Colombia: gloss, rubores, tintas, skincare y marcas tendencia disponibles en Dulzara.',
    intro:
      'Reunimos los favoritos más buscados y las referencias tendencia en redes que sí tenemos disponibles en inventario real en Dulzara Store. Explora acabados luminosos, tintas virales, rubores pigmentados y esenciales de skincare listos para pedir.',
    editorialTips: [
      {
        title: 'Tendencias disponibles en stock real',
        detail:
          'Cada producto mostrado aquí forma parte de nuestro catálogo activo con precios actualizados en pesos colombianos (COP).',
      },
      {
        title: 'Acabados virales para cada estilo',
        detail:
          'Desde labios efecto espejo y tintas construibles hasta rubores cremosos y mascarillas coreanas tendencia.',
      },
      {
        title: 'Compra segura sin esperas largas',
        detail:
          'Arma tu bolsa online y coordina tu entrega directa en Barranquilla y Soledad por WhatsApp en pocos minutos.',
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
      'Mostramos los favoritos destacados y las novedades más recientes disponibles hoy en Dulzara.',
  },
};

export const SEMANTIC_HUB_LIST: SemanticHubDefinition[] = [
  SEMANTIC_HUBS['maquillaje-barranquilla'],
  SEMANTIC_HUBS['maquillaje-clima-calido'],
  SEMANTIC_HUBS['maquillaje-viral-colombia'],
];

export function isSemanticHubSlug(value: string): value is SemanticHubSlug {
  return (
    value === 'maquillaje-barranquilla' ||
    value === 'maquillaje-clima-calido' ||
    value === 'maquillaje-viral-colombia'
  );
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
      score += hubSlug === 'maquillaje-viral-colombia' || hubSlug === 'maquillaje-barranquilla' ? 6 : 2;
    }
    if (product.originalPrice && product.originalPrice > product.price) {
      score += hubSlug === 'maquillaje-viral-colombia' ? 4 : 1;
    }
    if (product.isRecognizedBrand) {
      score += 2;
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

    if (hubSlug === 'maquillaje-barranquilla') {
      score += product.imageUrl ? 2 : 0;
    }

    return { product, score, keywordHits, index };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.keywordHits !== a.keywordHits) return b.keywordHits - a.keywordHits;
    return a.index - b.index;
  });

  if (hubSlug === 'maquillaje-barranquilla') {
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
  const freeThreshold = Number(settings?.freeShippingThreshold);

  const parts: string[] = [];
  if (Number.isFinite(bqCost) && bqCost > 0 && Number.isFinite(solCost) && solCost > 0) {
    parts.push(
      `El domicilio en Barranquilla tiene un costo de ${formatCopCompact(bqCost)} COP y en Soledad de ${formatCopCompact(solCost)} COP`
    );
  } else {
    parts.push('Realizamos domicilios locales en Barranquilla y Soledad');
  }

  if (Number.isFinite(freeThreshold) && freeThreshold > 0) {
    parts.push(
      `con envío gratis en pedidos desde ${formatCopCompact(freeThreshold)} COP`
    );
  }

  return `${parts.join(', ')}. También atendemos consultas para Puerto Colombia, Atlántico y Colombia por WhatsApp.`;
}

/**
 * AEO Answer-First FAQs for Homepage (/)
 * Concise 40–60 word answers grounded 100% in real catalog & store settings.
 */
export function buildHomeFaqs(ctx: {
  settings?: SeoStoreSettingsLike | null;
  productCount: number;
  brands: SeoBrandLike[];
  categories: string[];
}): AeoFaqItem[] {
  const brandNames = ctx.brands.slice(0, 5).map((b) => b.name);
  const brandsSnippet =
    brandNames.length > 0
      ? `como ${brandNames.join(', ')}`
      : 'de belleza y cuidado personal verificadas';
  const catSnippet =
    ctx.categories.length > 0
      ? ctx.categories.slice(0, 5).join(', ')
      : 'Rostro, Labios, Ojos y Cejas, Skincare y Accesorios';
  const shippingSummary = buildShippingSummaryText(ctx.settings);
  const countPhrase =
    ctx.productCount > 0 ? `más de ${Math.floor(ctx.productCount / 10) * 10} referencias disponibles` : 'un catálogo actualizado';

  return [
    {
      question: '¿Dónde comprar maquillaje original en Barranquilla con entrega rápida?',
      answer: `Dulzara Store es una tienda online de maquillaje original y skincare en Barranquilla con ${countPhrase} en ${catSnippet}. ${shippingSummary}`,
    },
    {
      question: '¿Cuánto cuesta el domicilio en Barranquilla y Soledad en Dulzara?',
      answer: `${shippingSummary} Al armar tu bolsa en la tienda verás el valor exacto del envío antes de confirmar tu pedido por WhatsApp.`,
    },
    {
      question: '¿Qué marcas de maquillaje y skincare originales maneja Dulzara Store?',
      answer: `En Dulzara Store encuentras marcas reconocidas ${brandsSnippet}, todas 100% originales y seleccionadas para el clima del Caribe colombiano. Puedes explorar cada marca y sus tonos disponibles en la sección de Marcas.`,
    },
    {
      question: '¿Cómo hacer un pedido o recibir asesoría de tonos en Dulzara?',
      answer:
        'Agrega tus productos y tonos favoritos a la bolsa desde la tienda, completa tus datos de entrega y envía el resumen directo a nuestro WhatsApp oficial. Si necesitas ayuda eligiendo tu tono ideal, te asesoramos personalmente antes de despachar.',
    },
  ];
}

/**
 * AEO Answer-First FAQs for each of the 3 Semantic Hubs
 */
export function buildHubFaqs(
  hubSlug: SemanticHubSlug,
  ctx: {
    settings?: SeoStoreSettingsLike | null;
    matchedProducts: SeoProductLike[];
    brands: SeoBrandLike[];
  }
): AeoFaqItem[] {
  const shippingSummary = buildShippingSummaryText(ctx.settings);
  const brandNames = ctx.brands.slice(0, 5).map((b) => b.name).join(', ');
  const count = ctx.matchedProducts.length;
  const minPrice =
    count > 0 ? Math.min(...ctx.matchedProducts.map((p) => Number(p.price) || 0).filter((n) => n > 0)) : 0;
  const priceLine =
    minPrice > 0 ? `con opciones desde ${formatCopCompact(minPrice)} COP` : 'con precios en pesos colombianos (COP)';

  if (hubSlug === 'maquillaje-barranquilla') {
    return [
      {
        question: '¿Dulzara hace domicilios directos en Barranquilla y Soledad?',
        answer: `Sí. ${shippingSummary} Cada pedido se prepara en empaque protegido para que tus polvos, bases y paletas lleguen intactos a tu dirección.`,
      },
      {
        question: '¿Los productos de maquillaje de Dulzara Barranquilla son originales?',
        answer: `Todos los productos publicados en Dulzara Store son 100% originales${brandNames ? `, incluyendo líneas como ${brandNames}` : ''}. Publicamos únicamente referencias disponibles en inventario con precios actualizados en COP.`,
      },
      {
        question: '¿Puedo pedir asesoría para elegir mi tono antes de comprar en Barranquilla?',
        answer:
          'Sí. En cada ficha de producto y en la tienda tienes acceso directo a nuestro WhatsApp oficial para confirmar subtonos, acabados y recomendaciones según tu tipo de piel antes de finalizar tu compra.',
      },
    ];
  }

  if (hubSlug === 'maquillaje-clima-calido') {
    return [
      {
        question: '¿Qué maquillaje resiste mejor el calor y la humedad de Barranquilla?',
        answer: `Para el clima cálido y húmedo del Caribe colombiano funcionan mejor los polvos selladores, primers ligeros, bases modulables, fijadores y tintas de labios de alta adherencia. En Dulzara tenemos ${count} referencias seleccionadas ${priceLine}.`,
      },
      {
        question: '¿Cómo evitar que el maquillaje se derrita o saque brillo en clima cálido?',
        answer:
          'Prepara tu rostro con hidratación ligera en gel o sérum, aplica capas finas de base o corrector, sella la zona T con polvo translúcido o compacto y finaliza con spray fijador para prolongar el acabado mate o natural.',
      },
      {
        question: '¿Cómo comprar maquillaje para clima cálido con envío en Barranquilla y Atlántico?',
        answer: `Selecciona tus productos de esta colección, agrégalos a la bolsa y confirma por WhatsApp. ${shippingSummary}`,
      },
    ];
  }

  return [
    {
      question: '¿Qué maquillaje viral está disponible hoy en Colombia en Dulzara?',
      answer: `En esta selección reunimos ${count} productos virales y favoritos en stock real ${priceLine}, incluyendo gloss, tintas de labios, rubores, cuidado facial y esenciales de marcas como ${brandNames || 'nuestro catálogo multimarca'}.`,
    },
    {
      question: '¿Los productos virales mostrados tienen disponibilidad inmediata?',
      answer:
        'Sí. Dulzara Store filtra automáticamente las referencias agotadas para mostrarte únicamente productos y tonos disponibles en el catálogo activo, con precio visible en pesos colombianos (COP).',
    },
    {
      question: '¿Cómo comprar maquillaje viral en Barranquilla, Soledad y Colombia?',
      answer: `Solo debes elegir tus tonos en la tienda online, añadirlos a la bolsa y confirmar tu orden por WhatsApp. ${shippingSummary}`,
    },
  ];
}

/**
 * AEO Answer-First FAQs for Category & Subcategory pages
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
  const count = ctx.products.length;
  const prices = ctx.products.map((p) => Number(p.price) || 0).filter((n) => n > 0);
  const minP = prices.length > 0 ? Math.min(...prices) : 0;
  const maxP = prices.length > 0 ? Math.max(...prices) : 0;
  const shippingSummary = buildShippingSummaryText(ctx.settings);

  const priceRangeText =
    minP > 0 && maxP > 0
      ? minP === maxP
        ? `Actualmente contamos con ${count} ${count === 1 ? 'opción disponible' : 'opciones disponibles'} alrededor de ${formatCopCompact(minP)} COP.`
        : `Actualmente contamos con ${count} referencias disponibles entre ${formatCopCompact(minP)} COP y ${formatCopCompact(maxP)} COP.`
      : 'Todos los precios están publicados en pesos colombianos (COP) y actualizados con nuestro inventario vivo.';

  return [
    {
      question: `¿Qué productos de ${label} encuentras disponibles en Dulzara?`,
      answer: `En nuestra sección de ${label} reunimos fórmulas originales seleccionadas por su calidad y acabado. ${priceRangeText}`,
    },
    {
      question: `¿Cómo comprar ${label} con domicilio en Barranquilla y Soledad?`,
      answer: `Elige tus referencias y tonos favoritos en esta categoría, agrégalos a la bolsa y confirma el pedido por WhatsApp. ${shippingSummary}`,
    },
    {
      question: `¿Puedo recibir asesoría para elegir productos de ${ctx.categoryName}?`,
      answer: `Sí. Nuestro equipo te asesora por WhatsApp para escoger tonos, texturas y productos de ${ctx.categoryName} ideales para tu tipo de piel y el clima cálido de Barranquilla.`,
    },
  ];
}

/**
 * AEO Answer-First FAQs for Brand Detail pages (/marcas/:slug)
 */
export function buildBrandFaqs(ctx: {
  brand: SeoBrandLike;
  products: SeoProductLike[];
  settings?: SeoStoreSettingsLike | null;
}): AeoFaqItem[] {
  const count = ctx.products.length;
  const categories = Array.from(new Set(ctx.products.map((p) => p.category).filter(Boolean)));
  const prices = ctx.products.map((p) => Number(p.price) || 0).filter((n) => n > 0);
  const minP = prices.length > 0 ? Math.min(...prices) : 0;
  const shippingSummary = buildShippingSummaryText(ctx.settings);

  const catsLine =
    categories.length > 0 ? `en categorías como ${categories.join(', ')}` : 'en nuestro catálogo multimarca';
  const priceLine =
    minP > 0 ? `con precios desde ${formatCopCompact(minP)} COP` : 'con precios en pesos colombianos (COP)';

  return [
    {
      question: `¿Dónde comprar ${ctx.brand.name} original en Barranquilla y Colombia?`,
      answer: `En Dulzara Store puedes comprar productos 100% originales de ${ctx.brand.name} con entrega rápida en Barranquilla y Soledad. Actualmente tenemos ${count} ${count === 1 ? 'referencia disponible' : 'referencias disponibles'} ${catsLine} ${priceLine}.`,
    },
    {
      question: `¿Cuánto cuesta el domicilio para pedidos de ${ctx.brand.name} en Dulzara?`,
      answer: `${shippingSummary} Puedes combinar productos de ${ctx.brand.name} con cualquier otra marca de la tienda en un solo pedido.`,
    },
    {
      question: `¿Cómo elegir el tono ideal de ${ctx.brand.name} antes de comprar?`,
      answer: `En cada ficha de ${ctx.brand.name} puedes ver las variantes disponibles y escribirnos directo por WhatsApp para recibir recomendación personalizada según tu subtono y acabado favorito.`,
    },
  ];
}

/**
 * Builds an interconnected Schema.org Organization + OnlineStore + HealthAndBeautyBusiness entity.
 * Strictly grounded in real configured settings (zero invented ratings or unconfigured policies).
 */
export function buildStoreOrganizationNode(ctx: {
  settings?: SeoStoreSettingsLike | null;
  brands?: SeoBrandLike[];
  categories?: string[];
  origin?: string;
}): Record<string, unknown> {
  const origin = ctx.origin || SITE_CANONICAL_ORIGIN;
  const insta = normalizeInstagramHandle(ctx.settings?.instagramHandle);
  const tiktok = normalizeTiktokHandle(ctx.settings?.tiktokHandle);
  const phoneE164 = formatE164Phone(ctx.settings?.whatsappNumber);
  const waDigits = normalizeWhatsappDigits(ctx.settings?.whatsappNumber);
  const email = (ctx.settings?.contactEmail || DEFAULT_STORE_EMAIL).trim();

  const sameAs = [`https://www.instagram.com/${insta}`];
  if (tiktok) {
    sameAs.push(`https://www.tiktok.com/@${tiktok}`);
  }

  const knowsAbout = Array.from(
    new Set([
      'Maquillaje original en Colombia',
      'Maquillaje para clima cálido y húmedo',
      'Skincare y cuidado facial',
      'Belleza en Barranquilla',
      ...(ctx.categories || []).slice(0, 8),
      ...(ctx.brands || []).slice(0, 12).map((b) => b.name),
    ])
  );

  return {
    '@type': ['Organization', 'OnlineStore', 'HealthAndBeautyBusiness'],
    '@id': `${origin}/#store`,
    name: 'Dulzara Store',
    alternateName: 'Dulzara',
    url: `${origin}/`,
    logo: {
      '@type': 'ImageObject',
      '@id': `${origin}/#logo`,
      url: SITE_LOGO_URL,
      width: 512,
      height: 512,
    },
    image: SITE_DEFAULT_OG_IMAGE,
    description:
      'Tienda online multimarca de maquillaje original, skincare y cuidado personal en Barranquilla, Soledad y Colombia. Asesoría de tonos por WhatsApp y entregas rápidas.',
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
        url: `https://wa.me/${waDigits}`,
        availableLanguage: ['Spanish'],
        areaServed: 'CO',
      },
    ],
    sameAs,
    knowsAbout,
  };
}

export function buildWebSiteNode(origin = SITE_CANONICAL_ORIGIN): Record<string, unknown> {
  return {
    '@type': 'WebSite',
    '@id': `${origin}/#website`,
    url: `${origin}/`,
    name: 'Dulzara Store',
    inLanguage: 'es-CO',
    publisher: { '@id': `${origin}/#store` },
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${origin}/catalogo?q={search_term_string}`,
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
  const freeThreshold = Number(settings?.freeShippingThreshold);
  if (!Number.isFinite(bqCost) || bqCost < 0) {
    return undefined;
  }
  const qualifiesFree =
    Number.isFinite(freeThreshold) && freeThreshold > 0 && productPrice >= freeThreshold;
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
      addressRegion: 'ATL',
    },
  };
}

export function buildFaqPageNode(
  canonicalUrl: string,
  faqs: AeoFaqItem[]
): Record<string, unknown> | null {
  if (!Array.isArray(faqs) || faqs.length === 0) return null;
  return {
    '@type': 'FAQPage',
    '@id': `${canonicalUrl}#faq`,
    url: canonicalUrl,
    inLanguage: 'es-CO',
    isPartOf: { '@id': `${canonicalUrl}#webpage` },
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };
}
