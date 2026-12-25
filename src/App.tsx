import { useState, useEffect, useRef, useMemo, lazy, Suspense } from 'react';
import {
  MessageCircle,
  Truck,
  ShieldCheck,
  Gift,
  Sparkles,
  ShoppingBag,
  ChevronRight,
  Layers,
  Percent,
} from 'lucide-react';

import {
  Product,
  Brand,
  CategoryItem,
  CatalogSortOption,
  CartItem,
  Order,
  StoreSettings,
  SelectedShade,
  ProductInventoryRecord,
  OFFICIAL_CATEGORIES,
  AppliedCoupon,
} from './types/store';
import {
  storeService,
  validateCouponCode,
  type SubmitOrderBackgroundResult,
} from './services/storeService';
import { computeOrderPricing } from '../api/_lib/pricing';
import { authService, AdminUser } from './services/authService';
import {
  formatCOP,
  createWhatsAppUrl,
  createSafeWhatsAppOrderLink,
  matchesSearchQuery,
  getCartItemKey,
  getVariantLabel,
} from './utils/formatters';
import {
  isCatalogProductAvailable,
  getMaxOrderQuantity,
} from './utils/availability';
import {
  getProductSlug,
  getCategorySlug,
  getSubcategorySlug,
  getBrandSlug,
  findBrandBySlug,
  findProductBySlug,
  findCategoryBySlug,
  findSubcategoryBySlug,
  parseStorePath,
  updatePageSEO,
  CATEGORY_SEO_MAP,
  StoreView,
} from './utils/seo';

import { Navbar } from './components/Navbar';
import { HeroBanner } from './components/HeroBanner';
import { HomeBrandsShowcase } from './components/HomeBrandsShowcase';
import { CategoryFilter } from './components/CategoryFilter';
import { CatalogFilterBar } from './components/CatalogFilterBar';
import { ProductCard } from './components/ProductCard';
import {
  CatalogPaginationFooter,
  useProgressivePagination,
} from './components/CatalogPaginationFooter';
import { Footer } from './components/Footer';
import { AeoFaqSection } from './components/AeoFaqSection';
import {
  SEMANTIC_HUBS,
  buildHomeFaqs,
  buildCategoryFaqs,
  buildCategoryComparisonTable,
  type SemanticHubSlug,
} from './utils/seoAeoContent';
import { trackWhatsappAdviceClick } from './utils/analyticsEvents';
import {
  captureAttributionFromUrl,
  getStoredAttribution,
  recordLandingAttribution,
} from './utils/attribution';
import type { CheckoutOrderResult } from './components/CheckoutModal';
import type { LandingOneTapPayload } from './components/LandingPageView';

// Lazy load modals, standalone route views & admin modules to keep initial mobile JS bundle lean
const ProductDetailModal = lazy(() =>
  import('./components/ProductDetailModal').then((m) => ({ default: m.ProductDetailModal }))
);
const CartDrawer = lazy(() =>
  import('./components/CartDrawer').then((m) => ({ default: m.CartDrawer }))
);
const CheckoutModal = lazy(() =>
  import('./components/CheckoutModal').then((m) => ({ default: m.CheckoutModal }))
);
const OrderConfirmationModal = lazy(() =>
  import('./components/OrderConfirmationModal').then((m) => ({
    default: m.OrderConfirmationModal,
  }))
);
const BrandsView = lazy(() =>
  import('./components/BrandsView').then((m) => ({ default: m.BrandsView }))
);
const BrandDetailView = lazy(() =>
  import('./components/BrandDetailView').then((m) => ({ default: m.BrandDetailView }))
);
const CategoriesView = lazy(() =>
  import('./components/CategoriesView').then((m) => ({ default: m.CategoriesView }))
);
const ProductPageView = lazy(() =>
  import('./components/ProductPageView').then((m) => ({ default: m.ProductPageView }))
);
const SemanticHubView = lazy(() =>
  import('./components/SemanticHubView').then((m) => ({ default: m.SemanticHubView }))
);
const LandingPageView = lazy(() =>
  import('./components/LandingPageView').then((m) => ({ default: m.LandingPageView }))
);
const AdminLoginModal = lazy(() =>
  import('./components/AdminLoginModal').then((m) => ({ default: m.AdminLoginModal }))
);
const AdminPanel = lazy(() =>
  import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel }))
);

const PageLoaderFallback = () => (
  <div className="py-20 flex flex-col items-center justify-center text-xs text-[#7A4E63] gap-2.5">
    <span className="w-6 h-6 border-2 border-[#A84B68] border-t-transparent rounded-full animate-spin" />
    <span>Cargando sección...</span>
  </div>
);

