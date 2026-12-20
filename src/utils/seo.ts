import {
  Product,
  Brand,
  CategoryItem,
  StoreSettings,
  OFFICIAL_CATEGORIES,
} from '../types/store';
import { isCatalogProductAvailable, getCommercialAvailability } from './availability';
import {
  SITE_CANONICAL_ORIGIN,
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
  type SemanticHubSlug,
  type AeoFaqItem,
} from './seoAeoContent';

export {
  SEMANTIC_HUBS,
  SEMANTIC_HUB_LIST,
  isSemanticHubSlug,
  selectProductsForSemanticHub,
  buildHomeFaqs,
  buildHubFaqs,
  buildCategoryFaqs,
  buildBrandFaqs,
  type SemanticHubSlug,
  type AeoFaqItem,
};

export const CANONICAL_ORIGIN = SITE_CANONICAL_ORIGIN;
const DEFAULT_INDEX_ROBOTS =
  'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

export const HOME_SEO = {
  title: 'Dulzara Store | Maquillaje Original en Barranquilla',
  description:
    'Compra maquillaje original y skincare en Barranquilla y Soledad. Domicilios rápidos, asesoría de tonos por WhatsApp y marcas top en Dulzara Store.',
};

export const CATALOG_SEO = {
  title: 'Catálogo de Maquillaje Original | Dulzara Barranquilla',
  description:
    'Explora el catálogo completo de maquillaje original, skincare y accesorios en Dulzara Store con domicilios rápidos en Barranquilla y Soledad.',
};

export const CATEGORIES_INDEX_SEO = {
  title: 'Categorías de Maquillaje y Skincare | Dulzara Store',
  description:
    'Navega por categorías de rostro, labios, ojos y cejas, skincare y accesorios originales disponibles en Dulzara Store Barranquilla y Colombia.',
};

export const BRANDS_INDEX_SEO = {
  title: 'Marcas de Maquillaje Original | Dulzara Barranquilla',
  description:
    'Explora marcas originales de maquillaje y cuidado facial en Dulzara Store. Domicilios rápidos en Barranquilla y Soledad y pedido por WhatsApp.',
};

export interface CategorySeoMeta {
  category: string;
  slug: string;
  title: string;
  description: string;
  subtitle: string;
}

export const CATEGORY_SEO_MAP: Record<string, CategorySeoMeta> = {
  Rostro: {
    category: 'Rostro',
    slug: 'rostro',
    title: 'Maquillaje para Rostro en Barranquilla | Dulzara Store',
    description:
      'Compra bases, correctores, polvos, rubores e iluminadores originales en Dulzara Store con domicilios rápidos en Barranquilla y Soledad.',
    subtitle:
      'Bases, correctores, rubores, iluminadores y polvos compactos para realzar la luminosidad de tu piel.',
  },
  'Ojos y Cejas': {
    category: 'Ojos y Cejas',
    slug: 'ojos-y-cejas',
    title: 'Maquillaje para Ojos y Cejas | Dulzara Barranquilla',
    description:
      'Encuentra pestañinas, delineadores de larga duración y geles de cejas originales en Dulzara Store con entrega rápida en Barranquilla y Soledad.',
    subtitle:
      'Pestañinas de larga duración, delineadores precisos y fijación duradera para miradas expresivas.',
  },
  Labios: {
    category: 'Labios',
    slug: 'labios',
    title: 'Tintas de Labios, Labiales y Gloss | Dulzara Store',
    description:
      'Descubre tintas de labios, labiales, delineadores y gloss hidratantes originales en Dulzara Store con domicilios en Barranquilla y Soledad.',
    subtitle:
      'Tintas, delineadores de larga duración, bálsamos y brillo espejo para unos labios radiantes.',
  },
  'Skincare y Cuidado': {
    category: 'Skincare y Cuidado',
    slug: 'skincare-y-cuidado',
    title: 'Skincare y Cuidado Facial en Barranquilla | Dulzara',
    description:
      'Cuida tu piel con sérums, mascarillas, hidratantes y cuidado facial original en Dulzara Store con envíos rápidos en Barranquilla y Soledad.',
    subtitle:
      'Rutinas de hidratación y cuidado diario para mantener tu piel suave, fresca y luminosa.',
  },
  'Kits y Accesorios': {
    category: 'Kits y Accesorios',
    slug: 'kits-y-accesorios',
    title: 'Kits de Maquillaje y Accesorios | Dulzara Barranquilla',
    description:
      'Complementa tu rutina con brochas, esponjas, kits de maquillaje y accesorios originales en Dulzara Store con entrega en Barranquilla y Soledad.',
    subtitle:
      'Kits prácticos y herramientas de belleza para aplicar tu maquillaje con acabado profesional.',
  },
};

