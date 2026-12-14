import { useState, useEffect, useRef, useMemo, lazy, Suspense } from 'react';
import {
  MessageCircle,
  Truck,
  ShieldCheck,
  Gift,
  Sparkles,
  ShoppingBag,
  ChevronRight,
  ChevronDown,
  ArrowUp,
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
} from './types/store';
import { storeService } from './services/storeService';
import { authService, AdminUser } from './services/authService';
import {
  formatCOP,
  createWhatsAppUrl,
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
import { ProductDetailModal } from './components/ProductDetailModal';
import { CartDrawer } from './components/CartDrawer';
import { CheckoutModal } from './components/CheckoutModal';
import { OrderConfirmationModal } from './components/OrderConfirmationModal';
import { Footer } from './components/Footer';

// Lazy load standalone route views & admin modules to keep initial mobile JS bundle lean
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
const AdminLoginModal = lazy(() =>
  import('./components/AdminLoginModal').then((m) => ({ default: m.AdminLoginModal }))
);
const AdminPanel = lazy(() =>
  import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel }))
);

const PageLoaderFallback = () => (
  <div className="py-20 flex flex-col items-center justify-center text-xs text-[#382A30]/70 gap-2.5">
    <span className="w-6 h-6 border-2 border-[#B9788B] border-t-transparent rounded-full animate-spin" />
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
    isDiscountsActive: boolean;
    searchQuery: string;
    scrollY: number;
    label: string;
  } | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<{
    order: Order;
    whatsappUrl: string;
  } | null>(null);

  // Progressive catalog pagination (15 on 5-column desktop, 12 on 2/3-column mobile & tablet for balanced rows)
  const getCatalogPageStep = () =>
    typeof window !== 'undefined' && window.innerWidth >= 1024 ? 15 : 12;
  const [catalogPageStep, setCatalogPageStep] = useState<number>(getCatalogPageStep);
  const [visibleCatalogCount, setVisibleCatalogCount] = useState<number>(getCatalogPageStep);
  const [revealedBatchStart, setRevealedBatchStart] = useState<number>(-1);

  // Admin View State
  const [adminUser, setAdminUser] = useState<AdminUser | null>(authService.getCurrentUser());
  const [isAdminLoginOpen, setIsAdminLoginOpen] = useState(false);
  const [isAdminPanelActive, setIsAdminPanelActive] = useState(false);

  useEffect(() => {
    const handleResize = () => {
      const nextStep = getCatalogPageStep();
      setCatalogPageStep((prevStep) => {
        if (prevStep !== nextStep) {
          setVisibleCatalogCount((prevCount) =>
            prevCount <= prevStep ? nextStep : prevCount
          );
        }
        return nextStep;
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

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
    clearDiscountsFilter();
    setQuickViewProduct(null);
    setSearchQuery('');
    pushPath('/categorias', { view: 'categories' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
    clearDiscountsFilter();
    setQuickViewProduct(null);
    setSearchQuery('');
    pushPath(`/marcas/${slug}`, { view: 'brand-detail', brandSlug: slug });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenProductPage = (product: Product) => {
    // Remember exact view, filters, and scroll position when leaving catalog/category/brand/home
    if (activeView !== 'product-detail') {
      const originLabel =
        activeView === 'brand-detail' && selectedBrand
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

  // Reset progressive pagination cleanly whenever catalog filters or views change
  useEffect(() => {
    setVisibleCatalogCount(catalogPageStep);
    setRevealedBatchStart(-1);
  }, [
    activeView,
    activeCategory,
    activeSubcategory,
    isDiscountsActive,
    selectedBrandFilter,
    minPrice,
    maxPrice,
    searchQuery,
    sortBy,
    catalogPageStep,
  ]);

  const visibleProducts = useMemo(
    () => sortedProducts.slice(0, visibleCatalogCount),
    [sortedProducts, visibleCatalogCount]
  );
  const remainingProductsCount = Math.max(0, sortedProducts.length - visibleProducts.length);
  const nextLoadBatchSize = Math.min(catalogPageStep, remainingProductsCount);
  const catalogProgressPercent =
    sortedProducts.length > 0
      ? Math.min(100, Math.round((visibleProducts.length / sortedProducts.length) * 100))
      : 100;

  const handleLoadMoreProducts = () => {
    setRevealedBatchStart(visibleProducts.length);
    setVisibleCatalogCount((prev) => prev + catalogPageStep);
  };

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
    }
  };

  const handleOrderSuccess = (order: Order, whatsappUrl: string) => {
    handleClearCart();
    setIsCheckoutOpen(false);
    setCompletedOrder({ order, whatsappUrl });
    loadData();
  };

  // Search submission navigates to /catalogo?q=... so search results live on the dedicated catalog view
  const handleSearchSubmit = (query: string) => {
    handleNavigateCatalog(query);
  };

  const handleOpenWhatsAppAdvice = () => {
    const msg =
      '¡Hola equipo Dulzara! Me gustaría recibir asesoría personalizada sobre sus productos y tonos.';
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

  // If Admin Panel is opened and user is authenticated
  if (isAdminPanelActive && adminUser) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#FFFDF9] flex flex-col items-center justify-center text-xs text-[#382A30]/70 gap-2">
            <span className="w-6 h-6 border-2 border-[#B9788B] border-t-transparent rounded-full animate-spin" />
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
          inventoryMap={inventoryMap}
          settings={settings}
          onRefreshData={loadData}
          onSyncFromCloud={async () => {
            await storeService.syncAdminData(true);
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
          className="flex items-center flex-wrap gap-1.5 text-xs text-[#382A30]/60"
        >
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, handleNavigateHome)}
            className="hover:text-[#B9788B] transition-colors"
          >
            Inicio
          </a>
          <ChevronRight className="w-3.5 h-3.5 text-[#E8BFCB]" aria-hidden="true" />
          {activeView === 'catalog' ? (
            <span className="text-[#382A30] font-medium" aria-current="page">
              {isDiscountsActive ? 'Descuentos' : 'Catálogo'}
            </span>
          ) : (
            <>
              <a
                href="/categorias"
                onClick={(e) => handleLinkClick(e, handleNavigateCategories)}
                className="hover:text-[#B9788B] transition-colors"
              >
                Categorías
              </a>
              {activeCategory && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-[#E8BFCB]" aria-hidden="true" />
                  {activeSubcategory ? (
                    <>
                      <a
                        href={`/categorias/${getCategorySlug(activeCategory, categories)}`}
                        onClick={(e) =>
                          handleLinkClick(e, () => handleSelectCategory(activeCategory, null))
                        }
                        className="hover:text-[#B9788B] transition-colors"
                      >
                        {activeCategory}
                      </a>
                      <ChevronRight
                        className="w-3.5 h-3.5 text-[#E8BFCB]"
                        aria-hidden="true"
                      />
                      <span className="text-[#382A30] font-medium" aria-current="page">
                        {activeSubcategory}
                      </span>
                    </>
                  ) : (
                    <span className="text-[#382A30] font-medium" aria-current="page">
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
        <div className="py-12 text-center bg-white rounded-3xl border border-[#E8BFCB]/60 p-8 space-y-4">
          <div className="w-16 h-16 rounded-full bg-[#F7E5E9] flex items-center justify-center mx-auto text-[#B9788B]">
            <Layers className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-serif-brand font-semibold text-[#382A30]">
            Categoría no encontrada
          </h1>
          <p className="text-xs sm:text-sm text-[#382A30]/70 max-w-md mx-auto">
            No encontramos esta sección en nuestro catálogo actual. Explora nuestras categorías activas o el catálogo completo.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <a
              href="/categorias"
              onClick={(e) => handleLinkClick(e, handleNavigateCategories)}
              className="px-5 py-2.5 bg-[#B9788B] hover:bg-[#a6687a] text-white text-xs font-semibold rounded-full transition-colors"
            >
              Ver categorías
            </a>
            <a
              href="/catalogo"
              onClick={(e) => handleLinkClick(e, () => handleNavigateCatalog(''))}
              className="px-5 py-2.5 bg-white hover:bg-[#F7E5E9]/60 text-[#382A30] border border-[#E8BFCB] text-xs font-semibold rounded-full transition-colors"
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
                <span className="inline-flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#B9788B]">
                  <span
                    aria-hidden="true"
                    className="w-4 h-[1.5px] bg-[#B9788B]/60 rounded-full"
                  />
                  <span>
                    {isDiscountsActive
                      ? 'Ofertas Activas'
                      : activeView === 'category-detail'
                      ? 'Colección'
                      : 'Catálogo Oficial'}
                  </span>
                  <span aria-hidden="true" className="text-[10px] font-serif text-[#B9788B]">
                    ✦
                  </span>
                </span>
                {isStandaloneCatalogOrCategory ? (
                  <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif-brand font-semibold text-[#382A30] leading-tight mt-0.5">
                    {isDiscountsActive
                      ? 'Descuentos Especiales'
                      : activeCategory
                      ? activeSubcategory
                        ? `${activeSubcategory} · ${activeCategory}`
                        : activeCategory
                      : 'Catálogo de Maquillaje y Belleza'}
                  </h1>
                ) : (
                  <h2 className="text-2xl sm:text-[26px] lg:text-3xl font-serif-brand font-semibold text-[#382A30] leading-tight mt-0.5">
                    {isDiscountsActive ? 'Descuentos Especiales' : 'Explora el Catálogo'}
                  </h2>
                )}
                {catalogSubtitle && (
                  <p className="text-xs sm:text-sm text-[#382A30]/70 mt-1 max-w-2xl">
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
              <div className="p-3 bg-[#F7E5E9]/55 border border-[#E8BFCB]/75 rounded-2xl text-xs text-[#382A30] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#B9788B] shrink-0" />
                    <span>
                      Resultados para <strong>"{searchQuery}"</strong>:{' '}
                      {isDiscountsActive ? (
                        <strong>{sortedProducts.length} en Descuentos</strong>
                      ) : activeCategory ? (
                        <>
                          <strong>{sortedProducts.length}</strong> en <em>{activeCategory}</em>{' '}
                          {allSearchMatches.length !== sortedProducts.length && (
                            <span className="text-[#382A30]/70">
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
                          onClick={() => handleNavigateCatalog(searchQuery)}
                          className="px-2.5 py-1 bg-white hover:bg-[#F7E5E9] text-[#B9788B] font-semibold rounded-full border border-[#E8BFCB] transition-colors cursor-pointer text-[11px]"
                        >
                          Ver todos ({allSearchMatches.length})
                        </button>
                      )}
                    <button
                      onClick={() => {
                        setSearchQuery('');
                        if (activeView === 'catalog') {
                          pushPath('/catalogo', { view: 'catalog' });
                        }
                      }}
                      className="text-[#B9788B] font-semibold hover:underline cursor-pointer text-[11px]"
                    >
                      Limpiar búsqueda
                    </button>
                  </div>
                </div>

                {activeCategory && sortedProducts.length === 0 && allSearchMatches.length > 0 && (
                  <div className="pt-2 border-t border-[#E8BFCB]/50 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="text-[#382A30]/80">
                      No hay coincidencias en <strong>{activeCategory}</strong>, pero sí encontramos en:
                    </span>
                    {Object.keys(matchesByCategory).map((cat) => (
                      <button
                        key={cat}
                        onClick={() => handleSelectCategory(cat, null, { scrollTop: false })}
                        className="px-2.5 py-0.5 bg-[#B9788B] text-white rounded-full font-medium hover:bg-[#a6687a] transition-all cursor-pointer shadow-2xs"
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
          {sortedProducts.length === 0 ? (
            <div className="py-12 sm:py-14 text-center space-y-4 bg-white rounded-3xl border border-[#E8BFCB]/55 p-6 sm:p-8 shadow-2xs">
              {isDiscountsActive && totalActiveDiscountsCount === 0 ? (
                <div className="space-y-3.5 max-w-md mx-auto">
                  <div className="w-14 h-14 rounded-full bg-gradient-to-br from-[#FBEFF2] to-[#F5DDE4] border border-[#E8BFCB]/70 flex items-center justify-center mx-auto text-[#B9788B]">
                    <Percent className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-lg sm:text-xl font-serif-brand font-semibold text-[#382A30]">
                      Por ahora no tenemos descuentos activos
                    </h3>
                    <p className="text-xs sm:text-sm text-[#382A30]/70 leading-relaxed">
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
                      className="px-6 py-2.5 bg-[#B9788B] hover:bg-[#a6687a] text-white text-xs sm:text-sm font-semibold rounded-full transition-all shadow-xs cursor-pointer"
                    >
                      Explorar todo el catálogo
                    </button>
                  </div>
                </div>
              ) : isDiscountsActive ? (
                <div className="space-y-3 max-w-sm mx-auto">
                  <div className="w-14 h-14 rounded-full bg-[#F7E5E9] flex items-center justify-center mx-auto text-[#B9788B]">
                    <Percent className="w-6 h-6" />
                  </div>
                  <h3 className="text-lg font-serif-brand font-semibold text-[#382A30]">
                    Sin descuentos con ese filtro
                  </h3>
                  <p className="text-xs text-[#382A30]/65">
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
                    className="mt-1 px-5 py-2.5 bg-[#B9788B] text-white text-xs font-semibold rounded-full hover:bg-[#a6687a] cursor-pointer"
                  >
                    Ver todos los descuentos
                  </button>
                </div>
              ) : activeCategory && allSearchMatches.length > 0 ? (
                <div className="space-y-3 max-w-md mx-auto">
                  <div className="w-14 h-14 rounded-full bg-[#F7E5E9] flex items-center justify-center mx-auto text-[#B9788B]">
                    <Sparkles className="w-7 h-7" />
                  </div>
                  <h3 className="text-lg font-serif-brand font-semibold text-[#382A30]">
                    ¿Buscabas "{searchQuery}" en otra sección?
                  </h3>
                  <p className="text-xs text-[#382A30]/70">
                    No encontramos "{searchQuery}" dentro de <strong>{activeCategory}</strong>, pero sí tenemos opciones disponibles en otras secciones:
                  </p>
                  <div className="flex flex-wrap justify-center gap-2 pt-1">
                    {Object.keys(matchesByCategory).map((cat) => (
                      <button
                        key={cat}
                        onClick={() => handleSelectCategory(cat, null, { scrollTop: false })}
                        className="px-3.5 py-1.5 bg-[#F7E5E9] hover:bg-[#E8BFCB] text-[#382A30] text-xs font-semibold rounded-xl border border-[#E8BFCB] transition-colors cursor-pointer"
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                  <div className="pt-2">
                    <button
                      onClick={() => handleNavigateCatalog(searchQuery)}
                      className="px-5 py-2.5 bg-[#B9788B] text-white text-xs font-semibold rounded-full hover:bg-[#a6687a] transition-all shadow-xs cursor-pointer"
                    >
                      Ver resultados en toda la tienda
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 max-w-sm mx-auto">
                  <div className="w-14 h-14 rounded-full bg-[#F7E5E9] flex items-center justify-center mx-auto text-[#B9788B]">
                    <Sparkles className="w-7 h-7" />
                  </div>
                  <h3 className="text-lg font-serif-brand font-semibold text-[#382A30]">
                    No encontramos productos con ese criterio
                  </h3>
                  <p className="text-xs text-[#382A30]/60">
                    Prueba seleccionando otra categoría o limpiando los filtros activos.
                  </p>
                  <button
                    onClick={handleResetAllFilters}
                    className="mt-1 px-5 py-2.5 bg-[#B9788B] text-white text-xs font-semibold rounded-full hover:bg-[#a6687a] cursor-pointer"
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
                    revealedBatchStart >= 0 && index >= revealedBatchStart;
                  const staggerDelayMs = isNewlyRevealed
                    ? Math.min((index - revealedBatchStart) * 32, 320)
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
              {remainingProductsCount > 0 ? (
                <div className="mt-10 sm:mt-12 pt-2 flex flex-col items-center text-center">
                  {/* Editorial hairline motif */}
                  <div className="w-full max-w-sm flex items-center gap-3 mb-3.5">
                    <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#E8BFCB]/75 to-[#E8BFCB]" />
                    <span
                      className="text-[11px] text-[#B9788B] font-serif leading-none select-none"
                      aria-hidden="true"
                    >
                      ✦
                    </span>
                    <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#E8BFCB]/75 to-[#E8BFCB]" />
                  </div>

                  {/* Clean unboxed progress metadata */}
                  <p className="text-xs sm:text-[13px] text-[#382A30]/75 font-medium tabular-nums">
                    Mostrando <strong className="text-[#382A30] font-semibold">{visibleProducts.length}</strong> de{' '}
                    <strong className="text-[#382A30] font-semibold">{sortedProducts.length}</strong> productos
                    <span className="mx-1.5 text-[#B9788B]/70" aria-hidden="true">·</span>
                    <span className="text-[#8F5769]">
                      {remainingProductsCount === 1
                        ? '1 tesoro más por descubrir'
                        : `${remainingProductsCount} más por descubrir`}
                    </span>
                  </p>

                  {/* Slim silky progress bar */}
                  <div
                    className="mt-2.5 mb-5 w-48 sm:w-60 h-1 rounded-full bg-[#F5E2E7] overflow-hidden"
                    role="progressbar"
                    aria-valuenow={visibleProducts.length}
                    aria-valuemin={0}
                    aria-valuemax={sortedProducts.length}
                    aria-label="Progreso del catálogo explorado"
                  >
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#E2A9BA] via-[#B9788B] to-[#98596C] transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                      style={{ width: `${catalogProgressPercent}%` }}
                    />
                  </div>

                  {/* Signature Animated "Ver más productos" CTA */}
                  <button
                    type="button"
                    onClick={handleLoadMoreProducts}
                    className="group relative overflow-hidden inline-flex items-center justify-center gap-3 pl-6 pr-3 py-2.5 min-h-[46px] rounded-full bg-gradient-to-r from-[#B9788B] via-[#A66276] to-[#B9788B] text-white text-sm font-semibold tracking-[0.01em] shadow-[0_10px_26px_-8px_rgba(166,98,118,0.58)] hover:shadow-[0_16px_32px_-8px_rgba(166,98,118,0.72)] hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] transition-[transform,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B9788B] cursor-pointer animate-dulzara-cta-halo"
                  >
                    {/* Silk light sheen sweep */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-dulzara-cta-sheen"
                    />

                    <span className="relative z-10 whitespace-nowrap">
                      Ver más productos
                    </span>

                    <span className="relative z-10 text-xs font-medium text-white/85 tabular-nums whitespace-nowrap">
                      +{nextLoadBatchSize}
                    </span>

                    <span
                      aria-hidden="true"
                      className="relative z-10 w-7 h-7 rounded-full bg-white/18 group-hover:bg-white/28 flex items-center justify-center transition-colors duration-200"
                    >
                      <ChevronDown className="w-4 h-4 text-white animate-dulzara-nudge transition-transform duration-200 group-hover:translate-y-0.5" />
                    </span>
                  </button>
                </div>
              ) : sortedProducts.length > catalogPageStep ? (
                <div className="mt-9 sm:mt-11 pt-2 flex flex-col items-center text-center gap-2.5">
                  <div className="w-full max-w-xs flex items-center gap-3">
                    <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#E8BFCB]/70 to-[#E8BFCB]" />
                    <span
                      className="text-[11px] text-[#B9788B] font-serif leading-none select-none"
                      aria-hidden="true"
                    >
                      ✦
                    </span>
                    <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#E8BFCB]/70 to-[#E8BFCB]" />
                  </div>
                  <p className="text-xs text-[#382A30]/65 font-medium tabular-nums">
                    Has visto los {sortedProducts.length} productos de esta selección
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const el = document.getElementById('catalogo');
                      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8F5769] hover:text-[#382A30] transition-colors py-1 px-2 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                    <span>Volver al inicio del catálogo</span>
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </>
      )}
    </section>
  );

  return (
    <div className="min-h-screen overflow-x-clip bg-[#FFFDF9] text-[#382A30] font-sans flex flex-col selection:bg-[#E8BFCB] selection:text-[#382A30]">
      {/* Toast feedback */}
      {toastMessage && (
        <aside
          role="status"
          aria-live="polite"
          className={`fixed top-20 sm:top-22 left-1/2 -translate-x-1/2 sm:left-auto sm:right-6 sm:translate-x-0 z-50 w-[92vw] max-w-md sm:w-auto sm:max-w-lg bg-[#FFFDF9]/98 backdrop-blur-md text-[#382A30] border border-[#E8BFCB] px-3.5 sm:px-4 py-2.5 shadow-lg shadow-[#382A30]/8 flex items-center justify-between gap-3 animate-dulzara-toast ${
            toastType === 'stock-limit' ? 'rounded-2xl' : 'rounded-full'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-5 h-5 rounded-full bg-[#F7E5E9] text-[#B9788B] flex items-center justify-center shrink-0">
              <span className="text-xs font-serif leading-none" aria-hidden="true">
                ✦
              </span>
            </div>
            <p
              className={`text-xs font-medium text-[#382A30] ${
                toastType === 'stock-limit' ? 'leading-snug whitespace-normal' : 'truncate'
              }`}
            >
              {toastMessage}
            </p>
          </div>
          <button
            onClick={() => {
              setToastMessage(null);
              setIsCartOpen(true);
            }}
            className="shrink-0 px-3 py-1 rounded-full bg-[#B9788B] hover:bg-[#a6687a] text-white text-[11px] font-semibold transition-all active:scale-95 shadow-xs whitespace-nowrap cursor-pointer"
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
              inCartProductIds={inCartProductIds}
              onAddToCart={(p, shade) => handleAddToCart(p, 1, shade)}
              onOpenProduct={handleOpenProductPage}
              onQuickView={setQuickViewProduct}
              onNavigateBrands={handleNavigateBrands}
              onNavigateHome={handleNavigateHome}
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
            />
          </Suspense>
        ) : isStandaloneCatalogOrCategory ? (
          renderCatalogSection()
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
            <section className="bg-white border-y border-[#E8BFCB]/35 py-2.5 sm:py-3.5">
              <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5 sm:gap-3.5">
                  <div className="h-full flex items-center gap-2 sm:gap-3 px-2.5 py-2 sm:px-3.5 sm:py-2.5 rounded-xl sm:rounded-2xl bg-[#FFFDF9] border border-[#F4DFE6]/90">
                    <div className="w-7 h-7 sm:w-8.5 sm:h-8.5 rounded-full bg-[#F7E5E9] flex items-center justify-center shrink-0 text-[#B9788B]">
                      <Truck className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[11px] sm:text-xs font-semibold text-[#382A30] leading-tight">
                        <span className="sm:hidden">Barranquilla y Soledad</span>
                        <span className="hidden sm:inline">Domicilios Barranquilla y Soledad</span>
                      </h3>
                      <p className="text-[10px] sm:text-[11px] text-[#382A30]/65 leading-tight mt-0.5 truncate">
                        Gratis desde{' '}
                        <span className="whitespace-nowrap font-medium">
                          {formatCOP(settings.freeShippingThreshold).replace('$ ', '$')}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="h-full flex items-center gap-2 sm:gap-3 px-2.5 py-2 sm:px-3.5 sm:py-2.5 rounded-xl sm:rounded-2xl bg-[#FFFDF9] border border-[#F4DFE6]/90">
                    <div className="w-7 h-7 sm:w-8.5 sm:h-8.5 rounded-full bg-[#F7E5E9] flex items-center justify-center shrink-0 text-[#25D366]">
                      <MessageCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[11px] sm:text-xs font-semibold text-[#382A30] leading-tight truncate">
                        Pedido por WhatsApp
                      </h3>
                      <p className="text-[10px] sm:text-[11px] text-[#382A30]/65 leading-tight mt-0.5 truncate">
                        Atención rápida
                      </p>
                    </div>
                  </div>

                  <div className="h-full flex items-center gap-2 sm:gap-3 px-2.5 py-2 sm:px-3.5 sm:py-2.5 rounded-xl sm:rounded-2xl bg-[#FFFDF9] border border-[#F4DFE6]/90">
                    <div className="w-7 h-7 sm:w-8.5 sm:h-8.5 rounded-full bg-[#F7E5E9] flex items-center justify-center shrink-0 text-[#B9788B]">
                      <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[11px] sm:text-xs font-semibold text-[#382A30] leading-tight truncate">
                        100% Original
                      </h3>
                      <p className="text-[10px] sm:text-[11px] text-[#382A30]/65 leading-tight mt-0.5 truncate">
                        Fórmulas seguras
                      </p>
                    </div>
                  </div>

                  <div className="h-full flex items-center gap-2 sm:gap-3 px-2.5 py-2 sm:px-3.5 sm:py-2.5 rounded-xl sm:rounded-2xl bg-[#FFFDF9] border border-[#F4DFE6]/90">
                    <div className="w-7 h-7 sm:w-8.5 sm:h-8.5 rounded-full bg-[#F7E5E9] flex items-center justify-center shrink-0 text-[#B9788B]">
                      <Gift className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[11px] sm:text-xs font-semibold text-[#382A30] leading-tight truncate">
                        Empaque de Regalo
                      </h3>
                      <p className="text-[10px] sm:text-[11px] text-[#382A30]/65 leading-tight mt-0.5 truncate">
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
          </>
        )}
      </main>

      {/* Mobile Floating Quick-Bag Bar */}
      {cartCount > 0 &&
        !isCartOpen &&
        !isCheckoutOpen &&
        !quickViewProduct &&
        !completedOrder && (
          <div className="fixed bottom-3.5 inset-x-3 z-40 sm:hidden animate-dulzara-pop">
            <button
              onClick={() => setIsCartOpen(true)}
              className="w-full bg-[#382A30]/95 backdrop-blur-md text-[#FFFDF9] border border-[#E8BFCB]/30 rounded-full px-3.5 py-2.5 shadow-lg flex items-center justify-between gap-2 active:scale-98 transition-transform cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <div className="relative w-7 h-7 rounded-full bg-[#B9788B] flex items-center justify-center shrink-0">
                  <ShoppingBag className="w-3.5 h-3.5 text-white" />
                  <span className="absolute -top-1 -right-1 bg-white text-[#382A30] text-[9px] font-bold w-3.5 h-3.5 rounded-full flex items-center justify-center tabular-nums">
                    {cartCount}
                  </span>
                </div>
                <div className="text-left min-w-0">
                  <span className="text-xs font-bold block leading-tight tabular-nums truncate">
                    {formatCOP(cartSubtotal)}
                  </span>
                  <span className="text-[10px] text-[#E8BFCB] block leading-tight truncate">
                    {cartSubtotal >= settings.freeShippingThreshold
                      ? '¡Envío gratis desbloqueado! ✦'
                      : `Faltan ${formatCOP(
                          settings.freeShippingThreshold - cartSubtotal
                        )} para envío gratis`}
                  </span>
                </div>
              </div>
              <span className="shrink-0 bg-[#B9788B] text-white text-[11px] font-semibold px-3 py-1 rounded-full">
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
      />

      {/* Optional Desktop Quick-View Modal (does not overwrite standalone URLs) */}
      <ProductDetailModal
        product={quickViewProduct}
        brand={quickViewProductBrand}
        onNavigateBrand={handleNavigateBrand}
        onOpenFullPage={handleOpenProductPage}
        onClose={() => setQuickViewProduct(null)}
        onAddToCart={handleAddToCart}
        whatsappNumber={settings.whatsappNumber}
      />

      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        items={cartItems}
        onUpdateQuantity={handleUpdateQuantity}
        onRemoveItem={handleRemoveFromCart}
        onProceedToCheckout={() => setIsCheckoutOpen(true)}
        freeShippingThreshold={settings.freeShippingThreshold}
      />

      <CheckoutModal
        isOpen={isCheckoutOpen}
        onClose={() => setIsCheckoutOpen(false)}
        items={cartItems}
        settings={settings}
        onOrderSuccess={handleOrderSuccess}
      />

      <OrderConfirmationModal
        order={completedOrder ? completedOrder.order : null}
        whatsappUrl={completedOrder ? completedOrder.whatsappUrl : ''}
        onClose={() => setCompletedOrder(null)}
      />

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