// Lightweight deterministic 32-bit hash for zero-cost per-visit storefront shuffling
function getCatalogShuffleScore(productId: string, seed: number): number {
  let h = (seed ^ 0x811c9dc5) >>> 0;
  for (let i = 0; i < productId.length; i++) {
    h ^= productId.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export default function App() {
  // Fresh random seed per visit (in-memory only: 0 extra reads, 0 storage, stable during pagination)
  const [catalogShuffleSeed] = useState<number>(
    () => Math.floor(Math.random() * 0x7fffffff) + 1
  );

  // Store Data state (initialized synchronously so deep links resolve on first paint)
  const [products, setProducts] = useState<Product[]>(() => storeService.getProducts());
  const [hasLoadedCatalog, setHasLoadedCatalog] = useState<boolean>(
    () => storeService.getProducts().length > 0
  );
  const [brands, setBrands] = useState<Brand[]>(() => storeService.getBrands());
  const [categories, setCategories] = useState<CategoryItem[]>(() => storeService.getCategories());
  const [hasLoadedBrands, setHasLoadedBrands] = useState<boolean>(() =>
    storeService.getHasLoadedBrands()
  );
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersSyncMeta, setOrdersSyncMeta] = useState(() => storeService.getOrdersSyncMeta());
  const [inventoryMap, setInventoryMap] = useState<Record<string, ProductInventoryRecord>>(() =>
    storeService.getInventoryMap()
  );
  const [settings, setSettings] = useState<StoreSettings>(storeService.getSettings());

  // Customer-visible purchasable catalog (disabled/out-of-stock products are never offered for purchase)
  const customerProducts = useMemo(
    () => products.filter((p) => isCatalogProductAvailable(p)),
    [products]
  );

  const brandById = useMemo(() => {
    const map = new Map<string, Brand>();
    for (const b of brands) {
      map.set(b.id, b);
    }
    return map;
  }, [brands]);

  // Dynamic ordered categories that currently have at least 1 available product
  const availableCategories = useMemo(() => {
    const orderedNames =
      categories.length > 0
        ? categories.map((c) => c.name)
        : [...OFFICIAL_CATEGORIES];
    const active = orderedNames.filter((catName) =>
      customerProducts.some((p) => p.category === catName)
    );
    for (const p of customerProducts) {
      if (p.category && !active.includes(p.category)) {
        active.push(p.category);
      }
    }
    return active;
  }, [categories, customerProducts]);

  // Resolve initial deep link immediately
  const initialRouteMatch = useMemo(() => {
    if (typeof window === 'undefined') {
      return parseStorePath('/', [], '', [], []);
    }
    return parseStorePath(
      window.location.pathname,
      storeService.getProducts(),
      window.location.search,
      storeService.getBrands(),
      storeService.getCategories()
    );
  }, []);

  // User Cart State (sanitized on hydration against tampered negative/invalid quantities)
  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('dulzara_cart_items_v1');
      if (!saved) return [];
      const parsed: unknown = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item): item is CartItem => {
        if (!item || typeof item !== 'object') return false;
        const candidate = item as Partial<CartItem>;
        const qty = Number(candidate.quantity);
        return (
          Boolean(candidate.product && typeof candidate.product.id === 'string') &&
          Number.isInteger(qty) &&
          qty >= 1 &&
          qty <= 99
        );
      });
    } catch {
      return [];
    }
  });

  // Applied temporary coupon state (persisted in sessionStorage across refreshes)
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(() => {
    try {
      const saved = sessionStorage.getItem('dulzara_applied_coupon_v1');
      if (!saved) return null;
      const parsed = JSON.parse(saved) as Partial<AppliedCoupon>;
      if (
        parsed &&
        typeof parsed.code === 'string' &&
        (parsed.type === 'percent' || parsed.type === 'fixed' || parsed.type === 'free_shipping') &&
        typeof parsed.value === 'number'
      ) {
        return {
          kind: 'coupon',
          code: parsed.code,
          type: parsed.type,
          value: parsed.value,
          minSubtotal: typeof parsed.minSubtotal === 'number' ? parsed.minSubtotal : 0,
          ...(typeof parsed.expiresAt === 'string' ? { expiresAt: parsed.expiresAt } : {}),
        };
      }
      return null;
    } catch {
      return null;
    }
  });

  // Navigation & Combinable Filtering
  const [activeView, setActiveView] = useState<StoreView>(() => initialRouteMatch.view);
  const [activeBrandSlug, setActiveBrandSlug] = useState<string | null>(
    () => initialRouteMatch.brandSlug
  );
  const [activeProductSlug, setActiveProductSlug] = useState<string | null>(
    () => initialRouteMatch.productSlug
  );
  const [activeCategorySlug, setActiveCategorySlug] = useState<string | null>(
    () => initialRouteMatch.categorySlug
  );
  const [activeSubcategorySlug, setActiveSubcategorySlug] = useState<string | null>(
    () => initialRouteMatch.subcategorySlug
  );
  const [activeCategory, setActiveCategory] = useState<string | null>(
    () => initialRouteMatch.category
  );
  const [activeSubcategory, setActiveSubcategory] = useState<string | null>(
    () => initialRouteMatch.subcategory
  );
  const [activeHubSlug, setActiveHubSlug] = useState<SemanticHubSlug | null>(
    () => initialRouteMatch.hubSlug
  );
  const [activeLandingSlug, setActiveLandingSlug] = useState<string | null>(
    () => initialRouteMatch.landingSlug
  );
  const [selectedBrandFilter, setSelectedBrandFilter] = useState<string | null>(null);
  const [minPrice, setMinPrice] = useState<string>('');
  const [maxPrice, setMaxPrice] = useState<string>('');
  const [isDiscountsActive, setIsDiscountsActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState<string>(
    () => initialRouteMatch.searchParam || ''
  );
  const [sortBy, setSortBy] = useState<CatalogSortOption>('all');

  // Optional Desktop Quick-View Modal (independent from standalone /productos/:slug page)
  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(null);
  const [productReturnOrigin, setProductReturnOrigin] = useState<{
    view: StoreView;
    path: string;
    category: string | null;
    categorySlug: string | null;
    subcategory: string | null;
    subcategorySlug: string | null;
    brandSlug: string | null;
    hubSlug: SemanticHubSlug | null;
    isDiscountsActive: boolean;
    searchQuery: string;
    scrollY: number;
    label: string;
  } | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<CheckoutOrderResult | null>(null);

  // Admin View State
  const [adminUser, setAdminUser] = useState<AdminUser | null>(authService.getCurrentUser());
  const [isAdminLoginOpen, setIsAdminLoginOpen] = useState(false);
  const [isAdminPanelActive, setIsAdminPanelActive] = useState(false);

  // Lock background page scroll cleanly while any storefront modal or drawer is open
  const hasBlockingOverlay =
    isCartOpen ||
    isCheckoutOpen ||
    Boolean(quickViewProduct) ||
    Boolean(completedOrder) ||
    isAdminLoginOpen;

  useEffect(() => {
    if (!hasBlockingOverlay || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [hasBlockingOverlay]);

  // Canonicalize legacy URLs on mount (/categoria/:slug -> /categorias/:slug, /producto/:slug -> /productos/:slug, etc.)
  useEffect(() => {
    if (initialRouteMatch.shouldRedirectTo && typeof window !== 'undefined') {
      try {
        window.history.replaceState(
          { view: initialRouteMatch.view },
          '',
          initialRouteMatch.shouldRedirectTo
        );
      } catch {
        // Ignored in restricted iframe contexts
      }
    }
  }, [initialRouteMatch]);

  // Resolve current standalone entities reactively as Firestore loads
  const selectedBrand = useMemo(() => {
    if (activeView !== 'brand-detail' || !activeBrandSlug) return null;
    return findBrandBySlug(activeBrandSlug, brands);
  }, [activeView, activeBrandSlug, brands]);

  const activeProduct = useMemo(() => {
    if (activeView !== 'product-detail' || !activeProductSlug) return null;
    return findProductBySlug(activeProductSlug, products);
  }, [activeView, activeProductSlug, products]);

  const activeProductBrand = useMemo(() => {
    if (!activeProduct || !activeProduct.isRecognizedBrand || !activeProduct.brandId) {
      return null;
    }
    return brandById.get(activeProduct.brandId) || null;
  }, [activeProduct, brandById]);

  const quickViewProductBrand = useMemo(() => {
    if (!quickViewProduct || !quickViewProduct.isRecognizedBrand || !quickViewProduct.brandId) {
      return null;
    }
    return brandById.get(quickViewProduct.brandId) || null;
  }, [quickViewProduct, brandById]);

  // Resolve category & subcategory names from slugs when Firestore finishes loading on deep link
  useEffect(() => {
    if (activeView !== 'category-detail') return;
    if (activeCategorySlug && !activeCategory) {
      const resolvedCat = findCategoryBySlug(activeCategorySlug, categories, products);
      if (resolvedCat) {
        setActiveCategory(resolvedCat);
        if (activeSubcategorySlug) {
          const resolvedSub = findSubcategoryBySlug(
            activeSubcategorySlug,
            resolvedCat,
            categories,
            products
          );
          if (resolvedSub) setActiveSubcategory(resolvedSub);
        }
      }
    } else if (activeCategory && activeSubcategorySlug && !activeSubcategory) {
      const resolvedSub = findSubcategoryBySlug(
        activeSubcategorySlug,
        activeCategory,
        categories,
        products
      );
      if (resolvedSub) setActiveSubcategory(resolvedSub);
    }
  }, [
    activeView,
    activeCategorySlug,
    activeSubcategorySlug,
    activeCategory,
    activeSubcategory,
    categories,
    products,
  ]);

  // Toast / notification feedback
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastType, setToastType] = useState<'default' | 'stock-limit'>('default');
  const toastTimerRef = useRef<number | null>(null);

  const pushPath = (nextPath: string, state: Record<string, unknown>) => {
    try {
      if (window.location.pathname + window.location.search !== nextPath) {
        window.history.pushState(state, '', nextPath);
      }
    } catch {
      // Ignored in restricted iframe contexts
    }
  };

  const clearDiscountsFilter = () => {
    setIsDiscountsActive(false);
  };

  // Standalone Route Navigation Handlers
  const handleNavigateHome = () => {
    setActiveView('home');
    setActiveBrandSlug(null);
    setActiveProductSlug(null);
    setActiveCategorySlug(null);
    setActiveSubcategorySlug(null);
    setActiveCategory(null);
    setActiveSubcategory(null);
    setActiveHubSlug(null);
    clearDiscountsFilter();
    setQuickViewProduct(null);
    setSearchQuery('');
    pushPath('/', { view: 'home' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigateCatalog = (initialSearch?: string) => {
    setActiveView('catalog');
    setActiveBrandSlug(null);
    setActiveProductSlug(null);
    setActiveCategorySlug(null);
    setActiveSubcategorySlug(null);
    setActiveCategory(null);
    setActiveSubcategory(null);
    setActiveHubSlug(null);
    clearDiscountsFilter();
    setQuickViewProduct(null);
    const trimmed = typeof initialSearch === 'string' ? initialSearch.trim() : '';
    if (typeof initialSearch === 'string') {
      setSearchQuery(trimmed);
    }
    const nextPath = trimmed ? `/catalogo?q=${encodeURIComponent(trimmed)}` : '/catalogo';
    pushPath(nextPath, { view: 'catalog' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigateCategories = () => {
    setActiveView('categories');
    setActiveBrandSlug(null);
    setActiveProductSlug(null);
    setActiveCategorySlug(null);
    setActiveSubcategorySlug(null);
    setActiveCategory(null);
    setActiveSubcategory(null);
    setActiveHubSlug(null);
    clearDiscountsFilter();
    setQuickViewProduct(null);
    setSearchQuery('');
    pushPath('/categorias', { view: 'categories' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigateHub = (hubSlug: SemanticHubSlug, hashAnchor?: string) => {
    setActiveView('semantic-hub');
    setActiveHubSlug(hubSlug);
    setActiveBrandSlug(null);
    setActiveProductSlug(null);
    setActiveCategorySlug(null);
    setActiveSubcategorySlug(null);
    setActiveCategory(null);
    setActiveSubcategory(null);
    clearDiscountsFilter();
    setQuickViewProduct(null);
    setSearchQuery('');
    const cleanAnchor = hashAnchor ? hashAnchor.replace(/^#/, '').trim() : '';
    const targetPath = cleanAnchor
      ? `${SEMANTIC_HUBS[hubSlug].path}#${cleanAnchor}`
      : SEMANTIC_HUBS[hubSlug].path;
    pushPath(targetPath, { view: 'semantic-hub', hubSlug });
    if (cleanAnchor) {
      window.setTimeout(() => {
        const el = document.getElementById(cleanAnchor);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 120);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleToggleDiscounts = () => {
    setIsDiscountsActive((prev) => !prev);
  };

  const handleSelectCategory = (
    category: string | null,
    subcategory: string | null = null,
    opts?: { stayOnHomeIfNull?: boolean; scrollTop?: boolean; preserveFilters?: boolean }
  ) => {
    if (!opts?.preserveFilters) {
      setIsDiscountsActive(false);
    }
    setActiveBrandSlug(null);
    setActiveProductSlug(null);
    setActiveHubSlug(null);
    setQuickViewProduct(null);

    if (!category) {
      setActiveCategory(null);
      setActiveCategorySlug(null);
      setActiveSubcategory(null);
      setActiveSubcategorySlug(null);
      if (opts?.stayOnHomeIfNull && activeView === 'home') {
        pushPath('/', { view: 'home' });
      } else {
        setActiveView('catalog');
        pushPath('/catalogo', { view: 'catalog' });
      }
      if (opts?.scrollTop) window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const catSlug = getCategorySlug(category, categories);
    const subSlug = subcategory
      ? getSubcategorySlug(subcategory, category, categories)
      : null;

    setActiveView('category-detail');
    setActiveCategory(category);
    setActiveCategorySlug(catSlug);
    setActiveSubcategory(subcategory);
    setActiveSubcategorySlug(subSlug);

    const nextPath = subSlug
      ? `/categorias/${catSlug}/${subSlug}`
      : `/categorias/${catSlug}`;
    pushPath(nextPath, { view: 'category-detail', category, subcategory });
    if (opts?.scrollTop !== false) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSelectSubcategory = (subcategory: string | null) => {
    if (!activeCategory) {
      setActiveSubcategory(subcategory);
      return;
    }
    const catSlug = getCategorySlug(activeCategory, categories);
    const subSlug = subcategory
      ? getSubcategorySlug(subcategory, activeCategory, categories)
      : null;

    setActiveSubcategory(subcategory);
    setActiveSubcategorySlug(subSlug);

    if (activeView === 'category-detail') {
      const nextPath = subSlug
        ? `/categorias/${catSlug}/${subSlug}`
        : `/categorias/${catSlug}`;
      pushPath(nextPath, {
        view: 'category-detail',
        category: activeCategory,
        subcategory,
      });
    }
  };

  const handleNavigateBrands = () => {
    setActiveView('brands');
    setActiveBrandSlug(null);
    setActiveProductSlug(null);
    setActiveCategorySlug(null);
    setActiveSubcategorySlug(null);
    setActiveCategory(null);
    setActiveSubcategory(null);
    setActiveHubSlug(null);
    clearDiscountsFilter();
    setQuickViewProduct(null);
    setSearchQuery('');
    pushPath('/marcas', { view: 'brands' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigateBrand = (brand: Brand) => {
    const slug = getBrandSlug(brand);
    setActiveView('brand-detail');
    setActiveBrandSlug(slug);
    setActiveProductSlug(null);
    setActiveCategorySlug(null);
    setActiveSubcategorySlug(null);
    setActiveCategory(null);
    setActiveSubcategory(null);
    setActiveHubSlug(null);
    clearDiscountsFilter();
    setQuickViewProduct(null);
    setSearchQuery('');
    pushPath(`/marcas/${slug}`, { view: 'brand-detail', brandSlug: slug });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenProductPage = (product: Product) => {
    // Remember exact view, filters, and scroll position when leaving catalog/category/brand/home/hub
    if (activeView !== 'product-detail') {
      const originLabel =
        activeView === 'semantic-hub' && activeHubSlug
          ? `Volver a ${SEMANTIC_HUBS[activeHubSlug].navLabel}`
          : activeView === 'brand-detail' && selectedBrand
          ? `Volver a ${selectedBrand.name}`
          : activeSubcategory
          ? `Volver a ${activeSubcategory}`
          : activeCategory
          ? `Volver a ${activeCategory}`
          : isDiscountsActive
          ? 'Volver a Descuentos'
          : searchQuery.trim()
          ? 'Volver a resultados'
          : 'Volver al catálogo';

      const currentPath =
        typeof window !== 'undefined'
          ? `${window.location.pathname}${window.location.search}` || '/'
          : '/';

      setProductReturnOrigin({
        view: activeView,
        path: currentPath,
        category: activeCategory,
        categorySlug: activeCategorySlug,
        subcategory: activeSubcategory,
        subcategorySlug: activeSubcategorySlug,
        brandSlug: activeBrandSlug,
        hubSlug: activeHubSlug,
        isDiscountsActive,
        searchQuery,
        scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
        label: originLabel,
      });
    }

    const slug = getProductSlug(product);
    setActiveView('product-detail');
    setActiveProductSlug(slug);
    setActiveBrandSlug(null);
    setActiveHubSlug(null);
    setActiveCategory(product.category);
    setActiveCategorySlug(getCategorySlug(product.category, categories));
    setActiveSubcategory(product.subcategory || null);
    setActiveSubcategorySlug(
      product.subcategory
        ? getSubcategorySlug(product.subcategory, product.category, categories)
        : null
    );
    clearDiscountsFilter();
    setQuickViewProduct(null);
    pushPath(`/productos/${slug}`, { view: 'product-detail', productSlug: slug });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleReturnFromProduct = () => {
    if (productReturnOrigin) {
      const origin = productReturnOrigin;
      setActiveView(origin.view);
      setActiveProductSlug(null);
      setActiveBrandSlug(origin.brandSlug);
      setActiveHubSlug(origin.hubSlug);
      setActiveCategory(origin.category);
      setActiveCategorySlug(origin.categorySlug);
      setActiveSubcategory(origin.subcategory);
      setActiveSubcategorySlug(origin.subcategorySlug);
      setIsDiscountsActive(origin.isDiscountsActive);
      setSearchQuery(origin.searchQuery);
      setQuickViewProduct(null);
      pushPath(origin.path, { view: origin.view });
      const targetScrollY = origin.scrollY;
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: targetScrollY, behavior: 'auto' });
        });
      });
      return;
    }

    // Fallback for direct links: return to the product's own category if available
    if (activeProduct?.category) {
      handleSelectCategory(activeProduct.category, activeProduct.subcategory || null, {
        scrollTop: true,
      });
      return;
    }

    handleNavigateCatalog('');
  };

  // Real-time synchronization with Firestore
  useEffect(() => {
    const unsubscribeProducts = storeService.onProductsChange((updated) => {
      setProducts(updated);
      setHasLoadedCatalog(true);
    });

    const unsubscribeBrands = storeService.onBrandsChange((updatedBrands) => {
      setBrands(updatedBrands);
      setHasLoadedBrands(storeService.getHasLoadedBrands());
    });

    const unsubscribeCategories = storeService.onCategoriesChange((updatedCategories) => {
      setCategories(updatedCategories);
    });

    const unsubscribeOrders = storeService.onOrdersChange((updated) => {
      setOrders(updated);
      setOrdersSyncMeta(storeService.getOrdersSyncMeta());
    });

    const unsubscribeInventory = storeService.onInventoryChange((updatedInventory) => {
      setInventoryMap(updatedInventory);
    });

    const unsubscribeSettings = storeService.onSettingsChange((updatedSettings) => {
      setSettings(updatedSettings);
    });

    const unsubscribeAuth = authService.onAuthChanged(async (user) => {
      setAdminUser(user);
      if (user && storeService.getProducts().length === 0) {
        await storeService.seedCatalogIfEmpty();
      }
    });

    setSettings(storeService.getSettings());

    return () => {
      unsubscribeProducts();
      unsubscribeBrands();
      unsubscribeCategories();
      unsubscribeOrders();
      unsubscribeInventory();
      unsubscribeSettings();
      unsubscribeAuth();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Load private Admin collections lazily ONLY when entering the Admin Panel (0 reads while browsing storefront)
  useEffect(() => {
    if (isAdminPanelActive && adminUser) {
      void storeService.syncAdminData(false);
    }
  }, [isAdminPanelActive, adminUser]);

  // Keep quickViewProduct and Cart synchronized with live Firestore updates
  useEffect(() => {
    if (products.length === 0) return;

    setQuickViewProduct((prev) => {
      if (!prev) return null;
      return products.find((p) => p.id === prev.id) || null;
    });

    setCartItems((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const synced: CartItem[] = [];

      for (const item of prev) {
        const liveProduct = products.find((p) => p.id === item.product.id);
        if (!liveProduct) {
          changed = true;
          continue;
        }

        const hasLiveShades =
          Array.isArray(liveProduct.shades) && liveProduct.shades.length > 0;
        const liveShade =
          hasLiveShades && item.selectedShade
            ? liveProduct.shades!.find((s) => s.id === item.selectedShade?.id)
            : undefined;

        const maxStock = hasLiveShades
          ? liveShade
            ? getMaxOrderQuantity(liveProduct, liveShade)
            : 0
          : getMaxOrderQuantity(liveProduct);

        const rawQty = Number(item.quantity);
        if (maxStock <= 0 || !Number.isFinite(rawQty) || Math.floor(rawQty) < 1) {
          changed = true;
          continue;
        }

        const clampedQty = Math.max(1, Math.min(maxStock, Math.floor(rawQty)));
        const nextSelectedShade: SelectedShade | undefined = liveShade
          ? {
              id: liveShade.id,
              name: liveShade.name,
              colorHex: liveShade.colorHex,
              finish: liveShade.finish,
            }
          : undefined;

        if (
          item.product !== liveProduct ||
          clampedQty !== item.quantity ||
          nextSelectedShade?.name !== item.selectedShade?.name ||
          nextSelectedShade?.colorHex !== item.selectedShade?.colorHex ||
          nextSelectedShade?.finish !== item.selectedShade?.finish
        ) {
          changed = true;
          synced.push({
            product: liveProduct,
            selectedShade: nextSelectedShade,
            quantity: clampedQty,
          });
        } else {
          synced.push(item);
        }
      }

      return changed ? synced : prev;
    });
  }, [products]);

  // Handle browser Back/Forward navigation across all standalone routes
  useEffect(() => {
    const handlePopState = () => {
      const route = parseStorePath(
        window.location.pathname,
        products,
        window.location.search,
        brands,
        categories
      );
      setActiveView(route.view);
      setActiveBrandSlug(route.brandSlug);
      setActiveProductSlug(route.productSlug);
      setActiveCategorySlug(route.categorySlug);
      setActiveSubcategorySlug(route.subcategorySlug);
      setActiveCategory(route.category);
      setActiveSubcategory(route.subcategory);
      setActiveHubSlug(route.hubSlug);
      setActiveLandingSlug(route.landingSlug);
      clearDiscountsFilter();
      setQuickViewProduct(null);
      setSearchQuery(route.searchParam || '');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [products, brands, categories]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      selectedBrandFilter ||
      minPrice.trim() ||
      maxPrice.trim() ||
      isDiscountsActive ||
      sortBy !== 'all'
  );

  const isCurrentRouteNotFound = useMemo(() => {
    if (activeView === 'product-detail') {
      return hasLoadedCatalog && !activeProduct;
    }
    if (activeView === 'brand-detail') {
      return hasLoadedBrands && !selectedBrand;
    }
    if (activeView === 'category-detail') {
      return hasLoadedCatalog && !activeCategory;
    }
    return false;
  }, [
    activeView,
    hasLoadedCatalog,
    hasLoadedBrands,
    activeProduct,
    selectedBrand,
    activeCategory,
  ]);

  // Keep page <title>, <meta name="description">, robots, canonical URL, and Schema.org JSON-LD updated
  useEffect(() => {
    updatePageSEO({
      selectedProduct: activeView === 'product-detail' ? activeProduct : null,
      activeCategory,
      activeSubcategory,
      activeHubSlug,
      products: customerProducts,
      settings,
      view: activeView,
      selectedBrand,
      activeBrandSlug,
      brands,
      categories,
      hasActiveFilters,
      isAdminPanelActive: isAdminPanelActive && Boolean(adminUser),
      isNotFound: isCurrentRouteNotFound,
    });
  }, [
    activeView,
    activeProduct,
    activeCategory,
    activeSubcategory,
    activeHubSlug,
    customerProducts,
    settings,
    selectedBrand,
    activeBrandSlug,
    brands,
    categories,
    hasActiveFilters,
    isAdminPanelActive,
    adminUser,
    isCurrentRouteNotFound,
  ]);

  const loadData = () => {
    setProducts(storeService.getProducts());
    setBrands(storeService.getBrands());
    setCategories(storeService.getCategories());
    setHasLoadedBrands(storeService.getHasLoadedBrands());
    setOrders(storeService.getOrders());
    setOrdersSyncMeta(storeService.getOrdersSyncMeta());
    setInventoryMap(storeService.getInventoryMap());
    setSettings(storeService.getSettings());
  };

  // Sync cart to storage
  useEffect(() => {
    try {
      localStorage.setItem('dulzara_cart_items_v1', JSON.stringify(cartItems));
    } catch (e) {
      console.error('Error saving cart items', e);
    }
  }, [cartItems]);

  const cartItemsRef = useRef<CartItem[]>(cartItems);
  useEffect(() => {
    cartItemsRef.current = cartItems;
  }, [cartItems]);

  const showToast = (
    msg: string,
    durationMs = 2500,
    type: 'default' | 'stock-limit' = 'default'
  ) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastType(type);
    setToastMessage(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, durationMs);
  };

  // Cart operations using unique key ${product.id}_${selectedShade?.id || 'default'}
  const handleAddToCart = (
    product: Product,
    quantity = 1,
    selectedShade?: SelectedShade
  ): { addedQuantity: number; totalInCart: number; maxStock: number; hitLimit: boolean } => {
    if (!isCatalogProductAvailable(product)) {
      return { addedQuantity: 0, totalInCart: 0, maxStock: 0, hitLimit: true };
    }

    const targetShadeObj =
      selectedShade && product.shades
        ? product.shades.find((s) => s.id === selectedShade.id)
        : undefined;
    const maxStock = getMaxOrderQuantity(product, targetShadeObj);
    if (maxStock <= 0) {
      return { addedQuantity: 0, totalInCart: 0, maxStock: 0, hitLimit: true };
    }

    const safeRequestedQty = Number.isFinite(quantity) ? Math.floor(quantity) : 0;
    if (safeRequestedQty < 1) {
      return { addedQuantity: 0, totalInCart: 0, maxStock: 0, hitLimit: false };
    }

    const targetKey = getCartItemKey(product.id, selectedShade?.id);
    const currentCart = cartItemsRef.current;
    const existingItem = currentCart.find(
      (item) =>
        getCartItemKey(item.product.id, item.selectedShade?.id) === targetKey
    );
    const existingQty = existingItem ? Math.max(0, Math.floor(Number(existingItem.quantity) || 0)) : 0;
    const remainingAllowed = Math.max(0, maxStock - existingQty);
    const actualAdded = Math.min(remainingAllowed, safeRequestedQty);
    const nextQty = existingQty + actualAdded;

    if (actualAdded <= 0) {
      showToast(
        maxStock === 1
          ? '¡Qué buen ojo! Ya te quedaste con la última joyita disponible en tu bolsa ✦'
          : `¡Arrasaste con este favorito! Ya tienes las ${maxStock} disponibles en tu bolsa ✦`,
        5200,
        'stock-limit'
      );
      return {
        addedQuantity: 0,
        totalInCart: existingQty,
        maxStock,
        hitLimit: true,
      };
    }

    const nextCart = existingItem
      ? currentCart.map((item) =>
          getCartItemKey(item.product.id, item.selectedShade?.id) === targetKey
            ? { ...item, product, selectedShade, quantity: nextQty }
            : item
        )
      : [
          ...currentCart,
          {
            product,
            selectedShade,
            quantity: nextQty,
          },
        ];

    cartItemsRef.current = nextCart;
    setCartItems(nextCart);

    const shadeLabel = selectedShade
      ? ` (${getVariantLabel(product.variantType)}: ${selectedShade.name})`
      : '';

    if (actualAdded < safeRequestedQty) {
      showToast(
        actualAdded === 1
          ? '¡Justo a tiempo! Te guardamos la última unidad que quedaba en tu bolsa ✦'
          : `¡Justo a tiempo! Te guardamos las últimas ${actualAdded} que quedaban en tu bolsa ✦`,
        5200,
        'stock-limit'
      );
    } else {
      showToast(`¡Agregaste "${product.name}"${shadeLabel} a tu bolsa!`);
    }

    return {
      addedQuantity: actualAdded,
      totalInCart: nextQty,
      maxStock,
      hitLimit: false,
    };
  };

  const handleUpdateQuantity = (cartItemKey: string, quantity: number) => {
    const safeQuantity = Number.isFinite(quantity) ? Math.floor(quantity) : 0;
    if (safeQuantity <= 0) {
      handleRemoveFromCart(cartItemKey);
      return;
    }

    setCartItems((prev) =>
      prev.map((item) => {
        const itemKey = getCartItemKey(item.product.id, item.selectedShade?.id);
        if (itemKey === cartItemKey || item.product.id === cartItemKey) {
          const matchingShade =
            item.selectedShade && item.product.shades
              ? item.product.shades.find((s) => s.id === item.selectedShade?.id)
              : undefined;
          const maxStock = getMaxOrderQuantity(item.product, matchingShade);
          return { ...item, quantity: Math.max(1, Math.min(maxStock, safeQuantity)) };
        }
        return item;
      })
    );
  };

  const handleRemoveFromCart = (cartItemKey: string) => {
    setCartItems((prev) =>
      prev.filter(
        (item) =>
          getCartItemKey(item.product.id, item.selectedShade?.id) !==
            cartItemKey && item.product.id !== cartItemKey
      )
    );
  };

  const handleClearCart = () => {
    setCartItems([]);
  };

  const { cartCount, cartSubtotal, inCartProductIds } = useMemo(() => {
    let count = 0;
    let subtotal = 0;
    const ids = new Set<string>();
    for (const item of cartItems) {
      count += item.quantity;
      subtotal += item.product.price * item.quantity;
      ids.add(item.product.id);
    }
    return { cartCount: count, cartSubtotal: subtotal, inCartProductIds: ids };
  }, [cartItems]);

  const cartPricing = useMemo(
    () =>
      computeOrderPricing({
        subtotal: cartSubtotal,
        city: 'Barranquilla',
        settings,
        coupon: appliedCoupon,
      }),
    [cartSubtotal, settings, appliedCoupon]
  );

  useEffect(() => {
    try {
      if (appliedCoupon) {
        sessionStorage.setItem('dulzara_applied_coupon_v1', JSON.stringify(appliedCoupon));
      } else {
        sessionStorage.removeItem('dulzara_applied_coupon_v1');
      }
    } catch {
      // ignore storage quota errors
    }
  }, [appliedCoupon]);

  const handleApplyCoupon = async (
    code: string,
    city = 'Barranquilla',
    subtotalOverride?: number
  ): Promise<{ ok: boolean; error?: string }> => {
    const targetSubtotal = typeof subtotalOverride === 'number' ? subtotalOverride : cartSubtotal;
    const res = await validateCouponCode(code, targetSubtotal, city);
    if (res.ok && res.coupon) {
      setAppliedCoupon(res.coupon);
      showToast(`Cupón ${res.coupon.code} aplicado ✦`);
      return { ok: true };
    }
    return { ok: false, error: res.error || 'Cupón no válido' };
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    showToast('Cupón retirado');
  };

  const handleLandingOneTapOrder = async (payload: LandingOneTapPayload) => {
    recordLandingAttribution(payload.landingSlug);
    for (const entry of payload.items) {
      handleAddToCart(entry.product, entry.quantity, entry.selectedShade);
    }
    const nextSubtotal = cartItemsRef.current.reduce(
      (sum, it) => sum + it.product.price * it.quantity,
      0
    );
    if (payload.couponCode) {
      await handleApplyCoupon(payload.couponCode, 'Barranquilla', nextSubtotal);
    }
    setIsCheckoutOpen(true);
  };

  // Capture first-touch attribution (UTM / ttclid / fbclid / landingSlug) & auto-apply ?cupon=CODE
  useEffect(() => {
    if (typeof window === 'undefined') return;
    captureAttributionFromUrl(window.location.search, window.location.pathname);
    const params = new URLSearchParams(window.location.search);
    const urlCoupon = params.get('cupon') || params.get('coupon');
    if (!urlCoupon || !urlCoupon.trim()) return;
    const normalized = urlCoupon.trim().toUpperCase();
    void validateCouponCode(normalized, Math.max(cartSubtotal, 1), 'Barranquilla').then((res) => {
      if (res.ok && res.coupon) {
        setAppliedCoupon(res.coupon);
        showToast(`Cupón ${res.coupon.code} aplicado ✦`);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isProductDiscounted = (p: Product): boolean =>
    Boolean(p.originalPrice) && p.originalPrice! > p.price;

  // Global accent-insensitive search matches across purchasable products
  const allSearchMatches = useMemo(() => {
    if (!searchQuery.trim()) return [];
    return customerProducts.filter((p) => {
      const linkedBrand =
        p.isRecognizedBrand && p.brandId ? brandById.get(p.brandId) : undefined;
      return (
        matchesSearchQuery(p.name, searchQuery) ||
        matchesSearchQuery(p.description || '', searchQuery) ||
        matchesSearchQuery(p.shortDescription || '', searchQuery) ||
        matchesSearchQuery(p.category || '', searchQuery) ||
        matchesSearchQuery(p.subcategory || '', searchQuery) ||
        (linkedBrand ? matchesSearchQuery(linkedBrand.name, searchQuery) : false) ||
        (Array.isArray(p.shades) &&
          p.shades.some((s) => matchesSearchQuery(s.name, searchQuery)))
      );
    });
  }, [customerProducts, searchQuery, brandById]);

  // Pre-category combinable filters (brand & price range)
  const preCategoryFilteredPool = useMemo(() => {
    const baseList = searchQuery.trim() ? allSearchMatches : customerProducts;
    const minVal = minPrice.trim() ? Number(minPrice.replace(/\D/g, '')) : null;
    const maxVal = maxPrice.trim() ? Number(maxPrice.replace(/\D/g, '')) : null;

    return baseList.filter((product) => {
      if (selectedBrandFilter) {
        if (!product.isRecognizedBrand || product.brandId !== selectedBrandFilter) {
          return false;
        }
      }
      if (minVal !== null && Number.isFinite(minVal) && minVal > 0 && product.price < minVal) {
        return false;
      }
      if (maxVal !== null && Number.isFinite(maxVal) && maxVal > 0 && product.price > maxVal) {
        return false;
      }
      return true;
    });
  }, [
    customerProducts,
    allSearchMatches,
    searchQuery,
    selectedBrandFilter,
    minPrice,
    maxPrice,
  ]);

  const matchesByCategory = useMemo(() => {
    return allSearchMatches.reduce((acc, p) => {
      acc[p.category] = (acc[p.category] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
  }, [allSearchMatches]);

  const categoryCounts = useMemo(() => {
    return preCategoryFilteredPool.reduce((acc, p) => {
      acc[p.category] = (acc[p.category] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
  }, [preCategoryFilteredPool]);

  const totalActiveDiscountsCount = useMemo(
    () => customerProducts.filter(isProductDiscounted).length,
    [customerProducts]
  );

  const subcategoryCounts = useMemo(() => {
    if (!activeCategory) return {} as Record<string, number>;
    return preCategoryFilteredPool.reduce((acc, p) => {
      if (p.category === activeCategory && p.subcategory) {
        acc[p.subcategory] = (acc[p.subcategory] || 0) + 1;
      }
      return acc;
    }, {} as Record<string, number>);
  }, [preCategoryFilteredPool, activeCategory]);

  const sortedProducts = useMemo(() => {
    const filtered = preCategoryFilteredPool.filter((product) => {
      if (isDiscountsActive && !isProductDiscounted(product)) {
        return false;
      }
      if (activeCategory && product.category !== activeCategory) return false;
      if (
        activeSubcategory &&
        (product.subcategory || '').toLowerCase() !== activeSubcategory.toLowerCase()
      ) {
        return false;
      }
      return true;
    });

    if (sortBy === 'price_asc') {
      return [...filtered].sort((a, b) => a.price - b.price);
    }
    if (sortBy === 'price_desc') {
      return [...filtered].sort((a, b) => b.price - a.price);
    }
    if (isDiscountsActive) {
      const getSavingsRatio = (p: Product) =>
        p.originalPrice && p.originalPrice > p.price
          ? (p.originalPrice - p.price) / p.originalPrice
          : 0;
      return [...filtered].sort((a, b) => {
        const diff = getSavingsRatio(b) - getSavingsRatio(a);
        if (Math.abs(diff) > 0.0001) return diff;
        const featuredDiff = (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0);
        if (featuredDiff !== 0) return featuredDiff;
        return a.price - b.price;
      });
    }
    // Preserve search relevance order when user is actively searching
    if (searchQuery.trim()) {
      return [...filtered].sort(
        (a, b) => (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0)
      );
    }

    // Default storefront browsing: varied random order per visit (no newest-first clustering,
    // 0 extra Firestore reads, 0 extra layout space, stable across "Ver más productos")
    return [...filtered].sort((a, b) => {
      const featuredDiff = (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0);
      if (featuredDiff !== 0) return featuredDiff;
      return (
        getCatalogShuffleScore(a.id, catalogShuffleSeed) -
        getCatalogShuffleScore(b.id, catalogShuffleSeed)
      );
    });
  }, [
    preCategoryFilteredPool,
    isDiscountsActive,
    activeCategory,
    activeSubcategory,
    sortBy,
    searchQuery,
    catalogShuffleSeed,
  ]);

  // Progressive catalog pagination (15 on 5-column desktop, 12 on mobile/tablet)
  // Automatically resets cleanly whenever view, category, subcategory, search, or any filter changes
  const catalogPaginationResetKey = [
    activeView,
    activeCategory || '',
    activeSubcategory || '',
    isDiscountsActive ? '1' : '0',
    selectedBrandFilter || '',
    minPrice,
    maxPrice,
    searchQuery.trim().toLowerCase(),
    sortBy,
  ].join('|');

  const catalogPagination = useProgressivePagination(
    sortedProducts.length,
    catalogPaginationResetKey
  );

  const visibleProducts = useMemo(
    () => sortedProducts.slice(0, catalogPagination.visibleCount),
    [sortedProducts, catalogPagination.visibleCount]
  );

  const handleResetAllFilters = () => {
    setSelectedBrandFilter(null);
    setMinPrice('');
    setMaxPrice('');
    setSearchQuery('');
    setIsDiscountsActive(false);
    setSortBy('all');
    if (activeView === 'category-detail') {
      setActiveSubcategory(null);
      setActiveSubcategorySlug(null);
      if (activeCategory) {
        pushPath(`/categorias/${getCategorySlug(activeCategory, categories)}`, {
          view: 'category-detail',
          category: activeCategory,
        });
      }
    } else {
      setActiveCategory(null);
      setActiveCategorySlug(null);
      setActiveSubcategory(null);
      setActiveSubcategorySlug(null);
      if (activeView === 'catalog') {
        pushPath('/catalogo', { view: 'catalog' });
      }
    }
  };

  const handleOrderSuccess = (result: CheckoutOrderResult) => {
    handleClearCart();
    setAppliedCoupon(null);
    setIsCheckoutOpen(false);
    setCompletedOrder(result);
    loadData();
  };

  const handleOrderSyncResult = (orderId: string, syncResult: SubmitOrderBackgroundResult) => {
    const serverOrder = syncResult.order;
    const serverTotal = syncResult.serverTotal ?? serverOrder?.total;
    if (typeof serverTotal !== 'number') {
      return;
    }
    setCompletedOrder((current) => {
      if (!current || current.order.id !== orderId) return current;
      const totalChanged = serverTotal !== current.order.total;
      const discountChanged =
        (serverOrder?.discount ?? 0) !== (current.order.discount ?? 0) ||
        (serverOrder?.couponCode ?? '') !== (current.order.couponCode ?? '');
      if (!syncResult.priceMismatch && !totalChanged && !discountChanged) {
        return current;
      }
      const clientQuotedTotal = syncResult.clientQuotedTotal ?? current.order.total;
      const updatedOrder: Order = serverOrder
        ? {
            ...current.order,
            ...serverOrder,
            priceMismatch: Boolean(syncResult.priceMismatch || totalChanged),
            clientQuotedTotal,
          }
        : {
            ...current.order,
            subtotal: syncResult.serverSubtotal ?? current.order.subtotal,
            discount: syncResult.serverDiscount ?? current.order.discount,
            couponCode: syncResult.couponCode ?? current.order.couponCode,
            total: serverTotal,
            shippingCost: Math.max(
              0,
              serverTotal -
                ((syncResult.serverSubtotal ?? current.order.subtotal) -
                  (syncResult.serverDiscount ?? current.order.discount ?? 0))
            ),
            priceMismatch: Boolean(syncResult.priceMismatch || totalChanged),
            clientQuotedTotal,
          };
      const rebuilt = createSafeWhatsAppOrderLink(settings.whatsappNumber, updatedOrder);
      return {
        ...current,
        order: updatedOrder,
        whatsappUrl: rebuilt.whatsappUrl,
        fullMessage: rebuilt.fullMessage,
        isCompact: rebuilt.isCompact,
        ...(totalChanged || syncResult.priceMismatch
          ? {
              priceAdjusted: {
                clientQuotedTotal,
                serverTotal: updatedOrder.total,
              },
            }
          : {}),
      };
    });
  };

  const handleRestoreCompletedCart = () => {
    if (!completedOrder?.itemsBackup?.length) return;
    setCartItems(completedOrder.itemsBackup);
    setCompletedOrder(null);
    setIsCartOpen(true);
    showToast('Productos restaurados en tu bolsa ✦');
  };

  // Search submission navigates to /catalogo?q=... so search results live on the dedicated catalog view
  const handleSearchSubmit = (query: string) => {
    handleNavigateCatalog(query);
  };

  const handleOpenWhatsAppAdvice = () => {
    trackWhatsappAdviceClick({ source_location: 'site_advice' });
    const msg =
      '¡Hola, Dulzara! Me gustaría recibir asesoría personalizada sobre sus productos y tonos.';
    window.open(createWhatsAppUrl(settings.whatsappNumber, msg), '_blank', 'noopener,noreferrer');
  };

  const handleLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    callback: () => void
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    callback();
  };

  const homeFaqs = useMemo(
    () =>
      buildHomeFaqs({
        settings,
        productCount: customerProducts.length,
        brands,
        categories: availableCategories,
      }),
    [settings, customerProducts.length, brands, availableCategories]
  );

  const { categoryFaqs, categoryComparisonTable } = useMemo(() => {
    if (activeView !== 'category-detail' || !activeCategory) {
      return { categoryFaqs: [], categoryComparisonTable: null };
    }
    const matching = customerProducts.filter((p) => {
      if (p.category !== activeCategory) return false;
      if (
        activeSubcategory &&
        (p.subcategory || '').toLowerCase() !== activeSubcategory.toLowerCase()
      ) {
        return false;
      }
      return true;
    });
    return {
      categoryFaqs: buildCategoryFaqs({
        categoryName: activeCategory,
        subcategoryName: activeSubcategory,
        products: matching,
        settings,
      }),
      categoryComparisonTable: buildCategoryComparisonTable(activeCategory, matching),
    };
  }, [activeView, activeCategory, activeSubcategory, customerProducts, settings]);

  // If Admin Panel is opened and user is authenticated
  if (isAdminPanelActive && adminUser) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#FCF8FA] flex flex-col items-center justify-center text-xs text-[#7A4E63] gap-2">
            <span className="w-6 h-6 border-2 border-[#A84B68] border-t-transparent rounded-full animate-spin" />
            <span>Cargando panel administrativo...</span>
          </div>
        }
      >
        <AdminPanel
          user={adminUser}
          onLogout={async () => {
            await authService.logout();
            setAdminUser(null);
            setIsAdminPanelActive(false);
          }}
          onBackToStore={() => setIsAdminPanelActive(false)}
          products={products}
          brands={brands}
          categories={categories}
          orders={orders}
          hasLoadedOrders={ordersSyncMeta.hasLoaded}
          ordersSyncMeta={ordersSyncMeta}
          inventoryMap={inventoryMap}
          settings={settings}
          onRefreshData={loadData}
          onSyncTab={async (tab) => {
            await storeService.syncAdminTab(tab);
            loadData();
          }}
          onLoadOrdersOnly={async () => {
            await storeService.loadAdminOrders({ forceRefresh: true });
            loadData();
          }}
          onFullResyncOrders={async () => {
            await storeService.loadAdminOrders({ forceRefresh: true, fullResync: true });
            loadData();
          }}
          onHideOrders={() => {
            storeService.hideAdminOrders();
            loadData();
          }}
        />
      </Suspense>
    );
  }

  // Reusable Catalog Section Block for Home (/), Catalog (/catalogo), and Category Detail (/categorias/:slug[/subSlug])
  const isStandaloneCatalogOrCategory =
    activeView === 'catalog' || activeView === 'category-detail';

  const activeCategoryObj = activeCategory
    ? categories.find((c) => c.name.toLowerCase() === activeCategory.toLowerCase()) || null
    : null;

  const catalogSubtitle = isDiscountsActive
    ? 'Selección automática de productos con descuento activo. Ahorra en tus favoritos de belleza.'
    : activeCategory
    ? activeCategoryObj?.description || CATEGORY_SEO_MAP[activeCategory]?.subtitle || ''
    : activeView === 'catalog'
    ? 'Explora nuestro catálogo multimarca de maquillaje, skincare y cuidado personal con domicilios rápidos en Barranquilla y Soledad.'
    : '';

  const renderCatalogSection = () => (
    <section
      id="catalogo"
      className={`${
        isStandaloneCatalogOrCategory ? 'py-5 sm:py-8 lg:py-10' : 'py-6 sm:py-9 lg:py-10'
      } max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 space-y-4 sm:space-y-5 scroll-mt-20`}
    >
      {/* Breadcrumbs for standalone /catalogo and /categorias/:slug pages */}
      {isStandaloneCatalogOrCategory && (
        <nav
          aria-label="Ruta de navegación"
          className="flex items-center flex-wrap gap-1.5 text-xs text-[#7A4E63]"
        >
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, handleNavigateHome)}
            className="hover:text-[#A84B68] transition-colors"
          >
            Inicio
          </a>
          <ChevronRight className="w-3.5 h-3.5 text-[#DEC0CA]" aria-hidden="true" />
          {activeView === 'catalog' ? (
            <span className="text-[#592B40] font-medium" aria-current="page">
              {isDiscountsActive ? 'Descuentos' : 'Catálogo'}
            </span>
          ) : (
            <>
              <a
                href="/categorias"
                onClick={(e) => handleLinkClick(e, handleNavigateCategories)}
                className="hover:text-[#A84B68] transition-colors"
              >
                Categorías
              </a>
              {activeCategory && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-[#DEC0CA]" aria-hidden="true" />
                  {activeSubcategory ? (
                    <>
                      <a
                        href={`/categorias/${getCategorySlug(activeCategory, categories)}`}
                        onClick={(e) =>
                          handleLinkClick(e, () => handleSelectCategory(activeCategory, null))
                        }
                        className="hover:text-[#A84B68] transition-colors"
                      >
                        {activeCategory}
                      </a>
                      <ChevronRight
                        className="w-3.5 h-3.5 text-[#DEC0CA]"
                        aria-hidden="true"
                      />
                      <span className="text-[#592B40] font-medium" aria-current="page">
                        {activeSubcategory}
                      </span>
                    </>
                  ) : (
                    <span className="text-[#592B40] font-medium" aria-current="page">
                      {activeCategory}
                    </span>
                  )}
                </>
              )}
            </>
          )}
        </nav>
      )}

      {/* Not-found Category fallback */}
      {activeView === 'category-detail' && hasLoadedCatalog && !activeCategory ? (
        <div className="py-12 text-center bg-[#FFFDFB] rounded-3xl border border-[#DEC0CA]/55 p-8 space-y-4">
          <div className="w-16 h-16 rounded-full bg-[#F7ECEF] flex items-center justify-center mx-auto text-[#A84B68]">
            <Layers className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-serif-brand font-semibold text-[#592B40]">
            Categoría no encontrada
          </h1>
          <p className="text-xs sm:text-sm text-[#7A4E63] max-w-md mx-auto">
            No encontramos esta sección en nuestro catálogo actual. Explora nuestras categorías activas o el catálogo completo.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <a
              href="/categorias"
              onClick={(e) => handleLinkClick(e, handleNavigateCategories)}
              className="btn-dulzara-primary inline-flex items-center justify-center min-h-[38px] px-5 py-2.5 text-xs font-semibold leading-none rounded-full"
            >
              Ver categorías
            </a>
            <a
              href="/catalogo"
              onClick={(e) => handleLinkClick(e, () => handleNavigateCatalog(''))}
              className="btn-dulzara-secondary inline-flex items-center justify-center min-h-[38px] px-5 py-2.5 text-xs font-semibold leading-none rounded-full"
            >
              Ir al catálogo
            </a>
          </div>
        </div>
      ) : (
        <>
          {/* Section Header + Compact Categories & Filters */}
          <div className="space-y-3 sm:space-y-3.5">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-2 sm:gap-3">
              <div className="min-w-0 flex-1">
                <span className="inline-flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A84B68]">
                  <span
                    aria-hidden="true"
                    className="w-4 h-[1.5px] bg-[#A84B68]/70 rounded-full"
                  />
                  <span>
                    {isDiscountsActive
                      ? 'Ofertas Activas'
                      : activeView === 'category-detail'
                      ? 'Colección'
                      : 'Catálogo Oficial'}
                  </span>
                  <span aria-hidden="true" className="text-[10px] font-serif text-[#A84B68]">
                    ✦
                  </span>
                </span>
                {isStandaloneCatalogOrCategory || Boolean(searchQuery) || isDiscountsActive ? (
                  <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif-brand font-semibold text-[#592B40] leading-tight mt-0.5">
                    {isDiscountsActive
                      ? 'Descuentos Especiales'
                      : activeCategory
                      ? activeSubcategory
                        ? `${activeSubcategory} · ${activeCategory}`
                        : activeCategory
                      : 'Catálogo de Maquillaje y Belleza'}
                  </h1>
                ) : (
                  <h2 className="text-2xl sm:text-[26px] lg:text-3xl font-serif-brand font-semibold text-[#592B40] leading-tight mt-0.5">
                    {isDiscountsActive ? 'Descuentos Especiales' : 'Explora el Catálogo'}
                  </h2>
                )}
                {catalogSubtitle && (
                  <p className="text-xs sm:text-sm text-[#7A4E63] mt-1 max-w-2xl">
                    {catalogSubtitle}
                  </p>
                )}
              </div>
            </div>

            {/* Segmented Category & Subcategory Filter Bar (clean, zero visible counters) */}
            <CategoryFilter
              activeCategory={activeCategory}
              onSelectCategory={(cat) =>
                handleSelectCategory(cat, null, {
                  stayOnHomeIfNull: activeView === 'home',
                  scrollTop: false,
                  preserveFilters: true,
                })
              }
              categoryCounts={categoryCounts}
              availableCategories={availableCategories}
              categoryItems={categories}
              activeSubcategory={activeSubcategory}
              onSelectSubcategory={handleSelectSubcategory}
              subcategoryCounts={subcategoryCounts}
            />

            {/* Synchronized Filter Panel & Sort Bar */}
            <CatalogFilterBar
              brands={brands}
              selectedBrandId={selectedBrandFilter}
              onSelectBrand={setSelectedBrandFilter}
              minPrice={minPrice}
              maxPrice={maxPrice}
              onChangeMinPrice={setMinPrice}
              onChangeMaxPrice={setMaxPrice}
              sortBy={sortBy}
              onChangeSortBy={setSortBy}
              isDiscountsActive={isDiscountsActive}
              onToggleDiscounts={handleToggleDiscounts}
              activeSubcategoryLabel={activeSubcategory}
              onClearSubcategory={() => handleSelectSubcategory(null)}
              onResetAllFilters={handleResetAllFilters}
            />

            {/* Search query feedback with cross-category awareness */}
            {searchQuery && (
              <div className="p-3 bg-[#FBF5F7] border border-[#DEC0CA]/55 rounded-2xl text-xs text-[#592B40] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#A84B68] shrink-0" />
                    <span>
                      Resultados para <strong>"{searchQuery}"</strong>:{' '}
                      {isDiscountsActive ? (
                        <strong>{sortedProducts.length} en Descuentos</strong>
                      ) : activeCategory ? (
                        <>
                          <strong>{sortedProducts.length}</strong> en <em>{activeCategory}</em>{' '}
                          {allSearchMatches.length !== sortedProducts.length && (
                            <span className="text-[#7A4E63]">
                              (de <strong>{allSearchMatches.length}</strong> en toda la tienda)
                            </span>
                          )}
                        </>
                      ) : (
                        <strong>{sortedProducts.length} productos en toda la tienda</strong>
                      )}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {(activeCategory || isDiscountsActive) &&
                      allSearchMatches.length > sortedProducts.length && (
                        <button
                          type="button"
                          onClick={() => handleNavigateCatalog(searchQuery)}
                          className="inline-flex items-center justify-center px-2.5 py-1.5 bg-[#FFFDFB] hover:bg-[#F7ECEF] text-[#A84B68] font-semibold leading-none rounded-full border border-[#DEC0CA]/60 hover:border-[#A84B68] transition-colors cursor-pointer text-[11px]"
                        >
                          Ver todos ({allSearchMatches.length})
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        if (activeView === 'catalog') {
                          pushPath('/catalogo', { view: 'catalog' });
                        }
                      }}
                      className="text-[#A84B68] hover:text-[#8F3B56] font-semibold hover:underline cursor-pointer text-[11px]"
                    >
                      Limpiar búsqueda
                    </button>
                  </div>
                </div>

                {activeCategory && sortedProducts.length === 0 && allSearchMatches.length > 0 && (
                  <div className="pt-2 border-t border-[#DEC0CA]/40 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="text-[#7A4E63]">
                      No hay coincidencias en <strong>{activeCategory}</strong>, pero sí encontramos en:
                    </span>
                    {Object.keys(matchesByCategory).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => handleSelectCategory(cat, null, { scrollTop: false })}
                        className="btn-dulzara-primary inline-flex items-center justify-center px-2.5 py-1 rounded-full font-medium leading-none cursor-pointer"
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Catalog Grid with Progressive Pagination */}
          {products.length === 0 && !hasLoadedBrands ? (
            <div
              aria-busy="true"
              aria-label="Cargando catálogo de Dulzara"
              className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-3.5 md:gap-4 pb-2"
            >
              {Array.from({ length: 10 }).map((_, idx) => (
                <div
                  key={idx}
                  className="bg-[#FFFDFB] rounded-2xl border border-[#DEC0CA]/45 overflow-hidden animate-pulse"
                >
                  <div className="aspect-square bg-[#F7ECEF]" />
                  <div className="p-3 space-y-2">
                    <div className="h-2.5 w-16 rounded-full bg-[#F7ECEF]" />
                    <div className="h-3.5 w-5/6 rounded-full bg-[#F7ECEF]" />
                    <div className="h-3 w-2/3 rounded-full bg-[#FBF5F7]" />
                    <div className="pt-2 flex items-center justify-between">
                      <div className="h-4 w-16 rounded-full bg-[#F7ECEF]" />
                      <div className="w-9 h-9 rounded-full bg-[#F7ECEF]" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : sortedProducts.length === 0 ? (
            <div className="py-12 sm:py-14 text-center space-y-4 bg-[#FFFDFB] rounded-3xl border border-[#DEC0CA]/50 p-6 sm:p-8 shadow-xs">
              {isDiscountsActive && totalActiveDiscountsCount === 0 ? (
                <div className="space-y-3.5 max-w-md mx-auto">
                  <div className="w-14 h-14 rounded-full bg-[#F7ECEF] border border-[#DEC0CA]/55 flex items-center justify-center mx-auto text-[#A84B68]">
                    <Percent className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-lg sm:text-xl font-serif-brand font-semibold text-[#592B40]">
                      Por ahora no tenemos descuentos activos
                    </h3>
                    <p className="text-xs sm:text-sm text-[#7A4E63] leading-relaxed">
                      Estamos preparando nuevas sorpresas especiales para ti. Mientras tanto, explora el catálogo completo y descubre tus favoritos de belleza.
                    </p>
                  </div>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        handleSelectCategory(null, null, {
                          stayOnHomeIfNull: activeView === 'home',
                          scrollTop: false,
                        })
                      }
                      className="btn-dulzara-primary inline-flex items-center justify-center min-h-[40px] px-6 py-2.5 text-xs sm:text-sm font-semibold leading-none rounded-full cursor-pointer"
                    >
                      Explorar todo el catálogo
                    </button>
                  </div>
                </div>
              ) : isDiscountsActive ? (
                <div className="space-y-3 max-w-sm mx-auto">
                  <div className="w-14 h-14 rounded-full bg-[#F7ECEF] flex items-center justify-center mx-auto text-[#A84B68]">
                    <Percent className="w-6 h-6" />
                  </div>
                  <h3 className="text-lg font-serif-brand font-semibold text-[#592B40]">
                    Sin descuentos con ese filtro
                  </h3>
                  <p className="text-xs text-[#7A4E63]">
                    Prueba limpiando la categoría, marca, rango de precio o búsqueda para ver todos los productos con descuento disponibles.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCategory(null);
                      setActiveCategorySlug(null);
                      setActiveSubcategory(null);
                      setActiveSubcategorySlug(null);
                      setSelectedBrandFilter(null);
                      setMinPrice('');
                      setMaxPrice('');
                      setSearchQuery('');
                      if (activeView === 'category-detail') {
                        setActiveView('catalog');
                        pushPath('/catalogo', { view: 'catalog' });
                      }
                    }}
                    className="btn-dulzara-primary mt-1 inline-flex items-center justify-center min-h-[38px] px-5 py-2.5 text-xs font-semibold leading-none rounded-full cursor-pointer"
                  >
                    Ver todos los descuentos
                  </button>
                </div>
              ) : activeCategory && allSearchMatches.length > 0 ? (
                <div className="space-y-3 max-w-md mx-auto">
                  <div className="w-14 h-14 rounded-full bg-[#F7ECEF] flex items-center justify-center mx-auto text-[#A84B68]">
                    <Sparkles className="w-7 h-7" />
                  </div>
                  <h3 className="text-lg font-serif-brand font-semibold text-[#592B40]">
                    ¿Buscabas "{searchQuery}" en otra sección?
                  </h3>
                  <p className="text-xs text-[#7A4E63]">
                    No encontramos "{searchQuery}" dentro de <strong>{activeCategory}</strong>, pero sí tenemos opciones disponibles en otras secciones:
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {Object.keys(matchesByCategory).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => handleSelectCategory(cat, null, { scrollTop: false })}
                        className="inline-flex items-center justify-center px-3.5 py-2 bg-[#F7ECEF] hover:bg-[#E6C1CC]/45 text-[#592B40] text-xs font-semibold leading-none rounded-xl border border-[#DEC0CA]/60 transition-colors cursor-pointer"
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => handleNavigateCatalog(searchQuery)}
                      className="btn-dulzara-primary inline-flex items-center justify-center min-h-[38px] px-5 py-2.5 text-xs font-semibold leading-none rounded-full cursor-pointer"
                    >
                      Ver resultados en toda la tienda
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 max-w-sm mx-auto">
                  <div className="w-14 h-14 rounded-full bg-[#F7ECEF] flex items-center justify-center mx-auto text-[#A84B68]">
                    <Sparkles className="w-7 h-7" />
                  </div>
                  <h3 className="text-lg font-serif-brand font-semibold text-[#592B40]">
                    No encontramos productos con ese criterio
                  </h3>
                  <p className="text-xs text-[#7A4E63]">
                    Prueba seleccionando otra categoría o limpiando los filtros activos.
                  </p>
                  <button
                    type="button"
                    onClick={handleResetAllFilters}
                    className="btn-dulzara-primary mt-1 inline-flex items-center justify-center min-h-[38px] px-5 py-2.5 text-xs font-semibold leading-none rounded-full cursor-pointer"
                  >
                    Restablecer filtros
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="pb-2">
              <div
                id="grid-productos"
                key={`${activeView}-${isDiscountsActive ? 'discounts' : activeCategory || 'all'}-${activeSubcategory || 'all'}`}
                className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-3.5 md:gap-4 animate-in fade-in slide-in-from-bottom-1 duration-300"
              >
                {visibleProducts.map((product, index) => {
                  const linkedBrand =
                    product.isRecognizedBrand && product.brandId
                      ? brandById.get(product.brandId)
                      : undefined;
                  const isNewlyRevealed =
                    catalogPagination.revealedBatchStart >= 0 &&
                    index >= catalogPagination.revealedBatchStart;
                  const staggerDelayMs = isNewlyRevealed
                    ? Math.min((index - catalogPagination.revealedBatchStart) * 32, 320)
                    : 0;
                  return (
                    <div
                      key={product.id}
                      className={isNewlyRevealed ? 'h-full animate-dulzara-batch-reveal' : 'h-full'}
                      style={
                        isNewlyRevealed
                          ? { animationDelay: `${staggerDelayMs}ms` }
                          : undefined
                      }
                    >
                      <ProductCard
                        product={product}
                        brandName={linkedBrand?.name}
                        onAddToCart={(p, shade) => handleAddToCart(p, 1, shade)}
                        onOpenProduct={handleOpenProductPage}
                        onQuickView={setQuickViewProduct}
                        isItemInCart={inCartProductIds.has(product.id)}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Boutique Progressive Pagination Footer */}
              <CatalogPaginationFooter
                visibleCount={visibleProducts.length}
                totalCount={sortedProducts.length}
                pageStep={catalogPagination.pageStep}
                remainingCount={catalogPagination.remainingCount}
                nextBatchSize={catalogPagination.nextBatchSize}
                progressPercent={catalogPagination.progressPercent}
                onLoadMore={catalogPagination.loadMore}
                scrollTopElementId="catalogo"
                scrollTopLabel="Volver al inicio del catálogo"
              />
            </div>
          )}
        </>
      )}
    </section>
  );

  return (
    <div className="min-h-screen overflow-x-clip bg-transparent text-[#592B40] font-sans flex flex-col selection:bg-[#EAD0D9] selection:text-[#592B40]">
      {/* Toast feedback */}
      {toastMessage && (
        <aside
          role="status"
          aria-live="polite"
          className={`fixed top-20 sm:top-22 left-1/2 -translate-x-1/2 sm:left-auto sm:right-6 sm:translate-x-0 z-50 w-[92vw] max-w-md sm:w-auto sm:max-w-lg bg-[#FFFDFB]/98 backdrop-blur-md text-[#592B40] border border-[#DEC0CA]/60 px-3.5 sm:px-4 py-2.5 shadow-lg flex items-center justify-between gap-3 animate-dulzara-toast ${
            toastType === 'stock-limit' ? 'rounded-2xl' : 'rounded-full'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-5 h-5 rounded-full bg-[#F7ECEF] text-[#A84B68] flex items-center justify-center shrink-0">
              <span className="text-xs font-serif leading-none" aria-hidden="true">
                ✦
              </span>
            </div>
            <p
              className={`text-xs font-medium text-[#592B40] ${
                toastType === 'stock-limit' ? 'leading-snug whitespace-normal' : 'truncate'
              }`}
            >
              {toastMessage}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setToastMessage(null);
              setIsCartOpen(true);
            }}
            className="btn-dulzara-primary shrink-0 inline-flex items-center justify-center px-3 py-1.5 rounded-full text-[11px] font-semibold leading-none active:scale-95 whitespace-nowrap cursor-pointer"
          >
            Ver bolsa
          </button>
        </aside>
      )}

      {/* Top Navbar */}
      <Navbar
        cartCount={cartCount}
        cartSubtotal={cartSubtotal}
        onOpenCart={() => setIsCartOpen(true)}
        onOpenAdmin={() => {
          if (adminUser) {
            setIsAdminPanelActive(true);
          } else {
            setIsAdminLoginOpen(true);
          }
        }}
        isAdminLoggedIn={!!adminUser}
        onNavigateHome={handleNavigateHome}
        onNavigateCatalog={() => handleNavigateCatalog('')}
        onNavigateCategories={handleNavigateCategories}
        onNavigateCategory={(cat, sub) => {
          setSearchQuery('');
          handleSelectCategory(cat, sub || null, { scrollTop: true });
        }}
        activeCategory={activeCategory}
        categories={categories}
        activeView={activeView}
        onNavigateBrands={handleNavigateBrands}
        onSelectBrand={handleNavigateBrand}
        brands={brands}
        onSearchChange={setSearchQuery}
        searchQuery={searchQuery}
        products={customerProducts}
        onSelectProduct={handleOpenProductPage}
        onSearchSubmit={handleSearchSubmit}
      />

      {/* Main Storefront Area */}
      <main className="flex-1">
        {activeView === 'brands' ? (
          <Suspense fallback={<PageLoaderFallback />}>
            <BrandsView
              brands={brands}
              customerProducts={customerProducts}
              hasLoadedBrands={hasLoadedBrands}
              onSelectBrand={handleNavigateBrand}
              onNavigateHome={handleNavigateHome}
            />
          </Suspense>
        ) : activeView === 'brand-detail' ? (
          <Suspense fallback={<PageLoaderFallback />}>
            <BrandDetailView
              brand={selectedBrand}
              hasLoadedBrands={hasLoadedBrands}
              customerProducts={customerProducts}
              categories={categories}
              settings={settings}
              inCartProductIds={inCartProductIds}
              onAddToCart={(p, shade) => handleAddToCart(p, 1, shade)}
              onOpenProduct={handleOpenProductPage}
              onQuickView={setQuickViewProduct}
              onNavigateBrands={handleNavigateBrands}
              onNavigateHome={handleNavigateHome}
            />
          </Suspense>
        ) : activeView === 'landing' && activeLandingSlug ? (
          <Suspense fallback={<PageLoaderFallback />}>
            <LandingPageView
              slug={activeLandingSlug}
              products={customerProducts}
              settings={settings}
              appliedCoupon={appliedCoupon}
              onOneTapOrder={handleLandingOneTapOrder}
              onNavigateCatalog={() => handleNavigateCatalog('')}
            />
          </Suspense>
        ) : activeView === 'semantic-hub' && activeHubSlug ? (
          <Suspense fallback={<PageLoaderFallback />}>
            <SemanticHubView
              hubSlug={activeHubSlug}
              customerProducts={customerProducts}
              brands={brands}
              brandById={brandById}
              categories={categories}
              settings={settings}
              inCartProductIds={inCartProductIds}
              onAddToCart={(p, shade) => handleAddToCart(p, 1, shade)}
              onOpenProduct={handleOpenProductPage}
              onQuickView={setQuickViewProduct}
              onNavigateHome={handleNavigateHome}
              onNavigateCatalog={() => handleNavigateCatalog('')}
              onNavigateCategories={handleNavigateCategories}
              onNavigateBrands={handleNavigateBrands}
              onNavigateHub={handleNavigateHub}
              onOpenWhatsAppAdvice={handleOpenWhatsAppAdvice}
            />
          </Suspense>
        ) : activeView === 'categories' ? (
          <Suspense fallback={<PageLoaderFallback />}>
            <CategoriesView
              categories={categories}
              customerProducts={customerProducts}
              onNavigateHome={handleNavigateHome}
              onNavigateCatalog={() => handleNavigateCatalog('')}
              onSelectCategory={(cat, sub) =>
                handleSelectCategory(cat, sub || null, { scrollTop: true })
              }
            />
          </Suspense>
        ) : activeView === 'product-detail' ? (
          <Suspense fallback={<PageLoaderFallback />}>
            <ProductPageView
              product={activeProduct}
              hasLoadedCatalog={hasLoadedCatalog}
              brand={activeProductBrand}
              brandsById={brandById}
              categories={categories}
              customerProducts={customerProducts}
              inCartProductIds={inCartProductIds}
              settings={settings}
              onAddToCart={handleAddToCart}
              onOpenProduct={handleOpenProductPage}
              onQuickView={setQuickViewProduct}
              onNavigateHome={handleNavigateHome}
              onNavigateCatalog={() => handleNavigateCatalog('')}
              onNavigateBack={handleReturnFromProduct}
              backLabel={productReturnOrigin?.label}
              backHref={productReturnOrigin?.path}
              onNavigateCategories={handleNavigateCategories}
              onNavigateCategory={(cat, sub) =>
                handleSelectCategory(cat, sub || null, { scrollTop: true })
              }
              onNavigateBrand={handleNavigateBrand}
              onNavigateHub={handleNavigateHub}
            />
          </Suspense>
        ) : isStandaloneCatalogOrCategory ? (
          <>
            {renderCatalogSection()}
            {activeView === 'category-detail' && !searchQuery && categoryFaqs.length > 0 && (
              <AeoFaqSection
                title={`Preguntas frecuentes sobre ${activeSubcategory || activeCategory} en Dulzara`}
                subtitle="Stock real en vivo, precios en COP y domicilios en Barranquilla y Soledad."
                faqs={categoryFaqs}
                comparisonTable={categoryComparisonTable}
              />
            )}
          </>
        ) : (
          <>
            {/* Editorial Hero Banner */}
            <HeroBanner
              settings={settings}
              onExploreClick={() => {
                const el = document.getElementById('catalogo');
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              onOpenWhatsAppAdvice={handleOpenWhatsAppAdvice}
            />

            {/* Store Trust & Perks Strip — Compact & Balanced on Mobile and Desktop */}
            <section className="bg-[#FFFDFB] border-y border-[#DEC0CA]/40 py-2.5 sm:py-3.5">
              <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5 sm:gap-3.5">
                  <div className="h-full flex items-center gap-2 sm:gap-3 px-2.5 py-2 sm:px-3.5 sm:py-2.5 rounded-xl sm:rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/45">
                    <div className="w-7 h-7 sm:w-8.5 sm:h-8.5 rounded-full bg-[#F7ECEF] flex items-center justify-center shrink-0 text-[#A84B68]">
                      <Truck className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[11px] sm:text-xs font-semibold text-[#592B40] leading-tight">
                        <span className="sm:hidden">Barranquilla y Soledad</span>
                        <span className="hidden sm:inline">Domicilios Barranquilla y Soledad</span>
                      </h3>
                      <p className="text-[10px] sm:text-[11px] text-[#7A4E63] leading-tight mt-0.5 truncate">
                        Gratis desde{' '}
                        <span className="whitespace-nowrap font-medium">
                          {formatCOP(settings.freeShippingThreshold).replace('$ ', '$')}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="h-full flex items-center gap-2 sm:gap-3 px-2.5 py-2 sm:px-3.5 sm:py-2.5 rounded-xl sm:rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/45">
                    <div className="w-7 h-7 sm:w-8.5 sm:h-8.5 rounded-full bg-[#E8F3EC] flex items-center justify-center shrink-0 text-[#215B44]">
                      <MessageCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[11px] sm:text-xs font-semibold text-[#592B40] leading-tight truncate">
                        Pedido por WhatsApp
                      </h3>
                      <p className="text-[10px] sm:text-[11px] text-[#7A4E63] leading-tight mt-0.5 truncate">
                        Atención rápida
                      </p>
                    </div>
                  </div>

                  <div className="h-full flex items-center gap-2 sm:gap-3 px-2.5 py-2 sm:px-3.5 sm:py-2.5 rounded-xl sm:rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/45">
                    <div className="w-7 h-7 sm:w-8.5 sm:h-8.5 rounded-full bg-[#F7ECEF] flex items-center justify-center shrink-0 text-[#A84B68]">
                      <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[11px] sm:text-xs font-semibold text-[#592B40] leading-tight truncate">
                        100% Original
                      </h3>
                      <p className="text-[10px] sm:text-[11px] text-[#7A4E63] leading-tight mt-0.5 truncate">
                        Fórmulas seguras
                      </p>
                    </div>
                  </div>

                  <div className="h-full flex items-center gap-2 sm:gap-3 px-2.5 py-2 sm:px-3.5 sm:py-2.5 rounded-xl sm:rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/45">
                    <div className="w-7 h-7 sm:w-8.5 sm:h-8.5 rounded-full bg-[#F7ECEF] flex items-center justify-center shrink-0 text-[#A84B68]">
                      <Gift className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[11px] sm:text-xs font-semibold text-[#592B40] leading-tight truncate">
                        Empaque de Regalo
                      </h3>
                      <p className="text-[10px] sm:text-[11px] text-[#7A4E63] leading-tight mt-0.5 truncate">
                        Cada pedido perfumado
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Strategic Homepage Brands Showcase Section */}
            {!searchQuery && brands.length > 0 && (
              <HomeBrandsShowcase
                brands={brands}
                onSelectBrand={handleNavigateBrand}
                onNavigateBrands={handleNavigateBrands}
              />
            )}

            {/* Full Interactive Catalog on Home */}
            {renderCatalogSection()}

            {/* Answer-First AEO FAQs (visible H2 questions + direct answers, zero FAQPage JSON-LD) */}
            {!searchQuery && homeFaqs.length > 0 && (
              <AeoFaqSection
                title="Preguntas frecuentes sobre Dulzara"
                subtitle="Todo sobre entregas en Barranquilla y Soledad, marcas originales y asesoría de tonos."
                faqs={homeFaqs}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Floating Quick-Bag Bar */}
      {cartCount > 0 &&
        activeView !== 'landing' &&
        !isCartOpen &&
        !isCheckoutOpen &&
        !quickViewProduct &&
        !completedOrder && (
          <div className="fixed bottom-3.5 inset-x-3 z-40 sm:hidden animate-dulzara-pop">
            <button
              type="button"
              onClick={() => setIsCartOpen(true)}
              className="w-full bg-[#4A2334]/95 hover:bg-[#3A1B29] backdrop-blur-md text-[#FFFDFB] border border-[#DEC0CA]/45 rounded-full px-3.5 py-2.5 shadow-lg flex items-center justify-between gap-2 active:scale-98 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <div className="relative w-7 h-7 rounded-full bg-[#A84B68] flex items-center justify-center shrink-0">
                  <ShoppingBag className="w-3.5 h-3.5 text-white" />
                  <span className="absolute -top-1 -right-1 bg-[#FFFDFB] text-[#592B40] text-[9px] font-bold leading-none w-3.5 h-3.5 rounded-full flex items-center justify-center tabular-nums">
                    {cartCount}
                  </span>
                </div>
                <div className="text-left min-w-0">
                  <span className="text-xs font-bold block leading-tight tabular-nums truncate">
                    {formatCOP(cartPricing.merchandiseNet)}
                  </span>
                  <span className="text-[10px] text-[#E6C1CC] block leading-tight truncate">
                    {cartPricing.qualifiesFreeShipping
                      ? '¡Envío gratis desbloqueado! ✦'
                      : `Faltan ${formatCOP(
                          cartPricing.freeShippingRemaining
                        )} para envío gratis`}
                  </span>
                </div>
              </div>
              <span className="btn-dulzara-primary shrink-0 inline-flex items-center justify-center text-[11px] font-semibold leading-none px-3 py-1.5 rounded-full">
                Ver bolsa
              </span>
            </button>
          </div>
        )}

      {/* Footer */}
      <Footer
        settings={settings}
        onOpenAdmin={() => {
          if (adminUser) {
            setIsAdminPanelActive(true);
          } else {
            setIsAdminLoginOpen(true);
          }
        }}
        onFilterCategory={(cat) => handleSelectCategory(cat, null, { scrollTop: true })}
        availableCategories={availableCategories}
        categories={categories}
        brands={brands}
        onNavigateCatalog={() => handleNavigateCatalog('')}
        onNavigateCategories={handleNavigateCategories}
        onNavigateBrands={handleNavigateBrands}
        onSelectBrand={handleNavigateBrand}
        onNavigateHub={handleNavigateHub}
      />

      {/* Optional Desktop Quick-View Modal (does not overwrite standalone URLs) */}
      {quickViewProduct && (
        <Suspense fallback={null}>
          <ProductDetailModal
            product={quickViewProduct}
            brand={quickViewProductBrand}
            onNavigateBrand={handleNavigateBrand}
            onOpenFullPage={handleOpenProductPage}
            onClose={() => setQuickViewProduct(null)}
            onAddToCart={handleAddToCart}
            whatsappNumber={settings.whatsappNumber}
          />
        </Suspense>
      )}

      {isCartOpen && (
        <Suspense fallback={null}>
          <CartDrawer
            isOpen={isCartOpen}
            onClose={() => setIsCartOpen(false)}
            items={cartItems}
            onUpdateQuantity={handleUpdateQuantity}
            onRemoveItem={handleRemoveFromCart}
            onProceedToCheckout={() => setIsCheckoutOpen(true)}
            freeShippingThreshold={settings.freeShippingThreshold}
            settings={settings}
            appliedCoupon={appliedCoupon}
            onApplyCoupon={(code) => handleApplyCoupon(code)}
            onRemoveCoupon={handleRemoveCoupon}
          />
        </Suspense>
      )}

      {isCheckoutOpen && (
        <Suspense fallback={null}>
          <CheckoutModal
            isOpen={isCheckoutOpen}
            onClose={() => setIsCheckoutOpen(false)}
            items={cartItems}
            settings={settings}
            appliedCoupon={appliedCoupon}
            onApplyCoupon={(code, city) => handleApplyCoupon(code, city)}
            onRemoveCoupon={handleRemoveCoupon}
            attribution={getStoredAttribution()}
            onOrderSuccess={handleOrderSuccess}
            onOrderSyncResult={handleOrderSyncResult}
          />
        </Suspense>
      )}

      {completedOrder && (
        <Suspense fallback={null}>
          <OrderConfirmationModal
            order={completedOrder.order}
            whatsappUrl={completedOrder.whatsappUrl}
            fullMessage={completedOrder.fullMessage}
            isCompact={completedOrder.isCompact}
            priceAdjusted={completedOrder.priceAdjusted}
            onRestoreCart={
              completedOrder.itemsBackup.length > 0 ? handleRestoreCompletedCart : undefined
            }
            onClose={() => setCompletedOrder(null)}
          />
        </Suspense>
      )}

      {isAdminLoginOpen && (
        <Suspense fallback={null}>
          <AdminLoginModal
            isOpen={isAdminLoginOpen}
            onClose={() => setIsAdminLoginOpen(false)}
            onLoginSuccess={(user) => {
              setAdminUser(user);
              setIsAdminPanelActive(true);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