export type StoreView =
  | 'home'
  | 'catalog'
  | 'categories'
  | 'category-detail'
  | 'brands'
  | 'brand-detail'
  | 'product-detail'
  | 'semantic-hub';

export interface ParsedStoreRoute {
  view: StoreView;
  product: Product | null;
  productSlug: string | null;
  category: string | null;
  categorySlug: string | null;
  subcategory: string | null;
  subcategorySlug: string | null;
  brand: Brand | null;
  brandSlug: string | null;
  hubSlug: SemanticHubSlug | null;
  searchParam: string | null;
  shouldRedirectTo: string | null;
}

export function toSlug(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export function getProductSlug(product: Product): string {
  if (product.slug && product.slug.trim().length > 0) {
    return toSlug(product.slug);
  }
  return toSlug(product.name) || product.id;
}

export function getBrandSlug(brand: Brand): string {
  if (brand.slug && brand.slug.trim().length > 0) {
    return toSlug(brand.slug);
  }
  return toSlug(brand.name) || brand.id;
}

export function getCategorySlug(
  category: string,
  categories: CategoryItem[] = []
): string {
  const matched = categories.find(
    (c) => c.name.toLowerCase() === String(category || '').toLowerCase()
  );
  if (matched?.slug) return toSlug(matched.slug);
  return CATEGORY_SEO_MAP[category]?.slug || toSlug(category);
}

export function getSubcategorySlug(
  subcategory: string,
  categoryName?: string | null,
  categories: CategoryItem[] = []
): string {
  if (categoryName) {
    const matchedCat = categories.find(
      (c) => c.name.toLowerCase() === categoryName.toLowerCase()
    );
    const matchedSub = matchedCat?.subcategories.find(
      (s) => s.name.toLowerCase() === subcategory.toLowerCase()
    );
    if (matchedSub?.slug) return toSlug(matchedSub.slug);
  }
  return toSlug(subcategory);
}

export function findCategoryBySlug(
  slug: string,
  categories: CategoryItem[] = [],
  products: Product[] = []
): string | null {
  const clean = toSlug(slug);
  if (!clean) return null;
  for (const cat of categories) {
    if (toSlug(cat.slug || cat.name) === clean || toSlug(cat.name) === clean) {
      return cat.name;
    }
  }
  for (const cat of OFFICIAL_CATEGORIES) {
    if (getCategorySlug(cat) === clean) {
      return cat;
    }
  }
  for (const prod of products) {
    if (prod.category && toSlug(prod.category) === clean) {
      return prod.category;
    }
  }
  return null;
}

export function findSubcategoryBySlug(
  subSlug: string,
  categoryName: string | null,
  categories: CategoryItem[] = [],
  products: Product[] = []
): string | null {
  const clean = toSlug(subSlug);
  if (!clean) return null;

  if (categoryName) {
    const matchedCat = categories.find(
      (c) => c.name.toLowerCase() === categoryName.toLowerCase()
    );
    if (matchedCat) {
      const matchedSub = matchedCat.subcategories.find(
        (s) => toSlug(s.slug || s.name) === clean || toSlug(s.name) === clean
      );
      if (matchedSub) return matchedSub.name;
    }
    const matchedProduct = products.find(
      (p) =>
        p.category.toLowerCase() === categoryName.toLowerCase() &&
        p.subcategory &&
        toSlug(p.subcategory) === clean
    );
    if (matchedProduct?.subcategory) return matchedProduct.subcategory;
  }

  return null;
}

export function findProductBySlug(slug: string, products: Product[]): Product | null {
  const clean = toSlug(slug);
  if (!clean) return null;
  return (
    products.find(
      (p) =>
        getProductSlug(p) === clean ||
        toSlug(p.name) === clean ||
        p.id.toLowerCase() === clean
    ) || null
  );
}

export function findBrandBySlug(slug: string, brands: Brand[]): Brand | null {
  const clean = toSlug(slug);
  if (!clean) return null;
  return (
    brands.find(
      (b) =>
        getBrandSlug(b) === clean ||
        toSlug(b.name) === clean ||
        b.id.toLowerCase() === clean
    ) || null
  );
}

function emptyRoute(overrides: Partial<ParsedStoreRoute>): ParsedStoreRoute {
  return {
    view: 'home',
    product: null,
    productSlug: null,
    category: null,
    categorySlug: null,
    subcategory: null,
    subcategorySlug: null,
    brand: null,
    brandSlug: null,
    hubSlug: null,
    searchParam: null,
    shouldRedirectTo: null,
    ...overrides,
  };
}

export function parseStorePath(
  pathname: string,
  products: Product[],
  search: string = typeof window !== 'undefined' ? window.location.search : '',
  brands: Brand[] = [],
  categories: CategoryItem[] = []
): ParsedStoreRoute {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const parts = cleanPath.split('/').filter(Boolean);

  let qParam: string | null = null;
  if (search) {
    try {
      const params = new URLSearchParams(search);
      const q = params.get('q');
      if (q && q.trim()) qParam = q.trim();
    } catch {
      // Ignored
    }
  }

  // Semantic Hubs: /maquillaje-barranquilla, /maquillaje-clima-calido, /maquillaje-viral-colombia
  if (parts.length === 1 && isSemanticHubSlug(parts[0])) {
    return emptyRoute({
      view: 'semantic-hub',
      hubSlug: parts[0],
    });
  }

  // /catalogo
  if (parts.length === 1 && parts[0] === 'catalogo') {
    return emptyRoute({
      view: 'catalog',
      searchParam: qParam,
    });
  }

  // /categorias or legacy /categoria (no slug)
  if (parts.length === 1 && (parts[0] === 'categorias' || parts[0] === 'categoria')) {
    return emptyRoute({
      view: 'categories',
      shouldRedirectTo: parts[0] === 'categoria' ? '/categorias' : null,
    });
  }

  // /categorias/:slug or /categorias/:slug/:subSlug (and legacy /categoria/...)
  if (parts.length >= 2 && (parts[0] === 'categorias' || parts[0] === 'categoria')) {
    const rawCatSlug = decodeURIComponent(parts[1]);
    const cleanCatSlug = toSlug(rawCatSlug);
    const matchedCategory = findCategoryBySlug(cleanCatSlug, categories, products);
    const canonicalCatSlug = matchedCategory
      ? getCategorySlug(matchedCategory, categories)
      : cleanCatSlug;

    let matchedSubcategory: string | null = null;
    let canonicalSubSlug: string | null = null;
    if (parts.length >= 3) {
      const rawSubSlug = decodeURIComponent(parts[2]);
      const cleanSubSlug = toSlug(rawSubSlug);
      matchedSubcategory = findSubcategoryBySlug(
        cleanSubSlug,
        matchedCategory,
        categories,
        products
      );
      canonicalSubSlug = matchedSubcategory
        ? getSubcategorySlug(matchedSubcategory, matchedCategory, categories)
        : cleanSubSlug;
    }

    const canonicalTarget = canonicalSubSlug
      ? `/categorias/${canonicalCatSlug}/${canonicalSubSlug}`
      : `/categorias/${canonicalCatSlug}`;

    return emptyRoute({
      view: 'category-detail',
      category: matchedCategory,
      categorySlug: canonicalCatSlug || cleanCatSlug,
      subcategory: matchedSubcategory,
      subcategorySlug: canonicalSubSlug,
      searchParam: qParam,
      shouldRedirectTo: parts[0] === 'categoria' ? canonicalTarget : null,
    });
  }

  // /marcas or legacy /marca
  if (parts.length === 1 && (parts[0] === 'marcas' || parts[0] === 'marca')) {
    return emptyRoute({
      view: 'brands',
      shouldRedirectTo: parts[0] === 'marca' ? '/marcas' : null,
    });
  }

  // /marcas/:slug or legacy /marca/:slug
  if (parts.length >= 2 && (parts[0] === 'marcas' || parts[0] === 'marca')) {
    const rawSlug = decodeURIComponent(parts[1]);
    const cleanSlug = toSlug(rawSlug);
    const matchedBrand = findBrandBySlug(cleanSlug, brands);
    const canonicalSlug = matchedBrand ? getBrandSlug(matchedBrand) : cleanSlug || rawSlug;
    return emptyRoute({
      view: 'brand-detail',
      brand: matchedBrand,
      brandSlug: canonicalSlug,
      shouldRedirectTo: parts[0] === 'marca' ? `/marcas/${canonicalSlug}` : null,
    });
  }

  // /productos/:slug or legacy /producto/:slug
  if (parts.length >= 2 && (parts[0] === 'productos' || parts[0] === 'producto')) {
    const rawSlug = decodeURIComponent(parts[1]);
    const cleanSlug = toSlug(rawSlug);
    const matchedProduct = findProductBySlug(cleanSlug, products);
    const canonicalSlug = matchedProduct
      ? getProductSlug(matchedProduct)
      : cleanSlug || rawSlug;
    return emptyRoute({
      view: 'product-detail',
      product: matchedProduct,
      productSlug: canonicalSlug,
      category: matchedProduct ? matchedProduct.category : null,
      subcategory: matchedProduct?.subcategory || null,
      shouldRedirectTo: parts[0] === 'producto' ? `/productos/${canonicalSlug}` : null,
    });
  }

  // Legacy query-parameter deep links (?marca=..., ?producto=..., ?categoria=..., ?q=...)
  if (search) {
    try {
      const params = new URLSearchParams(search);
      const brandParam = params.get('marca') || params.get('brand');
      if (brandParam) {
        const cleanSlug = toSlug(brandParam);
        const matchedBrand = findBrandBySlug(cleanSlug, brands);
        const canonicalSlug = matchedBrand ? getBrandSlug(matchedBrand) : cleanSlug;
        return emptyRoute({
          view: 'brand-detail',
          brand: matchedBrand,
          brandSlug: canonicalSlug,
          shouldRedirectTo: `/marcas/${canonicalSlug}`,
        });
      }
      const prodParam = params.get('producto') || params.get('product');
      if (prodParam) {
        const cleanSlug = toSlug(prodParam);
        const matchedProduct = findProductBySlug(cleanSlug, products);
        const canonicalSlug = matchedProduct ? getProductSlug(matchedProduct) : cleanSlug;
        return emptyRoute({
          view: 'product-detail',
          product: matchedProduct,
          productSlug: canonicalSlug,
          shouldRedirectTo: `/productos/${canonicalSlug}`,
        });
      }
      const catParam = params.get('categoria') || params.get('category');
      if (catParam) {
        const matchedCategory = findCategoryBySlug(catParam, categories, products);
        if (matchedCategory) {
          const catSlug = getCategorySlug(matchedCategory, categories);
          return emptyRoute({
            view: 'category-detail',
            category: matchedCategory,
            categorySlug: catSlug,
            shouldRedirectTo: `/categorias/${catSlug}`,
          });
        }
      }
      if (qParam) {
        return emptyRoute({
          view: 'catalog',
          searchParam: qParam,
        });
      }
    } catch {
      // Ignored
    }
  }

  return emptyRoute({ view: 'home' });
}

function setMetaTag(attrName: 'name' | 'property', attrValue: string, content: string) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(
    `meta[${attrName}="${attrValue}"]`
  ) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonicalUrl(url: string) {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', url);
}

function setAlternateHreflang(url: string) {
  if (typeof document === 'undefined') return;
  for (const lang of ['es-CO', 'x-default']) {
    let link = document.head.querySelector(
      `link[rel="alternate"][hreflang="${lang}"]`
    ) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('rel', 'alternate');
      link.setAttribute('hreflang', lang);
      document.head.appendChild(link);
    }
    link.setAttribute('href', url);
  }
}

function clampMetaDescription(raw: string, fallback: string): string {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!clean) return fallback;
  if (clean.length <= 155) return clean;
  return `${clean.slice(0, 152).trimEnd()}...`;
}

function getSchemaOfferAvailability(product: Product): string {
  const state = getCommercialAvailability(product);
  if (state === 'out_of_stock') return 'https://schema.org/OutOfStock';
  if (state === 'on_demand') return 'https://schema.org/BackOrder';
  return 'https://schema.org/InStock';
}

function buildProductSchemaObject(
  product: Product,
  brands: Brand[] = [],
  settings?: StoreSettings
) {
  const slug = getProductSlug(product);
  const productUrl = `${CANONICAL_ORIGIN}/productos/${slug}`;

  const images: string[] = [];
  if (product.imageUrl && /^https?:\/\//i.test(product.imageUrl)) {
    images.push(product.imageUrl);
  }
  if (Array.isArray(product.galleryImages)) {
    for (const extra of product.galleryImages) {
      if (extra && /^https?:\/\//i.test(extra) && !images.includes(extra)) {
        images.push(extra);
      }
    }
  }
  if (images.length === 0) {
    images.push(SITE_DEFAULT_OG_IMAGE);
  }

  const matchedBrand =
    product.isRecognizedBrand && product.brandId
      ? brands.find((b) => b.id === product.brandId)
      : undefined;

  const safePrice = Math.max(0, Math.round(Number(product.price) || 0));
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
    brand: matchedBrand
      ? {
          '@type': 'Brand',
          '@id': `${CANONICAL_ORIGIN}/marcas/${getBrandSlug(matchedBrand)}#brand`,
          name: matchedBrand.name,
          url: `${CANONICAL_ORIGIN}/marcas/${getBrandSlug(matchedBrand)}`,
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
      availability: getSchemaOfferAvailability(product),
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@id': `${CANONICAL_ORIGIN}/#store` },
      ...(shippingDetails ? { shippingDetails } : {}),
    },
  };
}

export function updatePageSEO(params: {
  selectedProduct: Product | null;
  activeCategory: string | null;
  activeSubcategory?: string | null;
  products: Product[];
  settings: StoreSettings;
  view?: StoreView;
  selectedBrand?: Brand | null;
  activeBrandSlug?: string | null;
  activeHubSlug?: SemanticHubSlug | null;
  brands?: Brand[];
  categories?: CategoryItem[];
  hasActiveFilters?: boolean;
  isAdminPanelActive?: boolean;
  isNotFound?: boolean;
}) {
  if (typeof document === 'undefined') return;
  const {
    selectedProduct,
    activeCategory,
    activeSubcategory = null,
    products,
    settings,
    view = 'home',
    selectedBrand = null,
    activeBrandSlug = null,
    activeHubSlug = null,
    brands = [],
    categories = [],
    hasActiveFilters = false,
    isAdminPanelActive = false,
    isNotFound = false,
  } = params;

  if (document.documentElement.lang !== 'es-CO') {
    document.documentElement.lang = 'es-CO';
  }

  let title = HOME_SEO.title;
  let description = HOME_SEO.description;
  let canonicalPath = '/';
  let ogImage = SITE_DEFAULT_OG_IMAGE;
  let robots = DEFAULT_INDEX_ROBOTS;

  if (isAdminPanelActive) {
    title = 'Panel Administrativo | Dulzara Store';
    description = 'Panel privado de gestión de tienda Dulzara Store.';
    canonicalPath = '/';
    robots = 'noindex, nofollow';
  } else if (view === 'semantic-hub' && activeHubSlug && SEMANTIC_HUBS[activeHubSlug]) {
    const hub = SEMANTIC_HUBS[activeHubSlug];
    canonicalPath = hub.path;
    title = hub.seoTitle;
    description = hub.seoDescription;
  } else if (selectedProduct) {
    const slug = getProductSlug(selectedProduct);
    canonicalPath = `/productos/${slug}`;
    const prodBrand =
      selectedProduct.isRecognizedBrand && selectedProduct.brandId
        ? brands.find((b) => b.id === selectedProduct.brandId)
        : undefined;
    const rawTitle = prodBrand
      ? `${selectedProduct.name} · ${prodBrand.name} | Dulzara`
      : `${selectedProduct.name} | Dulzara Barranquilla`;
    title = rawTitle.length > 62 ? `${selectedProduct.name} | Dulzara` : rawTitle;
    const rawDesc =
      selectedProduct.shortDescription && selectedProduct.description
        ? `${selectedProduct.shortDescription} ${selectedProduct.description}`
        : selectedProduct.description || selectedProduct.shortDescription || HOME_SEO.description;
    description = clampMetaDescription(rawDesc, HOME_SEO.description);
    if (selectedProduct.imageUrl && /^https?:\/\//i.test(selectedProduct.imageUrl)) {
      ogImage = selectedProduct.imageUrl;
    }
  } else if (view === 'product-detail' && isNotFound) {
    title = 'Producto no encontrado | Dulzara Store';
    description = CATALOG_SEO.description;
    canonicalPath = '/catalogo';
    robots = 'noindex, follow';
  } else if (view === 'brand-detail') {
    if (selectedBrand) {
      const brandSlug = getBrandSlug(selectedBrand);
      canonicalPath = `/marcas/${brandSlug}`;
      title = `${selectedBrand.name} Original en Barranquilla | Dulzara`;
      const rawBrandDesc = selectedBrand.description
        ? `${selectedBrand.description} Compra ${selectedBrand.name} original en Dulzara con domicilios rápidos en Barranquilla y Soledad.`
        : `Compra productos originales de ${selectedBrand.name} en Dulzara Store. Maquillaje y cuidado facial con domicilios en Barranquilla y Soledad.`;
      description = clampMetaDescription(rawBrandDesc, BRANDS_INDEX_SEO.description);
      if (selectedBrand.logoUrl && /^https?:\/\//i.test(selectedBrand.logoUrl)) {
        ogImage = selectedBrand.logoUrl;
      }
      const brandCount = products.filter(
        (p) => p.isRecognizedBrand && p.brandId === selectedBrand.id && isCatalogProductAvailable(p)
      ).length;
      if (brandCount === 0) {
        robots = 'noindex, follow';
      } else if (hasActiveFilters) {
        robots = 'noindex, nofollow';
      }
    } else {
      canonicalPath = activeBrandSlug ? `/marcas/${toSlug(activeBrandSlug)}` : '/marcas';
      title = isNotFound ? 'Marca no encontrada | Dulzara Store' : BRANDS_INDEX_SEO.title;
      description = BRANDS_INDEX_SEO.description;
      if (isNotFound) robots = 'noindex, follow';
    }
  } else if (view === 'brands') {
    canonicalPath = '/marcas';
    title = BRANDS_INDEX_SEO.title;
    description = BRANDS_INDEX_SEO.description;
  } else if (view === 'categories') {
    canonicalPath = '/categorias';
    title = CATEGORIES_INDEX_SEO.title;
    description = CATEGORIES_INDEX_SEO.description;
  } else if (view === 'category-detail' && activeCategory) {
    const catSlug = getCategorySlug(activeCategory, categories);
    const catMeta = CATEGORY_SEO_MAP[activeCategory];
    const dynCat = categories.find(
      (c) => c.name.toLowerCase() === activeCategory.toLowerCase()
    );
    if (dynCat?.imageUrl && /^https?:\/\//i.test(dynCat.imageUrl)) {
      ogImage = dynCat.imageUrl;
    }

    if (activeSubcategory) {
      const subSlug = getSubcategorySlug(activeSubcategory, activeCategory, categories);
      canonicalPath = `/categorias/${catSlug}/${subSlug}`;
      title = `${activeSubcategory} · ${activeCategory} | Dulzara Barranquilla`;
      description = clampMetaDescription(
        `Compra ${activeSubcategory.toLowerCase()} de ${activeCategory} originales en Dulzara Store con domicilios rápidos en Barranquilla y Soledad.`,
        CATALOG_SEO.description
      );
    } else {
      canonicalPath = `/categorias/${catSlug}`;
      title = catMeta
        ? catMeta.title
        : `${activeCategory} en Barranquilla | Dulzara Store`;
      description = clampMetaDescription(
        dynCat?.description ||
          catMeta?.description ||
          `Explora nuestra colección de ${activeCategory} original en Dulzara Store con domicilios en Barranquilla y Soledad.`,
        CATALOG_SEO.description
      );
    }

    if (isNotFound) {
      robots = 'noindex, follow';
    } else if (hasActiveFilters) {
      robots = 'noindex, nofollow';
    }
  } else if (view === 'catalog') {
    canonicalPath = '/catalogo';
    title = CATALOG_SEO.title;
    description = CATALOG_SEO.description;
    if (hasActiveFilters) {
      robots = 'noindex, nofollow';
    }
  } else {
    canonicalPath = '/';
    title = HOME_SEO.title;
    description = HOME_SEO.description;
    if (hasActiveFilters) {
      robots = 'noindex, nofollow';
    }
  }

  const canonicalUrl = `${CANONICAL_ORIGIN}${canonicalPath}`;

  document.title = title;
  setMetaTag('name', 'description', description);
  setMetaTag('name', 'robots', robots);
  setMetaTag('property', 'og:locale', 'es_CO');
  setMetaTag('property', 'og:type', selectedProduct ? 'product' : 'website');
  setMetaTag('property', 'og:title', title);
  setMetaTag('property', 'og:description', description);
  setMetaTag('property', 'og:url', canonicalUrl);
  setMetaTag('property', 'og:site_name', 'Dulzara Store');
  setMetaTag('property', 'og:image', ogImage);
  setMetaTag('name', 'application-name', 'Dulzara Store');
  setMetaTag('name', 'twitter:card', 'summary_large_image');
  setMetaTag('name', 'twitter:title', title);
  setMetaTag('name', 'twitter:description', description);
  setMetaTag('name', 'twitter:image', ogImage);
  setCanonicalUrl(canonicalUrl);
  setAlternateHreflang(canonicalUrl);

  // Build Interconnected Schema.org JSON-LD @graph
  const activeCategoryNames = Array.from(
    new Set(
      (categories.length > 0 ? categories.map((c) => c.name) : OFFICIAL_CATEGORIES).filter(Boolean)
    )
  );
  const storeGraphNode = buildStoreOrganizationNode({
    settings,
    brands,
    categories: activeCategoryNames,
    origin: CANONICAL_ORIGIN,
  });
  const websiteGraphNode = buildWebSiteNode(CANONICAL_ORIGIN);

  const graph: unknown[] = [storeGraphNode, websiteGraphNode];

  if (view === 'semantic-hub' && activeHubSlug && SEMANTIC_HUBS[activeHubSlug] && !isAdminPanelActive) {
    const hub = SEMANTIC_HUBS[activeHubSlug];
    const matchedProducts = selectProductsForSemanticHub(activeHubSlug, products, { limit: 24 });
    const hubFaqs = buildHubFaqs(activeHubSlug, {
      settings,
      matchedProducts,
      brands,
    });

    graph.push({
      '@type': 'CollectionPage',
      '@id': `${canonicalUrl}#webpage`,
      url: canonicalUrl,
      name: title,
      description,
      inLanguage: 'es-CO',
      isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
      about: { '@id': `${CANONICAL_ORIGIN}/#store` },
    });

    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${CANONICAL_ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: hub.navLabel, item: canonicalUrl },
      ],
    });

    if (matchedProducts.length > 0) {
      graph.push({
        '@type': 'ItemList',
        name: hub.h1,
        url: canonicalUrl,
        numberOfItems: matchedProducts.length,
        itemListElement: matchedProducts.slice(0, 24).map((prod, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: `${CANONICAL_ORIGIN}/productos/${getProductSlug(prod)}`,
          item: buildProductSchemaObject(prod, brands, settings),
        })),
      });
    }

    const faqNode = buildFaqPageNode(canonicalUrl, hubFaqs);
    if (faqNode) graph.push(faqNode);
  } else if (selectedProduct && !isAdminPanelActive) {
    const catSlug = getCategorySlug(selectedProduct.category, categories);
    const subSlug = selectedProduct.subcategory
      ? getSubcategorySlug(selectedProduct.subcategory, selectedProduct.category, categories)
      : null;

    graph.push({
      '@type': 'WebPage',
      '@id': `${canonicalUrl}#webpage`,
      url: canonicalUrl,
      name: title,
      description,
      inLanguage: 'es-CO',
      isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
      mainEntity: { '@id': `${canonicalUrl}#product` },
    });
    graph.push(buildProductSchemaObject(selectedProduct, brands, settings));
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${CANONICAL_ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: 'Categorías', item: `${CANONICAL_ORIGIN}/categorias` },
        {
          '@type': 'ListItem',
          position: 3,
          name: selectedProduct.category,
          item: `${CANONICAL_ORIGIN}/categorias/${catSlug}`,
        },
        ...(selectedProduct.subcategory && subSlug
          ? [
              {
                '@type': 'ListItem',
                position: 4,
                name: selectedProduct.subcategory,
                item: `${CANONICAL_ORIGIN}/categorias/${catSlug}/${subSlug}`,
              },
              {
                '@type': 'ListItem',
                position: 5,
                name: selectedProduct.name,
                item: canonicalUrl,
              },
            ]
          : [
              {
                '@type': 'ListItem',
                position: 4,
                name: selectedProduct.name,
                item: canonicalUrl,
              },
            ]),
      ],
    });
  } else if (view === 'brand-detail' && selectedBrand && !isAdminPanelActive) {
    const brandUrl = `${CANONICAL_ORIGIN}/marcas/${getBrandSlug(selectedBrand)}`;
    const brandProducts = products.filter(
      (p) => p.isRecognizedBrand && p.brandId === selectedBrand.id
    );
    const brandFaqs = buildBrandFaqs({
      brand: selectedBrand,
      products: brandProducts,
      settings,
    });

    graph.push({
      '@type': 'Brand',
      '@id': `${brandUrl}#brand`,
      name: selectedBrand.name,
      url: brandUrl,
      ...(selectedBrand.description ? { description: selectedBrand.description } : {}),
      ...(selectedBrand.logoUrl && /^https?:\/\//i.test(selectedBrand.logoUrl)
        ? { logo: selectedBrand.logoUrl }
        : {}),
    });

    graph.push({
      '@type': 'CollectionPage',
      '@id': `${brandUrl}#webpage`,
      url: brandUrl,
      name: title,
      description,
      inLanguage: 'es-CO',
      isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
      about: { '@id': `${brandUrl}#brand` },
    });

    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${CANONICAL_ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: 'Marcas', item: `${CANONICAL_ORIGIN}/marcas` },
        { '@type': 'ListItem', position: 3, name: selectedBrand.name, item: brandUrl },
      ],
    });

    if (brandProducts.length > 0) {
      graph.push({
        '@type': 'ItemList',
        name: `Productos originales de ${selectedBrand.name} en Dulzara`,
        url: brandUrl,
        numberOfItems: brandProducts.length,
        itemListElement: brandProducts.slice(0, 30).map((prod, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: `${CANONICAL_ORIGIN}/productos/${getProductSlug(prod)}`,
          item: buildProductSchemaObject(prod, brands, settings),
        })),
      });
    }

    const faqNode = buildFaqPageNode(brandUrl, brandFaqs);
    if (faqNode) graph.push(faqNode);
  } else if (view === 'brands' && !isAdminPanelActive) {
    graph.push({
      '@type': 'CollectionPage',
      '@id': `${CANONICAL_ORIGIN}/marcas#webpage`,
      url: `${CANONICAL_ORIGIN}/marcas`,
      name: BRANDS_INDEX_SEO.title,
      description: BRANDS_INDEX_SEO.description,
      inLanguage: 'es-CO',
      isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
    });

    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${CANONICAL_ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: 'Marcas', item: `${CANONICAL_ORIGIN}/marcas` },
      ],
    });

    if (brands.length > 0) {
      graph.push({
        '@type': 'ItemList',
        name: 'Marcas de Belleza Originales en Dulzara Store',
        url: `${CANONICAL_ORIGIN}/marcas`,
        numberOfItems: brands.length,
        itemListElement: brands.map((brand, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: `${CANONICAL_ORIGIN}/marcas/${getBrandSlug(brand)}`,
          item: {
            '@type': 'Brand',
            '@id': `${CANONICAL_ORIGIN}/marcas/${getBrandSlug(brand)}#brand`,
            name: brand.name,
            url: `${CANONICAL_ORIGIN}/marcas/${getBrandSlug(brand)}`,
          },
        })),
      });
    }
  } else if (view === 'categories' && !isAdminPanelActive) {
    graph.push({
      '@type': 'CollectionPage',
      '@id': `${CANONICAL_ORIGIN}/categorias#webpage`,
      url: `${CANONICAL_ORIGIN}/categorias`,
      name: CATEGORIES_INDEX_SEO.title,
      description: CATEGORIES_INDEX_SEO.description,
      inLanguage: 'es-CO',
      isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
    });

    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${CANONICAL_ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: 'Categorías', item: `${CANONICAL_ORIGIN}/categorias` },
      ],
    });
  } else if (view === 'category-detail' && activeCategory && !isAdminPanelActive) {
    const catSlug = getCategorySlug(activeCategory, categories);
    const listProducts = products.filter((p) => {
      if (p.category !== activeCategory) return false;
      if (
        activeSubcategory &&
        (p.subcategory || '').toLowerCase() !== activeSubcategory.toLowerCase()
      ) {
        return false;
      }
      return true;
    });
    const catFaqs = buildCategoryFaqs({
      categoryName: activeCategory,
      subcategoryName: activeSubcategory,
      products: listProducts,
      settings,
    });

    graph.push({
      '@type': 'CollectionPage',
      '@id': `${canonicalUrl}#webpage`,
      url: canonicalUrl,
      name: title,
      description,
      inLanguage: 'es-CO',
      isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
    });

    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${CANONICAL_ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: 'Categorías', item: `${CANONICAL_ORIGIN}/categorias` },
        {
          '@type': 'ListItem',
          position: 3,
          name: activeCategory,
          item: `${CANONICAL_ORIGIN}/categorias/${catSlug}`,
        },
        ...(activeSubcategory
          ? [{ '@type': 'ListItem', position: 4, name: activeSubcategory, item: canonicalUrl }]
          : []),
      ],
    });

    if (listProducts.length > 0) {
      graph.push({
        '@type': 'ItemList',
        name: activeSubcategory
          ? `${activeSubcategory} en ${activeCategory} - Dulzara Store`
          : `Catálogo de ${activeCategory} - Dulzara Store`,
        url: canonicalUrl,
        numberOfItems: listProducts.length,
        itemListElement: listProducts.slice(0, 24).map((prod, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: `${CANONICAL_ORIGIN}/productos/${getProductSlug(prod)}`,
          item: buildProductSchemaObject(prod, brands, settings),
        })),
      });
    }

    const faqNode = buildFaqPageNode(canonicalUrl, catFaqs);
    if (faqNode) graph.push(faqNode);
  } else if (!isAdminPanelActive) {
    if (view === 'catalog') {
      graph.push({
        '@type': 'CollectionPage',
        '@id': `${CANONICAL_ORIGIN}/catalogo#webpage`,
        url: `${CANONICAL_ORIGIN}/catalogo`,
        name: CATALOG_SEO.title,
        description: CATALOG_SEO.description,
        inLanguage: 'es-CO',
        isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
      });
      graph.push({
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${CANONICAL_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'Catálogo', item: `${CANONICAL_ORIGIN}/catalogo` },
        ],
      });
    } else {
      graph.push({
        '@type': 'WebPage',
        '@id': `${CANONICAL_ORIGIN}/#webpage`,
        url: `${CANONICAL_ORIGIN}/`,
        name: HOME_SEO.title,
        description: HOME_SEO.description,
        inLanguage: 'es-CO',
        isPartOf: { '@id': `${CANONICAL_ORIGIN}/#website` },
        about: { '@id': `${CANONICAL_ORIGIN}/#store` },
      });
      const homeFaqs = buildHomeFaqs({
        settings,
        productCount: products.length,
        brands,
        categories: activeCategoryNames,
      });
      const faqNode = buildFaqPageNode(`${CANONICAL_ORIGIN}/`, homeFaqs);
      if (faqNode) graph.push(faqNode);
    }

    if (products.length > 0) {
      graph.push({
        '@type': 'ItemList',
        name: 'Catálogo Oficial Dulzara Store - Maquillaje y Cuidado Personal',
        url: canonicalUrl,
        numberOfItems: products.length,
        itemListElement: products.slice(0, 24).map((prod, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: `${CANONICAL_ORIGIN}/productos/${getProductSlug(prod)}`,
          item: buildProductSchemaObject(prod, brands, settings),
        })),
      });
    }
  }

  const jsonLdPayload = {
    '@context': 'https://schema.org',
    '@graph': graph,
  };

  // Update the unified script tag in-place (avoid duplicate static + dynamic JSON-LD blocks)
  let scriptEl =
    (document.getElementById('dulzara-seo-schema') as HTMLScriptElement | null) ||
    (document.getElementById('dulzara-schema-jsonld') as HTMLScriptElement | null);
  if (!scriptEl) {
    scriptEl = document.createElement('script');
    scriptEl.id = 'dulzara-seo-schema';
    scriptEl.type = 'application/ld+json';
    document.head.appendChild(scriptEl);
  }
  scriptEl.textContent = JSON.stringify(jsonLdPayload);
}
